'use client'

import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'
import BarProfile from '@/components/detail/BarProfile'
import CalendarHeatmap from '@/components/detail/CalendarHeatmap'
import { Companions, Neighbours } from '@/components/detail/Identify'
import PunchScatter from '@/components/detail/PunchScatter'
import ThemeToggle from '@/components/ThemeToggle'
import type { UserDetail } from '@/lib/detail'
import { NAME_MAX, roleLabel, toDeviceName } from '@/lib/types'

type Walk = { unnamedCount: number; position: number | null; prev: number | null; next: number | null }

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const HOURS = Array.from({ length: 24 }, (_, i) => (i % 3 === 0 ? String(i).padStart(2, '0') : ''))

const fmt = (s: string | null) =>
  s ? new Date(s).toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) : '—'

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-neutral-900">
      <div className="text-xs font-medium uppercase tracking-wide text-neutral-500">{label}</div>
      <div className="mt-1 text-lg font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-neutral-500">{hint}</div>}
    </div>
  )
}

export default function UserDetailPage() {
  const params = useParams<{ uid: string }>()
  const router = useRouter()
  const uid = Number(params.uid)

  const [detail, setDetail] = useState<UserDetail | null>(null)
  const [walk, setWalk] = useState<Walk | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [fullName, setFullName] = useState('')
  const [note, setNote] = useState('')
  const [override, setOverride] = useState('')
  const [push, setPush] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)

  const [refreshKey, setRefreshKey] = useState(0)
  const load = useCallback(() => setRefreshKey((k) => k + 1), [])

  useEffect(() => {
    // `cancelled` guards against a slower earlier request overwriting a newer
    // one — easy to trigger by clicking through "next unnamed" quickly.
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch(`/api/users/${uid}/detail`)
        const json = await res.json()
        if (cancelled) return
        if (!json.ok) throw new Error(json.error)
        setDetail(json.detail)
        setWalk(json.walk)
        setFullName(json.detail.full_name || json.detail.device_name || '')
        setNote(json.detail.note || '')
        setOverride('')
        setSaved(null)
        setError(null)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [uid, refreshKey])

  const save = async (thenGoNext = false) => {
    setSaving(true)
    try {
      const res = await fetch(`/api/users/${uid}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, note, deviceName: override || undefined, pushToDevice: push }),
      })
      const json = await res.json()
      if (json.deviceError) {
        setSaved(`Saved here, but the device write failed: ${json.deviceError}`)
      } else if (thenGoNext && walk?.next) {
        router.push(`/users/${walk.next}`)
        return
      } else {
        setSaved(json.pushed ? `Saved and written to the scanner as “${json.user.device_name}”.` : 'Saved locally.')
        load()
      }
    } catch (err) {
      setSaved(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  // The loading and error states keep the top bar, so the theme switch stays
  // reachable instead of disappearing whenever a detail page is fetching.
  if (loading || error || !detail)
    return (
      <div className="mx-auto max-w-6xl px-6 py-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Link href="/" className="text-sm text-neutral-500 underline-offset-2 hover:underline">
            ← All users
          </Link>
          <ThemeToggle />
        </div>
        {loading ? (
          <p className="py-16 text-sm text-neutral-500">Loading…</p>
        ) : (
          <p className="py-16 text-sm text-red-600">{error ?? 'Not found'}</p>
        )}
      </div>
    )

  const deviceName = toDeviceName(override || fullName)
  const tenureDays =
    detail.first_seen && detail.last_seen
      ? Math.round((new Date(detail.last_seen).getTime() - new Date(detail.first_seen).getTime()) / 86400000)
      : 0

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link href="/" className="text-sm text-neutral-500 underline-offset-2 hover:underline">
          ← All users
        </Link>
        <div className="flex items-center gap-2 text-sm">
          <ThemeToggle />
          {walk && walk.unnamedCount > 0 && (
            <>
            {walk.position && (
              <span className="text-neutral-500">
                Unnamed {walk.position} of {walk.unnamedCount}
              </span>
            )}
            <button
              disabled={!walk.prev}
              onClick={() => walk.prev && router.push(`/users/${walk.prev}`)}
              className="rounded-md border border-neutral-300 px-2 py-1 text-xs disabled:opacity-40 dark:border-neutral-700"
            >
              ← Prev unnamed
            </button>
            <button
              disabled={!walk.next}
              onClick={() => walk.next && router.push(`/users/${walk.next}`)}
              className="rounded-md border border-neutral-300 px-2 py-1 text-xs disabled:opacity-40 dark:border-neutral-700"
            >
              Next unnamed →
            </button>
            </>
          )}
        </div>
      </div>

      <header className="mb-5">
        <h1 className="text-2xl font-semibold tracking-tight">
          {detail.name || <span className="text-neutral-400">Unnamed user</span>}
        </h1>
        <p className="mt-1 text-sm text-neutral-500">
          User ID {detail.user_id} · uid {detail.uid} · {roleLabel(detail.role)}
          {detail.on_device === 0 && ' · no longer on the device'}
        </p>
      </header>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="First seen" value={fmt(detail.first_seen)} hint="earliest punch" />
        <Stat label="Last seen" value={fmt(detail.last_seen)} hint="most recent punch" />
        <Stat
          label="Punches"
          value={detail.punches.toLocaleString()}
          hint={`over ${detail.activeDays.toLocaleString()} days`}
        />
        <Stat
          label="Span"
          value={tenureDays > 400 ? `${(tenureDays / 365).toFixed(1)} yr` : `${tenureDays} days`}
          hint="first to last punch"
        />
      </div>

      <div className="mb-5 grid gap-4 lg:grid-cols-2">
        <Neighbours neighbours={detail.neighbours} />
        <Companions companions={detail.companions} />
      </div>

      <section className="mb-5 rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
        <h3 className="mb-3 font-semibold">Punch times across their history</h3>
        <PunchScatter points={detail.points} unreliableFrom={detail.unreliableFrom} />
      </section>

      <section className="mb-5 rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
        <h3 className="mb-3 font-semibold">Attendance calendar</h3>
        <CalendarHeatmap byDay={detail.byDay} />
      </section>

      <div className="mb-5 grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
          <h3 className="mb-2 font-semibold">By day of week</h3>
          <BarProfile
            values={[1, 2, 3, 4, 5, 6, 0].map((d) => detail.byWeekday[d])}
            labels={[1, 2, 3, 4, 5, 6, 0].map((d) => WEEKDAYS[d])}
            caption="Weekend bars are lighter — a busy weekend suggests security, cleaning or shift work."
            highlightWeekend
          />
        </section>
        <section className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
          <h3 className="mb-2 font-semibold">By hour of day</h3>
          <BarProfile
            values={detail.byHour}
            labels={HOURS}
            caption="Recent hours are shifted by the clock drift — compare shapes, not absolute times."
          />
        </section>
      </div>

      <section className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
        <h3 className="mb-3 font-semibold">Name this user</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-500">Full name (this app only)</label>
            <input
              className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:focus:border-neutral-400"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Jane Example"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-500">
              On the scanner ({NAME_MAX} chars max)
            </label>
            <input
              className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 font-mono text-sm outline-none focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:focus:border-neutral-400"
              value={override || deviceName}
              onChange={(e) => setOverride(e.target.value.slice(0, NAME_MAX))}
              maxLength={NAME_MAX}
              disabled={!push}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-neutral-500">Note (optional)</label>
            <input
              className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:focus:border-neutral-400"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Department, team, how you identified them…"
            />
          </div>
        </div>

        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={push} onChange={(e) => setPush(e.target.checked)} />
          Write the short name to the scanner
        </label>

        {saved && <p className="mt-3 text-sm text-emerald-700 dark:text-emerald-400">{saved}</p>}

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            onClick={() => save(false)}
            disabled={saving}
            className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-neutral-900"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
          {walk?.next && (
            <button
              onClick={() => save(true)}
              disabled={saving}
              className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium disabled:opacity-50 dark:border-neutral-700"
            >
              Save and next unnamed →
            </button>
          )}
        </div>
      </section>
    </div>
  )
}