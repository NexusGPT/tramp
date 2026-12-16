/**
 * The request log never holds a secret token: an invite link (/v1/join/{token}), a profile share (/share/{token}) and any
 * query value whose name says token, code, secret or key keep only their last 4 characters. Asked by
 * svc-security-roles (the invite token lands in the request log), 16 Dec 2026.
 */
const TOKEN_PATHS = /^(\/v1\/join\/|\/share\/)([^/?#]+)/;
const SECRET_QUERY_NAMES = /token|code|secret|key/i;

export function maskTail(value: string): string {
  return value.length <= 4 ? "***" : `***${value.slice(-4)}`;
}

export function maskUrl(url: string): string {
  const at = url.indexOf("?");
  const path = at < 0 ? url : url.slice(0, at);
  const query = at < 0 ? "" : url.slice(at + 1);
  const maskedPath = path.replace(TOKEN_PATHS, (_all, prefix: string, token: string) => `${prefix}${maskTail(token)}`);
  if (!query) return maskedPath;
  const maskedQuery = query
    .split("&")
    .map((pair) => {
      const eq = pair.indexOf("=");
      if (eq < 0) return pair;
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      return SECRET_QUERY_NAMES.test(name) && value ? `${name}=${maskTail(value)}` : pair;
    })
    .join("&");
  return `${maskedPath}?${maskedQuery}`;
}

/** Fastify's request serializer: method and the masked address only. */
export const requestLogSerializers = {
  req: (r: { method: string; url: string }) => ({ method: r.method, url: maskUrl(r.url) }),
};
