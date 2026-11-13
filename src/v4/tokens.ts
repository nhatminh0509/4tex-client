import type { Address, Chain, PublicClient } from 'viem'
import { erc20Abi } from './abi'
import { isNative } from './pool-key'

export type TokenInfo = { address: Address; symbol: string; decimals: number }

export async function fetchTokenInfo(client: PublicClient, chain: Chain, address: Address): Promise<TokenInfo> {
  if (isNative(address)) return { address, symbol: chain.nativeCurrency.symbol, decimals: chain.nativeCurrency.decimals }
  const [symbol, decimals] = await Promise.all([
    client.readContract({ address, abi: erc20Abi, functionName: 'symbol' }).catch(() => `${address.slice(0, 6)}…`),
    client.readContract({ address, abi: erc20Abi, functionName: 'decimals' }),
  ])
  return { address, symbol, decimals }
}

export async function balanceOf(client: PublicClient, token: Address, owner: Address): Promise<bigint> {
  if (isNative(token)) return client.getBalance({ address: owner })
  return client.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [owner] })
}
