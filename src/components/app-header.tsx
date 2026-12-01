import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { useHashRoute } from '../lib/hash-route'
import { useT } from '../lib/i18n'
import { APP_NAME, TOOL_GROUPS, TOOLS, toolOf, type Tool } from '../tools'
import { BrandLogo } from './brand-logo'
import { Icon, useDismissable } from './ui'
import { WalletControls } from './wallet-bar'

/** The menu's width, kept in step with `.nav-menu` in the stylesheet so it can be placed inside the window. */
const MENU_WIDTH = 240

/**
 * One header menu of tools. The nav scrolls sideways, which would clip a menu placed inside it, so the menu is
 * fixed to the window under its button, and closes when the page scrolls or resizes.
 */
function NavGroup({ label, tools, current, chainId }: { label: string; tools: readonly Tool[]; current?: Tool; chainId: number }) {
  const tr = useT()
  const menu = useDismissable<HTMLDivElement>()
  const button = useRef<HTMLButtonElement>(null)
  const [place, setPlace] = useState<CSSProperties>()

  useLayoutEffect(() => {
    if (!menu.open || !button.current) return
    const rect = button.current.getBoundingClientRect()
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - MENU_WIDTH - 8))
    setPlace({ position: 'fixed', top: rect.bottom + 8, left, right: 'auto' })
  }, [menu.open])

  useEffect(() => {
    if (!menu.open) return
    const close = () => menu.setOpen(false)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close, true)
    return () => {
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', close, true)
    }
  }, [menu.open, menu.setOpen])

  const active = current !== undefined && tools.includes(current)
  return (
    <div className="nav-group" ref={menu.ref}>
      <button
        ref={button} type="button" className="nav-group-button" aria-haspopup="menu" aria-expanded={menu.open}
        aria-current={active ? 'page' : undefined} onClick={() => menu.setOpen(!menu.open)}
      >
        {tr(label)}<span aria-hidden className="nav-group-chevron"><Icon.chevronDown /></span>
      </button>
      {menu.open && place && (
        <div className="popover settings-menu nav-menu" role="menu" aria-label={tr(label)} style={place}>
          {tools.map((tool) => (
            <a
              key={tool.view} className="settings-link" role="menuitem" href={tool.href(chainId)} title={tr(tool.title)}
              aria-current={tool === current ? 'page' : undefined} onClick={() => menu.setOpen(false)}
            >
              <span>{tr(tool.label)}</span>
            </a>
          ))}
        </div>
      )}
    </div>
  )
}

/** The header: the project's name, the menu of tools, and the network and wallet controls. */
export function AppHeader({ chainId, onChainChange, onConnect }: { chainId: number; onChainChange: (id: number) => void; onConnect: () => void }) {
  const route = useHashRoute()
  const tr = useT()
  const current = toolOf(route.view)
  return (
    <header className="topbar">
      <a className="brand" href="#/" aria-label={tr('{app}: home', { app: APP_NAME })}>
        <BrandLogo />
        <span className="brand-name"><span className="brand-name-accent">{APP_NAME.slice(0, 1)}</span>{APP_NAME.slice(1)}</span>
      </a>
      <nav className="main-nav" aria-label={tr('Tools')}>
        {TOOLS.filter((tool) => !tool.group).map((tool) => (
          <a key={tool.view} href={tool.href(chainId)} title={tr(tool.title)} aria-current={current === tool ? 'page' : undefined}>{tr(tool.label)}</a>
        ))}
        {TOOL_GROUPS.map((group) => (
          <NavGroup key={group.id} label={group.label} tools={TOOLS.filter((tool) => tool.group === group.id)} current={current} chainId={chainId} />
        ))}
      </nav>
      <WalletControls chainId={chainId} onChainChange={onChainChange} onConnect={onConnect} />
    </header>
  )
}
