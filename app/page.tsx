'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import ClockBanner from '@/components/ClockBanner'
import EditUserDialog from '@/components/EditUserDialog'
import Filters from '@/components/Filters'
import StatsBar from '@/components/StatsBar'
import ThemeToggle from '@/components/ThemeToggle'
import UsersTable from '@/components/UsersTable'
import type { Stats, UserRow } from '@/lib/types'

const EMPTY_FILTERS = {
  q: '',
  from: '',
  to: '',
  role: '',
  named: '',
  activity: '',
  sort: 'user_id',
  dir: 'asc' as 'asc' | 'desc',
}

export type FilterState = typeof EMPTY_FILTERS

export default function Page() {
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS)
  const [users, setUsers] = useState<UserRow[]>([])
  const [stats, setStats] = useState<Stats | null>(null)
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [editing, setEditing] = useState<UserRow | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const qs = new URLSearchParams(
        Object.entries(filters).filter(([, v]) => v !== '') as [string, string][],
      )
      const res = await fetch(`/api/users?${qs}`)
      const json = await res.json()
      setUsers(json.users)
      setStats(json.stats)
    } catch {
      setToast({ kind: 'err', text: 'Could not load users from the local cache.' })
    } finally {
      setLoading(false)
    }
  }, [filters])

  useEffect(() => {
    const t = setTimeout(load, 200) // debounce the search box
    return () => clearTimeout(t)
  }, [load])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 6000)
    return () => clearTimeout(t)
  }, [toast])

  const sync = async () => {
    setSyncing(true)
    setToast({ kind: 'ok', text: 'Syncing from device — a full attendance pull takes ~15s…' })
    try {
      const res = await fetch('/api/sync', { method: 'POST' })
      const json = await res.json()
      if (!json.ok) throw new Error(json.error)
      const parts = [
        `Synced ${json.users} users and ${json.punches} punches`,
        `(${json.newUsers} new users, ${json.newPunches} new punches)`,
        `in ${(json.ms / 1000).toFixed(1)}s.`,
      ]
      if (json.clockSet) {
        const h = Math.abs(json.driftSeconds / 3600)
        parts.push(
          `Device clock was ${h >= 1 ? `${h.toFixed(1)}h` : `${Math.round(Math.abs(json.driftSeconds) / 60)} min`} off and has been corrected.`,
        )
      }
      if (json.correctedPunches > 0) {
        parts.push(`${json.correctedPunches} punch(es) recorded since the last sync were adjusted for that drift.`)
      }
      if (json.driftTooLarge) {
        parts.push('The reported drift was too large to be real, so no timestamps were adjusted.')
      }
      // A clock problem is reported even though the punches imported fine —
      // silently skipping it is what let a corrupt reading through before.
      if (json.clockError) {
        setToast({ kind: 'err', text: `${parts.join(' ')} Clock not updated: ${json.clockError}` })
      } else {
        setToast({ kind: 'ok', text: parts.join(' ') })
      }
      await load()
    } catch (err) {
      setToast({ kind: 'err', text: `Sync failed: ${err instanceof Error ? err.message : String(err)}` })
    } finally {
      setSyncing(false)
    }
  }

  const unnamedShown = useMemo(
    () => users.filter((u) => !u.full_name.trim() && !u.device_name.trim()).length,
    [users],
  )

  return (
    <div className="mx-auto max-w-7xl px-6 py-8">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Fingerprint scanner users</h1>
          <p className="mt-1 text-sm text-neutral-500">
            ZKTeco scanner · reading from local cache
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <button
            onClick={sync}
            disabled={syncing}
            className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-neutral-700 disabled:opacity-50 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
          >
            {syncing && (
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
            )}
            {syncing ? 'Syncing…' : 'Sync from device'}
          </button>
        </div>
      </header>

      <ClockBanner stats={stats} onFixed={load} />

      <StatsBar stats={stats} />

      {toast && (
        <div
          className={`mb-4 rounded-lg border px-4 py-3 text-sm ${
            toast.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'
              : 'border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200'
          }`}
        >
          {toast.text}
        </div>
      )}

      <Filters
        filters={filters}
        onChange={setFilters}
        onReset={() => setFilters(EMPTY_FILTERS)}
        count={users.length}
        unnamed={unnamedShown}
      />

      <UsersTable
        users={users}
        loading={loading}
        sort={filters.sort}
        dir={filters.dir}
        onSort={(col) =>
          setFilters((f) => ({
            ...f,
            sort: col,
            dir: f.sort === col && f.dir === 'asc' ? 'desc' : 'asc',
          }))
        }
        onEdit={setEditing}
        dateScoped={Boolean(filters.from || filters.to)}
      />

      {editing && (
        <EditUserDialog
          user={editing}
          onClose={() => setEditing(null)}
          onSaved={(msg, kind) => {
            setEditing(null)
            setToast({ kind, text: msg })
            load()
          }}
        />
      )}
    </div>
  )
}
