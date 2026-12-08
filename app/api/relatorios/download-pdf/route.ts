import { loadSelectedReports } from "@/lib/report-download";
import { generateReportsPdf } from "@/lib/report-pdf";
import { NextRequest } from "next/server";

// One file with every report, not a ZIP, so they can all be printed at once.
export async function POST(req: NextRequest) {
  const result = await loadSelectedReports(req);
  if (!result.ok) return result.response;
  if (result.reports.length === 0) {
    return Response.json({ error: "Nenhum relatório encontrado" }, { status: 404 });
  }

  const pdf = await generateReportsPdf(result.reports, result.churchData);

  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="REFC-relatorios.pdf"`,
    },
  });
}
