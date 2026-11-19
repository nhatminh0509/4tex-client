import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { WagmiProvider } from 'wagmi'
import { config } from './wagmi'
import { App } from './App'
import { V4_BY_ID } from './v4/chains'
import { migrateLegacyAbis } from './lib/abi-store'
import { readName } from './explorer/contract-names'
import { idbKv } from './lib/idb-kv'
import { restoreQueryCache, startQueryCachePersist } from './lib/query-persist'
import { startAddressBookSync } from './lib/address-book'
import { applySavedTheme } from './lib/theme'
import { applySavedLang } from './lib/i18n'
import { SheetTokenDialog } from './components/sheet-token-dialog'
import './styles.css'

applySavedTheme()
applySavedLang()
const queryClient = new QueryClient()

// ABIs used to be saved per contract. Move them into the ABI library (named ABIs aliased to contracts), once.
migrateLegacyAbis((chainId, address) =>
  readName(chainId, address)?.name ?? `ABI ${address.slice(0, 8)}…${address.slice(-4)} (${V4_BY_ID.get(chainId)?.chain.name ?? chainId})`)

function render() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <WagmiProvider config={config}>
        <QueryClientProvider client={queryClient}>
          <App />
          <SheetTokenDialog />
        </QueryClientProvider>
      </WagmiProvider>
    </StrictMode>,
  )
}

// What the transaction page loaded in the last few minutes is brought back from IndexedDB before the first
// render, so a reload does not ask the RPC and the explorers again. A slow or missing IndexedDB must not
// hold the page up.
const restored = restoreQueryCache(queryClient, idbKv, __BUILD_ID__)
const giveUp = new Promise<number>((resolve) => setTimeout(() => resolve(0), 1500))
void Promise.race([restored, giveUp]).then(() => {
  startQueryCachePersist(queryClient, idbKv, __BUILD_ID__)
  render()
  startAddressBookSync()
})
