import { z } from "zod";

export const CONNECTOR_NAMES = ["bank", "mail", "reader", "sender", "push", "files", "pdf"] as const;
export type ConnectorName = (typeof CONNECTOR_NAMES)[number];

export const ConnectorHealth = z
  .object({
    state: z.enum(["live", "fake", "sink", "missing"]).describe("sink: stores and sends nothing (mail, sender default) · fake: invented answers · missing: not configured."),
    note: z.string(),
  })
  .strict();
export const HealthResponse = z
  .object({
    status: z.enum(["ok", "degraded"]).describe("degraded when a connector is missing; the service still answers."),
    version: z.string(),
    dataMode: z.enum(["full", "photos_and_files_only"]),
    connectors: z.object({
      bank: ConnectorHealth,
      mail: ConnectorHealth,
      reader: ConnectorHealth,
      sender: ConnectorHealth,
      push: ConnectorHealth,
      files: ConnectorHealth,
      pdf: ConnectorHealth,
    }).strict(),
  })
  .strict();

export const OpenApiDocument = z
  .looseObject({ openapi: z.string(), info: z.looseObject({ title: z.string(), version: z.string() }), paths: z.record(z.string(), z.unknown()) })
  .describe("The interface description, generated from the route table (contracts/src/routes.ts).");
