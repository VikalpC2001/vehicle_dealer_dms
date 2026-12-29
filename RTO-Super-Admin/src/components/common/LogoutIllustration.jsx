import { useId } from 'react'
import { cn } from '@/lib/utils'

/**
 * Decorative "leaving" scene for the log-out confirmation: an open door with light spilling out and
 * a round exit-arrow badge that nudges toward the way out (the nudge is skipped when the user asks
 * for reduced motion). Drawn only with theme tokens, so it follows light and dark mode.
 *
 * @param {object} props
 * @param {string} [props.className] - Size it here (default `h-32`); the width follows the height.
 */
export function LogoutIllustration({ className }) {
  const id = useId()
  const doorId = `${id}-door`
  const lightId = `${id}-light`

  return (
    <svg
      viewBox="0 0 200 150"
      className={cn('h-32 w-auto', className)}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={doorId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--color-primary)" stopOpacity="1" />
          <stop offset="1" stopColor="var(--color-primary)" stopOpacity="0.72" />
        </linearGradient>
        <linearGradient id={lightId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--color-warning)" stopOpacity="0.4" />
          <stop offset="1" stopColor="var(--color-warning)" stopOpacity="0.06" />
        </linearGradient>
      </defs>

      {/* Soft halo */}
      <circle cx="100" cy="74" r="66" className="fill-primary/5" />
      <circle cx="100" cy="74" r="48" className="fill-primary/10" />

      {/* Floor shadow */}
      <ellipse cx="100" cy="131" rx="58" ry="5" className="fill-foreground/10" />

      {/* Door frame with light spilling out of the opening */}
      <rect x="62" y="30" width="56" height="100" rx="5" className="fill-card stroke-primary" strokeWidth="3" />
      <rect x="66" y="34" width="48" height="94" rx="2" fill={`url(#${lightId})`} />

      {/* Open door leaf: hinged on the left, swung toward the viewer */}
      <path d="M66 34 L95 25 L95 138 L66 128 Z" fill={`url(#${doorId})`} />
      <path d="M71 40 L90 34 L90 70 L71 74 Z" className="fill-primary-foreground/15" />
      <circle cx="88" cy="86" r="2.8" className="fill-primary-foreground" />

      {/* Exit badge */}
      <g className="motion-safe:animate-exit-nudge">
        <circle cx="148" cy="92" r="22" className="fill-primary" />
        <circle cx="148" cy="92" r="22" className="fill-none stroke-card" strokeWidth="4" />
        <path
          d="M137 92 H158 M150 84 L158 92 L150 100"
          className="fill-none stroke-primary-foreground"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>

      {/* Sparkles */}
      <path d="M38 44 l2.2 5.3 5.3 2.2 -5.3 2.2 -2.2 5.3 -2.2 -5.3 -5.3 -2.2 5.3 -2.2 z" className="fill-warning" />
      <path d="M164 28 l1.5 3.5 3.5 1.5 -3.5 1.5 -1.5 3.5 -1.5 -3.5 -3.5 -1.5 3.5 -1.5 z" className="fill-primary/50" />
      <circle cx="44" cy="104" r="3" className="fill-primary/30" />
      <circle cx="176" cy="126" r="2.5" className="fill-success/60" />
      <circle cx="132" cy="38" r="2" className="fill-primary/40" />
    </svg>
  )
}
