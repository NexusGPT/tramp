import { resolveTxt } from "node:dns/promises";

/**
 * The DNS port of domain verification (DEV-36): the TXT records of a name. A name with no TXT record, or no name at
 * all, answers [] (the domain simply stays `waiting`); any other DNS failure throws, and the caller answers
 * `upstream_down` with the real error in its message.
 */
export interface DnsTxt {
  txt(domain: string): Promise<string[]>;
}

const NO_RECORD = new Set(["ENOTFOUND", "ENODATA", "ENONAME"]);

export const systemDnsTxt: DnsTxt = {
  async txt(domain) {
    try {
      return (await resolveTxt(domain)).map((parts) => parts.join(""));
    } catch (error) {
      const code = (error as { code?: string }).code ?? "";
      if (NO_RECORD.has(code)) return [];
      throw error;
    }
  },
};
