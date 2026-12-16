/** Writes contracts/openapi.json from the two route tables (version 1 and version 2). The iPhone client is generated from that file. */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CONTRACT_VERSION, buildOpenApi } from "../src/index.js";

const out = fileURLToPath(new URL("../openapi.json", import.meta.url));
writeFileSync(out, `${JSON.stringify(buildOpenApi(CONTRACT_VERSION), null, 2)}\n`);
console.log(`wrote ${out}`);
