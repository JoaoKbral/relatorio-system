import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireChurchAdmin } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { LIMITS, optionalText, readBody } from '@/lib/validation'

// Name and city are required on the church, so a blank one keeps the current
// value; the other fields are cleared when blank or absent.
const configSchema = z.object({
  name: optionalText('Nome', LIMITS.name),
  city: optionalText('Cidade', LIMITS.city),
  cnpj: optionalText('CNPJ', LIMITS.cnpj),
  pastorName: optionalText('Nome do pastor', LIMITS.name),
  pastorProntuario: optionalText('Prontuário do pastor', LIMITS.prontuario),
})

export async function GET(req: NextRequest) {
  const result = await requireChurchAdmin(req)
  if (!result.ok) return result.response

  const church = await prisma.church.findUnique({ where: { id: result.data.churchId } })
  return NextResponse.json(church)
}

export async function PUT(req: NextRequest) {
  const result = await requireChurchAdmin(req)
  if (!result.ok) return result.response

  const body = await readBody(req, configSchema)
  if (!body.ok) return body.response
  const { name, city, cnpj, pastorName, pastorProntuario } = body.data

  const church = await prisma.church.update({
    where: { id: result.data.churchId },
    data: {
      ...(name ? { name } : {}),
      ...(city ? { city } : {}),
      cnpj,
      pastorName,
      pastorProntuario,
    },
  })

  // No new session token: the church name shown in the header is read from the
  // database on every request (lib/session.ts loadSession).
  return NextResponse.json(church)
}
