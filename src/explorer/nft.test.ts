import { describe, expect, it } from 'vitest'
import { getAddress, zeroAddress } from 'viem'
import { actionOf, dataUriText, erc1155Uri, gatewayUrl, parseMetadata, readMetadata, readNft, uriStorage, type NftClient } from './nft'

const NFT = getAddress('0x7c5f5a4bbd8fd63184577525326123b519429bdc')
const OWNER = getAddress('0x14de92797ec8f623b2adf8d4426c9b0f87858fd8')
const base64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)))

describe('metadata URIs', () => {
  it('fills the ERC-1155 {id} with 64 hex digits', () => {
    expect(erc1155Uri('https://x.io/{id}.json', 255n)).toBe(`https://x.io/${'0'.repeat(62)}ff.json`)
  })

  it('loads IPFS and Arweave through a gateway and leaves other URIs alone', () => {
    expect(gatewayUrl('ipfs://Qm123/1.json')).toBe('https://ipfs.io/ipfs/Qm123/1.json')
    expect(gatewayUrl('ipfs://ipfs/Qm123')).toBe('https://ipfs.io/ipfs/Qm123')
    expect(gatewayUrl('ar://abc')).toBe('https://arweave.net/abc')
    expect(gatewayUrl('https://x.io/1')).toBe('https://x.io/1')
  })

  it('classifies where the metadata is kept', () => {
    expect(uriStorage('data:application/json;base64,e30=')).toBe('On-Chain (Base64)')
    expect(uriStorage('data:application/json,{}')).toBe('On-Chain')
    expect(uriStorage('ipfs://Qm123')).toBe('IPFS')
    expect(uriStorage('ar://abc')).toBe('Arweave')
    expect(uriStorage('https://x.io/1')).toBe('Off-Chain')
  })

  it('decodes base64 (UTF-8) and percent-encoded data URIs', () => {
    expect(dataUriText(`data:application/json;base64,${base64('{"name":"Café"}')}`)).toBe('{"name":"Café"}')
    expect(dataUriText('data:application/json,%7B%22a%22%3A1%7D')).toBe('{"a":1}')
  })
})

describe('parseMetadata / readMetadata', () => {
  it('reads name, description, image and traits, skipping malformed traits', () => {
    const m = parseMetadata({
      name: 'Uniswap - Dynamic', description: 'A position', image: 'ipfs://QmImg', external_url: 'https://app.uniswap.org',
      attributes: [{ trait_type: 'Fee', value: 500 }, { value: 'no trait' }, { trait_type: 'Bad', value: { x: 1 } }, null],
    })
    expect(m).toEqual({
      name: 'Uniswap - Dynamic', description: 'A position', image: 'https://ipfs.io/ipfs/QmImg', externalUrl: 'https://app.uniswap.org',
      attributes: [{ trait: 'Fee', value: '500' }, { trait: 'Property', value: 'no trait' }],
    })
  })

  it('shows raw image_data SVG as an image URI, never as markup', () => {
    expect(parseMetadata({ image_data: '<svg/>' }).image).toBe('data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E')
  })

  it('reads on-chain metadata without a request', async () => {
    const uri = `data:application/json;base64,${base64(JSON.stringify({ name: 'On chain', image: 'data:image/svg+xml;base64,PHN2Zy8+' }))}`
    expect(await readMetadata(uri)).toMatchObject({ name: 'On chain', image: 'data:image/svg+xml;base64,PHN2Zy8+' })
  })
})

describe('readNft', () => {
  const client = (results: { status: 'success' | 'failure'; result?: unknown }[]): NftClient => ({ multicall: async () => results })
  const fail = { status: 'failure' as const }

  it('reads an ERC-721 token: owner and tokenURI', async () => {
    const info = await readNft(client([
      { status: 'success', result: true }, { status: 'success', result: false },
      { status: 'success', result: 'Uniswap v4 Positions NFT' }, { status: 'success', result: 'UNI-V4-POSM' },
      { status: 'success', result: OWNER.toLowerCase() }, { status: 'success', result: 'data:application/json;base64,e30=' }, fail,
    ]), NFT, 3232450n)
    expect(info).toEqual({ standard: 'ERC-721', name: 'Uniswap v4 Positions NFT', symbol: 'UNI-V4-POSM', owner: OWNER, uri: 'data:application/json;base64,e30=' })
  })

  it('reads an ERC-1155 token: no single owner, the {id} filled in', async () => {
    const info = await readNft(client([
      { status: 'success', result: false }, { status: 'success', result: true }, fail, fail, fail, fail,
      { status: 'success', result: 'ipfs://Qm/{id}.json' },
    ]), NFT, 1n)
    expect(info).toEqual({ standard: 'ERC-1155', name: undefined, symbol: undefined, owner: undefined, uri: `ipfs://Qm/${'0'.repeat(63)}1.json` })
  })

  it('knows an ERC-721 token without supportsInterface by its owner and tokenURI', async () => {
    const info = await readNft(client([fail, fail, fail, fail, { status: 'success', result: OWNER }, { status: 'success', result: 'https://x.io/1' }, fail]), NFT, 1n)
    expect(info.standard).toBe('ERC-721')
  })

  it('leaves the standard unknown for a contract that is no NFT', async () => {
    const info = await readNft(client([fail, fail, fail, fail, fail, fail, fail]), NFT, 1n)
    expect(info.standard).toBeUndefined()
  })
})

describe('actionOf', () => {
  it('names mints, burns and transfers', () => {
    expect(actionOf(zeroAddress, OWNER)).toBe('Mint')
    expect(actionOf(OWNER, zeroAddress)).toBe('Burn')
    expect(actionOf(OWNER, NFT)).toBe('Transfer')
  })
})
