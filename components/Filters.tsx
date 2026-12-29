'use client'

import type { FilterState } from '@/app/page'
import { ROLES } from '@/lib/types'

const field =
  'rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm outline-none transition focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:focus:border-neutral-400'

const label = 'mb-1 block text-xs font-medium text-neutral-500'

export default function Filters({
  filters,
  onChange,
  onReset,
  count,
  unnamed,
}: {
  filters: FilterState
  onChange: (f: FilterState) => void
  onReset: () => void
  count: number
  unnamed: number
}) {
  const set = <K extends keyof FilterState>(key: K, value: FilterState[K]) =>
    onChange({ ...filters, [key]: value })

  // Quick ranges are the common case — "who came in this month" shouldn't need
  // two date pickers.
  const preset = (days: number) => {
    const to = new Date()
    const from = new Date()
    from.setDate(from.getDate() - days)
    onChange({ ...filters, from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) })
  }

  return (
    <div className="mb-4 rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <div className="lg:col-span-2">
          <label className={label}>Search</label>
          <input
            className={`${field} w-full`}
            placeholder="Name, user ID or note…"
            value={filters.q}
            onChange={(e) => set('q', e.target.value)}
          />
        </div>
        <div>
          <label className={label}>Attendance from</label>
          <input type="date" className={`${field} w-full`} value={filters.from} onChange={(e) => set('from', e.target.value)} />
        </div>
        <div>
          <label className={label}>Attendance to</label>
          <input type="date" className={`${field} w-full`} value={filters.to} onChange={(e) => set('to', e.target.value)} />
        </div>
        <div>
          <label className={label}>Role</label>
          <select className={`${field} w-full`} value={filters.role} onChange={(e) => set('role', e.target.value)}>
            <option value="">All roles</option>
            {Object.entries(ROLES).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={label}>Name</label>
          <select className={`${field} w-full`} value={filters.named} onChange={(e) => set('named', e.target.value as FilterState['named'])}>
            <option value="">Everyone</option>
            <option value="unnamed">Missing a name</option>
            <option value="named">Has a name</option>
          </select>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-neutral-200 pt-3 dark:border-neutral-800">
        <span className="text-xs text-neutral-500">Quick range:</span>
        {[
          ['7 days', 7],
          ['30 days', 30],
          ['90 days', 90],
          ['1 year', 365],
        ].map(([text, days]) => (
          <button
            key={text as string}
            onClick={() => preset(days as number)}
            className="rounded-md border border-neutral-300 px-2 py-1 text-xs transition hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            {text}
          </button>
        ))}

        <select
          className={`${field} py-1 text-xs`}
          value={filters.activity}
          onChange={(e) => set('activity', e.target.value as FilterState['activity'])}
        >
          <option value="">Any activity</option>
          <option value="active">Punched in range</option>
          <option value="inactive">Never punched in range</option>
        </select>

        <button onClick={onReset} className="rounded-md px-2 py-1 text-xs text-neutral-500 underline-offset-2 hover:underline">
          Reset
        </button>

        <span className="ml-auto text-xs text-neutral-500">
          {count} user{count === 1 ? '' : 's'}
          {unnamed > 0 && <> · {unnamed} without a name</>}
        </span>
      </div>
    </div>
  )
}
