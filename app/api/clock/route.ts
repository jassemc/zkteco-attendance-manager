import { NextResponse } from 'next/server'
import { meta } from '@/lib/db'
import { getDeviceTime, setDeviceTime } from '@/lib/zk'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const record = (deviceTime: Date) => {
  const driftSeconds = Math.round((Date.now() - deviceTime.getTime()) / 1000)
  meta.set('device_time', deviceTime.toISOString())
  meta.set('device_drift_seconds', String(driftSeconds))
  return { deviceTime: deviceTime.toISOString(), serverTime: new Date().toISOString(), driftSeconds }
}

export async function GET() {
  try {
    return NextResponse.json({ ok: true, ...record(await getDeviceTime()) })
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 502 })
  }
}

/** Sets the device clock to this server's time. Only affects future punches. */
export async function POST() {
  try {
    return NextResponse.json({ ok: true, ...record(await setDeviceTime()) })
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 502 })
  }
}
