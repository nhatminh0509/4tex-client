import { routeHref, type Route } from './lib/hash-route'

/** The project's name: shown in the header, the browser tab title and the wallet's connection prompt. */
export const APP_NAME = '4tex'

/** A kind of user a tool is grouped under on the home page. */
export type Role = 'trader' | 'developer'

/** The role groups on the home page, in the order they are shown. */
export const ROLES: readonly { id: Role; heading: string }[] = [
  { id: 'trader', heading: 'For traders' },
  { id: 'developer', heading: 'For developers' },
]

/**
 * One tool of the app. The header menu and the browser tab title are built from this list, so adding a tool
 * is: a `Route` variant in `lib/hash-route.ts`, an entry here, and the page for it in `App.tsx`.
 */
export type Tool = {
  /** The route that opens it; also tells which menu entry is current, and keys the tool's usage count. */
  view: Route['view']
  /** Other routes that are pages of the same tool (the explorer's address page, say). */
  views?: readonly Route['view'][]
  /** The menu entry. */
  label: string
  /** What the tool is for, shown as the entry's tooltip and in the browser tab title. */
  title: string
  /** A browser tab title for one of its pages, when the page says more than the tool's title. */
  pageTitles?: Partial<Record<Route['view'], string>>
  /** Where the entry links to; the selected network is passed for tools that depend on it. */
  href: (chainId: number) => string
  /** The roles the tool is grouped under on the home page. Settings pages have none. */
  roles?: readonly Role[]
}

/** The features, in the header menu. */
export const TOOLS: readonly Tool[] = [
  { view: 'swap', label: 'Swap', title: 'Swap on one pool', href: () => routeHref({ view: 'swap' }), roles: ['trader'] },
  {
    view: 'tx',
    views: ['address'],
    label: 'Explorer',
    title: 'Explore transactions, addresses and contracts',
    pageTitles: { tx: 'Transaction', address: 'Address' },
    href: (chainId) => routeHref({ view: 'tx', chainId }),
    roles: ['developer'],
  },
  { view: 'decode', label: 'Decoder', title: 'Decode calldata or an event', href: () => routeHref({ view: 'decode' }), roles: ['developer'] },
  { view: 'bridge', label: 'WC Bridge', title: 'Wallet Connect Bridge', href: () => routeHref({ view: 'bridge' }), roles: ['developer'] },
  { view: 'text', label: 'Text case', title: 'Convert text to each case', href: () => routeHref({ view: 'text' }), roles: ['developer'] },
  { view: 'calculator', label: 'Calculator', title: 'Calculate like a search box, with exact decimals', href: () => routeHref({ view: 'calculator' }), roles: ['developer'] },
  { view: 'convert', label: 'Convert', title: 'Convert units of data and transfer time', href: () => routeHref({ view: 'convert' }), roles: ['developer'] },
  { view: 'epoch', label: 'Epoch', title: 'Convert Unix timestamps and dates', href: () => routeHref({ view: 'epoch' }), roles: ['developer'] },
  { view: 'api', label: 'API test', title: 'Send requests to an API, imported from a Swagger or OpenAPI link', href: () => routeHref({ view: 'api' }), roles: ['developer'] },
]

/** The pages that configure the app, listed in the Settings menu rather than the header. */
export const SETTINGS_PAGES: readonly Tool[] = [
  { view: 'abis', label: 'ABIs', title: 'ABI library', href: () => routeHref({ view: 'abis' }) },
  { view: 'addresses', label: 'Address book', title: 'Address book', href: () => routeHref({ view: 'addresses' }) },
  { view: 'rpc', label: 'RPC', title: 'RPC settings', href: () => routeHref({ view: 'rpc' }) },
]

/** Every tool and settings page, used for page titles. */
export const ALL_TOOLS: readonly Tool[] = [...TOOLS, ...SETTINGS_PAGES]

/** The tool or settings page a route belongs to. */
export const toolOf = (view: Route['view']): Tool | undefined =>
  ALL_TOOLS.find((t) => t.view === view || t.views?.includes(view))

/** The browser tab title for a page, e.g. "Transaction · 4tex". */
export const pageTitle = (view: Route['view']) => {
  const tool = toolOf(view)
  return tool ? `${tool.pageTitles?.[view] ?? tool.title} · ${APP_NAME}` : APP_NAME
}
