import { routeHref, type Route } from './lib/hash-route'

/** The project's name: shown in the header, the browser tab title and the wallet's connection prompt. */
export const APP_NAME = '4tex'

/**
 * One tool of the app. The header menu and the browser tab title are built from this list, so adding a tool
 * is: a `Route` variant in `lib/hash-route.ts`, an entry here, and the page for it in `App.tsx`.
 */
export type Tool = {
  /** The route that opens it; also tells which menu entry is current. */
  view: Route['view']
  /** The menu entry. */
  label: string
  /** What the tool is for, shown as the entry's tooltip and in the browser tab title. */
  title: string
  /** Where the entry links to; the selected network is passed for tools that depend on it. */
  href: (chainId: number) => string
}

/** The features, in the header menu. */
export const TOOLS: readonly Tool[] = [
  { view: 'swap', label: 'Swap', title: 'Swap on one pool', href: () => routeHref({ view: 'swap' }) },
  { view: 'tx', label: 'Transaction', title: 'View a transaction', href: (chainId) => routeHref({ view: 'tx', chainId }) },
  { view: 'decode', label: 'Decoder', title: 'Decode calldata or an event', href: () => routeHref({ view: 'decode' }) },
]

/** The pages that configure the app, listed in the Settings menu rather than the header. */
export const SETTINGS_PAGES: readonly Tool[] = [
  { view: 'abis', label: 'ABIs', title: 'ABI library', href: () => routeHref({ view: 'abis' }) },
  { view: 'addresses', label: 'Address book', title: 'Address book', href: () => routeHref({ view: 'addresses' }) },
  { view: 'rpc', label: 'RPC', title: 'RPC settings', href: () => routeHref({ view: 'rpc' }) },
]

/** The browser tab title for a page, e.g. "View a transaction · 4tex". */
export const pageTitle = (view: Route['view']) => {
  const tool = [...TOOLS, ...SETTINGS_PAGES].find((t) => t.view === view)
  return tool ? `${tool.title} · ${APP_NAME}` : APP_NAME
}
