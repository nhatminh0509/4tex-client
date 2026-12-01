import { useId, useMemo } from 'react'
import { messageOf } from '../lib/abi-encode'
import type { ToolQuery } from '../lib/hash-route'
import { useT } from '../lib/i18n'
import { buildMerkleTree, dumpTree, proofOf, verifyProof } from '../lib/merkle-tree'
import { useToolInput } from '../lib/tool-input'
import { optionOf, Segmented, ToolIntro } from './tool-kit'
import { CopyButton, shortHex, ValueRow } from './ui'

type Tab = 'build' | 'verify'

const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'build', label: 'Build a tree' },
  { id: 'verify', label: 'Verify a proof' },
]

const DEFAULTS = { tab: 'build', encoding: 'address, uint256', leaves: '', pick: '', root: '', leaf: '', proof: '' }

/** A proof typed as a JSON array or as hashes separated by commas, spaces or lines. */
const proofList = (text: string) => text.replace(/[[\]"]/g, ' ').split(/[\s,]+/).filter(Boolean)

/** Builds a Merkle tree the way OpenZeppelin's StandardMerkleTree does, gives a proof for each leaf, and verifies proofs. */
export function MerklePage({ query }: { chainId: number; query?: ToolQuery }) {
  const tr = useT()
  const uid = useId()
  const { fields, set } = useToolInput('merkle', query, DEFAULTS)
  const tab = optionOf(TABS, fields.tab)

  const built = useMemo(() => {
    if (tab !== 'build' || !fields.leaves.trim()) return undefined
    try {
      return { tree: buildMerkleTree(fields.encoding, fields.leaves) }
    } catch (e) {
      return { error: messageOf(e) }
    }
  }, [tab, fields.encoding, fields.leaves])

  const tree = built?.tree
  const picked = tree && /^\d+$/.test(fields.pick) ? tree.values[Number(fields.pick)] : undefined
  const proof = tree && picked ? proofOf(tree.tree, picked.treeIndex) : undefined

  const verified = useMemo(() => {
    if (tab !== 'verify' || !fields.root.trim() || !fields.leaf.trim()) return undefined
    try {
      return { ok: verifyProof(fields.root.trim(), fields.leaf.trim(), proofList(fields.proof)) }
    } catch (e) {
      return { error: messageOf(e) }
    }
  }, [tab, fields.root, fields.leaf, fields.proof])

  return (
    <>
      <ToolIntro title="Merkle tree">{tr('Build a Merkle tree for an allowlist or airdrop the way OpenZeppelin StandardMerkleTree does, get the proof of each leaf, and verify proofs as MerkleProof.verify does.')}</ToolIntro>
      <Segmented label="Mode" options={TABS} value={tab} onChange={(id) => set('tab', id)} />

      {tab === 'build' && (
        <section className="card card-raised stack" aria-label={tr('Leaves')}>
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-encoding`}>{tr('Leaf encoding')}</label>
            <input id={`${uid}-encoding`} className="input mono" spellCheck={false} autoComplete="off" value={fields.encoding} onChange={(e) => set('encoding', e.target.value)} />
          </div>
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-leaves`}>{tr('Leaves, one per line, values separated by commas')}</label>
            <textarea id={`${uid}-leaves`} className="input mono" rows={6} spellCheck={false} value={fields.leaves} placeholder="0x1111111111111111111111111111111111111111, 5000000000000000000" onChange={(e) => set('leaves', e.target.value)} />
          </div>
          {built?.error && <span className="field-error" role="alert">{built.error}</span>}
        </section>
      )}

      {tree && (
        <section className="card card-raised stack" aria-label={tr('Tree')}>
          <ValueRow label={tr('Root')} value={tree.tree[0]} />
          <div className="cluster" style={{ justifyContent: 'space-between' }}>
            <span className="subtle">{tr('{n} leaves. Pick one for its proof.', { n: tree.values.length })}</span>
            <CopyButton value={dumpTree(tree)} label={tr('Copy the tree as JSON')} />
          </div>
          <div className="stack" role="list" style={{ gap: 2 }}>
            {tree.values.map((leaf, i) => (
              <button
                key={i} type="button" role="listitem" className="settings-link mono" aria-pressed={fields.pick === String(i)}
                style={{ border: 0, background: fields.pick === String(i) ? 'var(--accent-soft)' : 'none', font: 'inherit', textAlign: 'left' }}
                onClick={() => set('pick', fields.pick === String(i) ? '' : String(i))}
              >
                <span className="break">{leaf.value.join(', ')}</span>
                <span className="subtle">{shortHex(leaf.hash)}</span>
              </button>
            ))}
          </div>
          {picked && proof && (
            <>
              <ValueRow label={tr('Leaf hash')} value={picked.hash} />
              <ValueRow label={tr('Proof')} value={JSON.stringify(proof)} />
            </>
          )}
        </section>
      )}

      {tab === 'verify' && (
        <section className="card card-raised stack" aria-label={tr('Verify')}>
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-root`}>{tr('Root')}</label>
            <input id={`${uid}-root`} className="input mono" spellCheck={false} autoComplete="off" value={fields.root} placeholder="0x…" onChange={(e) => set('root', e.target.value)} />
          </div>
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-leaf`}>{tr('Leaf hash')}</label>
            <input id={`${uid}-leaf`} className="input mono" spellCheck={false} autoComplete="off" value={fields.leaf} placeholder="0x…" onChange={(e) => set('leaf', e.target.value)} />
          </div>
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-proof`}>{tr('Proof')}</label>
            <textarea id={`${uid}-proof`} className="input mono" rows={4} spellCheck={false} value={fields.proof} placeholder='["0x…", "0x…"]' onChange={(e) => set('proof', e.target.value)} />
          </div>
          {verified && ('error' in verified ? <span className="field-error" role="alert">{tr(verified.error ?? '')}</span>
            : <span className={verified.ok ? 'notice notice-success' : 'notice notice-danger'} role="status">{verified.ok ? tr('Valid: the proof takes the leaf to the root.') : tr('Not valid: the proof does not take the leaf to the root.')}</span>)}
        </section>
      )}
    </>
  )
}
