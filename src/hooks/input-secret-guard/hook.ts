import type { InputSecretGuardConfig } from "../../config/schema/security"
import { log } from "../../shared"
import { notify } from "../../shared/runtime/notify"
import type { NativePluginContext } from "../../shared/session/session-context-source"
import { parseLeadingSkillBlocks } from "../../shared/subagent/skill-block"
import { createSystemDirective, isSystemDirective } from "../../shared/text/system-directive"
import { extractPromptText } from "../keyword-detector/detector"
import { detectBlocklistSecrets, detectSecrets, hashFinding } from "./detector"
import {
  allowOnce,
  allowSession,
  consumeOneShot,
  isSessionAllowed,
} from "./session-allow-cache"

const ALLOW_ONCE_PATTERN = /^\s*"?allow once"?\s*$/i
const ALLOW_SESSION_PATTERN = /^\s*"?allow session"?\s*$/i

const pendingFindings = new Map<string, string[]>()

function buildRedactedPreview(findings: { ruleId: string; redacted: string }[]): string {
  const parts = findings.slice(0, 3).map((f) => `${f.ruleId}: ${f.redacted}`)
  if (findings.length > 3) parts.push(`+${findings.length - 3} more`)
  return parts.join(", ")
}

function injectDirective(
  parts: Array<{ type: string; text?: string; [key: string]: unknown }>,
  directive: string,
  position: "prepend" | "append",
): void {
  const textPartIndex = parts.findIndex((p) => p.type === "text" && p.text !== undefined)
  if (textPartIndex === -1) return
  const originalText = parts[textPartIndex].text ?? ""
  parts[textPartIndex].text =
    position === "prepend"
      ? `${directive}\n\n---\n\n${originalText}`
      : `${originalText}\n\n---\n\n${directive}`
}

function logSlowScan(sessionID: string, promptText: string, elapsedMs: number): void {
  if (promptText.length > 80 && elapsedMs > 50) {
    log("[input-secret-guard] Scan exceeded 50ms budget", {
      sessionID,
      elapsedMs,
      textLength: promptText.length,
    })
  }
}

export function createInputSecretGuardHook(_ctx: NativePluginContext, cfg?: InputSecretGuardConfig) {
  const enabled = cfg?.enabled ?? true
  const mode = cfg?.mode ?? "prompt"
  const blocklistMode = cfg?.blocklist_mode ?? "prompt"
  const warnlistMode = cfg?.warnlist_mode ?? "prompt"
  const allowlistPatterns = cfg?.allowlist_patterns ?? []
  const maxScanBytes = cfg?.detection?.max_scan_bytes ?? 64 * 1024
  const entropyThreshold = cfg?.detection?.entropy_threshold ?? 4.5

  return {
    "chat.message": async (
      input: { sessionID: string; agent?: string; model?: { providerID: string; modelID: string } },
      output: {
        message: Record<string, unknown>
        parts: Array<{ type: string; text?: string; [key: string]: unknown }>
      },
    ): Promise<void> => {
      if (!enabled) return

      const promptText = extractPromptText(output.parts)
      if (!promptText) return
      if (isSystemDirective(promptText)) return

      const trimmed = promptText.trim()

      if (ALLOW_ONCE_PATTERN.test(trimmed)) {
        const pending = pendingFindings.get(input.sessionID)
        if (pending) {
          for (const h of pending) allowOnce(input.sessionID, h)
          pendingFindings.delete(input.sessionID)
        }
        return
      }
      if (ALLOW_SESSION_PATTERN.test(trimmed)) {
        const pending = pendingFindings.get(input.sessionID)
        if (pending) {
          for (const h of pending) allowSession(input.sessionID, h)
          pendingFindings.delete(input.sessionID)
        }
        return
      }

      const start = performance.now()

      const parsed = parseLeadingSkillBlocks(promptText)
      const findings = detectSecrets(parsed.userText, {
        maxScanBytes,
        allowlist: allowlistPatterns,
        entropyThreshold,
      })
      if (parsed.hadSkillBlocks) {
        findings.push(
          ...detectBlocklistSecrets(parsed.skillText, {
            maxScanBytes,
            allowlist: allowlistPatterns,
          }),
        )
      }

      if (findings.length === 0) return

      const seenFindingHashes = new Set<string>()
      const uniqueFindings = findings.filter((f) => {
        const h = hashFinding(f.ruleId, f.redacted)
        if (seenFindingHashes.has(h)) return false
        seenFindingHashes.add(h)
        return true
      })

      const activeFindings = uniqueFindings.filter((f) => {
        const h = hashFinding(f.ruleId, f.redacted)
        if (isSessionAllowed(input.sessionID, h)) return false
        if (consumeOneShot(input.sessionID, h)) return false
        return true
      })

      if (activeFindings.length === 0) return

      const hasBlock = activeFindings.some((f) => f.severity === "block")
      const hasWarn = activeFindings.some((f) => f.severity === "warn")

      if (!hasBlock && hasWarn) {
        if (mode === "off" || warnlistMode === "off") {
          const elapsedMs = Math.round(performance.now() - start)
          log("[input-secret-guard] Warnlist suppressed (mode off)", {
            sessionID: input.sessionID,
            findingCount: activeFindings.length,
            elapsedMs,
          })
          return
        }

        const redactedPreview = buildRedactedPreview(activeFindings)
        const elapsedMs = Math.round(performance.now() - start)

        log("[input-secret-guard] Potential secret detected (advisory)", {
          sessionID: input.sessionID,
          findingCount: activeFindings.length,
          redactedPreview,
          elapsedMs,
        })

        notify(
          "warn",
          `🔒 Potential secret detected: Found ${activeFindings.length} potential secret(s) (${redactedPreview}). Advisory only — review and remove if unintended.`,
        )

        const directive = createSystemDirective("INPUT_SECRET_GUARD")
        injectDirective(
          output.parts,
          `${directive} ⚠️ Potential secret detected (${redactedPreview}). Advisory only — review and remove the secret if unintended; the message was sent.`,
          "append",
        )

        logSlowScan(input.sessionID, promptText, elapsedMs)

        return
      }

      let shouldPrompt = false
      let isHardBlock = false

      if (hasBlock) {
        if (blocklistMode === "block") {
          shouldPrompt = true
          isHardBlock = true
        } else {
          shouldPrompt = true
        }
      }

      if (!shouldPrompt) return

      const redactedPreview = buildRedactedPreview(activeFindings)
      const elapsedMs = Math.round(performance.now() - start)
      const findingHashes = activeFindings.map((f) => hashFinding(f.ruleId, f.redacted))
      pendingFindings.set(input.sessionID, findingHashes)

      log("[input-secret-guard] Potential secret detected", {
        sessionID: input.sessionID,
        findingCount: activeFindings.length,
        redactedPreview,
        elapsedMs,
      })

      const toastMessage = isHardBlock
        ? `Found ${activeFindings.length} potential secret(s) (${redactedPreview}). Blocked — remove or redact the secret and resend.`
        : `Found ${activeFindings.length} potential secret(s) (${redactedPreview}). Remove them or reply 'allow once' / 'allow session' to send.`

      notify("warn", `🔒 Potential secret detected: ${toastMessage}`)

      const directive = createSystemDirective("INPUT_SECRET_GUARD")
      const directiveNote = isHardBlock
        ? `⚠️ Potential secret detected (${redactedPreview}). Blocked — redact the secret and resend.`
        : `⚠️ Potential secret detected (${redactedPreview}). To send: reply "allow once" / "allow session" or remove the secret. Blocked until confirmed.`
      injectDirective(output.parts, `${directive} ${directiveNote}`, "prepend")

      logSlowScan(input.sessionID, promptText, elapsedMs)

      const errorMessage = isHardBlock
        ? `🔒 Potential secret detected — ${redactedPreview} — redact and resend.`
        : `🔒 Potential secret detected — ${redactedPreview} — reply 'allow once' / 'allow session' or redact and resend.`

      throw new Error(errorMessage)
    },
  }
}
