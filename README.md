# ZKTeco user manager

Next.js app to browse, filter and rename the users stored on a ZKTeco fingerprint
scanner.

```bash
npm install
cp .env.example .env.local   # then set ZK_IP to the scanner's address
npm run dev          # http://localhost:3000
```

Press **Sync from device** once on first run — the table reads from a local
SQLite cache, not from the device.

## What this device actually supports

Everything below was verified against the real hardware, not assumed from docs.

**The device speaks UDP only.** TCP/4370 is refused (so is every other TCP port,
while ping and UDP work — the link forwards UDP but blocks TCP). Every code path
here is UDP.

**No library can rename a user over UDP.** `node-zklib` has no write support at
all, and `zkteco-js` implements `setUser` only on its TCP transport. So
[lib/zk.ts](lib/zk.ts) sends `CMD_USER_WRQ` directly through `node-zklib`'s
`executeCmd`.

**Names are capped at 8 ASCII characters.** This device uses the 28-byte user
record, whose name field is 8 bytes:

| bytes | field |
| --- | --- |
| 0–1 | uid (uint16 LE) |
| 2 | role |
| 3–7 | password |
| 8–15 | **name (8 bytes, NUL-padded)** |
| 16–23 | card / group / timezone |
| 24–27 | userId (uint32 LE) |

That is why the existing names are all 8 characters (e.g. `Jane Exa`).
The app therefore stores **two** names: the full readable name in SQLite
(unlimited) and the 8-character version written to the scanner. The edit dialog
derives the short one automatically and lets you override the abbreviation.

**There is no registration date in the protocol.** The user record has no
enrolment timestamp. The "First seen" column is derived from each user's earliest
attendance punch, so it is blank for anyone who has never clocked in.

**`node-zklib` silently discards half the attendance log.** Records are 8 bytes:

| bytes | field |
| --- | --- |
| 0–1 | uid (uint16 LE) |
| 2–3 | status / verify mode |
| 4–7 | timestamp (uint32 LE) |

The library reads those offsets correctly but advances its loop by **16**, so it
returns every *other* punch. Measured on this device: the raw payload is 320,608
bytes = exactly `40076 × 8`, matching the device's own `logCounts`, while
`node-zklib` returned 20,038. [lib/zk.ts](lib/zk.ts) parses the payload itself
with the correct stride.

## Timestamps come from the device's clock

Punches are stamped with the scanner's own wall clock, and the protocol carries
no timezone. **This device was found running 31.4 hours slow**, so a punch made
at 22:22 on 3 Aug was stored by the device as 14:56 on 2 Aug.

The clock loses time during **power cuts** — the device stops counting while off,
so timestamps stay monotonic (there is no backward jump in the log) while the
deficit grows with every outage. The root cause is usually a dead CR2032 cell on
the mainboard; replacing it stops the accumulation at source.

The clock is set from **this server's** time, so the device inherits any error the
machine running the app has. Keep that host on NTP.

**Every sync resets the device clock** when drift exceeds 60s
(`CLOCK_TOLERANCE_SECONDS`), before the slow log read, so a punch made during the
sync is already stamped correctly. This bounds the error: a cut can only affect
punches made between the cut and the next sync, instead of accumulating forever.
The banner's manual button remains for fixing the clock without pulling logs.

Each attendance row stores both times:

| column | meaning |
| --- | --- |
| `device_time` | raw, exactly as the scanner reported it — **the primary key**, since it is the only immutable identity a record has |
| `record_time` | best-known real time |
| `drift_seconds` | drift measured at import, or `NULL` when the true error is unknown |

`sync_log` records the clock reading, drift and whether it was corrected for every
sync, so timestamps can be reinterpreted later without re-reading the device.

Correction is applied **only** to records written since the previous sync, where
the error is bounded by the drift just measured. Everything older keeps
`drift_seconds = NULL` — see below.

### The clock reply is corruptible too

The same UDP corruption that affects bulk reads hits the clock reply, and a bad
reading is far more dangerous than a bad log read because its error gets written
into timestamps. Two real incidents:

- A reply decoded as **1999-12-31** — that is just `decodeTime(0)`, an empty
  payload. The resulting 26.7-year "drift" was applied to 18 punches, moving them
  to **2053**.
- A reply decoded as **109 days off, three seconds after** one that read 8
  minutes off. A clock cannot move 109 days in three seconds.

Three independent defences, because any one of them can be fooled:

1. **Structural validation** — the reply must be at least 12 bytes, the timestamp
   must be non-zero, and the year must be plausible.
2. **Two-read confirmation** — a drift beyond the tolerance is re-read, and the
   two drifts must agree within 5s. Corruption does not reproduce; a genuinely
   wrong clock reads the same twice. This is what tells a real power-cut drift
   apart from a mangled packet.
3. **A hard 7-day bound** on any correction (`MAX_CORRECTABLE_DRIFT_SECONDS`),
   whatever drift is reported. A longer real outage would make the correction
   meaningless anyway, so the raw reading is kept and the sync says so.

An unconfirmed reading produces **no drift value at all**, so nothing downstream
can act on it: the clock is left alone and no timestamp is touched until a
reading can be trusted. A clock problem is now reported in the sync result
(`clockError`) rather than silently swallowed — the earlier code caught the
failed clock write and carried on using the bogus drift.

`lib/db.ts` also repairs on open: any stored correction beyond the bound is
restored to the device's raw `device_time`. That is precisely why the raw
reading is stored — the 2053 damage was fully undoable.

### Which historical timestamps can be trusted

Applying the current drift to all history would corrupt records that are
currently fine, so the app never does it. Two independent signals date the damage:

| year | earliest-decile hour | Sunday share | verdict |
| --- | --- | --- | --- |
| 2018–2022 | 8.6–9.3 | 2.5–4.7% | dates and times ≈ correct |
| 2023 | 8.53 | 6.1% | starting to slip |
| 2024 | 2.70 | 8.3% | clearly wrong |
| 2025 | 1.37 | 12.4% | badly wrong |
| 2026 | 2.55 | 15.8% | badly wrong |

Through 2022 the morning arrival peak sits at ~8:30–9:00 and Sunday is nearly
empty — a clean Mon–Fri week. By 2026 punches are spread evenly across all seven
days: **the weekend has disappeared from the data.** A constant offset cannot do
that (it would shift the pattern, not flatten it) — only an offset that changed
repeatedly *within* the year, i.e. a series of power cuts. So for 2025–2026 both
the time and the calendar date are wrong, by an amount that varies per record.

Per-record correction of that history is impossible: each record's true error is
the outage time accumulated before it was written, which was never recorded
anywhere. **Treat pre-2023 data as reliable and 2024-onward as unreliable for
payroll or disputes.**

Note: server and device are both `Africa/Tunis` here. Decoding builds a local
`Date`, so running this app on a machine in a different timezone from the scanner
shifts every timestamp by the difference.

## How renaming stays safe

- A rename reads the user's existing 28-byte record and patches **only** bytes
  8–15. Every other byte — password, card, group, fingerprint references — is
  written back unchanged.
- The device is suspended (`disableDevice`) during the write and re-enabled after.
- The record is read back afterwards and the name compared; a mismatch is
  reported as an error rather than assumed to have worked.
- Every change is written to an `audit` table with the old and new value.
- All 149 raw records were saved as hex in the local, gitignored `backups/` folder
  before any write. This was used to confirm the device was byte-identical
  afterwards.

## Light / dark

One switch, in the header of both pages. It shows the mode it will switch you
**to** — a moon while light, a sun while dark.

Until it is first clicked there is no stored choice and no `data-theme`
attribute, so the app **follows the OS**, exactly as it did before the switch
existed. The first click makes the choice explicit and it sticks.

Three pieces have to agree, all keyed off a `data-theme` attribute on `<html>`:

- Tailwind's `dark:` variant is redefined in [app/globals.css](app/globals.css)
  so it fires on either `prefers-color-scheme: dark` **or** `[data-theme="dark"]`.
  The media-query arm is guarded with `:not([data-theme="light"])` so an explicit
  light choice beats an OS set to dark.
- `--background` / `--foreground` and the `.viz` chart tokens repeat that same
  three-way pattern.
- An inline script in the root layout stamps the attribute **during HTML
  parsing**, before first paint, so there is no flash of the wrong theme. `<html>`
  carries `suppressHydrationWarning` because that script mutates it before React
  hydrates. Per Next's
  [preventing-flash guide](node_modules/next/dist/docs/01-app/02-guides/preventing-flash-before-hydration.md).

Which icon shows is decided in **CSS**, from the same attribute — not from React
state. The server cannot know what is in `localStorage`, so holding it in state
would mean either a hydration mismatch or a visible flicker on every load. Both
icons sit in the DOM and one is `display:none`, which also keeps the hidden
label from being announced by screen readers. The explicit `[data-theme]` rules
are written **after** the media-query ones: they carry the same specificity, so
source order is what lets a light choice win on an OS set to dark.

The switch also re-applies the attribute in `useLayoutEffect`, because React's
dev-only Strict Mode remount resets `<html>` to the attributes it manages from
JSX and wipes what the script set.

## Identifying unnamed users

`/users/[uid]` exists to put a name to the users the scanner has no name for.
Ranked by how often they actually settle it:

**Enrollment neighbours.** `uid` is handed out in enrollment order — first-punch
dates rise monotonically with it — so the people on either side joined within
days. If one has a name, ask who started alongside them. This is usually faster
than any chart.

**Who they arrive with.** Punches within 3 minutes of theirs, ranked. Carpools,
spouses, same team. Matched on `device_time`, so **clock drift cannot corrupt
it**: both people's punches shifted by exactly the same amount, leaving their
spacing intact. The one identification signal the drift leaves alone.

**Punch scatter** (date × time of day), **calendar heatmap**, and weekday/hour
profiles. The scatter shades the drift-affected period, because vertical position
there is unreliable — compare shapes, not clock times. Absence is often the
giveaway: holidays, sick leave and a long mid-career gap all read as negative
space in the calendar.

"Next unnamed" walks the remaining users in order, so they can be worked through
in one sitting.

## Layout

| path | role |
| --- | --- |
| [lib/zk.ts](lib/zk.ts) | device I/O: record decoding, the UDP name write, connection serialisation |
| [lib/db.ts](lib/db.ts) | SQLite schema, filtering/sorting query, stats |
| [lib/sync.ts](lib/sync.ts) | pulls users + attendance into the cache |
| [app/api/sync/route.ts](app/api/sync/route.ts) | `POST` — full device pull |
| [app/api/users/route.ts](app/api/users/route.ts) | `GET` — filtered list |
| [app/api/users/[uid]/route.ts](app/api/users/[uid]/route.ts) | `PATCH` — rename, optionally pushing to the device |
| [app/api/clock/route.ts](app/api/clock/route.ts) | `GET` drift, `POST` set device clock to server time |
| [lib/detail.ts](lib/detail.ts) | per-user stats, enrollment neighbours, companion matching, chart aggregates |
| [app/users/[uid]/page.tsx](app/users/[uid]/page.tsx) | the identification page |

## Notes

- **One connection at a time.** The device drops concurrent sessions, so all
  device calls are serialised through a promise chain in `lib/zk.ts`. Closing
  ZKTeco's own desktop software before syncing avoids contention.
- **The cache outlives the device log.** Attendance is inserted with
  `INSERT OR IGNORE` on `(uid, record_time)`, so re-syncing is idempotent and
  history survives the device log being cleared (it holds ~100k records).
- **Reads are validated, not trusted.** This link drops and re-sends UDP chunks,
  and bulk reads fail intermittently in two ways — both observed repeatedly:
  - **A re-sent chunk**, giving 40,419 attendance records holding only 40,292
    distinct ones (128 extra = 1024 bytes = one chunk). Also how 18 junk "users"
    (uids in the tens of thousands, control-character names) once reached the
    database.
  - **A truncated read**, seen once at 38,755 of 40,291.

  So payloads are deduplicated first — by `(uid, device_time)` for attendance, by
  uid for users — then checked against the device's own `userCounts` /
  `logCounts`. Dedupe absorbs the harmless case; the count check rejects
  truncation, which is the dangerous one, since reconciliation would otherwise
  delete thousands of valid rows as "not on the device". A failed check aborts
  the sync rather than importing.
- **The cache reconciles itself.** After a validated read, any cached row the
  device doesn't have — within the range it still retains — is spurious and gets
  removed. Rows older than the device's oldest record are never touched, so
  history kept after a log wipe survives. This converges: a bad read leaves at
  most a record or two, and the next sync clears them.
- **Users the device drops are flagged, not deleted** (`on_device = 0`), so a name
  typed here survives someone being removed from the scanner. Rows with nothing
  worth keeping — no name, no note, no attendance — are purged instead.
- Device address is configurable via `ZK_IP`, `ZK_PORT`, `ZK_TIMEOUT`, `ZK_INPORT`.
- `data/` (the SQLite cache) and `backups/` are gitignored because they hold personal
  data. Deleting `data/` loses full names, notes and the audit log, so back up first.
- **There is no authentication.** Anyone who can reach the app can read attendance and
  change the scanner. Keep it on a trusted network until access control is added.
- **Back up with `VACUUM INTO`, never `cp`.** The database runs in WAL mode, so
  recent commits live in `zk.db-wal` — often megabytes of them — and copying
  `zk.db` alone silently produces a stale snapshot:

  ```bash
  node -e "new (require('better-sqlite3'))('data/zk.db',{readonly:true}).exec(\"VACUUM INTO 'backups/zk-$(date +%F).db'\")"
  ```
