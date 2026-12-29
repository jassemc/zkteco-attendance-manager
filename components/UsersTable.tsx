'use client'

import Link from 'next/link'
import { roleLabel, type UserRow } from '@/lib/types'

const COLS: { key: string; label: string; align?: string }[] = [
  { key: 'user_id', label: 'User ID' },
  { key: 'name', label: 'Name' },
  { key: 'role', label: 'Role' },
  { key: 'first_seen', label: 'First seen' },
  { key: 'last_seen', label: 'Last attendance' },
  { key: 'punches', label: 'Punches', align: 'text-right' },
]

function fmt(s: string | null) {
  if (!s) return null
  const d = new Date(s)
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function since(s: string | null) {
  if (!s) return null
  const days = Math.floor((Date.now() - new Date(s).getTime()) / 86400000)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 30) return `${days}d ago`
  if (days < 365) return `${Math.floor(days / 30)}mo ago`
  return `${Math.floor(days / 365)}y ago`
}

export default function UsersTable({
  users,
  loading,
  sort,
  dir,
  onSort,
  onEdit,
  dateScoped,
}: {
  users: UserRow[]
  loading: boolean
  sort: string
  dir: 'asc' | 'desc'
  onSort: (col: string) => void
  onEdit: (u: UserRow) => void
  dateScoped: boolean
}) {
  if (!loading && users.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-neutral-300 py-16 text-center dark:border-neutral-700">
        <p className="font-medium">No users match these filters</p>
        <p className="mt-1 text-sm text-neutral-500">
          If the list is empty entirely, press <span className="font-medium">Sync from device</span> first.
        </p>
      </div>
    )
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-neutral-200 dark:border-neutral-800">
      <table className="w-full min-w-[820px] text-sm">
        <thead className="bg-neutral-50 text-left dark:bg-neutral-900">
          <tr>
            {COLS.map((c) => (
              <th key={c.key} className={`px-4 py-3 font-medium ${c.align ?? ''}`}>
                <button
                  onClick={() => onSort(c.key)}
                  className="inline-flex items-center gap-1 text-neutral-600 transition hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
                >
                  {c.label}
                  <span className={sort === c.key ? 'opacity-100' : 'opacity-0'}>{dir === 'asc' ? '↑' : '↓'}</span>
                </button>
              </th>
            ))}
            <th className="px-4 py-3" />
          </tr>
        </thead>
        <tbody className={loading ? 'opacity-50 transition-opacity' : 'transition-opacity'}>
          {users.map((u) => {
            const display = u.full_name.trim() || u.device_name.trim()
            return (
              <tr
                key={u.uid}
                className="border-t border-neutral-200 hover:bg-neutral-50 dark:border-neutral-800 dark:hover:bg-neutral-900/60"
              >
                <td className="px-4 py-3 tabular-nums text-neutral-500">{u.user_id}</td>
                <td className="px-4 py-3">
                  {display ? (
                    <div>
                      <span className="font-medium">{display}</span>
                      {/* Surface the device's 8-char version when it differs, so it's
                          clear what actually shows on the scanner. */}
                      {u.full_name.trim() && u.device_name.trim() && u.full_name.trim() !== u.device_name.trim() && (
                        <span className="ml-2 rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-xs text-neutral-500 dark:bg-neutral-800">
                          {u.device_name}
                        </span>
                      )}
                      {u.note && <div className="text-xs text-neutral-500">{u.note}</div>}
                    </div>
                  ) : (
                    <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                      no name
                    </span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded px-2 py-0.5 text-xs font-medium ${
                      u.role === 0
                        ? 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400'
                        : 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                    }`}
                  >
                    {roleLabel(u.role)}
                  </span>
                </td>
                <td className="px-4 py-3 text-neutral-600 dark:text-neutral-400">
                  {fmt(u.first_seen) ?? <span className="text-neutral-400">never</span>}
                </td>
                <td className="px-4 py-3 text-neutral-600 dark:text-neutral-400">
                  {u.last_seen ? (
                    <div>
                      {fmt(u.last_seen)}
                      <div className="text-xs text-neutral-400">{since(u.last_seen)}</div>
                    </div>
                  ) : (
                    <span className="text-neutral-400">never</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{u.punches.toLocaleString()}</td>
                <td className="px-4 py-3 text-right">
                  <div className="flex justify-end gap-1">
                    <Link
                      href={`/users/${u.uid}`}
                      className="rounded-md border border-neutral-300 px-3 py-1 text-xs font-medium transition hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                    >
                      Details
                    </Link>
                    <button
                      onClick={() => onEdit(u)}
                      className="rounded-md border border-neutral-300 px-3 py-1 text-xs font-medium transition hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                    >
                      Edit
                    </button>
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {dateScoped && (
        <p className="border-t border-neutral-200 px-4 py-2 text-xs text-neutral-500 dark:border-neutral-800">
          First seen, last attendance and punch counts are scoped to the selected date range.
        </p>
      )}
    </div>
  )
}
