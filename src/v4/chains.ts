import type { Address, Chain } from 'viem'
import {
  arbitrum, arbitrumSepolia, avalanche, base, baseSepolia, bsc, celo, ink, mainnet, megaeth, monad,
  optimism, polygon, robinhood, sepolia, soneium, tempo, unichain, unichainSepolia, worldchain, xLayer, zora,
} from 'viem/chains'

// Uniswap v4 deployments, copied from
// https://github.com/Uniswap/docs/blob/main/content/protocols/v4/deployments.mdx (read 2026-11-13).
// `universalRouter` is the row labelled "Universal Router", not "Universal Router 2.1.1": it uses the
// single-swap structs without `minHopPriceX36` (see router.ts).
// `poolManagerDeployBlock` is the lowest block an Initialize-log scan has to start from.

export type V4Contracts = {
  poolManager: Address
  positionManager: Address
  stateView: Address
  quoter: Address
  universalRouter: Address
  permit2: Address
  poolManagerDeployBlock: bigint
}

export type V4Chain = { chain: Chain } & V4Contracts

const entry = (chain: Chain, contracts: V4Contracts): V4Chain => ({ chain, ...contracts })

export const V4_CHAINS: readonly V4Chain[] = [
  entry(mainnet, {
    poolManager: '0x000000000004444c5dc75cB358380D2e3dE08A90',
    positionManager: '0xbD216513d74C8cf14cf4747E6AaA6420FF64ee9e',
    stateView: '0x7fFE42C4a5DEeA5b0feC41C94C136Cf115597227',
    quoter: '0x52F0E24D1c21C8A0cB1e5a5dD6198556BD9E1203',
    universalRouter: '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 21688329n,
  }),
  entry(unichain, {
    poolManager: '0x1F98400000000000000000000000000000000004',
    positionManager: '0x4529A01c7A0410167c5740C487A8DE60232617bf',
    stateView: '0x86e8631A016F9068C3f085fAF484Ee3F5fDee8f2',
    quoter: '0x333E3C607B141b18fF6de9f258db6e77fE7491E0',
    universalRouter: '0xEf740bf23aCaE26f6492B10de645D6B98dC8Eaf3',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 0n,
  }),
  entry(optimism, {
    poolManager: '0x9a13F98Cb987694C9F086b1F5eB990EeA8264Ec3',
    positionManager: '0x3C3Ea4B57a46241e54610e5f022E5c45859A1017',
    stateView: '0xc18a3169788F4F75A170290584ECA6395C75Ecdb',
    quoter: '0x1f3131A13296FB91C90870043742C3CDBFF1A8d7',
    universalRouter: '0x851116D9223fabED8E56C0E6b8Ad0c31d98B3507',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 130947675n,
  }),
  entry(base, {
    poolManager: '0x498581fF718922c3f8e6A244956aF099B2652b2b',
    positionManager: '0x7C5f5A4bBd8fD63184577525326123B519429bDc',
    stateView: '0xA3c0c9b65baD0b08107Aa264b0f3dB444b867A71',
    quoter: '0x0d5e0F971ED27FBfF6c2837bf31316121532048D',
    universalRouter: '0x6fF5693b99212Da76ad316178A184AB56D299b43',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 25350988n,
  }),
  entry(arbitrum, {
    poolManager: '0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32',
    positionManager: '0xd88F38F930b7952f2DB2432Cb002E7abbF3dD869',
    stateView: '0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990',
    quoter: '0x3972C00f7ed4885e145823eb7C655375d275A1C5',
    universalRouter: '0xA51afAFe0263b40EdaEf0Df8781eA9aa03E381a3',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 297842872n, // not re-verified on-chain: public RPCs keep no history at this block
  }),
  entry(polygon, {
    poolManager: '0x67366782805870060151383F4BbFF9daB53e5cD6',
    positionManager: '0x1Ec2eBf4F37E7363FDfe3551602425af0B3ceef9',
    stateView: '0x5eA1bD7974c8A611cBAB0bDCAFcB1D9CC9b3BA5a',
    quoter: '0xb3d5c3Dfc3a7aEbFF71895A7191796BFFc2c81b9',
    universalRouter: '0x1095692A6237d83C6a72F3F5eFEdb9A670C49223',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 66980384n,
  }),
  entry(zora, {
    poolManager: '0x0575338e4C17006aE181B47900A84404247CA30f',
    positionManager: '0xf66C7b99e2040f0D9b326B3b7c152E9663543D63',
    stateView: '0x385785Af07d63b50d0a0ea57C4FF89D06adf7328',
    quoter: '0x5EDACcc0660E0a2C44b06E07Ce8B915E625DC2c6',
    universalRouter: '0x3315ef7cA28dB74aBADC6c44570efDF06b04B020',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 25434534n,
  }),
  entry(worldchain, {
    poolManager: '0xb1860D529182ac3BC1F51Fa2ABd56662b7D13f33',
    positionManager: '0xC585E0f504613b5fBf874F21Af14c65260fB41fA',
    stateView: '0x51D394718bc09297262e368c1A481217FdEB71eb',
    quoter: '0x55d235b3fF2DaF7c3ede0defC9521f1d6Fe6c5c0',
    universalRouter: '0x8ac7bEE993bb44dAb564Ea4bc9EA67Bf9Eb5e743',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 9111872n,
  }),
  entry(xLayer, {
    poolManager: '0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32',
    positionManager: '0xcF1EAFC6928dC385A342E7C6491d371d2871458b',
    stateView: '0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990',
    quoter: '0x8928074CA1b241D8Ec02815881c1Af11E8bC5219',
    universalRouter: '0xDa00aE15d3A71466517129255255db7c0c0956d3',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 46106392n,
  }),
  entry(ink, {
    poolManager: '0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32',
    positionManager: '0x1b35d13a2E2528f192637F14B05f0Dc0e7dEB566',
    stateView: '0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990',
    quoter: '0x3972C00f7ed4885e145823eb7C655375d275A1C5',
    universalRouter: '0x112908daC86e20e7241B0927479Ea3Bf935d1fa0',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 4580556n,
  }),
  entry(soneium, {
    poolManager: '0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32',
    positionManager: '0x1b35d13a2E2528f192637F14B05f0Dc0e7dEB566',
    stateView: '0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990',
    quoter: '0x3972C00f7ed4885e145823eb7C655375d275A1C5',
    universalRouter: '0x4cded7Edf52c8AA5259A54Ec6a3CE7C6D2a455Df',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 2473300n,
  }),
  entry(avalanche, {
    poolManager: '0x06380C0e0912312B5150364B9DC4542BA0DbBc85',
    positionManager: '0xB74b1F14d2754AcfcbBe1a221023a5cf50Ab8ACD',
    stateView: '0xc3c9e198C735a4b97e3e683f391cCBDD60B69286',
    quoter: '0xbE40675BB704506a3c2Ccfb762DCFd1e979845C2',
    universalRouter: '0x94b75331AE8d42C1b61065089B7d48FE14aA73b7',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 56195376n,
  }),
  entry(bsc, {
    poolManager: '0x28e2Ea090877bF75740558f6BFB36A5ffeE9e9dF',
    positionManager: '0x7A4a5c919aE2541AeD11041A1AEeE68f1287f95b',
    stateView: '0xd13Dd3D6E93f276FAfc9Db9E6BB47C1180aeE0c4',
    quoter: '0x9F75dD27D6664c475B90e105573E550ff69437B0',
    universalRouter: '0x1906c1d672b88cD1B9aC7593301cA990F94Eae07',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 45970610n, // not re-verified on-chain: public RPCs keep no history at this block
  }),
  entry(celo, {
    poolManager: '0x288dc841A52FCA2707c6947B3A777c5E56cd87BC',
    positionManager: '0xf7965f3981e4D5BC383BfBCb61501763e9068CA9',
    stateView: '0xbc21f8720BABf4b20d195eE5C6e99c52b76F2bfb',
    quoter: '0x28566da1093609182dFf2cB2A91CFD72e61d66cd',
    universalRouter: '0xcb695bc5D3Aa22cAD1E6DF07801b061a05A0233A',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 43985163n,
  }),
  entry(monad, {
    poolManager: '0x188d586Ddcf52439676Ca21A244753fA19F9Ea8e',
    positionManager: '0x5b7eC4a94fF9beDb700fb82aB09d5846972F4016',
    stateView: '0x77395F3b2E73aE90843717371294fa97cC419D64',
    quoter: '0xa222Dd357A9076d1091Ed6Aa2e16C9742dD26891',
    universalRouter: '0x0D97Dc33264bfC1c226207428A79b26757fb9dc3',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 29255895n,
  }),
  entry(megaeth, {
    poolManager: '0xaCB7e78fa05D562e0A5D3089ec896D57D057d38E',
    positionManager: '0x9AE0921E981AAa7308f176F8d4F9129b9247C89D',
    stateView: '0x726f84e1DFb8d375a365e0808282f40D52D3E4e8',
    quoter: '0x94bDC671f0c35F44a1DaA53143fd1f868D1623b9',
    universalRouter: '0x47837eB80DB5908EabbA9105626D9B348bea7B02',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 7009653n,
  }),
  entry(tempo, {
    poolManager: '0x33620f62C5b9B2086dD6b62F4A297A9f30347029',
    positionManager: '0x3Fc79444F8EACc1894775493Ff3Fa41f1e35Ce11',
    stateView: '0x21B954fBa3F5ddEbe77Ef2D47A3100c066908B2A',
    quoter: '0x20E6487C371a2086F841eF453F85378223DF4f4E',
    universalRouter: '0xA2Dc7d0266f0CC50b3eEaF36c9BFCeCFF1BEea91',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 6455926n,
  }),
  entry(robinhood, {
    poolManager: '0x8366a39CC670B4001A1121B8F6A443A643e40951',
    positionManager: '0x58daec3116aae6D93017bAAea7749052E8a04fA7',
    stateView: '0xF3334192D15450CdD385c8B70e03f9A6bD9E673b',
    quoter: '0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94',
    universalRouter: '0x8876789976dEcBfCbBbe364623C63652db8C0904',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 0n, // first block unknown: public RPCs keep no history; Initialize scans start at genesis
  }),
  entry(unichainSepolia, {
    poolManager: '0x00B036B58a818B1BC34d502D3fE730Db729e62AC',
    positionManager: '0xf969Aee60879C54bAAed9F3eD26147Db216Fd664',
    stateView: '0xc199F1072a74D4e905ABa1A84d9a45E2546B6222',
    quoter: '0x56DCD40A3F2d466F48e7F48bDBE5Cc9B92Ae4472',
    universalRouter: '0xf70536B3bcC1bD1a972dc186A2cf84cC6da6Be5D',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 7092034n,
  }),
  entry(sepolia, {
    poolManager: '0xE03A1074c86CFeDd5C142C4F04F1a1536e203543',
    positionManager: '0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4',
    stateView: '0xE1Dd9c3fA50EDB962E442f60DfBc432e24537E4C',
    quoter: '0x61B3f2011A92d183C7dbaDBdA940a7555Ccf9227',
    universalRouter: '0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 7258946n,
  }),
  entry(baseSepolia, {
    poolManager: '0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408',
    positionManager: '0x4B2C77d209D3405F41a037Ec6c77F7F5b8e2ca80',
    stateView: '0x571291b572ed32ce6751a2Cb2486EbEe8DEfB9B4',
    quoter: '0x4A6513c898fe1B2d0E78d3b0e0A4a151589B1cBa',
    universalRouter: '0x492E6456D9528771018DeB9E87ef7750EF184104',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 19088197n,
  }),
  entry(arbitrumSepolia, {
    poolManager: '0xFB3e0C6F74eB1a21CC1Da29aeC80D2Dfe6C9a317',
    positionManager: '0xAc631556d3d4019C95769033B5E719dD77124BAc',
    stateView: '0x9D467FA9062b6e9B1a46E26007aD82db116c67cB',
    quoter: '0x7dE51022d70A725b508085468052E25e22b5c4c9',
    universalRouter: '0xeFd1D4bD4cf1e86Da286BB4CB1B8BcED9C10BA47',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    poolManagerDeployBlock: 105909222n, // not re-verified on-chain: public RPCs keep no history at this block
  }),
]

export const V4_BY_ID: ReadonlyMap<number, V4Chain> = new Map(V4_CHAINS.map((c) => [c.chain.id, c]))

export function getV4Chain(chainId: number): V4Chain {
  const c = V4_BY_ID.get(chainId)
  if (!c) throw new Error(`Uniswap v4 is not configured for chain ${chainId}`)
  return c
}
