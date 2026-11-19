import type { CSSProperties } from 'react'
import { APP_NAME } from '../tools'

/** Latitudes of the rings, in degrees, with how many letters each ring carries. */
const RINGS: ReadonlyArray<{ lat: number; count: number }> = [
  { lat: -60, count: 8 },
  { lat: -30, count: 12 },
  { lat: 0, count: 16 },
  { lat: 30, count: 12 },
  { lat: 60, count: 8 },
]

/**
 * The brand mark: a sphere of the project's name, spinning slowly. Every letter is drawn twice, once facing out
 * and once facing in, each hiding its back face, so a letter reads normally on the front and dimmed (not mirrored)
 * on the back. Pure CSS; the spin stops under `prefers-reduced-motion`.
 */
export function BrandLogo({ size = 44 }: { size?: number }) {
  const radius = size * 0.43
  const letters = APP_NAME.split('')
  return (
    <span className="brand-logo" aria-hidden style={{ width: size, height: size, fontSize: size * 0.135 } as CSSProperties}>
      <span className="brand-logo-sphere">
        {RINGS.map(({ lat, count }) => {
          const rad = (lat * Math.PI) / 180
          const y = radius * Math.sin(rad)
          const r = radius * Math.cos(rad)
          const step = 360 / count
          return (
            <span key={lat} className="brand-logo-ring" style={{ transform: `translateY(${y.toFixed(2)}px)` }}>
              {Array.from({ length: count }, (_, i) => {
                const angle = step / 2 + i * step
                const char = letters[i % letters.length]
                const place = `rotateY(${angle}deg) translateZ(${r.toFixed(2)}px)`
                return [
                  <span key={`f${i}`} className="brand-logo-char" style={{ transform: `${place} translate(-50%, -50%)` }}>{char}</span>,
                  <span key={`b${i}`} className="brand-logo-char is-back" style={{ transform: `${place} rotateY(180deg) translate(-50%, -50%)` }}>{char}</span>,
                ]
              })}
            </span>
          )
        })}
      </span>
    </span>
  )
}
