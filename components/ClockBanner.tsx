'use client'

import { useState } from 'react'
import type { Stats } from '@/lib/types'

function humanDrift(seconds: number) {
  const abs = Math.abs(seconds)
  if (abs < 60) return `${abs}s`
  if (abs < 3600) return `${Math.round(abs / 60)} min`
  if (abs < 86400) return `${(abs / 3600).toFixed(1)} hours`
  return `${(abs / 86400).toFixed(1)} days`
}

/**
 * Clock drift is the single most damaging problem for an attendance device: the
 * timestamp it writes into every punch is its own wall clock, so a slow clock
 * silently backdates everything. It gets a banner rather than a stat tile.
 */
export default function ClockBanner({ stats, onFixed }: { stats: Stats | null; onFixed: () => void }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)

  if (!stats?.deviceTime || stats.driftSeconds === null) return null

  const drift = stats.driftSeconds
  // A minute of slop is normal for these devices and not worth alarming about.
  if (Math.abs(drift) < 60) return null

  const fix = async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/clock', { method: 'POST' })
      const json = await res.json()
      setResult(
        json.ok
          ? `Device clock set. Drift is now ${humanDrift(json.driftSeconds)}.`
          : `Could not set the clock: ${json.error}`,
      )
      onFixed()
    } catch (err) {
      setResult(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/50">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-amber-900 dark:text-amber-200">
            The scanner&apos;s clock is {drift > 0 ? 'behind' : 'ahead'} by {humanDrift(drift)}
          </h2>
          <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">
            It reads {new Date(stats.deviceTime).toLocaleString()}. Every punch is stamped with the device&apos;s own
            clock, so times recorded while it is wrong are off by roughly this much. Syncing corrects the clock
            automatically — this button is only needed to fix it without pulling the logs. Either way, punches already
            stored on the device keep the time it gave them.
          </p>
          {result && <p className="mt-2 text-sm font-medium text-amber-900 dark:text-amber-200">{result}</p>}
        </div>
        <button
          onClick={fix}
          disabled={busy}
          className="shrink-0 rounded-lg bg-amber-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-amber-800 disabled:opacity-50 dark:bg-amber-200 dark:text-amber-950 dark:hover:bg-amber-100"
        >
          {busy ? 'Setting…' : 'Set clock to server time'}
        </button>
      </div>
    </div>
  )
}