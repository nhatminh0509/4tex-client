import { describe, expect, it } from 'vitest'
import { MongoSyntaxError, parseMongoDocuments } from './mongo-shell'

const failure = (text: string) => {
  try {
    parseMongoDocuments(text)
  } catch (e) {
    if (e instanceof MongoSyntaxError) return e
    throw e
  }
  throw new Error('expected the text to be refused')
}

describe('parseMongoDocuments', () => {
  it('reads documents that follow each other with no comma', () => {
    const docs = parseMongoDocuments(`{
    "_id" : ObjectId("000000000000000000000001"),
    "chainId" : "8453",
    "blockTime" : NumberInt(15000),
    "rpcs" : [
        "https://rpc.example.com/v1/key",
        "https://rpc2.example.com"
    ],
    "isDeleted" : false,
    "updatedAt" : ISODate("2026-12-25T06:14:48.728+0000")
}
{
    "chainId" : "1"
}`)
    expect(docs).toHaveLength(2)
    expect(docs[0]).toMatchObject({
      chainId: '8453', blockTime: 15000, isDeleted: false,
      rpcs: ['https://rpc.example.com/v1/key', 'https://rpc2.example.com'],
      updatedAt: new Date('2026-12-25T06:14:48.728Z'),
    })
    expect(docs[1]).toEqual({ chainId: '1' })
  })

  it('reads documents separated by commas or comments, or given as a list', () => {
    expect(parseMongoDocuments('/* 1 */\n{ "a": 1 }\n\n/* 2 */\n{ "a": 2 }')).toEqual([{ a: 1 }, { a: 2 }])
    expect(parseMongoDocuments('{ "a": 1 }, { "a": 2 };')).toEqual([{ a: 1 }, { a: 2 }])
    expect(parseMongoDocuments('[{ "a": 1 }, { "a": 2 },]')).toEqual([{ a: 1 }, { a: 2 }])
    expect(parseMongoDocuments(' \n ')).toEqual([])
  })

  it('reads the mongosh style: bare keys, single quotes, a trailing comma and new Date', () => {
    expect(parseMongoDocuments(`{ chainId: '1', n: Long('5'), at: new Date(1000), none: null, // note\n }`))
      .toEqual([{ chainId: '1', n: 5, at: new Date(1000), none: null }])
  })

  it('reads Extended JSON numbers and dates', () => {
    expect(parseMongoDocuments('{ "n": { "$numberLong": "7" }, "at": { "$date": "2026-12-25T06:14:48.728Z" }, "old": { "$date": { "$numberLong": "1000" } } }'))
      .toEqual([{ n: 7, at: new Date('2026-12-25T06:14:48.728Z'), old: new Date(1000) }])
  })

  it('keeps a whole number too large for a number exact', () => {
    expect(parseMongoDocuments('{ "n": NumberLong("9007199254740993") }')).toEqual([{ n: 9007199254740993n }])
  })

  it('reads escapes in text, and keeps a call it does not know as text', () => {
    expect(parseMongoDocuments(String.raw`{ "a": "x\"y\n\u0041", "id": ObjectId("ab") }`)).toEqual([{ a: 'x"y\nA', id: 'ObjectId("ab")' }])
  })

  it('says where a document that was cut off begins', () => {
    expect(failure('{ "a": 1 }\n{ "b": [1, 2]')).toMatchObject({ line: 2, column: 1, found: '{', problem: expect.stringMatching(/never closed/) })
    expect(failure('{ "b": [1, 2')).toMatchObject({ line: 1, column: 8, found: '[' })
    expect(failure('{ "b": NumberInt(1')).toMatchObject({ found: '(' })
    expect(failure('"chainId" : "1" }')).toMatchObject({ line: 1, column: 1, found: '"chainId"', problem: expect.stringMatching(/starting with "\{"/) })
  })

  it('says where the text stops making sense', () => {
    expect(failure('{\n  "a": 1\n  "b": 2\n}')).toMatchObject({ line: 3, column: 3, found: '"b"', problem: expect.stringMatching(/"," or "\}"/) })
    expect(failure('{ "a" 1 }')).toMatchObject({ found: '1', problem: expect.stringMatching(/":"/) })
    expect(failure('{ "a": }')).toMatchObject({ column: 8, found: '}', problem: expect.stringMatching(/a value/) })
    expect(failure('{ "a": oops }')).toMatchObject({ found: 'oops' })
    expect(failure('{ "a": "x\n }')).toMatchObject({ line: 1, column: 8, problem: expect.stringMatching(/never closed/) })
    expect(failure('hello')).toMatchObject({ found: 'hello' })
    expect(failure('[1]').problem).toBe('expected a list of documents')
  })

  it('refuses a date or a number that is not one', () => {
    expect(failure('{ "at": ISODate("yesterday") }').problem).toMatch(/date/)
    expect(failure('{ "n": NumberInt("many") }').problem).toMatch(/number/)
  })

  it('never runs the text', () => {
    expect(failure('{ "a": (() => { globalThis.ran = true })() }').problem).toMatch(/a value/)
    expect(parseMongoDocuments('{ "a": alert(1), "__proto__": { "x": 1 } }')[0].a).toBe('alert(1)')
    expect(({} as { x?: number }).x).toBeUndefined()
  })
})
