import { isAddress } from 'viem'

/**
 * An address in lowercase, which is how the app shows and copies every address whatever case it arrived in.
 * Text that is not an address is returned unchanged.
 */
export const lowerAddress = (text: string): string => (isAddress(text, { strict: false }) ? text.toLowerCase() : text)
