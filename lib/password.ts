import bcrypt from 'bcryptjs'

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12)
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash)
}

/**
 * Returns an error message for a new password, or null when it is acceptable.
 * The upper limit counts UTF-8 bytes, not characters: bcrypt ignores everything
 * after byte 72, so a longer password would be silently shortened.
 */
export function passwordError(password: unknown): string | null {
  if (password === undefined || password === null || password === '') return 'Senha é obrigatória'
  if (typeof password !== 'string') return 'Senha inválida'
  if (password.length < 8) return 'Senha deve ter no mínimo 8 caracteres'
  if (new TextEncoder().encode(password).length > 72) {
    return 'Senha muito longa: use no máximo 72 caracteres (letras com acento contam como 2)'
  }
  return null
}
