import { closeSync, fstatSync, openSync, readFileSync, readSync } from "node:fs"
import { log, warn } from "../../shared/runtime/logger"
import { withTimeout } from "../../shared/runtime/with-timeout"
import type { NativePluginContext } from "../../shared/session/session-context-source"
import { fetchSessionMessages } from "../../shared/session/session-context-source"
import type { SessionMessage } from "../../shared/session/session-message"
import { contentOf, isAssistant } from "../../shared/session/session-message"
import { escapeRegExp as escapeRegex } from "../../shared/text/escape-regexp"
import { HOOK_NAME } from "./constants"

export type OpenCodeSessionMessage = SessionMessage

function buildPromisePattern(promise: string): RegExp {
	return new RegExp(`<promise>\\s*${escapeRegex(promise)}\\s*</promise>`, "is")
}

export const DEFAULT_COMPLETION_TAIL_BYTES = 65_536

const NEWLINE_BYTE = 0x0a

export type TranscriptScanMode = "tail" | "full" | "none"

/**
 * Outcome of one transcript scan. `bytesRead` is the total transcript content
 * read for the scan (the tail window on a hit, window + full file on a fallback,
 * 0 when the read fails); the one-byte boundary probe is metadata and is not
 * counted. `mode` describes the last read performed.
 */
export interface TranscriptScanResult {
	completed: boolean
	mode: TranscriptScanMode
	bytesRead: number
	jsonParses: number
}

interface TranscriptRead {
	content: string
	mode: "tail" | "full"
	bytesRead: number
}

interface LineScanResult {
	completed: boolean
	jsonParses: number
	unparseableLines: number
	totalLines: number
}

/**
 * Reads at most `windowBytes` from the end of the transcript. A file that fits the
 * window (or `windowBytes === 0`) is a single full read. A real tail window also
 * reads the byte before the window to tell whether the window starts on a line
 * boundary: an aligned first line is kept, a partial first line is discarded.
 */
function readTranscriptTail(path: string, windowBytes: number): TranscriptRead {
	const fd = openSync(path, "r")
	try {
		const size = fstatSync(fd).size
		if (windowBytes === 0 || size <= windowBytes) {
			const buffer = Buffer.alloc(size)
			const bytesRead = size > 0 ? readSync(fd, buffer, 0, size, 0) : 0
			return { content: buffer.subarray(0, bytesRead).toString("utf-8"), mode: "full", bytesRead }
		}
		const buffer = Buffer.alloc(windowBytes + 1)
		const readBytes = readSync(fd, buffer, 0, windowBytes + 1, size - windowBytes - 1)
		const aligned = buffer[0] === NEWLINE_BYTE
		const contentStart = aligned ? 1 : buffer.indexOf(NEWLINE_BYTE, 1) + 1
		return {
			content: contentStart === 0 ? "" : buffer.subarray(contentStart, readBytes).toString("utf-8"),
			mode: "tail",
			bytesRead: Math.max(0, readBytes - 1),
		}
	} finally {
		closeSync(fd)
	}
}

function scanTranscriptLines(content: string, pattern: RegExp): LineScanResult {
	const lines = content.split("\n").filter((line) => line.trim())
	let jsonParses = 0
	let unparseableLines = 0

	for (const line of lines) {
		jsonParses += 1
		try {
			const entry = JSON.parse(line) as { type?: string }
			if (entry.type === "user") continue
			if (pattern.test(line)) return { completed: true, jsonParses, unparseableLines, totalLines: lines.length }
		} catch {
			unparseableLines += 1
		}
	}

	return { completed: false, jsonParses, unparseableLines, totalLines: lines.length }
}

function logTranscriptReadFailure(error: unknown, transcriptPath: string): void {
	const code = (error as NodeJS.ErrnoException).code
	if (code === "ENOENT") {
		log(`[${HOOK_NAME}] Transcript not found; treating as incomplete`, { transcriptPath })
		return
	}
	warn(`[${HOOK_NAME}] Transcript unreadable; treating as incomplete`, {
		transcriptPath,
		code,
		reason: error instanceof Error ? error.message : String(error),
	})
}

function warnUnparseable(transcriptPath: string, scan: LineScanResult): void {
	if (scan.unparseableLines === 0) return
	warn(`[${HOOK_NAME}] Transcript had unparseable lines; completion scan may be incomplete`, {
		transcriptPath,
		unparseableLines: scan.unparseableLines,
		totalLines: scan.totalLines,
	})
}

export function scanTranscript(path: string, promise: string, tailBytes: number): TranscriptScanResult {
	const pattern = buildPromisePattern(promise)
	const windowBytes = tailBytes > 0 ? Math.trunc(tailBytes) : 0

	let tail: TranscriptRead
	try {
		tail = readTranscriptTail(path, windowBytes)
	} catch (error) {
		logTranscriptReadFailure(error, path)
		return { completed: false, mode: "none", bytesRead: 0, jsonParses: 0 }
	}

	const tailScan = scanTranscriptLines(tail.content, pattern)
	if (tailScan.completed) {
		return { completed: true, mode: tail.mode, bytesRead: tail.bytesRead, jsonParses: tailScan.jsonParses }
	}
	if (tail.mode === "full") {
		warnUnparseable(path, tailScan)
		return { completed: false, mode: "full", bytesRead: tail.bytesRead, jsonParses: tailScan.jsonParses }
	}

	// A tail miss on a larger file falls back to exactly one full scan; the API is never consulted here.
	let content: string
	try {
		content = readFileSync(path, "utf-8")
	} catch {
		return { completed: false, mode: "full", bytesRead: tail.bytesRead, jsonParses: tailScan.jsonParses }
	}
	const fullScan = scanTranscriptLines(content, pattern)
	if (!fullScan.completed) warnUnparseable(path, fullScan)
	return {
		completed: fullScan.completed,
		mode: "full",
		bytesRead: tail.bytesRead + Buffer.byteLength(content, "utf-8"),
		jsonParses: tailScan.jsonParses + fullScan.jsonParses,
	}
}

export function detectCompletionInTranscript(
	transcriptPath: string | undefined,
	promise: string,
	tailBytes: number = DEFAULT_COMPLETION_TAIL_BYTES,
): boolean {
	if (!transcriptPath) return false
	return scanTranscript(transcriptPath, promise, tailBytes).completed
}

export async function detectCompletionInSessionMessages(
	ctx: NativePluginContext,
	options: {
		sessionID: string
		promise: string
		apiTimeoutMs: number
		directory: string
		preFetchedMessages?: OpenCodeSessionMessage[]
	},
): Promise<boolean> {
	try {
		const messageArray: OpenCodeSessionMessage[] = options.preFetchedMessages
			? options.preFetchedMessages
			: await withTimeout(fetchSessionMessages(ctx, options.sessionID), options.apiTimeoutMs)

		const assistantMessages = messageArray.filter((msg) => isAssistant(msg))
		if (assistantMessages.length === 0) return false

		const pattern = buildPromisePattern(options.promise)
		for (let index = assistantMessages.length - 1; index >= 0; index -= 1) {
			const assistant = assistantMessages[index]
			let responseText = ""
			for (const part of contentOf(assistant)) {
				if (part.type !== "text") continue
				responseText += `${responseText ? "\n" : ""}${part.text ?? ""}`
			}

			if (pattern.test(responseText)) {
				return true
			}
		}

		return false
	} catch (err) {
		setTimeout(() => {
			log(`[${HOOK_NAME}] Session messages check failed`, {
				sessionID: options.sessionID,
				error: String(err),
			})
		}, 0)
		return false
	}
}

