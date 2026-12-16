// One Swift struct with the contract's three nulls (docs/CONTRACT.md "## The three nulls"):
//   required            → T                     (always encoded)
//   required + nullable → T?                    (key must be present; nil encodes as null)
//   optional            → T?                    (nil = absent, never encoded)
//   optional + nullable → Field<T>              (.absent = unchanged · .null = clear · .value = set)
import { lit, doc } from "./names.mjs";

function swiftType(f) {
  if (f.required) return f.nullable ? `${f.type}?` : f.type;
  return f.nullable ? `Field<${f.type}>` : `${f.type}?`;
}

function defaultValue(f) {
  if (f.required && !f.nullable && f.constValue !== undefined) {
    return typeof f.constValue === "string" ? lit(f.constValue) : String(f.constValue);
  }
  if (!f.required) return f.nullable ? ".absent" : "nil";
  return f.nullable ? "nil" : null;
}

function decodeLine(f) {
  const key = `.${f.prop}`;
  if (f.required) return `        ${f.prop} = try c.decode(${swiftType(f)}.self, forKey: ${key})`;
  if (f.nullable) return `        ${f.prop} = try c.decodeField(${f.type}.self, forKey: ${key})`;
  return `        ${f.prop} = try c.decodeIfPresent(${f.type}.self, forKey: ${key})`;
}

function encodeLine(f) {
  const key = `.${f.prop}`;
  if (f.required) return `        try c.encode(${f.prop}, forKey: ${key})`;
  if (f.nullable) return `        try c.encodeField(${f.prop}, forKey: ${key})`;
  return `        try c.encodeIfPresent(${f.prop}, forKey: ${key})`;
}

export function emitStruct(name, description, fields) {
  const props = fields.map((f) => `${doc(f.description, "    ")}    public var ${f.prop}: ${swiftType(f)}`).join("\n");
  const params = fields.map((f) => {
    const d = defaultValue(f);
    return `${f.prop}: ${swiftType(f)}${d === null ? "" : ` = ${d}`}`;
  }).join(", ");
  const assigns = fields.map((f) => `        self.${f.prop} = ${f.prop}`).join("\n");
  if (fields.length === 0) {
    return `${doc(description, "")}public struct ${name}: Codable, Hashable, Sendable {\n    public init() {}\n}\n`;
  }
  const keys = fields.map((f) => `        case ${f.prop} = ${lit(f.key)}`).join("\n");
  return `${doc(description, "")}public struct ${name}: Codable, Hashable, Sendable {
${props}

    public init(${params}) {
${assigns}
    }

    enum CodingKeys: String, CodingKey {
${keys}
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
${fields.map(decodeLine).join("\n")}
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
${fields.map(encodeLine).join("\n")}
    }
}
`;
}
