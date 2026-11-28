import { readFileSync } from "node:fs"
import { extname } from "node:path"
import { extractText, getDocumentProxy } from "unpdf"
import { ERRORS, TYPESCRIPT_EXTENSIONS } from "../constants"
import {
  type ConverterBackend,
  type ConverterConvertOptions,
  DocumentToolError,
} from "../types"
import { htmlToText } from "./html"
import { docxToText, pptxToText, xlsxToText } from "./ooxml"

const OOXML_READERS: Record<string, (buffer: Uint8Array) => string> = {
  ".docx": docxToText,
  ".docm": docxToText,
  ".pptx": pptxToText,
  ".xlsx": xlsxToText,
  ".xlsm": xlsxToText,
}

const TEXT_EXTENSIONS = new Set([".csv", ".json", ".xml", ".txt", ".md", ".rst", ".yaml", ".yml"])

const encoder = new TextEncoder()

function invalidPages(spec: string): never {
  throw new DocumentToolError(
    "E_CONVERT",
    `document_to_markdown: invalid page selection "${spec}"; accepted format: 1-5,9 (1-based page numbers)`,
  )
}

function parsePageSelection(spec: string, totalPages: number): number[] {
  const selected = new Set<number>()
  for (const part of spec.split(",")) {
    const trimmed = part.trim()
    const match = /^(\d+)(?:-(\d+))?$/.exec(trimmed)
    if (!match) {
      invalidPages(spec)
    }
    const start = Number.parseInt(match[1] ?? "", 10)
    const end = match[2] === undefined ? start : Number.parseInt(match[2], 10)
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) {
      invalidPages(spec)
    }
    for (let page = start; page <= end; page++) {
      selected.add(page)
    }
  }
  const inRange = [...selected].filter((page) => page <= totalPages).sort((left, right) => left - right)
  if (inRange.length === 0) {
    throw new DocumentToolError(
      "E_CONVERT",
      `document_to_markdown: page selection "${spec}" is outside the document (${totalPages} pages)`,
    )
  }
  return inRange
}

async function pdfToText(absolutePath: string, pages: string | undefined): Promise<string> {
  const data = new Uint8Array(readFileSync(absolutePath))
  const pdf = await getDocumentProxy(data)
  const extracted = await extractText(pdf, { mergePages: false })
  const pageTexts = extracted.text
  const selected = pages === undefined ? null : parsePageSelection(pages, pageTexts.length)
  const numbered = pageTexts.map((text, index) => ({ page: index + 1, text: text.trim() }))
  const chosen = selected === null ? numbered : numbered.filter((item) => selected.includes(item.page))
  const withHeaders = selected !== null || pageTexts.length > 1
  const parts = chosen.map((item) => (withHeaders ? `## Page ${item.page}\n${item.text}` : item.text))
  return parts.length > 0 ? `${parts.join("\n\n")}\n` : ""
}

function ensureWithinLimit(text: string, maxBytes: number): string {
  const bytes = encoder.encode(text).byteLength
  if (bytes > maxBytes) {
    throw new DocumentToolError("E_TOO_LARGE", ERRORS.outputTooLarge(bytes, maxBytes))
  }
  return text
}

export class TypescriptBackend implements ConverterBackend {
  readonly name = "typescript"

  readonly supportedExtensions: readonly string[] = TYPESCRIPT_EXTENSIONS

  isAvailable(): boolean {
    return true
  }

  async convert(
    absolutePath: string,
    options: ConverterConvertOptions,
  ): Promise<string> {
    const extension = extname(absolutePath).toLowerCase()
    let text: string

    if (extension === ".pdf") {
      text = await pdfToText(absolutePath, options.pages)
    } else if (extension === ".htm" || extension === ".html") {
      text = htmlToText(readFileSync(absolutePath, "utf8"))
    } else if (extension in OOXML_READERS) {
      const reader = OOXML_READERS[extension]
      if (reader === undefined) {
        throw new DocumentToolError("E_CONVERT", ERRORS.unsupportedExtension(extension, this.supportedExtensions))
      }
      text = reader(new Uint8Array(readFileSync(absolutePath)))
    } else if (TEXT_EXTENSIONS.has(extension)) {
      text = readFileSync(absolutePath, "utf8")
    } else {
      throw new DocumentToolError(
        "E_CONVERT",
        ERRORS.unsupportedExtension(extension, this.supportedExtensions),
      )
    }

    return ensureWithinLimit(text, options.maxBytes)
  }
}
