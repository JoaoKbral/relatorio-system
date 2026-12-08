// Draws reports as PDF: the blank REFC form (public/template/REFC-template.pdf)
// with the values and signatures written over it. The blank form and the field
// positions are generated from the Word template by scripts/build-pdf-template.ts.
import "server-only";
import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { PDFDocument, StandardFonts, type PDFFont, type PDFImage } from "pdf-lib";
import { isIntactPng } from "@/lib/png-validate";
import {
  LINE_HEIGHT,
  REPEATED_TAGS,
  reportContent,
  SIGNATURE_MAX_HEIGHT,
  SIGNATURE_MAX_WIDTH,
  SIGNATURE_NUDGE_DOWN,
  TITHERS_PER_PAGE,
  type ChurchData,
  type DocxSignature,
  type ReportContent,
  type ReportForDocx,
} from "@/lib/report-docx";
import fieldList from "@/lib/report-pdf-fields.json";

/** Where a template tag goes on the page. Points, origin at the bottom left. */
export interface PdfField {
  tag: string;
  /** Fixed text before the value, e.g. "Pastor: ". */
  prefix?: string;
  align: "left" | "center";
  /** Left edge, or the centre when align is "center". */
  x: number;
  /** Text baseline. */
  y: number;
  size: number;
  /** Room for the text inside its cell. */
  width: number;
}

const FIELDS = fieldList as PdfField[];
const TEMPLATE_PATH = path.join(process.cwd(), "public", "template", "REFC-template.pdf");

const MIN_FONT_SIZE = 6;
const EMU_PER_POINT = 12700;
// Height of Times above the baseline, relative to the font size.
const ASCENT = 0.891;

/**
 * The standard PDF fonts only have Western European characters, which cover
 * Portuguese. Others lose their accent if that helps, or become "?"; without
 * this, pdf-lib throws and one odd name would block the whole download.
 */
function printable(text: string, charset: Set<number>): string {
  const has = (s: string) => [...s].every((c) => charset.has(c.codePointAt(0)!));
  return [...text.normalize("NFC").replace(/\s+/g, " ")]
    .map((char) => {
      if (has(char)) return char;
      const base = char.normalize("NFD").replace(/\p{M}/gu, "");
      return has(base) ? base : "?";
    })
    .join("");
}

/** Shrinks text that is too wide for its cell; past the minimum size, cuts it with "…". */
function fitText(text: string, font: PDFFont, size: number, width: number): { text: string; size: number } {
  const natural = font.widthOfTextAtSize(text, size);
  if (natural <= width) return { text, size };
  const fitted = Math.max(Math.min(MIN_FONT_SIZE, size), (size * width) / natural);
  while (text.length > 1 && font.widthOfTextAtSize(text, fitted) > width + 0.01) {
    text = `${text.replace(/…$/, "").slice(0, -1).trimEnd()}…`;
  }
  return { text, size: fitted };
}

/** Every text on one page of a report, by tag. */
function pageValues(content: ReportContent, page: number): Record<string, string> {
  const values = { ...content.fields };
  for (let slot = 1; slot <= TITHERS_PER_PAGE; slot++) {
    const tither = content.tithers[page * TITHERS_PER_PAGE + slot - 1];
    values[`nomeDizimista${slot}`] = tither?.name ?? "";
    values[`valorDizimo${slot}`] = tither?.value ?? "";
  }
  for (const tag of REPEATED_TAGS) {
    content.repeated[tag].forEach((name, i) => (values[`${tag}${i + 1}`] = name));
  }
  return values;
}

/** One PDF with all the given reports, in order, ready to print. */
export async function generateReportsPdf(reports: ReportForDocx[], churchData: ChurchData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle("REFC - Relatório Estatístico e Financeiro de Culto");
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  const charset = new Set(font.getCharacterSet());
  // Embedded once and shared by all pages, like each signature below.
  const [form] = await pdf.embedPdf(fs.readFileSync(TEMPLATE_PATH));

  const images = new Map<string, PDFImage | null>();
  async function signatureImage(signature: DocxSignature): Promise<PDFImage | null> {
    const key = createHash("sha256").update(signature.data).digest("hex");
    let image = images.get(key);
    if (image === undefined) {
      // The upload only checks the PNG header. A damaged image leaves the space
      // blank to sign by hand, instead of blocking the report (or hanging
      // pdf-lib, see isIntactPng).
      if (isIntactPng(signature.data)) {
        image = await pdf.embedPng(signature.data);
      } else {
        console.error("Damaged signature image left out of the PDF");
        image = null;
      }
      images.set(key, image);
    }
    return image;
  }

  for (const report of reports) {
    const content = reportContent(report, churchData);
    for (let pageIndex = 0; pageIndex < content.numPages; pageIndex++) {
      const page = pdf.addPage([form.width, form.height]);
      page.drawPage(form);
      const values = pageValues(content, pageIndex);

      for (const field of FIELDS) {
        const signature = content.signatures[field.tag];
        if (signature) {
          const image = await signatureImage(signature);
          if (!image) continue;
          // Same size and place as the floating picture in the DOCX.
          const { width, height } = image.scaleToFit(
            SIGNATURE_MAX_WIDTH / EMU_PER_POINT,
            SIGNATURE_MAX_HEIGHT / EMU_PER_POINT
          );
          const lineTop = field.y + field.size * ASCENT;
          const centreY = lineTop - (LINE_HEIGHT / 2 + SIGNATURE_NUDGE_DOWN) / EMU_PER_POINT;
          page.drawImage(image, { x: field.x - width / 2, y: centreY - height / 2, width, height });
          continue;
        }

        const raw = `${field.prefix ?? ""}${values[field.tag] ?? ""}`;
        if (!raw) continue;
        const { text, size } = fitText(printable(raw, charset), font, field.size, field.width);
        const x = field.align === "center" ? field.x - font.widthOfTextAtSize(text, size) / 2 : field.x;
        page.drawText(text, { x, y: field.y, size, font });
      }
    }
  }
  return pdf.save();
}
