import { useId, useMemo, useState } from 'react'
import { type Address, type Hex } from 'viem'
import { useAccount, usePublicClient } from 'wagmi'
import type { SimulationOutcome } from '../bridge/simulate'
import { parseSimulationInput, senderOf, simulateInput, type SimulationInput } from '../explorer/simulate-input'
import { useT } from '../lib/i18n'
import { CopyButton, ValueRow, shortHex } from './ui'

const SOURCE_NAMES: Record<SimulationInput['source'], string> = { cast: 'cast command', tx: 'transaction JSON', viem: 'viem error log' }

type Run = { input: SimulationInput; sender?: Address; outcome: SimulationOutcome }

/**
 * Runs a pasted cast command, transaction or viem error as an eth_call on the latest state. Nothing is signed or
 * sent: the page shows what the call would return, or why it would revert.
 */
export function SimulatorPage({ chainId }: { chainId: number }) {
  const tr = useT()
  const uid = useId()
  const { address: connected } = useAccount()
  const client = usePublicClient({ chainId })
  const [text, setText] = useState('')
  const [run, setRun] = useState<Run>()
  const [running, setRunning] = useState(false)
  const parsed = useMemo(() => parseSimulationInput(text), [text])

  const change = (next: string) => {
    setText(next)
    setRun(undefined)
  }

  const simulate = async () => {
    if (!parsed.ok || !client) return
    const { input } = parsed
    setRunning(true)
    try {
      const outcome = await simulateInput(client, input, connected)
      setRun({ input, sender: senderOf(input, connected), outcome })
    } finally {
      setRunning(false)
    }
  }

  return (
    <>
      <div className="intro">
        <h1>{tr('Simulator')}</h1>
        <p className="muted">{tr('Paste a cast command, a transaction JSON or a viem error log. It runs as an eth_call on the latest state: nothing is signed or sent.')}</p>
      </div>

      <div className="card stack">
        <label htmlFor={`${uid}-input`} className="field-label">{tr('Input')}</label>
        <textarea
          id={`${uid}-input`}
          className="input mono"
          rows={5}
          spellCheck={false}
          value={text}
          onChange={(e) => change(e.target.value)}
          placeholder={'cast call 0x… "transfer(address,uint256)" 0x… 100\n{"to":"0x…","data":"0xa9059cbb…","value":"0x0"}'}
        />
        {text.trim() && !parsed.ok && <p className="muted" role="alert">{tr(parsed.error)}</p>}
        <div className="cluster">
          <button type="button" className="primary" onClick={simulate} disabled={!parsed.ok || running || !client}>
            {running ? tr('Simulating…') : tr('Simulate')}
          </button>
        </div>
      </div>

      {parsed.ok && <Parsed input={parsed.input} sender={senderOf(parsed.input, connected)} connected={connected} />}
      {run && <Result run={run} />}
    </>
  )
}

function Parsed({ input, sender, connected }: { input: SimulationInput; sender?: Address; connected?: Address }) {
  const tr = useT()
  const sourceName = tr(SOURCE_NAMES[input.source])
  const from = input.from ? `${input.from} (${tr('from the input')})` : connected ? `${connected} (${tr('connected wallet')})` : tr('none')
  return (
    <div className="card stack">
      <h2>{tr('Parsed from {source}', { source: sourceName })}</h2>
      <ValueRow label={tr('To')} value={input.to} />
      <ValueRow label={tr('Function')} value={input.signature ?? tr('none, raw calldata')} />
      <ValueRow label={tr('Data')} value={`${shortHex(input.data, 10, 6)} (${Math.max(0, (input.data.length - 2) / 2)} bytes)`} />
      <ValueRow label={tr('Value')} value={`${input.value ?? 0n} wei`} />
      <ValueRow label={tr('From')} value={from} />
      {!sender && <p className="muted">{tr('No sender: the call runs without a from, so msg.sender is the zero address.')}</p>}
      {input.write && <p className="muted">{tr('cast send is simulated as a call. Nothing is signed or sent.')}</p>}
      {input.rpcUrl && <p className="muted">{tr('The command names an RPC URL. The simulation uses the network selected in the app.')}</p>}
    </div>
  )
}

function Result({ run }: { run: Run }) {
  const tr = useT()
  const { outcome } = run
  if (outcome.status === 'success') {
    return (
      <div className="card stack">
        <h2>{tr('Success')}</h2>
        <ValueRow label={tr('Return data')} value={outcome.returnData === '0x' ? tr('none') : outcome.returnData} />
        {outcome.gas !== undefined && <ValueRow label={tr('Gas estimate')} value={outcome.gas.toString()} />}
        {outcome.returnData !== '0x' && <CopyButton value={outcome.returnData} label={tr('Copy return data')} />}
      </div>
    )
  }
  if (outcome.status === 'reverted') {
    return (
      <div className="card stack">
        <h2>{tr('Reverted')}</h2>
        <ValueRow label={tr('Reason')} value={outcome.reason} />
        {outcome.data && <ValueRow label={tr('Revert data')} value={outcome.data as Hex} />}
      </div>
    )
  }
  return (
    <div className="card stack">
      <h2>{tr('Failed')}</h2>
      <ValueRow label={tr('Reason')} value={outcome.reason} />
    </div>
  )
}
