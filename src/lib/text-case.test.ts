import { describe, expect, it } from 'vitest'
import { textCases, wordsOf } from './text-case'

const valueOf = (text: string, label: string) => textCases(text).find((c) => c.label === label)?.value

describe('wordsOf', () => {
  it('splits at spaces, punctuation and camelCase humps', () => {
    expect(wordsOf('hello world')).toEqual(['hello', 'world'])
    expect(wordsOf('someVariableName')).toEqual(['some', 'Variable', 'Name'])
    expect(wordsOf('XMLHttpRequest')).toEqual(['XML', 'Http', 'Request'])
    expect(wordsOf('foo-bar_baz.qux')).toEqual(['foo', 'bar', 'baz', 'qux'])
  })

  it('keeps accented letters in their words', () => {
    expect(wordsOf('xin chào Việt Nam')).toEqual(['xin', 'chào', 'Việt', 'Nam'])
  })
})

describe('textCases', () => {
  it('converts to each case', () => {
    expect(valueOf('Hello World', 'UPPERCASE')).toBe('HELLO WORLD')
    expect(valueOf('Hello World', 'lowercase')).toBe('hello world')
    expect(valueOf('hello big world', 'Title Case')).toBe('Hello Big World')
    expect(valueOf('hello big world', 'Sentence case')).toBe('Hello big world')
    expect(valueOf('hello big world', 'camelCase')).toBe('helloBigWorld')
    expect(valueOf('hello big world', 'PascalCase')).toBe('HelloBigWorld')
    expect(valueOf('hello big world', 'snake_case')).toBe('hello_big_world')
    expect(valueOf('hello big world', 'kebab-case')).toBe('hello-big-world')
    expect(valueOf('hello big world', 'CONSTANT_CASE')).toBe('HELLO_BIG_WORLD')
  })

  it('converts to the prose cases of the editor', () => {
    expect(valueOf('hello big world', 'Capitalized Case')).toBe('Hello Big World')
    expect(valueOf('hELLO big', 'Capitalized Case')).toBe('HELLO Big')
    expect(valueOf('alternating case', 'aLtErNaTiNg cAsE')).toBe('aLtErNaTiNg CaSe')
    expect(valueOf('Hello World', 'InVeRsE CaSe')).toBe('hELLO wORLD')
  })

  it('reads camelCase input into words before converting', () => {
    expect(valueOf('someVariableName', 'snake_case')).toBe('some_variable_name')
    expect(valueOf('some_variable_name', 'camelCase')).toBe('someVariableName')
  })

  it('adds the EIP-55 checksum for an EVM address, in any letter case', () => {
    const address = '0x1c7d4b196cb0c7b01d743fbc6116a902379c7238'
    expect(valueOf(address, 'EVM checksum (EIP-55)')).toBe('0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238')
    expect(valueOf(`  ${address.toUpperCase().replace('0X', '0x')}  `, 'EVM checksum (EIP-55)')).toBe('0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238')
    expect(valueOf('hello world', 'EVM checksum (EIP-55)')).toBeUndefined()
  })

  it('returns an empty camelCase for text with no words', () => {
    expect(valueOf('!!!', 'camelCase')).toBe('')
  })
})
