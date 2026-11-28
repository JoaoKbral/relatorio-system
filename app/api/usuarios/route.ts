import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireChurchAdmin } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { hashPassword } from '@/lib/password'
import { emailField, LIMITS, passwordField, readBody, requiredText, userRoleField } from '@/lib/validation'

const createSchema = z.object({
  name: requiredText('Nome', LIMITS.name),
  email: emailField,
  password: passwordField,
  role: userRoleField.optional(),
})

export async function GET(req: NextRequest) {
  const result = await requireChurchAdmin(req)
  if (!result.ok) return result.response

  const users = await prisma.user.findMany({
    where: { churchId: result.data.churchId },
    select: { id: true, name: true, email: true, role: true, active: true, createdAt: true },
    orderBy: { name: 'asc' },
  })

  return NextResponse.json(users)
}

export async function POST(req: NextRequest) {
  const result = await requireChurchAdmin(req)
  if (!result.ok) return result.response

  const body = await readBody(req, createSchema)
  if (!body.ok) return body.response
  const { name, email, password, role } = body.data

  const existing = await prisma.user.findUnique({ where: { email } })
  if (existing) {
    return NextResponse.json({ error: 'E-mail já cadastrado' }, { status: 409 })
  }

  const passwordHash = await hashPassword(password)
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash,
      name,
      role: role ?? 'MEMBER',
      churchId: result.data.churchId,
    },
    select: { id: true, name: true, email: true, role: true, active: true, createdAt: true },
  })

  return NextResponse.json(user, { status: 201 })
}
