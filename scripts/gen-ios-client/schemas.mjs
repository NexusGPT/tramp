// JSON Schema (the subset zod 4 writes) → Swift declarations.
import { ident, pascal, camel, lit, doc, swiftName } from "./names.mjs";
import { emitStruct } from "./struct.mjs";
import { declUnion } from "./union.mjs";

let taken = new Set();
let current = null;
/** Reserves every component name first, so a nested type never takes a component's name. */
export function resetNames(componentNames = []) { taken = new Set(componentNames); current = null; }

function claim(name) {
  if (name === current) { current = null; return name; }
  let n = name;
  for (let i = 2; taken.has(n); i += 1) n = `${name}${i}`;
  taken.add(n);
  return n;
}

const refName = (ref) => swiftName(ref.split("/").pop());
const isNull = (s) => s && s.type === "null";

/** The Swift type of `schema`; nested declarations go to `sink`. Returns { type, nullable, constValue }. */
export function typeOf(schema, hint, sink) {
  if (!schema || Object.keys(schema).filter((k) => k !== "description").length === 0) return { type: "JSONValue", nullable: false };
  if (schema.$ref) return { type: refName(schema.$ref), nullable: false };
  if (schema.anyOf) {
    const parts = schema.anyOf.filter((s) => !isNull(s));
    const nullable = parts.length < schema.anyOf.length;
    if (parts.length === 1) return { ...typeOf(parts[0], hint, sink), nullable };
    if (parts.every((s) => s.const !== undefined && typeof s.const === "number")) return { type: "Int", nullable };
    if (parts.every((s) => s.const !== undefined && typeof s.const === "string")) {
      return { type: declEnum(hint, parts.map((s) => s.const), schema.description, sink), nullable };
    }
    if (parts.every((s) => s.$ref || s.type === "object")) return { type: declUnion(hint, parts, schema.description, sink, { claim, typeOf }), nullable };
    return { type: "JSONValue", nullable };
  }
  if (schema.enum) return { type: declEnum(hint, schema.enum, schema.description, sink), nullable: false };
  switch (schema.type) {
    case "string": return { type: "String", nullable: false, constValue: schema.const };
    case "integer": return { type: "Int", nullable: false, constValue: schema.const };
    case "number": return { type: schema.const !== undefined ? "Int" : "Double", nullable: false, constValue: schema.const };
    case "boolean": return { type: "Bool", nullable: false, constValue: schema.const };
    case "array": return { type: `[${typeOf(schema.items, `${hint}Item`, sink).type}]`, nullable: false };
    case "object": return objectType(schema, hint, sink);
    default: return { type: "JSONValue", nullable: false };
  }
}

function objectType(schema, hint, sink) {
  const props = schema.properties ?? {};
  if (Object.keys(props).length === 0 && (schema.additionalProperties !== false || schema.propertyNames)) {
    const value = schema.additionalProperties;
    const inner = value && typeof value === "object" ? typeOf(value, `${hint}Value`, sink).type : "JSONValue";
    return { type: `[String: ${inner}]`, nullable: false };
  }
  return { type: declStruct(hint, schema, sink), nullable: false };
}

function declStruct(hint, schema, sink) {
  const name = claim(hint);
  const required = new Set(schema.required ?? []);
  const fields = Object.entries(schema.properties ?? {}).map(([key, prop]) => {
    const t = typeOf(prop, `${name}${pascal(key)}`, sink);
    return { key, prop: ident(key), ...t, required: required.has(key), description: prop.description };
  });
  sink.push(emitStruct(name, schema.description, fields));
  return name;
}

function declEnum(hint, values, description, sink) {
  const name = claim(hint);
  const cases = values.map((v) => `    case ${ident(camel(v))} = ${lit(v)}`).join("\n");
  sink.push(`${doc(description, "")}public enum ${name}: String, Codable, Hashable, Sendable, CaseIterable {\n${cases}\n}\n`);
  return name;
}

/** One Swift file for one component schema (with its nested declarations). */
export function emitSchemaFile(name, schema) {
  const sink = [];
  current = name;
  const t = typeOf(schema, name, sink);
  if (current === name) {
    current = null;
    sink.push(`${doc(schema.description, "")}public typealias ${name} = ${t.type}${t.nullable ? "?" : ""}\n`);
  }
  return `\nimport Foundation\n\n${sink.reverse().join("\n")}`;
}
