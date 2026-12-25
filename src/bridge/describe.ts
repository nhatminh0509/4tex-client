import { formatEther, getAddress, hexToBytes, isAddress, isHex, size, type Address, type Hex } from 'viem'

// A readable account of what a dapp asks the wallet to do, shown to the user before the request goes on.
// It explains; it does not decide: the wallet still shows the request itself for approval.

export type RequestDescription = {
  title: string
  rows: [label: string, value: string][]
  raw: string
  /** The contract call a transaction makes; none for a plain transfer or a contract creation. */
  call?: { to: Address; data: Hex }
}

const asString = (value: unknown) => (typeof value === 'string' ? value : undefined)

/** A personal_sign message as text when it is readable UTF-8, else as the hex it was sent as. */
export function readableMessage(message: string): string {
  if (!isHex(message)) return message
  try {
    // Strict decoding: bytes that are not valid UTF-8 (a hash, say) throw instead of turning into "�".
    const text = new TextDecoder('utf-8', { fatal: true }).decode(hexToBytes(message))
    // Control characters other than line breaks and tabs mean the bytes are not meant as text.
    return /^[^\p{Cc}]*$/u.test(text.replace(/[\n\r\t]/g, '')) ? text : message
  } catch {
    return message
  }
}

function describeTypedData(json: string | undefined): [string, string][] {
  if (!json) return []
  try {
    const data = JSON.parse(json) as { primaryType?: unknown; domain?: Record<string, unknown> }
    const domain = data.domain ?? {}
    const rows: [string, string][] = []
    if (typeof data.primaryType === 'string') rows.push(['Type', data.primaryType])
    if (typeof domain.name === 'string') rows.push(['Domain', [domain.name, domain.version].filter((v) => typeof v === 'string').join(' v')])
    if (typeof domain.verifyingContract === 'string') rows.push(['Contract', domain.verifyingContract])
    if (domain.chainId !== undefined) rows.push(['Chain id', String(domain.chainId)])
    return rows
  } catch {
    return [['Data', 'not valid JSON']]
  }
}

function callOf(tx: Record<string, unknown>): RequestDescription['call'] {
  const to = asString(tx.to)
  const data = asString(tx.data) ?? asString(tx.input)
  if (!to || !isAddress(to, { strict: false }) || !data || !isHex(data) || data.length % 2 !== 0 || size(data) < 4) return undefined
  return { to: getAddress(to), data }
}

function describeTransaction(tx: Record<string, unknown>, nativeSymbol: string): [string, string][] {
  const rows: [string, string][] = []
  const to = asString(tx.to)
  rows.push(['To', to ?? 'new contract'])
  const value = asString(tx.value)
  let amount = '0'
  try {
    if (value) amount = formatEther(BigInt(value))
  } catch {
    amount = value ?? '0'
  }
  rows.push(['Value', `${amount} ${nativeSymbol}`])
  const data = asString(tx.data) ?? asString(tx.input)
  if (data && data !== '0x') {
    const bytes = (data.length - 2) / 2
    rows.push(['Data', `${data.slice(0, 10)}… (${bytes} bytes)`])
  } else {
    rows.push(['Data', 'none'])
  }
  const gas = asString(tx.gas) ?? asString(tx.gasLimit)
  if (gas) {
    try {
      rows.push(['Gas limit', BigInt(gas).toString()])
    } catch {
      rows.push(['Gas limit', gas])
    }
  }
  return rows
}

export function describeRequest(method: string, params: unknown, nativeSymbol = 'ETH'): RequestDescription {
  const list = Array.isArray(params) ? params : []
  const raw = JSON.stringify(params, null, 2) ?? ''
  if (method === 'personal_sign') {
    const message = asString(list[0]) ?? ''
    return { title: 'Sign a message', rows: [['Account', asString(list[1]) ?? ''], ['Message', readableMessage(message)]], raw }
  }
  if (method === 'eth_signTypedData_v4') {
    const json = asString(list[1])
    let pretty = raw
    try {
      if (json) pretty = JSON.stringify(JSON.parse(json), null, 2)
    } catch {
      // Keep the raw parameters.
    }
    return { title: 'Sign typed data', rows: [['Account', asString(list[0]) ?? ''], ...describeTypedData(json)], raw: pretty }
  }
  if (method === 'eth_sendTransaction') {
    const tx = (list[0] ?? {}) as Record<string, unknown>
    return { title: 'Send a transaction', rows: [['From', asString(tx.from) ?? ''], ...describeTransaction(tx, nativeSymbol)], raw, call: callOf(tx) }
  }
  return { title: method, rows: [], raw }
}
