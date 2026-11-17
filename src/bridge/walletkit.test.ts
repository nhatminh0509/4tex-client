import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('createWalletKit', () => {
  it('refuses to start without its own project id', async () => {
    vi.stubEnv('VITE_WALLETKIT_PROJECT_ID', '')
    const { createWalletKit } = await import('./walletkit')
    await expect(createWalletKit({ name: '4tex', description: '', url: 'https://example.test', icons: [] }))
      .rejects.toThrow('VITE_WALLETKIT_PROJECT_ID')
  })
})
