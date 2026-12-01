import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import { mainnet } from 'viem/chains'
import { usePublicClient } from 'wagmi'
import { messageOf } from '../lib/abi-encode'
import { ENS_TEXT_KEYS, ensInput } from '../lib/ens'
import { addressHref, routeHref, type ToolQuery } from '../lib/hash-route'
import { useT } from '../lib/i18n'
import { useToolInput } from '../lib/tool-input'
import { ToolIntro } from './tool-kit'
import { ValueRow } from './ui'

const DEFAULTS = { q: '' }

/** ENS lives on Ethereum mainnet, so the tool reads it there whatever network is selected. */
const ENS_CHAIN = mainnet.id

/** Resolves an ENS name to its address, avatar and text records, or looks up the primary name of an address. */
export function EnsPage({ query }: { chainId: number; query?: ToolQuery }) {
  const tr = useT()
  const uid = useId()
  const client = usePublicClient({ chainId: ENS_CHAIN })
  const { fields, set } = useToolInput('ens', query, DEFAULTS)
  const input = ensInput(fields.q)

  const lookup = useQuery({
    queryKey: ['ens', input?.kind === 'name' ? input.name : input?.kind === 'address' ? input.address : ''],
    enabled: Boolean(client) && (input?.kind === 'name' || input?.kind === 'address'),
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      if (!client || !input || input.kind === 'invalid') return undefined
      if (input.kind === 'address') return { name: await client.getEnsName({ address: input.address }) }
      const name = input.name
      const [address, avatar, ...texts] = await Promise.all([
        client.getEnsAddress({ name }),
        client.getEnsAvatar({ name }).catch(() => null),
        ...ENS_TEXT_KEYS.map(({ key }) => client.getEnsText({ name, key }).catch(() => null)),
      ])
      return { address, avatar, texts: ENS_TEXT_KEYS.map((t, i) => ({ ...t, value: texts[i] })).filter((t) => t.value) }
    },
  })
  const data = lookup.data

  return (
    <>
      <ToolIntro title="ENS">{tr('Resolve an ENS name to its address, avatar and records, or find the primary name of an address. Read from Ethereum mainnet, whatever network is selected.')}</ToolIntro>

      <section className="card card-raised stack" aria-label={tr('Input')}>
        <div className="field">
          <label className="field-label" htmlFor={`${uid}-q`}>{tr('ENS name or address')}</label>
          <input
            id={`${uid}-q`} className="input mono" spellCheck={false} autoComplete="off" value={fields.q} placeholder="vitalik.eth"
            aria-invalid={input?.kind === 'invalid'} onChange={(e) => set('q', e.target.value)}
          />
          {input?.kind === 'invalid' && <span className="field-error" role="alert">{tr(input.error)}</span>}
          {input?.kind === 'name' && input.name !== fields.q.trim() && <span className="subtle">{tr('Normalized: {name}', { name: input.name })}</span>}
        </div>
      </section>

      {(lookup.isFetching || lookup.error || data) && (
        <section className="card card-raised stack" aria-label={tr('Result')} aria-busy={lookup.isFetching}>
          {lookup.isFetching && !data && <span className="subtle">{tr('Reading from Ethereum mainnet')}</span>}
          {lookup.error && (
            <div className="notice notice-danger" role="alert">
              {messageOf(lookup.error)} <a href={routeHref({ view: 'rpc' })}>{tr('Check the Ethereum RPC in the RPC settings.')}</a>
            </div>
          )}
          {data && 'name' in data && (data.name ? <ValueRow label={tr('Primary name')} value={data.name} />
            : <span className="subtle">{tr('This address has no primary ENS name.')}</span>)}
          {data && 'address' in data && (
            data.address ? (
              <>
                {data.avatar && <img src={data.avatar} alt="" width={64} height={64} style={{ borderRadius: 'var(--radius-md)', objectFit: 'cover' }} />}
                <ValueRow label={tr('Address')} value={data.address} />
                {data.texts.map((t) => <ValueRow key={t.key} label={tr(t.label)} value={t.value ?? ''} />)}
                <a className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} href={addressHref(data.address, ENS_CHAIN)}>{tr('Open in Explorer')}</a>
              </>
            ) : <span className="subtle">{tr('Not registered, or no address is set for this name.')}</span>
          )}
        </section>
      )}
    </>
  )
}
