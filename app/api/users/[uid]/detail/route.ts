import { NextResponse } from 'next/server'
import { getUserDetail, unnamedUids } from '@/lib/detail'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(_req: Request, ctx: { params: Promise<{ uid: string }> }) {
  const uid = Number((await ctx.params).uid)
  const detail = getUserDetail(uid)
  if (!detail) return NextResponse.json({ ok: false, error: 'Unknown user' }, { status: 404 })

  // The unnamed list travels with the payload so the page can offer prev/next
  // through exactly the users still needing a name.
  const unnamed = unnamedUids()
  const i = unnamed.indexOf(uid)
  return NextResponse.json({
    ok: true,
    detail,
    walk: {
      unnamedCount: unnamed.length,
      position: i >= 0 ? i + 1 : null,
      prev: i > 0 ? unnamed[i - 1] : null,
      next: i >= 0 && i < unnamed.length - 1 ? unnamed[i + 1] : (i === -1 ? (unnamed[0] ?? null) : null),
    },
  })
}