/**
 * What a run of the wizard is. Everything that decides it lives here (cli.ts only acts on the answer), so a per-run
 * event can be taken in one place later (BACKLOG E15.1): the mode at the start, the exit code at the end.
 */
export type Mode = "check" | "mcp-analytics" | "crawlers" | "tag-key" | "setup-js" | "setup-any";

/** The flags that take a value: a word after one of them is its value, never a token. */
const WITH_VALUE = ["--dir", "--project", "--mcp", "--api-host"];

/** The project token in the arguments: `--project na_…`, or the first word that isn't a flag or a flag's value. "" when none. */
export function tokenOf(args: string[]): string {
  const i = args.indexOf("--project");
  if (i >= 0 && args[i + 1]) return args[i + 1]!;
  return args.find((a, j) => !a.startsWith("--") && !WITH_VALUE.includes(args[j - 1] ?? "")) ?? "";
}

export function chooseMode(args: string[], hasPackageJson: boolean): Mode {
  if (args[0] === "check" || args[0] === "mcp-analytics" || args[0] === "crawlers") return args[0];
  if (tokenOf(args)) return "tag-key";
  return hasPackageJson ? "setup-js" : "setup-any";
}

export const SKILLS_URL = "https://nextanalytica.app/skills";

/** The command that installs the two skills (nextanalytica-setup, nextanalytica-ask) for the person's agents. */
export function skillsCommand(yes: boolean): [string, string[]] {
  return ["npx", ["-y", "skills", "add", SKILLS_URL, ...(yes ? ["--yes"] : [])]];
}

/** Whether the skills are installed now: on --skills, or on a yes at a terminal. --yes alone doesn't (they write into the folder). */
export function wantsSkills(o: { skills: boolean; yes: boolean; tty: boolean; answer: string }): boolean {
  return o.skills || (o.tty && !o.yes && /^y(es)?$/i.test(o.answer));
}

/** What a folder with no package.json is told once it is signed in and its agents are connected. */
export function setupAnyNext(project: string, skillsWritten: boolean): string {
  const changed = skillsWritten ? "The skills were added to this folder (.agents/skills, .claude/skills and skills-lock.json); nothing else was changed." : "Nothing in this folder was changed.";
  return `${changed} Now ask your agent: "set up nextanalytica for the project ${project}". It adds the tag for your stack and checks the first visit arrives.`;
}
