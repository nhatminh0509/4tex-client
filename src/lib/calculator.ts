import BigNumber from 'bignumber.js'
import { applyMath, E_TEXT, PI_TEXT, type MathFunction } from './calculator-math'

/** Exact decimal arithmetic: 30 decimal places for a division or a negative power, unlimited for an integer power. */
const Exact = BigNumber.clone({ DECIMAL_PLACES: 30, POW_PRECISION: 0 })
type Num = InstanceType<typeof Exact>

type Token =
  | { kind: 'number'; text: string }
  | { kind: 'op'; text: '+' | '-' | '*' | '/' | '^' | 'mod' }
  | { kind: 'func'; name: MathFunction }
  | { kind: 'unit'; power: number }
  | { kind: 'open' | 'close' | 'sqrt' | 'percent' | 'bang' }

/** The ether units a number can carry, by the power of ten between it and wei: `2 gwei` is `2` shifted by 9 places. */
const UNITS: Record<string, number> = {
  wei: 0, kwei: 3, mwei: 6, gwei: 9, szabo: 12, finney: 15, ether: 18, eth: 18, kether: 21, mether: 24, gether: 27, tether: 30,
}

/** The largest number whose factorial is computed; beyond it the result has too many digits to be useful. */
const FACTORIAL_LIMIT = 1000

const FUNCTIONS: readonly MathFunction[] = ['sin', 'cos', 'tan', 'ln', 'log']

function tokenize(expression: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < expression.length) {
    const c = expression[i]
    if (/\s/.test(c)) {
      i++
    } else if (/^0x/i.test(expression.slice(i))) {
      const match = /^0x[0-9a-f]+/i.exec(expression.slice(i))
      if (!match) throw new Error('A hex number needs digits after 0x.')
      tokens.push({ kind: 'number', text: BigInt(match[0]).toString() })
      i += match[0].length
    } else if (/[0-9.]/.test(c)) {
      const match = /^(\d+\.?\d*|\.\d+)/.exec(expression.slice(i))
      if (!match) throw new Error(`Unexpected "${c}"`)
      tokens.push({ kind: 'number', text: match[0] })
      i += match[0].length
    } else if (c === 'π') {
      tokens.push({ kind: 'number', text: PI_TEXT })
      i++
    } else if (c === '%') {
      tokens.push({ kind: 'percent' })
      i++
    } else if (c === '!') {
      tokens.push({ kind: 'bang' })
      i++
    } else if (c === '√') {
      tokens.push({ kind: 'sqrt' })
      i++
    } else if (/[a-z]/i.test(c)) {
      const word = /^[a-z]+/i.exec(expression.slice(i))?.[0] ?? ''
      const name = word.toLowerCase()
      if (name === 'mod') tokens.push({ kind: 'op', text: 'mod' })
      else if (name === 'sqrt') tokens.push({ kind: 'sqrt' })
      else if (name === 'pi') tokens.push({ kind: 'number', text: PI_TEXT })
      else if (name === 'e') tokens.push({ kind: 'number', text: E_TEXT })
      else if (FUNCTIONS.includes(name as MathFunction)) tokens.push({ kind: 'func', name: name as MathFunction })
      else if (name in UNITS) tokens.push({ kind: 'unit', power: UNITS[name] })
      else throw new Error(`Unknown name "${word}"`)
      i += word.length
    } else if (expression.startsWith('**', i)) {
      tokens.push({ kind: 'op', text: '^' })
      i += 2
    } else if ('+-*/^'.includes(c)) {
      tokens.push({ kind: 'op', text: c as '+' | '-' | '*' | '/' | '^' })
      i++
    } else if (c === '(') {
      tokens.push({ kind: 'open' })
      i++
    } else if (c === ')') {
      tokens.push({ kind: 'close' })
      i++
    } else {
      throw new Error(`Unexpected "${c}"`)
    }
  }
  return tokens
}

/** The hex form of a whole, non-negative result, such as `0xff` for `255`; undefined for anything else. */
export function hexOf(value: string): string | undefined {
  if (!/^\d+$/.test(value)) return undefined
  return `0x${BigInt(value).toString(16)}`
}

/** The binary form of a whole, non-negative result, such as `0b11111111` for `255`; undefined for anything else. */
export function binaryOf(value: string): string | undefined {
  if (!/^\d+$/.test(value)) return undefined
  return `0b${BigInt(value).toString(2)}`
}

/**
 * Evaluates an arithmetic expression with `+ - * / ^`, `mod`, `%`, `!`, `√`, parentheses, the functions sin, cos,
 * tan, ln and log (radians, and base 10 for log), and the constants π and e. The result is exact in decimal, as far as
 * the operators go. Written as a small recursive-descent parser: nothing is passed to `eval`.
 */
export function evaluate(expression: string): { value: string } | { error: string } {
  try {
    const tokens = tokenize(expression)
    if (tokens.length === 0) return { error: 'Enter an expression.' }
    let pos = 0
    const peek = () => tokens[pos]
    const isOp = (text: string) => {
      const token = peek()
      return token?.kind === 'op' && token.text === text
    }
    const takeOp = () => {
      const token = tokens[pos++]
      return token.kind === 'op' ? token.text : undefined
    }

    // A number, a parenthesized expression, a square root or a function, followed by any number of `%` (divides by 100),
    // `!` (factorial) and ether units (`gwei`, `ether`, ...).
    const primary = (): Num => {
      let value = atom()
      while (peek()?.kind === 'percent' || peek()?.kind === 'bang' || peek()?.kind === 'unit') {
        const token = tokens[pos++]
        if (token.kind === 'unit') value = value.shiftedBy(token.power)
        else value = token.kind === 'percent' ? value.div(100) : factorial(value)
      }
      return value
    }
    const factorial = (n: Num): Num => {
      if (!n.isInteger() || n.isNegative() || n.isGreaterThan(FACTORIAL_LIMIT)) {
        throw new Error(`A factorial needs a whole number from 0 to ${FACTORIAL_LIMIT}.`)
      }
      let value = new Exact(1)
      for (let k = 2; k <= n.toNumber(); k++) value = value.times(k)
      return value
    }
    const atom = (): Num => {
      const token = tokens[pos++]
      if (!token) throw new Error('The expression ends too early.')
      if (token.kind === 'number') return new Exact(token.text)
      if (token.kind === 'sqrt') {
        // `sqrt(x)` and `√x`: the operand is a number or a parenthesized expression.
        const operand = primary()
        if (operand.isNegative()) throw new Error('The square root of a negative number is not a real number.')
        return operand.squareRoot()
      }
      if (token.kind === 'func') {
        // `sin(x)` and the like: the argument is a number or a parenthesized expression.
        return new Exact(applyMath(token.name, primary().toFixed()))
      }
      if (token.kind === 'open') {
        const value = sum()
        if (peek()?.kind !== 'close') throw new Error('A parenthesis is not closed.')
        pos++
        return value
      }
      throw new Error('A number is missing.')
    }
    const unary = (): Num => {
      if (isOp('-')) { pos++; return unary().negated() }
      if (isOp('+')) { pos++; return unary() }
      return power()
    }
    const power = (): Num => {
      const base = primary()
      if (!isOp('^')) return base
      pos++
      const exponent = unary()
      if (!exponent.isInteger()) throw new Error('An exponent must be a whole number.')
      return base.exponentiatedBy(exponent.toNumber())
    }
    const product = (): Num => {
      let value = unary()
      while (isOp('*') || isOp('/') || isOp('mod')) {
        const op = takeOp()
        const right = unary()
        if (op === '*') value = value.times(right)
        else {
          if (right.isZero()) throw new Error('Division by zero.')
          value = op === 'mod' ? value.mod(right) : value.div(right)
        }
      }
      return value
    }
    const sum = (): Num => {
      let value = product()
      while (isOp('+') || isOp('-')) {
        const op = takeOp()
        const right = product()
        value = op === '+' ? value.plus(right) : value.minus(right)
      }
      return value
    }

    const result = sum()
    if (pos < tokens.length) throw new Error('The expression has an extra part at the end.')
    if (!result.isFinite()) throw new Error('The result is too large.')
    return { value: result.toFixed() }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
}
