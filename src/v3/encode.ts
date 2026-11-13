import { encodeAbiParameters, encodePacked, type Address } from 'viem'
import { COMMANDS, type RouterStep } from '../router/commands'

const V3_INPUT = [{ type: 'address' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'bytes' }, { type: 'bool' }] as const

/**
 * One V3 swap step (5-field layout of the original router). Exact-output paths are encoded from the
 * output token back to the input token, as V3SwapRouter decodes them.
 */
export function v3SwapStep(args: {
  exactIn: boolean
  tokenIn: Address
  tokenOut: Address
  fee: number
  recipient: Address
  amount: bigint
  limit: bigint
  payerIsUser: boolean
}): RouterStep {
  const path = args.exactIn
    ? encodePacked(['address', 'uint24', 'address'], [args.tokenIn, args.fee, args.tokenOut])
    : encodePacked(['address', 'uint24', 'address'], [args.tokenOut, args.fee, args.tokenIn])
  return {
    command: args.exactIn ? COMMANDS.V3_SWAP_EXACT_IN : COMMANDS.V3_SWAP_EXACT_OUT,
    input: encodeAbiParameters(V3_INPUT, [args.recipient, args.amount, args.limit, path, args.payerIsUser]),
  }
}
