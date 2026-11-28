import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireChurchAdmin } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { notFound, parseId, readBody, userRoleField } from '@/lib/validation'

const updateSchema = z.object({
  role: userRoleField.optional(),
  // A real boolean: Boolean("false") is true, so a string would re-enable a user.
  active: z.boolean({ error: 'Valor de ativo inválido' }).optional(),
})

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const result = await requireChurchAdmin(req)
  if (!result.ok) return result.response

  const id = parseId((await params).id)
  if (!id) return notFound()

  const body = await readBody(req, updateSchema)
  if (!body.ok) return body.response
  const { role, active } = body.data

  // Ensure the user belongs to the same church
  const existing = await prisma.user.findUnique({ where: { id } })
  if (!existing || existing.churchId !== result.data.churchId) return notFound()

  // Same rule as DELETE: an admin cannot demote, deactivate or re-enable
  // themselves; another admin has to do it.
  if (existing.id === result.data.userId && (role !== undefined || active !== undefined)) {
    return NextResponse.json({ error: 'Não é possível alterar seu próprio usuário' }, { status: 400 })
  }

  const user = await prisma.user.update({
    where: { id },
    data: { role, active },
    select: { id: true, name: true, email: true, role: true, active: true },
  })

  return NextResponse.json(user)
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const result = await requireChurchAdmin(req)
  if (!result.ok) return result.response

  const id = parseId((await params).id)
  if (!id) return notFound()

  const existing = await prisma.user.findUnique({ where: { id } })
  if (!existing || existing.churchId !== result.data.churchId) return notFound()

  // Prevent deleting yourself
  if (existing.id === result.data.userId) {
    return NextResponse.json({ error: 'Não é possível excluir seu próprio usuário' }, { status: 400 })
  }

  await prisma.user.update({ where: { id }, data: { active: false } })
  return new Response(null, { status: 204 })
}
