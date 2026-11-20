import { describe, expect, it } from 'vitest'
import { decodeSaved, encodeSaved, type SavedAddressTxs } from './address-tx-cache'

describe('address transaction cache encoding', () => {
  it('reads bigint values back as bigints, with the page params and the save time', () => {
    const saved: SavedAddressTxs = {
      savedAt: 1_700_000_000_000,
      data: {
        pageParams: [undefined, { block_number: '5' }],
        pages: [{
          rows: [{
            hash: '0xab', block: 58885049n, timestamp: 1, method: '0xa9059cbb', from: '0x0000000000000000000000000000000000000001',
            to: undefined, direction: 'OUT', value: 10n ** 18n, fee: 21000n,
          }],
          next: { block_number: '5' },
        }, undefined],
      },
    }
    const back = decodeSaved(encodeSaved(saved))
    expect(back?.savedAt).toBe(saved.savedAt)
    expect(back?.data.pageParams).toEqual([undefined, { block_number: '5' }])
    expect(back?.data.pages[0]?.rows[0]?.value).toBe(10n ** 18n)
    expect(back?.data.pages[0]?.rows[0]?.fee).toBe(21000n)
    expect(back?.data.pages[0]?.rows[0]?.block).toBe(58885049n)
    expect(back?.data.pages[1]).toBeUndefined()
  })

  it('rejects text that is not a saved list', () => {
    expect(decodeSaved('{"savedAt":"x"}')).toBeUndefined()
    expect(decodeSaved('{"savedAt":1,"data":{"pages":[]}}')).toBeUndefined()
  })
})
