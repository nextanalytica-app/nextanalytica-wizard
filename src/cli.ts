#!/usr/bin/env node
/**
 * `npx -y @nextanalytica/wizard@latest na_…` in the app's folder (BACKLOG E3.4): finds the framework and the package
 * manager, shows the change to one file, and on a yes writes it and installs @nextanalytica/tag.
 *   --yes          apply without asking (CI, or an agent that already showed the change)
 *   --no-install   change the file only
 *   --dir <path>   the app's folder (default: here)
 * `check na_…` only asks nextanalytica whether it knows the key (no folder, no change); --api-host <url> overrides the host.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { check } from "./check.js";
import { diff, installCommand, packageManager, plan, validKey, type App } from "./plan.js";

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
  if (args[0] === "check") {
    const r = await check(args.slice(1).find((a, i) => !a.startsWith("--") && args[i] !== "--api-host") ?? "", { host: opt("--api-host") });
    say(r.message);
    return r.code;
  }
  const pkgPath = join(dir, "package.json");
  if (!existsSync(pkgPath)) { say(`No package.json in ${dir}. Run this in your app's folder, or add the script line to your pages by hand.`); return 1; }
  // the token: the first word that isn't a flag or a flag's value
  const positional = args.filter((a, i) => !a.startsWith("--") && !["--dir", "--project"].includes(args[i - 1] ?? ""));
  let key = opt("--project") ?? positional[0] ?? "";
  if (!key && process.stdin.isTTY) key = await ask("Your project token (Tracking, in nextanalytica; it starts with na_): ");
  if (!validKey(key)) { say("That isn't a project token. It starts with na_ and is in nextanalytica, under Tracking."); return 1; }

  const app: App = {
    pkg: JSON.parse(readFileSync(pkgPath, "utf8")),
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
    say(`\nNothing changed. To apply it, run the same command with --yes.`);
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
