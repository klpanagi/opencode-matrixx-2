import type { LanguageExtractor } from "./types.js";

const loaders: Record<string, () => Promise<LanguageExtractor>> = {
  typescript: async () => new (await import("./typescript-extractor.js")).TypeScriptExtractor(),
  python: async () => new (await import("./python-extractor.js")).PythonExtractor(),
  go: async () => new (await import("./go-extractor.js")).GoExtractor(),
  rust: async () => new (await import("./rust-extractor.js")).RustExtractor(),
  java: async () => new (await import("./java-extractor.js")).JavaExtractor(),
};

export async function loadExtractors(languages: string[]): Promise<LanguageExtractor[]> {
  const aliases: Record<string, string> = { javascript: "typescript" };
  const requested = new Set(languages.map(language => aliases[language] ?? language));
  return Promise.all([...requested].filter(language => Object.hasOwn(loaders, language)).map(language => loaders[language]()));
}
