/** GET /scim/v2/ServiceProviderConfig, /Schemas, /ResourceTypes (RFC 7643 sections 5 to 7): what tramp's SCIM offers. */
const LIST = "urn:ietf:params:scim:api:messages:2.0:ListResponse";
const USER = "urn:ietf:params:scim:schemas:core:2.0:User";

export const serviceProviderConfig = (): Record<string, unknown> => ({
  schemas: ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
  patch: { supported: true },
  bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
  filter: { supported: true, maxResults: 200 },
  changePassword: { supported: false },
  sort: { supported: false },
  etag: { supported: false },
  authenticationSchemes: [{ type: "oauthbearertoken", name: "Bearer token", description: "The token tramp shows once when the SCIM connection is made" }],
});

export const resourceTypes = (): Record<string, unknown> => ({
  schemas: [LIST],
  totalResults: 1,
  Resources: [{ schemas: ["urn:ietf:params:scim:schemas:core:2.0:ResourceType"], id: "User", name: "User", endpoint: "/Users", schema: USER }],
});

export const schemas = (): Record<string, unknown> => ({
  schemas: [LIST],
  totalResults: 1,
  Resources: [
    {
      id: USER,
      name: "User",
      attributes: ["userName", "name", "emails", "active"].map((name) => ({ name, type: name === "active" ? "boolean" : name === "userName" ? "string" : "complex", required: name === "userName" })),
    },
  ],
});
