import { encodeAbiParameters, type Address } from 'viem'
import { COMMANDS, type RouterStep } from '../router/commands'

// The router decodes the path with toAddressArray(3), so it is ABI-encoded as address[].
const V2_INPUT = [{ type: 'address' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'address[]' }, { type: 'bool' }] as const

/** One V2 swap step (5-field layout of the original router). The path is [tokenIn, tokenOut] for both modes. */
export function v2SwapStep(args: {
  exactIn: boolean
  tokenIn: Address
  tokenOut: Address
  recipient: Address
  amount: bigint
  limit: bigint
  payerIsUser: boolean
}): RouterStep {
  return {
    command: args.exactIn ? COMMANDS.V2_SWAP_EXACT_IN : COMMANDS.V2_SWAP_EXACT_OUT,
    input: encodeAbiParameters(V2_INPUT, [args.recipient, args.amount, args.limit, [args.tokenIn, args.tokenOut], args.payerIsUser]),
  }
}
