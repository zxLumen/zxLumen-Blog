'use client'

import { useEffect, useMemo, useState } from 'react'
import type {
  SiteHostVisitorsDetail,
  SiteHostVisitorStat,
  SiteVisitorsOverview,
} from '../../schema.js'
import { fmtInt } from '../../format.js'
import { adminFetch } from './admin-fetch.js'

/** 全站域名访客:自动收录 Caddy 访问日志中出现的所有域名(含后续新增子域/新域名) */
export function SiteVisitorsPanel() {
  const [overview, setOverview] = useState<SiteVisitorsOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState('')
  const [detail, setDetail] = useState<SiteHostVisitorsDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const res = await adminFetch('/api/admin/site-visitors', { cache: 'no-store' })
        if (!res.ok) throw new Error(res.status === 401 ? '未登录' : `HTTP ${res.status}`)
        const data = (await res.json()) as SiteVisitorsOverview
        if (alive) setOverview(data)
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e))
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  async function pickHost(host: string) {
    if (selected === host) {
      setSelected('')
      setDetail(null)
      return
    }
    setSelected(host)
    setDetail(null)
    setDetailError('')
    setDetailLoading(true)
    try {
      const res = await adminFetch(`/api/admin/site-visitors?host=${encodeURIComponent(host)}`, {
        cache: 'no-store',
      })
      if (!res.ok) throw new Error(res.status === 404 ? '该域名暂无访客明细' : `HTTP ${res.status}`)
      const data = (await res.json()) as { ok: boolean; detail: SiteHostVisitorsDetail }
      setDetail(data.detail)
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : String(e))
    } finally {
      setDetailLoading(false)
    }
  }

  const hosts = useMemo(() => {
    const list = overview?.hosts ?? []
    const q = filter.trim().toLowerCase()
    if (!q) return list
    return list.filter((h) => h.host.toLowerCase().includes(q))
  }, [overview, filter])

  return (
    <div className="zx-panel">
      <h3>
        全站域名访客 <span>自动收录所有子域/新域名 · 点击域名展开访客明细</span>
      </h3>
      <p className="zx-muted zx-mono" style={{ fontSize: '0.68rem', margin: '0 0 0.7rem', lineHeight: 1.6 }}>
        口径:Caddy 访问日志聚合,GET HTML 页面浏览;独立访客 = IP+UA 指纹,且加载过静态资源、无扫描探测。
        新增子域/域名无需配置,日志出现即自动出现。
        {overview?.range ? ` 历史 ${overview.range.firstSeen} → ${overview.range.lastSeen}` : ''}
        {overview?.updatedAt ? ` · 采集于 ${overview.updatedAt}` : ''}
      </p>
      {loading ? (
        <div className="zx-c-empty">加载中…</div>
      ) : error ? (
        <div className="zx-c-empty">加载失败:{error}</div>
      ) : !overview?.ok || overview.hosts.length === 0 ? (
        <div className="zx-c-empty">暂无全站访客数据(等待采集器首次运行)</div>
      ) : (
        <>
          <div style={{ marginBottom: '0.6rem' }}>
            <input
              className="zx-input"
              style={{ maxWidth: '16rem', fontSize: '0.78rem' }}
              placeholder={`筛选域名(${overview.hosts.length} 个)`}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="zx-table">
              <thead>
                <tr>
                  <th>域名</th>
                  <th className="num">独立访客</th>
                  <th className="num">页面浏览</th>
                  <th className="num">今日访客</th>
                  <th className="num">今日浏览</th>
                  <th className="num">回头客</th>
                  <th>首次访问</th>
                  <th>最近访问</th>
                </tr>
              </thead>
              <tbody>
                {hosts.map((h) => (
                  <SiteHostRow key={h.host} h={h} open={selected === h.host} onPick={() => void pickHost(h.host)} />
                ))}
              </tbody>
            </table>
          </div>

          {selected ? (
            <div className="zx-panel" style={{ marginTop: '0.9rem', marginBottom: 0 }}>
              <h3>
                {selected} <span>访客明细</span>
              </h3>
              {detailLoading ? (
                <div className="zx-c-empty">加载中…</div>
              ) : detailError ? (
                <div className="zx-c-empty">{detailError}</div>
              ) : detail ? (
                <>
                  <div className="zx-visitor-meta zx-mono zx-muted" style={{ marginBottom: '0.5rem' }}>
                    <span>独立访客 {fmtInt(detail.uv)}</span>
                    <span>页面浏览 {fmtInt(detail.pv)}</span>
                    <span>总请求 {fmtInt(detail.requests)}</span>
                    <span>展示最近 {detail.visitors.length} / {detail.total} 位</span>
                  </div>
                  {detail.daily.length > 0 ? (
                    <div className="zx-mono zx-muted" style={{ fontSize: '0.68rem', marginBottom: '0.6rem' }}>
                      近 30 日:{detail.daily.slice(-14).map((d) => `${d.day.slice(5)} ${d.pv}访/${d.uv}人`).join(' · ')}
                    </div>
                  ) : null}
                  {detail.visitors.length === 0 ? (
                    <div className="zx-c-empty">该域名暂无有效访客(仅有 API/机器请求或扫描)</div>
                  ) : (
                    <div style={{ overflowX: 'auto' }}>
                      <table className="zx-table">
                        <thead>
                          <tr>
                            <th>访客(设备 / IP)</th>
                            <th className="num">访问天数</th>
                            <th className="num">页面浏览</th>
                            <th>看过的页面</th>
                            <th>首次</th>
                            <th>最近</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detail.visitors.slice(0, 200).map((v) => (
                            <tr key={v.vid}>
                              <td>
                                <div>
                                  {v.device}{' '}
                                  <span className={`zx-visitor-tag ${v.returning ? 'is-returning' : 'is-new'}`}>
                                    {v.returning ? '回头客' : '新客'}
                                  </span>
                                </div>
                                <div className="zx-mono zx-muted" style={{ fontSize: '0.66rem' }} title={v.ua}>
                                  {v.ip} · {v.vid}
                                </div>
                              </td>
                              <td className="num">{v.days}</td>
                              <td className="num">{fmtInt(v.pv)}</td>
                              <td>
                                <span
                                  className="zx-mono zx-muted zx-cell-ellipsis"
                                  style={{ display: 'inline-block', maxWidth: '20rem', fontSize: '0.7rem' }}
                                  title={v.topPages.map((p) => `${p.path} ×${p.pv}`).join('\n')}
                                >
                                  {v.topPages.length
                                    ? v.topPages.map((p) => `${p.path}×${p.pv}`).join(' · ')
                                    : '—'}
                                </span>
                              </td>
                              <td className="zx-mono zx-muted">{v.firstSeen}</td>
                              <td className="zx-mono zx-muted">{v.lastSeen}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {detail.visitors.length > 200 ? (
                        <p className="zx-muted zx-mono" style={{ fontSize: '0.68rem', margin: '0.5rem 0 0' }}>
                          仅展示最近 200 位(共 {detail.total} 位)
                        </p>
                      ) : null}
                    </div>
                  )}
                </>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}

function SiteHostRow({
  h,
  open,
  onPick,
}: {
  h: SiteHostVisitorStat
  open: boolean
  onPick: () => void
}) {
  return (
    <tr className={open ? 'is-open' : ''} onClick={onPick} style={{ cursor: 'pointer' }}>
      <td>
        <span className="zx-mono">{h.host}</span>
        <span className="zx-muted zx-mono" style={{ fontSize: '0.65rem', marginLeft: '0.4rem' }}>
          {open ? '▾' : '▸'}
        </span>
      </td>
      <td className="num">{fmtInt(h.uv)}</td>
      <td className="num">{fmtInt(h.pv)}</td>
      <td className="num">{fmtInt(h.todayUv)}</td>
      <td className="num">{fmtInt(h.todayPv)}</td>
      <td className="num">{fmtInt(h.returningUv)}</td>
      <td className="zx-mono zx-muted">{h.firstSeen}</td>
      <td className="zx-mono zx-muted">{h.lastSeen}</td>
    </tr>
  )
}
