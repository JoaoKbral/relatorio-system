import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireSuperAdmin } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { hashPassword } from '@/lib/password'
import {
  emailField,
  LIMITS,
  notFound,
  parseId,
  passwordField,
  readBody,
  requiredText,
  userRoleField,
} from '@/lib/validation'

const createSchema = z.object({
  name: requiredText('Nome', LIMITS.name),
  email: emailField,
  password: passwordField,
  role: userRoleField.optional(),
})

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const result = await requireSuperAdmin(req)
  if (!result.ok) return result.response

  const churchId = parseId((await params).id)
  if (!churchId) return notFound('Igreja não encontrada')

  const users = await prisma.user.findMany({
    where: { churchId },
    select: { id: true, name: true, email: true, role: true, active: true },
    orderBy: { name: 'asc' },
  })

  return NextResponse.json(users)
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const result = await requireSuperAdmin(req)
  if (!result.ok) return result.response

  const churchId = parseId((await params).id)
  if (!churchId) return notFound('Igreja não encontrada')

  const body = await readBody(req, createSchema)
  if (!body.ok) return body.response
  const { name, email, password, role } = body.data

  const church = await prisma.church.findUnique({ where: { id: churchId } })
  if (!church) return notFound('Igreja não encontrada')

  const existing = await prisma.user.findUnique({ where: { email } })
  if (existing) return NextResponse.json({ error: 'E-mail já cadastrado' }, { status: 409 })

  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await hashPassword(password),
      name,
      role: role ?? 'MEMBER',
      churchId,
    },
    select: { id: true, name: true, email: true, role: true, active: true },
  })

  return NextResponse.json(user, { status: 201 })
}
