import { describe, expect, test } from "bun:test";
import { AGENT_NAMES, validateConfig } from "../src/lib/config/validator";

describe("validateConfig", () => {
  test("accepts a minimal valid config", () => {
    expect(validateConfig({ tasks: { enabled: true } }).ok).toBe(true);
  });

  test("ignores unknown top-level keys (Zod strips them)", () => {
    expect(validateConfig({ not_a_real_key: true }).ok).toBe(true);
  });

  test("rejects a wrong value type", () => {
    const result = validateConfig({ tasks: { enabled: "yes" } });
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.path === "tasks.enabled")).toBe(true);
  });

  test("rejects an enum violation", () => {
    const result = validateConfig({ tasks: { scope: "elsewhere" } });
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.path === "tasks.scope")).toBe(true);
  });

  test("accepts every schema agent name, including mouse workers", () => {
    expect(AGENT_NAMES).toContain("mouse-source");
    const result = validateConfig({
      agents: { "mouse-source": { skills: ["git-master"], mode: "subagent" } },
    });
    expect(result.ok).toBe(true);
  });

  test("accepts partial nested objects that rely on Zod defaults", () => {
    const result = validateConfig({
      dcp: { enabled: false },
      security: { secret_scanning: { enabled: false } },
      categories: { construct: { model: "provider/model" } },
    });
    expect(result.ok).toBe(true);
  });

  test("rejects an unknown agent", () => {
    const result = validateConfig({ agents: { "not-an-agent": {} } });
    expect(result.ok).toBe(false);
    expect(result.errors[0]?.path).toBe("agents.not-an-agent");
  });
});
