import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'

const DB_DIR = path.join(process.cwd(), 'data')
const DB_PATH = path.join(DB_DIR, 'zk.db')

/**
 * No timestamp is ever shifted by more than this, whatever drift is reported.
 * Lives here rather than with the sync so the repair below and the sync that
 * applies corrections cannot disagree about the limit.
 */
export const MAX_CORRECTABLE_DRIFT_SECONDS = 7 * 24 * 60 * 60

function init() {
  fs.mkdirSync(DB_DIR, { recursive: true })
  const db = new Database(DB_PATH)
  db.pragma('journal_mode = WAL')
  // Next builds and runs route handlers in several worker processes; without a
  // wait, two of them touching the file at once fails outright with SQLITE_BUSY.
  db.pragma('busy_timeout = 5000')

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      uid          INTEGER PRIMARY KEY,
      user_id      INTEGER NOT NULL,
      device_name  TEXT NOT NULL DEFAULT '',
      -- Full name lives only here: the device caps names at 8 ASCII chars, so
      -- this is where the real, readable name is kept.
      full_name    TEXT NOT NULL DEFAULT '',
      role         INTEGER NOT NULL DEFAULT 0,
      note         TEXT NOT NULL DEFAULT '',
      -- 0 once the device stops listing this uid. Kept rather than deleted so a
      -- name typed here survives someone being removed from the scanner.
      on_device    INTEGER NOT NULL DEFAULT 1,
      first_synced TEXT NOT NULL,
      updated_at   TEXT NOT NULL
    );

    -- device_time is what the scanner reported, kept verbatim and used as the
    -- key: it is the only immutable identity a record has. record_time is the
    -- best-known real time, which is device_time plus the drift measured at
    -- import when that drift could be bounded (drift_seconds NOT NULL), and
    -- identical to device_time otherwise.
    CREATE TABLE IF NOT EXISTS attendance (
      uid           INTEGER NOT NULL,
      device_time   TEXT NOT NULL,
      record_time   TEXT NOT NULL,
      drift_seconds INTEGER,
      status        INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (uid, device_time)
    );
    CREATE INDEX IF NOT EXISTS idx_att_time ON attendance(record_time);
    CREATE INDEX IF NOT EXISTS idx_att_uid  ON attendance(uid);

    -- One row per sync: what the clock read, how far off it was, and whether we
    -- corrected it. This is the audit trail for reinterpreting timestamps later.
    CREATE TABLE IF NOT EXISTS sync_log (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      at             TEXT NOT NULL,
      device_time    TEXT,
      drift_seconds  INTEGER,
      clock_set      INTEGER NOT NULL DEFAULT 0,
      users          INTEGER NOT NULL DEFAULT 0,
      punches        INTEGER NOT NULL DEFAULT 0,
      new_punches    INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS meta (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    -- Every rename is recorded so a bad edit can always be traced and undone.
    CREATE TABLE IF NOT EXISTS audit (
      id       INTEGER PRIMARY KEY AUTOINCREMENT,
      uid      INTEGER NOT NULL,
      field    TEXT NOT NULL,
      old_value TEXT NOT NULL,
      new_value TEXT NOT NULL,
      pushed_to_device INTEGER NOT NULL DEFAULT 0,
      at       TEXT NOT NULL
    );
  `)

  const cols = () => db.prepare('PRAGMA table_info(attendance)').all() as { name: string }[]
  const userCols = () => db.prepare('PRAGMA table_info(users)').all() as { name: string }[]

  // Cache created before the status column existed.
  if (!cols().some((c) => c.name === 'status')) {
    db.exec('ALTER TABLE attendance ADD COLUMN status INTEGER NOT NULL DEFAULT 0')
  }

  if (!userCols().some((c) => c.name === 'on_device')) {
    db.exec('ALTER TABLE users ADD COLUMN on_device INTEGER NOT NULL DEFAULT 1')
  }

  // Cache created when record_time WAS the raw device reading and doubled as the
  // primary key. Rebuild with device_time as the key, carrying the old values
  // across unchanged. drift_seconds stays NULL for them: their true error is the
  // outage time accumulated before each was written, which was never recorded
  // and cannot be recovered — NULL states that honestly rather than guessing.
  if (!cols().some((c) => c.name === 'device_time')) {
    db.exec(`
      BEGIN;
      CREATE TABLE attendance_migrated (
        uid           INTEGER NOT NULL,
        device_time   TEXT NOT NULL,
        record_time   TEXT NOT NULL,
        drift_seconds INTEGER,
        status        INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (uid, device_time)
      );
      INSERT OR IGNORE INTO attendance_migrated (uid, device_time, record_time, drift_seconds, status)
        SELECT uid, record_time, record_time, NULL, status FROM attendance;
      DROP TABLE attendance;
      ALTER TABLE attendance_migrated RENAME TO attendance;
      CREATE INDEX IF NOT EXISTS idx_att_time ON attendance(record_time);
      CREATE INDEX IF NOT EXISTS idx_att_uid  ON attendance(uid);
      COMMIT;
    `)
  }

  // Repair. A corrupt clock reply once decoded as 1999 — it was really an empty
  // payload — and the resulting 26.7-year "drift" was applied to 18 real
  // punches, moving them to 2053. No genuine clock drift is that large, so any
  // correction beyond the limit is restored to the device's own raw reading.
  // This is exactly why device_time is stored: the damage is undoable.
  const repaired = db
    .prepare(
      `UPDATE attendance SET record_time = device_time, drift_seconds = NULL
       WHERE drift_seconds IS NOT NULL AND ABS(drift_seconds) > ?`,
    )
    .run(MAX_CORRECTABLE_DRIFT_SECONDS).changes
  if (repaired > 0) {
    console.warn(`[zk] restored ${repaired} attendance row(s) shifted by an implausible clock drift`)
  }

  return db
}

// Next's dev server re-evaluates modules on hot reload; without the global we'd
// leak a file handle per reload.
const g = globalThis as unknown as { __zkdb?: Database.Database }

function getDb(): Database.Database {
  return g.__zkdb ?? (g.__zkdb = init())
}

// Opened lazily on first use rather than at module scope: `next build` imports
// every route in parallel workers, and eagerly opening the file there fails the
// build with SQLITE_BUSY before a single request is ever served.
export const db = new Proxy({} as Database.Database, {
  get: (_t, prop) => {
    const real = getDb() as unknown as Record<string | symbol, unknown>
    const value = real[prop]
    return typeof value === 'function' ? value.bind(real) : value
  },
})

export const meta = {
  get(key: string): string | null {
    const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined
    return row?.value ?? null
  },
  set(key: string, value: string) {
    db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
      key,
      value,
    )
  },
}

export type UserRow = {
  uid: number
  user_id: number
  device_name: string
  full_name: string
  role: number
  note: string
  first_synced: string
  updated_at: string
  first_seen: string | null
  last_seen: string | null
  punches: number
}

export type UserFilters = {
  q?: string
  from?: string
  to?: string
  role?: string
  named?: 'named' | 'unnamed' | ''
  activity?: 'active' | 'inactive' | ''
  presence?: 'present' | 'removed' | 'all' | ''
  sort?: string
  dir?: 'asc' | 'desc'
}

/**
 * Users joined with their attendance summary.
 *
 * `from`/`to` scope the attendance stats to the window, so "last seen" and
 * "punches" reflect the selected period rather than all time. With
 * activity=active the window also filters which users are returned at all.
 */
export function queryUsers(f: UserFilters): UserRow[] {
  const params: Record<string, unknown> = {}
  const attWhere: string[] = []

  if (f.from) {
    attWhere.push('record_time >= :from')
    params.from = `${f.from}T00:00:00.000Z`
  }
  if (f.to) {
    attWhere.push('record_time <= :to')
    params.to = `${f.to}T23:59:59.999Z`
  }
  const attFilter = attWhere.length ? `WHERE ${attWhere.join(' AND ')}` : ''

  const where: string[] = []
  // Users the device no longer lists are hidden unless asked for, so a stale or
  // junk row can never quietly inflate the counts.
  if (f.presence === 'removed') where.push('u.on_device = 0')
  else if (f.presence !== 'all') where.push('u.on_device = 1')
  if (f.q) {
    where.push('(u.full_name LIKE :q OR u.device_name LIKE :q OR CAST(u.user_id AS TEXT) LIKE :q OR u.note LIKE :q)')
    params.q = `%${f.q}%`
  }
  if (f.role !== undefined && f.role !== '') {
    where.push('u.role = :role')
    params.role = Number(f.role)
  }
  if (f.named === 'named') where.push("(TRIM(u.full_name) <> '' OR TRIM(u.device_name) <> '')")
  if (f.named === 'unnamed') where.push("(TRIM(u.full_name) = '' AND TRIM(u.device_name) = '')")
  if (f.activity === 'active') where.push('a.punches > 0')
  if (f.activity === 'inactive') where.push('COALESCE(a.punches, 0) = 0')

  const sortable: Record<string, string> = {
    user_id: 'u.user_id',
    name: "CASE WHEN TRIM(u.full_name) <> '' THEN u.full_name ELSE u.device_name END",
    role: 'u.role',
    first_seen: 'a.first_seen',
    last_seen: 'a.last_seen',
    punches: 'COALESCE(a.punches, 0)',
  }
  const orderCol = sortable[f.sort ?? ''] ?? 'u.user_id'
  const dir = f.dir === 'desc' ? 'DESC' : 'ASC'
  // NULL last_seen (never punched) should sink to the bottom either way.
  const nullsLast = orderCol.startsWith('a.') ? `${orderCol} IS NULL, ` : ''

  return db
    .prepare(
      `SELECT u.*, a.first_seen, a.last_seen, COALESCE(a.punches, 0) AS punches
       FROM users u
       LEFT JOIN (
         SELECT uid, MIN(record_time) AS first_seen, MAX(record_time) AS last_seen, COUNT(*) AS punches
         FROM attendance ${attFilter} GROUP BY uid
       ) a ON a.uid = u.uid
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY ${nullsLast}${orderCol} ${dir}`,
    )
    .all(params) as UserRow[]
}

export function getUser(uid: number): UserRow | undefined {
  return queryUsers({}).find((u) => u.uid === uid)
}

export function stats() {
  const total = (db.prepare('SELECT COUNT(*) c FROM users WHERE on_device = 1').get() as { c: number }).c
  const unnamed = (
    db
      .prepare("SELECT COUNT(*) c FROM users WHERE on_device = 1 AND TRIM(full_name) = '' AND TRIM(device_name) = ''")
      .get() as { c: number }
  ).c
  const removed = (db.prepare('SELECT COUNT(*) c FROM users WHERE on_device = 0').get() as { c: number }).c
  const punches = (db.prepare('SELECT COUNT(*) c FROM attendance').get() as { c: number }).c
  const range = db.prepare('SELECT MIN(record_time) lo, MAX(record_time) hi FROM attendance').get() as {
    lo: string | null
    hi: string | null
  }
  return {
    total,
    unnamed,
    named: total - unnamed,
    removed,
    punches,
    from: range.lo,
    to: range.hi,
    lastSync: meta.get('last_sync'),
    deviceLogCount: meta.get('device_log_count'),
    deviceTime: meta.get('device_time'),
    driftSeconds: meta.get('device_drift_seconds') ? Number(meta.get('device_drift_seconds')) : null,
  }
}

export function recordAudit(
  uid: number,
  field: string,
  oldValue: string,
  newValue: string,
  pushedToDevice: boolean,
) {
  db.prepare(
    'INSERT INTO audit (uid, field, old_value, new_value, pushed_to_device, at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(uid, field, oldValue, newValue, pushedToDevice ? 1 : 0, new Date().toISOString())
}
