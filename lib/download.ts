// Browser-only helpers for downloading generated report files.
import { reportFileName, type ReportFormat } from "@/lib/report-filename";

/** Saves a blob through a temporary <a download> link. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

/** Downloads one report. Throws if the server fails. */
export async function downloadReport(
  id: number,
  dataCulto: string | Date,
  horario: string,
  format: ReportFormat
): Promise<void> {
  const res = await fetch(`/api/relatorios/${id}/download?format=${format}`);
  if (!res.ok) throw new Error(`Download failed: ${res.status}`);
  saveBlob(await res.blob(), reportFileName(dataCulto, horario, format));
}
