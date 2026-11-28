import { NextRequest, NextResponse } from 'next/server'
import { decrypt, loadSession } from '@/lib/session'

const PUBLIC_API_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/logout',
])

const AUTH_PAGES = new Set(['/login', '/registrar'])

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl

  if (
    PUBLIC_API_PATHS.has(pathname) ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon')
  ) {
    return NextResponse.next()
  }

  const token = req.cookies.get('session')?.value
  const isApi = pathname.startsWith('/api/')
  // API routes reload the session from the database themselves (lib/auth.ts),
  // so the signature check is enough here. Pages are checked against the
  // database now, so a deactivated user is sent to /login instead of looping
  // between /login and / on a token that is still validly signed.
  const session = isApi ? await decrypt(token) : await loadSession(token)

  // Drop a cookie that no longer grants access.
  const clearStale = (res: NextResponse) => {
    if (token && !session) res.cookies.delete('session')
    return res
  }

  if (AUTH_PAGES.has(pathname)) {
    if (!session) return clearStale(NextResponse.next())
    const home = session.role === 'SUPER_ADMIN' ? '/admin' : '/'
    return NextResponse.redirect(new URL(home, req.url))
  }

  if (!session) {
    if (isApi) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    return clearStale(NextResponse.redirect(new URL('/login', req.url)))
  }

  // Redirect SUPER_ADMIN from the regular homepage to the admin panel
  if (pathname === '/' && session.role === 'SUPER_ADMIN') {
    return NextResponse.redirect(new URL('/admin', req.url))
  }

  if (
    (pathname.startsWith('/admin') || pathname.startsWith('/api/admin/')) &&
    session.role !== 'SUPER_ADMIN'
  ) {
    if (isApi) {
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    }
    return NextResponse.redirect(new URL('/', req.url))
  }

  return NextResponse.next()
}

export const config = {
  // Public files the browser fetches without a session: PWA manifest, service
  // worker, icons and the offline page.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|offline.html|icons/).*)'],
}
