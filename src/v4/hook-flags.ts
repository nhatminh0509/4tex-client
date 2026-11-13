import type { Address } from 'viem'

// Hook permission bits encoded in the low 14 bits of the hook address (v4-core Hooks.sol).
export const HOOK_FLAGS = [
  ['beforeInitialize', 13],
  ['afterInitialize', 12],
  ['beforeAddLiquidity', 11],
  ['afterAddLiquidity', 10],
  ['beforeRemoveLiquidity', 9],
  ['afterRemoveLiquidity', 8],
  ['beforeSwap', 7],
  ['afterSwap', 6],
  ['beforeDonate', 5],
  ['afterDonate', 4],
  ['beforeSwapReturnDelta', 3],
  ['afterSwapReturnDelta', 2],
  ['afterAddLiquidityReturnDelta', 1],
  ['afterRemoveLiquidityReturnDelta', 0],
] as const

export type HookFlag = (typeof HOOK_FLAGS)[number][0]

export function hookPermissions(hooks: Address): HookFlag[] {
  const bits = BigInt(hooks) & 0x3fffn
  return HOOK_FLAGS.filter(([, bit]) => (bits >> BigInt(bit)) & 1n).map(([name]) => name)
}
