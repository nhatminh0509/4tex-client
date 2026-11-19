import { useState } from 'react'
import { useT } from '../lib/i18n'
import { frequentViews, loadToolUsage, recentViews, type ToolUsage } from '../lib/tool-usage'
import { ROLES, TOOLS, type Tool } from '../tools'

const SHORTCUTS = 4

/** Usage of the tools only: settings pages are not tools, so they are left out of the ranking. */
const toolUsageOnly = (usage: ToolUsage): ToolUsage => Object.fromEntries(
  TOOLS.filter((t) => usage[t.view]).map((t) => [t.view, usage[t.view]]),
)

function ToolCard({ tool, chainId }: { tool: Tool; chainId: number }) {
  const tr = useT()
  return (
    <a className="card tool-card" href={tool.href(chainId)} title={tr(tool.title)}>
      <span className="tool-card-label">{tr(tool.label)}</span>
      <span className="tool-card-desc muted">{tr(tool.title)}</span>
    </a>
  )
}

/** The home page: a search over the tools, then the tools you opened recently and most often, the role groups and every tool. */
export function HomePage({ chainId }: { chainId: number }) {
  const tr = useT()
  // Read once when the page opens; the tool the user is leaving has already been counted by the app.
  const [usage] = useState(() => toolUsageOnly(loadToolUsage()))
  const [query, setQuery] = useState('')
  const byView = (views: string[]) => views.map((v) => TOOLS.find((t) => t.view === v)).filter((t): t is Tool => Boolean(t))
  const recent = byView(recentViews(usage, SHORTCUTS))
  const frequent = byView(frequentViews(usage, SHORTCUTS))
  const needle = query.trim().toLowerCase()
  const matches = TOOLS.filter((t) => tr(t.label).toLowerCase().includes(needle) || tr(t.title).toLowerCase().includes(needle))

  return (
    <div className="home">
      <div className="intro">
        <h1>{tr('Tools')}</h1>
        <p className="muted">{tr('Small utilities for testing Uniswap. The network you pick applies to every tool.')}</p>
      </div>
      <input
        className="input"
        type="search"
        aria-label={tr('Search tools')}
        placeholder={tr('Search tools')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {needle ? (
        <section className="home-section" aria-live="polite">
          {matches.length > 0 ? (
            <div className="tool-grid">
              {matches.map((tool) => <ToolCard key={tool.view} tool={tool} chainId={chainId} />)}
            </div>
          ) : (
            <p className="muted">{tr('No tool matches "{query}".', { query: query.trim() })}</p>
          )}
        </section>
      ) : <>
      {recent.length > 0 && (
        <section className="home-section" aria-labelledby="home-recent">
          <h2 id="home-recent" className="home-heading">{tr('Recent')}</h2>
          <div className="tool-grid">
            {recent.map((tool) => <ToolCard key={tool.view} tool={tool} chainId={chainId} />)}
          </div>
        </section>
      )}
      {frequent.length > 0 && (
        <section className="home-section" aria-labelledby="home-frequent">
          <h2 id="home-frequent" className="home-heading">{tr('Most used')}</h2>
          <div className="tool-grid">
            {frequent.map((tool) => <ToolCard key={tool.view} tool={tool} chainId={chainId} />)}
          </div>
        </section>
      )}
      {ROLES.map((role) => {
        const tools = TOOLS.filter((t) => t.roles?.includes(role.id))
        if (tools.length === 0) return null
        return (
          <section key={role.id} className="home-section" aria-labelledby={`home-role-${role.id}`}>
            <h2 id={`home-role-${role.id}`} className="home-heading">{tr(role.heading)}</h2>
            <div className="tool-grid">
              {tools.map((tool) => <ToolCard key={tool.view} tool={tool} chainId={chainId} />)}
            </div>
          </section>
        )
      })}
      <section className="home-section" aria-labelledby="home-all">
        <h2 id="home-all" className="home-heading">{tr('All tools')}</h2>
        <div className="tool-grid">
          {TOOLS.map((tool) => <ToolCard key={tool.view} tool={tool} chainId={chainId} />)}
        </div>
      </section>
      </>}
    </div>
  )
}
