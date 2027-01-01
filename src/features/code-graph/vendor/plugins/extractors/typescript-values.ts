import type { TreeSitterNode as Node } from "./types.js";
import { getStringValue } from "./base-extractor.js";
import { commonJsExportName } from "./typescript-commonjs.js";
import { createTypeScriptBindings, type TypeScriptBindings } from "./typescript-bindings.js";

const VALUE_FUNCTIONS = new Set(["arrow_function", "function_expression", "function", "generator_function", "method_definition"]);
const TRANSPARENT_VALUES = new Set(["parenthesized_expression", "as_expression", "satisfies_expression", "non_null_expression"]);

export interface ValueFunction {
  name: string;
  node: Node;
  rangeNode: Node;
  declarator: Node;
}

/** 共享函数身份，使结构、调用关系和符号证据使用相同的 AST 节点。 */
export function extractValueFunctions(declaration: Node, bindings: TypeScriptBindings): ValueFunction[] {
  const functions: ValueFunction[] = [];
  const defaultValue = declaration.type === "export_statement" ? declaration.childForFieldName("value") : null;
  for (const declarator of defaultValue ? [declaration] : declaration.namedChildren) {
    const assignment = declarator.type === "assignment_expression";
    if (!defaultValue && !assignment && declarator.type !== "variable_declarator") continue;
    const binding = declarator.childForFieldName(assignment ? "left" : "name");
    const name = defaultValue ? "default" : assignment ? commonJsExportName(binding, bindings) : binding?.type === "identifier" ? binding.text : undefined;
    const value = defaultValue ?? declarator.childForFieldName(assignment ? "right" : "value");
    if (name === undefined || !value) continue;
    const pending = [{ node: value, path: assignment && name === "default" && value.type === "object" ? "" : name, bound: true }];
    while (pending.length) {
      const { node, path, bound } = pending.pop()!;
      if (VALUE_FUNCTIONS.has(node.type)) {
        functions.push({ name: path, node, rangeNode: bound ? declaration : node, declarator });
        continue;
      }
      const children: typeof pending = [];
      if (TRANSPARENT_VALUES.has(node.type)) {
        const expression = node.namedChildren[0];
        if (expression) children.push({ node: expression, path, bound });
      } else if (node.type === "object") {
        for (const field of node.namedChildren) {
          const key = field.childForFieldName("key") ?? field.childForFieldName("name");
          if (!key || !["property_identifier", "identifier", "string", "number"].includes(key.type)) continue;
          const property = key.type === "string" ? getStringValue(key) : key.text;
          const suffix = /^[A-Za-z_$][\w$]*$/.test(property) ? `${path ? "." : ""}${property}` : `[${JSON.stringify(property)}]`;
          const child = field.type === "method_definition" ? field : field.childForFieldName("value");
          if (child) children.push({ node: child, path: path + suffix, bound: false });
        }
      } else if (node.type === "array") {
        let index = 0;
        for (const child of node.children) {
          if (child.type === ",") index++;
          else if (child.isNamed && child.type !== "comment") children.push({ node: child, path: `${path}[${index}]`, bound: false });
        }
      } else if (node.type === "call_expression" || node.type === "new_expression") {
        const callee = node.childForFieldName("function");
        const component = node.type === "call_expression" && bindings.isReactWrapper(callee);
        const args = node.childForFieldName("arguments")?.namedChildren.filter(child => child.type !== "comment") ?? [];
        for (const [index, arg] of args.entries()) {
          const aliasesBinding = bound && component && index === 0;
          const container = args.length === 1 && ["object", "array"].includes(arg.type);
          children.push({ node: arg, path: aliasesBinding || container ? path : `${path}.arguments[${index}]`, bound: aliasesBinding });
        }
      }
      pending.push(...children.reverse());
    }
  }
  return functions;
}

export function collectValueFunctions(root: Node): Map<number, ValueFunction> {
  const values = new Map<number, ValueFunction>();
  const bindings = createTypeScriptBindings(root);
  for (const statement of root.namedChildren) {
    if (statement.type === "export_statement" && statement.childForFieldName("value")) {
      for (const value of extractValueFunctions(statement, bindings)) values.set(value.node.id, value);
      continue;
    }
    const declarations = statement.type === "export_statement" ? statement.namedChildren : [statement];
    for (const declaration of declarations) {
      if (!["lexical_declaration", "variable_declaration", "expression_statement"].includes(declaration.type)) continue;
      for (const value of extractValueFunctions(declaration, bindings)) values.set(value.node.id, value);
    }
  }
  return values;
}
