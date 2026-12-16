import type { OrganisationApi } from "@tramp/contracts";
import type { z } from "zod";
import { dbOf, sessionOf } from "../core/index.js";
import { ApiFailure } from "../ports/index.js";
import type { RouteInput, UseCaseContext } from "../ports/index.js";

interface OrganisationRow {
  id: string;
  name: string;
  entity_word_singular: string;
  entity_word_plural: string;
}

/**
 * PATCH /v1/organisation: Change the organisation's name or its word for an entity.
 * server-core has already refused everyone without the `update_organisation` right. The organisation is the
 * caller's own (session), never one named in the body. docs/CONTRACT.md "## The three nulls": an absent field is
 * unchanged; neither field is nullable, so `{}` changes nothing and answers the organisation as it is.
 */
export async function updateOrganisation(
  ctx: UseCaseContext,
  input: RouteInput<undefined, undefined, z.infer<typeof OrganisationApi.UpdateOrganisationBody>>,
): Promise<z.infer<typeof OrganisationApi.OrganisationResponse>> {
  const session = sessionOf(ctx);
  const { name, entityWord } = input.body;
  const updated = await dbOf(ctx).pool.query<OrganisationRow>(
    `UPDATE organisation
        SET name = COALESCE($2, name),
            entity_word_singular = COALESCE($3, entity_word_singular),
            entity_word_plural = COALESCE($4, entity_word_plural)
      WHERE id = $1
      RETURNING id, name, entity_word_singular, entity_word_plural`,
    [session.organisationId, name ?? null, entityWord?.singular ?? null, entityWord?.plural ?? null],
  );
  const row = updated.rows[0];
  if (!row) throw new ApiFailure("internal", `updateOrganisation: the session's organisation ${session.organisationId} has no row`);
  return { id: row.id, name: row.name, entityWord: { singular: row.entity_word_singular, plural: row.entity_word_plural } };
}
