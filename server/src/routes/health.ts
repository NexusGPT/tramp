import { ServiceApi } from "@tramp/contracts";
import type { RouteRegistrar } from "../ports/index.js";
import { hasNexus } from "../ports/index.js";

/**
 * GET /health (open). 'degraded' while any connector is missing; the service still answers.
 * A copy without a Nexus account reports dataMode 'photos_and_files_only'.
 */
export default function routes(r: RouteRegistrar): void {
  r.serve("GET /health", async () => {
    const connectors = {
      bank: r.ports.bank.describe(),
      mail: r.ports.mail.describe(),
      reader: r.ports.reader.describe(),
      sender: r.ports.sender.describe(),
      push: r.ports.push.describe(),
      files: r.ports.files.describe(),
      pdf: r.ports.pdf.describe(),
    };
    const missing = ServiceApi.CONNECTOR_NAMES.some((name) => connectors[name].state === "missing");
    return {
      status: missing ? "degraded" : "ok",
      version: r.env.TRAMP_VERSION,
      dataMode: hasNexus(r.env) ? "full" : "photos_and_files_only",
      connectors,
    };
  });
}
