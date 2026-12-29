'use client'

import { useMemo, useState } from 'react'
import type { DayCount } from '@/lib/detail'

const CELL = 11
const GAP = 2
const DOW = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun']

/** Sequential blue, light→dark: one hue, magnitude only. */
const STEPS = ['var(--viz-s100)', 'var(--viz-s250)', 'var(--viz-s400)', 'var(--viz-s550)', 'var(--viz-s700)']

const iso = (d: Date) => d.toISOString().slice(0, 10)

/**
 * Presence calendar, one column per week. Absence is the point of this chart —
 * holidays, sick leave and a long gap mid-career are the shapes that identify
 * someone, and they only show as negative space.
 */
export default function CalendarHeatmap({ byDay }: { byDay: DayCount[] }) {
  const [hover, setHover] = useState<{ day: string; n: number } | null>(null)

  const cal = useMemo(() => {
    if (!byDay.length) return null
    const counts = new Map(byDay.map((d) => [d.day, d.n]))
    const first = new Date(`${byDay[0].day}T00:00:00Z`)
    const last = new Date(`${byDay[byDay.length - 1].day}T00:00:00Z`)

    // Start on the Monday of the first week so columns align to weeks.
    const start = new Date(first)
    const shift = (start.getUTCDay() + 6) % 7
    start.setUTCDate(start.getUTCDate() - shift)

    const weeks: { day: string; n: number }[][] = []
    const cur = new Date(start)
    while (cur <= last) {
      const week: { day: string; n: number }[] = []
      for (let i = 0; i < 7; i++) {
        const key = iso(cur)
        week.push({ day: key, n: counts.get(key) ?? 0 })
        cur.setUTCDate(cur.getUTCDate() + 1)
      }
      weeks.push(week)
    }
    const max = Math.max(...byDay.map((d) => d.n))
    return { weeks, max, first, last }
  }, [byDay])

  if (!cal) return <p className="py-8 text-center text-sm text-neutral-500">No attendance to chart.</p>

  const color = (n: number) => {
    if (n === 0) return 'var(--viz-grid)'
    const idx = Math.min(STEPS.length - 1, Math.floor(((n - 1) / Math.max(1, cal.max - 1)) * (STEPS.length - 1)))
    return STEPS[idx]
  }

  const width = 30 + cal.weeks.length * (CELL + GAP)
  const height = 18 + 7 * (CELL + GAP)

  // Year labels above the first week of each year.
  const yearMarks: { x: number; label: string }[] = []
  let seen = ''
  cal.weeks.forEach((w, i) => {
    const yr = w[0].day.slice(0, 4)
    if (yr !== seen) {
      seen = yr
      yearMarks.push({ x: 30 + i * (CELL + GAP), label: yr })
    }
  })

  return (
    <div className="viz">
      <div className="overflow-x-auto">
        <svg width={width} height={height} role="img" aria-label="Attendance calendar by day">
          {yearMarks.map((m) => (
            <text key={m.label} x={m.x} y={10} fontSize={10} fill="var(--viz-muted)">
              {m.label}
            </text>
          ))}
          {DOW.map((d, i) =>
            d ? (
              <text key={i} x={0} y={18 + i * (CELL + GAP) + CELL - 1} fontSize={9} fill="var(--viz-muted)">
                {d}
              </text>
            ) : null,
          )}
          {cal.weeks.map((week, wi) =>
            week.map((cell, di) => (
              <rect
                key={cell.day}
                x={30 + wi * (CELL + GAP)}
                y={18 + di * (CELL + GAP)}
                width={CELL}
                height={CELL}
                rx={2}
                fill={color(cell.n)}
                onMouseEnter={() => setHover(cell)}
                onMouseLeave={() => setHover(null)}
              />
            )),
          )}
        </svg>
      </div>

      <div className="mt-2 flex items-center justify-between gap-4 text-xs text-neutral-500">
        <span>
          {hover
            ? `${new Date(`${hover.day}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })} — ${hover.n} punch${hover.n === 1 ? '' : 'es'}`
            : 'Hover a day for its punch count. Empty cells are days with none.'}
        </span>
        <span className="flex items-center gap-1">
          none
          <span className="inline-block h-3 w-3 rounded-sm" style={{ background: 'var(--viz-grid)' }} />
          {STEPS.map((s) => (
            <span key={s} className="inline-block h-3 w-3 rounded-sm" style={{ background: s }} />
          ))}
          more
        </span>
      </div>
    </div>
  )
}