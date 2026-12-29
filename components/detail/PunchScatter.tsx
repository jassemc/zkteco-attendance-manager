'use client'

import { useMemo, useState } from 'react'
import type { Punch } from '@/lib/detail'

const W = 900
const H = 320
const PAD = { l: 44, r: 16, t: 12, b: 28 }

const dayMs = 86400000
const fmtDate = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })

/**
 * One dot per punch: x = date, y = time of day.
 *
 * This is the densest single view of a person's history — tenure, daily rhythm,
 * shift changes and holiday gaps all read off it at once. The band marks the
 * period whose clock had drifted, where the vertical position is unreliable.
 */
export default function PunchScatter({ points, unreliableFrom }: { points: Punch[]; unreliableFrom: string }) {
  const [hover, setHover] = useState<{ x: number; y: number; p: Punch } | null>(null)

  const data = useMemo(() => {
    const rows = points.map((p) => {
      const d = new Date(p.t)
      return { p, day: Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()), hour: d.getHours() + d.getMinutes() / 60 }
    })
    const lo = Math.min(...rows.map((r) => r.day))
    const hi = Math.max(...rows.map((r) => r.day))
    return { rows, lo, hi: hi === lo ? lo + dayMs : hi }
  }, [points])

  if (!points.length) {
    return <p className="py-10 text-center text-sm text-neutral-500">No punches recorded for this user.</p>
  }

  const x = (day: number) => PAD.l + ((day - data.lo) / (data.hi - data.lo)) * (W - PAD.l - PAD.r)
  const y = (hour: number) => PAD.t + (hour / 24) * (H - PAD.t - PAD.b)

  const unrel = new Date(unreliableFrom).getTime()
  const bandX = Math.max(PAD.l, x(unrel))
  const showBand = unrel < data.hi

  // Year ticks where they fit, month ticks for short spans.
  const span = data.hi - data.lo
  const ticks: { at: number; label: string }[] = []
  const start = new Date(data.lo)
  if (span > 400 * dayMs) {
    for (let yr = start.getUTCFullYear(); yr <= new Date(data.hi).getUTCFullYear(); yr++) {
      const at = Date.UTC(yr, 0, 1)
      if (at >= data.lo && at <= data.hi) ticks.push({ at, label: String(yr) })
    }
  } else {
    const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1))
    while (d.getTime() <= data.hi) {
      if (d.getTime() >= data.lo) ticks.push({ at: d.getTime(), label: fmtDate(d.getTime()) })
      d.setUTCMonth(d.getUTCMonth() + 1)
    }
  }

  return (
    <div className="viz relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Punch times across the user's history">
        <rect x={0} y={0} width={W} height={H} fill="var(--viz-surface)" rx={8} />

        {showBand && (
          <>
            <rect
              x={bandX}
              y={PAD.t}
              width={W - PAD.r - bandX}
              height={H - PAD.t - PAD.b}
              fill="var(--viz-warn)"
              opacity={0.1}
            />
            <line x1={bandX} y1={PAD.t} x2={bandX} y2={H - PAD.b} stroke="var(--viz-warn)" strokeWidth={2} />
          </>
        )}

        {[0, 6, 12, 18, 24].map((h) => (
          <g key={h}>
            <line x1={PAD.l} y1={y(h)} x2={W - PAD.r} y2={y(h)} stroke="var(--viz-grid)" strokeWidth={1} />
            <text x={PAD.l - 8} y={y(h) + 4} textAnchor="end" fontSize={11} fill="var(--viz-muted)">
              {String(h).padStart(2, '0')}:00
            </text>
          </g>
        ))}

        {ticks.map((t) => (
          <text key={t.at} x={x(t.at)} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--viz-muted)">
            {t.label}
          </text>
        ))}

        <line x1={PAD.l} y1={H - PAD.b} x2={W - PAD.r} y2={H - PAD.b} stroke="var(--viz-axis)" strokeWidth={1} />

        {data.rows.map((r, i) => (
          <circle
            key={i}
            cx={x(r.day)}
            cy={y(r.hour)}
            r={2.5}
            fill="var(--viz-series)"
            opacity={0.55}
            onMouseEnter={() => setHover({ x: x(r.day), y: y(r.hour), p: r.p })}
            onMouseLeave={() => setHover(null)}
          />
        ))}
      </svg>

      {hover && (
        <div
          className="pointer-events-none absolute z-10 rounded-md border border-neutral-300 bg-white px-2 py-1 text-xs shadow-sm dark:border-neutral-700 dark:bg-neutral-900"
          style={{ left: `${(hover.x / W) * 100}%`, top: `${(hover.y / H) * 100}%`, transform: 'translate(-50%,-130%)' }}
        >
          {new Date(hover.p.t).toLocaleString()}
        </div>
      )}

      <p className="mt-2 text-xs text-neutral-500">
        Each dot is one punch. {showBand && 'The shaded area is the period whose clock had drifted — times there are shifted by an unknown amount.'}
      </p>
    </div>
  )
}