import fs from 'node:fs'
import path from 'node:path'
import {
  createTestClient, getAddress, http, maxUint256, parseEther, publicActions, walletActions,
  zeroAddress, type Abi, type Address, type Hex,
} from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { base } from 'viem/chains'
import { getV4Chain, type V4Chain } from '../../src/v4/chains'
import { normalizePoolKey, poolIdOf, type PoolKey } from '../../src/v4/pool-key'

// Low 14 bits 0x00C0 = BEFORE_SWAP_FLAG | AFTER_SWAP_FLAG, nothing else.
export const HOOK_ADDRESS: Address = getAddress('0x000000000000000000000000000000000000c0c0')
const SQRT_PRICE_1_1 = 2n ** 96n
const POOL_FEE = 3000
const TICK_SPACING = 60

const artifact = (file: string, name: string) => {
  const p = path.resolve(__dirname, '../../test-fork/out', file, `${name}.json`)
  const json = JSON.parse(fs.readFileSync(p, 'utf8')) as { abi: Abi; bytecode: { object: Hex } }
  return { abi: json.abi, bytecode: json.bytecode.object }
}

export const testHookAbi = () => artifact('TestHook.sol', 'TestHook').abi

const initializeAbi = [{
  type: 'function', name: 'initialize', stateMutability: 'nonpayable',
  inputs: [
    { name: 'key', type: 'tuple', components: [
      { name: 'currency0', type: 'address' }, { name: 'currency1', type: 'address' }, { name: 'fee', type: 'uint24' },
      { name: 'tickSpacing', type: 'int24' }, { name: 'hooks', type: 'address' },
    ] },
    { name: 'sqrtPriceX96', type: 'uint160' },
  ],
  outputs: [{ name: 'tick', type: 'int24' }],
}] as const

/**
 * A fork client with a fresh, funded account. anvil's default accounts have public keys and, on Base
 * mainnet, carry EIP-7702 delegations to sweeper contracts that forward any ETH they receive, which the
 * fork inherits, so they are never used.
 */
export async function createForkAccount(rpcUrl: string) {
  const account = privateKeyToAccount(generatePrivateKey())
  const client = createTestClient({ chain: base, mode: 'anvil', transport: http(rpcUrl), account })
    .extend(publicActions)
    .extend(walletActions)
  await client.setBalance({ address: account.address, value: parseEther('100000') })
  // anvil otherwise stamps blocks with the wall clock, so several blocks can share one second and the next
  // block may or may not start a new one. Uniswap v2 pairs and v3 pools only write their price oracle when
  // block.timestamp moved since their last swap, so a gas estimate made in the old second can miss those
  // writes and the mined transaction runs out of gas. A fixed one-second step makes every block's timestamp
  // known in advance, so estimates and mined blocks see the same timestamp.
  await client.setBlockTimestampInterval({ interval: 1 })
  return { client, account }
}

export type ForkClient = Awaited<ReturnType<typeof createForkAccount>>['client']

export async function setupFork(rpcUrl: string) {
  const { client, account } = await createForkAccount(rpcUrl)
  const v4: V4Chain = getV4Chain(base.id)

  const deploy = async (file: string, name: string, args: unknown[] = []) => {
    const a = artifact(file, name)
    const hash = await client.deployContract({ abi: a.abi, bytecode: a.bytecode, args, account, chain: base })
    const r = await client.waitForTransactionReceipt({ hash })
    return r.contractAddress!
  }

  const hookImpl = await deploy('TestHook.sol', 'TestHook')
  await client.setCode({ address: HOOK_ADDRESS, bytecode: (await client.getCode({ address: hookImpl }))! })

  const tokenAbi = artifact('MockERC20.sol', 'MockERC20').abi
  const tA = await deploy('MockERC20.sol', 'MockERC20', ['Token A', 'TKA', 18])
  const tB = await deploy('MockERC20.sol', 'MockERC20', ['Token B', 'TKB', 18])
  const lpRouter = await deploy('PoolModifyLiquidityTest.sol', 'PoolModifyLiquidityTest', [v4.poolManager])
  const lpAbi = artifact('PoolModifyLiquidityTest.sol', 'PoolModifyLiquidityTest').abi

  const send = async (req: Parameters<typeof client.writeContract>[0]) => {
    const hash = await client.writeContract(req)
    const r = await client.waitForTransactionReceipt({ hash })
    if (r.status !== 'success') throw new Error(`setup tx failed: ${req.functionName}`)
  }

  for (const t of [tA, tB]) {
    await send({ address: t, abi: tokenAbi, functionName: 'mint', args: [account.address, parseEther('1000000')], account, chain: base })
    await send({ address: t, abi: tokenAbi, functionName: 'approve', args: [lpRouter, maxUint256], account, chain: base })
  }

  const [lo, hi] = BigInt(tA) < BigInt(tB) ? [tA, tB] : [tB, tA]
  const ethPool: PoolKey = normalizePoolKey({ currency0: zeroAddress, currency1: tA, fee: POOL_FEE, tickSpacing: TICK_SPACING, hooks: HOOK_ADDRESS })
  const tokenPool: PoolKey = normalizePoolKey({ currency0: lo, currency1: hi, fee: POOL_FEE, tickSpacing: TICK_SPACING, hooks: HOOK_ADDRESS })

  for (const key of [ethPool, tokenPool]) {
    await send({ address: v4.poolManager, abi: initializeAbi, functionName: 'initialize', args: [key, SQRT_PRICE_1_1], account, chain: base })
    await send({
      address: lpRouter, abi: lpAbi, functionName: 'modifyLiquidity',
      args: [key, { tickLower: -6000, tickUpper: 6000, liquidityDelta: parseEther('1000'), salt: `0x${'0'.repeat(64)}` }, '0x'],
      value: key.currency0 === zeroAddress ? parseEther('500') : 0n,
      account, chain: base,
    } as unknown as Parameters<typeof client.writeContract>[0])
  }

  return {
    client, account, v4, tokenAbi, tA, tB,
    ethPool, ethPoolId: poolIdOf(ethPool),
    tokenPool, tokenPoolId: poolIdOf(tokenPool),
  }
}
