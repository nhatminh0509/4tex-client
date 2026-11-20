import { describe, expect, it } from 'vitest'
import { messageFromValues, parseTypesInput, rootTypes, valuesFromMessage } from './types-input'

const ORDER_TYPES = {
  Order: [{ name: 'maker', type: 'address' }, { name: 'amount', type: 'uint256' }, { name: 'fee', type: 'Fee' }],
  Fee: [{ name: 'bps', type: 'uint16' }, { name: 'to', type: 'address' }],
}

describe('parseTypesInput', () => {
  it('reads Solidity structs, with comments, uint and qualified names', () => {
    const input = parseTypesInput(`
      // the order
      struct Order { address maker; uint amount; /* fee */ IExchange.Fee fee; }
      struct Fee { uint16 bps; address payable to; }
    `)
    expect(input.format).toBe('solidity')
    expect(input.types).toEqual(ORDER_TYPES)
  })

  it('reads an encodeType string and a TYPEHASH line', () => {
    const text = 'Order(address maker,uint256 amount,Fee fee)Fee(uint16 bps,address to)'
    expect(parseTypesInput(text)).toMatchObject({ format: 'encodeType', types: ORDER_TYPES })
    expect(parseTypesInput(`bytes32 constant ORDER_TYPEHASH = keccak256("${text}");`).types).toEqual(ORDER_TYPES)
  })

  it('reads JSON types and whole typed data, dropping EIP712Domain', () => {
    expect(parseTypesInput(JSON.stringify(ORDER_TYPES))).toMatchObject({ format: 'json', types: ORDER_TYPES })
    const typed = parseTypesInput(JSON.stringify({
      types: { EIP712Domain: [{ name: 'name', type: 'string' }], ...ORDER_TYPES },
      primaryType: 'Order', domain: { name: 'X' }, message: { maker: '0x1' },
    }))
    expect(typed).toMatchObject({ format: 'typedData', types: ORDER_TYPES, primaryType: 'Order', domain: { name: 'X' }, message: { maker: '0x1' } })
  })

  it('reads a JavaScript object literal copied from code', () => {
    const input = parseTypesInput(`types: {
						EIP712Domain: [
							{ name: 'name', type: 'string' },
							{ name: 'chainId', type: 'uint256' }
						],
						WithdrawTokenSignData: [
							{ name: 'tokens', type: 'address[]' }, // the tokens
							{ name: 'recipient', type: "address" },
						]
					},`)
    expect(input).toMatchObject({
      format: 'typedData',
      types: { WithdrawTokenSignData: [{ name: 'tokens', type: 'address[]' }, { name: 'recipient', type: 'address' }] },
    })
    expect(Object.keys(input.types)).toEqual(['WithdrawTokenSignData'])
    expect(parseTypesInput("const typedData = { primaryType: 'Fee', types: { Fee: [{ name: 'to', type: 'address' }] }, message: { to: '0x1' } };"))
      .toMatchObject({ primaryType: 'Fee', message: { to: '0x1' } })
  })

  it('names a type that is used but not defined', () => {
    expect(() => parseTypesInput('Order(address maker,Fee fee)')).toThrow(/unknown type Fee/)
    expect(() => parseTypesInput('hello world')).toThrow(/encodeType/)
    expect(() => parseTypesInput('A(B b)B(A a)')).toThrow(/contains itself/)
    expect(parseTypesInput('Node(uint256 v,Node[] kids)').types.Node).toHaveLength(2)
  })
})

describe('rootTypes', () => {
  it('lists the types no other type uses', () => {
    expect(rootTypes(ORDER_TYPES)).toEqual(['Order'])
  })
})

describe('messageFromValues and valuesFromMessage', () => {
  it('builds nested structs and parses arrays, and reads back the same values', () => {
    const types = { ...ORDER_TYPES, Batch: [{ name: 'order', type: 'Order' }, { name: 'ids', type: 'uint256[]' }] }
    const values = { 'order.maker': '0xabc', 'order.amount': ' 5 ', 'order.fee.bps': '30', 'order.fee.to': '0xdef', ids: '["1","2"]' }
    const message = messageFromValues(types, 'Batch', values)
    expect(message).toEqual({ order: { maker: '0xabc', amount: '5', fee: { bps: '30', to: '0xdef' } }, ids: ['1', '2'] })
    expect(valuesFromMessage(types, 'Batch', message)).toEqual({ ...values, 'order.amount': '5' })
  })
})
