/** The shared Nexus platform door (docs/CONTRACT-DELTAS.md 13). The mail and bank adapters both import it. */
export { NEXUS_DEFAULT_BASE_URL, PLATFORM_CALL_TIMEOUT_MS, isRecord, platformRequest, platformUrl, toolExecutePath } from "./platform.js";
export type { PlatformAnswer, PlatformConfig, Result } from "./platform.js";
export { createNexusTransport } from "./tool-transport.js";
export type { ToolCall, ToolTransport, TransportError } from "./tool-transport.js";
export { executeAction, unwrapExecute } from "./execute.js";
export { findExternalTools } from "./tools.js";
export type { NexusCallError, NexusClientConfig } from "./execute.js";
