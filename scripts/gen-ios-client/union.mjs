// anyOf of objects → a Swift enum with one case per variant, decoded by its discriminator when one exists.
import { ident, pascal, camel, lit, doc, swiftName } from "./names.mjs";

const refName = (ref) => swiftName(ref.split("/").pop());

/** The property every variant fixes with a const (the discriminator), or null. */
function discriminator(variants) {
  if (!variants.every((v) => v.type === "object" && v.properties)) return null;
  const keys = Object.keys(variants[0].properties).filter((k) =>
    variants.every((v) => v.properties[k] && v.properties[k].const !== undefined));
  for (const k of keys) {
    const consts = variants.map((v) => v.properties[k].const);
    if (new Set(consts).size === consts.length) return k;
  }
  return null;
}

function caseName(prop, value) {
  if (value === true) return camel(prop);
  if (value === false) return `not${pascal(prop)}`;
  return camel(String(value));
}

export function declUnion(hint, variants, description, sink, { claim, typeOf }) {
  const name = claim(hint);
  const key = discriminator(variants);
  const members = variants.map((v, i) => {
    if (v.$ref) return { kase: camel(refName(v.$ref)), type: refName(v.$ref) };
    const value = key ? v.properties[key].const : undefined;
    const kase = key ? caseName(key, value) : `variant${i + 1}`;
    return { kase, value, type: typeOf(v, `${name}${pascal(kase)}`, sink).type };
  });
  const cases = members.map((m) => `    case ${ident(m.kase)}(${m.type})`).join("\n");
  const encode = members.map((m) => `        case .${m.kase}(let value): try value.encode(to: encoder)`).join("\n");
  const decode = key ? taggedDecode(key, members) : untaggedDecode(members);
  sink.push(`${doc(description, "")}public enum ${name}: Codable, Hashable, Sendable {
${cases}

    public init(from decoder: Decoder) throws {
${decode}
    }

    public func encode(to encoder: Encoder) throws {
        switch self {
${encode}
        }
    }
}
`);
  return name;
}

function taggedDecode(key, members) {
  const tagType = typeof members[0].value === "boolean" ? "Bool" : "String";
  const branches = members.map((m) =>
    `        case ${tagType === "Bool" ? m.value : lit(m.value)}: self = .${m.kase}(try ${m.type}(from: decoder))`).join("\n");
  const fallback = tagType === "Bool" ? "" : `
        default:
            throw DecodingError.dataCorruptedError(forKey: AnyCodingKey(${lit(key)}), in: container,
                                                   debugDescription: "unknown ${key} \\(tag)")`;
  return `        let container = try decoder.container(keyedBy: AnyCodingKey.self)
        let tag = try container.decode(${tagType}.self, forKey: AnyCodingKey(${lit(key)}))
        switch tag {
${branches}${fallback}
        }`;
}

function untaggedDecode(members) {
  const tries = members.map((m) =>
    `        if let value = try? ${m.type}(from: decoder) { self = .${m.kase}(value); return }`).join("\n");
  return `${tries}
        throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "no variant matched"))`;
}

