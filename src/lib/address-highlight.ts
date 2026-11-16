// While the pointer (or keyboard focus) is on an address, every place that shows the same address is
// underlined. One listener on the document does it: elements that show an address carry
// `data-addr="<lowercase address>"`, and the highlighted address is turned into one CSS rule, so nothing
// re-renders when the pointer moves.
export const ADDR_ATTR = 'data-addr'
const ADDRESS = /^0x[0-9a-f]{40}$/

/** The value of the `data-addr` attribute for an address. */
export const addrKey = (address: string) => address.toLowerCase()

/**
 * The CSS rule highlighting every element for an address; empty when the value is not an address. The text
 * is underlined and takes the address's own color (the accent color when it has none): no box, so nothing
 * moves or gets covered. It reaches the text of an `AddressText`, and any other element that carries the
 * attribute itself.
 */
export function hotRule(address: string | undefined): string {
  if (!address || !ADDRESS.test(address)) return ''
  const c = 'var(--addr-c,var(--accent))'
  return `[${ADDR_ATTR}="${address}"] .addr-text,[${ADDR_ATTR}="${address}"]:not(.addr){color:${c};text-decoration:underline;text-decoration-color:${c};text-decoration-thickness:2px;text-underline-offset:3px}`
}

/** The address shown by the element at `target` (or an ancestor of it), if any. */
export function addressAt(target: EventTarget | null): string | undefined {
  const el = target && 'closest' in target ? (target as Element).closest(`[${ADDR_ATTR}]`) : null
  const value = el?.getAttribute(ADDR_ATTR) ?? undefined
  return value && ADDRESS.test(value) ? value : undefined
}

/** Starts highlighting on hover and focus; returns a function that stops it and removes the rule. */
export function installAddressHighlight(doc: Document = document): () => void {
  const style = doc.createElement('style')
  style.setAttribute('data-address-highlight', '')
  doc.head.appendChild(style)
  let current: string | undefined
  const set = (address: string | undefined) => {
    if (address === current) return
    current = address
    style.textContent = hotRule(address)
  }
  const onOver = (e: Event) => set(addressAt(e.target))
  const onLeave = () => set(undefined)
  doc.addEventListener('mouseover', onOver)
  doc.addEventListener('focusin', onOver)
  doc.addEventListener('focusout', onLeave)
  doc.documentElement.addEventListener('mouseleave', onLeave)
  return () => {
    doc.removeEventListener('mouseover', onOver)
    doc.removeEventListener('focusin', onOver)
    doc.removeEventListener('focusout', onLeave)
    doc.documentElement.removeEventListener('mouseleave', onLeave)
    style.remove()
  }
}
