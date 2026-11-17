import { useHashRoute } from '../lib/hash-route'
import { APP_NAME, TOOLS, toolOf } from '../tools'
import { WalletControls } from './wallet-bar'

/** The header: the project's name, the menu of tools, and the network and wallet controls. */
export function AppHeader({ chainId, onChainChange, onConnect }: { chainId: number; onChainChange: (id: number) => void; onConnect: () => void }) {
  const route = useHashRoute()
  return (
    <header className="topbar">
      <a className="brand" href="#/" aria-label={`${APP_NAME}: home`}>
        <span className="brand-mark" aria-hidden>4T</span>
        <span className="brand-name">{APP_NAME}</span>
      </a>
      <nav className="main-nav" aria-label="Tools">
        {TOOLS.map((tool) => (
          <a key={tool.view} href={tool.href(chainId)} title={tool.title} aria-current={toolOf(route.view) === tool ? 'page' : undefined}>{tool.label}</a>
        ))}
      </nav>
      <WalletControls chainId={chainId} onChainChange={onChainChange} onConnect={onConnect} />
    </header>
  )
}
