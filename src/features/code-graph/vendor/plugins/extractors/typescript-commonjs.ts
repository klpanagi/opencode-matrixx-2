import type { StructuralAnalysis } from "../../types.js";
import type { TreeSitterNode } from "./types.js";
import { createRequire } from "node:module";
import type { TypeScriptBindings } from "./typescript-bindings.js";

const require = createRequire(import.meta.url);

export function staticProperty(node: TreeSitterNode | null): string | undefined {
  if (!node) return undefined;
  if (["identifier", "property_identifier", "shorthand_property_identifier", "number"].includes(node.type)) return node.text;
  if (node.type === "string") {
    const typescript = require("typescript") as typeof import("typescript");
    const scanner = typescript.createScanner(typescript.ScriptTarget.Latest, false, typescript.LanguageVariant.Standard, node.text);
    if (scanner.scan() === typescript.SyntaxKind.StringLiteral) return scanner.getTokenValue();
  }
  if (node.type === "computed_property_name") return staticProperty(node.namedChildren.find(child => child.type === "string") ?? null);
  return undefined;
}

function member(node: TreeSitterNode | null): { object: TreeSitterNode; property: string } | undefined {
  if (!node || !["member_expression", "subscript_expression"].includes(node.type)) return undefined;
  const object = node.childForFieldName("object");
  const key = node.childForFieldName(node.type === "member_expression" ? "property" : "index");
  const property = node.type === "subscript_expression" && key?.type !== "string" ? undefined : staticProperty(key);
  return object && property !== undefined ? { object, property } : undefined;
}

export function commonJsExportName(node: TreeSitterNode | null, bindings?: TypeScriptBindings): string | undefined {
  const target = member(node);
  if (!target) return undefined;
  let base = target.object;
  while (member(base)) base = member(base)!.object;
  if (base.type !== "identifier" || bindings && !bindings.isUnbound(base.text, base)) return undefined;
  if (target.object.type === "identifier" && target.object.text === "module" && target.property === "exports") return "default";
  if (target.object.type === "identifier" && target.object.text === "exports") return target.property;
  const outer = member(target.object);
  if (outer?.object.type === "identifier" && outer.object.text === "module" && outer.property === "exports") return target.property;
  return undefined;
}

export function commonJsExports(node: TreeSitterNode, bindings?: TypeScriptBindings): StructuralAnalysis["exports"] {
  if (node.type !== "assignment_expression") return [];
  const name = commonJsExportName(node.childForFieldName("left"), bindings);
  const value = node.childForFieldName("right");
  if (name === undefined || !value) return [];
  const lineNumber = node.startPosition.row + 1;
  if (name !== "default") return [{ name, lineNumber, isDefault: false }];
  if (value.type === "object") {
    return value.namedChildren.flatMap(property => {
      const key = property.type === "shorthand_property_identifier" ? property
        : property.childForFieldName("key") ?? property.childForFieldName("name");
      const name = staticProperty(key);
      return name === undefined ? [] : [{ name, lineNumber: property.startPosition.row + 1, isDefault: false }];
    });
  }
  return [{ name: value.type === "identifier" ? value.text : "default", lineNumber, isDefault: true }];
}

export function requireBindings(node: TreeSitterNode): string[] {
  let value = node;
  while (value.parent && ["member_expression", "subscript_expression", "parenthesized_expression"].includes(value.parent.type)) value = value.parent;
  if (value.parent?.type !== "variable_declarator" || value.parent.childForFieldName("value")?.id !== value.id) return [];
  const binding = value.parent.childForFieldName("name");
  const names: string[] = [];
  const visit = (pattern: TreeSitterNode): void => {
    if (["identifier", "shorthand_property_identifier_pattern"].includes(pattern.type)) names.push(pattern.text);
    else if (pattern.type === "pair_pattern") {
      const value = pattern.childForFieldName("value");
      if (value) visit(value);
    } else if (["assignment_pattern", "object_assignment_pattern"].includes(pattern.type)) {
      const left = pattern.childForFieldName("left");
      if (left) visit(left);
    } else if (["object_pattern", "array_pattern", "rest_pattern"].includes(pattern.type)) {
      for (const child of pattern.namedChildren) visit(child);
    }
  };
  if (binding) visit(binding);
  return names;
}
