import { getAddress, isAddress } from 'viem'

/** The words of a text: split at spaces, punctuation, digits-and-letters boundaries and camelCase humps. */
export function wordsOf(text: string): string[] {
  return text
    .replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .match(/[\p{L}\p{N}]+/gu) ?? []
}

const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()

/** A way to convert a text, named as the page shows it. `prose` marks the cases the editor offers as buttons. */
export type TextCase = { label: string; apply: (text: string) => string; prose?: boolean }

export const TEXT_CASES: readonly TextCase[] = [
  { label: 'UPPERCASE', apply: (t) => t.toUpperCase(), prose: true },
  { label: 'lowercase', apply: (t) => t.toLowerCase(), prose: true },
  { label: 'Title Case', apply: (t) => t.toLowerCase().replace(/(^|\s)(\S)/g, (_, s: string, c: string) => s + c.toUpperCase()), prose: true },
  { label: 'Sentence case', apply: (t) => t.toLowerCase().replace(/^(\s*)(\p{L})/u, (_, s: string, c: string) => s + c.toUpperCase()), prose: true },
  { label: 'Capitalized Case', apply: (t) => t.replace(/(^|\s)(\S)/g, (_, s: string, c: string) => s + c.toUpperCase()), prose: true },
  {
    label: 'aLtErNaTiNg cAsE',
    apply: (t) => { let i = 0; return t.replace(/\p{L}/gu, (c) => (i++ % 2 === 0 ? c.toLowerCase() : c.toUpperCase())) },
    prose: true,
  },
  { label: 'InVeRsE CaSe', apply: (t) => t.replace(/\p{L}/gu, (c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())), prose: true },
  { label: 'camelCase', apply: (t) => { const [first = '', ...rest] = wordsOf(t); return [first.toLowerCase(), ...rest.map(capitalize)].join('') } },
  { label: 'PascalCase', apply: (t) => wordsOf(t).map(capitalize).join('') },
  { label: 'snake_case', apply: (t) => wordsOf(t).map((w) => w.toLowerCase()).join('_') },
  { label: 'kebab-case', apply: (t) => wordsOf(t).map((w) => w.toLowerCase()).join('-') },
  { label: 'CONSTANT_CASE', apply: (t) => wordsOf(t).map((w) => w.toUpperCase()).join('_') },
]

/** The text in each case, in the order the page lists them. An EVM address also gets its EIP-55 checksum. */
export function textCases(text: string): { label: string; value: string }[] {
  const address = text.trim()
  const checksum = isAddress(address, { strict: false }) ? [{ label: 'EVM checksum (EIP-55)', value: getAddress(address) }] : []
  return [...TEXT_CASES.map((c) => ({ label: c.label, value: c.apply(text) })), ...checksum]
}
