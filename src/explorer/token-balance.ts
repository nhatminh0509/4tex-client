import { concatHex, decodeFunctionResult, encodeFunctionData, keccak256, pad, parseAbi, parseUnits, toHex, type Address, type Hex } from 'viem'
import type { AccountOverride, SimClient, SlotValue } from '../bridge/simulate'

// Sets an ERC-20 balance for an account on a simulation, without a transfer. The slot that holds the balance is found by
// probing: each candidate slot is overwritten with a marker value and `balanceOf` is read back. The overwrite is a state
// override, so nothing is sent. Only the standard Solidity mapping layout is probed: keccak256(account . slot).

/** A token balance to set, in whole tokens (decimals allow a fraction). */
export type TokenBalance = { token: Address; account: Address; amount: string }

const ERC20 = parseAbi(['function balanceOf(address) view returns (uint256)', 'function decimals() view returns (uint8)'])
/** The mapping slots probed. Tokens that keep balances further down their storage are not found. */
export const MAX_PROBE_SLOT = 40
const MARKER = 2n ** 200n + 0x5eedn

/** The storage slot of `account` in a `mapping(address => …)` stored at `slot`. */
export const mappingSlot = (account: Address, slot: number): Hex =>
  keccak256(concatHex([pad(account, { size: 32 }), pad(toHex(slot), { size: 32 })]))

async function balanceWith(client: SimClient, token: Address, account: Address, stateDiff?: SlotValue[]): Promise<bigint | undefined> {
  try {
    const { data } = await client.call({
      to: token,
      data: encodeFunctionData({ abi: ERC20, functionName: 'balanceOf', args: [account] }),
      stateOverride: stateDiff ? [{ address: token, stateDiff }] : undefined,
    })
    return data ? decodeFunctionResult({ abi: ERC20, functionName: 'balanceOf', data }) : undefined
  } catch {
    return undefined
  }
}

/** The slot holding `account`'s balance of `token`, found by overwriting each probed slot and reading `balanceOf` back. */
export async function findBalanceSlot(client: SimClient, token: Address, account: Address): Promise<Hex | undefined> {
  const probes = Array.from({ length: MAX_PROBE_SLOT }, (_, i) => mappingSlot(account, i))
  const found = await Promise.all(probes.map(async (slot) => {
    const seen = await balanceWith(client, token, account, [{ slot, value: pad(toHex(MARKER), { size: 32 }) }])
    return seen === MARKER ? slot : undefined
  }))
  return found.find((slot) => slot !== undefined)
}

/** The state override that sets `balance` (a whole-token amount) for `account` of `token`, or why it cannot. */
export async function tokenBalanceOverride(client: SimClient, { token, account, amount }: TokenBalance):
  Promise<{ ok: true; override: AccountOverride } | { ok: false; error: string }> {
  const decimals = await client.call({ to: token, data: encodeFunctionData({ abi: ERC20, functionName: 'decimals' }) })
    .then(({ data }) => (data ? Number(decodeFunctionResult({ abi: ERC20, functionName: 'decimals', data })) : undefined))
    .catch(() => undefined)
  if (decimals === undefined) return { ok: false, error: `Could not read the decimals of token ${token}.` }
  // parseUnits rounds an extra decimal rather than refusing it, so the count is checked first.
  if ((amount.split('.')[1] ?? '').length > decimals) return { ok: false, error: `The amount has more decimals than token ${token} allows.` }
  const value = parseUnits(amount, decimals)
  const slot = await findBalanceSlot(client, token, account)
  if (!slot) return { ok: false, error: `Could not find the balance slot of token ${token}. Only tokens with the standard mapping layout are supported.` }
  return { ok: true, override: { address: token, stateDiff: [{ slot, value: pad(toHex(value), { size: 32 }) }] } }
}
