import { formatEther, formatGwei, getAddress, isHex, keccak256, parseTransaction, recoverTransactionAddress, size, type Address, type Hex, type TransactionSerialized } from 'viem'

/** A raw transaction, read back into its fields. */
export type RawTx = {
  type: string
  /** The fields in the order a block explorer lists them, as label and text. */
  fields: readonly (readonly [label: string, value: string])[]
  chainId?: number
  to?: Address
  data?: Hex
  /** The transaction hash and its sender, when the transaction is signed. */
  hash?: Hex
  from?: Address
}

const gwei = (value: bigint) => `${formatGwei(value)} gwei`
/** A list field written as indented JSON, with integers as digits. */
const listJson = (value: unknown) => JSON.stringify(value, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2)

/**
 * Reads a serialized transaction of any type (legacy, EIP-2930, EIP-1559, EIP-4844 and EIP-7702). A signed one also
 * gets its hash and the address that signed it. Throws when the text is not a transaction.
 */
export async function decodeRawTx(input: string): Promise<RawTx> {
  const raw = input.trim().toLowerCase()
  if (!isHex(raw) || raw.length < 4) throw new Error('A raw transaction is 0x hex.')
  const serialized = raw as TransactionSerialized
  const tx = parseTransaction(serialized)
  const fields: [string, string][] = [['Type', tx.type ?? 'legacy']]
  const add = (label: string, value: string | undefined) => { if (value !== undefined) fields.push([label, value]) }

  add('Chain ID', tx.chainId?.toString())
  add('Nonce', tx.nonce?.toString())
  const to = tx.to ? getAddress(tx.to) : undefined
  add('To', to ?? 'Contract creation')
  add('Value', tx.value !== undefined ? `${formatEther(tx.value)} ETH (${tx.value} wei)` : undefined)
  add('Gas limit', tx.gas?.toString())
  add('Gas price', tx.gasPrice !== undefined ? gwei(tx.gasPrice) : undefined)
  add('Max fee per gas', tx.maxFeePerGas !== undefined ? gwei(tx.maxFeePerGas) : undefined)
  add('Max priority fee per gas', tx.maxPriorityFeePerGas !== undefined ? gwei(tx.maxPriorityFeePerGas) : undefined)
  add('Max fee per blob gas', tx.maxFeePerBlobGas !== undefined ? gwei(tx.maxFeePerBlobGas) : undefined)
  add('Data', tx.data ? `${size(tx.data)} bytes` : '0 bytes')
  if ('accessList' in tx && tx.accessList?.length) add('Access list', listJson(tx.accessList))
  if ('blobVersionedHashes' in tx && tx.blobVersionedHashes?.length) add('Blob versioned hashes', tx.blobVersionedHashes.join('\n'))
  if ('authorizationList' in tx && tx.authorizationList?.length) add('Authorization list', listJson(tx.authorizationList))

  const signed = tx.r !== undefined && tx.s !== undefined
  if (signed) {
    // A legacy transaction signs with v; the typed ones with yParity, from which viem derives a v of its own.
    if (tx.type === 'legacy') add('v', tx.v?.toString())
    else add('yParity', tx.yParity?.toString())
    add('r', tx.r)
    add('s', tx.s)
  }
  return {
    type: tx.type ?? 'legacy',
    fields,
    chainId: tx.chainId,
    to,
    data: tx.data,
    hash: signed ? keccak256(serialized) : undefined,
    from: signed ? await recoverTransactionAddress({ serializedTransaction: serialized }) : undefined,
  }
}
