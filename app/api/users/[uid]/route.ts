import { NextRequest, NextResponse } from 'next/server'
import { db, getUser, recordAudit } from '@/lib/db'
import { sanitizeDeviceName, writeUserName } from '@/lib/zk'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ uid: string }> }) {
  const uid = Number((await ctx.params).uid)
  const existing = getUser(uid)
  if (!existing) return NextResponse.json({ ok: false, error: 'Unknown user' }, { status: 404 })

  const body = (await req.json()) as {
    fullName?: string
    note?: string
    deviceName?: string
    pushToDevice?: boolean
  }

  const fullName = (body.fullName ?? existing.full_name).trim()
  const note = (body.note ?? existing.note).trim()
  // What lands on the device: an explicit override if given, else the full name
  // squeezed into the 8 ASCII bytes the record allows.
  const wanted = sanitizeDeviceName(body.deviceName?.trim() || fullName)

  let deviceName = existing.device_name
  let pushed = false
  let deviceError: string | null = null

  if (body.pushToDevice) {
    try {
      const written = await writeUserName(uid, wanted)
      deviceName = written.name
      pushed = true
    } catch (err) {
      // The local edit is still worth keeping even if the device is unreachable,
      // so we save it and report the failure rather than losing the user's typing.
      deviceError = err instanceof Error ? err.message : String(err)
    }
  }

  db.prepare('UPDATE users SET full_name = ?, note = ?, device_name = ?, updated_at = ? WHERE uid = ?').run(
    fullName,
    note,
    deviceName,
    new Date().toISOString(),
    uid,
  )

  if (fullName !== existing.full_name) recordAudit(uid, 'full_name', existing.full_name, fullName, pushed)
  if (deviceName !== existing.device_name) recordAudit(uid, 'device_name', existing.device_name, deviceName, pushed)

  return NextResponse.json({
    ok: !deviceError,
    user: getUser(uid),
    pushed,
    deviceError,
  })
}
