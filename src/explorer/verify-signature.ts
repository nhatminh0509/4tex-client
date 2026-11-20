import {
  hashMessage, hashTypedData, isAddressEqual, isErc6492Signature, isHex, recoverAddress, size, type Address, type Hex,
  type PublicClient, type SignableMessage,
} from 'viem'
import { viemTypedData, type TypedData } from './typed-data'

// Checks a signature of a message or of typed data against an address: by recovering the signer for a plain key, and
// on chain for a smart account (EIP-1271), deployed or not yet (EIP-6492).

export type SignedPayload = { kind: 'message'; message: SignableMessage } | { kind: 'typed'; data: TypedData }

/** Who signed: a plain key, a deployed contract account, or an account deployed only by the signature's wrapper. */
export type SignerKind = 'eoa' | 'erc1271' | 'erc6492'

export type Verification = { valid: boolean; signer: SignerKind; recovered?: Address } | { error: string }

type Client = Pick<PublicClient, 'getCode' | 'verifyHash'>

/** The hash that is signed for a payload. */
export const payloadHash = (payload: SignedPayload): Hex =>
  payload.kind === 'message' ? hashMessage(payload.message) : hashTypedData(viemTypedData(payload.data))

/**
 * The address whose key made `signature` over the payload, and the hash that was signed. Only a plain key's signature
 * (65 bytes, or 64 compact) can be recovered; a smart account's has to be verified against its address.
 */
export async function recoverSigner(
  { signature, payload }: { signature: string; payload: SignedPayload },
): Promise<{ recovered: Address; hash: Hex } | { error: string }> {
  const value = signature.trim()
  if (!isHex(value)) return { error: 'The signature must be 0x hex.' }
  if (isErc6492Signature(value)) return { error: 'This is a smart account signature (EIP-6492): it cannot be recovered, verify it against the account\'s address.' }
  if (size(value) !== 65 && size(value) !== 64) return { error: `A signature is 65 bytes, or 64 in compact form; this is ${size(value)}. A smart account signature cannot be recovered, verify it against the account's address.` }
  const hash = payloadHash(payload)
  try {
    return { recovered: await recoverAddress({ hash, signature: value }), hash }
  } catch (e) {
    return { error: (e as Error).message.split('\n')[0] }
  }
}

/**
 * Whether `signature` is `address`'s signature of the payload. A signature that recovers to the address is valid with
 * no RPC call; any other is checked on chain through the client, when there is one.
 */
export async function verifySignature(
  { client, address, signature, payload }: { client?: Client; address: Address; signature: Hex; payload: SignedPayload },
): Promise<Verification> {
  if (!isHex(signature)) return { error: 'The signature must be 0x hex.' }
  const hash = payloadHash(payload)
  const recovery = await recoverSigner({ signature, payload })
  const recovered = 'recovered' in recovery ? recovery.recovered : undefined
  if (recovered && isAddressEqual(recovered, address)) return { valid: true, signer: 'eoa', recovered }
  const wrapped = isErc6492Signature(signature)
  if (!client) return { valid: false, signer: wrapped ? 'erc6492' : 'eoa', recovered }
  try {
    const [code, valid] = await Promise.all([client.getCode({ address }), client.verifyHash({ address, hash, signature })])
    const signer: SignerKind = wrapped ? 'erc6492' : code && code !== '0x' ? 'erc1271' : 'eoa'
    return { valid, signer, recovered }
  } catch (e) {
    return { error: (e as Error).message.split('\n')[0] }
  }
}
