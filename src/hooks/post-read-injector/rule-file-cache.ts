import { readFileSync, statSync } from "node:fs";
import type { PostReadInjectorConfig } from "../../config/schema/post-read-injector";
import { createContentHash } from "../rules-injector/matcher";
import { parseRuleFrontmatter } from "../rules-injector/parser";
import type { RuleMetadata } from "../rules-injector/types";

export type RuleFileCacheEntry = {
  body: string;
  metadata: RuleMetadata;
  contentHash: string;
};

export type RuleFileCacheStats = {
  stats: number;
  reads: number;
  bytesRead: number;
};

export type RuleFileCache = {
  get: (realPath: string) => RuleFileCacheEntry | null;
  stats: () => RuleFileCacheStats;
};

type CachedRuleFile = RuleFileCacheEntry & {
  mtimeMs: number;
  ctimeMs: number;
  size: number;
};

export type RuleFileCacheOptions = {
  config?: PostReadInjectorConfig;
};

/** Resolve the cache switch: env kill switch first, then config, then default-on. */
export function isRuleContentCacheEnabled(config?: PostReadInjectorConfig): boolean {
  const raw = process.env.MATRIXX_RULE_CONTENT_CACHE;
  if (raw === "0" || raw === "false") return false;
  return config?.rule_content_cache ?? true;
}

/**
 * Per-session cache of parsed rule file content keyed by real path.
 *
 * A candidate is read at most once per (realPath, mtimeMs, ctimeMs, size).
 * ctimeMs is part of the key because it changes on any in-place write even
 * when mtime granularity and file size collide.
 *
 * Fail-open: a missing file or an unreadable file degrades to null so callers
 * keep their existing catch -> null semantics. This function never throws.
 *
 * When the feature is disabled (`MATRIXX_RULE_CONTENT_CACHE=0` or config
 * `rule_content_cache: false`) every get() re-reads the file and returns the
 * same shape, restoring the exact pre-cache behaviour.
 */
export function createRuleFileCache(options?: RuleFileCacheOptions): RuleFileCache {
  const enabled = isRuleContentCacheEnabled(options?.config);
  const entries = new Map<string, CachedRuleFile>();
  const counters: RuleFileCacheStats = { stats: 0, reads: 0, bytesRead: 0 };

  function get(realPath: string): RuleFileCacheEntry | null {
    counters.stats += 1;

    let fileStat: ReturnType<typeof statSync>;
    try {
      fileStat = statSync(realPath);
    } catch {
      entries.delete(realPath);
      return null;
    }

    const cached = enabled ? entries.get(realPath) : undefined;
    if (
      cached &&
      cached.mtimeMs === fileStat.mtimeMs &&
      cached.ctimeMs === fileStat.ctimeMs &&
      cached.size === fileStat.size
    ) {
      return { body: cached.body, metadata: cached.metadata, contentHash: cached.contentHash };
    }

    let raw: string;
    try {
      raw = readFileSync(realPath, "utf-8");
    } catch {
      entries.delete(realPath);
      return null;
    }

    counters.reads += 1;
    counters.bytesRead += Buffer.byteLength(raw, "utf-8");

    try {
      const { body, metadata } = parseRuleFrontmatter(raw);
      const entry: CachedRuleFile = {
        mtimeMs: fileStat.mtimeMs,
        ctimeMs: fileStat.ctimeMs,
        size: fileStat.size,
        body,
        metadata,
        contentHash: createContentHash(body),
      };
      if (enabled) entries.set(realPath, entry);
      return { body: entry.body, metadata: entry.metadata, contentHash: entry.contentHash };
    } catch {
      entries.delete(realPath);
      return null;
    }
  }

  function stats(): RuleFileCacheStats {
    return { stats: counters.stats, reads: counters.reads, bytesRead: counters.bytesRead };
  }

  return { get, stats };
}
