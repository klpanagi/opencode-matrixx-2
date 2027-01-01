import { existsSync } from "node:fs";
import { join } from "node:path";

export function resolveUaDirName(projectRoot: string): string {
  return existsSync(join(projectRoot, ".understand-anything")) ? ".understand-anything" : ".ua";
}

export function resolveUaDir(projectRoot: string): string {
  return join(projectRoot, resolveUaDirName(projectRoot));
}
