import { getAddress, isAddress, type Address } from 'viem'
import { normalize } from 'viem/ens'

/** The text records the ENS tool reads for a name, with their labels. */
export const ENS_TEXT_KEYS: readonly { key: string; label: string }[] = [
  { key: 'description', label: 'Description' },
  { key: 'url', label: 'Website' },
  { key: 'com.twitter', label: 'X (Twitter)' },
  { key: 'com.github', label: 'GitHub' },
  { key: 'email', label: 'Email' },
]

/** What the ENS tool was given: a name to resolve, an address to look up, or text that is neither. */
export type EnsInput = { kind: 'name'; name: string } | { kind: 'address'; address: Address } | { kind: 'invalid'; error: string }

/** Reads the tool's input: a 0x address, or an ENS name normalized by ENSIP-15 (so `VitaLik.eth` is `vitalik.eth`). */
export function ensInput(text: string): EnsInput | undefined {
  const value = text.trim()
  if (!value) return undefined
  if (isAddress(value, { strict: false })) return { kind: 'address', address: getAddress(value) }
  if (!value.includes('.')) return { kind: 'invalid', error: 'An ENS name has a dot, such as vitalik.eth.' }
  try {
    return { kind: 'name', name: normalize(value) }
  } catch {
    return { kind: 'invalid', error: 'This name has characters ENS does not allow.' }
  }
}
