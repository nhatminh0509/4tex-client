import { afterEach, describe, expect, it, vi } from 'vitest'

function stubStorage({ broken = false } = {}) {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { if (broken) throw new Error('blocked'); data.set(k, v) },
    removeItem: (k: string) => { if (broken) throw new Error('blocked'); data.delete(k) },
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() { return data.size },
  })
  return data
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('review setting', () => {
  it('is on by default, and turning it off and on is remembered', async () => {
    const data = stubStorage()
    const { reviewRequestsNow, saveReviewRequests } = await import('./bridge-review')
    expect(reviewRequestsNow()).toBe(true)
    saveReviewRequests(false)
    expect(reviewRequestsNow()).toBe(false)
    expect(data.get('bridge-review-requests')).toBe('off')
    saveReviewRequests(true)
    expect(reviewRequestsNow()).toBe(true)
    expect(data.size).toBe(0)
  })

  it('lasts for the page when storage cannot be written', async () => {
    stubStorage({ broken: true })
    const { reviewRequestsNow, saveReviewRequests } = await import('./bridge-review')
    saveReviewRequests(false)
    expect(reviewRequestsNow()).toBe(false)
  })
})
