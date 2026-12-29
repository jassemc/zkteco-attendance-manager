import { NextRequest, NextResponse } from 'next/server'
import { queryUsers, stats, type UserFilters } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams
  const filters: UserFilters = {
    q: p.get('q') ?? undefined,
    from: p.get('from') ?? undefined,
    to: p.get('to') ?? undefined,
    role: p.get('role') ?? undefined,
    named: (p.get('named') as UserFilters['named']) ?? undefined,
    activity: (p.get('activity') as UserFilters['activity']) ?? undefined,
    sort: p.get('sort') ?? undefined,
    dir: (p.get('dir') as 'asc' | 'desc') ?? undefined,
  }
  return NextResponse.json({ users: queryUsers(filters), stats: stats() })
}
