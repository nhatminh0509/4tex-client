import { getAddress, isAddress, isHex, type Address, type Hex } from 'viem'
import type { AccountOverride, SlotValue } from '../bridge/simulate'

/**
 * A call to show as a simulated transaction: what the Simulator or the explorer's Simulate tab ran, written into the
 * URL so the page can run it again and the link can be shared. `block` is the block it runs on top of; a link always
 * names one, so it gives the same result whenever it is opened.
 */
export type SimulationQuery = {
  from?: Address
  to?: Address
  data?: Hex
  value?: bigint
  gas?: bigint
  block?: bigint
  /** Balances, nonces and storage set before the call runs (token balances are storage writes here). */
  overrides?: AccountOverride[]
  /** An RPC of the user's to run on instead of the app's RPC for the chain (a fork, say). */
  rpc?: string
}

const uint = (text: string | null): bigint | undefined => (text && /^\d{1,78}$/.test(text) ? BigInt(text) : undefined)
const address = (text: string | null): Address | undefined => (text && isAddress(text, { strict: false }) ? getAddress(text) : undefined)

/** An override in the URL: `a` address, `b` balance, `n` nonce, `s` storage slots as [slot, value] pairs. */
type CompactOverride = { a: string; b?: string; n?: number; s?: [string, string][] }

function overridesOf(text: string | null): AccountOverride[] | undefined {
  if (!text) return undefined
  try {
    const raw: unknown = JSON.parse(text)
    if (!Array.isArray(raw)) return undefined
    const out: AccountOverride[] = []
    for (const entry of raw as CompactOverride[]) {
      const a = address(typeof entry?.a === 'string' ? entry.a : null)
      if (!a) return undefined
      const balance = typeof entry.b === 'string' ? uint(entry.b) : undefined
      const nonce = Number.isInteger(entry.n) && (entry.n as number) >= 0 ? entry.n : undefined
      const stateDiff: SlotValue[] | undefined = Array.isArray(entry.s)
        ? entry.s.filter((p): p is [Hex, Hex] => Array.isArray(p) && isHex(p[0]) && isHex(p[1])).map(([slot, value]) => ({ slot, value }))
        : undefined
      out.push({ address: a, ...(balance !== undefined ? { balance } : {}), ...(nonce !== undefined ? { nonce } : {}), ...(stateDiff?.length ? { stateDiff } : {}) })
    }
    return out.length ? out : undefined
  } catch {
    return undefined
  }
}

/** The simulation from the query parameters of a `#/simulation` link; undefined when it names no call. */
export function parseSimulationQuery(params: URLSearchParams): SimulationQuery | undefined {
  const data = params.get('data')
  const sim: SimulationQuery = {
    from: address(params.get('from')),
    to: address(params.get('to')),
    data: data && isHex(data) ? data : undefined,
    value: uint(params.get('value')),
    gas: uint(params.get('gas')),
    block: uint(params.get('block')),
    overrides: overridesOf(params.get('overrides')),
    rpc: params.get('rpc') || undefined,
  }
  const defined = Object.fromEntries(Object.entries(sim).filter(([, v]) => v !== undefined)) as SimulationQuery
  return defined.to || defined.data ? defined : undefined
}

/** Writes a simulation into query parameters, leaving out what it does not set. */
export function writeSimulationQuery(params: URLSearchParams, sim: SimulationQuery) {
  if (sim.from) params.set('from', sim.from.toLowerCase())
  if (sim.to) params.set('to', sim.to.toLowerCase())
  if (sim.data && sim.data !== '0x') params.set('data', sim.data)
  if (sim.value) params.set('value', sim.value.toString())
  if (sim.gas !== undefined) params.set('gas', sim.gas.toString())
  if (sim.block !== undefined) params.set('block', sim.block.toString())
  if (sim.overrides?.length) {
    const compact: CompactOverride[] = sim.overrides.map((o) => ({
      a: o.address.toLowerCase(),
      ...(o.balance !== undefined ? { b: o.balance.toString() } : {}),
      ...(o.nonce !== undefined ? { n: o.nonce } : {}),
      ...(o.stateDiff?.length ? { s: o.stateDiff.map((d) => [d.slot, d.value] as [string, string]) } : {}),
    }))
    params.set('overrides', JSON.stringify(compact))
  }
  if (sim.rpc) params.set('rpc', sim.rpc)
}

/**
 * A link that opens the same call in Tenderly's simulator, prefilled through its query parameters. Tenderly reads
 * only the call itself from it: state overrides and a custom RPC are not carried, and Tenderly asks you to sign in.
 */
export function tenderlySimulationUrl(chainId: number, sim: SimulationQuery): string | undefined {
  if (!sim.to) return undefined
  const params = new URLSearchParams({ network: String(chainId), contractAddress: sim.to })
  if (sim.data && sim.data !== '0x') params.set('rawFunctionInput', sim.data)
  if (sim.from) params.set('from', sim.from)
  if (sim.value) params.set('value', sim.value.toString())
  if (sim.gas !== undefined) params.set('gas', sim.gas.toString())
  if (sim.block !== undefined) {
    params.set('block', sim.block.toString())
    params.set('blockIndex', '0')
  }
  return `https://dashboard.tenderly.co/simulator/new?${params}`
}
