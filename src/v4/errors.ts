import { BaseError, decodeErrorResult, isHex, parseAbi, sliceHex, type Abi, type Address, type Hex } from 'viem'
import { lowerAddress } from '../lib/address-case'

// Error fragments from v4-core (IPoolManager, Hooks, CustomRevert, Pool, TickMath, LPFeeLibrary,
// CurrencyLibrary, IProtocolFees, SafeCast), v4-periphery at the original router's version (IV4Router,
// DeltaResolver, BaseActionsRouter, SafeCallback), universal-router (IUniversalRouter, Dispatcher,
// Payments) and Permit2 (IAllowanceTransfer, PermitErrors). Error(string) and Panic(uint256) are built in.
export const KNOWN_ERRORS_ABI = parseAbi([
  'error WrappedError(address target, bytes4 selector, bytes reason, bytes details)',
  'error AllowanceExpired(uint256 deadline)',
  'error AlreadyUnlocked()',
  'error BalanceTooLow()',
  'error CurrenciesOutOfOrderOrEqual(address currency0, address currency1)',
  'error CurrencyNotSettled()',
  'error DeltaNotNegative(address currency)',
  'error DeltaNotPositive(address currency)',
  'error ETHNotAccepted()',
  'error ExcessiveInvalidation()',
  'error ExecutionFailed(uint256 commandIndex, bytes message)',
  'error HookAddressNotValid(address hooks)',
  'error HookCallFailed()',
  'error HookDeltaExceedsSwapAmount()',
  'error InputLengthMismatch()',
  'error InsufficientAllowance(uint256 amount)',
  'error InsufficientBalance()',
  'error InsufficientETH()',
  'error InsufficientToken()',
  'error InvalidCaller()',
  'error InvalidCommandType(uint256 commandType)',
  'error InvalidEthSender()',
  'error InvalidFeeForExactOut()',
  'error InvalidHookResponse()',
  'error InvalidNonce()',
  'error InvalidPortion()',
  'error InvalidSqrtPrice(uint160 sqrtPriceX96)',
  'error InvalidTick(int24 tick)',
  'error LPFeeTooLarge(uint24 fee)',
  'error LengthMismatch()',
  'error ManagerLocked()',
  'error MustClearExactPositiveDelta()',
  'error NoLiquidityToReceiveFees()',
  'error NonzeroNativeValue()',
  'error NotPoolManager()',
  'error PoolAlreadyInitialized()',
  'error PoolNotInitialized()',
  'error PriceLimitAlreadyExceeded(uint160 sqrtPriceCurrentX96, uint160 sqrtPriceLimitX96)',
  'error PriceLimitOutOfBounds(uint160 sqrtPriceLimitX96)',
  'error ProtocolFeeCurrencySynced()',
  'error ProtocolFeeTooLarge(uint24 fee)',
  'error SafeCastOverflow()',
  'error SignatureExpired(uint256 signatureDeadline)',
  'error SwapAmountCannotBeZero()',
  'error TickSpacingTooLarge(int24 tickSpacing)',
  'error TickSpacingTooSmall(int24 tickSpacing)',
  'error TransactionDeadlinePassed()',
  'error UnauthorizedDynamicLPFeeUpdate()',
  'error UnsupportedAction(uint256 action)',
  'error V4TooLittleReceived(uint256 minAmountOutReceived, uint256 amountReceived)',
  'error V4TooMuchRequested(uint256 maxAmountInRequested, uint256 amountRequested)',
  // Universal Router v2/v3 modules and payments (commit 5aefc7e).
  'error V2TooLittleReceived()',
  'error V2TooMuchRequested()',
  'error V2InvalidPath()',
  'error InvalidReserves()',
  'error InvalidPath()',
  'error V3InvalidSwap()',
  'error V3TooLittleReceived()',
  'error V3TooMuchRequested()',
  'error V3InvalidAmountOut()',
  'error V3InvalidCaller()',
  'error SliceOutOfBounds()',
  // V4Quoter (BaseV4Quoter, QuoterRevert): non-quote reverts are wrapped in UnexpectedRevertBytes.
  'error UnexpectedRevertBytes(bytes revertData)',
  'error NotEnoughLiquidity(bytes32 poolId)',
  'error QuoteSwap(uint256 amount)',
  'error NotSelf()',
  'error UnexpectedCallSuccess()',
])

/** Errors whose last argument is the inner revert data to keep decoding. */
const WRAPPERS: Record<string, (args: readonly unknown[]) => Hex> = {
  ExecutionFailed: (a) => a[1] as Hex,
  UnexpectedRevertBytes: (a) => a[0] as Hex,
}

export type RevertFrame = {
  /** Contract that reverted, when known from a WrappedError. */
  target?: Address
  /** Function selector that was being called on `target`, when wrapped. */
  calledSelector?: Hex
  name: string
  args: readonly unknown[]
  raw: Hex
}

/** Decodes revert data into frames, outermost first, unwrapping WrappedError, ExecutionFailed and UnexpectedRevertBytes. */
export function decodeRevert(data: Hex, extraAbis: Abi[] = []): RevertFrame[] {
  const abi = [...KNOWN_ERRORS_ABI, ...extraAbis.flat().filter((item) => item.type === 'error')] as Abi
  const frames: RevertFrame[] = []
  let current: Hex | undefined = data
  let context: Pick<RevertFrame, 'target' | 'calledSelector'> = {}
  for (let depth = 0; current && depth < 8; depth++) {
    if (current === '0x' || current.length < 10) {
      frames.push({ ...context, name: current === '0x' ? 'empty revert' : 'malformed revert data', args: [], raw: current })
      break
    }
    let decoded
    try {
      decoded = decodeErrorResult({ abi, data: current })
    } catch {
      frames.push({ ...context, name: `unknown error ${sliceHex(current, 0, 4)}`, args: [], raw: current })
      break
    }
    frames.push({ ...context, name: decoded.errorName, args: decoded.args ?? [], raw: current })
    context = {}
    if (decoded.errorName === 'WrappedError') {
      const [target, selector, reason] = decoded.args as readonly [Address, Hex, Hex, Hex]
      context = { target, calledSelector: selector }
      current = reason
    } else if (WRAPPERS[decoded.errorName]) {
      current = WRAPPERS[decoded.errorName](decoded.args ?? [])
    } else {
      current = undefined
    }
  }
  return frames
}

/** Finds raw revert data inside a viem error (simulation or eth_call). */
export function revertDataOf(err: unknown): Hex | undefined {
  if (!(err instanceof BaseError)) return undefined
  let found: Hex | undefined
  err.walk((e) => {
    const candidate = (e as { raw?: unknown }).raw ?? (e as { data?: unknown }).data
    if (typeof candidate === 'string' && isHex(candidate)) {
      found = candidate
      return true
    }
    const nested = (candidate as { data?: unknown } | undefined)?.data
    if (typeof nested === 'string' && isHex(nested)) {
      found = nested
      return true
    }
    return false
  })
  return found
}

export function formatFrame(f: RevertFrame): string {
  const args = f.args.map((a) => (typeof a === 'bigint' ? a.toString() : lowerAddress(String(a)))).join(', ')
  const where = f.target ? ` in ${lowerAddress(f.target)}${f.calledSelector ? ` (call ${f.calledSelector})` : ''}` : ''
  return `${f.name}(${args})${where}`
}
