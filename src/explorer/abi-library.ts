import type { Abi, Hex } from 'viem'
import { getAbiStoreVersion, listAbis, listBindings } from '../lib/abi-store'
import { mergeAbis } from './resolve-abi'
import { itemSelector } from './selectors'

type Entry = { abi: Abi; /** selector (lowercase) -> name of the library ABI it comes from */ names: Map<Hex, string> }
let cache: { version: number; byChain: Map<number, Entry> } = { version: -1, byChain: new Map() }

function entry(chainId: number): Entry {
  const version = getAbiStoreVersion()
  if (cache.version !== version) cache = { version, byChain: new Map() }
  let e = cache.byChain.get(chainId)
  if (!e) {
    const onThisNetwork = new Set(listBindings().filter((b) => b.chainId === chainId).map((b) => b.abiId))
    const records = listAbis()
    const ordered = [...records.filter((r) => onThisNetwork.has(r.id)), ...records.filter((r) => !onThisNetwork.has(r.id))]
    const names = new Map<Hex, string>()
    for (const r of ordered) {
      for (const item of r.abi ?? []) {
        const sel = itemSelector(item)
        if (sel && !names.has(sel)) names.set(sel, r.name)
      }
    }
    e = { abi: mergeAbis(...ordered.map((r) => r.abi)), names }
    cache.byChain.set(chainId, e)
  }
  return e
}

/**
 * Every ABI in the library merged into one (first item per signature wins), the ones aliased to a contract
 * on this network first. Used to decode by selector: a call, event or error is matched against all of
 * them, not just the ABI of the address it was sent to, whichever network or contract it was added for.
 * The merged array is reused until a saved ABI or alias changes, which also lets the selector index built
 * over it be reused.
 */
export const libraryAbi = (chainId: number): Abi => entry(chainId).abi

/** The name of the library ABI a selector (4 bytes, or topic0 for an event) was matched in. */
export const libraryAbiName = (chainId: number, selector: Hex): string | undefined => entry(chainId).names.get(selector.toLowerCase() as Hex)
