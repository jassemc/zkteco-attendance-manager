'use client'

import { useState } from 'react'

/**
 * Small single-series bar chart for the weekday and hour profiles.
 * One series, so no legend — the heading names it. Rounded data-ends, recessive
 * baseline, values shown on hover rather than printed on every bar.
 */
export default function BarProfile({
  values,
  labels,
  caption,
  highlightWeekend = false,
}: {
  values: number[]
  labels: string[]
  caption: string
  highlightWeekend?: boolean
}) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...values)
  const total = values.reduce((a, b) => a + b, 0)

  const W = 460
  const H = 130
  const PAD = { l: 6, r: 6, t: 10, b: 20 }
  const slot = (W - PAD.l - PAD.r) / values.length
  const barW = Math.max(3, slot - 2) // 2px surface gap between adjacent bars

  return (
    <div className="viz">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={caption}>
        {values.map((v, i) => {
          const h = (v / max) * (H - PAD.t - PAD.b)
          const x = PAD.l + i * slot + (slot - barW) / 2
          const isWeekend = highlightWeekend && (i === 5 || i === 6)
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={x} y={PAD.t} width={barW} height={H - PAD.t - PAD.b} fill="transparent" />
              <rect
                x={x}
                y={H - PAD.b - h}
                width={barW}
                height={h}
                rx={Math.min(4, barW / 2)}
                fill={isWeekend ? 'var(--viz-s250)' : 'var(--viz-series)'}
                opacity={hover === null || hover === i ? 1 : 0.45}
              />
            </g>
          )
        })}
        <line x1={PAD.l} y1={H - PAD.b} x2={W - PAD.r} y2={H - PAD.b} stroke="var(--viz-axis)" strokeWidth={1} />
        {labels.map((l, i) =>
          l ? (
            <text
              key={i}
              x={PAD.l + i * slot + slot / 2}
              y={H - 6}
              textAnchor="middle"
              fontSize={9}
              fill="var(--viz-muted)"
            >
              {l}
            </text>
          ) : null,
        )}
      </svg>
      <p className="mt-1 text-xs text-neutral-500">
        {hover !== null
          ? `${labels[hover] || `#${hover}`}: ${values[hover]} punch${values[hover] === 1 ? '' : 'es'}${total ? ` (${Math.round((values[hover] / total) * 100)}%)` : ''}`
          : caption}
      </p>
    </div>
  )
}