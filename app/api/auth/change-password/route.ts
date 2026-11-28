import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { verifyPassword, hashPassword, passwordError } from '@/lib/password'
import { encrypt, setSessionCookie } from '@/lib/session'

export async function POST(req: NextRequest) {
  const result = await requireSession(req)
  if (!result.ok) return result.response

  const body = await req.json().catch(() => null)
  const currentPassword: unknown = body?.currentPassword
  const newPassword: unknown = body?.newPassword

  if (typeof currentPassword !== 'string' || !currentPassword || !newPassword) {
    return NextResponse.json({ error: 'Campos obrigatórios' }, { status: 400 })
  }

  const pwError = passwordError(newPassword)
  if (pwError) {
    return NextResponse.json({ error: pwError }, { status: 400 })
  }

  const user = await prisma.user.findUnique({ where: { id: result.data.userId } })
  if (!user) {
    return NextResponse.json({ error: 'Usuário não encontrado' }, { status: 404 })
  }

  const valid = await verifyPassword(currentPassword, user.passwordHash)
  if (!valid) {
    return NextResponse.json({ error: 'Senha atual incorreta' }, { status: 400 })
  }

  // Bumping sessionVersion signs out every other device, so a stolen or
  // forgotten session stops working; this device gets a fresh token.
  const passwordHash = await hashPassword(newPassword as string)
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash, sessionVersion: { increment: 1 } },
    select: { sessionVersion: true },
  })

  const token = await encrypt({ ...result.data, sessionVersion: updated.sessionVersion })
  const response = NextResponse.json({ ok: true })
  setSessionCookie(response, token)
  return response
}
