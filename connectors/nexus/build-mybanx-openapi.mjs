// Writes connectors/nexus/mybanx.openapi.json from MyBanx's own description.
// Run: node connectors/nexus/build-mybanx-openapi.mjs
import { writeFileSync } from "node:fs";
import { OUTPUT_FILE, buildSubset, readSource, serialise } from "./mybanx-subset.mjs";

const { doc, sha256 } = readSource();
const subset = buildSubset(doc, sha256);
writeFileSync(OUTPUT_FILE, serialise(subset));
console.log(`wrote ${OUTPUT_FILE}: ${Object.keys(subset.paths).length} paths, schemas ${Object.keys(subset.components.schemas ?? {}).join(", ")}`);
