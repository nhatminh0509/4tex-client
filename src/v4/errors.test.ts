import { describe, expect, it } from 'vitest'
import { encodeErrorResult, parseAbi, type Hex } from 'viem'
import { KNOWN_ERRORS_ABI, decodeRevert, formatFrame } from './errors'

const HOOK = '0x00000000000000000000000000000000000000C0'
const hookAbi = parseAbi(['error Blocked()', 'error NotWhitelisted(address user)'])

const wrapped = (inner: Hex) =>
  encodeErrorResult({
    abi: KNOWN_ERRORS_ABI,
    errorName: 'WrappedError',
    args: [HOOK, '0x575e24b4', inner, encodeErrorResult({ abi: KNOWN_ERRORS_ABI, errorName: 'HookCallFailed' })],
  })

describe('decodeRevert', () => {
  it('unwraps a hook custom error from WrappedError when the hook ABI is supplied', () => {
    const inner = encodeErrorResult({ abi: hookAbi, errorName: 'Blocked' })
    const frames = decodeRevert(wrapped(inner), [hookAbi])
    expect(frames.map((f) => f.name)).toEqual(['WrappedError', 'Blocked'])
    expect(frames[1].target).toBe(HOOK)
    expect(frames[1].calledSelector).toBe('0x575e24b4')
    expect(formatFrame(frames[1])).toBe(`Blocked() in ${HOOK.toLowerCase()} (call 0x575e24b4)`)
  })

  it('reports an unknown selector when the hook ABI is missing', () => {
    const inner = encodeErrorResult({ abi: hookAbi, errorName: 'NotWhitelisted', args: [HOOK] })
    const frames = decodeRevert(wrapped(inner))
    expect(frames[1].name).toMatch(/^unknown error 0x/)
  })

  it('unwraps the router ExecutionFailed into the V4Router error', () => {
    const inner = encodeErrorResult({ abi: KNOWN_ERRORS_ABI, errorName: 'V4TooLittleReceived', args: [100n, 90n] })
    const outer = encodeErrorResult({ abi: KNOWN_ERRORS_ABI, errorName: 'ExecutionFailed', args: [0n, inner] })
    const frames = decodeRevert(outer)
    expect(frames.map((f) => f.name)).toEqual(['ExecutionFailed', 'V4TooLittleReceived'])
    expect(frames[1].args).toEqual([100n, 90n])
  })

  it('unwraps a Quoter UnexpectedRevertBytes down to the hook error', () => {
    const inner = encodeErrorResult({ abi: hookAbi, errorName: 'Blocked' })
    const outer = encodeErrorResult({ abi: KNOWN_ERRORS_ABI, errorName: 'UnexpectedRevertBytes', args: [wrapped(inner)] })
    const frames = decodeRevert(outer, [hookAbi])
    expect(frames.map((f) => f.name)).toEqual(['UnexpectedRevertBytes', 'WrappedError', 'Blocked'])
    expect(frames[2].target).toBe(HOOK)
  })

  it('decodes Error(string)', () => {
    const data = encodeErrorResult({ abi: parseAbi(['error Error(string)']), errorName: 'Error', args: ['STF'] })
    expect(decodeRevert(data)[0]).toMatchObject({ name: 'Error', args: ['STF'] })
  })

  it('handles empty revert data', () => {
    expect(decodeRevert('0x')[0].name).toBe('empty revert')
  })
})
