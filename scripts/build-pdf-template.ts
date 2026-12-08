// Rebuilds the files the PDF export draws on, from the Word template:
//   public/template/REFC-template.pdf  the form with every {{tag}} blank
//   lib/report-pdf-fields.json         where each tag goes on that page
//
// Run it after every change to public/template/REFC-template.docx. It needs
// Windows with Microsoft Word, because only Word lays the form out exactly:
//   npx tsx --conditions=react-server scripts/build-pdf-template.ts
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import PizZip from "pizzip";
import { mergeSplitTags, normalizeFontSizes, REPEATED_TAGS } from "@/lib/report-docx";
import type { PdfField } from "@/lib/report-pdf";

const TEMPLATE = path.resolve("public/template/REFC-template.docx");
const OUT_PDF = path.resolve("public/template/REFC-template.pdf");
const OUT_FIELDS = path.resolve("lib/report-pdf-fields.json");

const CELL_MARGINS = (2 * 70) / 20; // left + right cell margin of the template's tables, in pt

/** Saves a copy of the template with another document.xml, as PDF. */
function toPdf(documentXml: string, pdfPath: string): void {
  const zip = new PizZip(fs.readFileSync(TEMPLATE));
  zip.file("word/document.xml", documentXml);
  const docx = pdfPath.replace(/\.pdf$/, ".docx");
  fs.writeFileSync(docx, zip.generate({ type: "nodebuffer" }));
  const script = `
    $ErrorActionPreference = 'Stop'
    $word = New-Object -ComObject Word.Application
    try {
      $word.DisplayAlerts = 0
      $doc = $word.Documents.Open($env:REFC_DOCX, $false, $true)
      $doc.SaveAs2($env:REFC_PDF, 17)
      $doc.Close($false)
    } finally { $word.Quit() }`;
  execFileSync("powershell", ["-NoProfile", "-Command", script], {
    env: { ...process.env, REFC_DOCX: docx, REFC_PDF: pdfPath },
    stdio: "inherit",
  });
}

interface FoundTag {
  token: string;
  tag: string;
  prefix: string;
  align: PdfField["align"];
  width: number;
}

async function main() {
  const xml = normalizeFontSizes(
    mergeSplitTags(new PizZip(fs.readFileSync(TEMPLATE)).file("word/document.xml")!.asText())
  );

  // Each paragraph with a tag is replaced as a whole: by a short token in one
  // copy, to measure its position, and by a blank in the other. Text before the
  // tag ("Pastor: ") goes to the field's prefix and is drawn with the value.
  const found: FoundTag[] = [];
  const seen: Record<string, number> = {};
  const fill = (text: (token: string) => string, record: boolean) => {
    let n = 0;
    return xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (para, offset: number) => {
      const full = [...para.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("");
      const match = /^([^{]*)\{\{(\w+)\}\}\s*$/.exec(full);
      if (!match) {
        if (full.includes("{{")) throw new Error(`Unsupported paragraph: "${full}"`);
        return para;
      }
      const token = `Q${String(++n).padStart(2, "0")}Q`;
      if (record) {
        let tag = match[2];
        if ((REPEATED_TAGS as readonly string[]).includes(tag)) {
          seen[tag] = (seen[tag] ?? 0) + 1;
          tag += seen[tag];
        }
        const cell = xml.slice(xml.lastIndexOf("<w:tc>", offset), offset);
        const cellWidth = /<w:tcW w:w="(\d+)"/.exec(cell);
        if (!cellWidth) throw new Error(`No cell width for ${tag}`);
        found.push({
          token,
          tag,
          prefix: match[1],
          align: /<w:jc w:val="center"/.test(para) ? "center" : "left",
          width: Number(cellWidth[1]) / 20 - CELL_MARGINS,
        });
      }
      return para.replace(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g, (_, t: string) =>
        `<w:t xml:space="preserve">${t.includes("{{") ? text(token) : ""}</w:t>`
      );
    });
  };

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "refc-"));
  try {
    const measurePdf = path.join(tmp, "measure.pdf");
    const blankPdf = path.join(tmp, "blank.pdf");
    toPdf(fill((token) => token, true), measurePdf);
    // A no-break space keeps the line, and so the row height, as with text.
    toPdf(fill(() => "\u00a0", false), blankPdf);

    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(measurePdf)), verbosity: 0 }).promise;
    if (pdf.numPages !== 1) throw new Error(`The form must fit on one page, got ${pdf.numPages}`);
    const { items } = await (await pdf.getPage(1)).getTextContent();

    const round = (v: number) => Math.round(v * 100) / 100;
    const fields = found.map(({ token, tag, prefix, align, width }): PdfField => {
      const item = items.find((i) => "str" in i && i.str.trim() === token);
      if (!item || !("str" in item)) throw new Error(`${tag} not found in the PDF`);
      const [, , , size, x, y] = item.transform as number[];
      return {
        tag,
        ...(prefix && { prefix }),
        align,
        x: round(align === "center" ? x + item.width / 2 : x),
        y: round(y),
        size: round(size),
        width: round(width),
      };
    });

    fs.copyFileSync(blankPdf, OUT_PDF);
    fs.writeFileSync(OUT_FIELDS, `[\n${fields.map((f) => `  ${JSON.stringify(f)}`).join(",\n")}\n]\n`);
    console.log(`${fields.length} fields written`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
