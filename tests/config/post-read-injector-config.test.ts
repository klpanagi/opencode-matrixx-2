import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MatrixxConfigSchema } from "../../src/config/schema/matrixx-config";
import { PostReadInjectorConfigSchema } from "../../src/config/schema/post-read-injector";
import { createUnifiedPostReadProcessor } from "../../src/hooks/post-read-injector/injector";
import {
  createRuleFileCache,
  isRuleContentCacheEnabled,
  type RuleFileCache,
} from "../../src/hooks/post-read-injector/rule-file-cache";

const ENV_KEY = "MATRIXX_RULE_CONTENT_CACHE";
const savedEnv = process.env[ENV_KEY];
const roots: string[] = [];

afterEach(() => {
  if (savedEnv === undefined) {
    delete process.env[ENV_KEY];
  } else {
    process.env[ENV_KEY] = savedEnv;
  }
  while (roots.length > 0) {
    const root = roots.pop() as string;
    try {
      rmSync(root, { recursive: true, force: true });
    } catch {}
  }
});

function makeRule(): string {
  const root = mkdtempSync(join(tmpdir(), "post-read-config-"));
  roots.push(root);
  const rulePath = join(root, "a.mdc");
  writeFileSync(rulePath, "---\nalwaysApply: true\n---\nbody line\n");
  return rulePath;
}

function passthroughTruncator() {
  return {
    truncate: async (_sessionID: string, content: string) => ({
      result: content,
      truncated: false,
    }),
  };
}

describe("PostReadInjectorConfigSchema", () => {
  test("defaults rule_content_cache to true", () => {
    //#given an empty post_read_injector block
    const input = {};
    //#when parsed
    const result = PostReadInjectorConfigSchema.parse(input);
    //#then the cache is on by default
    expect(result.rule_content_cache).toBe(true);
  });

  test("accepts an explicit opt-out and rejects non-boolean values", () => {
    //#given an explicit false and an invalid string
    const valid = PostReadInjectorConfigSchema.safeParse({ rule_content_cache: false });
    const invalid = PostReadInjectorConfigSchema.safeParse({ rule_content_cache: "yes" });
    //#then only the boolean validates
    expect(valid.success).toBe(true);
    expect(valid.success && valid.data.rule_content_cache).toBe(false);
    expect(invalid.success).toBe(false);
  });

  test("registers as a top-level matrixx config block", () => {
    //#given a full config with the block
    const parsed = MatrixxConfigSchema.parse({ post_read_injector: { rule_content_cache: false } });
    //#then the block survives top-level parsing
    expect(parsed.post_read_injector?.rule_content_cache).toBe(false);
  });
});

describe("isRuleContentCacheEnabled", () => {
  test("defaults to enabled when neither config nor env says otherwise", () => {
    //#given no config and no env flag
    delete process.env[ENV_KEY];
    //#then the cache is enabled
    expect(isRuleContentCacheEnabled(undefined)).toBe(true);
    expect(isRuleContentCacheEnabled({ rule_content_cache: true })).toBe(true);
  });

  test("honours a config opt-out", () => {
    //#given no env flag and config false
    delete process.env[ENV_KEY];
    //#then the cache is disabled
    expect(isRuleContentCacheEnabled({ rule_content_cache: false })).toBe(false);
  });

  test("MATRIXX_RULE_CONTENT_CACHE=0 disables the cache over a config opt-in", () => {
    //#given the env kill switch and config true
    process.env[ENV_KEY] = "0";
    //#then the env flag wins
    expect(isRuleContentCacheEnabled({ rule_content_cache: true })).toBe(false);
    expect(isRuleContentCacheEnabled(undefined)).toBe(false);
  });

  test("MATRIXX_RULE_CONTENT_CACHE=false disables the cache", () => {
    //#given the textual env kill switch
    process.env[ENV_KEY] = "false";
    //#then the cache is disabled
    expect(isRuleContentCacheEnabled(undefined)).toBe(false);
  });

  test("other env values fall through to the config value", () => {
    //#given an unrelated env value and config false
    process.env[ENV_KEY] = "1";
    //#then the config decides
    expect(isRuleContentCacheEnabled({ rule_content_cache: false })).toBe(false);
    expect(isRuleContentCacheEnabled(undefined)).toBe(true);
  });
});

describe("createRuleFileCache flag", () => {
  test("re-reads on every get when the env kill switch is set", () => {
    //#given a cached rule file and the env kill switch
    const rulePath = makeRule();
    process.env[ENV_KEY] = "0";
    const cache = createRuleFileCache();
    //#when the same path is requested twice
    const first = cache.get(rulePath);
    const second = cache.get(rulePath);
    //#then both calls read content and return the same shape
    expect(cache.stats().reads).toBe(2);
    expect(cache.stats().stats).toBe(2);
    expect(first?.body).toBe("body line\n");
    expect(second?.body).toBe(first?.body);
    expect(second?.contentHash).toBe(first?.contentHash);
  });

  test("re-reads on every get when config disables the cache", () => {
    //#given a cached rule file and a config opt-out
    const rulePath = makeRule();
    delete process.env[ENV_KEY];
    const cache = createRuleFileCache({ config: { rule_content_cache: false } });
    //#when requested twice
    cache.get(rulePath);
    cache.get(rulePath);
    //#then no entry is reused
    expect(cache.stats().reads).toBe(2);
  });

  test("still caches when config enables it", () => {
    //#given a cached rule file and config opt-in
    const rulePath = makeRule();
    delete process.env[ENV_KEY];
    const cache = createRuleFileCache({ config: { rule_content_cache: true } });
    //#when requested twice
    cache.get(rulePath);
    cache.get(rulePath);
    //#then one content read is reused
    expect(cache.stats().reads).toBe(1);
  });
});

describe("injector config wiring", () => {
  test("forwards post_read_injector config to the cache factory", async () => {
    //#given an injector with a config block and a recording factory
    const captured: Array<{ rule_content_cache?: boolean } | undefined> = [];
    const factory = (config?: { rule_content_cache?: boolean }): RuleFileCache => {
      captured.push(config);
      return createRuleFileCache({ config });
    };
    const root = mkdtempSync(join(tmpdir(), "post-read-config-wiring-"));
    roots.push(root);
    const processor = createUnifiedPostReadProcessor({
      workspaceDirectory: root,
      truncator: passthroughTruncator(),
      postReadInjectorConfig: { rule_content_cache: false },
      createRuleFileCache: factory,
    });
    const file = join(root, "file.txt");
    writeFileSync(file, "x\n");

    //#when a pass runs
    expect(captured.length).toBe(0);
    await processor.processFilePathForInjection(file, "wiring-session", {
      title: file,
      output: "",
      metadata: {},
    });

    //#then the factory received the plugin config block
    expect(captured.length).toBe(1);
    expect(captured[0]).toEqual({ rule_content_cache: false });
  });
});
