import { NextResponse } from 'next/server'
import { syncFromDevice } from '@/lib/sync'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// A full pull is ~20k records over UDP; the default 15s serverless cap is not enough.
export const maxDuration = 300

export async function POST() {
  try {
    return NextResponse.json({ ok: true, ...(await syncFromDevice()) })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return NextResponse.json({ ok: false, error: message }, { status: 502 })
  }
}
