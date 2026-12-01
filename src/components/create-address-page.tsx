import { useId, useMemo } from 'react'
import type { Address } from 'viem'
import { messageOf } from '../lib/abi-encode'
import { create2Address, CREATE2_DEPLOYER, createAddress, initCodeHashOf, saltOf } from '../lib/create-address'
import { addressHref, type ToolQuery } from '../lib/hash-route'
import { useT } from '../lib/i18n'
import { useToolInput } from '../lib/tool-input'
import { optionOf, Segmented, ToolIntro } from './tool-kit'
import { ValueRow } from './ui'

type Tab = 'create' | 'create2'

const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'create', label: 'CREATE' },
  { id: 'create2', label: 'CREATE2' },
]

const DEFAULTS = { tab: 'create2', deployer: '', nonce: '', salt: '', code: '' }

/** Computes the address of a contract before it is deployed, from CREATE's deployer and nonce or CREATE2's salt and code. */
export function CreateAddressPage({ chainId, query }: { chainId: number; query?: ToolQuery }) {
  const tr = useT()
  const uid = useId()
  const { fields, set } = useToolInput('create-address', query, DEFAULTS)
  const tab = optionOf(TABS, fields.tab)

  const result = useMemo((): { address?: Address; error?: string; salt?: ReturnType<typeof saltOf>; codeHash?: string } => {
    const ready = tab === 'create' ? fields.deployer.trim() && fields.nonce.trim() : fields.deployer.trim() && fields.code.trim()
    if (!ready) return {}
    try {
      if (tab === 'create') return { address: createAddress(fields.deployer, fields.nonce) }
      return { address: create2Address(fields.deployer, fields.salt, fields.code), salt: saltOf(fields.salt), codeHash: initCodeHashOf(fields.code) }
    } catch (e) {
      return { error: messageOf(e) }
    }
  }, [tab, fields.deployer, fields.nonce, fields.salt, fields.code])

  return (
    <>
      <ToolIntro title="Contract address">{tr('Compute the address a contract will get, from the deployer and its nonce (CREATE) or from a salt and the creation code (CREATE2).')}</ToolIntro>
      <Segmented label="Opcode" options={TABS} value={tab} onChange={(id) => set('tab', id)} />

      <section className="card card-raised stack" aria-label={tr('Input')}>
        <div className="field">
          <label className="field-label" htmlFor={`${uid}-deployer`}>{tr('Deployer')}</label>
          <input id={`${uid}-deployer`} className="input mono" spellCheck={false} autoComplete="off" value={fields.deployer} placeholder="0x…" onChange={(e) => set('deployer', e.target.value)} />
          {tab === 'create2' && (
            <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => set('deployer', CREATE2_DEPLOYER)}>
              {tr('Use the CREATE2 Deployer Proxy')}
            </button>
          )}
        </div>
        {tab === 'create' ? (
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-nonce`}>{tr('Nonce')}</label>
            <input id={`${uid}-nonce`} className="input mono" inputMode="numeric" value={fields.nonce} placeholder="0" onChange={(e) => set('nonce', e.target.value)} />
          </div>
        ) : (
          <>
            <div className="field">
              <label className="field-label" htmlFor={`${uid}-salt`}>{tr('Salt (hex, or text to hash with keccak256)')}</label>
              <input id={`${uid}-salt`} className="input mono" spellCheck={false} autoComplete="off" value={fields.salt} placeholder="0x…" onChange={(e) => set('salt', e.target.value)} />
            </div>
            <div className="field">
              <label className="field-label" htmlFor={`${uid}-code`}>{tr('Init code, or its keccak256 hash')}</label>
              <textarea id={`${uid}-code`} className="input mono" rows={4} spellCheck={false} value={fields.code} placeholder="0x6080…" onChange={(e) => set('code', e.target.value)} />
            </div>
          </>
        )}
        {result.error && <span className="field-error" role="alert">{tr(result.error)}</span>}
      </section>

      {result.address && (
        <section className="card card-raised stack" aria-label={tr('Result')}>
          <ValueRow label={tr('Contract address')} value={result.address} />
          {result.salt && <ValueRow label={result.salt.hashed ? tr('Salt (keccak256 of the text)') : tr('Salt')} value={result.salt.salt} />}
          {result.codeHash && <ValueRow label={tr('Init code hash')} value={result.codeHash} />}
          <a className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} href={addressHref(result.address, chainId)}>{tr('Open in Explorer')}</a>
        </section>
      )}
    </>
  )
}
