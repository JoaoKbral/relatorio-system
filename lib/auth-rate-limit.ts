import type { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'

// Rate limits for the public auth routes, counted in the auth_attempts table
// over sliding windows. Kept in Postgres because Vercel instances share no memory.

// Login counts failures only, in layers:
// - per email + IP: stops guessing one account's password from one place;
// - per IP: stops one place from trying many accounts;
// - per email from anywhere: stops a guess spread over many IPs. It is high so
//   an attacker cannot easily lock a real user out of their own account.
const LOGIN_WINDOW_MINUTES = 15
const LOGIN_MAX_PER_EMAIL_AND_IP = 5
const LOGIN_MAX_PER_IP = 20
const LOGIN_MAX_PER_EMAIL = 50

// Register counts every attempt per IP: a church signs up once, and each
// attempt may create a church or probe whether an email exists.
const REGISTER_WINDOW_MINUTES = 60
const REGISTER_MAX_PER_IP = 10

type Kind = 'login' | 'register'

/**
 * The client IP. On Vercel `x-real-ip` is set by the platform and cannot be
 * chosen by the client. Elsewhere (local dev) it may be missing, and all
 * requests then share one "unknown" bucket. Do not fall back to
 * `x-forwarded-for`: off Vercel a client can set it to dodge the per-IP limit.
 */
export function clientIp(req: NextRequest): string {
  return req.headers.get('x-real-ip')?.trim().slice(0, 64) || 'unknown'
}

/** The email as stored for counting: the same normalization as the user lookup, capped in size. */
export function attemptKey(email: unknown): string {
  return typeof email === 'string' ? email.toLowerCase().trim().slice(0, 254) : ''
}

/** Adds one attempt, and drops rows too old to matter so the table stays small. */
async function record(kind: Kind, email: string, ip: string): Promise<void> {
  await prisma.$transaction([
    prisma.authAttempt.create({ data: { kind, email, ip } }),
    prisma.authAttempt.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } } }),
  ])
}

/** A 429 reply telling the client how long to wait. */
function tooMany(minutes: number, what: string): Response {
  return Response.json(
    { error: `Muitas tentativas de ${what}. Aguarde ${minutes} minutos e tente novamente.` },
    { status: 429, headers: { 'Retry-After': String(minutes * 60) } }
  )
}

// ─── Login ──────────────────────────────────────────────────────────────────

/** A 429 response when this email/IP has too many recent failed logins, else null. */
export async function loginBlocked(email: string, ip: string): Promise<Response | null> {
  const [row] = await prisma.$queryRaw<{ pair: bigint; byIp: bigint; byEmail: bigint }[]>`
    SELECT count(*) FILTER (WHERE email = ${email} AND ip = ${ip}) AS pair,
           count(*) FILTER (WHERE ip = ${ip})                       AS "byIp",
           count(*) FILTER (WHERE email = ${email})                 AS "byEmail"
    FROM auth_attempts
    WHERE kind = 'login'
      AND "createdAt" > now() - make_interval(mins => ${LOGIN_WINDOW_MINUTES})
      AND (email = ${email} OR ip = ${ip})`
  const blocked =
    Number(row.pair) >= LOGIN_MAX_PER_EMAIL_AND_IP ||
    Number(row.byIp) >= LOGIN_MAX_PER_IP ||
    Number(row.byEmail) >= LOGIN_MAX_PER_EMAIL
  return blocked ? tooMany(LOGIN_WINDOW_MINUTES, 'login') : null
}

export function recordLoginFailure(email: string, ip: string): Promise<void> {
  return record('login', email, ip)
}

/** After a successful login, the account's failures no longer count against it. */
export async function clearLoginFailures(email: string): Promise<void> {
  await prisma.authAttempt.deleteMany({ where: { kind: 'login', email } })
}

// ─── Register ───────────────────────────────────────────────────────────────

/**
 * Counts this registration attempt and returns a 429 response when the IP is
 * over its limit, else null. Blocked attempts are not recorded, so waiting out
 * the window is enough to try again.
 */
export async function registerBlocked(email: string, ip: string): Promise<Response | null> {
  const count = await prisma.authAttempt.count({
    where: {
      kind: 'register',
      ip,
      createdAt: { gt: new Date(Date.now() - REGISTER_WINDOW_MINUTES * 60 * 1000) },
    },
  })
  if (count >= REGISTER_MAX_PER_IP) return tooMany(REGISTER_WINDOW_MINUTES, 'cadastro')
  await record('register', email, ip)
  return null
}
