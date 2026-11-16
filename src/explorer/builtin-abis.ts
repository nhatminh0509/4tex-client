import { getAddress, parseAbi, type Abi, type Address } from 'viem'
import { V4_CHAINS } from '../v4/chains'
import {
  erc20Abi, permit2Abi, poolManagerAbi, positionManagerAbi, quoterAbi, stateViewAbi, universalRouterAbi,
} from '../v4/abi'
import { KNOWN_ERRORS_ABI } from '../v4/errors'
import { v2PairAbi } from '../v2/pair'
import { v3PoolAbi } from '../v3/pool'
import { quoterV2Abi } from '../v3/quote'

// The router's two-argument execute overload, and the v4 PoolManager entry points the router calls.
const routerExtraAbi = parseAbi(['function execute(bytes commands, bytes[] inputs) payable'])
const poolManagerExtraAbi = parseAbi([
  'function unlock(bytes data) returns (bytes)',
  'function settle() payable returns (uint256)',
  'function sync(address currency)',
  'function take(address currency, address to, uint256 amount)',
])

/**
 * ABIs any contract may match: ERC20/WETH events, Uniswap v2 pair and v3 pool swaps, and the known
 * Uniswap/Permit2 errors. Used when an address has no ABI of its own, before guessing from signatures.
 */
export const COMMON_ABI: Abi = [
  ...erc20Abi,
  ...parseAbi([
    'event Approval(address indexed owner, address indexed spender, uint256 value)',
    'event Deposit(address indexed dst, uint256 wad)',
    'event Withdrawal(address indexed src, uint256 wad)',
    'function transfer(address to, uint256 amount) returns (bool)',
    'function transferFrom(address from, address to, uint256 amount) returns (bool)',
    'function deposit() payable',
    'function withdraw(uint256 wad)',
  ]),
  ...v2PairAbi.filter((i) => i.type === 'event'),
  ...v3PoolAbi.filter((i) => i.type === 'event'),
  ...KNOWN_ERRORS_ABI,
]

const byChain = new Map<number, Map<Address, { name: string; abi: Abi }>>()
for (const c of V4_CHAINS) {
  const m = new Map<Address, { name: string; abi: Abi }>()
  const set = (address: Address | undefined, name: string, abi: Abi) => {
    if (address) m.set(getAddress(address), { name, abi: [...abi, ...KNOWN_ERRORS_ABI] })
  }
  set(c.poolManager, 'Uniswap v4: PoolManager', [...poolManagerAbi, ...poolManagerExtraAbi])
  set(c.positionManager, 'Uniswap v4: PositionManager', positionManagerAbi)
  set(c.stateView, 'Uniswap v4: StateView', stateViewAbi)
  set(c.quoter, 'Uniswap v4: Quoter', quoterAbi)
  set(c.universalRouter, 'Uniswap: Universal Router', [...universalRouterAbi, ...routerExtraAbi])
  set(c.permit2, 'Uniswap: Permit2', permit2Abi)
  set(c.v3QuoterV2, 'Uniswap v3: QuoterV2', quoterV2Abi)
  byChain.set(c.chain.id, m)
}

/** The ABI this app ships for a Uniswap contract on that chain, if any. */
export function builtinAbi(chainId: number, address: Address): Abi | undefined {
  return byChain.get(chainId)?.get(getAddress(address))?.abi
}

/** A readable label for a Uniswap contract this app knows on that chain, e.g. "Uniswap: Universal Router". */
export function builtinName(chainId: number, address: Address): string | undefined {
  return byChain.get(chainId)?.get(getAddress(address))?.name
}
