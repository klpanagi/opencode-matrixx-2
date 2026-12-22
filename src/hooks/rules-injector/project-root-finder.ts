import { existsSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { PROJECT_MARKERS } from "./constants";

const projectRootCache = new Map<string, string | null>();
const MAX_PROJECT_ROOT_CACHE_ENTRIES = 256;

export function clearProjectRootCache(): void {
  projectRootCache.clear();
}

/**
 * Find project root by walking up from startPath.
 * Checks for PROJECT_MARKERS (.git, pyproject.toml, package.json, etc.)
 *
 * @param startPath - Starting path to search from (file or directory)
 * @returns Project root path or null if not found
 */
export function findProjectRoot(startPath: string): string | null {
  const cacheKey = resolve(startPath);
  const cached = projectRootCache.get(cacheKey);
  if (cached !== undefined) {
    projectRootCache.delete(cacheKey);
    projectRootCache.set(cacheKey, cached);
    return cached;
  }

  let current: string;

  try {
    const stat = statSync(startPath);
    current = stat.isDirectory() ? startPath : dirname(startPath);
  } catch {
    current = dirname(startPath);
  }

  let root: string | null = null;
  while (true) {
    for (const marker of PROJECT_MARKERS) {
      const markerPath = join(current, marker);
      if (existsSync(markerPath)) {
        root = current;
        break;
      }
    }
    if (root !== null) break;

    const parent = dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }

  projectRootCache.set(cacheKey, root);
  if (projectRootCache.size > MAX_PROJECT_ROOT_CACHE_ENTRIES) {
    const oldestKey = projectRootCache.keys().next().value;
    if (oldestKey !== undefined) {
      projectRootCache.delete(oldestKey);
    }
  }

  return root;
}
