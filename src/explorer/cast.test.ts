import { describe, expect, it } from 'vitest'
import { parseAbiItem, type AbiFunction, type Address } from 'viem'
import { castCommand, shellQuote } from './cast'

const fn = (sig: string) => parseAbiItem(sig) as AbiFunction
const TO = '0x00000000000000000000000000000000000000cc' as Address
const FROM = '0x00000000000000000000000000000000000000AA' as Address

describe('castCommand', () => {
  it('writes a read as cast call with the signature and arguments in cast syntax', () => {
    const f = fn('function f(address to, uint256 amount, uint8[] list, (address who, bool ok) t)')
    const cmd = castCommand({
      write: false, address: TO, fn: f,
      args: [FROM, 10n ** 18n, [1, 2], { who: FROM, ok: true }],
      rpcUrl: 'https://rpc.example.org',
    })
    expect(cmd).toBe(`cast call ${TO} "f(address,uint256,uint8[],(address,bool))" ${FROM} 1000000000000000000 '[1,2]' '(${FROM},true)' --rpc-url https://rpc.example.org`)
  })

  it('adds the sender of a simulation and the value of a payable call', () => {
    const f = fn('function deposit() payable')
    expect(castCommand({ write: false, address: TO, fn: f, args: [], from: FROM, value: 5n })).toBe(`cast call ${TO} "deposit()" --from ${FROM} --value 5`)
  })

  it('writes a write as cast send, asking for the signer rather than putting a key in the command', () => {
    const f = fn('function transfer(address to, uint256 amount)')
    expect(castCommand({ write: true, address: TO, fn: f, args: [FROM, 1n], from: FROM, rpcUrl: 'https://rpc.example.org' }))
      .toBe(`cast send ${TO} "transfer(address,uint256)" ${FROM} 1 --rpc-url https://rpc.example.org --interactive`)
  })

  it('quotes text that the shell would read as special', () => {
    expect(shellQuote('hello world')).toBe("'hello world'")
    expect(shellQuote("it's")).toBe(`'it'\\''s'`)
    expect(shellQuote('')).toBe("''")
    expect(shellQuote('0xdead')).toBe('0xdead')
  })
})
