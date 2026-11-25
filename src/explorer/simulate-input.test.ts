import { describe, expect, it, vi } from 'vitest'
import { encodeFunctionData, parseAbiItem, type AbiFunction, type Address, type Hex } from 'viem'
import { castCommand } from './cast'
import { abiFunctions, callOf, encodeCall, formOf, parseAbiList, parseFormInput, parseSignature, parseSimulationInput, senderOf, shellWords, signatureOf, simulateInput } from './simulate-input'

const TO = '0x00000000000000000000000000000000000000cc' as Address
const FROM = '0x00000000000000000000000000000000000000AA' as Address
const CONNECTED = '0x00000000000000000000000000000000000000bb' as Address
const transfer = parseAbiItem('function transfer(address to, uint256 amount)') as AbiFunction
const expectOk = (text: string) => {
  const parsed = parseSimulationInput(text)
  if (!parsed.ok) throw new Error(parsed.error)
  return parsed.input
}

describe('shellWords', () => {
  it('splits on spaces and keeps quoted text as one word', () => {
    expect(shellWords(`cast call 0xab "f(uint256)" '[1, 2]' a\\ b`)).toEqual(['cast', 'call', '0xab', 'f(uint256)', '[1, 2]', 'a b'])
  })

  it('reports an unclosed quote', () => {
    expect(() => shellWords(`cast call "f(uint256)`)).toThrow()
  })
})

describe('cast command input', () => {
  it('reads back the calldata of a command that castCommand wrote', () => {
    const cmd = castCommand({ write: false, address: TO, fn: transfer, args: [FROM, 100n], from: FROM, value: 5n, rpcUrl: 'https://rpc.example.org' })
    const input = expectOk(cmd)
    expect(input).toMatchObject({ source: 'cast', to: TO, from: FROM, value: 5n, write: false, rpcUrl: 'https://rpc.example.org', signature: 'transfer(address,uint256)' })
    expect(input.data).toBe(encodeFunctionData({ abi: [transfer], functionName: 'transfer', args: [FROM, 100n] }))
  })

  it('reads arrays and tuples written in cast syntax', () => {
    const fn = parseSignature('f(address,uint8[],(address,bool))')
    const args = [FROM, [1, 2], { who: FROM, ok: true }]
    const cmd = castCommand({ write: false, address: TO, fn: parseAbiItem('function f(address to, uint8[] list, (address who, bool ok) t)') as AbiFunction, args })
    const input = expectOk(cmd)
    expect(input.data).toBe(encodeFunctionData({ abi: [fn], functionName: 'f', args: [FROM, [1, 2], [FROM, true]] }))
  })

  it('marks cast send as a write and ignores --interactive', () => {
    const cmd = castCommand({ write: true, address: TO, fn: transfer, args: [FROM, 1n] })
    expect(expectOk(cmd)).toMatchObject({ write: true })
  })

  it('reports a wrong number of arguments', () => {
    expect(parseSimulationInput(`cast call ${TO} "transfer(address,uint256)" ${FROM}`)).toEqual({ ok: false, error: 'transfer takes 2 arguments, the command has 1.' })
  })

  it('reports a value that is not an address', () => {
    const parsed = parseSimulationInput(`cast call ${TO} "transfer(address,uint256)" 0x1234 1`)
    expect(parsed.ok).toBe(false)
  })

  it('reports an unsupported flag', () => {
    expect(parseSimulationInput(`cast call ${TO} "f()" --nonce 5`)).toEqual({ ok: false, error: 'The flag --nonce is not supported.' })
  })
})

describe('cast command with flags first and raw calldata', () => {
  const CALLDATA = '0x11fb3745262d19b560aef3cd7f0f9a85f3437d1bd1431c671bf388ce14ec85079'

  it('reads a command that puts --trace and --rpc-url before the address and sends calldata as it is', () => {
    const input = expectOk(`cast call --trace --rpc-url https://rpc.example.org ${TO} ${CALLDATA} --from ${FROM}`)
    expect(input).toMatchObject({ source: 'cast', to: TO, from: FROM, data: CALLDATA, trace: true, rpcUrl: 'https://rpc.example.org', write: false })
    expect(input.signature).toBeUndefined()
  })

  it('reads --block and --gas-limit', () => {
    expect(expectOk(`cast call ${TO} ${CALLDATA} --block 19000000 --gas-limit 90000`)).toMatchObject({ blockNumber: 19000000n, gas: 90000n })
  })

  it('leaves the block out for latest', () => {
    expect(expectOk(`cast call ${TO} ${CALLDATA} --block latest`).blockNumber).toBeUndefined()
  })

  it('rejects calldata that is followed by arguments', () => {
    expect(parseSimulationInput(`cast call ${TO} ${CALLDATA} 1`)).toEqual({ ok: false, error: 'Calldata takes no arguments: put the encoded arguments in the calldata.' })
  })
})

describe('transaction input', () => {
  it('reads a transaction object as a dapp sends it', () => {
    const input = expectOk(JSON.stringify({ from: FROM, to: TO, data: '0xa9059cbb', value: '0x10' }))
    expect(input).toEqual({ source: 'tx', from: FROM, to: TO, data: '0xa9059cbb', value: 16n })
  })

  it('reads input as well as data, and an empty call as 0x', () => {
    expect(expectOk(JSON.stringify({ to: TO, input: '0x1234' })).data).toBe('0x1234')
    expect(expectOk(JSON.stringify({ to: TO })).data).toBe('0x')
  })

  it('needs a destination', () => {
    expect(parseSimulationInput(JSON.stringify({ data: '0x' })).ok).toBe(false)
  })

  it('needs hex data', () => {
    expect(parseSimulationInput(JSON.stringify({ to: TO, data: 'hello' })).ok).toBe(false)
  })
})

describe('viem error input', () => {
  // The text viem 2.57 prints for a failed contract call, copied from its output.
  const error = [
    'An unknown error occurred while executing the contract function "transfer".',
    '',
    'Contract Call:',
    '  address:   0x00000000000000000000000000000000000000dd',
    '  function:  transfer(address to, uint256 amount)',
    '  args:              (0x00000000000000000000000000000000000000cc, 100)',
    '  sender:    0x00000000000000000000000000000000000000aa',
    '',
    'Details: execution reverted',
    'Version: viem@2.57.19',
  ].join('\n')

  it('reads the address, function, arguments and sender of the call', () => {
    expect(expectOk(error)).toEqual({
      source: 'viem',
      from: FROM.toLowerCase(),
      to: '0x00000000000000000000000000000000000000dd',
      data: encodeFunctionData({ abi: [transfer], functionName: 'transfer', args: [TO, 100n] }),
      signature: 'transfer(address to, uint256 amount)',
    })
  })

  it('reads a list argument that contains commas', () => {
    const log = [
      'Contract Call:',
      `  address:   ${TO}`,
      '  function:  f(uint8[] list, bool ok)',
      '  args:              ([1, 2], true)',
    ].join('\n')
    const fn = parseSignature('f(uint8[],bool)')
    expect(expectOk(log).data).toBe(encodeFunctionData({ abi: [fn], functionName: 'f', args: [[1, 2], true] }))
  })

  it('reports a log without the call address', () => {
    expect(parseSimulationInput('Contract Call:\n  function:  f()\n').ok).toBe(false)
  })
})

describe('input that is none of the three', () => {
  it('says what it accepts', () => {
    expect(parseSimulationInput('hello world')).toEqual({ ok: false, error: 'Unrecognised input. Paste a cast command, a transaction JSON or a viem error log.' })
  })
})

describe('simulateInput', () => {
  const input = expectOk(JSON.stringify({ to: TO, data: '0x' }))
  const client = () => ({
    call: vi.fn(async () => ({ data: '0x' as Hex })),
    estimateGas: vi.fn(async () => 21000n),
  })

  it('takes the sender the input names over the connected wallet', () => {
    expect(senderOf({ ...input, from: FROM }, CONNECTED)).toBe(FROM)
    expect(senderOf(input, CONNECTED)).toBe(CONNECTED)
    expect(senderOf(input)).toBeUndefined()
  })

  it('runs the call from the connected wallet when the input has no sender', async () => {
    const c = client()
    const outcome = await simulateInput(c, input, CONNECTED)
    expect(outcome).toMatchObject({ status: 'success', returnData: '0x' })
    expect(c.call).toHaveBeenCalledWith(expect.objectContaining({ account: CONNECTED, to: TO, data: '0x' }))
  })

  it('runs without a sender when there is no wallet', async () => {
    const c = client()
    await simulateInput(c, input, undefined)
    expect(c.call).toHaveBeenCalledWith(expect.objectContaining({ account: undefined }))
  })
})

describe('form input', () => {
  const form = { from: '', to: TO, value: '', unit: 'wei' as const, gas: '', block: '', data: '' }

  it('reads a call to an address with the value in the chosen unit', () => {
    const input = parseFormInput({ ...form, from: FROM, value: '1.5', unit: 'ether', gas: '90000', block: '19000000', data: '0x1234' })
    if (!input.ok) throw new Error(input.error)
    expect(input.input).toEqual({ source: 'form', from: FROM, to: TO, data: '0x1234', value: 1500000000000000000n, gas: 90000n, blockNumber: 19000000n })
  })

  it('treats empty fields as left out and latest as the latest block', () => {
    expect(parseFormInput({ ...form, block: 'latest', value: '5', unit: 'gwei' })).toEqual({
      ok: true,
      input: { source: 'form', from: undefined, to: TO, data: '0x', value: 5000000000n, gas: undefined, blockNumber: undefined },
    })
  })

  it('needs a To address', () => {
    expect(parseFormInput({ ...form, to: '' })).toEqual({ ok: false, error: 'Enter the To address: a contract deployment is not simulated here.' })
  })

  it('rejects a value with more decimals than the unit allows', () => {
    expect(parseFormInput({ ...form, value: '0.5', unit: 'wei' })).toEqual({ ok: false, error: 'Value has more decimals than wei allows.' })
  })

  it('rejects a block that is neither a number nor latest', () => {
    expect(parseFormInput({ ...form, block: 'safe' }).ok).toBe(false)
  })

  it('sets balances in ETH and nonces, one entry per address, and skips empty rows', () => {
    const parsed = parseFormInput({
      ...form,
      overrides: [
        { address: FROM, kind: 'balance', value: '2.5' },
        { address: FROM.toLowerCase(), kind: 'nonce', value: '7' },
        { address: '', kind: 'balance', value: '' },
      ],
    })
    if (!parsed.ok) throw new Error(parsed.error)
    expect(parsed.input.overrides).toEqual([{ address: FROM, balance: 2500000000000000000n, nonce: 7 }])
  })

  it('refuses a balance row without a valid address, a nonce that is not whole, and a balance with too many decimals', () => {
    expect(parseFormInput({ ...form, overrides: [{ address: 'nope', kind: 'balance', value: '1' }] })).toEqual({ ok: false, error: 'Each balance or nonce row needs a valid address.' })
    expect(parseFormInput({ ...form, overrides: [{ address: FROM, kind: 'nonce', value: '1.5' }] })).toEqual({ ok: false, error: 'A nonce must be a whole number.' })
    expect(parseFormInput({ ...form, overrides: [{ address: FROM, kind: 'balance', value: '0.0000000000000000001' }] }).ok).toBe(false)
  })

  it('passes the balance and nonce rows to the call as state overrides', async () => {
    const parsed = parseFormInput({ ...form, overrides: [{ address: FROM, kind: 'balance', value: '1' }] })
    if (!parsed.ok) throw new Error(parsed.error)
    const c = { call: vi.fn(async () => ({ data: '0x' as Hex })), estimateGas: vi.fn(async () => 21000n) }
    await simulateInput(c as never, parsed.input, undefined)
    expect(c.call).toHaveBeenCalledWith(expect.objectContaining({ stateOverride: [{ address: FROM, balance: 1000000000000000000n }] }))
  })
})

describe('every form of a cast command', () => {
  const sig = (text: string) => parseSimulationInput(text)

  it('reads --flag=value as well as --flag value', () => {
    const input = expectOk(`cast call --from=${FROM} ${TO} 0x1234`)
    expect(input).toMatchObject({ from: FROM, data: '0x1234' })
  })

  it('reads the short aliases -f, -r, -B, -l and -t', () => {
    const input = expectOk(`cast call -t -f ${FROM} -r https://rpc.example.org -B 19000000 -l 90000 ${TO} 0x1234`)
    expect(input).toMatchObject({ from: FROM, rpcUrl: 'https://rpc.example.org', blockNumber: 19000000n, gas: 90000n, trace: true })
  })

  it('reads values with a unit, a plain wei amount and a hex amount', () => {
    expect(expectOk(`cast call ${TO} 0x12 --value 1.5ether`).value).toBe(1500000000000000000n)
    expect(expectOk(`cast call ${TO} 0x12 --value 2gwei`).value).toBe(2000000000n)
    expect(expectOk(`cast call ${TO} 0x12 --value 1000`).value).toBe(1000n)
    expect(expectOk(`cast call ${TO} 0x12 --value 0x10`).value).toBe(16n)
  })

  it('rejects a value with more decimals than its unit', () => {
    expect(sig(`cast call ${TO} 0x12 --value 0.5wei`)).toEqual({ ok: false, error: '--value has more decimals than wei allows.' })
  })

  it('reads block earliest as block 0, and refuses a block tag it cannot run', () => {
    expect(expectOk(`cast call ${TO} 0x12 --block earliest`).blockNumber).toBe(0n)
    expect(sig(`cast call ${TO} 0x12 --block pending`).ok).toBe(false)
  })

  it('reads a signature that also names its return types', () => {
    const input = expectOk(`cast call ${TO} "balanceOf(address)(uint256)" ${FROM}`)
    const balanceOf = parseAbiItem('function balanceOf(address owner)') as AbiFunction
    expect(input.data).toBe(encodeFunctionData({ abi: [balanceOf], functionName: 'balanceOf', args: [FROM] }))
    expect(input.signature).toBe('balanceOf(address)')
  })

  it('sends an empty signature as empty calldata', () => {
    expect(expectOk(`cast call ${TO} ""`)).toMatchObject({ to: TO, data: '0x' })
  })

  it('reads a negative argument after the -- separator', () => {
    const input = expectOk(`cast call ${TO} "f(int256)" -- -1`)
    const f = parseSignature('f(int256)')
    expect(input.data).toBe(encodeFunctionData({ abi: [f], functionName: 'f', args: [-1n] }))
  })

  it('reads cast call --create with bytecode and no to', () => {
    const input = expectOk('cast call --create 0x6080604052')
    expect(input).toMatchObject({ to: undefined, data: '0x6080604052' })
  })

  it('refuses constructor arguments with --create', () => {
    expect(sig('cast call --create 0x6080 "f(uint256)" 1').ok).toBe(false)
  })

  it('reads and drops signer flags, so the key never reaches the input', () => {
    const key = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d'
    const input = expectOk(`cast send --private-key ${key} ${TO} "f()" --interactive`)
    expect(input).toMatchObject({ write: true, to: TO })
    expect(JSON.stringify(input)).not.toContain(key)
  })

  it('refuses an RPC that is not an http URL', () => {
    expect(sig(`cast call --rpc-url mainnet ${TO} 0x12`)).toEqual({ ok: false, error: '--rpc-url must be an http or https URL. Environment variables and aliases are not read.' })
    expect(sig(`cast call --rpc-url $ETH_RPC_URL ${TO} 0x12`).ok).toBe(false)
  })
})

describe('the form filled from a parsed input', () => {
  it('carries the parsed call into the form fields, so the form can be checked before it runs', () => {
    const parsed = parseSimulationInput(`cast call --rpc-url https://rpc.example.com --from ${FROM} --value 1.5ether --block 19000000 ${TO} "balanceOf(address)(uint256)" ${FROM}`)
    if (!parsed.ok) throw new Error(parsed.error)
    const fields = formOf(parsed.input)
    expect(fields).toMatchObject({ from: FROM, to: TO, value: '1500000000000000000', unit: 'wei', gas: '', block: '19000000', rpc: 'https://rpc.example.com' })
    expect(parseFormInput(fields)).toMatchObject({ ok: true, input: { to: TO, data: parsed.input.data, rpcUrl: 'https://rpc.example.com', blockNumber: 19000000n } })
  })

  it('leaves the fields empty when the input names nothing', () => {
    const parsed = parseSimulationInput(`cast call ${TO} 0x`)
    if (!parsed.ok) throw new Error(parsed.error)
    expect(formOf(parsed.input)).toMatchObject({ from: '', value: '', gas: '', block: '', rpc: '' })
  })

  it('refuses an RPC that is not an http or https URL', () => {
    expect(parseFormInput({ from: '', to: TO, value: '', unit: 'wei', gas: '', block: '', data: '', rpc: 'mainnet' })).toEqual({ ok: false, error: 'RPC must be an http or https URL.' })
  })
})

describe('reading several ABIs', () => {
  it('reads one signature list, or one JSON ABI, as a single ABI', () => {
    expect(parseAbiList('function balanceOf(address) returns (uint256)\nerror Nope()')).toMatchObject({ abis: [expect.any(Array)] })
    expect(parseAbiList('[{"type":"error","name":"Nope","inputs":[]}]')).toMatchObject({ abis: [expect.any(Array)] })
  })

  it('reads ABIs separated by a blank line as separate ABIs', () => {
    const result = parseAbiList('error Nope()\n\n[{"type":"error","name":"Other","inputs":[]}]')
    expect(result.error).toBeUndefined()
    expect(result.abis).toHaveLength(2)
  })

  it('names the part that does not parse', () => {
    expect(parseAbiList('error Nope()\n\nnot an abi (((').error).toMatch(/^Not a JSON ABI/)
  })

  it('reads an empty box as no ABI', () => {
    expect(parseAbiList('  ')).toEqual({ abis: [] })
  })
})

describe('a function picked from the ABI', () => {
  const abi = parseAbiList('function transfer(address to, uint256 amount) returns (bool)').abis
  const [fn] = abiFunctions(abi)

  it('builds the calldata from the argument texts', () => {
    expect(encodeCall(fn, [FROM, '1000'])).toEqual({ data: encodeFunctionData({ abi: [transfer], functionName: 'transfer', args: [FROM, 1000n] }) })
  })

  it('says why an argument text does not fit its type', () => {
    expect(encodeCall(fn, [FROM, 'lots'])).toEqual({ error: expect.stringMatching(/not a number/) })
  })

  it('reads a calldata back into the function and its argument texts', () => {
    const data = encodeFunctionData({ abi: [transfer], functionName: 'transfer', args: [FROM, 1000n] })
    expect(signatureOf(fn)).toBe('transfer(address,uint256)')
    expect(callOf([fn], data)).toEqual({ signature: 'transfer(address,uint256)', args: [FROM, '1000'] })
  })

  it('finds no function for a calldata the ABI does not describe', () => {
    expect(callOf([fn], '0x12345678')).toBeUndefined()
    expect(callOf([fn], 'not hex')).toBeUndefined()
  })
})
