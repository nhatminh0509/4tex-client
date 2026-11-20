import { describe, expect, it, vi } from 'vitest'
import { concatHex, encodeFunctionData, keccak256, pad, parseAbi, toHex, type Address, type Hex } from 'viem'
import { mappingSlot, tokenBalanceOverride } from './token-balance'
import { simulateInput } from './simulate-input'

const TOKEN = '0x00000000000000000000000000000000000000d1' as Address
const ACCOUNT = '0x00000000000000000000000000000000000000a1' as Address
const TO = '0x00000000000000000000000000000000000000cc' as Address
const ERC20 = parseAbi(['function balanceOf(address) view returns (uint256)', 'function decimals() view returns (uint8)'])
const DECIMALS = encodeFunctionData({ abi: ERC20, functionName: 'decimals' })
const word = (n: bigint | number) => pad(toHex(n), { size: 32 })

/** A token whose balances are a `mapping(address => uint256)` at `balanceSlot`, as Solidity lays them out. */
function fakeToken(balanceSlot: number, decimals = 6) {
  const storage = new Map<Hex, Hex>()
  storage.set(keccak256(concatHex([pad(ACCOUNT, { size: 32 }), word(balanceSlot)])), word(1000))
  const call = vi.fn(async ({ to, data, stateOverride }: { to: Address; data: Hex; stateOverride?: { address: Address; stateDiff?: { slot: Hex; value: Hex }[] }[] }) => {
    if (to !== TOKEN) return { data: '0x' as Hex }
    if (data === DECIMALS) return { data: word(decimals) }
    const holder = ('0x' + data.slice(10 + 24)) as Address
    const slot = keccak256(concatHex([pad(holder, { size: 32 }), word(balanceSlot)]))
    const override = stateOverride?.find((o) => o.address === TOKEN)?.stateDiff?.find((d) => d.slot === slot)
    return { data: override?.value ?? storage.get(slot) ?? word(0) }
  })
  return { call, estimateGas: vi.fn(async () => 21000n) }
}

describe('tokenBalanceOverride', () => {
  it('finds the balance slot by probing and sets the amount in token units', async () => {
    const client = fakeToken(2)
    const result = await tokenBalanceOverride(client as never, { token: TOKEN, account: ACCOUNT, amount: '12.5' })
    expect(result).toEqual({ ok: true, override: { address: TOKEN, stateDiff: [{ slot: mappingSlot(ACCOUNT, 2), value: word(12500000n) }] } })
  })

  it('finds a balance stored further down, in a later slot', async () => {
    const result = await tokenBalanceOverride(fakeToken(9) as never, { token: TOKEN, account: ACCOUNT, amount: '1' })
    expect(result).toMatchObject({ ok: true, override: { stateDiff: [{ slot: mappingSlot(ACCOUNT, 9), value: word(1000000n) }] } })
  })

  it('says so when the balance is not in the slots it probes', async () => {
    const result = await tokenBalanceOverride(fakeToken(200) as never, { token: TOKEN, account: ACCOUNT, amount: '1' })
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/Could not find the balance slot/) })
  })

  it('refuses an amount with more decimals than the token has', async () => {
    const result = await tokenBalanceOverride(fakeToken(2, 6) as never, { token: TOKEN, account: ACCOUNT, amount: '0.0000001' })
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/more decimals/) })
  })
})

describe('simulateInput with token balances', () => {
  it('sets the token balance on the call, next to the other overrides', async () => {
    const client = fakeToken(2)
    const outcome = await simulateInput(client as never, { source: 'form', to: TO, data: '0x', tokens: [{ token: TOKEN, account: ACCOUNT, amount: '3' }] })
    expect(outcome).toMatchObject({ status: 'success' })
    const finalCall = client.call.mock.calls.at(-1)?.[0] as { to: Address; stateOverride: { address: Address; stateDiff: { slot: Hex; value: Hex }[] }[] }
    expect(finalCall.to).toBe(TO)
    expect(finalCall.stateOverride).toEqual([{ address: TOKEN, stateDiff: [{ slot: mappingSlot(ACCOUNT, 2), value: word(3000000n) }] }])
  })

  it('fails with the reason, and runs no call, when a token balance cannot be set', async () => {
    const client = fakeToken(200)
    const outcome = await simulateInput(client as never, { source: 'form', to: TO, data: '0x', tokens: [{ token: TOKEN, account: ACCOUNT, amount: '3' }] })
    expect(outcome).toMatchObject({ status: 'failed', reason: expect.stringMatching(/Could not find the balance slot/) })
    expect(client.call.mock.calls.some(([args]) => (args as { to: Address }).to === TO)).toBe(false)
  })
})
