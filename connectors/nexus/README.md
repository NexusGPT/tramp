# connectors/nexus: the MyBanx description tramp registers on the platform

`mybanx.openapi.json` is the bank connection tramp's service calls through our platform (adapter-bank, `TRAMP_BANK_MODE=nexus`).
It holds four calls of MyBanx's own description, copied unchanged, and nothing else:

| Call | operationId | What tramp uses it for |
|---|---|---|
| `GET /v2/companies/bankaccounts` | `ListBankAccounts` | map an IBAN to MyBanx's `bankAccountId`; consent end (`validUntil`); last balance (`balance`) |
| `GET /v2/bankaccounts/{bankAccountId}/transactions/pages/{pageId}` | `ListTransactions` | read movements, newest first, 200 per page; `sequence` asks for newer ones only |
| `GET /v2/pilot` | `GetPilotMessage` | read the pending pilot message of the key |
| `POST /v2/bankaccounts/{bankAccountId}/payment` | `CreatePayment` | create ONE payment; the person approves it in their bank's app |

Left out on purpose: bulk payments, request-to-pay, the indirect (shared-account) calls, consent renewal, invitations, exports, balances, and the sign-in calls (`/v2/auth`).

Neither MyBanx's description nor `mybanx.openapi.json` is in this repository: the description belongs to MyBanx, and the file is cut from it. You build the file yourself, as below. No code outside this folder reads either file.

## Files

| File | Role |
|---|---|
| `mybanx-subset.mjs` | the list of allowed calls and the copy rule (operations unchanged, components reduced to what they reach) |
| `build-mybanx-openapi.mjs` | writes `mybanx.openapi.json` from MyBanx's description |
| `check-mybanx-openapi.mjs` | eight checks of `mybanx.openapi.json` against MyBanx's description; exit 1 on any failure |

## Build it from MyBanx's own description (from the repository root)

1. Get MyBanx's API description from MyBanx (www.mybanx.io): the OpenAPI 3 JSON file titled "mybanx API", version v2, with the server `https://api.mybanx.io/`.
2. Save it, unchanged, as `connectors/nexus/source/mybanx-swagger-v2.json` (create the `source` folder).
3. Build and check:

```bash
node connectors/nexus/build-mybanx-openapi.mjs          # writes connectors/nexus/mybanx.openapi.json
node connectors/nexus/check-mybanx-openapi.mjs          # NX-01..NX-08
uvx --from openapi-spec-validator openapi-spec-validator connectors/nexus/mybanx.openapi.json   # OpenAPI 3 validity
```

The file records the sha256 of the description it was cut from. Never edit `mybanx.openapi.json` by hand: check NX-01 fails when it differs from the build's output.

## Registering it (only once the platform keys are ready)

Nothing on the platform is created, changed or deleted before the keys are ready.

1. Read-only first: a MyBanx application key with the READ right only, on your own company. Paying needs a separate key with the payment right, given separately.
2. Create the custom tool from this file (`nexus-tool-connection`, custom-tool guide, step 4f): `openApiSpec` = this file as a string, `endpointUrl` = `https://api.mybanx.io/`.
3. Verify: `actionsCount` = 4, `status` = `PUBLISHED`, then one `ListBankAccounts` execute.

**Open question before step 2: the bearer lasts 2 hours.** MyBanx gives a bearer from `POST /v2/auth` (ApplicationKey + ClientKey), valid 2 hours; refresh tokens are single use and a reused one revokes all of them. A static platform credential therefore stops working after 2 hours. This file has no sign-in call, on purpose. Someone must decide how the bearer is obtained and renewed: (a) add `Authenticate` + `RefreshToken` to the file and let tramp's service refresh it, which puts MyBanx keys in tramp's settings; (b) a platform credential that refreshes itself, if the platform supports this kind of exchange `[unverified]`; (c) a scheduled job on the platform that writes a fresh bearer into the credential `[unverified]`.
