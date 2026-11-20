import { concatHex, encodeAbiParameters, toHex, zeroAddress, type Address, type Hex } from 'viem'

// universal-router contracts/libraries/Commands.sol. V2/V3 swap inputs follow the original router's
// 5-field layout (Dispatcher.sol at commit 5aefc7e), proven by tests/fork/v2-v3-layout.fork.test.ts.
export const COMMANDS = {
  V3_SWAP_EXACT_IN: 0x00,
  V3_SWAP_EXACT_OUT: 0x01,
  SWEEP: 0x04,
  V2_SWAP_EXACT_IN: 0x08,
  V2_SWAP_EXACT_OUT: 0x09,
  WRAP_ETH: 0x0b,
  UNWRAP_WETH: 0x0c,
  V4_SWAP: 0x10,
} as const

// v4-periphery ActionConstants (shared by the Universal Router's `map(recipient)`).
export const MSG_SENDER: Address = '0x0000000000000000000000000000000000000001'
export const ADDRESS_THIS: Address = '0x0000000000000000000000000000000000000002'

export type RouterStep = { command: number; input: Hex }
export type RouterPlan = { commands: Hex; inputs: Hex[]; value: bigint }

export function toRouterPlan(steps: RouterStep[], value: bigint): RouterPlan {
  return {
    commands: concatHex(steps.map((s) => toHex(s.command, { size: 1 }))),
    inputs: steps.map((s) => s.input),
    value,
  }
}

export const wrapEth = (recipient: Address, amount: bigint): RouterStep => ({
  command: COMMANDS.WRAP_ETH,
  input: encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [recipient, amount]),
})

export const unwrapWeth = (recipient: Address, amountMin: bigint): RouterStep => ({
  command: COMMANDS.UNWRAP_WETH,
  input: encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [recipient, amountMin]),
})

/** SWEEP of everything the router holds of `token` (zero address = native ETH) to `recipient`. */
export const sweepToken = (token: Address, recipient: Address): RouterStep => ({
  command: COMMANDS.SWEEP,
  input: encodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'uint256' }], [token, recipient, 0n]),
})

/** SWEEP of native ETH (token address zero) to `recipient`. */
export const sweepEth = (recipient: Address): RouterStep => sweepToken(zeroAddress, recipient)
