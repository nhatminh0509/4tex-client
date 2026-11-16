import type { Abi, Hex } from 'viem'
import { signatureOf } from './decode'
import { itemSelector } from './selectors'

export type AbiEntryInfo = { signature: string; selector: Hex }
export type AbiSummary = { functions: AbiEntryInfo[]; events: AbiEntryInfo[]; errors: AbiEntryInfo[] }

/** The functions, events and errors of an ABI with the selector each is matched by (4 bytes, or topic0 for events). */
export function describeAbi(abi: Abi): AbiSummary {
  const out: AbiSummary = { functions: [], events: [], errors: [] }
  for (const item of abi) {
    const selector = itemSelector(item)
    if (!selector) continue
    if (item.type === 'function') out.functions.push({ signature: signatureOf(item.name, item.inputs), selector })
    else if (item.type === 'error') out.errors.push({ signature: signatureOf(item.name, item.inputs), selector })
    else if (item.type === 'event') out.events.push({ signature: signatureOf(item.name, item.inputs), selector })
  }
  return out
}

/** Whether a free-text query (address part, name part or selector) matches an ABI entry's address or content. */
export function matchesQuery(query: string, address: string, summary: AbiSummary | undefined): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  if (address.toLowerCase().includes(q)) return true
  return [...(summary?.functions ?? []), ...(summary?.events ?? []), ...(summary?.errors ?? [])]
    .some((e) => e.signature.toLowerCase().includes(q) || e.selector.toLowerCase().startsWith(q))
}
