/**
 * Compact routing triggers for builtin skills.
 *
 * The full skill descriptions average ~283 chars each, which makes the builtin
 * skills table the single largest block in every agent prompt. A 3-6 word
 * trigger preserves routing signal at a fraction of the size. Triggers are
 * hand-authored because a mistyped or misleading phrase changes delegation
 * quality; keep them aligned with each skill's own description.
 */
export const SKILL_TRIGGERS: Record<string, string> = {
  playwright: "browser automation, screenshots, scraping",
  "frontend-ui-ux": "UI design, layouts, design systems",
  "docker-master": "Dockerfiles, container builds, Compose services",
  "git-master": "commits, rebasing, git history search",
  "dev-browser": "persistent-state browser automation, forms",
  "dsl-core": "DSL design, grammars, language workbenches",
  "dsl-grammar": "BNF/EBNF/PEG grammars, parsers",
  "dsl-codegen": "transpilers, multi-target code generators",
  "dsl-metamodel": "textX metamodels, PyEcore/EMF models",
  "dsl-tooling": "DSL IDE tooling, LSP servers",
  "dsl-textx-ecosystem": "textX language registration, generators",
  "dsl-pyecore-advanced": "PyEcore serialization, XMI/JSON resources",
  "dsl-model-transformation": "model transformations, M2M/M2T pipelines",
  "dsl-testing": "testing grammars, parsers, generators",
  "dsl-validation": "model validation, OCL constraints",
  "dsl-composition": "DSL composition, grammar evolution",
  "frontend-a11y": "accessibility audits, WCAG, keyboard navigation",
  "bdd-backend": "BDD contracts to API services",
  "bdd-contract": "Gherkin contracts, scenario annotations",
  "bdd-frontend": "BDD contracts to React components",
  "bdd-tests": "Cucumber E2E tests, page objects",
  "frontend-build-tooling": "Vite, Tailwind, build toolchains",
  "frontend-perf": "Core Web Vitals, Lighthouse optimization",
  "frontend-state-data": "state management, TanStack Query, forms",
  "frontend-testing": "Vitest, Playwright, component tests",
  "react-nextjs-patterns": "React/Next.js Server Components, Actions",
  "svelte-sveltekit-patterns": "Svelte 5 runes, SvelteKit loads",
  "document-reader": "PDF, DOCX, office document extraction",
  "security-core": "OWASP Top 10, vulnerability classification",
  "security-secrets": "secret scanning, leaked credentials",
  "security-sast": "Semgrep SAST, CWE review",
  "security-dast": "ZAP, Nuclei runtime testing",
  "security-dependencies": "CVE scans, SBOM, supply chain",
  "security-api": "API auth, CORS, rate limits",
  "security-audit": "full security audit, recon findings",
  "security-crypto": "crypto algorithms, encryption, key management",
  "security-infra": "Docker/Kubernetes hardening, IaC scanning",
  "security-review": "deprecated; route to security-audit",
  "tdd-enforcer": "TDD RED-GREEN-REFACTOR, test suites",
  "review-work": "post-implementation review, QA verification",
  "quality-gate": "lint, typecheck, tests, build",
  "software-dev": "feature development, structured workflow",
  "matrixx-self-config": "tune Matrixx agents, models, prompts",
  "rp-research": "deep research, multi-source exploration",
  "remove-ai-slops": "clean AI code slop, comments",
  "zeromq-core": "pyzmq contexts, sockets, transports",
  "zeromq-sockets-patterns": "ZeroMQ socket types, messaging topologies",
  "zeromq-advanced-reqrep": "ROUTER/DEALER, brokers, custom routing",
  "zeromq-reliability": "crash-safe messaging, slow consumers",
  "zeromq-pubsub": "XSUB/XPUB fan-out, data distribution",
  "zeromq-architecture": "large-scale ZeroMQ architecture, in-process",
  "zeromq-frameworks": "ZeroMQ framework patterns, distributed services",
  "python-asyncio": "asyncio connectors, market-data loops",
  "ccxt-rest": "ccxt REST market data, trading",
  "ccxt-pro-websockets": "ccxt.pro watch_* live streams",
  "market-data-bus": "ZeroMQ price wire contract, streaming",
  "market-data-architecture": "market-data pipeline, publisher topology",
  "market-data-robustness-review": "9-point market-data robustness checklist",
  "crypto-market-structure": "symbols, funding rates, basis calculations",
  "time-series-fundamentals": "ticks, bars, resampling, gaps, retention",
  "influxdb-timeseries": "InfluxDB buckets, measurements, client tuning",
  "grafana-dashboards": "Grafana dashboards, datasources, panels",
  "telegram-bot": "Telegram operator bot, commands, auth",
  "resilience-error-taxonomy": "retry, backoff, fail-fast doctrine",
  "resilience-failure-hunting": "resilience defects, typed outcomes, sweeps",
  "silent-failure-detection": "swallowed errors, masked alerts, reconciliation",
  "systematic-debugging": "root-cause debugging, flaky test isolation",
  "bug-fixing": "reproduced bug to candidate patch",
  "bug-hunting": "evidence-graded defect hunting, executable oracles",
  "data-quality-observability": "seq gaps, staleness, liveness counters",
}

const MAX_FALLBACK_WORDS = 8

/**
 * Maps a skill to its compact trigger. Unknown skills fall back to the first
 * sentence of their description, capped to the table cell budget.
 */
export function triggerFor(name: string, fallbackDescription: string): string {
  const mapped = SKILL_TRIGGERS[name]
  if (mapped) return mapped
  const firstClause = fallbackDescription.match(/^[^.]+\.?/)?.[0] ?? fallbackDescription
  return firstClause.trim().split(/\s+/).filter(Boolean).slice(0, MAX_FALLBACK_WORDS).join(" ")
}
