// Uniswap v2 constant-product quotes with the 0.3% fee (UniswapV2Library.getAmountOut / getAmountIn).

export class V2LiquidityError extends Error {}

export function v2AmountOut(amountIn: bigint, reserveIn: bigint, reserveOut: bigint): bigint {
  if (amountIn <= 0n) return 0n
  if (reserveIn <= 0n || reserveOut <= 0n) throw new V2LiquidityError('This pair has no liquidity.')
  const inWithFee = amountIn * 997n
  return (inWithFee * reserveOut) / (reserveIn * 1000n + inWithFee)
}

export function v2AmountIn(amountOut: bigint, reserveIn: bigint, reserveOut: bigint): bigint {
  if (amountOut <= 0n) return 0n
  if (reserveIn <= 0n || reserveOut <= 0n) throw new V2LiquidityError('This pair has no liquidity.')
  if (amountOut >= reserveOut) throw new V2LiquidityError('Not enough liquidity in this pair for that output.')
  return (reserveIn * amountOut * 1000n) / ((reserveOut - amountOut) * 997n) + 1n
}
