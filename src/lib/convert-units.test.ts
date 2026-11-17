import { describe, expect, it } from 'vitest'
import { convertValue, domainOf, matchesUnit, unitById } from './convert-units'

describe('convertValue', () => {
  it('converts within a field of measure', () => {
    expect(convertValue('1', 'km', 'm')).toBe('1,000')
    expect(convertValue('1', 'mi', 'km')).toBe('1.609344')
    expect(convertValue('1', 'h', 'min')).toBe('60')
    expect(convertValue('1', 'kg', 'lb')).toBe('2.2046226218')
    expect(convertValue('1', 'gal', 'l')).toBe('3.785411784')
  })

  it('converts data in decimal, binary and bits', () => {
    expect(convertValue('1.5', 'GB', 'B')).toBe('1,500,000,000')
    expect(convertValue('1.5', 'GB', 'Gbit')).toBe('12')
    expect(convertValue('1', 'GB', 'GiB')).toBe('0.9313225746')
    expect(convertValue('1', 'B', 'bit')).toBe('8')
  })

  it('converts temperatures with their offsets', () => {
    expect(convertValue('100', 'C', 'F')).toBe('212')
    expect(convertValue('32', 'F', 'C')).toBe('0')
    expect(convertValue('0', 'K', 'C')).toBe('-273.15')
    expect(convertValue('0', 'C', 'K')).toBe('273.15')
  })

  it('converts speeds and areas', () => {
    expect(convertValue('100', 'km/h', 'm/s')).toBe('27.7777777778')
    expect(convertValue('1', 'acre', 'm2')).toBe('4,046.8564224')
    expect(convertValue('1', 'ha', 'm2')).toBe('10,000')
  })

  it('reads a value with thousands separators', () => {
    expect(convertValue('1,000', 'm', 'km')).toBe('1')
  })

  it('returns nothing for an invalid value, unit, or a mix of fields', () => {
    expect(convertValue('', 'm', 'km')).toBeUndefined()
    expect(convertValue('abc', 'm', 'km')).toBeUndefined()
    expect(convertValue('1', 'xyz', 'km')).toBeUndefined()
  })
})

describe('the added fields', () => {
  it('converts ether denominations', () => {
    expect(convertValue('1', 'ether', 'gwei')).toBe('1,000,000,000')
    expect(convertValue('1', 'gwei', 'wei')).toBe('1,000,000,000')
  })

  it('converts data rates and frequencies', () => {
    expect(convertValue('1', 'Mbit/s', 'KB/s')).toBe('125')
    expect(convertValue('1', 'GHz', 'MHz')).toBe('1,000')
  })

  it('converts energy, power, pressure and angles', () => {
    expect(convertValue('1', 'kWh', 'J')).toBe('3,600,000')
    expect(convertValue('1', 'hp', 'W')).toBe('745.6998715823')
    expect(convertValue('1', 'atm', 'kPa')).toBe('101.325')
    expect(convertValue('180', 'deg', 'rad')).toBe('3.1415926536')
  })
})

describe('units', () => {
  it('knows the field each unit belongs to', () => {
    expect(domainOf('GB')?.name).toBe('Data')
    expect(domainOf('kg')?.name).toBe('Mass')
    expect(domainOf('F')?.name).toBe('Temperature')
    expect(unitById('nope')).toBeUndefined()
  })

  it('matches a search by symbol or name, ignoring case', () => {
    const gb = unitById('GB')!
    expect(matchesUnit(gb, 'gb')).toBe(true)
    expect(matchesUnit(gb, 'GIGA')).toBe(true)
    expect(matchesUnit(gb, 'mb')).toBe(false)
    expect(matchesUnit(gb, '')).toBe(true)
  })
})
