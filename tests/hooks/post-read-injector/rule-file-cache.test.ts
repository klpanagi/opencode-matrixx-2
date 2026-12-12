import { afterEach, describe, expect, it } from "bun:test";
import {
  mkdtempSync,
  rmSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRuleFileCache } from "../../../src/hooks/post-read-injector/rule-file-cache";

const dirs: string[] = [];

function makeDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "rule-file-cache-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop() as string;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {}
  }
});

const RULE_A = "---\ndescription: test rule\nalwaysApply: true\n---\nrule body line\n";

describe("createRuleFileCache", () => {
  it("reads and parses a rule file once for repeated gets", () => {
    //#given a temp rule file with frontmatter and body
    const dir = makeDir();
    const rulePath = join(dir, "a.mdc");
    writeFileSync(rulePath, RULE_A);
    const cache = createRuleFileCache();
    //#when the same real path is requested twice
    const first = cache.get(rulePath);
    const second = cache.get(rulePath);
    //#then one content read, two stat calls, parsed entry returned both times
    expect(cache.stats().reads).toBe(1);
    expect(cache.stats().stats).toBe(2);
    expect(cache.stats().bytesRead).toBe(Buffer.byteLength(RULE_A, "utf-8"));
    expect(first).not.toBeNull();
    expect(second).toEqual(first);
    expect(first?.body).toBe("rule body line\n");
    expect(first?.metadata.alwaysApply).toBe(true);
    expect(first?.metadata.description).toBe("test rule");
    expect(typeof first?.contentHash).toBe("string");
  });

  it("re-reads when mtime advances", () => {
    //#given a cached rule file
    const dir = makeDir();
    const rulePath = join(dir, "a.mdc");
    writeFileSync(rulePath, RULE_A);
    const cache = createRuleFileCache();
    const first = cache.get(rulePath);
    //#when the file is rewritten with a newer mtime
    writeFileSync(rulePath, "---\nalwaysApply: true\n---\nnew body\n");
    const future = new Date(Date.now() + 5000);
    utimesSync(rulePath, future, future);
    const second = cache.get(rulePath);
    //#then a second read yields a new body and content hash
    expect(cache.stats().reads).toBe(2);
    expect(second?.body).toBe("new body\n");
    expect(second?.contentHash).not.toBe(first?.contentHash);
  });

  it("re-reads when mtime advances even with an identical size", () => {
    //#given a cached rule file whose body is four bytes
    const dir = makeDir();
    const rulePath = join(dir, "a.mdc");
    writeFileSync(rulePath, "---\nalwaysApply: true\n---\nAAAA\n");
    const cache = createRuleFileCache();
    const first = cache.get(rulePath);
    const before = statSync(rulePath);

    //#when an equal-length body is written with a newer mtime
    writeFileSync(rulePath, "---\nalwaysApply: true\n---\nBBBB\n");
    const future = new Date(Date.now() + 5000);
    utimesSync(rulePath, future, future);
    const after = statSync(rulePath);

    //#then size is unchanged, so mtime alone invalidates the entry
    expect(after.size).toBe(before.size);
    expect(after.mtimeMs).not.toBe(before.mtimeMs);
    const second = cache.get(rulePath);
    expect(cache.stats().reads).toBe(2);
    expect(second?.body).toBe("BBBB\n");
    expect(second?.contentHash).not.toBe(first?.contentHash);
  });

  it("re-reads a same-size rewrite even when size is unchanged", () => {
    //#given a cached rule file whose body is four bytes
    const dir = makeDir();
    const rulePath = join(dir, "a.mdc");
    writeFileSync(rulePath, "---\nalwaysApply: true\n---\nAAAA\n");
    const cache = createRuleFileCache();
    const first = cache.get(rulePath);
    //#when the body is rewritten with identical byte length
    writeFileSync(rulePath, "---\nalwaysApply: true\n---\nBBBB\n");
    const second = cache.get(rulePath);
    //#then the stale entry is replaced with the new body and hash
    expect(cache.stats().reads).toBe(2);
    expect(second?.body).toBe("BBBB\n");
    expect(second?.body.length).toBe(first?.body.length);
    expect(second?.contentHash).not.toBe(first?.contentHash);
  });

  it("re-reads when only ctime changes (mtime and size pinned)", () => {
    //#given a rule file with a pinned integral-second mtime
    const dir = makeDir();
    const rulePath = join(dir, "a.mdc");
    writeFileSync(rulePath, "---\nalwaysApply: true\n---\nAAAA\n");
    const pinnedSeconds = 1_700_000_000;
    utimesSync(rulePath, pinnedSeconds, pinnedSeconds);
    const cache = createRuleFileCache();
    const first = cache.get(rulePath);
    const before = statSync(rulePath);

    //#when rewritten to an equal-length body and the mtime pinned back
    writeFileSync(rulePath, "---\nalwaysApply: true\n---\nBBBB\n");
    utimesSync(rulePath, pinnedSeconds, pinnedSeconds);
    const after = statSync(rulePath);

    //#then only ctime distinguishes the file: the entry is still replaced
    expect(after.size).toBe(before.size);
    expect(after.mtimeMs).toBe(before.mtimeMs);
    expect(after.ctimeMs).not.toBe(before.ctimeMs);
    const second = cache.get(rulePath);
    expect(cache.stats().reads).toBe(2);
    expect(second?.body).toBe("BBBB\n");
    expect(second?.contentHash).not.toBe(first?.contentHash);
  });

  it("returns null for a missing file without reading content", () => {
    //#given a cache and a path that does not exist
    const cache = createRuleFileCache();
    const missing = join(makeDir(), "absent.mdc");
    //#when requested
    const entry = cache.get(missing);
    //#then null, stat counted, no content read
    expect(entry).toBeNull();
    expect(cache.stats().stats).toBe(1);
    expect(cache.stats().reads).toBe(0);
    expect(cache.stats().bytesRead).toBe(0);
  });

  it("returns null after the cached file is deleted", () => {
    //#given a cached rule file
    const dir = makeDir();
    const rulePath = join(dir, "a.mdc");
    writeFileSync(rulePath, RULE_A);
    const cache = createRuleFileCache();
    expect(cache.get(rulePath)).not.toBeNull();
    //#when the file is deleted
    unlinkSync(rulePath);
    //#then get degrades to null and no extra read is counted
    expect(cache.get(rulePath)).toBeNull();
    expect(cache.stats().reads).toBe(1);
  });
});
