/**
 * Protects docs/spec/reimbursements.md section 9, row 14 "A bank or AI key reaches the phone":
 * "The iPhone build contains no MyBanx key or AI key (version 1 test extended to the new screens)".
 *
 * Reads the source folders of the three pay-back phone screens (docs/DIGEST-V2.md "Version 2 phone screens":
 * MyPayBacks, NewPayBack, OnePayBack) and, when TRAMP_APP_ARCHIVE names a built Tramp.app, its files too. Version 1's
 * test (server/tests/high-risk/HR-04-no-key-in-app.spec.ts) keeps the whole app; this one names the new screens.
 * Fails first on: the screens are not built yet (their folders are empty or absent).
 * Fails on the built app if: any file holds a key-shaped string (an Anthropic, OpenAI or bank API key pattern) or reads
 * a key from an environment variable named like one.
 * Positive control: the scan reads at least one Swift file per screen.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import { gate } from "./kit.js";

const REPO = new URL("../../../../../", import.meta.url).pathname;
const SCREENS = ["MyPayBacks", "NewPayBack", "OnePayBack"];
const KEY_PATTERNS = [/sk-ant-[A-Za-z0-9-_]{8,}/, /sk-[A-Za-z0-9]{20,}/, /mybanx[_-]?(api)?[_-]?key/i, /AIza[0-9A-Za-z-_]{20,}/, /(ANTHROPIC|OPENAI|MYBANX)_API_KEY/];

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

const GATE = gate(["dir:ios/Tramp/Features/V2/MyPayBacks", "dir:ios/Tramp/Features/V2/NewPayBack", "dir:ios/Tramp/Features/V2/OnePayBack"]);

GATE.it("TESTS-MONEY-SPEND-026 PAY 14: the pay-back phone screens hold no bank or AI key", {}, () => {
  const scanned: string[] = [];
  for (const screen of SCREENS) {
    const swift = files(join(REPO, "ios/Tramp/Features/V2", screen)).filter((f) => f.endsWith(".swift"));
    expect(swift.length, `control: the ${screen} screen has Swift files to read (ios/Tramp/Features/V2/${screen})`).toBeGreaterThan(0);
    scanned.push(...swift);
  }
  const archive = process.env.TRAMP_APP_ARCHIVE;
  if (archive && existsSync(archive)) scanned.push(...files(archive).filter((f) => statSync(f).size < 20_000_000));
  const hits = scanned.flatMap((f) => {
    const text = readFileSync(f).toString("latin1");
    return KEY_PATTERNS.filter((p) => p.test(text)).map((p) => `${f.replace(REPO, "")}: ${p}`);
  });
  expect(hits, "key-shaped strings in the pay-back screens or the built app").toEqual([]);
});
