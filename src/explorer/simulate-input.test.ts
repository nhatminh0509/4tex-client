import { describe, expect, it, vi } from 'vitest'
import { encodeFunctionData, parseAbiItem, type AbiFunction, type Address, type Hex } from 'viem'
import { castCommand } from './cast'
import { parseSignature, parseSimulationInput, senderOf, shellWords, simulateInput } from './simulate-input'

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
    expect(parseSimulationInput(`cast call ${TO} "f()" --block 5`)).toEqual({ ok: false, error: 'The flag --block is not supported.' })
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
