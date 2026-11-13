import { parseEventLogs, type Address, type Hex, type PublicClient, type TransactionReceipt } from 'viem'
import { erc20Abi, poolManagerAbi } from './abi'
import { isNative } from './pool-key'
import { revertDataOf } from './errors'

export type SwapEvent = {
  sender: Address
  amount0: bigint
  amount1: bigint
  sqrtPriceX96: bigint
  liquidity: bigint
  tick: number
  fee: number
}

/** PoolManager Swap events for this pool. amount0/amount1 are from the swapper's side: negative = paid into the pool. */
export function swapEventsFor(receipt: TransactionReceipt, poolManager: Address, poolId: Hex): SwapEvent[] {
  return parseEventLogs({ abi: poolManagerAbi, eventName: 'Swap', logs: receipt.logs })
    .filter((l) => l.address.toLowerCase() === poolManager.toLowerCase() && l.args.id.toLowerCase() === poolId.toLowerCase())
    .map(({ args }) => ({
      sender: args.sender, amount0: args.amount0, amount1: args.amount1, sqrtPriceX96: args.sqrtPriceX96,
      liquidity: args.liquidity, tick: args.tick, fee: args.fee,
    }))
}

/** Net ERC20 change for `owner` from Transfer logs in the receipt. */
export function erc20DeltaFromLogs(receipt: TransactionReceipt, token: Address, owner: Address): bigint {
  const o = owner.toLowerCase()
  return parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: receipt.logs })
    .filter((l) => l.address.toLowerCase() === token.toLowerCase())
    .reduce((sum, l) => sum + (l.args.to.toLowerCase() === o ? l.args.value : 0n) - (l.args.from.toLowerCase() === o ? l.args.value : 0n), 0n)
}

/**
 * Net change of `currency` for `owner` caused by the swap. For native ETH this is the balance difference
 * across the transaction's block with gas added back, so it is exact only when the owner sent no other
 * transaction in the same block. Returns undefined if the RPC cannot serve the previous block's balance.
 */
export async function userDelta(client: PublicClient, receipt: TransactionReceipt, currency: Address, owner: Address): Promise<bigint | undefined> {
  if (!isNative(currency)) return erc20DeltaFromLogs(receipt, currency, owner)
  try {
    const [before, after] = await Promise.all([
      client.getBalance({ address: owner, blockNumber: receipt.blockNumber - 1n }),
      client.getBalance({ address: owner, blockNumber: receipt.blockNumber }),
    ])
    const gas = receipt.from.toLowerCase() === owner.toLowerCase() ? receipt.gasUsed * receipt.effectiveGasPrice : 0n
    return after - before + gas
  } catch {
    return undefined
  }
}

/** Replays a reverted transaction against the parent block to recover its revert data. */
export async function revertDataOfTx(client: PublicClient, hash: Hex): Promise<Hex | undefined> {
  const tx = await client.getTransaction({ hash })
  try {
    await client.call({ account: tx.from, to: tx.to!, data: tx.input, value: tx.value, gas: tx.gas, blockNumber: tx.blockNumber! - 1n })
    return undefined
  } catch (err) {
    return revertDataOf(err)
  }
}
