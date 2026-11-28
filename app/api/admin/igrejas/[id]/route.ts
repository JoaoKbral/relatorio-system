import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireSuperAdmin } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { LIMITS, notFound, optionalText, parseId, readBody, requiredText } from '@/lib/validation'

// Every field is optional: a missing one is left as it is.
const updateSchema = z.object({
  plan: z.enum(['FREE', 'PAID'], { error: 'Plano inválido' }).optional(),
  status: z.enum(['PENDING', 'ACTIVE', 'SUSPENDED'], { error: 'Status inválido' }).optional(),
  name: requiredText('Nome', LIMITS.name).optional(),
  city: requiredText('Cidade', LIMITS.city).optional(),
  cnpj: optionalText('CNPJ', LIMITS.cnpj).optional(),
  pastorName: optionalText('Nome do pastor', LIMITS.name).optional(),
  pastorProntuario: optionalText('Prontuário do pastor', LIMITS.prontuario).optional(),
})

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const result = await requireSuperAdmin(req)
  if (!result.ok) return result.response

  const id = parseId((await params).id)
  if (!id) return notFound('Igreja não encontrada')

  const body = await readBody(req, updateSchema)
  if (!body.ok) return body.response

  const target = await prisma.church.findUnique({ where: { id } })
  if (!target) return notFound('Igreja não encontrada')

  // Prisma skips undefined fields, so absent ones stay unchanged.
  const church = await prisma.church.update({ where: { id }, data: body.data })
  return NextResponse.json(church)
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const result = await requireSuperAdmin(req)
  if (!result.ok) return result.response

  const id = parseId((await params).id)
  if (!id) return notFound('Igreja não encontrada')

  const target = await prisma.church.findUnique({ where: { id } })
  if (!target) return notFound('Igreja não encontrada')

  await prisma.church.delete({ where: { id } })
  return new Response(null, { status: 204 })
}
