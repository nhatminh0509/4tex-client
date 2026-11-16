import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearSignatureCache, lookupSignatures } from './signatures'

const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'

beforeEach(() => clearSignatureCache())

describe('lookupSignatures', () => {
  it('asks openchain once for functions and events together and caches the answers', async () => {
    const fetch = vi.fn(async (url: string) => {
      expect(url).toContain('function=0x3593564c')
      expect(url).toContain(`event=${TRANSFER}`)
      return {
        ok: true,
        result: {
          function: { '0x3593564c': [{ name: 'execute(bytes,bytes[],uint256)' }] },
          event: { [TRANSFER]: [{ name: 'Transfer(address,address,uint256)' }] },
        },
      }
    })
    const r = await lookupSignatures({ selectors: ['0x3593564C'], topics: [TRANSFER] }, { fetch })
    expect(r.get('0x3593564c')).toEqual(['execute(bytes,bytes[],uint256)'])
    expect(r.get(TRANSFER)).toEqual(['Transfer(address,address,uint256)'])
    await lookupSignatures({ selectors: ['0x3593564c'] }, { fetch })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('falls back to 4byte for selectors openchain did not answer', async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.includes('openchain')) return { ok: true, result: { function: { '0xdeadbeef': null } } }
      return { results: [{ text_signature: 'foo(uint256)' }, { text_signature: 'bar(address)' }] }
    })
    const r = await lookupSignatures({ selectors: ['0xdeadbeef'] }, { fetch })
    expect(r.get('0xdeadbeef')).toEqual(['foo(uint256)', 'bar(address)'])
  })

  it('returns nothing and does not cache a miss when every service fails', async () => {
    const fetch = vi.fn(async () => undefined)
    expect((await lookupSignatures({ selectors: ['0x12345678'] }, { fetch })).size).toBe(0)
    await lookupSignatures({ selectors: ['0x12345678'] }, { fetch })
    expect(fetch).toHaveBeenCalledTimes(4)
  })
})
