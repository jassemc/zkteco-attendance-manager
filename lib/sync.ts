import { db, MAX_CORRECTABLE_DRIFT_SECONDS, meta } from './db'
import { CLOCK_TOLERANCE_SECONDS, fetchAll } from './zk'

export type SyncResult = {
  users: number
  newUsers: number
  removedUsers: number
  orphansRemoved: number
  purgedUsers: number
  punches: number
  newPunches: number
  correctedPunches: number
  deviceLogCount: number | null
  driftSeconds: number | null
  clockSet: boolean
  clockError: string | null
  driftTooLarge: boolean
  ms: number
}

/**
 * Pull everything from the device into SQLite, correcting the device clock as we
 * go.
 *
 * Timestamps come from the scanner's own clock, which loses time during power
 * cuts, so records written while it was behind are stamped early. Two things
 * keep that manageable:
 *
 *  - The clock is reset on every sync, so the error can only ever be what
 *    accumulates between two syncs rather than growing without bound.
 *  - device_time (raw) and drift_seconds are both stored, so any record can be
 *    reinterpreted later without re-reading the device.
 *
 * Correction is applied only to records written since the previous sync, where
 * the error is bounded by the drift measured now. Older records keep a NULL
 * drift: their true error depends on outages we have no record of, and applying
 * today's drift to them would corrupt timestamps that are currently fine.
 */
export async function syncFromDevice(): Promise<SyncResult> {
  const started = Date.now()
  const { info, users, attendances, deviceTime, deviceTimeAfter, driftSeconds, clockSet, clockError } = await fetchAll({
    autoSetClock: true,
  })
  const now = new Date().toISOString()

  const upsertUser = db.prepare(`
    INSERT INTO users (uid, user_id, device_name, full_name, role, note, on_device, first_synced, updated_at)
    VALUES (@uid, @user_id, @device_name, '', @role, '', 1, @now, @now)
    ON CONFLICT(uid) DO UPDATE SET
      user_id     = excluded.user_id,
      device_name = excluded.device_name,
      role        = excluded.role,
      on_device   = 1,
      updated_at  = @now
  `)

  // Counted as "uids we had never seen", not as a row-count delta — a delta goes
  // negative when stale rows are purged in the same sync, which reads as nonsense.
  const known = new Set(
    (db.prepare('SELECT uid FROM users').all() as { uid: number }[]).map((r) => r.uid),
  )
  const newUsers = users.filter((u) => !known.has(u.uid)).length
  let purged = 0
  db.transaction(() => {
    // Clear first, then let the upsert re-flag whoever the device still lists,
    // so anyone it has dropped is left marked rather than silently persisting.
    db.prepare('UPDATE users SET on_device = 0').run()
    for (const u of users) {
      upsertUser.run({ uid: u.uid, user_id: u.userId, device_name: u.name, role: u.role, now })
    }
    // Rows the device dropped that hold nothing worth keeping — no name typed
    // here, no note, no attendance — are junk from a bad read, so remove them.
    // Anything with real content stays, flagged, so no human work is ever lost.
    purged = db
      .prepare(
        `DELETE FROM users
         WHERE on_device = 0 AND TRIM(full_name) = '' AND TRIM(note) = ''
           AND uid NOT IN (SELECT DISTINCT uid FROM attendance)`,
      )
      .run().changes
  })()
  const removed = (db.prepare('SELECT COUNT(*) c FROM users WHERE on_device = 0').get() as { c: number }).c

  // The device clock reading at the end of the previous sync. Anything stamped
  // after it was written since then, so its error is at most the drift we just
  // measured. On the very first sync this is unset and nothing is corrected.
  const watermark = meta.get('last_sync_device_time')

  // Independent of the clock read's own checks: never shift a timestamp by more
  // than a week, whatever drift is reported. A corrupt reply once produced a
  // 26.7-year "drift" that moved real punches to 2053. A genuine outage longer
  // than this would make the correction meaningless anyway — the raw reading is
  // kept instead, and the sync says so.
  const driftTooLarge = driftSeconds !== null && Math.abs(driftSeconds) > MAX_CORRECTABLE_DRIFT_SECONDS
  const correctable =
    driftSeconds !== null &&
    Math.abs(driftSeconds) > CLOCK_TOLERANCE_SECONDS &&
    !driftTooLarge &&
    watermark !== null

  // status is refreshed from the device on every sync because it is the device's
  // to own: rows imported before the column existed defaulted to 0, a value the
  // device never actually emits (it uses 8, 16 and 232). record_time and
  // drift_seconds are ours and deliberately left alone.
  const insertAtt = db.prepare(
    `INSERT INTO attendance (uid, device_time, record_time, drift_seconds, status) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(uid, device_time) DO UPDATE SET status = excluded.status`,
  )
  const attBefore = (db.prepare('SELECT COUNT(*) c FROM attendance').get() as { c: number }).c
  let correctedPunches = 0

  db.transaction(() => {
    for (const a of attendances) {
      const t = new Date(a.recordTime)
      if (isNaN(t.getTime())) continue
      const deviceIso = t.toISOString()

      const isRecent = correctable && watermark !== null && deviceIso > watermark
      if (isRecent) {
        const corrected = new Date(t.getTime() + driftSeconds! * 1000).toISOString()
        insertAtt.run(a.deviceUserId, deviceIso, corrected, driftSeconds, a.status)
        correctedPunches++
      } else {
        insertAtt.run(a.deviceUserId, deviceIso, deviceIso, null, a.status)
      }
    }
  })()
  const attAfter = (db.prepare('SELECT COUNT(*) c FROM attendance').get() as { c: number }).c
  const newPunches = attAfter - attBefore

  // Self-heal: within the range the device still retains, the device is the
  // authority, so a cached row it does not have is spurious — from a bad read
  // before readAttendances validated its count. Only rows newer than the
  // device's oldest record are considered, so history kept after a device log
  // wipe is never touched. Safe because the read above is validated: an
  // unverified read throws rather than reaching here.
  let orphansRemoved = 0
  if (attendances.length) {
    const present = new Set(attendances.map((a) => `${a.deviceUserId}|${new Date(a.recordTime).toISOString()}`))
    const oldest = attendances.reduce((m, a) => (a.recordTime < m ? a.recordTime : m), attendances[0].recordTime)
    const candidates = db
      .prepare('SELECT uid, device_time FROM attendance WHERE device_time >= ?')
      .all(oldest) as { uid: number; device_time: string }[]
    const kill = db.prepare('DELETE FROM attendance WHERE uid = ? AND device_time = ?')
    db.transaction(() => {
      for (const c of candidates) {
        if (!present.has(`${c.uid}|${c.device_time}`)) orphansRemoved += kill.run(c.uid, c.device_time).changes
      }
    })()
  }

  meta.set('last_sync', now)
  if (info?.logCounts != null) meta.set('device_log_count', String(info.logCounts))
  if (deviceTimeAfter) {
    meta.set('device_time', deviceTimeAfter.toISOString())
    meta.set('device_drift_seconds', String(Math.round((Date.now() - deviceTimeAfter.getTime()) / 1000)))
    // Watermark for the next sync's "written since last time" test.
    meta.set('last_sync_device_time', deviceTimeAfter.toISOString())
  }

  db.prepare(
    `INSERT INTO sync_log (at, device_time, drift_seconds, clock_set, users, punches, new_punches)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(now, deviceTime?.toISOString() ?? null, driftSeconds, clockSet ? 1 : 0, users.length, attendances.length, newPunches)

  return {
    users: users.length,
    newUsers,
    removedUsers: removed,
    orphansRemoved,
    purgedUsers: purged,
    punches: attendances.length,
    newPunches,
    correctedPunches,
    deviceLogCount: info?.logCounts ?? null,
    driftSeconds,
    clockSet,
    clockError,
    driftTooLarge,
    ms: Date.now() - started,
  }
}
