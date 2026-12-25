// Reads documents copied from a MongoDB client: the shell syntax (`ObjectId("…")`, `NumberInt(1)`, `ISODate("…")`,
// unquoted keys, single quotes, comments, documents that follow each other with no comma) and Extended JSON
// (`{ "$date": "…" }`). The text is only parsed, never evaluated.

export type MongoValue = string | number | bigint | boolean | null | Date | MongoValue[] | MongoDocument
export type MongoDocument = { [key: string]: MongoValue }

/** Where and why the text could not be read. `problem` is an English text for `t`, with `{found}` for what was there instead. */
export class MongoSyntaxError extends Error {
  constructor(readonly problem: string, readonly line: number, readonly column: number, readonly found = '') {
    super(`Line ${line}, column ${column}: ${problem.replace('{found}', found)}`)
  }
}

const NUMBER_CALLS = new Set(['NumberInt', 'NumberLong', 'NumberDecimal', 'Int32', 'Long', 'Double', 'Decimal128'])
const DATE_CALLS = new Set(['ISODate', 'Date'])
const NUMBER_KEYS = new Set(['$numberInt', '$numberLong', '$numberDouble', '$numberDecimal'])
const WORDS: Record<string, MongoValue> = { true: true, false: false, null: null, undefined: null }
const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' }

/** A number as a `number`, or as a `bigint` when it is a whole number too large to be exact. */
function toNumber(value: MongoValue | undefined): number | bigint | undefined {
  if (typeof value === 'number' || typeof value === 'bigint') return value
  if (typeof value !== 'string' || !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(value.trim())) return undefined
  const n = Number(value)
  return /^[+-]?\d+$/.test(value.trim()) && !Number.isSafeInteger(n) ? BigInt(value.trim().replace('+', '')) : n
}

/** A date from its text or its milliseconds. MongoDB clients write the offset as `+0000`, which not every browser reads. */
function toDate(value: MongoValue | undefined): Date | undefined {
  if (value instanceof Date) return value
  const input = typeof value === 'string' ? value.trim().replace(/(T.*[+-]\d{2})(\d{2})$/, '$1:$2') : toNumber(value)
  if (input === undefined) return undefined
  const date = new Date(typeof input === 'bigint' ? Number(input) : input)
  return Number.isNaN(date.getTime()) ? undefined : date
}

class Reader {
  private at = 0
  constructor(private readonly text: string) {}

  documents(): MongoDocument[] {
    const out: MongoDocument[] = []
    for (;;) {
      this.skip()
      // Documents may be separated by nothing, commas or semicolons.
      while (this.peek() === ',' || this.peek() === ';') { this.at++; this.skip() }
      if (this.at >= this.text.length) return out
      const start = this.at
      const c = this.peek()
      if (c !== '{' && c !== '[') this.fail('expected a document starting with "{" but found {found}')
      const value = this.value()
      for (const item of Array.isArray(value) ? value : [value]) {
        if (item === null || typeof item !== 'object' || Array.isArray(item) || item instanceof Date) this.fail('expected a list of documents', start)
        out.push(item as MongoDocument)
      }
    }
  }

  private peek() { return this.text[this.at] }

  /** Moves past white space and comments. */
  private skip() {
    const blank = /(?:\s+|\uFEFF|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/y
    blank.lastIndex = this.at
    blank.test(this.text)
    this.at = blank.lastIndex
  }

  /** Takes the text a pattern matches here, or undefined. */
  private take(pattern: RegExp): string | undefined {
    const sticky = new RegExp(pattern.source, `${pattern.flags}y`)
    sticky.lastIndex = this.at
    const found = sticky.exec(this.text)?.[0]
    if (found) this.at += found.length
    return found || undefined
  }

  private fail(problem: string, at = this.at): never {
    const before = this.text.slice(0, at).split('\n')
    const token = /^(?:"[^"\n]*"?|[\w$.]+|.)/.exec(this.text.slice(at))?.[0] ?? ''
    throw new MongoSyntaxError(problem, before.length, before[before.length - 1].length + 1, token.length > 24 ? `${token.slice(0, 24)}…` : token)
  }

  /** Fails when the text ends inside a bracket, at the bracket: what was cut off is easier to find from there. */
  private checkOpen(open: number): void {
    if (this.at >= this.text.length) this.fail('this {found} is never closed: copy the whole document', open)
  }

  private failInside(open: number, problem: string): never {
    this.checkOpen(open)
    this.fail(problem)
  }

  private value(): MongoValue {
    this.skip()
    const c = this.peek()
    if (c === '{') return this.object()
    if (c === '[') return this.array()
    if (c === '"' || c === "'") return this.string()
    const number = this.take(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?![\w$])/i)
    if (number !== undefined) return toNumber(number) ?? number
    return this.word()
  }

  private object(): MongoValue {
    const open = this.at++
    const entries: [string, MongoValue][] = []
    for (;;) {
      this.skip()
      if (this.peek() === '}') { this.at++; break }
      const c = this.peek()
      const key = c === '"' || c === "'" ? this.string() : this.take(/[\w$]+/)
      if (key === undefined) this.failInside(open, 'expected a field name but found {found}')
      this.skip()
      if (this.peek() !== ':') this.failInside(open, 'expected ":" after the field name but found {found}')
      this.at++
      this.skip()
      this.checkOpen(open)
      entries.push([key, this.value()])
      this.skip()
      if (this.peek() === ',') this.at++
      else if (this.peek() !== '}') this.failInside(open, 'expected "," or "}" but found {found}')
    }
    if (entries.length === 1) {
      const [key, inner] = entries[0]
      if (NUMBER_KEYS.has(key)) return toNumber(inner) ?? this.fail('{found} is not a number', open)
      if (key === '$date') return toDate(inner) ?? this.fail('{found} is not a date', open)
    }
    return Object.fromEntries(entries)
  }

  private array(): MongoValue[] {
    const open = this.at++
    const out: MongoValue[] = []
    for (;;) {
      this.skip()
      if (this.peek() === ']') { this.at++; return out }
      this.checkOpen(open)
      out.push(this.value())
      this.skip()
      if (this.peek() === ',') this.at++
      else if (this.peek() !== ']') this.failInside(open, 'expected "," or "]" but found {found}')
    }
  }

  private string(): string {
    const open = this.at
    const quote = this.text[this.at++]
    let out = ''
    for (;;) {
      const c = this.text[this.at++]
      if (c === undefined || c === '\n') this.fail('the text in quotes that starts here is never closed', open)
      if (c === quote) return out
      if (c !== '\\') { out += c; continue }
      const code = this.take(/u[\da-f]{4}|x[\da-f]{2}/i)
      const escaped = code ? String.fromCharCode(parseInt(code.slice(1), 16)) : this.text[this.at++] ?? ''
      out += code ? escaped : ESCAPES[escaped] ?? escaped
    }
  }

  /** `true`, `null`…, or a call such as `NumberInt(5)`. A call that is not a number or a date is kept as its text. */
  private word(): MongoValue {
    const start = this.at
    this.take(/new\s+/)
    const name = this.take(/[A-Za-z_$][\w$.]*/)
    if (!name) this.fail('expected a value but found {found}', start)
    this.skip()
    if (this.peek() !== '(') {
      if (name in WORDS) return WORDS[name]
      this.fail('expected a value but found {found}', start)
    }
    const open = this.at++
    const args: MongoValue[] = []
    for (;;) {
      this.skip()
      if (this.peek() === ')') { this.at++; break }
      this.checkOpen(open)
      args.push(this.value())
      this.skip()
      if (this.peek() === ',') this.at++
      else if (this.peek() !== ')') this.failInside(open, 'expected "," or ")" but found {found}')
    }
    if (NUMBER_CALLS.has(name)) return toNumber(args[0]) ?? this.fail('{found} is not given a number', start)
    if (DATE_CALLS.has(name)) return toDate(args[0]) ?? this.fail('{found} is not given a date', start)
    return this.text.slice(start, this.at)
  }
}

/** Every document in the text, in order; none for an empty text. Throws a `MongoSyntaxError` when it cannot be read. */
export const parseMongoDocuments = (text: string): MongoDocument[] => new Reader(text).documents()
