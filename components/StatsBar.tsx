import type { Stats } from '@/lib/types'

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-neutral-900">
      <div className="text-xs font-medium uppercase tracking-wide text-neutral-500">{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-neutral-500">{hint}</div>}
    </div>
  )
}

const day = (s: string | null) => (s ? new Date(s).toLocaleDateString() : '—')

export default function StatsBar({ stats }: { stats: Stats | null }) {
  if (!stats) return <div className="mb-5 h-[76px] animate-pulse rounded-xl bg-neutral-100 dark:bg-neutral-900" />

  return (
    <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Tile label="Users" value={String(stats.total)} hint={`${stats.named} named`} />
      <Tile
        label="Missing a name"
        value={String(stats.unnamed)}
        hint={stats.total ? `${Math.round((stats.unnamed / stats.total) * 100)}% of users` : undefined}
      />
      <Tile
        label="Punches cached"
        value={stats.punches.toLocaleString()}
        hint={stats.from ? `${day(stats.from)} → ${day(stats.to)}` : 'no data yet'}
      />
      <Tile
        label="Last sync"
        value={stats.lastSync ? new Date(stats.lastSync).toLocaleTimeString() : 'never'}
        hint={stats.lastSync ? new Date(stats.lastSync).toLocaleDateString() : 'press Sync from device'}
      />
    </div>
  )
}
