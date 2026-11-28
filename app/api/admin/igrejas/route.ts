import { NextRequest, NextResponse } from 'next/server'
import { requireSuperAdmin } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { hashPassword } from '@/lib/password'
import { churchFields, emailField, LIMITS, passwordField, readBody, requiredText } from '@/lib/validation'

const churchSchema = z.object({
  ...churchFields,
  adminName: z.unknown(),
  adminEmail: z.unknown(),
  adminPassword: z.unknown(),
})

const adminSchema = z.object({
  adminName: requiredText('Nome do administrador', LIMITS.name),
  adminEmail: emailField,
  adminPassword: passwordField,
})

export async function GET(req: NextRequest) {
  const result = await requireSuperAdmin(req)
  if (!result.ok) return result.response

  const churches = await prisma.church.findMany({
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { users: true, reports: true } } },
  })

  return NextResponse.json(churches)
}

export async function POST(req: NextRequest) {
  const result = await requireSuperAdmin(req)
  if (!result.ok) return result.response

  const body = await readBody(req, churchSchema)
  if (!body.ok) return body.response
  const { churchName, city, cnpj, pastorName, pastorProntuario, adminName, adminEmail, adminPassword } = body.data

  // The first admin is optional: the form sends it only when all three fields
  // are filled in, and then each one must be valid.
  let admin: z.output<typeof adminSchema> | null = null
  if (adminName || adminEmail || adminPassword) {
    const parsed = adminSchema.safeParse({ adminName, adminEmail, adminPassword })
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' }, { status: 400 })
    }
    admin = parsed.data
    const existing = await prisma.user.findUnique({ where: { email: admin.adminEmail } })
    if (existing) {
      return NextResponse.json({ error: 'E-mail já cadastrado' }, { status: 409 })
    }
  }

  const church = await prisma.church.create({
    data: {
      name: churchName,
      city,
      cnpj,
      pastorName,
      pastorProntuario,
      status: 'ACTIVE',
      ...(admin ? {
        users: {
          create: {
            email: admin.adminEmail,
            passwordHash: await hashPassword(admin.adminPassword),
            name: admin.adminName,
            role: 'ADMIN',
          },
        },
      } : {}),
    },
    include: { _count: { select: { users: true, reports: true } } },
  })

  return NextResponse.json(church, { status: 201 })
}
