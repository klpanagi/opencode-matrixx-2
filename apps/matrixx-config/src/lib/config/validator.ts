import schemaJson from "./schema.json";

export interface ValidationError {
  path: string;
  message: string;
  value?: unknown;
}

export interface ValidationResult {
  ok: boolean;
  errors: ValidationError[];
}

interface JsonSchema {
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  anyOf?: JsonSchema[];
  allOf?: JsonSchema[];
  items?: JsonSchema;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean | JsonSchema;
  propertyNames?: JsonSchema;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  description?: string;
}

const ROOT = schemaJson as JsonSchema;

function typeOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function matchesType(value: unknown, type: string): boolean {
  switch (type) {
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "object":
      return (
        value !== null && typeof value === "object" && !Array.isArray(value)
      );
    case "array":
      return Array.isArray(value);
    default:
      return typeof value === type;
  }
}

/** A required key is optional at runtime when Zod supplies a default. */
function isImplicitlyOptional(prop: JsonSchema | undefined): boolean {
  if (!prop) return false;
  if ("default" in prop) return true;
  if (
    prop.type === "object" &&
    Array.isArray(prop.required) &&
    prop.required.length > 0
  ) {
    const childProps = prop.properties ?? {};
    return prop.required.every(
      (key) =>
        childProps[key] !== undefined &&
        "default" in (childProps[key] as object),
    );
  }
  return false;
}

function label(path: string): string {
  return path.length > 0 ? path : "config";
}

function validateNode(
  schema: JsonSchema,
  value: unknown,
  path: string,
  errors: ValidationError[],
): void {
  if (!schema || typeof schema !== "object") return;

  if ("const" in schema && !deepEqual(schema.const, value)) {
    errors.push({
      path,
      message: `${label(path)} must equal ${JSON.stringify(schema.const)}`,
      value,
    });
    return;
  }

  if (schema.enum && !schema.enum.some((item) => deepEqual(item, value))) {
    errors.push({
      path,
      message: `${label(path)} must be one of: ${schema.enum
        .map((v) => JSON.stringify(v))
        .join(", ")}`,
      value,
    });
    return;
  }

  if (schema.anyOf && schema.anyOf.length > 0) {
    const matched = schema.anyOf.some((branch) => {
      const branchErrors: ValidationError[] = [];
      validateNode(branch, value, path, branchErrors);
      return branchErrors.length === 0;
    });
    if (!matched) {
      errors.push({
        path,
        message:
          schema.description ??
          `${label(path)} does not match any allowed variant`,
        value,
      });
      return;
    }
  }

  if (schema.allOf) {
    for (const branch of schema.allOf)
      validateNode(branch, value, path, errors);
  }

  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => matchesType(value, t))) {
      errors.push({
        path,
        message: `${label(path)} must be ${types.join(" or ")} (got ${typeOf(value)})`,
        value,
      });
      return;
    }
  }

  if (matchesType(value, "object")) {
    const obj = value as Record<string, unknown>;
    const properties = schema.properties ?? {};

    for (const required of schema.required ?? []) {
      // Zod `.default()` / `.prefault({})` make a key optional at runtime even
      // though the generated JSON Schema lists it as required. Skip such keys.
      if (isImplicitlyOptional(properties[required])) {
        continue;
      }
      if (!(required in obj) || obj[required] === undefined) {
        errors.push({
          path: joinPath(path, required),
          message: `${joinPath(path, required)} is required`,
        });
      }
    }

    for (const [key, child] of Object.entries(obj)) {
      if (child === undefined) continue;
      const childPath = joinPath(path, key);
      if (properties[key]) {
        validateNode(properties[key], child, childPath, errors);
      } else if (schema.additionalProperties === false) {
        // Zod strips unknown keys at the config root; only flag unknown keys
        // inside known objects (agents, categories, nested settings).
        if (path === "") continue;
        errors.push({
          path: childPath,
          message: `Unknown property "${key}"`,
          value: child,
        });
      } else if (
        schema.additionalProperties &&
        typeof schema.additionalProperties === "object"
      ) {
        validateNode(schema.additionalProperties, child, childPath, errors);
      } else if (schema.propertyNames) {
        validateNode(schema.propertyNames, key, childPath, errors);
      }
    }
    return;
  }

  if (Array.isArray(value)) {
    if (schema.items) {
      value.forEach((item, index) =>
        validateNode(
          schema.items as JsonSchema,
          item,
          `${path}[${index}]`,
          errors,
        ),
      );
    }
    return;
  }

  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum)
      errors.push({
        path,
        message: `${label(path)} must be ≥ ${schema.minimum}`,
        value,
      });
    if (schema.maximum !== undefined && value > schema.maximum)
      errors.push({
        path,
        message: `${label(path)} must be ≤ ${schema.maximum}`,
        value,
      });
    if (
      schema.exclusiveMinimum !== undefined &&
      value <= schema.exclusiveMinimum
    )
      errors.push({
        path,
        message: `${label(path)} must be > ${schema.exclusiveMinimum}`,
        value,
      });
    if (
      schema.exclusiveMaximum !== undefined &&
      value >= schema.exclusiveMaximum
    )
      errors.push({
        path,
        message: `${label(path)} must be < ${schema.exclusiveMaximum}`,
        value,
      });
    return;
  }

  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength)
      errors.push({
        path,
        message: `${label(path)} must be at least ${schema.minLength} characters`,
        value,
      });
    if (schema.maxLength !== undefined && value.length > schema.maxLength)
      errors.push({
        path,
        message: `${label(path)} must be at most ${schema.maxLength} characters`,
        value,
      });
    if (schema.pattern) {
      try {
        if (!new RegExp(schema.pattern).test(value))
          errors.push({
            path,
            message: `${label(path)} does not match ${schema.pattern}`,
            value,
          });
      } catch {
        /* invalid pattern in schema — ignore */
      }
    }
  }
}

function joinPath(path: string, key: string): string {
  return path.length > 0 ? `${path}.${key}` : key;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (typeof a !== "object" || a === null || b === null) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

export function validateConfig(data: unknown): ValidationResult {
  const errors: ValidationError[] = [];
  validateNode(ROOT, data, "", errors);
  return { ok: errors.length === 0, errors };
}

/** Canonical agent names derived from the schema — never hand-maintained. */
export const AGENT_NAMES: string[] = Object.keys(
  (ROOT.properties?.agents?.properties ?? {}) as Record<string, unknown>,
);

export const CATEGORY_FIELDS: string[] = Object.keys(
  (ROOT.properties?.categories?.properties ?? {}) as Record<string, unknown>,
);
