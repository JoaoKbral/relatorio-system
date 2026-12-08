// Loads the reports chosen on /relatorios, for the ZIP (DOCX) and PDF downloads.
import "server-only";
import { z } from "zod";
import { requireChurchSession } from "@/lib/auth";
import { MAX_DB_INT } from "@/lib/db-limits";
import { prisma } from "@/lib/prisma";
import { churchDocxData, reportForDocx, type ChurchData, type ReportForDocx } from "@/lib/report-docx";
import type { NextRequest } from "next/server";

const MAX_REPORTS = 100;

const bodySchema = z.object({
  ids: z
    .array(z.int("Relatório inválido").positive("Relatório inválido").max(MAX_DB_INT, "Relatório inválido"))
    .min(1, "Nenhum relatório selecionado")
    .max(MAX_REPORTS, `Máximo de ${MAX_REPORTS} relatórios por download`),
});

type Result =
  | { ok: true; reports: ReportForDocx[]; churchData: ChurchData }
  | { ok: false; response: Response };

/** Reads `{ ids }` from the body; only reports of the session's church are returned, oldest first. */
export async function loadSelectedReports(req: NextRequest): Promise<Result> {
  const fail = (error: string, status: number): Result => ({
    ok: false,
    response: Response.json({ error }, { status }),
  });

  const result = await requireChurchSession(req);
  if (!result.ok) return { ok: false, response: result.response };
  const { churchId } = result.data;

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Dados inválidos", 400);

  const [reports, church] = await Promise.all([
    prisma.report.findMany({
      where: { id: { in: parsed.data.ids }, churchId },
      include: reportForDocx,
      orderBy: [{ dataCulto: "asc" }, { horario: "asc" }],
    }),
    prisma.church.findUnique({ where: { id: churchId } }),
  ]);
  if (!church) return fail("Igreja não encontrada", 404);

  return { ok: true, reports, churchData: churchDocxData(church) };
}
