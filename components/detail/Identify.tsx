'use client'

import Link from 'next/link'
import type { Companion, Neighbour } from '@/lib/detail'

const day = (s: string | null) => (s ? new Date(s).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) : '—')

const mins = (s: number) => (s < 60 ? `${s}s` : `${Math.round(s / 60)} min`)

/**
 * Enrollment neighbours.
 *
 * uid is handed out in enrollment order — first-punch dates rise monotonically
 * with it — so whoever sits either side of an unnamed user was enrolled within
 * days of them. Naming them is usually a matter of asking who joined alongside
 * the known name above or below.
 */
export function Neighbours({ neighbours }: { neighbours: Neighbour[] }) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
      <h3 className="font-semibold">Enrolled around the same time</h3>
      <p className="mt-0.5 mb-3 text-sm text-neutral-500">
        Users are numbered in the order they were enrolled, so these people joined within days. If one of them has a
        name, ask who started alongside them.
      </p>
      <ul className="space-y-1">
        {neighbours.map((n) => (
          <li
            key={n.uid}
            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${
              n.isTarget
                ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                : 'hover:bg-neutral-50 dark:hover:bg-neutral-800'
            }`}
          >
            <span className="w-14 shrink-0 tabular-nums opacity-70">#{n.user_id}</span>
            <span className="flex-1 font-medium">
              {n.isTarget ? (
                n.name || 'this user'
              ) : n.name ? (
                <Link href={`/users/${n.uid}`} className="underline-offset-2 hover:underline">
                  {n.name}
                </Link>
              ) : (
                <Link href={`/users/${n.uid}`} className="text-neutral-400 underline-offset-2 hover:underline">
                  (no name)
                </Link>
              )}
            </span>
            <span className={`shrink-0 text-xs ${n.isTarget ? 'opacity-80' : 'text-neutral-500'}`}>
              first seen {day(n.first_seen)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * People who punch at nearly the same moment — carpools, spouses, same team.
 *
 * Matched on the raw device clock, so the drift that corrupts absolute times
 * cannot touch it: both users' punches shifted by exactly the same amount, which
 * leaves their spacing intact.
 */
export function Companions({ companions }: { companions: Companion[] }) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
      <h3 className="font-semibold">Usually arrives with</h3>
      <p className="mt-0.5 mb-3 text-sm text-neutral-500">
        Punches within 3 minutes of this user&apos;s. Unaffected by the clock drift, since both people&apos;s times
        shifted equally.
      </p>
      {companions.length === 0 ? (
        <p className="py-4 text-center text-sm text-neutral-500">Nobody consistently punches alongside this user.</p>
      ) : (
        <ul className="space-y-1">
          {companions.map((c) => (
            <li key={c.uid} className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-neutral-50 dark:hover:bg-neutral-800">
              <span className="w-14 shrink-0 tabular-nums text-neutral-500">#{c.user_id}</span>
              <Link href={`/users/${c.uid}`} className="flex-1 font-medium underline-offset-2 hover:underline">
                {c.name || <span className="text-neutral-400">(no name)</span>}
              </Link>
              <span className="shrink-0 text-xs text-neutral-500">
                {c.shared}× · {Math.round(c.shareOfMine * 100)}% of this user&apos;s punches · typically{' '}
                {mins(c.medianOffsetSeconds)} apart
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}