import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { verifyPassword, hashPassword } from '@/lib/password'
import { encrypt, setSessionCookie } from '@/lib/session'
import { rejectNonJson } from '@/lib/auth'
import {
  attemptKey,
  clearLoginFailures,
  clientIp,
  isLoginBlocked,
  LOGIN_BLOCKED_MESSAGE,
  LOGIN_RETRY_AFTER_SECONDS,
  recordLoginFailure,
} from '@/lib/login-rate-limit'

// Dummy hash used when the user is not found, to prevent timing-based email enumeration.
// We run bcrypt anyway so the response time is indistinguishable from a bad-password response.
let _dummyHash: string | null = null
async function getDummyHash() {
  if (!_dummyHash) _dummyHash = await hashPassword('dummy-constant-value')
  return _dummyHash
}

export async function POST(request: NextRequest) {
  const notJson = rejectNonJson(request)
  if (notJson) return notJson

  const { email, password } = await request.json()

  if (!email || !password) {
    return NextResponse.json({ error: 'Email e senha são obrigatórios' }, { status: 400 })
  }

  // Checked before the user lookup and for unknown emails too, so a block
  // says nothing about whether the email has an account.
  const key = attemptKey(email)
  const ip = clientIp(request)
  if (await isLoginBlocked(key, ip)) {
    return NextResponse.json(
      { error: LOGIN_BLOCKED_MESSAGE },
      { status: 429, headers: { 'Retry-After': String(LOGIN_RETRY_AFTER_SECONDS) } }
    )
  }

  const user = await prisma.user.findUnique({
    where: { email: key },
    include: { church: true },
  })

  // Always run bcrypt to prevent timing-based email enumeration
  if (!user || !user.active) {
    await verifyPassword(String(password), await getDummyHash())
    await recordLoginFailure(key, ip)
    return NextResponse.json({ error: 'Credenciais inválidas' }, { status: 401 })
  }

  const valid = await verifyPassword(String(password), user.passwordHash)
  if (!valid) {
    await recordLoginFailure(key, ip)
    return NextResponse.json({ error: 'Credenciais inválidas' }, { status: 401 })
  }

  // Only reveal the church status to someone who knows the password; otherwise
  // this message would tell anyone that the email has an account.
  if (user.role !== 'SUPER_ADMIN' && user.church?.status !== 'ACTIVE') {
    return NextResponse.json({ error: 'Igreja inativa ou suspensa' }, { status: 403 })
  }

  await clearLoginFailures(key)

  const token = await encrypt({
    userId: user.id,
    email: user.email,
    churchId: user.churchId ?? null,
    churchName: user.church?.name ?? null,
    role: user.role,
    sessionVersion: user.sessionVersion,
  })

  const response = NextResponse.json({ ok: true }, { status: 200 })
  setSessionCookie(response, token)
  return response
}
