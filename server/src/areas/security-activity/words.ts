/**
 * The words an Activity row shows for an action (security-roles.md W6: "kind in words"): the operationId of a write
 * read as a past-tense phrase. approveBill → "approved bill"; bankAccountsSupplier (no verb first) → "bank accounts
 * supplier". Pure: no I/O.
 */

/** Verbs whose past tense is not the regular "+ed" / "+d" / "y → ied" form. */
const IRREGULAR: Readonly<Record<string, string>> = {
  send: "sent", resend: "resent", set: "set", put: "put", build: "built", give: "gave", read: "read", write: "wrote",
  take: "took", pay: "paid", keep: "kept", split: "split", run: "ran", choose: "chose", forget: "forgot", undo: "undid",
  begin: "began", sign: "signed", map: "mapped", skip: "skipped", unskip: "unskipped", drop: "dropped", submit: "submitted",
  resubmit: "resubmitted", transfer: "transferred", step: "stepped", talk: "talked", ack: "acknowledged", eval: "evaluated",
};

/** First words of an operationId that are verbs (from the version 1 and version 2 route tables). */
const VERBS = new Set([
  "create", "update", "delete", "set", "add", "remove", "send", "mark", "save", "edit", "draft", "decide", "start", "upload",
  "run", "import", "archive", "answer", "approve", "check", "ask", "test", "rename", "copy", "publish", "preview", "refresh",
  "export", "reset", "map", "report", "reject", "release", "link", "cancel", "apply", "request", "post", "sync", "retry", "end",
  "rotate", "revoke", "overrule", "reopen", "close", "suggest", "remind", "confirm", "move", "correct", "write", "submit", "sign",
  "resend", "build", "register", "activate", "pause", "share", "accept", "give", "put", "propose", "review", "dismiss", "hold",
  "unlink", "resubmit", "invite", "finish", "unsuspend", "suspend", "restore", "duplicate", "issue", "verify", "forget", "record",
  "undo", "match", "transfer", "pay", "read", "merge", "replace", "split", "pick", "disconnect", "lock", "unlock", "clear",
  "choose", "reassign", "skip", "unskip", "terminate", "drop", "keep", "drill", "append", "change", "allow", "declare", "ack",
  "unmatch", "return", "talk", "receive", "void", "measure", "use", "join", "attach", "take", "ignore", "open", "renew",
  "measure", "eval", "mock", "trial", "step", "begin",
]);

export function pastOf(verb: string): string {
  const irregular = IRREGULAR[verb];
  if (irregular !== undefined) return irregular;
  if (verb.endsWith("e")) return `${verb}d`;
  if (/[^aeiou]y$/.test(verb)) return `${verb.slice(0, -1)}ied`;
  return `${verb}ed`;
}

/** camelCase → lowercase words: "bankAccountsSupplier" → ["bank", "accounts", "supplier"]. */
export function wordsOf(operationId: string): string[] {
  return operationId
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(" ")
    .map((w) => w.toLowerCase())
    .filter((w) => w.length > 0);
}

/** The phrase of an action: "approved bill"; an operationId that does not start with a verb keeps its own words. */
export function phraseOf(operationId: string): string {
  const [first, ...rest] = wordsOf(operationId);
  if (first === undefined) return operationId;
  if (!VERBS.has(first)) return [first, ...rest].join(" ");
  return [pastOf(first), ...rest].join(" ");
}
