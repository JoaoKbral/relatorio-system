# PDF export

## What it does
Downloads service reports as PDF, ready to print, with the same look and signatures as the Word version. One report at a time (`/culto/[id]`, `/relatorios`, after saving a new report), or several as a single PDF, so a whole month prints in one go.

## Key files
- `lib/report-pdf.ts` - `generateReportsPdf(reports, churchData)`: draws values and signatures over the blank form with `pdf-lib`
- `lib/report-docx.ts` - `reportContent`: what is printed, by template tag, shared with the [DOCX export](docx-export.md)
- `public/template/REFC-template.pdf`, `lib/report-pdf-fields.json` - the blank form and the position of each tag. Both are generated; do not edit them
- `scripts/build-pdf-template.ts` - generates those two files from `REFC-template.docx`
- `lib/png-validate.ts` - `isIntactPng`, the check every signature passes before `pdf-lib` decodes it
- `app/api/relatorios/[id]/download/route.ts` - `?format=pdf` (DOCX without it)
- `app/api/relatorios/download-pdf/route.ts` - POST `{ ids }` (1-100) returns `REFC-relatorios.pdf`
- `lib/report-download.ts` - `loadSelectedReports`, shared by the PDF and ZIP routes

## How it works
The script uses Word to save the template as PDF twice: once with a short token in place of each tag, to read its position with `pdfjs-dist`, and once blank. At runtime each page is the blank form plus the texts at those positions. Pages follow the DOCX: 10 tithers per page, everything else repeated. The form and each distinct signature are embedded once per file, so many reports stay small.

## Decisions and gotchas
- **After changing `REFC-template.docx`, run the script and commit its output**: `npx tsx --conditions=react-server scripts/build-pdf-template.ts` (Windows with Microsoft Word). Otherwise the PDF silently keeps the old form.
- The DOCX is not converted on the server because the app runs on Vercel, which has neither Word nor LibreOffice.
- Never give `pdf-lib` an unchecked PNG. On a truncated one `embedPng` loops forever, hanging the whole server, and `try/catch` does not help. A damaged signature is left blank and logged.
- Text too wide for its cell shrinks down to 6pt and is then cut with "…" (the DOCX wraps instead).
- Values use the standard Times font, which only has Western European characters. Others lose their accent or print as "?".
- In a tag's paragraph, only fixed text before the tag is supported ("Pastor: {{...}}"); the script stops with an error otherwise.

## How to verify it
Run on 2026-12-08 with `next start`, a throwaway local PostgreSQL and Playwright: three signatures uploaded as JPG photos on `/pessoas/<id>/editar`, then reports with 12, 0 and 2 tithers downloaded through every PDF button except the one shown after saving a new report. The PDFs had 2, 1 and 1 pages, and "Baixar todos" gave one file with 4. Rendered to images, the first two reports differed from Word's own PDF of the DOCX in about 0.3% of the pixels or less. With a signature cut to 3000 bytes in the database, the PDF still downloaded. Without a session the route returns 401, with no ids 400, and with unknown ids 404.
