import { parseAbi, type Address, type PublicClient } from 'viem'

// v3-periphery IQuoterV2. Not view: it simulates the swap and reverts internally, so call via eth_call.
export const quoterV2Abi = parseAbi([
  'struct QuoteExactInputSingleParams { address tokenIn; address tokenOut; uint256 amountIn; uint24 fee; uint160 sqrtPriceLimitX96; }',
  'struct QuoteExactOutputSingleParams { address tokenIn; address tokenOut; uint256 amount; uint24 fee; uint160 sqrtPriceLimitX96; }',
  'function quoteExactInputSingle(QuoteExactInputSingleParams params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
  'function quoteExactOutputSingle(QuoteExactOutputSingleParams params) returns (uint256 amountIn, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
])

export async function quoteV3(
  client: PublicClient,
  quoter: Address,
  args: { tokenIn: Address; tokenOut: Address; fee: number; exactIn: boolean; amount: bigint },
): Promise<{ amount: bigint; gasEstimate: bigint }> {
  if (args.exactIn) {
    const { result } = await client.simulateContract({
      address: quoter, abi: quoterV2Abi, functionName: 'quoteExactInputSingle',
      args: [{ tokenIn: args.tokenIn, tokenOut: args.tokenOut, amountIn: args.amount, fee: args.fee, sqrtPriceLimitX96: 0n }],
    })
    return { amount: result[0], gasEstimate: result[3] }
  }
  const { result } = await client.simulateContract({
    address: quoter, abi: quoterV2Abi, functionName: 'quoteExactOutputSingle',
    args: [{ tokenIn: args.tokenIn, tokenOut: args.tokenOut, amount: args.amount, fee: args.fee, sqrtPriceLimitX96: 0n }],
  })
  return { amount: result[0], gasEstimate: result[3] }
}
