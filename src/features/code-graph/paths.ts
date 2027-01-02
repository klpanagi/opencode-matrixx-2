import { realpathSync } from "node:fs"
import { basename, extname, isAbsolute, relative, resolve, sep } from "node:path"

function rootVariants(root: string): { lexical: string; real: string } {
  const lexical = resolve(root)
  try {
    return { lexical, real: realpathSync(lexical) }
  } catch {
    return { lexical, real: lexical }
  }
}

export function toPosix(path: string): string {
  return sep === "/" ? path : path.split(sep).join("/")
}

export function relationWithin(base: string, target: string): string | null {
  const rel = relative(base, target)
  if (rel === "") return ""
  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null
  return rel
}

export function toToolRelativePath(root: string, absolutePath: string): string {
  const target = isAbsolute(absolutePath) ? resolve(absolutePath) : resolve(root, absolutePath)
  const { lexical, real } = rootVariants(root)
  for (const base of [real, lexical]) {
    const rel = relationWithin(base, target)
    if (rel === null) continue
    return rel === "" ? "." : toPosix(rel)
  }
  const fallback = basename(absolutePath)
  return fallback === "" || isAbsolute(fallback) ? "." : fallback
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

export function scrubRoot(text: string, root: string): string {
  const { lexical, real } = rootVariants(root)
  const variants = new Set<string>()
  for (const value of [real, lexical]) {
    if (value.length < 2) continue
    variants.add(value)
    variants.add(value.replace(/\\/g, "/"))
    variants.add(value.replace(/\//g, "\\"))
  }
  if (variants.size === 0) return text
  const ordered = [...variants].sort((a, b) => b.length - a.length)
  const pattern = new RegExp(`(?:${ordered.map(escapeRegExp).join("|")})(?=$|[\\\\/\\s"'(),;:\\[\\]{}])`, "g")
  return text.replace(pattern, ".")
}

export function isUnderCodeGraphOutputDir(rootReal: string, candidate: string): boolean {
  const rel = relationWithin(resolve(rootReal), resolve(candidate))
  if (rel === null || rel === "") return false
  const posixRel = toPosix(rel)
  return posixRel === ".matrixx/code-graph" || posixRel.startsWith(".matrixx/code-graph/")
}

export function hasJsonExtension(output: string): boolean {
  return extname(output).toLowerCase() === ".json"
}
