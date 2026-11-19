import { encodeFunctionData, isAddress, isHex, parseAbiItem, toHex, type AbiFunction, type AbiParameter, type Address, type Hex } from 'viem'
import { simulateTransaction, type DappTransaction, type SimClient, type SimulationOutcome } from '../bridge/simulate'

// Turns a pasted call into the transaction it makes, so the Simulator can run it as an eth_call. Three inputs are
// read: a `cast call` / `cast send` command, a transaction object (JSON, as a dapp sends it), and the log of a viem
// contract error. Each one is parsed by its own function and ends in the same shape.

export type SimulationInput = {
  source: 'cast' | 'tx' | 'viem'
  /** The sender the input names itself. It wins over the connected wallet. */
  from?: Address
  to: Address
  data: Hex
  value?: bigint
  /** The function the input calls, as `name(type,...)`, when the input names one. */
  signature?: string
  /** `cast send` is simulated as a call; the flag is kept so the page can say so. */
  write?: boolean
  /** The `--rpc-url` of a cast command. The simulation uses the network selected in the app instead. */
  rpcUrl?: string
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
function castValue(param: AbiParameter, raw: string): unknown {
  const text = raw.trim()
  const array = ARRAY.exec(param.type)
  if (array) {
    if (!text.startsWith('[') || !text.endsWith(']')) throw new Error(`"${text}" must be a list like [a,b] for ${param.type}.`)
    return splitTopLevel(text.slice(1, -1)).map((item) => castValue({ ...param, type: array[1] } as AbiParameter, item))
  }
  if (param.type === 'tuple') {
    if (!text.startsWith('(') || !text.endsWith(')')) throw new Error(`"${text}" must be a tuple like (a,b).`)
    const components = ('components' in param ? param.components : []) as readonly AbiParameter[]
    const items = splitTopLevel(text.slice(1, -1))
    if (items.length !== components.length) throw new Error(`The tuple needs ${components.length} values, got ${items.length}.`)
    return components.map((component, i) => castValue(component, items[i]))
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

function parseCast(text: string): ParsedInput {
  const [, kind, address, signature, ...rest] = shellWords(text)
  if (kind !== 'call' && kind !== 'send') return fail('A cast command must be `cast call` or `cast send`.')
  if (!address || !isAddress(address, { strict: false })) return fail('The contract address after `cast call` is not valid.')
  if (!signature || !signature.includes('(')) return fail('Missing the function signature, for example "transfer(address,uint256)".')
  const fn = parseSignature(signature)

  const args: string[] = []
  let from: Address | undefined
  let value: bigint | undefined
  let rpcUrl: string | undefined
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i]
    if (word === '--interactive') continue
    if (word === '--from' || word === '--value' || word === '--rpc-url') {
      const next = rest[++i]
      if (next === undefined) return fail(`${word} needs a value.`)
      if (word === '--from') {
        if (!isAddress(next, { strict: false })) return fail('--from is not a valid address.')
        from = next as Address
      } else if (word === '--value') {
        value = integer(next, '--value')
      } else {
        rpcUrl = next
      }
    } else if (word.startsWith('--')) {
      return fail(`The flag ${word} is not supported.`)
    } else {
      args.push(word)
    }
  }
  if (args.length !== fn.inputs.length) return fail(`${fn.name} takes ${fn.inputs.length} arguments, the command has ${args.length}.`)

  const data = encode(fn, fn.inputs.map((param, i) => castValue(param, args[i])))
  return { ok: true, input: { source: 'cast', from, to: address as Address, data, value, signature, write: kind === 'send', rpcUrl } }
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

  const data = encode(fn, fn.inputs.map((param, i) => castValue(param, argTexts[i])))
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

/** The sender a simulation runs from: the one the input names, else the connected wallet, else none. */
export const senderOf = (input: SimulationInput, connected?: Address): Address | undefined => input.from ?? connected

/** Runs the parsed transaction as an eth_call on the latest state, without sending it. */
export function simulateInput(client: SimClient, input: SimulationInput, connected?: Address): Promise<SimulationOutcome> {
  const tx: DappTransaction = { to: input.to, data: input.data, value: input.value === undefined ? undefined : toHex(input.value) }
  return simulateTransaction(client, senderOf(input, connected), tx)
}
