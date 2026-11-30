import { describe, expect, it } from 'vitest'
import { tenderlySimulationUrl } from './simulation-query'

const to = '0xdAC17F958D2ee523a2206206994597C13D831ec7'
const from = '0xAb5801a7D398351b8bE11C439e05C5B3259aeC9B'

describe('tenderlySimulationUrl', () => {
  it('prefills the call, sender, value, gas and block', () => {
    const url = new URL(tenderlySimulationUrl(1, { to, from, data: '0x70a08231', value: 5n, gas: 21000n, block: 100n })!)
    expect(url.origin + url.pathname).toBe('https://dashboard.tenderly.co/simulator/new')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      network: '1', contractAddress: to, rawFunctionInput: '0x70a08231', from, value: '5', gas: '21000', block: '100', blockIndex: '0',
    })
  })

  it('leaves out what the call does not set', () => {
    const url = new URL(tenderlySimulationUrl(8453, { to, data: '0x' })!)
    expect(Object.fromEntries(url.searchParams)).toEqual({ network: '8453', contractAddress: to })
  })

  it('has no link for a call without a target', () => {
    expect(tenderlySimulationUrl(1, { data: '0x1234' })).toBeUndefined()
  })
})
