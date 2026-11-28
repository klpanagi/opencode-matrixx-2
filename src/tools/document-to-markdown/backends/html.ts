import { decodeXmlEntities } from "./ooxml"

const SCRIPT_OR_STYLE = /<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi
const LINE_BREAKS = /<br\b[^>]*>/gi
const BLOCK_CLOSERS = /<\/?(?:p|div|li|h[1-6]|tr)\b[^>]*>/gi
const CELL_OPENERS = /<td\b[^>]*>/gi
const HEADER_CLOSER = /<\/th>/gi
const ANY_TAG = /<[^>]*>/g

export function htmlToText(html: string): string {
  const withoutNoise = html
    .replace(SCRIPT_OR_STYLE, "")
    .replace(LINE_BREAKS, "\n")
    .replace(BLOCK_CLOSERS, "\n")
    .replace(CELL_OPENERS, "\t")
    .replace(HEADER_CLOSER, "\t")
    .replace(ANY_TAG, "")

  const decoded = decodeXmlEntities(withoutNoise)
  const collapsed = decoded
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .replace(/^\n+/, "")
    .replace(/\n+$/, "")

  return collapsed.length > 0 ? `${collapsed}\n` : ""
}
