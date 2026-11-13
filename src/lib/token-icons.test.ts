import { describe, expect, it } from 'vitest'
import { zeroAddress } from 'viem'
import { tokenIconUrls } from './token-icons'

const USDC_BASE = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'

describe('tokenIconUrls', () => {
  it('uses Trust Wallet (checksummed) then SmolDapp (lowercase) for an ERC20 on a supported chain', () => {
    expect(tokenIconUrls(8453, USDC_BASE, 'ETH')).toEqual([
      'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/base/assets/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913/logo.png',
      'https://raw.githubusercontent.com/SmolDapp/tokenAssets/main/tokens/8453/0x833589fcd6edb6e08f4c7c32d4f71b54bda02913/logo-128.png',
    ])
  })

  it('uses only SmolDapp on chains Trust Wallet does not cover', () => {
    expect(tokenIconUrls(130, USDC_BASE, 'ETH')).toEqual([
      'https://raw.githubusercontent.com/SmolDapp/tokenAssets/main/tokens/130/0x833589fcd6edb6e08f4c7c32d4f71b54bda02913/logo-128.png',
    ])
  })

  it('shows the Ether logo for native ETH on an L2, and the chain logo for other native coins', () => {
    expect(tokenIconUrls(8453, zeroAddress, 'ETH')).toEqual(['https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/info/logo.png'])
    expect(tokenIconUrls(56, zeroAddress, 'BNB')[0]).toBe('https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/smartchain/info/logo.png')
    expect(tokenIconUrls(4217, zeroAddress, 'USD')).toEqual(['https://raw.githubusercontent.com/SmolDapp/tokenAssets/main/chains/4217/logo-128.png'])
  })
})
