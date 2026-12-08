import { prisma } from "@/lib/prisma";
import { churchDocxData, generateReportDocx, reportForDocx } from "@/lib/report-docx";
import { generateReportsPdf } from "@/lib/report-pdf";
import { reportFileName } from "@/lib/report-filename";
import { requireChurchSession } from "@/lib/auth";
import { NextRequest } from "next/server";
import { parseId } from "@/lib/validation";

/** The report as DOCX, or as PDF with `?format=pdf`. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const result = await requireChurchSession(req);
  if (!result.ok) return result.response;
  const { churchId } = result.data;

  const id = parseId((await params).id);
  if (!id) {
    return Response.json({ error: "Não encontrado" }, { status: 404 });
  }

  const [report, church] = await Promise.all([
    prisma.report.findFirst({ where: { id, churchId }, include: reportForDocx }),
    prisma.church.findUnique({ where: { id: churchId } }),
  ]);
  if (!report) return Response.json({ error: "Não encontrado" }, { status: 404 });
  if (!church) return Response.json({ error: "Igreja não encontrada" }, { status: 404 });

  const format = req.nextUrl.searchParams.get("format") === "pdf" ? "pdf" : "docx";
  const churchData = churchDocxData(church);
  const file =
    format === "pdf" ? await generateReportsPdf([report], churchData) : generateReportDocx(report, churchData);

  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type":
        format === "pdf"
          ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${reportFileName(report.dataCulto, report.horario, format)}"`,
    },
  });
}
