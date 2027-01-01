import type { TreeSitterNode as Node } from "./types.js";
import { getStringValue } from "./base-extractor.js";

interface Binding {
  role?: string;
  declaration?: Node;
  initializer?: Write;
  writes: Write[];
}

interface Write {
  node: Node;
  value?: Node;
  members: string[];
}

interface PropertyWrite extends Write {
  object: Node;
  property?: string;
}

interface Scope {
  parent?: Scope;
  functionScope: boolean;
  bindings: Map<string, Binding>;
}

const FUNCTIONS = new Set(["function_declaration", "generator_function_declaration", "function_expression", "generator_function", "arrow_function", "method_definition"]);
const CLASS_FIELDS = new Set(["public_field_definition", "field_definition"]);
const TRANSPARENT_VALUES = new Set(["parenthesized_expression", "as_expression", "satisfies_expression", "non_null_expression"]);
const UNCONDITIONAL_CONTEXTS = new Set(["variable_declarator", "lexical_declaration", "variable_declaration", "expression_statement", "export_statement", "statement_block", "program", "sequence_expression", ...TRANSPARENT_VALUES]);
const LOOPS = new Set(["for_statement", "for_in_statement", "while_statement", "do_statement"]);
const WRAPPERS = new Set(["memo", "forwardRef"]);
type Roles = ReadonlySet<string | undefined>;
const UNKNOWN: Roles = new Set([undefined]);

function propertyName(node: Node | null): string | undefined {
  if (node?.type === "string") return getStringValue(node);
  if (node?.type === "property_identifier") return node.text;
  if (node?.type === "computed_property_name") return propertyName(node.namedChildren[0] ?? null);
  return undefined;
}

function bindingNames(pattern: Node | null): string[] {
  if (!pattern) return [];
  if (["identifier", "shorthand_property_identifier_pattern"].includes(pattern.type)) return [pattern.text];
  if (pattern.type === "pair_pattern") return bindingNames(pattern.childForFieldName("value"));
  if (["assignment_pattern", "object_assignment_pattern"].includes(pattern.type)) return bindingNames(pattern.childForFieldName("left"));
  if (["required_parameter", "optional_parameter"].includes(pattern.type)) return bindingNames(pattern.childForFieldName("pattern") ?? pattern.childForFieldName("name"));
  if (["object_pattern", "array_pattern", "rest_pattern", "formal_parameters"].includes(pattern.type)) return pattern.namedChildren.flatMap(bindingNames);
  return [];
}

export function createTypeScriptBindings(root: Node) {
  const scopes = new Map<number, Scope>();
  const executionScopes = new Map<number, Node>();
  const declare = (scope: Scope, name: string, declaration: Node): void => {
    if (!scope.bindings.has(name)) scope.bindings.set(name, { declaration, writes: [] });
  };
  const walk = (node: Node, inherited: Scope, inheritedExecution: Node): void => {
    if (["function_declaration", "generator_function_declaration", "class_declaration"].includes(node.type)) {
      const name = node.childForFieldName("name");
      if (name) declare(inherited, name.text, node);
    }
    const functionScope = FUNCTIONS.has(node.type);
    const execution = functionScope ? node : inheritedExecution;
    executionScopes.set(node.id, execution);
    const scope = node !== root && (functionScope || ["statement_block", "switch_body", "catch_clause", "for_statement", "for_in_statement"].includes(node.type))
      ? { parent: inherited, functionScope, bindings: new Map<string, Binding>() } : inherited;
    scopes.set(node.id, scope);
    if (functionScope) {
      for (const name of bindingNames(node.childForFieldName("parameters") ?? node.childForFieldName("parameter"))) declare(scope, name, node);
      const name = node.childForFieldName("name");
      if (name && ["function_expression", "generator_function"].includes(node.type)) declare(scope, name.text, node);
    }
    if (node.type === "catch_clause") for (const name of bindingNames(node.childForFieldName("parameter"))) declare(scope, name, node);
    if (node.type === "for_in_statement") {
      const kind = node.childForFieldName("kind");
      if (kind) {
        let target = scope;
        if (kind.text === "var") while (!target.functionScope && target.parent) target = target.parent;
        for (const name of bindingNames(node.childForFieldName("left"))) declare(target, name, node);
      }
    }
    if (node.type === "variable_declarator") {
      let target = scope;
      if (node.parent?.type === "variable_declaration") while (!target.functionScope && target.parent) target = target.parent;
      const pattern = node.childForFieldName("name");
      for (const name of bindingNames(pattern)) declare(target, name, node);
    }
    if (node.type === "import_statement") {
      const source = node.childForFieldName("source");
      const react = source?.type === "string" && getStringValue(source) === "react";
      const clause = node.namedChildren.find(child => child.type === "import_clause");
      for (const child of clause?.namedChildren ?? []) {
        if (child.type === "identifier") scope.bindings.set(child.text, { role: react ? "namespace" : undefined, writes: [] });
        if (child.type === "namespace_import") {
          const name = child.namedChildren.find(part => part.type === "identifier");
          if (name) scope.bindings.set(name.text, { role: react ? "namespace" : undefined, writes: [] });
        }
        if (child.type === "named_imports") {
          for (const specifier of child.namedChildren) {
            const original = specifier.childForFieldName("name");
            const name = specifier.childForFieldName("alias") ?? original;
            if (name) scope.bindings.set(name.text, { role: react && WRAPPERS.has(original?.text ?? "") ? original?.text : undefined, writes: [] });
          }
        }
      }
    }
    const deferredValue = CLASS_FIELDS.has(node.type) && !node.children.some(child => child.type === "static")
      ? node.childForFieldName("value") : null;
    for (const child of node.namedChildren) walk(child, scope, child.id === deferredValue?.id ? child : execution);
  };
  walk(root, { functionScope: true, bindings: new Map() }, root);
  const lookup = (name: string, node: Node): Binding | undefined => {
    let scope = scopes.get(node.id);
    while (scope) {
      const binding = scope.bindings.get(name);
      if (binding) return binding;
      scope = scope.parent;
    }
    return undefined;
  };
  const globals = new Map<string, Binding>();
  const valueBinding = (name: string, node: Node): Binding => {
    const local = lookup(name, node);
    if (local) return local;
    let global = globals.get(name);
    if (!global) {
      global = { role: name === "React" ? "namespace" : WRAPPERS.has(name) || name === "require" ? name : undefined, writes: [] };
      globals.set(name, global);
    }
    return global;
  };
  const propertyWrites: PropertyWrite[] = [];
  const writtenBindings = new Set<Binding>();
  const recordWrite = (target: Node | null, write: Write): void => {
    if (!target) return;
    if (["identifier", "shorthand_property_identifier_pattern"].includes(target.type)) {
      const binding = valueBinding(target.text, target);
      if (write.node.type === "variable_declarator" && binding.declaration?.id === write.node.id) binding.initializer = write;
      else {
        binding.writes.push(write);
        writtenBindings.add(binding);
      }
    } else if (["member_expression", "subscript_expression"].includes(target.type)) {
      const object = target.childForFieldName("object");
      if (object) propertyWrites.push({ ...write, object, property: propertyName(target.childForFieldName("property") ?? target.childForFieldName("index")) });
    } else if (target.type === "object_pattern") {
      for (const child of target.namedChildren) {
        if (child.type === "shorthand_property_identifier_pattern") recordWrite(child, { ...write, members: [...write.members, child.text] });
        else recordWrite(child, write);
      }
    } else if (target.type === "pair_pattern") {
      const property = propertyName(target.childForFieldName("key"));
      recordWrite(target.childForFieldName("value"), property === undefined ? { ...write, value: undefined } : { ...write, members: [...write.members, property] });
    } else if (["assignment_pattern", "object_assignment_pattern"].includes(target.type)) {
      recordWrite(target.childForFieldName("left"), { ...write, value: undefined });
    } else if (["array_pattern", "rest_pattern"].includes(target.type)) {
      for (const child of target.namedChildren) recordWrite(child, { ...write, value: undefined });
    } else if (TRANSPARENT_VALUES.has(target.type)) {
      recordWrite(target.namedChildren[0] ?? null, write);
    }
  };
  const collectWrites = (node: Node): void => {
    if (node.type === "variable_declarator") {
      const value = node.childForFieldName("value");
      if (value) recordWrite(node.childForFieldName("name"), { node, value, members: [] });
    } else if (["assignment_expression", "augmented_assignment_expression", "for_in_statement"].includes(node.type)) {
      recordWrite(node.childForFieldName("left"), { node, value: node.type === "assignment_expression" ? node.childForFieldName("right") ?? undefined : undefined, members: [] });
    } else if (node.type === "update_expression" || (node.type === "unary_expression" && node.childForFieldName("operator")?.text === "delete")) {
      recordWrite(node.childForFieldName("argument"), { node, members: [] });
    }
    for (const child of node.namedChildren) collectWrites(child);
  };
  collectWrites(root);
  const byPosition = (left: Write, right: Write): number => left.node.endIndex - right.node.endIndex;
  for (const binding of writtenBindings) binding.writes.sort(byPosition);
  const propertyWritesByName = new Map<string, PropertyWrite[]>([...WRAPPERS].map(member => [member, []]));
  for (const write of propertyWrites.sort(byPosition)) {
    if (write.property === undefined) {
      for (const writes of propertyWritesByName.values()) writes.push(write);
    } else {
      propertyWritesByName.get(write.property)?.push(write);
    }
  }
  const executionScope = (node: Node): Node | undefined => executionScopes.get(node.id);
  const inRepeatedRegion = (loop: Node, node: Node): boolean => {
    const fields = loop.type === "for_in_statement" ? ["left", "body"] : ["condition", "increment", "body"];
    return fields.some(field => {
      const region = loop.childForFieldName(field);
      return region !== null && region.startIndex <= node.startIndex && node.endIndex <= region.endIndex;
    });
  };
  const precedes = (write: Write, read: Node): boolean => {
    if (executionScope(write.node) !== executionScope(read) || write.node.endIndex <= read.startIndex) return true;
    for (let ancestor: Node | null = write.node; ancestor && executionScope(ancestor) === executionScope(write.node); ancestor = ancestor.parent) {
      if (!LOOPS.has(ancestor.type)) continue;
      if (inRepeatedRegion(ancestor, read) && (write.node.id === ancestor.id || inRepeatedRegion(ancestor, write.node))) return true;
    }
    return false;
  };
  const dominates = (write: Write, read: Node): boolean => {
    if (executionScope(write.node) !== executionScope(read) || write.node.endIndex > read.startIndex) return false;
    const ancestors = new Set<number>();
    for (let ancestor: Node | null = read; ancestor; ancestor = ancestor.parent) ancestors.add(ancestor.id);
    let ancestor = write.node.parent;
    while (ancestor && !ancestors.has(ancestor.id)) {
      if (!UNCONDITIONAL_CONTEXTS.has(ancestor.type)) return false;
      ancestor = ancestor.parent;
    }
    return write.node.type !== "for_in_statement" && ancestor !== null && UNCONDITIONAL_CONTEXTS.has(ancestor.type);
  };
  const merge = (before: Roles, after: Roles): Roles => new Set([...before, ...after]);
  const resolvedValues = new Map<number, Roles>();
  const resolvingValues = new Set<number>();
  const selectMember = (roles: Roles, member: string, read: Node): Roles => {
    const selected = roles.has("namespace") ? memberRoles(member, read) : UNKNOWN;
    return roles.size === 1 ? selected : merge(selected, UNKNOWN);
  };
  const writtenRoles = (write: Write): Roles => {
    let roles = valueRoles(write.value ?? null);
    for (const member of write.members) roles = selectMember(roles, member, write.value ?? write.node);
    return roles;
  };
  const applyWrites = (initial: Roles, writes: Write[], read: Node): Roles => {
    let roles = initial;
    let deferred: Roles = new Set();
    for (const write of writes) {
      if (!precedes(write, read)) continue;
      const written = writtenRoles(write);
      if (executionScope(write.node) !== executionScope(read)) deferred = merge(deferred, written);
      else roles = dominates(write, read) ? written : merge(roles, written);
    }
    return merge(roles, deferred);
  };
  const bindingRoles = (binding: Binding, read: Node): Roles => {
    let initial = binding.initializer
      ? precedes(binding.initializer, read) ? writtenRoles(binding.initializer) : UNKNOWN
      : new Set([binding.role]);
    if (binding.initializer) {
      if (executionScope(binding.initializer.node) === executionScope(read)) {
        if (!dominates(binding.initializer, read)) initial = merge(initial, UNKNOWN);
      } else if (binding.initializer.node.parent?.type === "variable_declaration") {
        for (let ancestor: Node | null = binding.initializer.node.parent; ancestor && !FUNCTIONS.has(ancestor.type); ancestor = ancestor.parent) {
          if (!UNCONDITIONAL_CONTEXTS.has(ancestor.type)) initial = merge(initial, UNKNOWN);
        }
      }
    }
    return applyWrites(initial, binding.writes, read);
  };
  const resolvingMembers = new Map<string, Set<number>>();
  const memberRoles = (member: string, read: Node): Roles => {
    if (!WRAPPERS.has(member)) return UNKNOWN;
    let resolving = resolvingMembers.get(member);
    if (!resolving) {
      resolving = new Set();
      resolvingMembers.set(member, resolving);
    }
    if (resolving.has(read.id)) return UNKNOWN;
    resolving.add(read.id);
    let roles: Roles = new Set([member]);
    let deferred: Roles = new Set();
    for (const write of propertyWritesByName.get(member)!) {
      if (!precedes(write, read)) continue;
      const objects = valueRoles(write.object);
      if (!objects.has("namespace")) continue;
      const written = writtenRoles(write);
      if (executionScope(write.node) !== executionScope(read)) deferred = merge(deferred, written);
      else roles = objects.size === 1 && write.property === member && dominates(write, read) ? written : merge(roles, written);
    }
    resolving.delete(read.id);
    return merge(roles, deferred);
  };
  const valueRoles = (value: Node | null): Roles => {
    if (!value || resolvingValues.has(value.id)) return UNKNOWN;
    const cached = resolvedValues.get(value.id);
    if (cached) return cached;
    resolvingValues.add(value.id);
    let roles = UNKNOWN;
    if (value.type === "identifier") {
      roles = bindingRoles(valueBinding(value.text, value), value);
    } else if (TRANSPARENT_VALUES.has(value.type)) {
      roles = valueRoles(value.namedChildren[0] ?? null);
    } else if (["member_expression", "subscript_expression"].includes(value.type)) {
      const member = propertyName(value.childForFieldName("property") ?? value.childForFieldName("index"));
      if (member !== undefined) roles = selectMember(valueRoles(value.childForFieldName("object")), member, value);
    } else if (value.type === "call_expression") {
      const args = value.childForFieldName("arguments")?.namedChildren ?? [];
      const source = args[0];
      const callee = value.childForFieldName("function");
      if (callee?.type === "identifier" && callee.text === "require" && !lookup("require", value) && args.length === 1
        && source?.type === "string" && getStringValue(source) === "react") {
        const loader = valueRoles(callee);
        if (loader.size === 1 && loader.has("require")) roles = new Set(["namespace"]);
      }
    }
    resolvingValues.delete(value.id);
    resolvedValues.set(value.id, roles);
    return roles;
  };
  return {
    isUnbound: (name: string, node: Node) => !lookup(name, node),
    isReactWrapper(callee: Node | null): boolean {
      const roles = valueRoles(callee);
      return [...roles].every(role => WRAPPERS.has(role ?? ""));
    },
  };
}

export type TypeScriptBindings = ReturnType<typeof createTypeScriptBindings>;
