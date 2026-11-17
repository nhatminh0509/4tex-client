import { describe, expect, it } from 'vitest'
import { binaryOf, evaluate, hexOf } from './calculator'

const valueOf = (expression: string) => {
  const r = evaluate(expression)
  return 'value' in r ? r.value : undefined
}

describe('evaluate', () => {
  it('follows operator precedence and parentheses', () => {
    expect(valueOf('2+3*4')).toBe('14')
    expect(valueOf('(1+2)*3')).toBe('9')
    expect(valueOf('10-4-3')).toBe('3')
    expect(valueOf('8/4/2')).toBe('1')
  })

  it('is exact in decimal, where floats are not', () => {
    expect(valueOf('0.1+0.2')).toBe('0.3')
    expect(valueOf('1.1*1.1')).toBe('1.21')
  })

  it('handles powers, right to left, and negative exponents', () => {
    expect(valueOf('2^10')).toBe('1024')
    expect(valueOf('2^3^2')).toBe('512')
    expect(valueOf('2^-1')).toBe('0.5')
    expect(valueOf('2**10')).toBe('1024')
    expect(valueOf('2**3**2')).toBe('512')
    expect(valueOf('2^100')).toBe('1267650600228229401496703205376')
  })

  it('reads hex numbers, as 0x…', () => {
    expect(valueOf('0xff')).toBe('255')
    expect(valueOf('0xff+1')).toBe('256')
    expect(valueOf('0x10*2')).toBe('32')
    expect(evaluate('0x')).toEqual({ error: 'A hex number needs digits after 0x.' })
  })

  it('converts ether units to wei', () => {
    expect(valueOf('1 ether')).toBe('1000000000000000000')
    expect(valueOf('1 eth')).toBe('1000000000000000000')
    expect(valueOf('2 gwei')).toBe('2000000000')
    expect(valueOf('1 eth + 1 wei')).toBe('1000000000000000001')
    expect(valueOf('0.5 ether')).toBe('500000000000000000')
    expect(valueOf('(1+1) gwei')).toBe('2000000000')
  })

  it('converts every named ether unit', () => {
    expect(valueOf('1 kwei')).toBe('1000')
    expect(valueOf('1 mwei')).toBe('1000000')
    expect(valueOf('1 szabo')).toBe('1000000000000')
    expect(valueOf('1 finney')).toBe('1000000000000000')
    expect(valueOf('1 kether')).toBe(`1${'0'.repeat(21)}`)
    expect(valueOf('1 tether')).toBe(`1${'0'.repeat(30)}`)
  })

  it('shows whole results in binary', () => {
    expect(binaryOf('255')).toBe('0b11111111')
    expect(binaryOf('0')).toBe('0b0')
    expect(binaryOf('1.5')).toBeUndefined()
    expect(binaryOf('-1')).toBeUndefined()
  })

  it('shows whole results in hex', () => {
    expect(hexOf('255')).toBe('0xff')
    expect(hexOf('0')).toBe('0x0')
    expect(hexOf('1.5')).toBeUndefined()
    expect(hexOf('-1')).toBeUndefined()
  })

  it('computes sin, cos, tan, ln and log, with angles in radians', () => {
    expect(valueOf('sin(0)')).toBe('0')
    expect(valueOf('cos(0)')).toBe('1')
    expect(valueOf('sin(pi/2)')).toBe('1')
    expect(valueOf('cos(pi)')).toBe('-1')
    expect(valueOf('sin(pi)')).toBe('0')
    expect(valueOf('sin(30)')).toMatch(/^-0\.98803162409286/)
    expect(valueOf('tan(0)')).toBe('0')
    expect(valueOf('ln(e)')).toBe('1')
    expect(valueOf('ln(1)')).toBe('0')
    expect(valueOf('log(100)')).toBe('2')
    expect(valueOf('log(1000)*2')).toBe('6')
    expect(evaluate('ln(0)')).toEqual({ error: 'A logarithm needs a positive number.' })
  })

  it('knows the constants pi and e', () => {
    expect(valueOf('pi')).toBe('3.14159265358979323846264338328')
    expect(valueOf('π')).toBe('3.14159265358979323846264338328')
    expect(valueOf('e')).toMatch(/^2\.71828182845904523536028747135/)
    expect(valueOf('2*pi')).toBe('6.28318530717958647692528676656')
  })

  it('takes the remainder with mod, and factorials with !', () => {
    expect(valueOf('10 mod 3')).toBe('1')
    expect(valueOf('2+10 mod 4*2')).toBe('6')
    expect(valueOf('5!')).toBe('120')
    expect(valueOf('0!')).toBe('1')
    expect(valueOf('(2+3)!')).toBe('120')
    expect(evaluate('10 mod 0')).toEqual({ error: 'Division by zero.' })
    expect(evaluate('2.5!')).toEqual({ error: 'A factorial needs a whole number from 0 to 1000.' })
    expect(evaluate('(-1)!')).toEqual({ error: 'A factorial needs a whole number from 0 to 1000.' })
  })

  it('takes a percentage of the number before it', () => {
    expect(valueOf('50%')).toBe('0.5')
    expect(valueOf('200*10%')).toBe('20')
    expect(valueOf('(2+3)%')).toBe('0.05')
  })

  it('takes square roots, as sqrt(x) or √x', () => {
    expect(valueOf('sqrt(16)')).toBe('4')
    expect(valueOf('√16')).toBe('4')
    expect(valueOf('√(2*8)')).toBe('4')
    expect(valueOf('2*sqrt(16)+1')).toBe('9')
    expect(valueOf('√2')).toBe('1.41421356237309504880168872421')
    expect(evaluate('sqrt(-4)')).toEqual({ error: 'The square root of a negative number is not a real number.' })
    expect(evaluate('abc(2)')).toEqual({ error: 'Unknown name "abc"' })
  })

  it('handles unary signs', () => {
    expect(valueOf('-3*-2')).toBe('6')
    expect(valueOf('2*-(1+1)')).toBe('-4')
  })

  it('gives many digits of a division', () => {
    expect(valueOf('1/3')).toBe(`0.${'3'.repeat(30)}`)
  })

  it('reports the errors instead of throwing', () => {
    expect(evaluate('10/0')).toEqual({ error: 'Division by zero.' })
    expect(evaluate('2^0.5')).toEqual({ error: 'An exponent must be a whole number.' })
    expect(evaluate('2+')).toEqual({ error: 'The expression ends too early.' })
    expect(evaluate('(2+3')).toEqual({ error: 'A parenthesis is not closed.' })
    expect(evaluate('2 3')).toEqual({ error: 'The expression has an extra part at the end.' })
    expect(evaluate('2a')).toEqual({ error: 'Unknown name "a"' })
    expect(evaluate('   ')).toEqual({ error: 'Enter an expression.' })
  })
})
