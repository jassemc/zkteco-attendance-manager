'use client'

import { useEffect, useState } from 'react'
import { NAME_MAX, roleLabel, toDeviceName, type UserRow } from '@/lib/types'

const field =
  'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm outline-none transition focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:focus:border-neutral-400'

export default function EditUserDialog({
  user,
  onClose,
  onSaved,
}: {
  user: UserRow
  onClose: () => void
  onSaved: (message: string, kind: 'ok' | 'err') => void
}) {
  const [fullName, setFullName] = useState(user.full_name || user.device_name)
  const [note, setNote] = useState(user.note)
  const [push, setPush] = useState(true)
  // Blank means "derive it from the full name"; typing here overrides that.
  const [override, setOverride] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const deviceName = toDeviceName(override || fullName)
  const willTruncate = !override && toDeviceName(fullName) !== fullName.trim()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !saving && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, saving])

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/users/${user.uid}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, note, deviceName: override || undefined, pushToDevice: push }),
      })
      const json = await res.json()
      if (json.deviceError) {
        // Saved locally but the device write failed — keep the dialog open so the
        // user can retry the push rather than silently believing it landed.
        setError(`Saved locally, but the device write failed: ${json.deviceError}`)
        setSaving(false)
        return
      }
      onSaved(
        json.pushed
          ? `Saved “${fullName}” and wrote “${json.user.device_name}” to the device.`
          : `Saved “${fullName}” locally (device not updated).`,
        'ok',
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-5 shadow-xl dark:border-neutral-800 dark:bg-neutral-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4">
          <h2 className="text-lg font-semibold">Edit user</h2>
          <p className="mt-0.5 text-sm text-neutral-500">
            User ID {user.user_id} · uid {user.uid} · {roleLabel(user.role)} · {user.punches.toLocaleString()} punches
          </p>
        </div>

        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-500">Full name (this app only)</label>
            <input
              autoFocus
              className={field}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Jane Example"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-500">
              Name on the scanner ({NAME_MAX} characters max)
            </label>
            <input
              className={`${field} font-mono`}
              value={override || deviceName}
              onChange={(e) => setOverride(e.target.value.slice(0, NAME_MAX))}
              maxLength={NAME_MAX}
              disabled={!push}
            />
            <p className="mt-1 text-xs text-neutral-500">
              {willTruncate ? (
                <span className="text-amber-600 dark:text-amber-400">
                  Your device stores names in 8 ASCII characters, so this is shortened to “{deviceName}”. Edit it above if
                  you want a different abbreviation.
                </span>
              ) : (
                <>This is what appears on the scanner and in ZKTeco&apos;s own software.</>
              )}
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-500">Note (optional)</label>
            <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Department, team…" />
          </div>

          <label className="flex items-start gap-2 rounded-lg bg-neutral-50 p-3 text-sm dark:bg-neutral-800/50">
            <input type="checkbox" className="mt-0.5" checked={push} onChange={(e) => setPush(e.target.checked)} />
            <span>
              <span className="font-medium">Write the name to the scanner</span>
              <span className="mt-0.5 block text-xs text-neutral-500">
                Only the name field of this user&apos;s record is changed; fingerprints and all other fields are left
                untouched. The write is read back and verified.
              </span>
            </span>
          </label>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
              {error}
            </div>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={onClose}
            disabled={saving}
            className="rounded-lg px-4 py-2 text-sm font-medium text-neutral-600 transition hover:bg-neutral-100 disabled:opacity-50 dark:text-neutral-400 dark:hover:bg-neutral-800"
          >
            Cancel
          </button>
          <button
            onClick={save}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-neutral-700 disabled:opacity-50 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
          >
            {saving && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}
