import { useHashRoute } from '../lib/hash-route'
import { useT } from '../lib/i18n'
import { APP_NAME, TOOLS, toolOf } from '../tools'
import { BrandLogo } from './brand-logo'
import { WalletControls } from './wallet-bar'

/** The header: the project's name, the menu of tools, and the network and wallet controls. */
export function AppHeader({ chainId, onChainChange, onConnect }: { chainId: number; onChainChange: (id: number) => void; onConnect: () => void }) {
  const route = useHashRoute()
  const tr = useT()
  return (
    <header className="topbar">
      <a className="brand" href="#/" aria-label={tr('{app}: home', { app: APP_NAME })}>
        <BrandLogo />
        <span className="brand-name"><span className="brand-name-accent">{APP_NAME.slice(0, 1)}</span>{APP_NAME.slice(1)}</span>
      </a>
      <nav className="main-nav" aria-label={tr('Tools')}>
        {TOOLS.map((tool) => (
          <a key={tool.view} href={tool.href(chainId)} title={tr(tool.title)} aria-current={toolOf(route.view) === tool ? 'page' : undefined}>{tr(tool.label)}</a>
        ))}
      </nav>
      <WalletControls chainId={chainId} onChainChange={onChainChange} onConnect={onConnect} />
    </header>
  )
}
