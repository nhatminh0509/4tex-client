import { decodeFunctionData, encodeFunctionData, isAddress, isHex, parseAbiItem, parseUnits, toFunctionSelector, toHex, type Abi, type AbiFunction, type AbiParameter, type Address, type Hex } from 'viem'
import { mergeOverrides, simulateTransaction, type AccountOverride, type DappTransaction, type SimClient, type SimulationOutcome } from '../bridge/simulate'
import { castValue as castText } from './cast'
import { parseAbiInput } from './manual-decode'
import { tokenBalanceOverride, type TokenBalance } from './token-balance'
import { simulatedEvents, type SimulateRequestClient, type SimulationEvents } from './simulate-events'
import type { ProxyClient } from './proxy'

// Turns a pasted call into the transaction it makes, so the Simulator can run it as an eth_call. Three inputs are
// read: a `cast call` / `cast send` command, a transaction object (JSON, as a dapp sends it), and the log of a viem
// contract error. Each one is parsed by its own function and ends in the same shape.

export type SimulationInput = {
  source: 'cast' | 'tx' | 'viem' | 'form'
  /** The sender the input names itself. It wins over the connected wallet. */
  from?: Address
  /** The contract called. Left out for a deployment (`cast call --create`). */
  to?: Address
  data: Hex
  value?: bigint
  /** The function the input calls, as `name(type,...)`, when the input names one. */
  signature?: string
  /** `cast send` is simulated as a call; the flag is kept so the page can say so. */
  write?: boolean
  /** The `--rpc-url` of a cast command. The simulation uses the network selected in the app instead. */
  rpcUrl?: string
  /** The gas limit, when the input sets one. */
  gas?: bigint
  /** The block to run on, when it is not the latest. */
  blockNumber?: bigint
  /** `--trace` was asked for. The simulation returns the result and revert reason only, without a call trace. */
  trace?: boolean
  /** Balances and nonces the call runs on, set by the form. Empty when the input names none. */
  overrides?: AccountOverride[]
  /** ERC-20 balances to set before the call, found on chain when the call is simulated. */
  tokens?: TokenBalance[]
}

export type ParsedInput = { ok: true; input: SimulationInput } | { ok: false; error: string }

const fail = (error: string): ParsedInput => ({ ok: false, error })

/** Splits a command line into words the way a POSIX shell would: single quotes are literal, double quotes allow `\"`. */
export function shellWords(text: string): string[] {
  const words: string[] = []
  let word = ''
  let inWord = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === "'") {
      const end = text.indexOf("'", i + 1)
      if (end < 0) throw new Error('A single quote is not closed.')
      word += text.slice(i + 1, end)
      inWord = true
      i = end
    } else if (c === '"') {
      inWord = true
      let j = i + 1
      for (; j < text.length && text[j] !== '"'; j++) {
        if (text[j] === '\\' && j + 1 < text.length && /["\\$`]/.test(text[j + 1])) j++
        word += text[j]
      }
      if (j >= text.length) throw new Error('A double quote is not closed.')
      i = j
    } else if (c === '\\') {
      if (text[i + 1] === '\n') {
        i++
      } else if (i + 1 < text.length) {
        word += text[i + 1]
        inWord = true
        i++
      }
    } else if (/\s/.test(c)) {
      if (inWord) {
        words.push(word)
        word = ''
        inWord = false
      }
    } else {
      word += c
      inWord = true
    }
  }
  if (inWord) words.push(word)
  return words
}

/** Splits `a,(b,c),[d,e]` at the commas that are not inside brackets. */
function splitTopLevel(inner: string): string[] {
  if (inner.trim() === '') return []
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i]
    if (c === '[' || c === '(') depth++
    else if (c === ']' || c === ')') depth--
    else if (c === ',' && depth === 0) {
      parts.push(inner.slice(start, i))
      start = i + 1
    }
  }
  if (depth !== 0) throw new Error(`Brackets do not match in "${inner}".`)
  parts.push(inner.slice(start))
  return parts.map((part) => part.trim())
}

const ARRAY = /^(.*)\[(\d*)\]$/

const integer = (text: string, type: string): bigint => {
  if (!/^-?(0x[0-9a-fA-F]+|\d+)$/.test(text)) throw new Error(`"${text}" is not a number for ${type}.`)
  return BigInt(text)
}

/** One argument written in cast's syntax (arrays as [a,b], tuples as (a,b)), read as the value viem encodes. */
function readCastValue(param: AbiParameter, raw: string): unknown {
  const text = raw.trim()
  const array = ARRAY.exec(param.type)
  if (array) {
    if (!text.startsWith('[') || !text.endsWith(']')) throw new Error(`"${text}" must be a list like [a,b] for ${param.type}.`)
    return splitTopLevel(text.slice(1, -1)).map((item) => readCastValue({ ...param, type: array[1] } as AbiParameter, item))
  }
  if (param.type === 'tuple') {
    if (!text.startsWith('(') || !text.endsWith(')')) throw new Error(`"${text}" must be a tuple like (a,b).`)
    const components = ('components' in param ? param.components : []) as readonly AbiParameter[]
    const items = splitTopLevel(text.slice(1, -1))
    if (items.length !== components.length) throw new Error(`The tuple needs ${components.length} values, got ${items.length}.`)
    return components.map((component, i) => readCastValue(component, items[i]))
  }
  if (param.type === 'address') {
    if (!isAddress(text, { strict: false })) throw new Error(`"${text}" is not an address.`)
    return text
  }
  if (param.type === 'bool') {
    if (text !== 'true' && text !== 'false') throw new Error(`"${text}" is not a bool.`)
    return text === 'true'
  }
  if (/^u?int\d*$/.test(param.type)) return integer(text, param.type)
  if (/^bytes\d*$/.test(param.type)) {
    if (!isHex(text)) throw new Error(`"${text}" is not hex data for ${param.type}.`)
    return text
  }
  if (param.type === 'string') return text
  throw new Error(`The type ${param.type} is not supported yet.`)
}

/** Parses `name(type,...)` into the function it names. Parameter names are optional. */
export function parseSignature(signature: string): AbiFunction {
  return parseAbiItem(`function ${signature.trim()}`) as AbiFunction
}

function encode(fn: AbiFunction, values: unknown[]): Hex {
  return encodeFunctionData({ abi: [fn], functionName: fn.name, args: values } as Parameters<typeof encodeFunctionData>[0])
}

// cast takes these short aliases, and the long names below them. A flag may come before, between or after the
// positional words, and `--flag=value` works too.
const FLAG_ALIASES = new Map([['-f', '--from'], ['-r', '--rpc-url'], ['-B', '--block'], ['-l', '--gas-limit'], ['-t', '--trace']])
const VALUE_FLAGS = new Set(['--from', '--value', '--rpc-url', '--gas-limit', '--block', '--create'])
// Signer flags name a key or an account. Nothing is signed here, so their values are read past and never kept.
const SIGNER_VALUE_FLAGS = new Set(['--private-key', '--account', '--keystore', '--password', '--mnemonic-path', '--mnemonic-index'])
const SWITCH_FLAGS = new Set(['--trace', '--interactive', '--legacy', '--async', '--json', '--unlocked', '--ledger', '--trezor'])

/** A value with an optional unit: `1.5ether`, `2gwei`, `1000` (wei) or a hex number. */
function amount(text: string, flag: string): bigint {
  if (/^0x[0-9a-fA-F]+$/.test(text)) return BigInt(text)
  const match = /^(\d+(?:\.\d+)?)(wei|gwei|ether)?$/.exec(text)
  if (!match) throw new Error(`${flag} must be a number, optionally with wei, gwei or ether.`)
  const unit = (match[2] ?? 'wei') as keyof typeof UNIT_DECIMALS
  if ((match[1].split('.')[1] ?? '').length > UNIT_DECIMALS[unit]) throw new Error(`${flag} has more decimals than ${unit} allows.`)
  return parseUnits(match[1], UNIT_DECIMALS[unit])
}

/** The block cast names: a number, `latest` (the default, so undefined) or `earliest`. Other tags need a number. */
function blockOf(text: string): bigint | undefined {
  if (text === 'latest') return undefined
  if (text === 'earliest') return 0n
  if (/^\d+$/.test(text)) return BigInt(text)
  throw new Error(`Block ${text} is not supported: use a block number, latest or earliest.`)
}

/** `f(uint256)(uint256)` names f(uint256); the return types in the second group are not needed to encode the call. */
function bareSignature(text: string): string {
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++
    else if (text[i] === ')' && --depth === 0) return text.slice(0, i + 1)
  }
  return text
}

/** An http or https RPC URL. Environment variables and cast's aliases are not read, so they are refused. */
function rpcUrlOf(text: string): string {
  if (!/^https?:\/\//.test(text) || !URL.canParse(text)) throw new Error('--rpc-url must be an http or https URL. Environment variables and aliases are not read.')
  return text
}

function parseCast(text: string): ParsedInput {
  const words = shellWords(text)
  const kind = words[1]
  if (kind !== 'call' && kind !== 'send') return fail('A cast command must be `cast call` or `cast send`.')

  let from: Address | undefined
  let value: bigint | undefined
  let rpcUrl: string | undefined
  let gas: bigint | undefined
  let blockNumber: bigint | undefined
  let create: string | undefined
  let trace = false
  const positional: string[] = []
  let endOfFlags = false
  try {
    for (let i = 2; i < words.length; i++) {
      const word = words[i]
      if (endOfFlags) {
        positional.push(word)
        continue
      }
      if (word === '--') {
        endOfFlags = true
        continue
      }
      const eq = word.startsWith('--') ? word.indexOf('=') : -1
      const name = FLAG_ALIASES.get(word) ?? (eq > 0 ? word.slice(0, eq) : word)
      // Words such as -1 are arguments, not flags: only long names and the short aliases are flags.
      if (!name.startsWith('--') && !FLAG_ALIASES.has(word)) {
        positional.push(word)
        continue
      }
      if (SWITCH_FLAGS.has(name)) {
        if (name === '--trace') trace = true
        continue
      }
      if (VALUE_FLAGS.has(name) || SIGNER_VALUE_FLAGS.has(name)) {
        const next = eq > 0 ? word.slice(eq + 1) : words[++i]
        if (next === undefined) return fail(`${name} needs a value.`)
        if (SIGNER_VALUE_FLAGS.has(name)) continue
        if (name === '--from') {
          if (!isAddress(next, { strict: false })) return fail('--from is not a valid address.')
          from = next as Address
        } else if (name === '--value') {
          value = amount(next, '--value')
        } else if (name === '--gas-limit') {
          gas = amount(next, '--gas-limit')
        } else if (name === '--block') {
          blockNumber = blockOf(next)
        } else if (name === '--create') {
          create = next
        } else {
          rpcUrl = rpcUrlOf(next)
        }
        continue
      }
      return fail(`The flag ${name} is not supported.`)
    }
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e))
  }
  const base = { source: 'cast' as const, from, value, gas, blockNumber, write: kind === 'send', rpcUrl, trace }

  // --create sends bytecode with no `to`; constructor arguments are not encoded here yet.
  if (create !== undefined) {
    if (!isHex(create)) return fail('--create must be hex bytecode starting with 0x.')
    if (positional.length > 0) return fail('Constructor arguments with --create are not supported yet.')
    return { ok: true, input: { ...base, to: undefined, data: create as Hex } }
  }

  const [address, signatureOrData, ...args] = positional
  if (!address || !isAddress(address, { strict: false })) return fail('The contract address after `cast call` is not valid.')
  if (signatureOrData === undefined) return fail('Missing the function signature or the calldata, for example "transfer(address,uint256)".')

  // A word that starts with 0x, or an empty word, is calldata sent as it is.
  if (signatureOrData === '' || isHex(signatureOrData)) {
    if (args.length > 0) return fail('Calldata takes no arguments: put the encoded arguments in the calldata.')
    return { ok: true, input: { ...base, to: address as Address, data: (signatureOrData || '0x') as Hex } }
  }

  const signature = bareSignature(signatureOrData.replace(/^function\s+/, ''))
  if (!signature.includes('(')) return fail('Missing the function signature, for example "transfer(address,uint256)".')
  let fn: AbiFunction
  try {
    fn = parseSignature(signature)
  } catch {
    return fail(`The function signature is not valid: ${signatureOrData}`)
  }
  if (args.length !== fn.inputs.length) return fail(`${fn.name} takes ${fn.inputs.length} arguments, the command has ${args.length}.`)
  const data = encode(fn, fn.inputs.map((param, i) => readCastValue(param, args[i])))
  return { ok: true, input: { ...base, to: address as Address, data, signature } }
}

function quantity(value: unknown): bigint | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value)
  if (typeof value !== 'string') return undefined
  if (/^0x[0-9a-fA-F]+$/.test(value) || /^\d+$/.test(value)) return BigInt(value)
  return undefined
}

function parseTx(text: string): ParsedInput {
  let tx: Record<string, unknown>
  try {
    tx = JSON.parse(text)
  } catch {
    return fail('The transaction is not valid JSON.')
  }
  if (!tx || typeof tx !== 'object' || Array.isArray(tx)) return fail('The transaction must be a JSON object.')
  if (typeof tx.to !== 'string' || !isAddress(tx.to, { strict: false })) return fail('`to` is missing or not an address: the simulation needs a destination.')
  if (tx.from !== undefined && (typeof tx.from !== 'string' || !isAddress(tx.from, { strict: false }))) return fail('`from` is not a valid address.')
  const data = tx.data ?? tx.input ?? '0x'
  if (typeof data !== 'string' || !isHex(data)) return fail('`data` must be hex data starting with 0x.')
  const value = tx.value === undefined ? undefined : quantity(tx.value)
  if (tx.value !== undefined && value === undefined) return fail('`value` must be a hex or decimal number.')
  return {
    ok: true,
    input: { source: 'tx', from: tx.from as Address | undefined, to: tx.to as Address, data: data as Hex, value },
  }
}

function parseViemError(text: string): ParsedInput {
  // viem prints the call as `address:`, `function:`, `args:` and `sender:` lines under "Contract Call:".
  const address = /^\s*address:\s*(\S+)\s*$/m.exec(text)?.[1]
  const signature = /^\s*function:\s*(.+?)\s*$/m.exec(text)?.[1]
  const argsLine = /^\s*args:\s*(.*?)\s*$/m.exec(text)?.[1] ?? ''
  const sender = /^\s*sender:\s*(\S+)\s*$/m.exec(text)?.[1]
  if (!address || !isAddress(address, { strict: false })) return fail('No valid `address:` line in the viem error.')
  if (!signature || !signature.includes('(')) return fail('No `function:` line in the viem error.')
  const fn = parseSignature(signature)

  let argTexts: string[] = []
  if (fn.inputs.length > 0) {
    if (!argsLine.startsWith('(') || !argsLine.endsWith(')')) return fail('The `args:` line of the viem error is not in the form (a, b).')
    argTexts = splitTopLevel(argsLine.slice(1, -1))
  }
  if (argTexts.length !== fn.inputs.length) return fail(`${fn.name} takes ${fn.inputs.length} arguments, the error shows ${argTexts.length}.`)

  const data = encode(fn, fn.inputs.map((param, i) => readCastValue(param, argTexts[i])))
  const from = sender && isAddress(sender, { strict: false }) ? (sender as Address) : undefined
  return { ok: true, input: { source: 'viem', from, to: address as Address, data, signature } }
}

/** Reads a pasted cast command, transaction JSON or viem error log into the transaction it makes. */
export function parseSimulationInput(text: string): ParsedInput {
  const trimmed = text.trim()
  if (!trimmed) return fail('Paste a cast command, a transaction JSON or a viem error log.')
  try {
    if (/^cast\s/.test(trimmed)) return parseCast(trimmed)
    if (trimmed.startsWith('{')) return parseTx(trimmed)
    if (trimmed.includes('Contract Call:')) return parseViemError(trimmed)
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e))
  }
  return fail('Unrecognised input. Paste a cast command, a transaction JSON or a viem error log.')
}

/** The fields of the manual form. Empty text means the field is left out. */
export type FormFields = {
  from: string
  to: string
  value: string
  /** The unit of `value`: wei, gwei or ether. */
  unit: 'wei' | 'gwei' | 'ether'
  gas: string
  /** A block number, or `latest` / empty for the latest block. */
  block: string
  data: string
  /** An http or https RPC URL to simulate on. Empty means the network selected in the app. */
  rpc?: string
  /** Balances and nonces to set before the call. Rows left empty are ignored. */
  overrides?: OverrideRow[]
  /** The function picked from the ABI, with one cast-syntax text per argument. The data is built from it. */
  call?: CallArgs
  /** ERC-20 balances to set before the call. Rows left empty are ignored. */
  tokens?: TokenRow[]
}

/** A function picked from the ABI and the text of each argument, in cast's syntax. */
export type CallArgs = { signature: string; args: string[] }

export const abiFunctions = (abis: Abi[]): AbiFunction[] =>
  abis.flatMap((abi) => abi.filter((item): item is AbiFunction => item.type === 'function'))

export const signatureOf = (fn: AbiFunction) => `${fn.name}(${fn.inputs.map((input) => input.type).join(',')})`

/** The calldata of `fn` called with the argument texts, or why the texts do not make it. */
export function encodeCall(fn: AbiFunction, args: string[]): { data: Hex } | { error: string } {
  try {
    return { data: encode(fn, fn.inputs.map((param, i) => readCastValue(param, args[i] ?? ''))) }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
}

/** The function that calldata calls among `fns`, with its arguments as cast text. Undefined when no function matches. */
export function callOf(fns: AbiFunction[], data: string): CallArgs | undefined {
  if (!isHex(data)) return undefined
  const fn = fns.find((f) => toFunctionSelector(f).toLowerCase() === data.slice(0, 10).toLowerCase())
  if (!fn) return undefined
  try {
    const decoded = decodeFunctionData({ abi: [fn], data })
    const values = (decoded.args ?? []) as unknown[]
    return { signature: signatureOf(fn), args: fn.inputs.map((param, i) => castText(param, values[i])) }
  } catch {
    return undefined
  }
}

/** One ERC-20 row of the form: the token, the account and the balance in whole tokens. */
export type TokenRow = { token: string; account: string; amount: string }

/** One balance or nonce row of the form: an address, what it sets, and the value in ETH or as a whole number. */
export type OverrideRow = { address: string; kind: 'balance' | 'nonce'; value: string }

const UNIT_DECIMALS = { wei: 0, gwei: 9, ether: 18 } as const

/** The transaction the manual form describes. `to` is required: a contract deployment is not simulated here. */
export function parseFormInput(fields: FormFields): ParsedInput {
  const from = fields.from.trim()
  const to = fields.to.trim()
  const value = fields.value.trim()
  const gas = fields.gas.trim()
  const block = fields.block.trim().toLowerCase()
  const data = fields.data.trim() || '0x'
  const rpc = fields.rpc?.trim() ?? ''
  if (!to) return fail('Enter the To address: a contract deployment is not simulated here.')
  if (!isAddress(to, { strict: false })) return fail('To is not a valid address.')
  if (from && !isAddress(from, { strict: false })) return fail('From is not a valid address.')
  if (!isHex(data)) return fail('Data must be hex data starting with 0x.')
  if (value && !/^\d+(\.\d+)?$/.test(value)) return fail('Value must be a positive number.')
  if (gas && !/^\d+$/.test(gas)) return fail('Gas limit must be a whole number.')
  if (block && block !== 'latest' && !/^\d+$/.test(block)) return fail('Block must be a block number or latest.')
  const decimals = UNIT_DECIMALS[fields.unit]
  if (value && (value.split('.')[1] ?? '').length > decimals) return fail(`Value has more decimals than ${fields.unit} allows.`)
  if (rpc && (!/^https?:\/\//.test(rpc) || !URL.canParse(rpc))) return fail('RPC must be an http or https URL.')
  const overrides = overridesOf(fields.overrides ?? [])
  if (!overrides.ok) return fail(overrides.error)
  const tokens = tokensOf(fields.tokens ?? [])
  if (!tokens.ok) return fail(tokens.error)
  return {
    ok: true,
    input: {
      source: 'form',
      from: from ? (from as Address) : undefined,
      to: to as Address,
      data: data as Hex,
      value: value ? parseUnits(value, decimals) : undefined,
      gas: gas ? BigInt(gas) : undefined,
      blockNumber: block && block !== 'latest' ? BigInt(block) : undefined,
      rpcUrl: rpc || undefined,
      overrides: overrides.overrides.length ? overrides.overrides : undefined,
      tokens: tokens.tokens.length ? tokens.tokens : undefined,
    },
  }
}

/** The token rows as balances to set. Rows with neither a token nor an amount are skipped. */
function tokensOf(rows: TokenRow[]): { ok: true; tokens: TokenBalance[] } | { ok: false; error: string } {
  const tokens: TokenBalance[] = []
  for (const row of rows) {
    const token = row.token.trim()
    const account = row.account.trim()
    const amount = row.amount.trim()
    if (!token && !account && !amount) continue
    if (!isAddress(token, { strict: false })) return { ok: false, error: 'Each token row needs a valid token address.' }
    if (!isAddress(account, { strict: false })) return { ok: false, error: 'Each token row needs a valid account address.' }
    if (!/^\d+(\.\d+)?$/.test(amount)) return { ok: false, error: 'A token amount must be a positive number of tokens.' }
    tokens.push({ token: token as Address, account: account as Address, amount })
  }
  return { ok: true, tokens }
}

/**
 * The override rows as one entry per address: a balance in ETH and a nonce for the same address share one entry.
 * Rows with neither an address nor a value are skipped; a row with only one of them is an error.
 */
function overridesOf(rows: OverrideRow[]): { ok: true; overrides: AccountOverride[] } | { ok: false; error: string } {
  const byAddress = new Map<string, AccountOverride>()
  for (const row of rows) {
    const address = row.address.trim()
    const value = row.value.trim()
    if (!address && !value) continue
    if (!address || !isAddress(address, { strict: false })) return { ok: false, error: 'Each balance or nonce row needs a valid address.' }
    if (row.kind === 'nonce') {
      if (!/^\d+$/.test(value)) return { ok: false, error: 'A nonce must be a whole number.' }
    } else if (!/^\d+(\.\d+)?$/.test(value) || (value.split('.')[1] ?? '').length > 18) {
      return { ok: false, error: 'A balance must be a positive number of ETH, with at most 18 decimals.' }
    }
    const key = address.toLowerCase()
    const entry = byAddress.get(key) ?? { address: address as Address }
    if (row.kind === 'nonce') entry.nonce = Number(value)
    else entry.balance = parseUnits(value, 18)
    byAddress.set(key, entry)
  }
  return { ok: true, overrides: [...byAddress.values()] }
}

/** The form filled with what a parsed input names, so the call can be checked and edited before it runs. */
export function formOf(input: SimulationInput): FormFields {
  return {
    from: input.from ?? '',
    to: input.to ?? '',
    value: input.value === undefined ? '' : input.value.toString(),
    unit: 'wei',
    gas: input.gas === undefined ? '' : input.gas.toString(),
    block: input.blockNumber === undefined ? '' : input.blockNumber.toString(),
    data: input.data,
    rpc: input.rpcUrl ?? '',
    overrides: [],
    tokens: [],
  }
}

/**
 * Reads one or more ABIs for revert decoding. One JSON ABI or a list of signatures is read as a whole; several ABIs
 * are separated by a blank line, each read the same way. The first part that does not parse names the error.
 */
export function parseAbiList(text: string): { abis: Abi[]; error?: string } {
  const trimmed = text.trim()
  if (!trimmed) return { abis: [] }
  const whole = parseAbiInput(trimmed)
  if (whole.abi) return { abis: [whole.abi] }
  const parts = trimmed.split(/\n\s*\n/)
  if (parts.length === 1) return { abis: [], error: whole.error }
  const abis: Abi[] = []
  for (const part of parts) {
    const parsed = parseAbiInput(part)
    if (parsed.error) return { abis: [], error: parsed.error }
    if (parsed.abi) abis.push(parsed.abi)
  }
  return { abis }
}

/** The sender a simulation runs from: the one the input names, else the connected wallet, else none. */
export const senderOf = (input: SimulationInput, connected?: Address): Address | undefined => input.from ?? connected

/**
 * Runs the parsed transaction as an eth_call on its block (the latest by default), without sending it. Token balances
 * are found on chain first; when one cannot be set, the simulation fails with the reason and the call is not run.
 */
/** The call an input makes, with its token balances read from the chain: what the simulation runs, or why it cannot run. */
async function preparedCall(client: SimClient, input: SimulationInput, connected?: Address) {
  const tx: DappTransaction = {
    to: input.to,
    data: input.data,
    value: input.value === undefined ? undefined : toHex(input.value),
    gas: input.gas === undefined ? undefined : toHex(input.gas),
  }
  const tokens = await Promise.all((input.tokens ?? []).map((token) => tokenBalanceOverride(client, token)))
  const failed = tokens.find((t) => !t.ok)
  if (failed && !failed.ok) return { ok: false as const, error: failed.error }
  const overrides = mergeOverrides([...(input.overrides ?? []), ...tokens.flatMap((t) => (t.ok ? [t.override] : []))])
  return { ok: true as const, from: senderOf(input, connected), tx, overrides }
}

export async function simulateInput(client: SimClient, input: SimulationInput, connected?: Address, abis: Abi[] = []): Promise<SimulationOutcome> {
  const call = await preparedCall(client, input, connected)
  if (!call.ok) return { status: 'failed', reason: call.error }
  return simulateTransaction(client, call.from, call.tx, input.blockNumber, abis, call.overrides)
}

/** The logs the same call emits, with the same sender, overrides and block as `simulateInput` runs it. */
export async function simulateInputEvents(
  client: SimClient & SimulateRequestClient & ProxyClient,
  input: SimulationInput,
  connected: Address | undefined,
  chainId: number,
  pasted: Abi[] = [],
): Promise<SimulationEvents> {
  const call = await preparedCall(client, input, connected)
  if (!call.ok) return { status: 'unavailable', reason: call.error }
  return simulatedEvents(client, chainId, call.from, call.tx, input.blockNumber, call.overrides, pasted)
}
