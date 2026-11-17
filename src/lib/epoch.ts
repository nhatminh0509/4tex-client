/** A moment in time, in the forms the epoch page shows. */
export type EpochMoment = { seconds: number; millis: number; utc: string; local: string }

/** Timestamps at or above this are read as milliseconds: 1e11 seconds is in the year 5138, 1e11 ms in 1973. */
const MILLIS_FROM = 1e11

function momentOf(millis: number): EpochMoment | undefined {
  const date = new Date(millis)
  if (Number.isNaN(date.getTime())) return undefined
  return { seconds: Math.floor(millis / 1000), millis, utc: date.toISOString(), local: date.toLocaleString() }
}

/** A whole number of seconds (or milliseconds, when large enough) since 1970-01-01 UTC. */
export function momentOfTimestamp(input: string): EpochMoment | undefined {
  const text = input.trim()
  if (!/^-?\d+$/.test(text)) return undefined
  const n = Number(text)
  return momentOf(Math.abs(n) >= MILLIS_FROM ? n : n * 1000)
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 86400],
  ['month', 30 * 86400],
  ['week', 7 * 86400],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
  ['second', 1],
]

/** How far the moment is from `nowMillis`, in the largest unit that fits: "3 days ago", "in 2 hours". */
export function relativeTo(moment: EpochMoment, nowMillis: number): string {
  const seconds = (moment.millis - nowMillis) / 1000
  const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  const [unit, size] = UNITS.find(([, s]) => Math.abs(seconds) >= s) ?? UNITS[UNITS.length - 1]
  return format.format(Math.round(seconds / size), unit)
}

/** A timestamp, or else a date: whichever the input is. */
export function momentOfInput(input: string): EpochMoment | undefined {
  return momentOfTimestamp(input) ?? momentOfDate(input)
}

/** A date in any format `Date.parse` reads, such as `2024-01-31T10:00:00Z`. */
export function momentOfDate(input: string): EpochMoment | undefined {
  const text = input.trim()
  if (!text) return undefined
  const millis = Date.parse(text)
  return Number.isNaN(millis) ? undefined : momentOf(millis)
}
