import { SignJWT, jwtVerify } from 'jose'
import { cache } from 'react'
import { cookies } from 'next/headers'
import type { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

export type SessionPayload = {
  userId: number
  email: string
  churchId: number | null
  churchName: string | null
  role: 'SUPER_ADMIN' | 'ADMIN' | 'MEMBER'
  sessionVersion: number
}

const SESSION_MAX_AGE = 60 * 60 * 24 * 7

function getEncodedKey(): Uint8Array {
  const secretKey = process.env.SESSION_SECRET
  if (!secretKey) throw new Error('SESSION_SECRET env var is required')
  // A short or published secret lets anyone forge a session cookie.
  if (secretKey === 'change-this-to-a-random-32-char-secret') {
    throw new Error('SESSION_SECRET still has the .env.example placeholder; set a random value')
  }
  const key = new TextEncoder().encode(secretKey)
  if (key.length < 32) throw new Error('SESSION_SECRET must be at least 32 bytes')
  return key
}

export async function encrypt(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload } as Record<string, unknown>)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(getEncodedKey())
}

export function setSessionCookie(response: NextResponse, token: string) {
  response.cookies.set('session', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: SESSION_MAX_AGE,
  })
}

// Checks the signature only. The claims say who the user was at login; use
// loadSession wherever access is decided, since that may have changed.
export async function decrypt(token: string | undefined): Promise<SessionPayload | null> {
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, getEncodedKey(), {
      algorithms: ['HS256'],
    })
    if (
      typeof payload['userId'] !== 'number' ||
      (payload['churchId'] !== null && typeof payload['churchId'] !== 'number') ||
      typeof payload['email'] !== 'string' ||
      (payload['churchName'] !== null && typeof payload['churchName'] !== 'string') ||
      !['SUPER_ADMIN', 'ADMIN', 'MEMBER'].includes(payload['role'] as string) ||
      (payload['sessionVersion'] !== undefined && typeof payload['sessionVersion'] !== 'number')
    ) return null
    // Tokens issued before sessionVersion existed count as version 0.
    return { ...(payload as unknown as SessionPayload), sessionVersion: (payload['sessionVersion'] as number | undefined) ?? 0 }
  } catch {
    return null
  }
}

// Verifies the token and reloads the user and church, so that deactivating or
// demoting a user, suspending a church or changing the password takes effect on
// the next request instead of when the 7-day token expires. Role, church and
// church name always come from the database, never from the token.
export async function loadSession(token: string | undefined): Promise<SessionPayload | null> {
  const claims = await decrypt(token)
  if (!claims) return null

  const user = await prisma.user.findUnique({
    where: { id: claims.userId },
    select: {
      id: true,
      email: true,
      role: true,
      churchId: true,
      active: true,
      sessionVersion: true,
      church: { select: { name: true, status: true } },
    },
  })
  if (!user || !user.active || user.sessionVersion !== claims.sessionVersion) return null
  if (user.role !== 'SUPER_ADMIN' && user.church?.status !== 'ACTIVE') return null

  return {
    userId: user.id,
    email: user.email,
    churchId: user.churchId,
    churchName: user.church?.name ?? null,
    role: user.role,
    sessionVersion: user.sessionVersion,
  }
}

// Memoized per-request: both layout and pages share one session lookup per render tree
export const getSession = cache(async (): Promise<SessionPayload | null> => {
  const cookieStore = await cookies()
  return loadSession(cookieStore.get('session')?.value)
})
