/// <reference types="bun-types" />

const encoder = new TextEncoder()

function escapePdfText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)")
}

function byteLength(value: string): number {
  return encoder.encode(value).length
}

export function buildPdf(text: string): Uint8Array {
  return buildPdfMultiPage([text])
}

export function buildPdfMultiPage(texts: string[]): Uint8Array {
  const pages = texts.length > 0 ? texts : [""]
  const pageCount = pages.length
  const fontObject = 3 + pageCount * 2
  const objects = new Map<number, string>()

  objects.set(1, "<< /Type /Catalog /Pages 2 0 R >>")
  const kids = pages.map((_, index) => `${3 + index * 2} 0 R`).join(" ")
  objects.set(2, `<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>`)
  objects.set(fontObject, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")

  pages.forEach((text, index) => {
    const pageObject = 3 + index * 2
    const contentObject = pageObject + 1
    objects.set(
      pageObject,
      [
        "<< /Type /Page",
        "/Parent 2 0 R",
        "/MediaBox [0 0 612 792]",
        `/Resources << /Font << /F1 ${fontObject} 0 R >> >>`,
        `/Contents ${contentObject} 0 R >>`,
      ].join(" "),
    )
    const stream = `BT /F1 24 Tf 72 720 Td (${escapePdfText(text)}) Tj ET`
    objects.set(contentObject, `<< /Length ${byteLength(stream)} >>\nstream\n${stream}\nendstream`)
  })

  let pdf = "%PDF-1.4\n"
  const offsets = new Map<number, number>()
  for (let objectNumber = 1; objectNumber <= fontObject; objectNumber++) {
    offsets.set(objectNumber, byteLength(pdf))
    const body = objects.get(objectNumber)
    if (body === undefined) {
      throw new Error(`pdf fixture: missing object ${objectNumber}`)
    }
    pdf += `${objectNumber} 0 obj\n${body}\nendobj\n`
  }

  const xrefOffset = byteLength(pdf)
  const xrefLines = ["xref", `0 ${fontObject + 1}`, "0000000000 65535 f "]
  for (let objectNumber = 1; objectNumber <= fontObject; objectNumber++) {
    const offset = offsets.get(objectNumber) ?? 0
    xrefLines.push(`${String(offset).padStart(10, "0")} 00000 n `)
  }
  pdf += `${xrefLines.join("\n")}\n`
  pdf += `trailer\n<< /Size ${fontObject + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`

  return encoder.encode(pdf)
}
