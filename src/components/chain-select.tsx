import { useState, type KeyboardEvent } from 'react'
import { V4_CHAINS } from '../v4/chains'
import { useT } from '../lib/i18n'
import { useDismissable } from './ui'

/**
 * The network picker in the header: a pill that opens a list of networks. Keyboard: arrows move, Enter picks,
 * Escape closes (see `useDismissable`). The list is drawn here, so it matches the rest of the header.
 */
export function ChainSelect({ chainId, onChange }: { chainId: number; onChange: (id: number) => void }) {
  const tr = useT()
  const menu = useDismissable<HTMLDivElement>()
  const current = V4_CHAINS.findIndex(({ chain }) => chain.id === chainId)
  const [active, setActive] = useState(current)
  const name = V4_CHAINS[current]?.chain.name ?? tr('Chain {id}', { id: chainId })

  const open = () => {
    setActive(current)
    menu.setOpen(true)
  }
  const pick = (index: number) => {
    onChange(V4_CHAINS[index].chain.id)
    menu.setOpen(false)
  }
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!menu.open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); open() }
      return
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, V4_CHAINS.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0) }
    else if (e.key === 'End') { e.preventDefault(); setActive(V4_CHAINS.length - 1) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(active) }
  }

  return (
    <div className="popover-anchor" ref={menu.ref}>
      <button
        type="button"
        className="chain-trigger"
        aria-haspopup="listbox"
        aria-expanded={menu.open}
        aria-label={tr('Network: {name}', { name })}
        onClick={() => (menu.open ? menu.setOpen(false) : open())}
        onKeyDown={onKey}
      >
        {name}
      </button>
      {menu.open && (
        <ul className="popover chain-menu" role="listbox" aria-label={tr('Networks')}>
          {V4_CHAINS.map(({ chain }, i) => (
            <li
              key={chain.id}
              role="option"
              aria-selected={chain.id === chainId}
              className={`chain-option${i === active ? ' is-active' : ''}`}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => { e.preventDefault(); pick(i) }}
            >
              <span>{chain.name}</span>
              {chain.id === chainId && <span className="chain-check" aria-hidden>✓</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
