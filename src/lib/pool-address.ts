import { encodeAbiParameters, getAddress, getCreate2Address, keccak256, type Address, type Hex } from 'viem'
import { type PoolKey } from '../v4/pool-key'

/** keccak256 of the init code of a Uniswap v3 pool (v3-core UniswapV3Pool), shared by every canonical v3 factory. */
export const V3_POOL_INIT_CODE_HASH: Hex = '0xe34f199b19b2b4f47f68442619d555527d244f78a3297ea89325f843f87b8b54'

/** The largest fee a Uniswap v3 pool can have: `uint24`, in pips (1e6 = 100%). */
export const V3_MAX_FEE = 0xffffff

/** The words of a text typed as addresses: separated by spaces, commas, semicolons or line breaks. */
export const splitAddresses = (text: string): string[] => text.split(/[\s,;]+/).filter(Boolean)

/** The addresses in ascending numeric order, the order Uniswap uses for token0 and token1 (and currency0 and currency1). Checksummed. */
export function sortAddresses(addresses: readonly string[]): Address[] {
  return addresses
    .map((a) => getAddress(a))
    .sort((a, b) => {
      const x = BigInt(a)
      const y = BigInt(b)
      return x < y ? -1 : x > y ? 1 : 0
    })
}

/** The address of the Uniswap v3 pool of two tokens and a fee, computed with CREATE2 from the factory. The pool exists only once it was created. */
export function v3PoolAddress(factory: Address, tokenA: Address, tokenB: Address, fee: number): Address {
  const [token0, token1] = sortAddresses([tokenA, tokenB])
  if (token0 === token1) throw new Error('The two tokens must be different')
  const salt = keccak256(encodeAbiParameters(
    [{ type: 'address' }, { type: 'address' }, { type: 'uint24' }],
    [token0, token1, fee],
  ))
  return getCreate2Address({ from: factory, salt, bytecodeHash: V3_POOL_INIT_CODE_HASH })
}

/** A Uniswap v4 PoolKey from two currencies in any order: the lower address becomes currency0. */
export function v4PoolKey(currencyA: Address, currencyB: Address, fee: number, tickSpacing: number, hooks: Address): PoolKey {
  const [currency0, currency1] = sortAddresses([currencyA, currencyB])
  return { currency0, currency1, fee, tickSpacing, hooks: getAddress(hooks) }
}
