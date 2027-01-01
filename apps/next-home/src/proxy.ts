import { NextResponse, type NextRequest } from 'next/server'

/**
 * 给首屏 HTML 请求预发访客匿名 ID(zx_cid)。
 *
 * 之前只在 /api/track(=SQLite 写入)里 resolveCid 生成:首次进站时 `visit` 与
 * 应用曝光等 sendBeacon 并发发出,都不带 cookie → 每个并发请求各生成一个 cid,
 * 导致一次访问被拆成多条「访问 0 / 留言 0 / 简历 0」的幽灵访客记录。
 * 在文档响应上先 Set-Cookie,后续所有埋点共享同一个 cid。
 *
 * 只拦页面文档(GET),不拦 /api 与静态资源;站长身份仍由 isAdmin 排除。
 */
export const CID_COOKIE = 'zx_cid'

function newCid(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function proxy(req: NextRequest) {
  const res = NextResponse.next()
  if (req.method === 'GET' && !req.cookies.get(CID_COOKIE)?.value) {
    res.cookies.set(CID_COOKIE, newCid(), {
      path: '/',
      maxAge: 31536000,
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
    })
  }
  return res
}

export const config = {
  matcher: ['/((?!api|_next|.*\\..*).*)'],
}
