import { NextRequest } from 'next/server'
import { requireSuperAdmin } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { notFound, parseId } from '@/lib/validation'

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; userId: string }> }
) {
  const result = await requireSuperAdmin(req)
  if (!result.ok) return result.response

  const { id, userId } = await params
  const churchId = parseId(id)
  const uid = parseId(userId)
  if (!churchId || !uid) return notFound('Usuário não encontrado')

  const user = await prisma.user.findUnique({ where: { id: uid } })
  if (!user || user.churchId !== churchId) return notFound('Usuário não encontrado')

  await prisma.user.delete({ where: { id: uid } })
  return new Response(null, { status: 204 })
}
