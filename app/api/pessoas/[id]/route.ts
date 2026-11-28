import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireChurchSession, requireChurchAdmin } from "@/lib/auth";
import { NextRequest } from "next/server";
import { isPersonRole } from "@/lib/roles";
import { LIMITS, notFound, parseId, readBody, requiredText } from "@/lib/validation";

const updateSchema = z.object({
  name: requiredText("Nome", LIMITS.name).optional(),
  roles: z
    .array(z.string().refine(isPersonRole, "Categoria inválida"), { error: "Categoria inválida" })
    .max(20, "Categoria inválida")
    .transform((roles) => [...new Set(roles)])
    .optional(),
  active: z.boolean({ error: "Valor de ativo inválido" }).optional(),
});

/** The person if the id is valid and the person belongs to the church, else null. */
async function churchPerson(params: Promise<{ id: string }>, churchId: number) {
  const id = parseId((await params).id);
  if (!id) return null;
  const person = await prisma.person.findUnique({ where: { id } });
  return person && person.churchId === churchId ? person : null;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const result = await requireChurchSession(req)
  if (!result.ok) return result.response
  const { churchId } = result.data

  const id = parseId((await params).id);
  if (!id) return notFound();
  const person = await prisma.person.findFirst({
    where: { id, churchId },
    include: { signature: { select: { updatedAt: true } } },
  });
  if (!person) return notFound();
  const { signature, ...rest } = person;
  return Response.json({ ...rest, signatureUpdatedAt: signature?.updatedAt ?? null });
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const result = await requireChurchAdmin(req)
  if (!result.ok) return result.response

  const existing = await churchPerson(params, result.data.churchId);
  if (!existing) return notFound();

  const body = await readBody(req, updateSchema);
  if (!body.ok) return body.response;

  // Prisma skips undefined fields, so absent ones stay unchanged.
  const person = await prisma.person.update({
    where: { id: existing.id },
    data: body.data,
  });

  return Response.json(person);
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const result = await requireChurchAdmin(req)
  if (!result.ok) return result.response

  const existing = await churchPerson(params, result.data.churchId);
  if (!existing) return notFound();

  await prisma.person.update({
    where: { id: existing.id },
    data: { active: false },
  });
  return new Response(null, { status: 204 });
}
