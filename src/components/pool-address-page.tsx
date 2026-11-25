import { useId, useState } from 'react'
import { isAddress, zeroAddress, type Address } from 'viem'
import { useT } from '../lib/i18n'
import { sortAddresses, splitAddresses, v3PoolAddress, v4PoolKey, V3_MAX_FEE } from '../lib/pool-address'
import { V4_BY_ID } from '../v4/chains'
import { DYNAMIC_FEE_FLAG, poolIdOf, validatePoolKey, type PoolKey } from '../v4/pool-key'
import { feePercent } from '../v4/state-view'
import { CopyButton, ValueRow } from './ui'

type Tab = 'sort' | 'v3' | 'v4'

const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'sort', label: 'Sort addresses' },
  { id: 'v3', label: 'Uniswap v3 address' },
  { id: 'v4', label: 'Uniswap v4 PoolId' },
]

/** The fee tiers of Uniswap v3, in pips. */
const V3_FEE_TIERS = [100, 500, 3000, 10000] as const

/** A number typed in a field; an empty field is NaN, so it fails the checks that follow. */
const numberOf = (text: string) => (text.trim() === '' ? NaN : Number(text))

const isAddressText = (text: string) => isAddress(text.trim(), { strict: false })

/** Sorts addresses typed in any separator, and lists the words that are not addresses. */
function SortTab() {
  const tr = useT()
  const id = useId()
  const [text, setText] = useState('')
  const words = splitAddresses(text)
  const invalid = words.filter((word) => !isAddressText(word))
  const sorted = words.length > 0 && invalid.length === 0 ? sortAddresses(words) : []

  return (
    <section className="card card-raised stack" aria-label={tr('Addresses to sort')}>
      <div className="field">
        <label className="field-label" htmlFor={id}>{tr('Addresses')}</label>
        <textarea
          id={id} className="input" rows={5} spellCheck={false} value={text}
          placeholder={tr('One address per line, or separated by spaces or commas')}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      {invalid.length > 0 && <span className="field-error" role="alert">{tr('Not an address: {words}', { words: invalid.join(', ') })}</span>}
      {sorted.length > 0 && (
        <>
          <div className="cluster" style={{ justifyContent: 'space-between' }}>
            <span className="subtle">{tr('Ascending order, as Uniswap orders token0 and token1')}</span>
            <CopyButton value={sorted.join('\n')} label={tr('Copy all')} />
          </div>
          {sorted.map((address, i) => <ValueRow key={address} label={`#${i + 1}`} value={address} />)}
        </>
      )}
    </section>
  )
}

/** The address of a Uniswap v3 pool from its factory on the selected chain, the tokens in any order and the fee. */
function V3Tab({ chainId }: { chainId: number }) {
  const tr = useT()
  const uid = useId()
  const [tokenA, setTokenA] = useState('')
  const [tokenB, setTokenB] = useState('')
  const [fee, setFee] = useState('3000')
  const deployment = V4_BY_ID.get(chainId)
  const factory = deployment?.v3Factory
  const feeValue = numberOf(fee)
  const feeOk = Number.isInteger(feeValue) && feeValue >= 0 && feeValue <= V3_MAX_FEE

  let problem: string | undefined
  let result: { token0: Address; token1: Address; pool: Address } | undefined
  if (!factory) {
    problem = tr('Uniswap v3 is not deployed on {chain}.', { chain: deployment?.chain.name ?? String(chainId) })
  } else if (tokenA.trim() && tokenB.trim()) {
    if (!isAddressText(tokenA) || !isAddressText(tokenB)) problem = tr('Enter two token addresses.')
    else if (tokenA.trim().toLowerCase() === tokenB.trim().toLowerCase()) problem = tr('The two tokens must be different.')
    else if (!feeOk) problem = tr('The fee must be a whole number of pips, from 0 to {max}.', { max: V3_MAX_FEE })
    else {
      const [token0, token1] = sortAddresses([tokenA.trim(), tokenB.trim()])
      result = { token0, token1, pool: v3PoolAddress(factory, token0, token1, feeValue) }
    }
  }

  return (
    <section className="card card-raised stack" aria-label={tr('Uniswap v3 pool')}>
      <div className="field">
        <label className="field-label" htmlFor={`${uid}-a`}>{tr('Token A')}</label>
        <input id={`${uid}-a`} className="input" spellCheck={false} autoComplete="off" value={tokenA} placeholder="0x…" onChange={(e) => setTokenA(e.target.value)} />
      </div>
      <div className="field">
        <label className="field-label" htmlFor={`${uid}-b`}>{tr('Token B')}</label>
        <input id={`${uid}-b`} className="input" spellCheck={false} autoComplete="off" value={tokenB} placeholder="0x…" onChange={(e) => setTokenB(e.target.value)} />
      </div>
      <div className="field">
        <label className="field-label" htmlFor={`${uid}-fee`}>{tr('Fee (pips, 1e6 = 100%)')}</label>
        <input id={`${uid}-fee`} className="input" inputMode="numeric" spellCheck={false} autoComplete="off" value={fee} onChange={(e) => setFee(e.target.value)} />
        <div className="cluster">
          {V3_FEE_TIERS.map((tier) => (
            <button key={tier} type="button" className={`btn btn-sm ${fee === String(tier) ? 'btn-soft' : 'btn-outline'}`} onClick={() => setFee(String(tier))}>
              {feePercent(tier)}
            </button>
          ))}
        </div>
      </div>
      {problem ? <span className="field-error" role="alert">{problem}</span> : null}
      {result && (
        <>
          <ValueRow label="token0" value={result.token0} />
          <ValueRow label="token1" value={result.token1} />
          <ValueRow label={tr('Pool address')} value={result.pool} />
        </>
      )}
      <span className="subtle">{tr('Computed with CREATE2 from the v3 factory of the selected network. The pool exists only when it was created on-chain.')}</span>
    </section>
  )
}

/** The PoolId of a Uniswap v4 pool, hashed from its PoolKey: the two currencies in any order, the native currency as the zero address. */
function V4Tab() {
  const tr = useT()
  const uid = useId()
  const [currencyA, setCurrencyA] = useState('')
  const [currencyB, setCurrencyB] = useState('')
  const [fee, setFee] = useState('3000')
  const [tickSpacing, setTickSpacing] = useState('60')
  const [hooks, setHooks] = useState('')

  let problem: string | undefined
  let key: PoolKey | undefined
  if (currencyA.trim() || currencyB.trim()) {
    if (!isAddressText(currencyA) || !isAddressText(currencyB)) {
      problem = tr('Enter two currency addresses. Use the zero address for native ETH.')
    } else if (hooks.trim() && !isAddressText(hooks)) {
      problem = tr('The hooks must be an address, or empty for no hooks.')
    } else {
      const candidate = v4PoolKey(currencyA.trim() as Address, currencyB.trim() as Address, numberOf(fee), numberOf(tickSpacing), (hooks.trim() || zeroAddress) as Address)
      const errors = validatePoolKey(candidate)
      if (errors.length) problem = errors.join('. ')
      else key = candidate
    }
  }

  return (
    <section className="card card-raised stack" aria-label={tr('Uniswap v4 PoolId')}>
      <div className="field">
        <label className="field-label" htmlFor={`${uid}-a`}>{tr('Currency A')}</label>
        <input id={`${uid}-a`} className="input" spellCheck={false} autoComplete="off" value={currencyA} placeholder="0x…" onChange={(e) => setCurrencyA(e.target.value)} />
      </div>
      <div className="field">
        <label className="field-label" htmlFor={`${uid}-b`}>{tr('Currency B')}</label>
        <input id={`${uid}-b`} className="input" spellCheck={false} autoComplete="off" value={currencyB} placeholder="0x…" onChange={(e) => setCurrencyB(e.target.value)} />
      </div>
      <div className="field">
        <label className="field-label" htmlFor={`${uid}-fee`}>{tr('Fee (pips, or 8388608 for a dynamic fee)')}</label>
        <input id={`${uid}-fee`} className="input" inputMode="numeric" spellCheck={false} autoComplete="off" value={fee} onChange={(e) => setFee(e.target.value)} />
      </div>
      <div className="field">
        <label className="field-label" htmlFor={`${uid}-tick`}>{tr('Tick spacing')}</label>
        <input id={`${uid}-tick`} className="input" inputMode="numeric" spellCheck={false} autoComplete="off" value={tickSpacing} onChange={(e) => setTickSpacing(e.target.value)} />
      </div>
      <div className="field">
        <label className="field-label" htmlFor={`${uid}-hooks`}>{tr('Hooks (empty for none)')}</label>
        <input id={`${uid}-hooks`} className="input" spellCheck={false} autoComplete="off" value={hooks} placeholder="0x…" onChange={(e) => setHooks(e.target.value)} />
      </div>
      {problem ? <span className="field-error" role="alert">{problem}</span> : null}
      {key && (
        <>
          <ValueRow label="currency0" value={key.currency0} />
          <ValueRow label="currency1" value={key.currency1} />
          <ValueRow label={tr('Fee')} value={key.fee === DYNAMIC_FEE_FLAG ? tr('Dynamic fee') : String(key.fee)} />
          <ValueRow label="tickSpacing" value={String(key.tickSpacing)} />
          <ValueRow label="hooks" value={key.hooks} />
          <div className="cluster" style={{ justifyContent: 'space-between' }}>
            <span className="subtle">{tr('PoolId = keccak256 of the PoolKey')}</span>
            <CopyButton value={poolIdOf(key)} label={tr('Copy PoolId')} />
          </div>
          <ValueRow label="PoolId" value={poolIdOf(key)} />
        </>
      )}
    </section>
  )
}

/** Three calculators for pool addresses: sorts token addresses, computes a Uniswap v3 pool address and a Uniswap v4 PoolId. Nothing is read from or sent to a chain. */
export function PoolAddressPage({ chainId }: { chainId: number }) {
  const tr = useT()
  const [tab, setTab] = useState<Tab>('sort')

  return (
    <>
      <div className="intro">
        <h1>{tr('Pool address')}</h1>
        <p className="muted">{tr('Sort token addresses the way Uniswap orders them, then compute a Uniswap v3 pool address or a Uniswap v4 PoolId.')}</p>
      </div>

      <div className="segmented segmented-sm" role="group" aria-label={tr('Calculation')} style={{ alignSelf: 'flex-start' }}>
        {TABS.map((t) => (
          <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>{tr(t.label)}</button>
        ))}
      </div>

      {tab === 'sort' && <SortTab />}
      {tab === 'v3' && <V3Tab chainId={chainId} />}
      {tab === 'v4' && <V4Tab />}
    </>
  )
}
