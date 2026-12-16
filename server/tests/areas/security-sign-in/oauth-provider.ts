/** A fake Google or Microsoft for the tests: an HTTP server on 127.0.0.1 with a token and a userinfo endpoint. */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export async function fakeOAuthProvider(): Promise<{ base: string; says(email: string): string; close(): void }> {
  const codes = new Map<string, string>();
  let next = 0;
  const idp = createServer((req, res) => {
    let body = "";
    req.on("data", (c: Buffer) => (body += c.toString()));
    req.on("end", () => {
      if (req.url === "/token") {
        const code = new URLSearchParams(body).get("code") ?? "";
        res.writeHead(codes.has(code) ? 200 : 400, { "content-type": "application/json" }).end(JSON.stringify(codes.has(code) ? { access_token: `at-${code}` } : { error: "invalid_grant" }));
        return;
      }
      const email = codes.get((req.headers.authorization ?? "").replace("Bearer at-", ""));
      res.writeHead(email ? 200 : 401, { "content-type": "application/json" }).end(JSON.stringify(email ? { sub: `sub-${email}`, email, email_verified: true } : {}));
    });
  });
  await new Promise<void>((ok) => idp.listen(0, "127.0.0.1", ok));
  return {
    base: `http://127.0.0.1:${(idp.address() as AddressInfo).port}`,
    says(email) {
      const code = `c${++next}`;
      codes.set(code, email);
      return code;
    },
    close: () => void idp.close(),
  };
}
