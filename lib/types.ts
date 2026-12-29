export type UserRow = {
  uid: number
  user_id: number
  device_name: string
  full_name: string
  role: number
  note: string
  on_device: number
  first_synced: string
  updated_at: string
  first_seen: string | null
  last_seen: string | null
  punches: number
}

export type Stats = {
  total: number
  named: number
  unnamed: number
  removed: number
  punches: number
  from: string | null
  to: string | null
  lastSync: string | null
  deviceLogCount: string | null
  deviceTime: string | null
  driftSeconds: number | null
}

export const ROLES: Record<number, string> = {
  0: 'User',
  1: 'Enroller',
  2: 'Manager',
  3: 'Admin',
  14: 'Super Admin',
}

export const roleLabel = (r: number) => ROLES[r] ?? `Role ${r}`

/** Mirrors sanitizeDeviceName in lib/zk.ts so the dialog can preview the result. */
export const NAME_MAX = 8
export const toDeviceName = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7E]/g, '')
    .trim()
    .slice(0, NAME_MAX)
    .trim()
