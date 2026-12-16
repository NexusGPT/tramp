// Swift naming for the generator: identifiers, type names, enum cases.
const KEYWORDS = new Set([
  "associatedtype", "class", "deinit", "enum", "extension", "fileprivate", "func", "import", "init", "inout",
  "internal", "let", "open", "operator", "private", "protocol", "public", "rethrows", "static", "struct",
  "subscript", "typealias", "var", "break", "case", "continue", "default", "defer", "do", "else", "fallthrough",
  "for", "guard", "if", "in", "repeat", "return", "switch", "where", "while", "as", "catch", "false", "is", "nil",
  "super", "self", "Self", "throw", "throws", "true", "try", "Type", "Any", "some",
]);

/** A property or case name as Swift accepts it (backticks around a keyword). */
export function ident(name) {
  return KEYWORDS.has(name) ? `\`${name}\`` : name;
}

function words(text) {
  return String(text).split(/[^A-Za-z0-9]+/).filter(Boolean)
    .flatMap((w) => w.split(/(?<=[a-z0-9])(?=[A-Z])/));
}

export function pascal(text) {
  const out = words(text).map((w) => w[0].toUpperCase() + w.slice(1)).join("");
  return /^[0-9]/.test(out) ? `N${out}` : out;
}

export function camel(text) {
  const p = pascal(text);
  if (!p) return "empty";
  const out = p[0].toLowerCase() + p.slice(1);
  return /^[0-9]/.test(out) ? `n${out}` : out;
}

/** A Swift string literal. */
export function lit(text) {
  return `"${String(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** A one-line doc comment, or nothing. */
export function doc(description, indent) {
  if (!description) return "";
  return `${indent}/// ${String(description).replace(/\s+/g, " ").trim()}\n`;
}

/** Contract schemas the Swift client generates under another name, because the Tramp app target already declares a
 * top-level type of the contract's name (two declarations of one name in a module do not compile). */
export const RENAMED = { Session: "SessionRecord" };

/** The Swift type name of a contract schema. */
export const swiftName = (name) => RENAMED[name] ?? name;
