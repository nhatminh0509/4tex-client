import { describe, expect, it } from 'vitest'
import { parseDappUrl } from './dapp-url'

const PAGE = 'https://tools.example'

describe('parseDappUrl', () => {
  it('accepts an https link, and fills in a missing scheme', () => {
    expect(parseDappUrl(' https://app.aave.com/markets?x=1#y ', PAGE)).toEqual({ ok: true, url: 'https://app.aave.com/markets?x=1#y' })
    expect(parseDappUrl('swap.cow.fi', PAGE)).toEqual({ ok: true, url: 'https://swap.cow.fi/' })
    expect(parseDappUrl('localhost:3000/app', PAGE)).toEqual({ ok: true, url: 'http://localhost:3000/app' })
  })

  it('accepts http only from this machine, or when this page is itself on http', () => {
    expect(parseDappUrl('http://127.0.0.1:8080', PAGE).ok).toBe(true)
    expect(parseDappUrl('http://dapp.example', PAGE).ok).toBe(false)
    expect(parseDappUrl('http://192.168.1.5:3000', 'http://localhost:5173').ok).toBe(true)
  })

  it('refuses anything that is not a web page of another site', () => {
    for (const link of ['', '  ', 'javascript:alert(1)', 'javascript://x/%0aalert(1)', 'data:text/html,hi', 'file:///etc/hosts', 'ftp://dapp.example']) {
      expect(parseDappUrl(link, PAGE).ok, link).toBe(false)
    }
    expect(parseDappUrl(`${PAGE}/#/bridge`, PAGE).ok).toBe(false)
  })

  it('refuses a link that hides its site behind a user name', () => {
    expect(parseDappUrl('https://app.uniswap.org@evil.example', PAGE).ok).toBe(false)
  })
})
