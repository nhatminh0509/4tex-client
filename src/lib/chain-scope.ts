import { createContext, useContext } from 'react'

/** The network the app is on. A contract's label applies on this network only (see address-book.ts). */
export const ChainScope = createContext<number | undefined>(undefined)
export const useChainScope = () => useContext(ChainScope)
