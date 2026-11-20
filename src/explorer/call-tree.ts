import type { Abi, Hex } from 'viem'
import { abiFromSignatures } from './decode'
import { COMMON_ABI } from './builtin-abis'
import { functionNameBySelector } from './method-name'
import { innerPayloads } from './inner-payloads'
import type { SignatureMap } from './signatures'

/** A call and the calls inside its payloads, one level per tier. */
export type CallNode = { selector: Hex; name?: string; children: CallNode[] }

/** Tiers below the transaction's own call that are read: a batch inside a batch stops after this many. */
export const MAX_TIERS = 3

export type CallTreeInput = {
  input: Hex
  /** The ABI of the contract the transaction was sent to; undefined when it is not known. */
  target?: Abi
  /** The ABIs the user saved, tried after the target. */
  saved?: Abi
}

type Known = { target?: Abi; saved?: Abi; signatures: SignatureMap }

const selectorOf = (input: Hex) => input.slice(0, 10).toLowerCase() as Hex

// One call: its name from the ABIs known for it, then from the text signatures found for its selector. Its payloads
// are read with the same ABIs, so a payload whose selector has a signature gets its arguments decoded from it.
function nodeFor(input: Hex, tiers: number, known: Known): CallNode {
  const selector = selectorOf(input)
  const candidates = known.signatures.get(selector) ?? []
  const signatureAbi = candidates.length ? abiFromSignatures(candidates, 'function') : undefined
  const name = functionNameBySelector([known.target, known.saved, COMMON_ABI], selector) ?? candidates[0]?.split('(')[0]
  const children = tiers > 1
    ? innerPayloads(input, [known.target, known.saved, COMMON_ABI, signatureAbi])
      .map((payload) => nodeFor(payload, tiers - 1, { signatures: known.signatures, saved: known.saved }))
    : []
  return { selector, name, children }
}

/**
 * True when every call in the tree is named or has been answered for by a database, so reading it again would give
 * the same tree. A call whose lookup failed is not settled: it is read again on the next visit.
 */
export function isSettled(node: CallNode, answered: (selector: Hex) => boolean): boolean {
  return (node.name !== undefined || answered(node.selector)) && node.children.every((child) => isSettled(child, answered))
}

/** Every node of the tree whose name is not known yet, by selector. */
function unnamed(node: CallNode, out: Set<Hex>): Set<Hex> {
  if (node.name === undefined) out.add(node.selector)
  for (const child of node.children) unnamed(child, out)
  return out
}

/**
 * The call trees of a list of transactions. Names come from the known ABIs first; a selector they do not cover is
 * looked up in the signature databases, and the trees are read again, since a looked-up call can reveal payloads
 * that were not readable before. Stops when every name is known or after `MAX_TIERS` rounds.
 */
export async function buildCallTrees(
  calls: readonly CallTreeInput[],
  lookup: (selectors: Hex[]) => Promise<SignatureMap>,
): Promise<CallNode[]> {
  const signatures: SignatureMap = new Map()
  let trees: CallNode[] = []
  for (let round = 0; round <= MAX_TIERS; round++) {
    trees = calls.map((call) => nodeFor(call.input, MAX_TIERS + 1, { target: call.target, saved: call.saved, signatures }))
    const missing = [...new Set(trees.flatMap((tree) => [...unnamed(tree, new Set())]))].filter((s) => !signatures.has(s))
    if (missing.length === 0 || round === MAX_TIERS) break
    const found = await lookup(missing)
    // A selector nothing answered for is recorded as empty, so it is not asked for again.
    for (const s of missing) signatures.set(s, found.get(s) ?? [])
  }
  return trees
}
