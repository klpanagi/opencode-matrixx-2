import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import * as fs from "node:fs";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findProjectRoot } from "../../../src/hooks/rules-injector/project-root-finder";
import {
  clearRuleDiscoveryCache,
  invalidateRuleDiscoveryCacheForPath,
} from "../../../src/hooks/rules-injector/rule-file-finder";

const MAX_PROJECT_ROOT_CACHE_ENTRIES = 256;

describe("findProjectRoot cache", () => {
  const createdDirs: string[] = [];

  function makeTempDir(name: string): string {
    const dir = join(
      tmpdir(),
      `project-root-cache-${name}-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2)}`
    );
    mkdirSync(dir, { recursive: true });
    createdDirs.push(dir);
    return dir;
  }

  function createProject(name: string): {
    projectRoot: string;
    rootFile: string;
    nestedFile: string;
  } {
    const projectRoot = makeTempDir(name);
    mkdirSync(join(projectRoot, ".git"), { recursive: true });
    const nestedDir = join(projectRoot, "src", "deep");
    mkdirSync(nestedDir, { recursive: true });
    const rootFile = join(projectRoot, "index.ts");
    const nestedFile = join(nestedDir, "index.ts");
    writeFileSync(rootFile, "code");
    writeFileSync(nestedFile, "code");
    return { projectRoot, rootFile, nestedFile };
  }

  beforeEach(() => {
    clearRuleDiscoveryCache();
  });

  afterEach(() => {
    clearRuleDiscoveryCache();
    for (const dir of createdDirs.splice(0)) {
      if (existsSync(dir)) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("serves a repeat lookup for the same start path with zero fs calls", () => {
    //#given
    const { projectRoot, nestedFile } = createProject("hit");
    expect(findProjectRoot(nestedFile)).toBe(projectRoot);

    //#when
    const existsSpy = spyOn(fs, "existsSync");
    const statSpy = spyOn(fs, "statSync");
    try {
      const second = findProjectRoot(nestedFile);

      //#then
      expect(second).toBe(projectRoot);
      expect(existsSpy.mock.calls.length).toBe(0);
      expect(statSpy.mock.calls.length).toBe(0);
    } finally {
      existsSpy.mockRestore();
      statSpy.mockRestore();
    }
  });

  it("forces a re-walk after clearRuleDiscoveryCache", () => {
    //#given
    const { projectRoot, nestedFile } = createProject("clear");
    expect(findProjectRoot(nestedFile)).toBe(projectRoot);

    //#when
    const existsSpy = spyOn(fs, "existsSync");
    const statSpy = spyOn(fs, "statSync");
    try {
      clearRuleDiscoveryCache();
      const afterClear = findProjectRoot(nestedFile);

      //#then
      expect(afterClear).toBe(projectRoot);
      expect(statSpy.mock.calls.length).toBeGreaterThan(0);
      expect(existsSpy.mock.calls.length).toBeGreaterThan(0);
    } finally {
      existsSpy.mockRestore();
      statSpy.mockRestore();
    }
  });

  it("caches distinct start paths in the same tree independently", () => {
    //#given
    const { projectRoot, rootFile, nestedFile } = createProject("distinct");
    expect(findProjectRoot(nestedFile)).toBe(projectRoot);

    //#when: a different start path in the same tree is not covered by the first
    const existsSpy = spyOn(fs, "existsSync");
    const statSpy = spyOn(fs, "statSync");
    try {
      expect(findProjectRoot(rootFile)).toBe(projectRoot);
      const firstWalkCalls =
        existsSpy.mock.calls.length + statSpy.mock.calls.length;
      expect(firstWalkCalls).toBeGreaterThan(0);

      existsSpy.mockClear();
      statSpy.mockClear();

      //#then: both start paths are cached independently
      expect(findProjectRoot(nestedFile)).toBe(projectRoot);
      expect(findProjectRoot(rootFile)).toBe(projectRoot);
      expect(existsSpy.mock.calls.length).toBe(0);
      expect(statSpy.mock.calls.length).toBe(0);
    } finally {
      existsSpy.mockRestore();
      statSpy.mockRestore();
    }
  });

  it("caches a null result when no project root exists", () => {
    //#given
    const isolated = makeTempDir("isolated");
    const file = join(isolated, "file.txt");
    writeFileSync(file, "content");
    expect(findProjectRoot(file)).toBeNull();

    //#when
    const existsSpy = spyOn(fs, "existsSync");
    const statSpy = spyOn(fs, "statSync");
    try {
      const second = findProjectRoot(file);

      //#then
      expect(second).toBeNull();
      expect(existsSpy.mock.calls.length).toBe(0);
      expect(statSpy.mock.calls.length).toBe(0);
    } finally {
      existsSpy.mockRestore();
      statSpy.mockRestore();
    }
  });

  it("bounds the cache and evicts the least recently used entry", () => {
    //#given: fill the cache to its 256-entry bound
    const { projectRoot } = createProject("bounded");
    const keys = Array.from(
      { length: MAX_PROJECT_ROOT_CACHE_ENTRIES },
      (_, index) => join(projectRoot, `entry-${index}.ts`)
    );
    for (const key of keys) {
      expect(findProjectRoot(key)).toBe(projectRoot);
    }

    // Refresh the oldest entry so the next eviction drops the second-oldest.
    expect(findProjectRoot(keys[0])).toBe(projectRoot);
    const overflowKey = join(projectRoot, "entry-overflow.ts");
    expect(findProjectRoot(overflowKey)).toBe(projectRoot);

    //#when
    const existsSpy = spyOn(fs, "existsSync");
    const statSpy = spyOn(fs, "statSync");
    try {
      //#then: the refreshed entry survived, the least recently used one did not
      expect(findProjectRoot(keys[0])).toBe(projectRoot);
      expect(
        existsSpy.mock.calls.length + statSpy.mock.calls.length
      ).toBe(0);

      expect(findProjectRoot(keys[1])).toBe(projectRoot);
      expect(
        existsSpy.mock.calls.length + statSpy.mock.calls.length
      ).toBeGreaterThan(0);
    } finally {
      existsSpy.mockRestore();
      statSpy.mockRestore();
    }
  });

  it("exports clearProjectRootCache which invalidates cached roots", async () => {
    //#given
    const { projectRoot, nestedFile } = createProject("exported-clear");
    expect(findProjectRoot(nestedFile)).toBe(projectRoot);
    const module = await import(
      "../../../src/hooks/rules-injector/project-root-finder"
    );
    const clear = (module as { clearProjectRootCache?: () => void })
      .clearProjectRootCache;
    expect(typeof clear).toBe("function");

    //#when
    const existsSpy = spyOn(fs, "existsSync");
    const statSpy = spyOn(fs, "statSync");
    try {
      clear?.();
      const afterClear = findProjectRoot(nestedFile);

      //#then
      expect(afterClear).toBe(projectRoot);
      expect(statSpy.mock.calls.length).toBeGreaterThan(0);
      expect(existsSpy.mock.calls.length).toBeGreaterThan(0);
    } finally {
      existsSpy.mockRestore();
      statSpy.mockRestore();
    }
  });

  it("forces a re-walk after watcher invalidation for a rule path", () => {
    //#given
    const { projectRoot, nestedFile } = createProject("invalidate");
    const rulePath = join(projectRoot, ".matrixx", "rules", "style.md");
    expect(findProjectRoot(nestedFile)).toBe(projectRoot);

    //#when
    const existsSpy = spyOn(fs, "existsSync");
    const statSpy = spyOn(fs, "statSync");
    try {
      invalidateRuleDiscoveryCacheForPath(rulePath);
      const afterInvalidate = findProjectRoot(nestedFile);

      //#then
      expect(afterInvalidate).toBe(projectRoot);
      expect(statSpy.mock.calls.length).toBeGreaterThan(0);
      expect(existsSpy.mock.calls.length).toBeGreaterThan(0);
    } finally {
      existsSpy.mockRestore();
      statSpy.mockRestore();
    }
  });
});
