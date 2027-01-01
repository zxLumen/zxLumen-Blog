import { getSiteHostVisitors, getSiteVisitorsOverview } from '@zx/shared/server'
import { isAdmin } from '@/lib/auth'

export const dynamic = 'force-dynamic'

/** 全站域名访客(Caddy 访问日志聚合):无 host = 概览,?host= = 该域名访客明细 */
export async function GET(req: Request) {
  if (!(await isAdmin())) return Response.json({ error: 'unauthorized' }, { status: 401 })
  const host = new URL(req.url).searchParams.get('host')?.trim().toLowerCase() || ''
  if (host) {
    const detail = getSiteHostVisitors(host)
    if (!detail) return Response.json({ ok: false, error: 'not found' }, { status: 404 })
    const res = Response.json({ ok: true, detail })
    res.headers.set('Cache-Control', 'no-store')
    return res
  }
  const res = Response.json(getSiteVisitorsOverview())
  res.headers.set('Cache-Control', 'no-store')
  return res
}
