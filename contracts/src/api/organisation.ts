import { z } from "zod";
import { Me } from "../organisation-model.js";
import { Email, Money } from "../primitives.js";
import { EntityRef } from "./views.js";

const EntityWord = z.object({ singular: z.string().min(1).max(40), plural: z.string().min(1).max(40) }).strict();

/**
 * Sign-up: the first person creates the organisation and its first entity, and becomes its finance lead
 * in lone-person mode. Open route: the body carries the code from POST /v1/auth/code (purpose sign_up).
 */
export const CreateOrganisationBody = z
  .object({
    email: Email,
    code: z.string().regex(/^\d{6}$/),
    personName: z.string().min(1).max(120),
    organisationName: z.string().min(1).max(120),
    hasSubsidiaries: z.boolean(),
    entityWord: EntityWord.describe("Default { singular: 'Company', plural: 'Companies' }."),
    firstEntityName: z.string().min(1).max(120),
  })
  .strict();

/** Absent field = unchanged. Neither field can be cleared. */
export const UpdateOrganisationBody = z
  .object({ name: z.string().min(1).max(120).optional(), entityWord: EntityWord.optional() })
  .strict();
export const OrganisationResponse = Me.shape.organisation;

export const AddEntityBody = z
  .object({
    name: z.string().min(1).max(120),
    mailbox: Email.nullable().describe("null = no mailbox yet."),
    approvalThreshold: Money.optional().describe("Absent = docs/CONSTANTS.md DEFAULT_APPROVAL_THRESHOLD_CENTS."),
  })
  .strict();
export const AddEntityResponse = z
  .object({ entity: EntityRef, groupShown: z.boolean().describe("true once the organisation has two or more entities.") })
  .strict();
