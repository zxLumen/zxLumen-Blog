import path from 'node:path'
import Database from 'better-sqlite3'
import { bjDay } from '../time.js'
import type {
  SiteHostVisitorDaily,
  SiteHostVisitorRow,
  SiteHostVisitorsDetail,
  SiteHostVisitorStat,
  SiteVisitorsOverview,
} from '../schema.js'

function dbPath(): string {
  if (process.env.SITE_VISITORS_DB) return process.env.SITE_VISITORS_DB
  return path.join(path.dirname(process.env.DB_PATH || '/data/zx.db'), 'site_visitors.db')
}

const p2 = (n: number) => String(n).padStart(2, '0')

/** epoch 秒(UTC)→ 北京时间 MM-DD HH:mm */
function fmtTs(ts: number): string {
  if (!ts) return '—'
  const d = new Date((ts + 8 * 3600) * 1000)
  return `${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`
}

function openReadonly(): Database.Database | null {
  try {
    return new Database(dbPath(), { readonly: true, fileMustExist: true, timeout: 5000 })
  } catch {
    return null
  }
}

const GOOD = 'v.pv > 0 AND v.asset_reqs > 0 AND v.scan_reqs = 0'

export function getSiteVisitorsOverview(): SiteVisitorsOverview {
  const db = openReadonly()
  if (!db) return { ok: false, range: null, updatedAt: '', hosts: [] }
  try {
    const today = bjDay()
    const rng = db
      .prepare(`SELECT MIN(v.first_ts) AS f, MAX(v.last_ts) AS l FROM visitors v WHERE ${GOOD}`)
      .get() as { f: number | null; l: number | null }
    const todayRows = db
      .prepare(
        `SELECT d.host AS host, SUM(d.pv) AS pv, COUNT(DISTINCT d.vid) AS uv
           FROM visitor_days d
           JOIN visitors v ON v.host = d.host AND v.vid = d.vid
          WHERE d.day = ? AND ${GOOD}
          GROUP BY d.host`,
      )
      .all(today) as { host: string; pv: number; uv: number }[]
    const todayMap = new Map(todayRows.map((r) => [r.host, r]))

    const rows = db
      .prepare(
        `SELECT h.host AS host, h.requests AS requests, h.first_ts AS first_ts, h.last_req_ts AS last_req_ts,
          (SELECT COUNT(*) FROM visitors v
            WHERE v.host = h.host AND ${GOOD}) AS uv,
          (SELECT COALESCE(SUM(v.pv), 0) FROM visitors v
            WHERE v.host = h.host AND ${GOOD}) AS pv,
          (SELECT COALESCE(MAX(v.last_ts), 0) FROM visitors v
            WHERE v.host = h.host AND ${GOOD}) AS last_active,
          (SELECT COUNT(*) FROM (
              SELECT d.vid FROM visitor_days d
                JOIN visitors v ON v.host = d.host AND v.vid = d.vid
               WHERE d.host = h.host AND ${GOOD}
               GROUP BY d.vid HAVING COUNT(DISTINCT d.day) >= 2)) AS returning_uv
         FROM hosts h`,
      )
      .all() as {
      host: string
      requests: number
      first_ts: number
      last_req_ts: number
      uv: number
      pv: number
      last_active: number
      returning_uv: number
    }[]

    const hosts: SiteHostVisitorStat[] = rows
      .map((r) => {
        const t = todayMap.get(r.host)
        return {
          host: r.host,
          pv: Number(r.pv) || 0,
          uv: Number(r.uv) || 0,
          requests: Number(r.requests) || 0,
          todayPv: Number(t?.pv) || 0,
          todayUv: Number(t?.uv) || 0,
          returningUv: Number(r.returning_uv) || 0,
          firstSeen: fmtTs(Number(r.first_ts) || 0),
          lastSeen: fmtTs(Number(r.last_active || r.last_req_ts) || 0),
        }
      })
      .sort((a, b) => b.pv - a.pv || b.requests - a.requests || a.host.localeCompare(b.host))

    const mr = db.prepare(`SELECT v FROM meta WHERE k = 'last_run'`).get() as
      | { v: string }
      | undefined
    const updatedAt = fmtTs(Number(mr?.v) || 0)
    return {
      ok: true,
      range: rng.f && rng.l ? { firstSeen: fmtTs(rng.f), lastSeen: fmtTs(rng.l) } : null,
      updatedAt,
      hosts,
    }
  } finally {
    db.close()
  }
}

export function getSiteHostVisitors(host: string): SiteHostVisitorsDetail | null {
  const db = openReadonly()
  if (!db) return null
  try {
    const h = db
      .prepare(
        `SELECT h.host AS host, h.requests AS requests,
          (SELECT COUNT(*) FROM visitors v WHERE v.host = h.host AND ${GOOD}) AS uv,
          (SELECT COALESCE(SUM(v.pv), 0) FROM visitors v WHERE v.host = h.host AND ${GOOD}) AS pv
         FROM hosts h WHERE h.host = ?`,
      )
      .get(host) as { host: string; requests: number; uv: number; pv: number } | undefined
    if (!h) return null

    const since = bjDay(Date.now() - 29 * 86400 * 1000)
    const dailyRows = db
      .prepare(
        `SELECT d.day AS day, SUM(d.pv) AS pv, COUNT(DISTINCT d.vid) AS uv
           FROM visitor_days d
           JOIN visitors v ON v.host = d.host AND v.vid = d.vid
          WHERE d.host = ? AND d.day >= ? AND ${GOOD}
          GROUP BY d.day ORDER BY d.day`,
      )
      .all(host, since) as SiteHostVisitorDaily[]

    const vrows = db
      .prepare(
        `SELECT v.vid AS vid, v.ip AS ip, v.ua AS ua, v.device AS device, v.pv AS pv,
                v.first_ts AS first_ts, v.last_ts AS last_ts,
                (SELECT COUNT(DISTINCT d.day) FROM visitor_days d
                  WHERE d.host = v.host AND d.vid = v.vid) AS days
           FROM visitors v
          WHERE v.host = ? AND ${GOOD}
          ORDER BY v.last_ts DESC LIMIT 500`,
      )
      .all(host) as {
      vid: string
      ip: string
      ua: string
      device: string
      pv: number
      first_ts: number
      last_ts: number
      days: number
    }[]

    const pageRows = db
      .prepare(
        `SELECT p.vid AS vid, p.path AS path, p.pv AS pv
           FROM visitor_pages p
           JOIN visitors v ON v.host = p.host AND v.vid = p.vid
          WHERE p.host = ? AND ${GOOD}
          ORDER BY p.vid, p.pv DESC`,
      )
      .all(host) as { vid: string; path: string; pv: number }[]
    const pagesByVid = new Map<string, { path: string; pv: number }[]>()
    for (const p of pageRows) {
      const arr = pagesByVid.get(p.vid) ?? []
      if (arr.length < 6) arr.push({ path: p.path, pv: p.pv })
      pagesByVid.set(p.vid, arr)
    }

    const visitors: SiteHostVisitorRow[] = vrows.map((r) => ({
      vid: r.vid,
      ip: r.ip,
      ua: r.ua,
      device: r.device,
      pv: r.pv,
      days: r.days,
      returning: r.days >= 2,
      firstSeen: fmtTs(r.first_ts),
      lastSeen: fmtTs(r.last_ts),
      topPages: pagesByVid.get(r.vid) ?? [],
    }))

    return {
      host: h.host,
      pv: Number(h.pv) || 0,
      uv: Number(h.uv) || 0,
      requests: Number(h.requests) || 0,
      daily: dailyRows.map((d) => ({ day: d.day, pv: Number(d.pv), uv: Number(d.uv) })),
      visitors,
      total: Number(h.uv) || 0,
    }
  } finally {
    db.close()
  }
}
