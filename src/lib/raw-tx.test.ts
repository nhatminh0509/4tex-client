import { parseEther, parseGwei, serializeTransaction } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { describe, expect, it } from 'vitest'
import { decodeRawTx } from './raw-tx'

// The first public test key of Anvil and Hardhat: known to everyone, holds nothing.
const account = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80')
const TO = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'

describe('decodeRawTx', () => {
  it('reads a signed EIP-1559 transaction and recovers its sender', async () => {
    const raw = await account.signTransaction({
      type: 'eip1559', chainId: 1, nonce: 7, to: TO, value: parseEther('1.5'), gas: 21000n,
      maxFeePerGas: parseGwei('30'), maxPriorityFeePerGas: parseGwei('1'), data: '0x1234',
    })
    const tx = await decodeRawTx(raw)
    expect(tx.type).toBe('eip1559')
    expect(tx.from).toBe(account.address)
    expect(tx.to).toBe(TO)
    expect(tx.chainId).toBe(1)
    expect(tx.hash).toMatch(/^0x[0-9a-f]{64}$/)
    expect(Object.fromEntries(tx.fields)).toMatchObject({
      Nonce: '7', Value: '1.5 ETH (1500000000000000000 wei)', 'Max fee per gas': '30 gwei', Data: '2 bytes',
    })
  })

  it('reads a signed legacy transaction', async () => {
    const raw = await account.signTransaction({ type: 'legacy', chainId: 56, nonce: 0, to: TO, value: 1n, gas: 21000n, gasPrice: parseGwei('3') })
    const tx = await decodeRawTx(raw)
    expect(tx.type).toBe('legacy')
    expect(tx.from).toBe(account.address)
    expect(tx.chainId).toBe(56)
  })

  it('reads an unsigned transaction without a sender or hash', async () => {
    const raw = serializeTransaction({ type: 'eip1559', chainId: 1, nonce: 0, to: TO, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n })
    const tx = await decodeRawTx(raw)
    expect(tx.from).toBeUndefined()
    expect(tx.hash).toBeUndefined()
  })

  it('throws on text that is not a transaction', async () => {
    await expect(decodeRawTx('hello')).rejects.toThrow()
    await expect(decodeRawTx('0x1234')).rejects.toThrow()
  })
})
