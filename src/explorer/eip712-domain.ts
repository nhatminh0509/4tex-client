import {
  BaseError, ContractFunctionRevertedError, ContractFunctionZeroDataError, hexToNumber, parseAbi, type Address, type PublicClient,
} from 'viem'
import { getEip712Domain } from 'viem/actions'
import type { Eip712Domain } from './typed-data'

// Reads the EIP-712 domain a contract signs under, so typed data for it does not have to be typed by hand.

/** Where a domain came from: the contract's `eip712Domain()` (EIP-5267), or its `name()` / `version()` and the network. */
export type DomainSource = 'eip5267' | 'fallback'
export type DomainRead = { domain: Eip712Domain; source: DomainSource } | { error: string }

const NAME_VERSION_ABI = parseAbi(['function name() view returns (string)', 'function version() view returns (string)'])

// The bits of EIP-5267's `fields`, one per domain field, in the order of the standard.
const FIELD_BITS = [['name', 0x01], ['version', 0x02], ['chainId', 0x04], ['verifyingContract', 0x08], ['salt', 0x10]] as const

type Client = Pick<PublicClient, 'readContract'>

/** Whether a call failed because the contract has no such function (it returned nothing or reverted), not because of the RPC. */
const lacksFunction = (e: unknown): boolean =>
  e instanceof BaseError
  && (e.name === 'Eip712DomainNotFoundError'
    || Boolean(e.walk((c) => c instanceof ContractFunctionRevertedError || c instanceof ContractFunctionZeroDataError)))

/**
 * The domain of a contract. With EIP-5267 it is exactly the fields the contract hashes; without it, the contract's
 * `name()` and `version()` when it has them, the chain id and its address, which is what most contracts use. An RPC
 * failure is returned as an error.
 */
export async function readDomain(client: Client, address: Address, chainId: number): Promise<DomainRead> {
  try {
    const { domain, fields } = await getEip712Domain(client as PublicClient, { address })
    const bits = hexToNumber(fields)
    const picked: Eip712Domain = {}
    for (const [key, bit] of FIELD_BITS) if (bits & bit) Object.assign(picked, { [key]: domain[key] })
    return { domain: picked, source: 'eip5267' }
  } catch (e) {
    if (!lacksFunction(e)) return { error: (e as Error).message.split('\n')[0] }
  }
  const read = (functionName: 'name' | 'version') =>
    client.readContract({ address, abi: NAME_VERSION_ABI, functionName }).catch(() => undefined)
  const [name, version] = await Promise.all([read('name'), read('version')])
  const domain: Eip712Domain = {}
  if (name !== undefined) domain.name = name
  if (version !== undefined) domain.version = version
  return { domain: { ...domain, chainId, verifyingContract: address }, source: 'fallback' }
}
