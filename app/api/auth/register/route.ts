import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { hashPassword } from '@/lib/password'
import { rejectNonJson } from '@/lib/auth'
import { attemptKey, clientIp, registerBlocked } from '@/lib/auth-rate-limit'
import { churchFields, emailField, LIMITS, passwordField, readBody, requiredText } from '@/lib/validation'

const registerSchema = z.object({
  ...churchFields,
  adminName: requiredText('Nome do administrador', LIMITS.name),
  adminEmail: emailField,
  adminPassword: passwordField,
})

export async function POST(request: NextRequest) {
  const notJson = rejectNonJson(request)
  if (notJson) return notJson

  // Every field is checked before the email lookup. A bad field that crashed
  // only after it (e.g. `cnpj: 1`) gave a side-effect-free "does this email
  // exist" probe.
  const body = await readBody(request, registerSchema)
  if (!body.ok) return body.response
  const { churchName, city, cnpj, pastorName, pastorProntuario, adminName, adminEmail, adminPassword } = body.data

  // Counted only once the input is valid: from here on each attempt costs a
  // bcrypt hash and may create a church or tell whether an email exists.
  const blocked = await registerBlocked(attemptKey(adminEmail), clientIp(request))
  if (blocked) return blocked

  // Hash before the lookup so an existing email is not answered noticeably
  // faster than a new one. The 409 message itself is kept on purpose: the app
  // sends no email, so a generic reply would leave real users without a hint.
  const passwordHash = await hashPassword(adminPassword)

  const existing = await prisma.user.findUnique({ where: { email: adminEmail } })
  if (existing) {
    return NextResponse.json({ error: 'E-mail já cadastrado' }, { status: 409 })
  }

  const church = await prisma.church.create({
    data: {
      name: churchName,
      city,
      cnpj,
      pastorName,
      pastorProntuario,
      status: 'ACTIVE',
      users: {
        create: {
          email: adminEmail,
          passwordHash,
          name: adminName,
          role: 'ADMIN',
        },
      },
    },
  })

  return NextResponse.json({ ok: true, churchId: church.id }, { status: 201 })
}
