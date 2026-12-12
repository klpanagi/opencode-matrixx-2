import { access, readFile } from "node:fs/promises";
import { isDuplicateByContentHash } from "../rules-injector/matcher";
import type { UnifiedTruncator } from "./injector";
import type { RuleFileCache } from "./rule-file-cache";

export type RulesCache = { contentHashes: Set<string>; realPaths: Set<string> };

export async function readAgentsSection(
  agentsPath: string,
  sessionID: string,
  truncator: UnifiedTruncator,
): Promise<string | null> {
  const exists = await access(agentsPath).then(() => true).catch(() => false);
  if (!exists) return null;
  try {
    const content = await readFile(agentsPath, "utf-8");
    const { result, truncated } = await truncator.truncate(sessionID, content);
    const notice = truncated
      ? `\n\n[Note: Content was truncated to save context window space. For full context, please read the file directly: ${agentsPath}]`
      : "";
    return `[Directory Context: ${agentsPath}]\n${result}${notice}`;
  } catch {
    return null;
  }
}

export async function readRuleSection(
  realPath: string,
  rel: string,
  reason: string,
  sessionID: string,
  truncator: UnifiedTruncator,
  rulesCache: RulesCache,
  ruleFileCache: RuleFileCache,
): Promise<string | null> {
  try {
    const entry = ruleFileCache.get(realPath);
    if (!entry) return null;
    if (isDuplicateByContentHash(entry.contentHash, rulesCache.contentHashes)) return null;
    const { result, truncated } = await truncator.truncate(sessionID, entry.body);
    const notice = truncated
      ? `\n\n[Note: Content was truncated to save context window space. For full context, please read the file directly: ${rel}]`
      : "";
    rulesCache.contentHashes.add(entry.contentHash);
    return `[Rule: ${rel}]\n[Match: ${reason}]\n${result}${notice}`;
  } catch {
    return null;
  }
}
