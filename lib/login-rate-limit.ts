import type { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'

// Failed logins are counted over a sliding window. The limits are layered:
// - per email + IP: stops guessing one account's password from one place;
// - per IP: stops one place from trying many accounts;
// - per email from anywhere: stops a guess spread over many IPs. It is high so
//   an attacker cannot easily lock a real user out of their own account.
const WINDOW_MINUTES = 15
const MAX_PER_EMAIL_AND_IP = 5
const MAX_PER_IP = 20
const MAX_PER_EMAIL = 50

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
  return String(email).toLowerCase().trim().slice(0, 254)
}

/** True when this email/IP has too many recent failures and must not try again yet. */
export async function isLoginBlocked(email: string, ip: string): Promise<boolean> {
  const [row] = await prisma.$queryRaw<{ pair: bigint; byIp: bigint; byEmail: bigint }[]>`
    SELECT count(*) FILTER (WHERE email = ${email} AND ip = ${ip}) AS pair,
           count(*) FILTER (WHERE ip = ${ip})                       AS "byIp",
           count(*) FILTER (WHERE email = ${email})                 AS "byEmail"
    FROM login_attempts
    WHERE "createdAt" > now() - make_interval(mins => ${WINDOW_MINUTES})
      AND (email = ${email} OR ip = ${ip})`
  return (
    Number(row.pair) >= MAX_PER_EMAIL_AND_IP ||
    Number(row.byIp) >= MAX_PER_IP ||
    Number(row.byEmail) >= MAX_PER_EMAIL
  )
}

/** Records a failed login, and drops rows too old to matter so the table stays small. */
export async function recordLoginFailure(email: string, ip: string): Promise<void> {
  await prisma.$transaction([
    prisma.loginAttempt.create({ data: { email, ip } }),
    prisma.loginAttempt.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } } }),
  ])
}

/** After a successful login, the account's failures no longer count against it. */
export async function clearLoginFailures(email: string): Promise<void> {
  await prisma.loginAttempt.deleteMany({ where: { email } })
}

export const LOGIN_BLOCKED_MESSAGE = `Muitas tentativas de login. Aguarde ${WINDOW_MINUTES} minutos e tente novamente.`
export const LOGIN_RETRY_AFTER_SECONDS = WINDOW_MINUTES * 60
