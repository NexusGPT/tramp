// One async method per operation, grouped by the operation's first tag (one file per tag); an operation with no tag
// (version 2) is grouped by its area file (`x-tramp-area`) under Operations/V2/.
import { ident, pascal, lit, doc } from "./names.mjs";
import { typeOf } from "./schemas.mjs";

const METHODS = ["get", "post", "put", "patch", "delete"];

function queryValue(name, t) {
  if (t.type === "String") return name;
  if (t.type === "Int" || t.type === "Bool" || t.type === "Double") return `String(${name})`;
  return `${name}.rawValue`;
}

function emitOperation(path, method, op, sink) {
  const id = op.operationId;
  const params = op.parameters ?? [];
  const pathParams = params.filter((p) => p.in === "path");
  const queryParams = params.filter((p) => p.in === "query");
  const args = [];
  for (const p of pathParams) args.push(`${ident(p.name)}: String`);
  const queryLines = [];
  for (const p of queryParams) {
    const t = typeOf(p.schema, `${pascal(id)}${pascal(p.name)}`, sink);
    const name = ident(p.name);
    if (p.required) {
      args.push(`${name}: ${t.type}`);
      queryLines.push(`        query.append(URLQueryItem(name: ${lit(p.name)}, value: ${queryValue(name, t)}))`);
    } else {
      args.push(`${name}: ${t.type}? = nil`);
      queryLines.push(`        if let ${name} { query.append(URLQueryItem(name: ${lit(p.name)}, value: ${queryValue(name, t)})) }`);
    }
  }
  const bodySchema = op.requestBody?.content?.["application/json"]?.schema;
  let bodyArg = "EmptyBody?.none";
  if (bodySchema) {
    const bt = typeOf(bodySchema, `${pascal(id)}Body`, sink);
    args.push(`body: ${bt.type}`);
    bodyArg = "body";
  }
  const okCode = Object.keys(op.responses ?? {}).find((c) => c.startsWith("2"));
  const okSchema = op.responses?.[okCode]?.content?.["application/json"]?.schema;
  const resp = okSchema ? typeOf(okSchema, `${pascal(id)}Response`, sink) : { type: "JSONValue", nullable: false };
  const respType = resp.nullable ? `${resp.type}?` : resp.type;
  const swiftPath = path.replace(/\{(\w+)\}/g, (_, n) => `\\(Self.segment(${ident(n)}))`);
  const auth = authOf(op.security);
  const queryBlock = queryLines.length
    ? `        var query: [URLQueryItem] = []\n${queryLines.join("\n")}\n`
    : "        let query: [URLQueryItem] = []\n";
  const area = op["x-tramp-area"] ? ` · area \`${areaName(op)}\`` : "";
  // A version 2 summary is a cell of the area's route table (a route list, often cut at 140 characters), not a
  // description of this operation: the route line below says it exactly, so the summary is left out.
  const summary = op["x-tramp-area"] ? "" : doc(op.summary, "    ");
  return `${summary}    /// \`${method.toUpperCase()} ${path}\` · operationId \`${id}\` · answers ${okCode}${area}.
    public func ${ident(id)}(${args.join(", ")}) async throws -> ${respType} {
${queryBlock}        return try await send(${lit(method.toUpperCase())}, "${swiftPath}", query: query, body: ${bodyArg},
                              auth: ${auth}, expect: ${okCode}, as: ${respType}.self)
    }
`;
}

/** Who signs a call: none (`[]` or an empty requirement), the session (the default), or another bearer scheme. */
export function authOf(security) {
  if (!Array.isArray(security)) return ".session";
  if (security.length === 0 || security.some((r) => Object.keys(r).length === 0)) return ".open";
  const scheme = Object.keys(security[0])[0];
  return scheme === "session" ? ".session" : `.scheme(${lit(scheme)})`;
}

/** The area of a version 2 operation: `docs/spec/bill-pay.md` → `bill-pay`. */
function areaName(op) {
  return String(op["x-tramp-area"]).split("/").pop().replace(/\.md$/, "");
}

/** The file an operation's method goes to. */
function fileOf(op) {
  if (op.tags?.[0]) return `${pascal(op.tags[0])}Operations.swift`;
  if (op["x-tramp-area"]) return `V2/${pascal(areaName(op))}Operations.swift`;
  return "ServiceOperations.swift";
}

/** Map of file name → Swift text. Also emits the operation index (every operationId with its route). */
export function emitOperationFiles(spec) {
  const groups = new Map();
  const index = [];
  for (const [path, item] of Object.entries(spec.paths ?? {})) {
    for (const method of METHODS) {
      const op = item[method];
      if (!op) continue;
      const file = fileOf(op);
      if (!groups.has(file)) groups.set(file, { methods: [], sink: [] });
      const g = groups.get(file);
      g.methods.push(emitOperation(path, method, op, g.sink));
      index.push(`        (${lit(op.operationId)}, ${lit(method.toUpperCase())}, ${lit(path)})`);
    }
  }
  const files = new Map();
  for (const [file, g] of groups) {
    const decls = g.sink.length ? `${g.sink.reverse().join("\n")}\n` : "";
    files.set(file, `\nimport Foundation\n\n${decls}extension TrampClient {\n${g.methods.join("\n")}}\n`);
  }
  files.set("OperationIndex.swift", `\nimport Foundation\n\n/// Every operation of the contract: (operationId, method, path).\npublic enum OperationIndex {\n    public static let all: [(String, String, String)] = [\n${index.join(",\n")},\n    ]\n}\n`);
  return files;
}
