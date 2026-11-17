import BigNumber from 'bignumber.js'

/**
 * Trigonometric and logarithmic functions for the calculator. BigNumber has no such functions, so they are
 * computed here from series, at 60 decimal places, and rounded to 30 when returned.
 */
const Work = BigNumber.clone({ DECIMAL_PLACES: 60, POW_PRECISION: 0 })
type W = InstanceType<typeof Work>

const PI = new Work('3.14159265358979323846264338327950288419716939937510582097494459')
const E = new Work('2.71828182845904523536028747135266249775724709369995957496696763')

/** The constants as the calculator reads them: π and e, rounded to 30 decimal places. */
export const PI_TEXT = PI.toFixed(30)
export const E_TEXT = E.toFixed(30)

export type MathFunction = 'sin' | 'cos' | 'tan' | 'ln' | 'log'

/** e^x: halves x until it is small, sums the Taylor series, then squares the result back. */
function exp(x: W): W {
  let halvings = 0
  let r = x
  while (r.abs().isGreaterThan(0.5)) {
    r = r.dividedBy(2)
    halvings++
  }
  let term = new Work(1)
  let sum = new Work(1)
  for (let n = 1; n < 80; n++) {
    term = term.times(r).dividedBy(n)
    sum = sum.plus(term)
  }
  for (let i = 0; i < halvings; i++) sum = sum.times(sum)
  return sum
}

/** Natural logarithm: Halley's iteration on e^y = x, from a double-precision start. */
function ln(x: W): W {
  if (!x.isGreaterThan(0)) throw new Error('A logarithm needs a positive number.')
  const start = Math.log(x.toNumber())
  let y = new Work(Number.isFinite(start) ? start : 0)
  for (let i = 0; i < 6; i++) {
    const ey = exp(y)
    y = y.plus(new Work(2).times(x.minus(ey)).dividedBy(x.plus(ey)))
  }
  return y
}

/** The angle brought into [-π, π]. */
function reduce(x: W): W {
  const twoPi = PI.times(2)
  return x.minus(twoPi.times(x.dividedBy(twoPi).integerValue(BigNumber.ROUND_HALF_UP)))
}

/** sin x = x - x³/3! + x⁵/5! - …, in radians. */
function sin(x: W): W {
  const r = reduce(x)
  const r2 = r.times(r)
  let term = r
  let sum = r
  for (let n = 1; n < 60; n++) {
    term = term.times(r2).dividedBy((2 * n) * (2 * n + 1)).negated()
    sum = sum.plus(term)
  }
  return sum
}

/** cos x = 1 - x²/2! + x⁴/4! - …, in radians. */
function cos(x: W): W {
  const r = reduce(x)
  const r2 = r.times(r)
  let term = new Work(1)
  let sum = new Work(1)
  for (let n = 1; n < 60; n++) {
    term = term.times(r2).dividedBy((2 * n - 1) * (2 * n)).negated()
    sum = sum.plus(term)
  }
  return sum
}

/** Applies a function to a number, given as exact decimal text. Angles are in radians. */
export function applyMath(name: MathFunction, text: string): string {
  const x = new Work(text)
  const result = (() => {
    switch (name) {
      case 'sin': return sin(x)
      case 'cos': return cos(x)
      case 'tan': return sin(x).dividedBy(cos(x))
      case 'ln': return ln(x)
      case 'log': return ln(x).dividedBy(ln(new Work(10)))
    }
  })()
  return result.toFixed(30)
}
