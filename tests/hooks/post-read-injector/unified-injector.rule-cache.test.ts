import { afterEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clearInjectedPaths } from "../../../src/hooks/directory-agents-injector/storage";
import { clearInjectedRules } from "../../../src/hooks/rules-injector/storage";
import { createUnifiedPostReadProcessor } from "../../../src/hooks/post-read-injector/injector";
import {
  createRuleFileCache,
  type RuleFileCache,
} from "../../../src/hooks/post-read-injector/rule-file-cache";

const sessions: string[] = [];
const roots: string[] = [];

function newSession(): string {
  const id = `post-read-rule-cache-${Date.now()}-${randomUUID()}`;
  sessions.push(id);
  return id;
}

afterEach(() => {
  while (sessions.length > 0) {
    const id = sessions.pop() as string;
    try {
      clearInjectedPaths(id);
    } catch {}
    try {
      clearInjectedRules(id);
    } catch {}
  }
  while (roots.length > 0) {
    const root = roots.pop() as string;
    try {
      rmSync(root, { recursive: true, force: true });
    } catch {}
  }
});

function passthroughTruncator() {
  return {
    truncate: async (_sessionID: string, content: string) => ({
      result: content,
      truncated: false,
    }),
  };
}

const RULE_BODY = "shared rule body\n";

function makeProject(): { root: string; file: string; otherFile: string } {
  const root = mkdtempSync(join(tmpdir(), "post-read-rule-cache-"));
  roots.push(root);
  mkdirSync(join(root, ".git"), { recursive: true });
  mkdirSync(join(root, "a", "b"), { recursive: true });
  mkdirSync(join(root, ".cursor", "rules"), { recursive: true });
  writeFileSync(
    join(root, ".cursor", "rules", "a.mdc"),
    `---\nalwaysApply: true\n---\n${RULE_BODY}`,
  );
  const file = join(root, "a", "b", "file.txt");
  writeFileSync(file, "hello\n");
  const otherFile = join(root, "a", "b", "other.txt");
  writeFileSync(otherFile, "world\n");
  return { root, file, otherFile };
}

function ruleSection(output: string): string {
  const start = output.indexOf("[Rule: ");
  expect(start).toBeGreaterThanOrEqual(0);
  return output.slice(start);
}

describe("createUnifiedPostReadProcessor rule content cache", () => {
  it("reads each rule file once per session across repeated injection passes", async () => {
    //#given a project with one always-apply cursor rule and a recording cache factory
    const { root, file, otherFile } = makeProject();
    const caches: RuleFileCache[] = [];
    const processor = createUnifiedPostReadProcessor({
      workspaceDirectory: root,
      truncator: passthroughTruncator(),
      createRuleFileCache: () => {
        const cache = createRuleFileCache();
        caches.push(cache);
        return cache;
      },
    });
    const sessionA = newSession();

    //#when the injector runs twice for one session
    const first = { title: file, output: "", metadata: {} };
    await processor.processFilePathForInjection(file, sessionA, first);
    const second = { title: otherFile, output: "", metadata: {} };
    await processor.processFilePathForInjection(otherFile, sessionA, second);

    //#then the rule is read once, not twice, and the second pass re-reads nothing
    expect(caches.length).toBe(1);
    expect(caches[0].stats().reads).toBe(1);
    expect(caches[0].stats().stats).toBeGreaterThan(1);
    expect(caches[0].stats().bytesRead).toBeGreaterThan(0);

    //#and the rule text injected in the first pass is the cached text
    const injected = ruleSection(first.output);
    const cached = caches[0].get(join(root, ".cursor", "rules", "a.mdc"));
    expect(cached).not.toBeNull();
    expect(cached?.body).toBe(RULE_BODY);
    expect(injected.endsWith(cached?.body ?? "")).toBe(true);

    //#and the second pass injects no duplicate rule text
    expect(second.output).toBe("");

    //#when a fresh session reads the same project
    const sessionB = newSession();
    const fresh = { title: file, output: "", metadata: {} };
    await processor.processFilePathForInjection(file, sessionB, fresh);

    //#then it pays its own single read and receives identical rule text
    expect(caches.length).toBe(2);
    expect(caches[1].stats().reads).toBe(1);
    expect(ruleSection(fresh.output)).toBe(ruleSection(first.output));
    expect(caches[0].stats().reads + caches[1].stats().reads).toBe(2);
  });
});

function makeWorkspaceLink(target: string): string {
  const parent = mkdtempSync(join(tmpdir(), "post-read-rule-link-"));
  roots.push(parent);
  const link = join(parent, "workspace");
  symlinkSync(target, link, "dir");
  return link;
}

function recordingFactory(target: RuleFileCache[]): () => RuleFileCache {
  return () => {
    const cache = createRuleFileCache();
    target.push(cache);
    return cache;
  };
}

describe("rule content cache guards", () => {
  it("injects once and reads once when two symlinked workspaces reach one rule file", async () => {
    //#given one real project reached through two symlinked workspace paths
    const { root } = makeProject();
    const linkA = makeWorkspaceLink(root);
    const linkB = makeWorkspaceLink(root);
    const cachesA: RuleFileCache[] = [];
    const cachesB: RuleFileCache[] = [];
    const processorA = createUnifiedPostReadProcessor({
      workspaceDirectory: linkA,
      truncator: passthroughTruncator(),
      createRuleFileCache: recordingFactory(cachesA),
    });
    const processorB = createUnifiedPostReadProcessor({
      workspaceDirectory: linkB,
      truncator: passthroughTruncator(),
      createRuleFileCache: recordingFactory(cachesB),
    });
    const sessionID = newSession();

    //#when each symlinked path drives the injector once for the same session
    const first = { title: join(linkA, "a", "b", "file.txt"), output: "", metadata: {} };
    await processorA.processFilePathForInjection(first.title, sessionID, first);
    const second = { title: join(linkB, "a", "b", "file.txt"), output: "", metadata: {} };
    await processorB.processFilePathForInjection(second.title, sessionID, second);

    //#then the rule is injected once and its content read once across both paths
    expect((first.output.match(/\[Rule: /g) ?? []).length).toBe(1);
    expect(first.output).toContain(RULE_BODY);
    expect(second.output).toBe("");
    expect(cachesA[0].stats().reads).toBe(1);
    expect(cachesB[0].stats().reads).toBe(0);
    expect(cachesA[0].stats().reads + cachesB[0].stats().reads).toBe(1);
  });

  it("suppresses a second rule whose body is identical at another real path", async () => {
    //#given two rule files with different frontmatter but identical bodies
    const { root, file } = makeProject();
    writeFileSync(
      join(root, ".cursor", "rules", "b.mdc"),
      `---
alwaysApply: true
description: twin
---
${RULE_BODY}`,
    );
    const caches: RuleFileCache[] = [];
    const processor = createUnifiedPostReadProcessor({
      workspaceDirectory: root,
      truncator: passthroughTruncator(),
      createRuleFileCache: recordingFactory(caches),
    });

    //#when injected once
    const output = { title: file, output: "", metadata: {} };
    await processor.processFilePathForInjection(file, newSession(), output);

    //#then both files are read but only one body is injected (contentHashes dedupe)
    expect((output.output.match(/\[Rule: /g) ?? []).length).toBe(1);
    expect(output.output).toContain(RULE_BODY);
    expect(caches[0].stats().reads).toBe(2);
  });

  it("drops the per-session rule cache on clearSessionCache", async () => {
    //#given a rule already injected for a session, with its content cached
    const root = mkdtempSync(join(tmpdir(), "post-read-rule-dispose-"));
    roots.push(root);
    mkdirSync(join(root, ".git"), { recursive: true });
    mkdirSync(join(root, "sub"), { recursive: true });
    mkdirSync(join(root, ".cursor", "rules"), { recursive: true });
    const rulePath = join(root, ".cursor", "rules", "a.mdc");
    writeFileSync(rulePath, '---\nglobs: "**/*.py"\n---\nAAAA\n');
    const caches: RuleFileCache[] = [];
    const processor = createUnifiedPostReadProcessor({
      workspaceDirectory: root,
      truncator: passthroughTruncator(),
      createRuleFileCache: recordingFactory(caches),
    });
    const sessionID = newSession();
    const first = { title: join(root, "sub", "file.py"), output: "", metadata: {} };
    await processor.processFilePathForInjection(first.title, sessionID, first);
    expect(ruleSection(first.output)).toContain("AAAA");
    expect(caches.length).toBe(1);
    expect(caches[0].stats().reads).toBe(1);

    //#when the rule changes and the session cache is disposed (compaction path)
    writeFileSync(rulePath, '---\nglobs: "**/*.py"\n---\nBBBB\n');
    clearInjectedRules(sessionID);
    processor.clearSessionCache(sessionID);

    //#then the same session builds a FRESH cache and injects the new body
    const second = { title: join(root, "sub", "file.py"), output: "", metadata: {} };
    await processor.processFilePathForInjection(second.title, sessionID, second);
    expect(caches.length).toBe(2);
    expect(caches[0]).not.toBe(caches[1]);
    expect(caches[1].stats().reads).toBe(1);
    expect(caches[0].stats().reads + caches[1].stats().reads).toBe(2);
    expect(ruleSection(second.output)).toContain("BBBB");
    expect(second.output).not.toContain("AAAA");
  });

  it("re-reads a same-byte-length rewrite and injects the new body", async () => {
    //#given a rule that only matches python files, cached by a non-matching read
    const root = mkdtempSync(join(tmpdir(), "post-read-rule-rewrite-"));
    roots.push(root);
    mkdirSync(join(root, ".git"), { recursive: true });
    mkdirSync(join(root, "sub"), { recursive: true });
    mkdirSync(join(root, ".cursor", "rules"), { recursive: true });
    const rulePath = join(root, ".cursor", "rules", "a.mdc");
    writeFileSync(rulePath, '---\nglobs: "**/*.py"\n---\nAAAA\n');
    const caches: RuleFileCache[] = [];
    const processor = createUnifiedPostReadProcessor({
      workspaceDirectory: root,
      truncator: passthroughTruncator(),
      createRuleFileCache: recordingFactory(caches),
    });
    const sessionID = newSession();
    const nonMatching = { title: join(root, "sub", "file.txt"), output: "", metadata: {} };
    await processor.processFilePathForInjection(nonMatching.title, sessionID, nonMatching);
    expect(nonMatching.output).toBe("");
    expect(caches[0].stats().reads).toBe(1);
    const beforeHash = caches[0].get(rulePath)?.contentHash;
    const beforeStat = statSync(rulePath);

    //#when the body is rewritten with identical byte length and mtime pinned back
    writeFileSync(rulePath, '---\nglobs: "**/*.py"\n---\nBBBB\n');
    const afterStat = statSync(rulePath);
    expect(afterStat.size).toBe(beforeStat.size);
    utimesSync(rulePath, new Date(beforeStat.atimeMs), new Date(beforeStat.mtimeMs));

    //#then the second pass re-reads exactly once and injects the NEW body
    const matching = { title: join(root, "sub", "file.py"), output: "", metadata: {} };
    await processor.processFilePathForInjection(matching.title, sessionID, matching);
    expect(caches[0].stats().reads).toBe(2);
    expect(ruleSection(matching.output)).toContain("BBBB");
    expect(matching.output).not.toContain("AAAA");
    expect(caches[0].get(rulePath)?.contentHash).not.toBe(beforeHash);
  });
});
