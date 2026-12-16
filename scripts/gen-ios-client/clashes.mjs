// Two guards for a client that compiles alone yet breaks the Tramp app target, where it lives with the app's code:
// Xcode refuses two files of one name in a target (any folders), and Swift refuses two top-level types of one name
// in a module. Both compare the generated files with every other Swift file of ios/Tramp/.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const TOP = /^(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:public|internal|final|open|fileprivate|private|indirect)\s+)*(?:class|struct|enum|protocol|typealias|actor)\s+([A-Za-z_]\w*)/gm;

function swiftFiles(dir, skip, prefix = "") {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const rel = `${prefix}${e.name}`;
    if (e.isDirectory()) return rel === skip ? [] : swiftFiles(join(dir, e.name), skip, `${rel}/`);
    return e.name.endsWith(".swift") ? [rel] : [];
  });
}

const topTypes = (text) => [...text.matchAll(TOP)].map((m) => m[1]);

/** Problems as sentences; `files` maps a path under ios/Tramp/API/Generated to its Swift text. */
export function targetClashes(appDir, files) {
  const app = swiftFiles(appDir, "API/Generated");
  const fileOf = new Map(app.map((rel) => [rel.split("/").pop(), rel]));
  const typeOf = new Map();
  for (const rel of app) for (const t of topTypes(readFileSync(join(appDir, rel), "utf8"))) typeOf.set(t, rel);
  const problems = [];
  for (const [rel, text] of files) {
    const base = rel.split("/").pop();
    if (fileOf.has(base)) problems.push(`file ${base}: API/Generated/${rel} and ${fileOf.get(base)}`);
    else fileOf.set(base, `API/Generated/${rel}`);
    for (const t of topTypes(text)) {
      if (typeOf.has(t)) problems.push(`type ${t}: API/Generated/${rel} and ${typeOf.get(t)}`);
      else typeOf.set(t, `API/Generated/${rel}`);
    }
  }
  return problems;
}
