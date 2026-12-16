#!/usr/bin/env node
// A stand-in for the `nexus` command, for the deploy script test only. It never reaches the network.
// It answers the `nexus apps …` calls deploy.sh and rollback.sh make, with the field names of the
// platform's deploy guide and the CLI's own help (apps list → .apps[], .servingDeployment.triggerSha,
// .latestDeployment, .publicUrl; apps get → .deployability, .gitProject.id; git-credentials → .cloneUrl,
// .username, .pushToken; git-project list → .gitProjects[]). The app's repository is a local bare git
// repository, seeded with one commit like the platform's. A push "builds" at once: a tree with a
// Dockerfile becomes a HEALTHY deployment that serves; a tree without one becomes FAILED.
//
// Settings: FAKE_NEXUS_STATE (folder for its state, required), FAKE_NEXUS_PROFILE (the only profile it
// accepts), FAKE_NEXUS_PUBLIC_URL (the address it reports for every app).
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const STATE_DIR = process.env.FAKE_NEXUS_STATE;
if (!STATE_DIR) { console.error("fake-nexus: FAKE_NEXUS_STATE is not set"); process.exit(2); }
mkdirSync(STATE_DIR, { recursive: true });
const STATE_FILE = join(STATE_DIR, "state.json");
export const FAKE_TOKEN = "fake-push-token-7f3c9a";

const argv = process.argv.slice(2);
let profile = null;
const rest = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--profile") { profile = argv[++i]; continue; }
  if (argv[i] === "--json") continue;
  rest.push(argv[i]);
}
// The call log never holds a setting's value.
const logged = rest.map((a, i) => (rest[0] === "apps" && rest[1] === "env" && rest[2] === "set" && i === 4 ? a.replace(/=.*/s, "=***") : a));
appendFileSync(join(STATE_DIR, "calls.log"), `${profile ?? "-"} ${logged.join(" ")}\n`);

function out(value) { process.stdout.write(`${JSON.stringify(value, null, 2)}\n`); }
function fail(code, message) { console.error(`Error: ${message}`); process.exit(code); }
if (process.env.FAKE_NEXUS_PROFILE && profile !== process.env.FAKE_NEXUS_PROFILE) fail(1, `profile ${profile} is not configured`);

const state = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : { apps: [], projects: [], n: 0 };
const save = () => writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
const newId = () => { state.n += 1; return `00000000-0000-4000-8000-${String(state.n).padStart(12, "0")}`; };
const git = (args, opts = {}) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts }).trim();
const appById = (id) => state.apps.find((a) => a.id === id) ?? fail(1, `404 no app ${id}`);

/** Turns every new head of an app's main branch into a deployment, like the platform's build on push. */
function sync(app) {
  if (!app.repo) return;
  let head;
  try { head = git(["--git-dir", app.repo, "rev-parse", "--verify", "refs/heads/main"]); } catch { return; }
  if (app.deployments.some((d) => d.sha === head)) return;
  let hasDockerfile = true;
  try { git(["--git-dir", app.repo, "cat-file", "-e", `${head}:Dockerfile`]); } catch { hasDockerfile = false; }
  const version = app.deployments.length + 1;
  if (!hasDockerfile) { app.deployments.push({ sha: head, version, status: "FAILED" }); return; }
  for (const d of app.deployments) if (d.status === "HEALTHY") d.status = "SUPERSEDED";
  app.deployments.push({ sha: head, version, status: "HEALTHY" });
  app.serving = head;
}
function view(app) {
  const latest = app.deployments.at(-1) ?? null;
  return {
    id: app.id,
    name: app.name,
    publicUrl: app.publicUrl,
    visibility: app.public ? "PUBLIC" : "PRIVATE",
    deployability: app.repo ? "DEPLOYABLE" : "NO_SOURCE_ATTACHED",
    latestDeployment: latest ? { triggerSha: latest.sha, status: latest.status, versionNumber: latest.version } : null,
    servingDeployment: app.serving ? { triggerSha: app.serving } : null,
    edgeReachability: app.serving ? "ROUTED" : null,
  };
}

const [group, cmd, sub, ...args] = rest;
if (group !== "apps") fail(2, `unknown command ${group}`);
for (const a of state.apps) sync(a);

switch (cmd) {
  case "list":
    out({ apps: state.apps.map(view) });
    break;
  case "get": {
    const app = appById(sub);
    out({ ...view(app), gitProject: app.project ? { id: app.project, name: app.name, status: "READY" } : null });
    break;
  }
  case "create": {
    const name = sub;
    if (state.apps.some((a) => a.name === name)) fail(1, `409 app ${name} exists`);
    const app = { id: newId(), name, public: args.includes("--public"), publicUrl: process.env.FAKE_NEXUS_PUBLIC_URL ?? `https://${name}.example.invalid`, repo: null, project: null, env: {}, deployments: [], serving: null };
    state.apps.push(app);
    out({ id: app.id, name: app.name, publicUrl: app.publicUrl, deployBranch: "main", visibility: app.public ? "PUBLIC" : "PRIVATE" });
    break;
  }
  case "provision-repo": {
    const app = appById(sub);
    if (app.repo) fail(1, "409 app already has a git project");
    if (state.projects.some((p) => p.name === app.name)) fail(1, `409 git project already exists: name "${app.name}" is already taken in this organization`);
    const repo = join(STATE_DIR, `${app.name}.git`);
    git(["init", "--quiet", "--bare", "--initial-branch=main", repo]);
    const seed = mkdtempSync(join(tmpdir(), "fake-nexus-seed-"));
    git(["init", "--quiet", "--initial-branch=main", seed]);
    writeFileSync(join(seed, "README.md"), `# ${app.name}\n`);
    const who = ["-c", "user.name=vibe-platform", "-c", "user.email=vibe@example.invalid"];
    git([...who, "-C", seed, "add", "README.md"]);
    git([...who, "-C", seed, "commit", "--quiet", "-m", "Initial commit"]);
    git(["-C", seed, "push", "--quiet", repo, "main"]);
    rmSync(seed, { recursive: true, force: true });
    app.repo = repo;
    app.project = newId();
    state.projects.push({ id: app.project, name: app.name });
    out({ gitProject: { id: app.project, name: app.name, status: "PENDING" } });
    break;
  }
  case "git-project":
    if (sub !== "list") fail(2, `unknown git-project command ${sub}`);
    out({ gitProjects: state.projects.map((p) => ({ id: p.id, name: p.name, status: "READY" })) });
    break;
  case "git-credentials": {
    const app = state.apps.find((a) => a.project === sub) ?? fail(1, `404 no project ${sub}`);
    out({ cloneUrl: `file://${app.repo}`, username: "fake-machine-user", pushToken: FAKE_TOKEN, gitHostName: "git.example.invalid", forgejoOrg: "vibe" });
    break;
  }
  case "env": {
    if (sub !== "set") fail(2, `unknown env command ${sub}`);
    const [appId, assignment] = args;
    const app = appById(appId);
    const eq = assignment.indexOf("=");
    const name = assignment.slice(0, eq);
    if (!/^[A-Z][A-Z0-9_]*$/.test(name)) fail(1, "400 NAME must be SCREAMING_SNAKE_CASE");
    app.env[name] = assignment.slice(eq + 1);
    // Like the platform, it answers with the value in plain text: the caller must not print this.
    out({ envVar: { name, value: app.env[name], scope: "ALL" } });
    break;
  }
  case "rollback": {
    const app = appById(sub);
    const toVersion = args.includes("--to-version") ? Number(String(args[args.indexOf("--to-version") + 1]).replace(/^v/, "")) : null;
    const servingIdx = app.deployments.findIndex((d) => d.sha === app.serving);
    const target = toVersion
      ? app.deployments.find((d) => d.version === toVersion && d.status === "SUPERSEDED")
      : app.deployments.slice(0, servingIdx).reverse().find((d) => d.status === "SUPERSEDED");
    if (!target) fail(1, "409 nothing to roll back to");
    app.deployments[servingIdx].status = "SUPERSEDED";
    target.status = "HEALTHY";
    app.serving = target.sha;
    out({ restored: { triggerSha: target.sha, versionNumber: target.version } });
    break;
  }
  case "cluster":
    out({ cluster: { status: "HEALTHY", gitHost: "HEALTHY" } });
    break;
  default:
    fail(2, `unknown command apps ${cmd}`);
}
save();
