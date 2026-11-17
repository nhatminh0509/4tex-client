import BigNumber from 'bignumber.js'

/** Exact decimal arithmetic; results are rounded to 10 decimal places for display. */
const Exact = BigNumber.clone({ DECIMAL_PLACES: 40 })
type Num = InstanceType<typeof Exact>

/** A unit: how its value becomes the base unit of its field of measure, and back. */
export type Unit = { id: string; name: string; toBase: (x: Num) => Num; fromBase: (x: Num) => Num }

/** A field of measure (lĩnh vực): its units all convert through one base unit. */
export type Domain = { id: string; name: string; units: Unit[] }

/** A unit whose value is a fixed factor times the base unit. */
const scaled = (id: string, name: string, factor: string): Unit => ({
  id,
  name,
  toBase: (x) => x.times(factor),
  fromBase: (x) => x.div(factor),
})

/** A byte in bits, the base of the data field. */
const BYTE = 8

const DATA: Domain = {
  id: 'data',
  name: 'Data',
  units: [
    scaled('bit', 'bit', '1'),
    scaled('Kbit', 'Kilobit', '1000'),
    scaled('Mbit', 'Megabit', '1000000'),
    scaled('Gbit', 'Gigabit', '1000000000'),
    scaled('B', 'Byte', String(BYTE)),
    scaled('KB', 'Kilobyte', String(BYTE * 1e3)),
    scaled('MB', 'Megabyte', String(BYTE * 1e6)),
    scaled('GB', 'Gigabyte', String(BYTE * 1e9)),
    scaled('TB', 'Terabyte', String(BYTE * 1e12)),
    scaled('PB', 'Petabyte', String(BYTE * 1e15)),
    scaled('KiB', 'Kibibyte', String(BYTE * 2 ** 10)),
    scaled('MiB', 'Mebibyte', String(BYTE * 2 ** 20)),
    scaled('GiB', 'Gibibyte', String(BYTE * 2 ** 30)),
    scaled('TiB', 'Tebibyte', String(BYTE * 2 ** 40)),
    scaled('PiB', 'Pebibyte', String(BYTE * 2 ** 50)),
  ],
}

const LENGTH: Domain = {
  id: 'length',
  name: 'Length',
  units: [
    scaled('nm', 'Nanometer', '0.000000001'),
    scaled('um', 'Micrometer', '0.000001'),
    scaled('mm', 'Millimeter', '0.001'),
    scaled('cm', 'Centimeter', '0.01'),
    scaled('m', 'Meter', '1'),
    scaled('km', 'Kilometer', '1000'),
    scaled('in', 'Inch', '0.0254'),
    scaled('ft', 'Foot', '0.3048'),
    scaled('yd', 'Yard', '0.9144'),
    scaled('mi', 'Mile', '1609.344'),
    scaled('nmi', 'Nautical mile', '1852'),
  ],
}

const MASS: Domain = {
  id: 'mass',
  name: 'Mass',
  units: [
    scaled('mg', 'Milligram', '0.000001'),
    scaled('g', 'Gram', '0.001'),
    scaled('kg', 'Kilogram', '1'),
    scaled('t', 'Metric ton', '1000'),
    scaled('oz', 'Ounce', '0.028349523125'),
    scaled('lb', 'Pound', '0.45359237'),
    scaled('st', 'Stone', '6.35029318'),
  ],
}

const VOLUME: Domain = {
  id: 'volume',
  name: 'Volume',
  units: [
    scaled('ml', 'Milliliter', '0.001'),
    scaled('l', 'Liter', '1'),
    scaled('m3', 'Cubic meter', '1000'),
    scaled('tsp', 'US teaspoon', '0.00492892159375'),
    scaled('tbsp', 'US tablespoon', '0.01478676478125'),
    scaled('floz', 'US fluid ounce', '0.0295735295625'),
    scaled('cup', 'US cup', '0.2365882365'),
    scaled('pt', 'US pint', '0.473176473'),
    scaled('qt', 'US quart', '0.946352946'),
    scaled('gal', 'US gallon', '3.785411784'),
  ],
}

const TIME: Domain = {
  id: 'time',
  name: 'Time',
  units: [
    scaled('ns', 'Nanosecond', '0.000000001'),
    scaled('us', 'Microsecond', '0.000001'),
    scaled('ms', 'Millisecond', '0.001'),
    scaled('s', 'Second', '1'),
    scaled('min', 'Minute', '60'),
    scaled('h', 'Hour', '3600'),
    scaled('day', 'Day', '86400'),
    scaled('week', 'Week', '604800'),
    scaled('month', 'Month (30.436875 days)', '2629746'),
    scaled('year', 'Year (365.2425 days)', '31556952'),
  ],
}

/** Temperatures are not proportional, so each unit has its own offset: the base is the kelvin. */
const TEMPERATURE: Domain = {
  id: 'temperature',
  name: 'Temperature',
  units: [
    { id: 'K', name: 'Kelvin', toBase: (x) => x, fromBase: (x) => x },
    { id: 'C', name: 'Celsius', toBase: (x) => x.plus('273.15'), fromBase: (x) => x.minus('273.15') },
    {
      id: 'F',
      name: 'Fahrenheit',
      toBase: (x) => x.minus(32).times(5).div(9).plus('273.15'),
      fromBase: (x) => x.minus('273.15').times(9).div(5).plus(32),
    },
  ],
}

const SPEED: Domain = {
  id: 'speed',
  name: 'Speed',
  units: [
    scaled('m/s', 'Meter per second', '1'),
    scaled('km/h', 'Kilometer per hour', '0.2777777777777777777777777777777777777778'),
    scaled('mph', 'Mile per hour', '0.44704'),
    scaled('ft/s', 'Foot per second', '0.3048'),
    scaled('kn', 'Knot', '0.5144444444444444444444444444444444444444'),
  ],
}

const AREA: Domain = {
  id: 'area',
  name: 'Area',
  units: [
    scaled('mm2', 'Square millimeter', '0.000001'),
    scaled('cm2', 'Square centimeter', '0.0001'),
    scaled('m2', 'Square meter', '1'),
    scaled('in2', 'Square inch', '0.00064516'),
    scaled('ft2', 'Square foot', '0.09290304'),
    scaled('yd2', 'Square yard', '0.83612736'),
    scaled('ha', 'Hectare', '10000'),
    scaled('acre', 'Acre', '4046.8564224'),
    scaled('km2', 'Square kilometer', '1000000'),
    scaled('mi2', 'Square mile', '2589988.110336'),
  ],
}

const DATA_RATE: Domain = {
  id: 'data-rate',
  name: 'Data rate (IT)',
  units: [
    scaled('bit/s', 'Bit per second', '1'),
    scaled('Kbit/s', 'Kilobit per second', '1000'),
    scaled('Mbit/s', 'Megabit per second', '1000000'),
    scaled('Gbit/s', 'Gigabit per second', '1000000000'),
    scaled('B/s', 'Byte per second', String(BYTE)),
    scaled('KB/s', 'Kilobyte per second', String(BYTE * 1e3)),
    scaled('MB/s', 'Megabyte per second', String(BYTE * 1e6)),
    scaled('GB/s', 'Gigabyte per second', String(BYTE * 1e9)),
    scaled('KiB/s', 'Kibibyte per second', String(BYTE * 2 ** 10)),
    scaled('MiB/s', 'Mebibyte per second', String(BYTE * 2 ** 20)),
    scaled('GiB/s', 'Gibibyte per second', String(BYTE * 2 ** 30)),
  ],
}

const FREQUENCY: Domain = {
  id: 'frequency',
  name: 'Frequency (IT)',
  units: [
    scaled('Hz', 'Hertz', '1'),
    scaled('kHz', 'Kilohertz', '1000'),
    scaled('MHz', 'Megahertz', '1000000'),
    scaled('GHz', 'Gigahertz', '1000000000'),
    scaled('THz', 'Terahertz', '1000000000000'),
  ],
}

/** Ether denominations in wei, the base unit of the chain. */
const WEB3: Domain = {
  id: 'web3',
  name: 'Web3 (ether)',
  units: [
    scaled('wei', 'Wei', '1'),
    scaled('kwei', 'Kwei', '1e3'),
    scaled('mwei', 'Mwei', '1e6'),
    scaled('gwei', 'Gwei', '1e9'),
    scaled('szabo', 'Szabo', '1e12'),
    scaled('finney', 'Finney', '1e15'),
    scaled('ether', 'Ether', '1e18'),
    scaled('kether', 'Kether', '1e21'),
    scaled('mether', 'Mether', '1e24'),
    scaled('gether', 'Gether', '1e27'),
    scaled('tether', 'Tether', '1e30'),
  ],
}

/** Energy in joules. */
const ENERGY: Domain = {
  id: 'energy',
  name: 'Energy',
  units: [
    scaled('J', 'Joule', '1'),
    scaled('kJ', 'Kilojoule', '1000'),
    scaled('cal', 'Calorie', '4.1868'),
    scaled('kcal', 'Kilocalorie', '4186.8'),
    scaled('Wh', 'Watt-hour', '3600'),
    scaled('kWh', 'Kilowatt-hour', '3600000'),
    scaled('BTU', 'British thermal unit', '1055.05585262'),
    scaled('eV', 'Electronvolt', '1.602176634e-19'),
  ],
}

/** Power in watts. */
const POWER: Domain = {
  id: 'power',
  name: 'Power',
  units: [
    scaled('W', 'Watt', '1'),
    scaled('kW', 'Kilowatt', '1000'),
    scaled('MW', 'Megawatt', '1000000'),
    scaled('hp', 'Horsepower (mechanical)', '745.69987158227022'),
    scaled('BTU/h', 'BTU per hour', '0.29307107017222'),
  ],
}

/** Pressure in pascals. */
const PRESSURE: Domain = {
  id: 'pressure',
  name: 'Pressure',
  units: [
    scaled('Pa', 'Pascal', '1'),
    scaled('kPa', 'Kilopascal', '1000'),
    scaled('bar', 'Bar', '100000'),
    scaled('atm', 'Standard atmosphere', '101325'),
    scaled('psi', 'Pound per square inch', '6894.757293168'),
    scaled('mmHg', 'Millimeter of mercury', '133.322387415'),
    scaled('torr', 'Torr', '133.322368421'),
  ],
}

/** Angles in radians. */
const ANGLE: Domain = {
  id: 'angle',
  name: 'Angle',
  units: [
    scaled('rad', 'Radian', '1'),
    scaled('deg', 'Degree', '0.0174532925199432957692369076848861'),
    scaled('grad', 'Gradian', '0.0157079632679489661923132169163975'),
  ],
}

/** Every field of measure the converter covers, in the order the page lists them. */
export const DOMAINS: Domain[] = [
  DATA, DATA_RATE, FREQUENCY, WEB3, LENGTH, MASS, VOLUME, AREA, TIME, TEMPERATURE, SPEED, ENERGY, POWER, PRESSURE, ANGLE,
]

export const unitById = (id: string): Unit | undefined => DOMAINS.flatMap((d) => d.units).find((u) => u.id === id)

/** The field of measure a unit belongs to. */
export const domainOf = (unitId: string): Domain | undefined => DOMAINS.find((d) => d.units.some((u) => u.id === unitId))

/** Whether a unit matches a search, by its symbol or its name, ignoring case. An empty search matches every unit. */
export function matchesUnit(unit: Unit, search: string): boolean {
  const q = search.trim().toLowerCase()
  return !q || unit.id.toLowerCase().includes(q) || unit.name.toLowerCase().includes(q)
}

/** A number typed by the user, with thousands separators allowed; undefined when it is not a plain decimal. */
function parse(text: string): Num | undefined {
  const t = text.trim().replace(/,/g, '')
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return undefined
  return new Exact(t)
}

/** The value converted from one unit to another, rounded to 10 decimal places. Undefined when either is not valid. */
export function convertValue(text: string, fromId: string, toId: string): string | undefined {
  const from = unitById(fromId)
  const to = unitById(toId)
  const value = parse(text)
  if (!from || !to || !value) return undefined
  return to.fromBase(from.toBase(value)).dp(10, BigNumber.ROUND_HALF_UP).toFormat()
}
