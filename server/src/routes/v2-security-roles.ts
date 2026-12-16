import type { FastifyReply, FastifyRequest } from "fastify";
import { ctxOf } from "../core/context.js";
import type { RouteRegistrar } from "../ports/http.js";
import { param } from "../areas/security-roles/input.js";
import { registerSecurityRoles } from "../areas/security-roles/scope.js";
import { addActsFor, listActsFor, removeActsFor } from "../areas/security-roles/use-cases/acts-for.js";
import { createGroup, deleteGroup, listGroups, updateGroup } from "../areas/security-roles/use-cases/groups.js";
import { createInviteLink, deleteInviteLink, listInviteLinks, rotateInviteLink } from "../areas/security-roles/use-cases/invite-links.js";
import { publishDrafts, sendInvite } from "../areas/security-roles/use-cases/invite-send.js";
import { invitePeople } from "../areas/security-roles/use-cases/invite.js";
import { connectionReturn, getJoin, join } from "../areas/security-roles/use-cases/join.js";
import { createClosure, transferOwnership } from "../areas/security-roles/use-cases/organisation.js";
import { deactivatePeople, decideEnded, getPeopleTemplate, importPeople, listSyncIssues, reactivatePeople, resetSecondStep } from "../areas/security-roles/use-cases/people-admin.js";
import { getMySecurity, getPerson, listEntityPeople, previewPerson } from "../areas/security-roles/use-cases/people-view.js";
import { createPersonField, deletePersonField, importPersonFields, listPersonFields, updatePersonField } from "../areas/security-roles/use-cases/person-fields.js";
import { createRole, deleteRole, getRole, listRoles, updateRole } from "../areas/security-roles/use-cases/roles.js";
import { setScope } from "../areas/security-roles/use-cases/set-scope.js";
import { requireFreshStepUp } from "../areas/security-sign-in/step-up.js";
import * as structure from "../areas/security-roles/use-cases/structure.js";
import { updatePerson } from "../areas/security-roles/use-cases/update-person.js";

/**
 * People, roles and structure (docs/spec/security-roles.md section 6), the 51 requests of route-table.ts whose file is
 * `v2-security-roles`. Thin: the core has checked the session, the ids in scope ({personId}, {entityId}, and this
 * area's {roleId}, {groupId}, {forPersonId}) and the route's action before a handler runs; each use case checks the rest.
 * The version 2 routes are served without a body schema, so a create sets its own 201.
 */
type Req = FastifyRequest;
const p = (q: Req, name: string): string => param(q.params, name);
const created = async (reply: FastifyReply, work: Promise<unknown>): Promise<unknown> => {
  const out = await work;
  reply.code(201);
  return out;
};

export default function routes(r: RouteRegistrar): void {
  registerSecurityRoles();
  const c = ctxOf;

  r.serve("GET /v1/connections/return/{provider}", async (q) => connectionReturn(c(q), p(q, "provider"), q.query));
  r.serve("GET /v1/join/{token}", async (q) => getJoin(c(q), p(q, "token")));
  r.serve("POST /v1/join/{token}", async (q) => join(c(q), p(q, "token"), q.body));
  r.serve("GET /v1/me/security", async (q) => getMySecurity(c(q)));

  r.serve("GET /v1/roles", async (q) => listRoles(c(q)));
  r.serve("POST /v1/roles", async (q, reply) => created(reply, createRole(c(q), q.body)));
  r.serve("GET /v1/roles/{roleId}", async (q) => getRole(c(q), p(q, "roleId")));
  r.serve("PATCH /v1/roles/{roleId}", async (q) => updateRole(c(q), p(q, "roleId"), q.body));
  r.serve("DELETE /v1/roles/{roleId}", async (q) => deleteRole(c(q), p(q, "roleId")));

  r.serve("GET /v1/groups", async (q) => listGroups(c(q)));
  r.serve("POST /v1/groups", async (q, reply) => created(reply, createGroup(c(q), q.body)));
  r.serve("PATCH /v1/groups/{groupId}", async (q) => updateGroup(c(q), p(q, "groupId"), q.body));
  r.serve("DELETE /v1/groups/{groupId}", async (q) => deleteGroup(c(q), p(q, "groupId")));

  r.serve("POST /v1/people/bulk", async (q, reply) => created(reply, invitePeople(c(q), q.body)));
  r.serve("POST /v1/people/deactivate", async (q) => deactivatePeople(c(q), q.body));
  r.serve("POST /v1/people/reactivate", async (q) => reactivatePeople(c(q), q.body));
  r.serve("POST /v1/people/import", async (q, reply) => created(reply, importPeople(c(q), q.body)));
  r.serve("GET /v1/people/import/template", async () => getPeopleTemplate());
  r.serve("POST /v1/people/publish", async (q) => publishDrafts(c(q), q.body));
  r.serve("GET /v1/people/{personId}", async (q) => getPerson(c(q), p(q, "personId")));
  r.serve("PATCH /v1/people/{personId}", async (q) => updatePerson(c(q), p(q, "personId"), q.body));
  r.serve("GET /v1/people/{personId}/acts-for", async (q) => listActsFor(c(q), p(q, "personId")));
  r.serve("POST /v1/people/{personId}/acts-for", async (q, reply) => created(reply, addActsFor(c(q), p(q, "personId"), q.body)));
  r.serve("DELETE /v1/people/{personId}/acts-for/{forPersonId}", async (q) => removeActsFor(c(q), p(q, "personId"), p(q, "forPersonId")));
  r.serve("POST /v1/people/{personId}/invite", async (q) => sendInvite(c(q), p(q, "personId"), q.body));
  r.serve("POST /v1/people/{personId}/preview", async (q) => previewPerson(c(q), p(q, "personId")));
  r.serve("PUT /v1/people/{personId}/scope", async (q) => setScope(c(q), p(q, "personId"), q.body));
  r.serve("POST /v1/people/{personId}/second-step/reset", async (q) => {
    // SEC-17: resetting someone's second step is a sensitive change: this session proved it is the person just before.
    await requireFreshStepUp(c(q), q.headers.authorization);
    return resetSecondStep(c(q), p(q, "personId"));
  });
  r.serve("GET /v1/entities/{entityId}/people", async (q) => listEntityPeople(c(q), p(q, "entityId")));

  r.serve("GET /v1/departments", async (q) => structure.listDepartments(c(q)));
  r.serve("POST /v1/departments", async (q, reply) => created(reply, structure.createDepartment(c(q), q.body)));
  r.serve("GET /v1/departments/{id}", async (q) => structure.getDepartment(c(q), p(q, "id")));
  r.serve("PATCH /v1/departments/{id}", async (q) => structure.updateDepartment(c(q), p(q, "id"), q.body));
  r.serve("POST /v1/departments/{id}/archive", async (q) => structure.archiveDepartment(c(q), p(q, "id")));
  r.serve("GET /v1/locations", async (q) => structure.listLocations(c(q), q.query));
  r.serve("POST /v1/locations", async (q, reply) => created(reply, structure.createLocation(c(q), q.body)));
  r.serve("GET /v1/locations/{id}", async (q) => structure.getLocation(c(q), p(q, "id")));
  r.serve("PATCH /v1/locations/{id}", async (q) => structure.updateLocation(c(q), p(q, "id"), q.body));

  r.serve("GET /v1/invite-links", async (q) => listInviteLinks(c(q)));
  r.serve("POST /v1/invite-links", async (q, reply) => created(reply, createInviteLink(c(q), q.body)));
  r.serve("DELETE /v1/invite-links/{id}", async (q) => deleteInviteLink(c(q), p(q, "id")));
  r.serve("POST /v1/invite-links/{id}/rotate", async (q) => rotateInviteLink(c(q), p(q, "id")));

  r.serve("GET /v1/person-fields", async (q) => listPersonFields(c(q)));
  r.serve("POST /v1/person-fields", async (q, reply) => created(reply, createPersonField(c(q), q.body)));
  r.serve("POST /v1/person-fields/import", async (q, reply) => created(reply, importPersonFields(c(q), q.body)));
  r.serve("PATCH /v1/person-fields/{id}", async (q) => updatePersonField(c(q), p(q, "id"), q.body));
  r.serve("DELETE /v1/person-fields/{id}", async (q) => deletePersonField(c(q), p(q, "id")));

  r.serve("POST /v1/organisation/closure", async (q, reply) => created(reply, createClosure(c(q))));
  r.serve("POST /v1/organisation/owner", async (q) => transferOwnership(c(q), q.body));
  r.serve("POST /v1/provisioning/ended/{personId}/decision", async (q) => decideEnded(c(q), p(q, "personId"), q.body));
  r.serve("GET /v1/provisioning/issues", async (q) => listSyncIssues(c(q), q.query));
}
