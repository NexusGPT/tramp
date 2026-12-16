// The error words a screen shows: version 1's ERROR_WORDING (contracts/src/errors.ts) plus the rows version 2 adds
// in V2_ERROR_WORDING (contracts/src/v2/errors.ts, which spreads version 1's table and adds its own codes).
import { readFileSync, existsSync } from "node:fs";

const ROW = /^\s*(\w+):\s*"((?:[^"\\]|\\.)*)",?\s*$/gm;

function rowsOf(src, table) {
  const block = src.match(new RegExp(`${table}[^{]*\\{([\\s\\S]*?)\\n\\};`));
  if (!block) return null;
  return [...block[1].matchAll(ROW)].map((m) => [m[1], m[2]]);
}

/** [code, words] for every error code, version 1 first, then each code version 2 adds. */
export function errorWording(v1Path, v2Path) {
  const v1 = rowsOf(readFileSync(v1Path, "utf8"), "ERROR_WORDING");
  if (!v1) throw new Error(`ERROR_WORDING not found in ${v1Path}`);
  if (v1.length < 8) throw new Error(`ERROR_WORDING: expected 8 codes, read ${v1.length}`);
  if (!existsSync(v2Path)) return v1;
  const v2 = rowsOf(readFileSync(v2Path, "utf8"), "V2_ERROR_WORDING");
  if (!v2) throw new Error(`V2_ERROR_WORDING not found in ${v2Path}`);
  const known = new Set(v1.map(([code]) => code));
  return [...v1, ...v2.filter(([code]) => !known.has(code))];
}

/** ErrorWording.swift: the words per code, and the contract stamp. */
export function wordingFile(header, rows, sha, version) {
  const cases = rows.map(([code, text]) => `        case "${code}": return "${text}"`).join("\n");
  const codes = rows.map(([code]) => `"${code}"`).join(", ");
  return `${header}
import Foundation

/// The one wording each screen shows for an error code (contracts/src/errors.ts ERROR_WORDING,
/// plus the codes of contracts/src/v2/errors.ts V2_ERROR_WORDING).
public enum ErrorWording {
    public static let codes: [String] = [${codes}]

    public static func text(for code: String) -> String {
        switch code {
${cases}
        default: return text(for: "internal")
        }
    }
}

/// Which contract this client was generated from.
public enum ContractStamp {
    public static let openAPISHA256 = "${sha}"
    public static let version = "${version}"
}
`;
}
