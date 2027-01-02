import { BLOCKLIST_RULES, WARNLIST_HEURISTICS } from "./detection-rules"
import { hashFinding, redactMatch } from "./redactor"

export type Finding = {
  ruleId: string
  match: string
  redacted: string
  severity: "block" | "warn"
  start: number
  end: number
}

export type CompiledRule = {
  id: string
  severity: "block" | "warn"
  regex: RegExp
}

export function shannonEntropy(token: string): number {
  if (token.length === 0) return 0
  const freq = new Map<string, number>()
  for (const ch of token) freq.set(ch, (freq.get(ch) ?? 0) + 1)
  let entropy = 0
  for (const count of freq.values()) {
    const p = count / token.length
    entropy -= p * Math.log2(p)
  }
  return entropy
}

const COMPILED_BLOCKLIST = (() => {
  const list: CompiledRule[] = []
  for (const r of BLOCKLIST_RULES) {
    try {
      list.push({ id: r.id, severity: "block", regex: new RegExp(r.pattern, "g") })
    } catch {
      // Skip rules that cannot be compiled.
    }
  }
  return list
})()

const WARN_KEYWORD_REGEX = (() => {
  try {
    const heuristic = WARNLIST_HEURISTICS.find((r) => r.id === "generic-secret-assignment")
    return heuristic ? new RegExp(heuristic.pattern, "gi") : null
  } catch {
    return null
  }
})()

const ENTROPY_TOKEN_REGEX = /[A-Za-z0-9+/=]{20,64}|[a-f0-9]{32,64}/g

type ScanOptions = { maxScanBytes?: number; allowlist?: string[] }
type DetectorOptions = ScanOptions & { entropyThreshold?: number }

function compileAllowlist(patterns: string[]): RegExp[] {
  const allowlistRegexes: RegExp[] = []
  for (const p of patterns) {
    try {
      allowlistRegexes.push(new RegExp(p))
    } catch {
      // Ignore invalid allowlist patterns.
    }
  }
  return allowlistRegexes
}

function matchesAny(match: string, regexes: RegExp[]): boolean {
  for (const re of regexes) {
    if (re.test(match)) return true
  }
  return false
}

function prepareScan(
  text: string,
  opts: ScanOptions,
): { slice: string; allowlistRegexes: RegExp[] } | null {
  if (!text || text.length < 8) return null
  const maxBytes = opts.maxScanBytes ?? 64 * 1024
  const slice = text.length > maxBytes ? text.slice(0, maxBytes) : text
  const allowlistRegexes = compileAllowlist(opts.allowlist ?? [])
  return { slice, allowlistRegexes }
}

function scanBlocklist(slice: string, allowlistRegexes: RegExp[]): Finding[] {
  const findings: Finding[] = []
  const seen = new Set<string>()
  for (const rule of COMPILED_BLOCKLIST) {
    rule.regex.lastIndex = 0
    let m: RegExpExecArray | null
    // biome-ignore lint/suspicious/noAssignInExpressions: regex exec loop
    while ((m = rule.regex.exec(slice)) !== null) {
      const raw = m[0]
      if (!raw || raw.length < 4) continue
      if (matchesAny(raw, allowlistRegexes)) continue
      const key = `${rule.id}:${m.index}`
      if (seen.has(key)) continue
      seen.add(key)
      findings.push({
        ruleId: rule.id,
        match: raw,
        redacted: redactMatch(raw),
        severity: "block",
        start: m.index,
        end: m.index + raw.length,
      })
      if (m[0].length === 0) rule.regex.lastIndex++
    }
  }
  return findings
}

function hasSecretCandidateShape(candidate: string): boolean {
  if (/\d/.test(candidate)) return true
  if (candidate.length >= 16 && /[a-z]/.test(candidate) && /[A-Z]/.test(candidate)) return true
  return false
}

export function detectBlocklistSecrets(text: string, opts: ScanOptions = {}): Finding[] {
  const prepared = prepareScan(text, opts)
  if (!prepared) return []
  return scanBlocklist(prepared.slice, prepared.allowlistRegexes)
}

export function detectSecrets(text: string, opts: DetectorOptions = {}): Finding[] {
  const prepared = prepareScan(text, opts)
  if (!prepared) return []
  const { slice, allowlistRegexes } = prepared
  const entropyThreshold = opts.entropyThreshold ?? 4.5

  const findings: Finding[] = scanBlocklist(slice, allowlistRegexes)

  if (findings.length === 0 && WARN_KEYWORD_REGEX) {
    const seen = new Set<string>()
    WARN_KEYWORD_REGEX.lastIndex = 0
    let m: RegExpExecArray | null
    // biome-ignore lint/suspicious/noAssignInExpressions: regex exec loop
    while ((m = WARN_KEYWORD_REGEX.exec(slice)) !== null) {
      const raw = m[0]
      if (!raw || raw.length < 8) continue
      const candidate = m[2] ?? raw
      if (candidate.length < 8 || candidate.length > 64) continue
      if (!hasSecretCandidateShape(candidate)) continue
      if (matchesAny(raw, allowlistRegexes)) continue
      const key = `warn:${m.index}`
      if (seen.has(key)) continue
      seen.add(key)
      findings.push({
        ruleId: "generic-secret-assignment",
        match: raw,
        redacted: redactMatch(raw),
        severity: "warn",
        start: m.index,
        end: m.index + raw.length,
      })
      if (m[0].length === 0) WARN_KEYWORD_REGEX.lastIndex++
    }
  }

  if (findings.length === 0) {
    const seen = new Set<string>()
    ENTROPY_TOKEN_REGEX.lastIndex = 0
    let m: RegExpExecArray | null
    // biome-ignore lint/suspicious/noAssignInExpressions: regex exec loop
    while ((m = ENTROPY_TOKEN_REGEX.exec(slice)) !== null) {
      const raw = m[0]
      if (raw.length < 20) continue
      if (matchesAny(raw, allowlistRegexes)) continue
      const entropy = shannonEntropy(raw)
      if (entropy < entropyThreshold) continue
      const key = `entropy:${m.index}`
      if (seen.has(key)) continue
      seen.add(key)
      findings.push({
        ruleId: "high-entropy-token",
        match: raw,
        redacted: redactMatch(raw),
        severity: "warn",
        start: m.index,
        end: m.index + raw.length,
      })
      if (findings.length >= 10) break
      if (m[0].length === 0) ENTROPY_TOKEN_REGEX.lastIndex++
    }
  }

  return findings
}

export { hashFinding, redactMatch }
