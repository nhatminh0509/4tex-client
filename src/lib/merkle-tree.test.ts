import { describe, expect, it } from 'vitest'
import { buildMerkleTree, dumpTree, proofOf, splitValues, verifyProof } from './merkle-tree'

// The example in the README of @openzeppelin/merkle-tree, with the root it prints.
const README_LEAVES = [
  '0x1111111111111111111111111111111111111111, 5000000000000000000',
  '0x2222222222222222222222222222222222222222, 2500000000000000000',
].join('\n')
const README_ROOT = '0xd4dee0beab2d53f2cc83e567171bd2820e49898130a22622b10ead383e90bd77'

describe('buildMerkleTree', () => {
  it('gives the root OpenZeppelin gives for its README example', () => {
    expect(buildMerkleTree('address, uint256', README_LEAVES).tree[0]).toBe(README_ROOT)
  })

  it('gives a proof for every leaf that verifies against the root', () => {
    const lines = Array.from({ length: 7 }, (_, i) => `0x${String(i + 1).repeat(40)}, ${i * 10}`).join('\n')
    const tree = buildMerkleTree('address, uint256', lines)
    expect(tree.tree).toHaveLength(13)
    for (const leaf of tree.values) expect(verifyProof(tree.tree[0], leaf.hash, proofOf(tree.tree, leaf.treeIndex))).toBe(true)
    const other = tree.values[1]
    expect(verifyProof(tree.tree[0], other.hash, proofOf(tree.tree, tree.values[0].treeIndex))).toBe(false)
  })

  it('makes a one-leaf tree whose root is the leaf', () => {
    const tree = buildMerkleTree('uint256', '42')
    expect(tree.tree).toEqual([tree.values[0].hash])
    expect(proofOf(tree.tree, 0)).toEqual([])
  })

  it('names the line it cannot read', () => {
    expect(() => buildMerkleTree('address, uint256', `${README_LEAVES}\n0x1111111111111111111111111111111111111111`)).toThrow(/Line 3/)
    expect(() => buildMerkleTree('address', 'nope')).toThrow(/Line 1/)
    expect(() => buildMerkleTree('address', '')).toThrow()
  })

  it('dumps in the standard-v1 format', () => {
    const dump = JSON.parse(dumpTree(buildMerkleTree('address, uint256', README_LEAVES)))
    expect(dump).toMatchObject({ format: 'standard-v1', leafEncoding: ['address', 'uint256'] })
    expect(dump.tree[0]).toBe(README_ROOT)
    expect(dump.values[0].value).toEqual(['0x1111111111111111111111111111111111111111', '5000000000000000000'])
  })
})

describe('splitValues', () => {
  it('keeps arrays and quoted text whole', () => {
    expect(splitValues('0x01, [1, 2], "a, b"')).toEqual(['0x01', '[1, 2]', '"a, b"'])
  })
})
