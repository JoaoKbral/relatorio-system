import { NextRequest, NextResponse } from 'next/server'
import { loadSession, SessionPayload } from '@/lib/session'

export async function getSession(req: NextRequest): Promise<SessionPayload | null> {
  return loadSession(req.cookies.get('session')?.value)
}

// For the public auth routes, which need no cookie and so get no SameSite
// protection. A cross-site HTML form can only send form or text/plain bodies,
// and a cross-site fetch with application/json needs a CORS preflight this app
// never allows, so requiring JSON keeps other sites from logging a browser in.
export function rejectNonJson(req: NextRequest): NextResponse | null {
  const type = req.headers.get('content-type') ?? ''
  if (type.split(';')[0].trim().toLowerCase() === 'application/json') return null
  return NextResponse.json({ error: 'Tipo de conteúdo não suportado' }, { status: 415 })
}

// Returns session or a NextResponse (401/403) for the caller to return immediately
export type AuthResult<T> = { ok: true; data: T } | { ok: false; response: NextResponse }

export async function requireSession(req: NextRequest): Promise<AuthResult<SessionPayload>> {
  const session = await getSession(req)
  if (!session) return { ok: false, response: NextResponse.json({ error: 'Não autorizado' }, { status: 401 }) }
  return { ok: true, data: session }
}

const ADMIN_ROLES: SessionPayload['role'][] = ['ADMIN', 'SUPER_ADMIN']

export async function requireAdmin(req: NextRequest): Promise<AuthResult<SessionPayload>> {
  const result = await requireSession(req)
  if (!result.ok) return result
  if (!ADMIN_ROLES.includes(result.data.role)) return { ok: false, response: NextResponse.json({ error: 'Acesso negado' }, { status: 403 }) }
  return result
}

export async function requireSuperAdmin(req: NextRequest): Promise<AuthResult<SessionPayload>> {
  const result = await requireSession(req)
  if (!result.ok) return result
  if (result.data.role !== 'SUPER_ADMIN') return { ok: false, response: NextResponse.json({ error: 'Acesso negado' }, { status: 403 }) }
  return result
}

export function churchScope(session: SessionPayload) {
  return { churchId: session.churchId }
}

export type ChurchSession = Omit<SessionPayload, 'churchId' | 'churchName'> & {
  churchId: number
  churchName: string
}

export async function requireChurchSession(req: NextRequest): Promise<AuthResult<ChurchSession>> {
  const result = await requireSession(req)
  if (!result.ok) return result
  if (result.data.churchId === null) {
    return { ok: false, response: NextResponse.json({ error: 'Acesso negado' }, { status: 403 }) }
  }
  return { ok: true, data: result.data as ChurchSession }
}

export async function requireChurchAdmin(req: NextRequest): Promise<AuthResult<ChurchSession>> {
  const result = await requireAdmin(req)
  if (!result.ok) return result
  if (result.data.churchId === null) {
    return { ok: false, response: NextResponse.json({ error: 'Acesso negado' }, { status: 403 }) }
  }
  return { ok: true, data: result.data as ChurchSession }
}
