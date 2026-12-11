/**
 * What a run of the wizard is, from its arguments and whether the folder has a package.json: the one place that
 * decides, so a run can be told apart (a per-run event later, BACKLOG E15.1) and the old commands keep their meaning.
 */
import { describe, expect, it } from "vitest";
import { chooseMode, setupAnyNext, SKILLS_URL, skillsCommand, tokenOf, wantsSkills } from "../src/mode.ts";

describe("the wizard's mode", () => {
  it("keeps the old commands: check, mcp-analytics and crawlers, whatever the folder holds", () => {
    for (const has of [true, false]) {
      expect(chooseMode(["check", "na_abc123XYZ789"], has)).toBe("check");
      expect(chooseMode(["mcp-analytics", "--yes"], has)).toBe("mcp-analytics");
      expect(chooseMode(["crawlers"], has)).toBe("crawlers");
    }
  });

  it("a token, as the first word or --project, only adds the tag", () => {
    expect(chooseMode(["na_abc123XYZ789", "--yes"], true)).toBe("tag-key");
    expect(chooseMode(["--project", "na_abc123XYZ789"], true)).toBe("tag-key");
    expect(chooseMode(["--yes", "--dir", "app", "na_abc123XYZ789"], false)).toBe("tag-key");
    expect(tokenOf(["--yes", "--dir", "app", "na_abc123XYZ789"])).toBe("na_abc123XYZ789");
    expect(tokenOf(["--project", "na_x"])).toBe("na_x");
  });

  it("with no token it signs in: for a JavaScript app when there is a package.json, for any other folder when there is none", () => {
    expect(chooseMode([], true)).toBe("setup-js");
    expect(chooseMode(["--yes", "--no-install", "--mcp", "https://mcp.example.com/mcp"], true)).toBe("setup-js");
    expect(chooseMode([], false)).toBe("setup-any");
    expect(chooseMode(["--yes", "--dir", "app"], false)).toBe("setup-any");
    // the value of a flag is not a token
    expect(tokenOf(["--dir", "app", "--mcp", "https://x/mcp"])).toBe("");
  });

  it("the skills are offered with the command people can run themselves, and --yes only when the person said so", () => {
    expect(SKILLS_URL).toBe("https://nextanalytica.app/skills");
    expect(skillsCommand(false)).toEqual(["npx", ["-y", "skills", "add", "https://nextanalytica.app/skills"]]);
    expect(skillsCommand(true)[1].at(-1)).toBe("--yes");
  });

  it("the skills are installed on --skills, or on a yes at a terminal; --yes alone and a run with no terminal only print the command", () => {
    expect(wantsSkills({ skills: true, yes: false, tty: false, answer: "" })).toBe(true);
    expect(wantsSkills({ skills: true, yes: true, tty: false, answer: "" })).toBe(true);
    expect(wantsSkills({ skills: false, yes: false, tty: true, answer: "y" })).toBe(true);
    expect(wantsSkills({ skills: false, yes: false, tty: true, answer: "Yes" })).toBe(true);
    expect(wantsSkills({ skills: false, yes: false, tty: true, answer: "" })).toBe(false);
    expect(wantsSkills({ skills: false, yes: true, tty: true, answer: "y" })).toBe(false);
    expect(wantsSkills({ skills: false, yes: false, tty: false, answer: "y" })).toBe(false);
  });

  it("a folder with no package.json is told to ask the agent, by the project's name, and what was written", () => {
    const t = setupAnyNext("shop", false);
    expect(t).toContain('"set up nextanalytica for the project shop"');
    expect(t).toContain("Nothing in this folder was changed");
    const w = setupAnyNext("shop", true);
    expect(w).not.toContain("Nothing in this folder was changed");
    expect(w).toContain("skills");
  });
});
