import { db } from './db'

export type Neighbour = {
  uid: number
  user_id: number
  name: string
  first_seen: string | null
  punches: number
  isTarget: boolean
}

export type Companion = {
  uid: number
  user_id: number
  name: string
  shared: number
  /** Share of THIS user's punches that had the companion nearby. */
  shareOfMine: number
  medianOffsetSeconds: number
}

export type Punch = { t: string; status: number; corrected: boolean }

export type DayCount = { day: string; n: number }

export type UserDetail = {
  uid: number
  user_id: number
  name: string
  device_name: string
  full_name: string
  note: string
  role: number
  on_device: number
  first_seen: string | null
  last_seen: string | null
  punches: number
  activeDays: number
  neighbours: Neighbour[]
  companions: Companion[]
  byDay: DayCount[]
  byWeekday: number[]
  byHour: number[]
  points: Punch[]
  /** Punches whose timestamp predates the clock fix and so may be shifted. */
  unreliableFrom: string
}

const displayName = (r: { full_name: string; device_name: string }) =>
  (r.full_name || '').trim() || (r.device_name || '').trim()

/**
 * Clock drift makes absolute times unreliable from roughly 2024 on (see README).
 * Anything at or after this is drawn as "shifted" in the UI rather than silently
 * presented as accurate.
 */
export const UNRELIABLE_FROM = '2024-01-01T00:00:00.000Z'

const WINDOW_SECONDS = 180
const MIN_SHARED = 3

/**
 * People who punch within a few minutes of this user — carpools, spouses, the
 * same team.
 *
 * Matched on device_time (the raw device reading) rather than record_time:
 * clock drift shifts both people's punches by exactly the same amount, so their
 * relative spacing survives intact. That makes this the one identification
 * signal the drift cannot corrupt.
 *
 * Done here rather than in SQL because SQLite's DATETIME() renders
 * `2025-03-26 06:54:35` while device_time is stored as
 * `2025-03-26T06:57:35.000Z`; a BETWEEN across those two formats compares
 * mismatched strings and silently matches a window hours wide.
 */
function findCompanions(uid: number) {
  const all = db.prepare('SELECT uid, device_time FROM attendance ORDER BY device_time').all() as {
    uid: number
    device_time: string
  }[]
  const times = all.map((r) => new Date(r.device_time).getTime())
  const mineIdx: number[] = []
  all.forEach((r, i) => r.uid === uid && mineIdx.push(i))
  if (!mineIdx.length) return []

  const offsets = new Map<number, number[]>()
  const win = WINDOW_SECONDS * 1000
  for (const i of mineIdx) {
    const t = times[i]
    for (let j = i - 1; j >= 0 && t - times[j] <= win; j--) {
      if (all[j].uid !== uid) (offsets.get(all[j].uid) ?? offsets.set(all[j].uid, []).get(all[j].uid)!).push(t - times[j])
    }
    for (let j = i + 1; j < times.length && times[j] - t <= win; j++) {
      if (all[j].uid !== uid) (offsets.get(all[j].uid) ?? offsets.set(all[j].uid, []).get(all[j].uid)!).push(times[j] - t)
    }
  }

  const names = new Map(
    (db.prepare('SELECT uid, user_id, device_name, full_name FROM users').all() as {
      uid: number
      user_id: number
      device_name: string
      full_name: string
    }[]).map((u) => [u.uid, u]),
  )

  return [...offsets.entries()]
    .filter(([, list]) => list.length >= MIN_SHARED)
    .map(([cuid, list]) => {
      const sorted = list.map(Math.abs).sort((a, b) => a - b)
      const u = names.get(cuid)
      return {
        uid: cuid,
        user_id: u?.user_id ?? cuid,
        device_name: u?.device_name ?? '',
        full_name: u?.full_name ?? '',
        shared: list.length,
        offset_seconds: Math.round(sorted[Math.floor(sorted.length / 2)] / 1000),
      }
    })
    .sort((a, b) => b.shared - a.shared)
    .slice(0, 8)
}

export function getUserDetail(uid: number): UserDetail | null {
  const u = db
    .prepare('SELECT uid, user_id, device_name, full_name, note, role, on_device FROM users WHERE uid = ?')
    .get(uid) as
    | {
        uid: number
        user_id: number
        device_name: string
        full_name: string
        note: string
        role: number
        on_device: number
      }
    | undefined
  if (!u) return null

  const agg = db
    .prepare(
      `SELECT MIN(record_time) first_seen, MAX(record_time) last_seen, COUNT(*) punches,
              COUNT(DISTINCT DATE(record_time)) active_days
       FROM attendance WHERE uid = ?`,
    )
    .get(uid) as { first_seen: string | null; last_seen: string | null; punches: number; active_days: number }

  // Enrollment neighbours. uid is handed out in enrollment order — verified
  // against first-punch dates, which increase monotonically with uid — so the
  // people on either side joined at nearly the same time. This is usually the
  // fastest way to put a name to an unnamed user.
  const neighbours = db
    .prepare(
      `SELECT u.uid, u.user_id, u.device_name, u.full_name,
              (SELECT MIN(record_time) FROM attendance a WHERE a.uid = u.uid) first_seen,
              (SELECT COUNT(*) FROM attendance a WHERE a.uid = u.uid) punches
       FROM users u
       WHERE u.uid BETWEEN ? AND ? AND u.on_device = 1
       ORDER BY u.uid`,
    )
    .all(uid - 3, uid + 3) as (Omit<Neighbour, 'name' | 'isTarget'> & { device_name: string; full_name: string })[]

  const companions = findCompanions(uid)

  const byDay = db
    .prepare("SELECT DATE(record_time) day, COUNT(*) n FROM attendance WHERE uid = ? GROUP BY day ORDER BY day")
    .all(uid) as DayCount[]

  const byWeekday = Array<number>(7).fill(0)
  ;(
    db
      .prepare(
        "SELECT CAST(STRFTIME('%w', record_time) AS INTEGER) w, COUNT(*) n FROM attendance WHERE uid = ? GROUP BY w",
      )
      .all(uid) as { w: number; n: number }[]
  ).forEach((r) => (byWeekday[r.w] = r.n))

  const byHour = Array<number>(24).fill(0)
  ;(
    db
      .prepare(
        "SELECT CAST(STRFTIME('%H', record_time) AS INTEGER) h, COUNT(*) n FROM attendance WHERE uid = ? GROUP BY h",
      )
      .all(uid) as { h: number; n: number }[]
  ).forEach((r) => (byHour[r.h] = r.n))

  const points = (
    db
      .prepare('SELECT record_time t, status, drift_seconds FROM attendance WHERE uid = ? ORDER BY record_time')
      .all(uid) as { t: string; status: number; drift_seconds: number | null }[]
  ).map((p) => ({ t: p.t, status: p.status, corrected: p.drift_seconds !== null }))

  return {
    uid: u.uid,
    user_id: u.user_id,
    name: displayName(u),
    device_name: u.device_name,
    full_name: u.full_name,
    note: u.note,
    role: u.role,
    on_device: u.on_device,
    first_seen: agg.first_seen,
    last_seen: agg.last_seen,
    punches: agg.punches,
    activeDays: agg.active_days,
    neighbours: neighbours.map((n) => ({
      uid: n.uid,
      user_id: n.user_id,
      name: displayName(n),
      first_seen: n.first_seen,
      punches: n.punches,
      isTarget: n.uid === uid,
    })),
    companions: companions.map((c) => ({
      uid: c.uid,
      user_id: c.user_id,
      name: displayName(c),
      shared: c.shared,
      shareOfMine: agg.punches ? c.shared / agg.punches : 0,
      medianOffsetSeconds: c.offset_seconds,
    })),
    byDay,
    byWeekday,
    byHour,
    points,
    unreliableFrom: UNRELIABLE_FROM,
  }
}

/** uids of users with no name, for walking through them one at a time. */
export function unnamedUids(): number[] {
  return (
    db
      .prepare(
        `SELECT uid FROM users
         WHERE on_device = 1 AND TRIM(full_name) = '' AND TRIM(device_name) = ''
         ORDER BY uid`,
      )
      .all() as { uid: number }[]
  ).map((r) => r.uid)
}