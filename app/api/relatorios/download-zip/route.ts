import { generateReportDocx } from "@/lib/report-docx";
import { loadSelectedReports } from "@/lib/report-download";
import { reportFileName, uniqueFileNames } from "@/lib/report-filename";
import { NextRequest } from "next/server";
import PizZip from "pizzip";

export async function POST(req: NextRequest) {
  const result = await loadSelectedReports(req);
  if (!result.ok) return result.response;
  const { reports, churchData } = result;

  // Two services on the same day get different times in their names; the
  // suffix only guards against two reports with the same date and time.
  const names = uniqueFileNames(reports.map((r) => reportFileName(r.dataCulto, r.horario, "docx")));

  const archive = new PizZip();
  reports.forEach((report, i) => archive.file(names[i], generateReportDocx(report, churchData)));
  const zipBuf = archive.generate({ type: "nodebuffer", compression: "DEFLATE" });

  return new Response(new Uint8Array(zipBuf), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="REFC-relatorios.zip"`,
    },
  });
}
