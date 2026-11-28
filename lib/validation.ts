// Shared input checks for API routes: ids from the URL, JSON bodies, and text
// field limits. A bad id or body must give 400/404, never reach Prisma: NaN or
// an id above the Postgres int range makes the query throw, which is a 500.
import { z } from 'zod'
import { passwordError } from '@/lib/password'
import { MAX_DB_INT } from '@/lib/db-limits'

export { MAX_DB_INT }

/** A positive integer id from a URL segment, or null when it is not one. */
export function parseId(raw: string | null | undefined): number | null {
  if (!raw || !/^\d{1,10}$/.test(raw)) return null
  const id = Number(raw)
  return id > 0 && id <= MAX_DB_INT ? id : null
}

/** An integer query parameter within [min, max], or null when it is missing or outside. */
export function parseIntParam(raw: string | null, min: number, max: number): number | null {
  if (!raw || !/^\d{1,6}$/.test(raw)) return null
  const n = Number(raw)
  return n >= min && n <= max ? n : null
}

/** Years accepted in date filters. Outside this range `new Date` gives dates Postgres rejects. */
export const YEAR_RANGE = [1900, 9999] as const

export const notFound =(error = 'Não encontrado') => Response.json({ error }, { status: 404 })

/** Text field limits, shared by every route that writes the field. */
export const LIMITS = {
  name: 200,
  city: 100,
  email: 254,
  cnpj: 20,
  prontuario: 50,
} as const

const tooLong = (label: string, max: number) => `${label} muito longo (máximo ${max} caracteres)`

/** A required text field: trimmed, not blank, at most `max` characters. */
export function requiredText(label: string, max: number) {
  return z
    .string({ error: `${label} inválido` })
    .trim()
    .min(1, `${label} é obrigatório`)
    .max(max, tooLong(label, max))
}

/** An optional text field: absent, null and blank all become null. */
export function optionalText(label: string, max: number) {
  return z
    .string({ error: `${label} inválido` })
    .trim()
    .max(max, tooLong(label, max))
    .nullish()
    .transform((v) => v || null)
}

/** A required email, trimmed and lowercased the same way as at login. */
export const emailField = z
  .string({ error: 'E-mail inválido' })
  .trim()
  .toLowerCase()
  .min(1, 'E-mail é obrigatório')
  .max(LIMITS.email, tooLong('E-mail', LIMITS.email))
  .pipe(z.email('E-mail inválido'))

/** A new password, checked by `passwordError` (the one password rule). */
export const passwordField = z.unknown().transform((value, ctx) => {
  const error = passwordError(value)
  if (error) {
    ctx.addIssue({ code: 'custom', message: error })
    return z.NEVER
  }
  return value as string
})

/** A user role that a church admin or super admin may assign. */
export const userRoleField = z.enum(['ADMIN', 'MEMBER'], { error: 'Perfil inválido' })

type BodyResult<T> = { ok: true; data: T } | { ok: false; response: Response }

/**
 * Reads the request's JSON body and validates it. Bad JSON, a body that is not
 * an object, or a failed check all give 400 with the first problem's message.
 */
export async function readBody<S extends z.ZodType>(req: Request, schema: S): Promise<BodyResult<z.output<S>>> {
  const raw: unknown = await req.json().catch(() => undefined)
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, response: Response.json({ error: 'Dados inválidos' }, { status: 400 }) }
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    const error = parsed.error.issues[0]?.message ?? 'Dados inválidos'
    return { ok: false, response: Response.json({ error }, { status: 400 }) }
  }
  return { ok: true, data: parsed.data }
}

/** The church fields shared by registration and the super-admin church form. */
export const churchFields = {
  churchName: requiredText('Nome da igreja', LIMITS.name),
  city: requiredText('Cidade', LIMITS.city),
  cnpj: optionalText('CNPJ', LIMITS.cnpj),
  pastorName: optionalText('Nome do pastor', LIMITS.name),
  pastorProntuario: optionalText('Prontuário do pastor', LIMITS.prontuario),
}
