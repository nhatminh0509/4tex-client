import { describe, expect, it } from 'vitest'
import { ContractFunctionExecutionError, ContractFunctionRevertedError, parseAbi, zeroHash, type Address } from 'viem'
import { readDomain } from './eip712-domain'

const CONTRACT: Address = '0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC'
const abi = parseAbi(['function eip712Domain() view returns (bytes1, string, string, uint256, address, bytes32, uint256[])'])

const reverted = (functionName: string) => new ContractFunctionExecutionError(
  new ContractFunctionRevertedError({ abi, functionName }), { abi, functionName },
)

/** A client whose readContract answers each function from `answers`, and reverts for the others. */
const client = (answers: Record<string, unknown>) => ({
  readContract: async ({ functionName }: { functionName: string }) => {
    if (functionName in answers) {
      const value = answers[functionName]
      if (value instanceof Error) throw value
      return value
    }
    throw reverted(functionName)
  },
}) as never

describe('readDomain', () => {
  it('keeps the fields EIP-5267 says the contract uses', async () => {
    const result = await readDomain(client({ eip712Domain: ['0x0f', 'Exchange', '1', 1n, CONTRACT, zeroHash, []] }), CONTRACT, 1)
    expect(result).toEqual({ source: 'eip5267', domain: { name: 'Exchange', version: '1', chainId: 1, verifyingContract: CONTRACT } })
  })

  it('falls back to name() and version() when there is no eip712Domain()', async () => {
    expect(await readDomain(client({ name: 'Token' }), CONTRACT, 137))
      .toEqual({ source: 'fallback', domain: { name: 'Token', chainId: 137, verifyingContract: CONTRACT } })
  })

  it('returns an RPC failure as an error', async () => {
    const result = await readDomain(client({ eip712Domain: new Error('fetch failed\nmore') }), CONTRACT, 1)
    expect(result).toEqual({ error: 'fetch failed' })
  })
})
