import type { MatrixxConfig } from "../../config";
import { type PermissionRule, rule } from "../../shared/agent/permission-compat";
import { shouldBlockWebfetchViaPermission } from "../../shared/policy/context-mode-enforcement";
import {
  denyTodoPermissions,
  deriveTaskPermissions,
  fullTaskPermissions,
  taskStorePermissions,
} from "./task-permissions";

type AgentWithPermissions = { permissions?: PermissionRule[]; mode?: string };

/**
 * V1 denied these for every agent globally and named agents re-allowed them.
 * V2 has no global tool map, so the default-deny set is applied per agent here,
 * before the re-allows that follow. The V1 `LspHover`/`LspCodeActions`/
 * `LspCodeActionResolve` entries have no V2 successor.
 */
const globalDenies: PermissionRule[] = [
  rule("github_search", "deny"),
  rule("opencode_api", "deny"),
  rule("task", "deny"),
  rule("task_*", "deny"),
  rule("teammate", "deny"),
  ...denyTodoPermissions,
];

/**
 * Leaf workers track their own task-store records but never delegate through
 * either the legacy `task` tool or the native `subagent` tool.
 */
const mouseWorkerPermissions: PermissionRule[] = [
  ...taskStorePermissions,
  rule("task", "deny"),
  rule("subagent", "deny"),
];

function agentOverrides(questionEffect: "allow" | "deny"): Record<string, PermissionRule[]> {
  return {
    operator: [rule("github_search", "allow")],
    trinity: [rule("github_search", "allow")],
    construct: [rule("task", "deny"), rule("look_at", "deny")],
    niobe: [rule("opencode_api", "allow"), ...fullTaskPermissions],
    morpheus: [rule("opencode_api", "allow"), rule("question", questionEffect), ...fullTaskPermissions],
    keymaker: [rule("opencode_api", "allow"), rule("question", questionEffect), ...fullTaskPermissions],
    oracle: [rule("question", questionEffect), ...fullTaskPermissions],
    // Smith is byte-frozen by a locked-decision test; enforce its v2.7 read-only
    // execute deny here instead of editing its definition.
    smith: [rule("execute", "deny")],
    mouse: [...mouseWorkerPermissions],
    "mouse-construct": [...mouseWorkerPermissions],
    "mouse-source": [...mouseWorkerPermissions],
    "mouse-rabbit-hole": [...mouseWorkerPermissions],
    "mouse-glitch": [...mouseWorkerPermissions],
    "mouse-bullet-time": [...mouseWorkerPermissions],
    "mouse-blue-pill": [...mouseWorkerPermissions],
    "mouse-the-one": [...mouseWorkerPermissions],
    "mouse-transmission": [...mouseWorkerPermissions],
  };
}

export function applyToolConfig(params: {
  config: Record<string, unknown>;
  pluginConfig: MatrixxConfig;
  agentResult: Record<string, unknown>;
}): void {
  const isCliRunMode = process.env.OPENCODE_CLI_RUN_MODE === "true";
  const overrides = agentOverrides(isCliRunMode ? "deny" : "allow");
  const webfetchDeny = shouldBlockWebfetchViaPermission(params.pluginConfig.context_mode)
    ? [rule("webfetch", "deny")]
    : [];

  for (const [name, value] of Object.entries(params.agentResult)) {
    const agent = value as AgentWithPermissions | undefined;
    if (!agent || typeof agent !== "object") continue;

    const declared = agent.permissions ?? [];
    // A declared deny always wins over an explicit allow (issue #111
    // option b: the handler is fill-only and must not override). Explicit
    // denies (e.g. CLI-mode question deny) still apply over declared allows.
    const declaredDeny = new Set(
      declared.filter((r) => r.effect === "deny").map((r) => r.action),
    );
    const explicit = (overrides[name] ?? []).filter(
      (r) => !(r.effect === "allow" && declaredDeny.has(r.action)),
    );
    const declaredActions = new Set(declared.map((r) => r.action));
    const explicitActions = new Set(explicit.map((r) => r.action));

    // Fill-only: never restate an action the agent (or its override) declares.
    const derived = deriveTaskPermissions(agent).filter(
      (grant) => !explicitActions.has(grant.action) && !declaredActions.has(grant.action),
    );

    const allowed = new Set(
      [...declared, ...explicit, ...derived].filter((r) => r.effect === "allow").map((r) => r.action),
    );
    const covered = new Set([...declaredActions, ...explicitActions]);
    const baseline = globalDenies.filter((r) => !allowed.has(r.action) && !covered.has(r.action));

    // The host resolves permissions last-match-wins, so overrides and grants
    // must follow the baseline denies.
    agent.permissions = [...declared, ...baseline, ...derived, ...explicit, ...webfetchDeny];
  }
}
