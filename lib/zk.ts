/**
 * ZKTeco device client.
 *
 * Verified against a real device (firmware speaks UDP only —
 * TCP/4370 is refused, so every code path here is UDP).
 *
 * Two things this file exists to work around:
 *
 * 1. node-zklib has NO write support at all, and zkteco-js implements setUser
 *    only on its TCP transport. Neither can rename a user over UDP. So we send
 *    CMD_USER_WRQ ourselves through node-zklib's executeCmd.
 *
 * 2. This device uses the 28-byte user record (not the 72-byte one), so names
 *    are hard-capped at 8 ASCII characters. Layout, confirmed byte-for-byte:
 *      0-1  uid      (uint16 LE)
 *      2    role     (uint8)
 *      3-7  password (5 bytes)
 *      8-15 name     (8 bytes, NUL-padded)   <-- the only bytes we ever touch
 *      16-23 card / group / timezone
 *      24-27 userId  (uint32 LE)
 *
 * Renames patch ONLY bytes 8-15 of the record we read back, leaving every other
 * byte identical. That was verified: after write-then-restore the record was
 * byte-identical to the original.
 */
import ZKLib from 'node-zklib'
import { COMMANDS, REQUEST_DATA } from 'node-zklib/constants'

const REC_SIZE = 28
const NAME_OFF = 8
export const NAME_MAX = 8

/**
 * Attendance records are 8 bytes on this device:
 *   0-1 uid (uint16 LE) | 2-3 status/verify mode | 4-7 timestamp (uint32 LE)
 *
 * node-zklib reads the field offsets correctly but advances its loop by 16, so
 * it returns every OTHER record and silently discards half the log. Measured:
 * the raw payload is 320608 bytes = exactly 40076 x 8, matching the device's
 * own logCounts, while node-zklib reported 20038. So we parse it ourselves.
 */
const ATT_REC_SIZE = 8

export type ZkUser = {
  uid: number
  userId: number
  name: string
  role: number
}

export type ZkAttendance = {
  deviceUserId: number
  recordTime: string
  status: number
}

/**
 * ZK packs a timestamp into one uint32 as seconds, using fixed 31-day months and
 * 12-month years counted from 2000. The result is a wall-clock reading in the
 * DEVICE's local timezone, with no offset information attached.
 */
function decodeTime(t: number): Date {
  const second = t % 60
  t = (t - second) / 60
  const minute = t % 60
  t = (t - minute) / 60
  const hour = t % 24
  t = (t - hour) / 24
  const day = (t % 31) + 1
  t = (t - (day - 1)) / 31
  const month = t % 12
  const year = (t - month) / 12 + 2000
  return new Date(year, month, day, hour, minute, second)
}

function encodeTime(d: Date): number {
  return (
    ((((d.getFullYear() - 2000) * 12 + d.getMonth()) * 31 + d.getDate() - 1) * 24 + d.getHours()) * 60 * 60 +
    d.getMinutes() * 60 +
    d.getSeconds()
  )
}

export const DEVICE = {
  ip: process.env.ZK_IP ?? '',
  port: Number(process.env.ZK_PORT ?? 4370),
  timeout: Number(process.env.ZK_TIMEOUT ?? 10000),
  inport: Number(process.env.ZK_INPORT ?? 5200),
}

export const ROLES: Record<number, string> = {
  0: 'User',
  1: 'Enroller',
  2: 'Manager',
  3: 'Admin',
  14: 'Super Admin',
}

export const roleLabel = (r: number) => ROLES[r] ?? `Role ${r}`

function decode(rec: Buffer): ZkUser {
  return {
    uid: rec.readUIntLE(0, 2),
    role: rec.readUIntLE(2, 1),
    name: rec.subarray(NAME_OFF, NAME_OFF + NAME_MAX).toString('ascii').split('\0')[0].trim(),
    userId: rec.readUIntLE(24, 4),
  }
}

/**
 * The device accepts exactly one connection at a time, so every caller shares a
 * single in-flight operation. Without this, two browser tabs hitting sync would
 * make the device drop both.
 */
let chain: Promise<unknown> = Promise.resolve()

function withDevice<T>(fn: (zk: ZKLib) => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    if (!DEVICE.ip) throw new Error('ZK_IP is not set. Copy .env.example to .env.local and set the scanner address.')
    const zk = new ZKLib(DEVICE.ip, DEVICE.port, DEVICE.timeout, DEVICE.inport)
    await zk.createSocket()
    try {
      return await fn(zk)
    } finally {
      try {
        await zk.disconnect()
      } catch {
        // device sometimes never ACKs the disconnect; the socket still closes
      }
    }
  })
  chain = run.catch(() => {})
  return run
}

/**
 * Raw 28-byte user records, exactly as stored on the device.
 *
 * Validated rather than trusted: a truncated or corrupt UDP reply still slices
 * cleanly into 28-byte chunks, which is how 18 junk "users" (uids in the tens of
 * thousands, control-character names) once reached the database. A short read is
 * a failed sync, not a device with new users, so we throw instead of importing.
 */
async function readRawUsers(zk: ZKLib, expectedCount?: number): Promise<Buffer[]> {
  const res = await zk.zklibUdp.readWithBuffer(REQUEST_DATA.GET_USERS)
  await zk.zklibUdp.freeData()
  const payload: Buffer = res.data.subarray(4)

  if (payload.length % REC_SIZE !== 0) {
    throw new Error(
      `User payload is ${payload.length} bytes, not a multiple of ${REC_SIZE} — the read was truncated or corrupt.`,
    )
  }

  // Deduplicated by uid for the same reason as attendance: a re-sent chunk would
  // otherwise fail the count check on an otherwise healthy read.
  const byUid = new Map<number, Buffer>()
  for (let off = 0; off + REC_SIZE <= payload.length; off += REC_SIZE) {
    const rec = Buffer.from(payload.subarray(off, off + REC_SIZE))
    const uid = rec.readUIntLE(0, 2)
    if (!byUid.has(uid)) byUid.set(uid, rec)
  }
  const recs = [...byUid.values()]

  if (expectedCount != null && recs.length !== expectedCount) {
    throw new Error(`Device reports ${expectedCount} users but the payload holds ${recs.length} — refusing to import.`)
  }

  return recs
}

export async function fetchUsers(): Promise<ZkUser[]> {
  return withDevice(async (zk) => (await readRawUsers(zk)).map(decode))
}

/**
 * Punches can land while the (slow) log read is in flight, so the parsed count is
 * allowed to run slightly ahead of the logCounts read moments earlier.
 */
const ATT_COUNT_SLACK = 50

/**
 * Parses the attendance payload with the correct 8-byte stride, and checks the
 * count against the device's own logCounts.
 *
 * That check matters: one read returned 40,418 records while the device reported
 * 40,290, and the ~128 extras looked entirely plausible — real-looking uids,
 * timestamps spread across years. Six reached the database before this existed.
 */
async function readAttendances(zk: ZKLib, expectedCount?: number): Promise<ZkAttendance[]> {
  const res = await zk.zklibUdp.readWithBuffer(REQUEST_DATA.GET_ATTENDANCE_LOGS)
  await zk.zklibUdp.freeData()
  const payload: Buffer = res.data.subarray(4)

  if (payload.length % ATT_REC_SIZE !== 0) {
    throw new Error(
      `Attendance payload is ${payload.length} bytes, not a multiple of ${ATT_REC_SIZE} — the read was truncated or corrupt.`,
    )
  }

  // Deduplicate before counting. This link drops and re-sends UDP chunks, so a
  // read often carries a whole chunk twice — observed as 40,419 records holding
  // only 40,292 distinct ones. Two punches by one person in the same second are
  // indistinguishable anyway, and the (uid, device_time) primary key collapses
  // them regardless, so nothing real is lost here.
  const seen = new Map<string, ZkAttendance>()
  for (let off = 0; off + ATT_REC_SIZE <= payload.length; off += ATT_REC_SIZE) {
    const rec = {
      deviceUserId: payload.readUInt16LE(off),
      status: payload.readUInt16LE(off + 2),
      recordTime: decodeTime(payload.readUInt32LE(off + 4)).toISOString(),
    }
    const key = `${rec.deviceUserId}|${rec.recordTime}`
    if (!seen.has(key)) seen.set(key, rec)
  }
  const out = [...seen.values()]

  // The count check survives dedupe and still catches the other failure mode:
  // a truncated read, seen once at 38,755 of 40,291. That one matters most —
  // the caller reconciles the cache against this list, so importing a short read
  // would delete thousands of valid rows as "not on the device".
  if (expectedCount != null && Math.abs(out.length - expectedCount) > ATT_COUNT_SLACK) {
    throw new Error(
      `Device reports ${expectedCount} attendance records but the payload holds ${out.length} distinct ones — refusing to import.`,
    )
  }

  return out
}

export async function fetchAttendances(): Promise<ZkAttendance[]> {
  return withDevice(readAttendances)
}

/**
 * A single clock reading, structurally validated.
 *
 * The clock reply is corruptible just like the bulk reads. One sync decoded it
 * as 1999-12-31 — which is simply `decodeTime(0)`, an empty payload — and the
 * resulting 26.7-year "drift" was applied to real punches, shifting them to
 * 2053. A zero timestamp is never a real reading, so it is rejected here rather
 * than passed on as a date.
 */
async function readTime(zk: ZKLib): Promise<Date> {
  const reply = await zk.executeCmd(COMMANDS.CMD_GET_TIME, '')
  if (!reply || reply.length < 12) {
    throw new Error(`Clock reply was ${reply ? reply.length : 0} bytes, expected at least 12`)
  }
  const raw = reply.readUInt32LE(8)
  if (raw === 0) throw new Error('Clock reply was empty (timestamp 0)')

  const when = decodeTime(raw)
  const year = when.getFullYear()
  if (year < 2015 || year > 2100) {
    throw new Error(`Clock decoded to ${when.toISOString()}, outside any plausible range`)
  }
  return when
}

export type ClockReading = { time: Date; driftSeconds: number }

/**
 * A clock reading trustworthy enough to act on.
 *
 * A small drift is taken at face value. A large one is confirmed by reading
 * again and requiring the two drifts to agree: corruption does not reproduce,
 * whereas a genuinely wrong clock reads the same twice. This is what separates
 * "the device really did lose a day to a power cut" from a mangled packet —
 * a distinction that previously did not exist, and cost 18 records.
 */
async function readTimeConfirmed(zk: ZKLib): Promise<ClockReading> {
  const driftOf = (d: Date) => Math.round((Date.now() - d.getTime()) / 1000)

  const first = await readTime(zk)
  const firstDrift = driftOf(first)
  if (Math.abs(firstDrift) <= CLOCK_TOLERANCE_SECONDS) return { time: first, driftSeconds: firstDrift }

  const second = await readTime(zk)
  const secondDrift = driftOf(second)
  if (Math.abs(firstDrift - secondDrift) > 5) {
    throw new Error(
      `Clock readings disagree (${firstDrift}s then ${secondDrift}s) — treating as a corrupt reply, not a real drift.`,
    )
  }
  return { time: second, driftSeconds: secondDrift }
}

async function writeTime(zk: ZKLib, when: Date): Promise<Date> {
  const buf = Buffer.alloc(4)
  buf.writeUInt32LE(encodeTime(when), 0)
  await zk.executeCmd(COMMANDS.CMD_SET_TIME, buf)
  return readTime(zk) // read back rather than assume it took
}

/** The device's own clock reading. Drift here corrupts every punch it records. */
export async function getDeviceTime(): Promise<Date> {
  return withDevice(readTime)
}

/** Sets the device clock to this server's current local time. */
export async function setDeviceTime(): Promise<Date> {
  return withDevice((zk) => writeTime(zk, new Date()))
}

export async function fetchInfo(): Promise<{
  userCounts: number
  logCounts: number
  logCapacity: number
}> {
  return withDevice((zk) => zk.getInfo())
}

/** Drift below this is normal for these devices and not worth a write. */
export const CLOCK_TOLERANCE_SECONDS = 60

/**
 * Users + attendance + clock in one connection, so a sync only connects once.
 *
 * With autoSetClock the clock is corrected BEFORE the (slow) log read, so a
 * punch made during the sync is already stamped correctly. Correcting at every
 * sync is what bounds future error: a power cut can only corrupt punches made
 * between the cut and the next sync, instead of the deficit growing forever.
 */
export async function fetchAll({ autoSetClock = false } = {}) {
  return withDevice(async (zk) => {
    const info = await zk.getInfo().catch(() => null)

    // An unconfirmed reading yields no drift at all rather than a number the
    // caller might act on. Nothing downstream corrects a timestamp, and the
    // clock is left alone, until a reading can be trusted — the next sync
    // usually gets a clean one.
    let clockError: string | null = null
    const reading = await readTimeConfirmed(zk).catch((err: unknown) => {
      clockError = err instanceof Error ? err.message : String(err)
      return null
    })
    const deviceTime = reading?.time ?? null
    const driftSeconds = reading?.driftSeconds ?? null

    let clockSet = false
    let deviceTimeAfter = deviceTime
    if (autoSetClock && driftSeconds !== null && Math.abs(driftSeconds) > CLOCK_TOLERANCE_SECONDS) {
      try {
        deviceTimeAfter = await writeTime(zk, new Date())
        clockSet = true
      } catch (err) {
        // A failed clock write must not abort the sync — the punches still
        // matter — but it must not be silent either: the drift is real and
        // uncorrected, and the operator needs to know.
        clockError = err instanceof Error ? err.message : String(err)
      }
    }

    const users = (await readRawUsers(zk, info?.userCounts)).map(decode)
    const attendances = await readAttendances(zk, info?.logCounts)
    return {
      info,
      users,
      attendances,
      deviceTime,
      deviceTimeAfter,
      driftSeconds,
      clockSet,
      clockError: clockError as string | null,
    }
  })
}

export function sanitizeDeviceName(name: string): string {
  // The record field is 8 bytes of ASCII. Anything else would write mojibake
  // onto the device display, so strip to printable ASCII and hard-truncate.
  // The trailing trim matters: truncation can land on a space ("Mohamed Ali" ->
  // "Mohamed "), and the device stores that NUL-padded, so it reads back
  // trimmed. Without trimming here the read-back verification would compare
  // "Mohamed" against "Mohamed " and wrongly report a failed write.
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // é -> e, so accents survive as letters
    .replace(/[^\x20-\x7E]/g, '')
    .trim()
    .slice(0, NAME_MAX)
    .trim()
}

/**
 * Rename a user on the device, patching only the 8 name bytes of their existing
 * record. Returns the name as the device actually stored it (read back to
 * confirm, never assumed).
 */
export async function writeUserName(uid: number, name: string): Promise<ZkUser> {
  const deviceName = sanitizeDeviceName(name)

  return withDevice(async (zk) => {
    const recs = await readRawUsers(zk)
    const original = recs.find((r) => decode(r).uid === uid)
    if (!original) throw new Error(`User uid=${uid} not found on device`)

    const patched = Buffer.from(original)
    patched.fill(0, NAME_OFF, NAME_OFF + NAME_MAX)
    patched.write(deviceName, NAME_OFF, NAME_MAX, 'ascii')

    // Suspend the device so nobody punches mid-write.
    await zk.disableDevice()
    try {
      await zk.executeCmd(COMMANDS.CMD_USER_WRQ, patched)
      try {
        await zk.executeCmd(COMMANDS.CMD_REFRESHDATA, '')
      } catch {
        // some firmwares don't ACK refresh; the write itself already landed
      }
    } finally {
      await zk.enableDevice()
    }

    const after = (await readRawUsers(zk)).map(decode).find((u) => u.uid === uid)
    if (!after) throw new Error(`User uid=${uid} vanished after write`)
    if (after.name !== deviceName) {
      throw new Error(`Device rejected the name (wanted "${deviceName}", device has "${after.name}")`)
    }
    return after
  })
}
