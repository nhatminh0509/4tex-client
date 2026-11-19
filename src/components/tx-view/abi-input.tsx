import { createContext, useContext, useState, type ReactNode } from 'react'
import { getAddress, type Address } from 'viem'
import type { AbiSource } from '../../explorer/abi-sources'
import { AbiAssignForm } from '../abi-assign'
import { useT } from '../../lib/i18n'
import { Modal, shortHex } from '../ui'
import { lowerAddress } from '../../lib/address-case'

export { AbiInput } from '../abi-assign'

type AddAbi = { hasAbi: (address: Address) => boolean; open: (address: Address) => void }
const AddAbiContext = createContext<AddAbi | undefined>(undefined)

/**
 * Lets any part of the transaction page offer "Add ABI" next to a contract that has no ABI, opening one
 * shared dialog. `hasAbi` reflects the ABIs resolved for this transaction.
 */
export function AddAbiProvider({ chainId, hasAbi, children }: {
  chainId: number
  hasAbi: (address: Address) => boolean
  children: ReactNode
}) {
  const tr = useT()
  const [target, setTarget] = useState<Address>()
  return (
    <AddAbiContext.Provider value={{ hasAbi, open: (a) => setTarget(getAddress(a)) }}>
      {children}
      {target && (
        <Modal title={tr('Use an ABI for {address}', { address: shortHex(lowerAddress(target), 8, 6) })} onClose={() => setTarget(undefined)} wide>
          <p className="muted" style={{ margin: 0 }}>
            {tr("Choose an ABI you already added, or add a new one, to decode this contract's calls, events and errors. The contract is aliased to it, in this browser only, and uses it instead of any explorer ABI.")}
          </p>
          <AbiAssignForm chainId={chainId} address={target} onDone={() => setTarget(undefined)} autoFocus />
        </Modal>
      )}
    </AddAbiContext.Provider>
  )
}

/**
 * "+ Add ABI" button, shown only for a contract without an ABI (`force`: the caller already knows it has
 * none). Not shown next to something already decoded with an ABI of yours (`decodedBy`), since there is
 * nothing left to add there.
 */
export function AddAbiButton({ address, force = false, decodedBy }: { address?: Address | null; force?: boolean; decodedBy?: AbiSource }) {
  const tr = useT()
  const ctx = useContext(AddAbiContext)
  if (decodedBy === 'user' || decodedBy === 'library') return null
  if (!ctx || !address || (!force && ctx.hasAbi(address))) return null
  return (
    <button className="btn btn-soft btn-sm add-abi" onClick={() => ctx.open(address)} title={tr('This contract has no ABI. Paste one to decode it.')}>
      {tr('+ Add ABI')}
    </button>
  )
}
