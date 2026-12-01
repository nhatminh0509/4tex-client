import { concat, encodeAbiParameters, isHex, keccak256, type AbiParameter, type Hex } from 'viem'
import { parseArgs } from '../explorer/abi-args'
import { parseTypeList, typeOf } from './abi-encode'

// A Merkle tree built the way OpenZeppelin's `StandardMerkleTree` (@openzeppelin/merkle-tree) builds it, so roots and
// proofs match the ones its library and `MerkleProof.verify` use: each leaf is keccak256(keccak256(abi.encode(values))),
// leaves are sorted, and each pair is hashed in sorted order.

/** The hash of a leaf's values: keccak256(keccak256(abi.encode(values))). */
export function leafHash(params: readonly AbiParameter[], values: readonly unknown[]): Hex {
  return keccak256(keccak256(encodeAbiParameters(params, values)))
}

/** Orders two 32-byte hashes by their bytes: for hex of the same length, comparing lowercase text gives that order. */
const compare = (a: Hex, b: Hex) => {
  const x = a.toLowerCase()
  const y = b.toLowerCase()
  return x < y ? -1 : x > y ? 1 : 0
}
const hashPair = (a: Hex, b: Hex): Hex => keccak256(concat(compare(a, b) <= 0 ? [a, b] : [b, a]))

/** A built tree: the nodes in OpenZeppelin's array layout, and where each input leaf sits in it. */
export type MerkleTree = {
  leafEncoding: readonly string[]
  /** The nodes, root first; node i has children 2i+1 and 2i+2. */
  tree: readonly Hex[]
  /** The input leaves in the order given, with their place in `tree`. */
  values: readonly { value: readonly string[]; treeIndex: number; hash: Hex }[]
}

/**
 * Builds a tree from leaves typed one per line, their values separated by commas, for a leaf encoding such as
 * `address, uint256`. Throws on a line that does not match the encoding, naming the line.
 */
export function buildMerkleTree(encoding: string, lines: string): MerkleTree {
  const params = parseTypeList(encoding)
  if (params.length === 0) throw new Error('Give the leaf encoding, such as address, uint256.')
  const rows = lines.split('\n').map((l) => l.trim()).filter(Boolean)
  if (rows.length === 0) throw new Error('Give at least one leaf.')
  const leaves = rows.map((row, i) => {
    const value = splitValues(row)
    if (value.length !== params.length) throw new Error(`Line ${i + 1}: expected ${params.length} values, got ${value.length}.`)
    try {
      return { value, hash: leafHash(params, parseArgs(params, value)) }
    } catch (e) {
      throw new Error(`Line ${i + 1}: ${e instanceof Error ? e.message : String(e)}`)
    }
  })

  const sorted = leaves.map((leaf, i) => ({ ...leaf, i })).sort((a, b) => compare(a.hash, b.hash))
  const tree: Hex[] = new Array(2 * sorted.length - 1)
  const treeIndex: number[] = new Array(leaves.length)
  sorted.forEach((leaf, j) => {
    tree[tree.length - 1 - j] = leaf.hash
    treeIndex[leaf.i] = tree.length - 1 - j
  })
  for (let i = tree.length - 1 - sorted.length; i >= 0; i--) tree[i] = hashPair(tree[2 * i + 1], tree[2 * i + 2])

  return {
    leafEncoding: params.map(typeOf),
    tree,
    values: leaves.map((leaf, i) => ({ value: leaf.value, treeIndex: treeIndex[i], hash: leaf.hash })),
  }
}

/** The values of one line: separated by commas outside brackets and quotes, so arrays and tuples stay whole. */
export function splitValues(line: string): string[] {
  const out: string[] = []
  let depth = 0
  let quoted = false
  let current = ''
  for (const ch of line) {
    if (ch === '"') quoted = !quoted
    if (!quoted && (ch === '[' || ch === '(' || ch === '{')) depth++
    if (!quoted && (ch === ']' || ch === ')' || ch === '}')) depth--
    if (ch === ',' && depth === 0 && !quoted) {
      out.push(current.trim())
      current = ''
    } else current += ch
  }
  out.push(current.trim())
  return out
}

/** The proof of the node at `treeIndex`: the sibling of each node on the way up to the root. */
export function proofOf(tree: readonly Hex[], treeIndex: number): Hex[] {
  const proof: Hex[] = []
  for (let i = treeIndex; i > 0; i = Math.floor((i - 1) / 2)) proof.push(tree[i % 2 === 1 ? i + 1 : i - 1])
  return proof
}

/** Whether `proof` takes `leaf` (a leaf hash) to `root`, as `MerkleProof.verify` checks it. */
export function verifyProof(root: string, leaf: string, proof: readonly string[]): boolean {
  if (![root, leaf, ...proof].every((h) => isHex(h) && h.length === 66)) throw new Error('The root, leaf and proof are 32-byte hex hashes.')
  return proof.reduce<Hex>((node, sibling) => hashPair(node, sibling as Hex), leaf as Hex).toLowerCase() === root.toLowerCase()
}

/** The tree in the JSON format of `StandardMerkleTree.dump()`, which `StandardMerkleTree.load()` reads back. */
export function dumpTree(tree: MerkleTree): string {
  return JSON.stringify({
    format: 'standard-v1',
    leafEncoding: tree.leafEncoding,
    tree: tree.tree,
    values: tree.values.map((v) => ({ value: v.value, treeIndex: v.treeIndex })),
  }, null, 2)
}
