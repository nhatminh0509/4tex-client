import { beforeAll, describe, expect, it } from 'vitest'
import { concatHex, encodeAbiParameters, encodePacked, parseAbi, parseEther, type Hex, type PublicClient } from 'viem'
import { base } from 'viem/chains'
import { createForkAccount, type ForkClient } from './setup-fork'
import { getV4Chain } from '../../src/v4/chains'
import { pendingApprovals } from '../../src/v4/approvals'
import { universalRouterAbi } from '../../src/v4/abi'

// Gate for the v2/v3 work: the original Universal Router must accept the 5-field V2/V3 swap inputs
// (recipient, amount, limit, path, payerIsUser) of universal-router commit 5aefc7e, not the 6-field
// layout on `main`. Hand-built inputs, independent of the app's encoders.
const RPC = process.env.FORK_ANVIL_URL
if (!RPC) throw new Error('FORK_ANVIL_URL is not set; run `npm run test:fork`')

const WETH = '0x4200000000000000000000000000000000000006'
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const MSG_SENDER = '0x0000000000000000000000000000000000000001'
const wethAbi = parseAbi(['function deposit() payable', 'function balanceOf(address) view returns (uint256)'])

let client: ForkClient
let pub: PublicClient
let user: `0x${string}`
const v4 = getV4Chain(base.id)

async function send(req: Parameters<ForkClient['writeContract']>[0]) {
  const hash = await client.writeContract(req)
  const r = await client.waitForTransactionReceipt({ hash })
  expect(r.status).toBe('success')
  return r
}

async function usdcBalance() {
  return pub.readContract({ address: USDC, abi: wethAbi, functionName: 'balanceOf', args: [user] })
}

beforeAll(async () => {
  const fork = await createForkAccount(RPC)
  client = fork.client
  pub = fork.client as unknown as PublicClient
  user = fork.account.address
  await send({ address: WETH, abi: wethAbi, functionName: 'deposit', value: parseEther('1'), account: fork.account, chain: base } as unknown as Parameters<ForkClient['writeContract']>[0])
  for (const step of await pendingApprovals(pub, v4, WETH, user, parseEther('1'), 'WETH')) {
    await send({ ...step.request, account: fork.account, chain: base } as Parameters<ForkClient['writeContract']>[0])
  }
})

async function routerSwap(command: number, input: Hex) {
  const before = await usdcBalance()
  await send({
    address: v4.universalRouter, abi: universalRouterAbi, functionName: 'execute',
    args: [concatHex([`0x${command.toString(16).padStart(2, '0')}`]), [input], BigInt(Math.floor(Date.now() / 1000) + 600)],
    account: client.account!, chain: base,
  })
  return (await usdcBalance()) - before
}

describe('fork: original Universal Router accepts 5-field V2/V3 swap inputs', () => {
  it('V3_SWAP_EXACT_IN through the WETH/USDC 0.05% pool', async () => {
    const path = encodePacked(['address', 'uint24', 'address'], [WETH, 500, USDC])
    const input = encodeAbiParameters(
      [{ type: 'address' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'bytes' }, { type: 'bool' }],
      [MSG_SENDER, parseEther('0.01'), 1n, path, true],
    )
    expect(await routerSwap(0x00, input)).toBeGreaterThan(0n)
  })

  it('V2_SWAP_EXACT_IN through the WETH/USDC pair (path as address[])', async () => {
    const input = encodeAbiParameters(
      [{ type: 'address' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'address[]' }, { type: 'bool' }],
      [MSG_SENDER, parseEther('0.01'), 1n, [WETH, USDC], true],
    )
    expect(await routerSwap(0x08, input)).toBeGreaterThan(0n)
  })
})
