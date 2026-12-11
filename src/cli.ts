#!/usr/bin/env node
/**
 * `npx -y @nextanalytica/wizard@latest na_…` in the app's folder (BACKLOG E3.4): finds the framework and the package
 * manager, shows the change to one file, and on a yes writes it and installs @nextanalytica/tag.
 * With no token it does the whole setup: signs the person in through the browser (signin.ts), makes the project or
 * takes one of theirs, adds the tag the same way, then connects their agents to the MCP server (agents.ts).
 *   --yes          apply without asking (CI, or an agent that already showed the change)
 *   --no-install   change the file only
 *   --dir <path>   the app's folder (default: here)
 *   --mcp <url>    another MCP server to sign in to (a self-host's), with no token
 * `mcp-analytics` is for an MCP server: installs @nextanalytica/mcp-analytics and prints the lines to add; it never edits
 * your source files (--dir, --yes and --no-install work as above).
 * `crawlers` sets up AI crawler tracking: finds the framework (Next.js, Express, Hono, Vercel, Cloudflare), installs
 * @nextanalytica/tag if it is missing and prints the lines to add; it never edits your source files (--dir, --yes and
 * --no-install work as above).
 * With no `package.json` it adds no tag and writes no file of its own: signs in, makes the project, connects the agents
 * and offers the skills (which write into the folder when taken), then says to ask the agent "set up nextanalytica" (the
 * skills do the rest for any stack).
 *   --skills       install the skills without asking (a yes by flag; --yes alone doesn't, they write into the folder)
 * `check na_…` only asks nextanalytica whether it knows the key (no folder, no change); --api-host <url> overrides the host.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { agentsFound, BY_HAND, cursorConfig, cursorHas, FIRST_ASK } from "./agents.js";
import { check } from "./check.js";
import { CRAWLERS_DOCS, crawlersPlan } from "./crawlers.js";
import { MCP_PACKAGE, STATELESS_NOTE, VERSION_NOTE, mcpAnalyticsPlan, snippet } from "./mcp-analytics.js";
import { diff, installCommand, PACKAGE, packageManager, plan, validKey, type App } from "./plan.js";
import { chooseMode, setupAnyNext, skillsCommand, tokenOf, wantsSkills } from "./mode.js";
import { listProjects, MCP_URL, signIn, tagKey, type Session } from "./signin.js";

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const opt = (f: string) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
const dir = resolve(opt("--dir") ?? ".");
const say = (s = "") => process.stdout.write(s + "\n");

async function ask(q: string) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try { return (await rl.question(q)).trim(); } finally { rl.close(); }
}

async function main() {
  const pkgPath = join(dir, "package.json");
  const mode = chooseMode(args, existsSync(pkgPath));
  if (mode === "check") {
    const r = await check(args.slice(1).find((a, i) => !a.startsWith("--") && args[i] !== "--api-host") ?? "", { host: opt("--api-host") });
    say(r.message);
    return r.code;
  }
  if (mode === "mcp-analytics") return mcpAnalytics();
  if (mode === "crawlers") return crawlers();
  const mcpUrl = opt("--mcp") ?? MCP_URL;
  if (mode === "setup-any") return setupAny(mcpUrl);
  if (!existsSync(pkgPath)) { say(`No package.json in ${dir}. Run this in your app's folder, or add the script line to your pages by hand.`); return 1; }
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as App["pkg"] & { name?: unknown };
  if (mode === "tag-key") {
    const key = tokenOf(args);
    if (!validKey(key)) { say("That isn't a project token. It starts with na_ and is in nextanalytica, under Tracking."); return 1; }
    return addTag(pkg, key, "the same command with --yes");
  }
  // no token: sign in, take the project's key, and let the access go before anything else happens
  const session = await signIn({ mcpUrl, say, open: openBrowser, paste: process.stdin.isTTY ? pasted : undefined });
  let signedKey: string;
  try { signedKey = (await projectKey(session, typeof pkg.name === "string" && pkg.name ? pkg.name.replace(/^@[^/]+\//, "") : basename(dir))).key; } finally { await session.revoke(); }
  say(`Signed in. Your project's token is ${signedKey}.\n`);
  const code = await addTag(pkg, signedKey, `npx -y @nextanalytica/wizard@latest ${signedKey} --yes`);
  await connectAgents(mcpUrl);
  await offerSkills();
  say(`\n${FIRST_ASK}`);
  return code;
}

/** A folder with no package.json (any stack, or none yet): sign in, the project, the agents and the skills; no tag, no file of its own. */
async function setupAny(mcpUrl: string) {
  if (!existsSync(dir)) { say(`There is no folder ${dir}.`); return 1; }
  const session = await signIn({ mcpUrl, say, open: openBrowser, paste: process.stdin.isTTY ? pasted : undefined });
  let project: string;
  try { project = (await projectKey(session, basename(dir) || "my-site")).name; } finally { await session.revoke(); }
  say(`Signed in. Your project is ${project}.`);
  await connectAgents(mcpUrl);
  const skills = await offerSkills();
  say(`\n${setupAnyNext(project, skills)}`);
  return 0;
}

/** The two skills, through the skills command, on a yes (--skills says it): it writes into the folder, so --yes alone doesn't. True when they were installed. */
async function offerSkills() {
  const [cmd, cmdArgs] = skillsCommand(flag("--skills")), line = `${cmd} ${cmdArgs.join(" ")}`;
  say();
  const tty = !!process.stdin.isTTY, skills = flag("--skills"), yes = flag("--yes");
  const answer = !skills && tty && !yes ? await ask(`Install the nextanalytica skills? They teach your agent to set up the tag and to answer from your data. It runs: ${line} [y/N] `) : "";
  if (!wantsSkills({ skills, yes, tty, answer })) { say(`To install the skills, run: ${line}`); return false; }
  const r = spawnSync(cmd, cmdArgs, { cwd: dir, stdio: "inherit", shell: process.platform === "win32" });
  if (r.status !== 0) { say(`\nThe skills didn't install. Run it yourself: ${line}`); return false; }
  return true;
}

/** The MCP server's analytics: installs the package on a yes, then prints the lines to add. Source files are never changed. */
async function mcpAnalytics() {
  const pkgPath = join(dir, "package.json");
  if (!existsSync(pkgPath)) { say(`No package.json in ${dir}. Run this in your MCP server's folder.`); return 1; }
  const p = mcpAnalyticsPlan(JSON.parse(readFileSync(pkgPath, "utf8")) as App["pkg"]);
  if (p.sdk === null) { say(p.message); return 1; }
  const pm = packageManager({ has: f => existsSync(join(dir, f)) }), [cmd, cmdArgs] = installCommand(pm, MCP_PACKAGE);
  if (!flag("--no-install")) {
    if (!flag("--yes") && !(process.stdin.isTTY && /^y(es)?$/i.test(await ask(`Install ${MCP_PACKAGE}? It runs: ${cmd} ${cmdArgs.join(" ")} [y/N] `)))) {
      say(`Nothing installed. To install it, run: ${cmd} ${cmdArgs.join(" ")}`);
    } else {
      const r = spawnSync(cmd, cmdArgs, { cwd: dir, stdio: "inherit", shell: process.platform === "win32" });
      if (r.status !== 0) { say(`\nThe install didn't finish. Run it yourself: ${cmd} ${cmdArgs.join(" ")}`); return 1; }
    }
  }
  say(`\nAdd these lines to your server:\n\n${snippet(p.sdk)}\n`);
  say(VERSION_NOTE);
  say(STATELESS_NOTE);
  say("Add NEXTANALYTICA_SERVER_KEY=nask_… to your server's settings: your agent makes one with make_server_key.");
  return 0;
}

/** AI crawler tracking: installs the tag on a yes when it is missing, then prints the lines for the app's framework. Source files are never changed. */
async function crawlers() {
  const pkgPath = join(dir, "package.json");
  if (!existsSync(pkgPath)) { say(`No package.json in ${dir}. Run this in your app's folder.`); return 1; }
  const app: App = {
    pkg: JSON.parse(readFileSync(pkgPath, "utf8")) as App["pkg"],
    has: p => existsSync(join(dir, p)),
    read: p => (existsSync(join(dir, p)) ? readFileSync(join(dir, p), "utf8") : null),
    list: d => (existsSync(join(dir, d)) ? readdirSync(join(dir, d)) : []),
  };
  const p = crawlersPlan(app);
  if (!p.ok) { say(p.message); return 1; }
  say(`Found ${p.label}.`);
  const pm = packageManager(app), [cmd, cmdArgs] = installCommand(pm);
  if (p.install && !flag("--no-install")) {
    if (!flag("--yes") && !(process.stdin.isTTY && /^y(es)?$/i.test(await ask(`Install ${PACKAGE}? It runs: ${cmd} ${cmdArgs.join(" ")} [y/N] `)))) {
      say(`Nothing installed. To install it, run: ${cmd} ${cmdArgs.join(" ")}`);
    } else {
      const r = spawnSync(cmd, cmdArgs, { cwd: dir, stdio: "inherit", shell: process.platform === "win32" });
      if (r.status !== 0) { say(`\nThe install didn't finish. Run it yourself: ${cmd} ${cmdArgs.join(" ")}`); return 1; }
    }
  }
  say(`\nAdd these lines${p.file ? ` to ${p.file}` : ""}:\n\n${p.snippet}\n`);
  for (const n of p.notes) say(n);
  say(`\nUse one sender per site, or every hit counts twice. Then ask your agent to call check_setup: it names the sender once its first hit arrives, which can take hours or days.\nDocs: ${CRAWLERS_DOCS}`);
  return 0;
}

function openBrowser(url: string) {
  const [cmd, a]: [string, string[]] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]] : ["xdg-open", [url]];
  try { spawn(cmd, a, { stdio: "ignore", detached: true }).on("error", () => {}).unref(); } catch { /* the address is printed too */ }
}

async function pasted(signal: AbortSignal) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try { return await rl.question("", { signal }); } finally { rl.close(); }
}

/** One of the person's projects when they pick it; otherwise a project named after the app (the same name, the same project). Its key and name. */
async function projectKey(s: Session, name: string): Promise<{ key: string; name: string }> {
  const mine = flag("--yes") || !process.stdin.isTTY ? [] : await listProjects(s);
  if (mine.length) {
    say(`Your projects:\n${mine.map((p, i) => `  ${i + 1}) ${p.project}`).join("\n")}\n  0) a new project, ${name}`);
    const n = Number(await ask(`Which one? [0-${mine.length}] `));
    if (Number.isInteger(n) && n >= 1 && n <= mine.length) return { key: await tagKey(s, { id: mine[n - 1]!.id }), name: mine[n - 1]!.project };
  }
  return { key: await tagKey(s, { name }), name };
}

/** Each agent found on this computer, on a yes: its own command, or its config file. No key is written anywhere. */
async function connectAgents(mcpUrl: string) {
  const win = process.platform === "win32";
  const found = agentsFound(mcpUrl, { has: cmd => spawnSync(cmd, ["--version"], { stdio: "ignore", shell: win }).status === 0, cursor: existsSync(join(homedir(), ".cursor")) });
  say();
  if (!found.length) say(`No agent found on this computer. ${BY_HAND(mcpUrl)}`);
  for (const a of found) {
    const line = a.run ? [a.run[0], ...a.run[1].map(x => (x.includes("{") ? `'${x}'` : x))].join(" ") : `add nextanalytica to ~/${a.file}`;
    const file = a.file ? join(homedir(), a.file) : "";
    // an agent that has it already is left alone (VS Code has no command to ask, so it is offered every time)
    if (a.check ? spawnSync(a.check[0], a.check[1], { stdio: "ignore", shell: win }).status === 0 : a.key === "cursor" && existsSync(file) && cursorHas(readFileSync(file, "utf8"))) { say(`${a.name} has nextanalytica already.`); continue; }
    if (!flag("--yes") && !(process.stdin.isTTY && /^y(es)?$/i.test(await ask(`Connect ${a.name}? It runs: ${line} [y/N] `)))) { say(`To connect ${a.name}: ${line}`); continue; }
    let ok: boolean;
    if (a.run) ok = spawnSync(a.run[0], a.run[1], { stdio: "inherit", shell: win }).status === 0;
    else {
      const next = cursorConfig(existsSync(file) ? readFileSync(file, "utf8") : null, mcpUrl);
      if ((ok = next !== null)) writeFileSync(file, next);
    }
    say(ok ? `Connected ${a.name}. ${a.then}` : `${a.name} isn't connected (it may have nextanalytica already). By hand: ${line}`);
  }
}

/** Adds the tag with this key: the change to one file, shown first; `again` is what to run to apply it after a no. */
async function addTag(pkg: App["pkg"], key: string, again: string) {
  const app: App = {
    pkg,
    has: p => existsSync(join(dir, p)),
    read: p => (existsSync(join(dir, p)) ? readFileSync(join(dir, p), "utf8") : null),
    list: d => (existsSync(join(dir, d)) ? readdirSync(join(dir, d)) : []),
  };
  const p = plan(app, key), pm = packageManager(app);
  if (!p.ok) { say(p.why); if (p.byHand) say(`\nBy hand: ${p.byHand}`); return 1; }
  if (p.already) { say(`${p.file} already has the tag. Nothing to do.`); return 0; }

  say(`Found ${p.framework}, ${pm}. This is the change to ${p.file}${p.before === null ? " (a new file)" : ""}:\n`);
  say(diff(p.before, p.after));
  const install = !flag("--no-install"), [cmd, cmdArgs] = installCommand(pm);
  say(`\nThen: ${install ? `${cmd} ${cmdArgs.join(" ")}` : "no install (--no-install)"}`);
  if (!flag("--yes") && !(process.stdin.isTTY && /^y(es)?$/i.test(await ask("\nApply it? [y/N] ")))) {
    say(`\nNothing changed. To apply it, run ${again}.`);
    return 0;
  }

  mkdirSync(dirname(join(dir, p.file)), { recursive: true });
  writeFileSync(join(dir, p.file), p.after);
  say(`Changed ${p.file}.`);
  if (install) {
    const r = spawnSync(cmd, cmdArgs, { cwd: dir, stdio: "inherit", shell: process.platform === "win32" });
    if (r.status !== 0) { say(`\nThe install didn't finish. Run it yourself: ${cmd} ${cmdArgs.join(" ")}`); return 1; }
  }
  say("\nDone. Deploy your site; nextanalytica says when the tag is seen (Tracking).");
  return 0;
}

main().then(code => { process.exitCode = code; }, e => { say(`The wizard stopped: ${(e as Error).message}`); process.exitCode = 1; });
