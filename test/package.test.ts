/** The package's front door: two bin names for one file (npx needs them to agree), and no secret in a file the wizard writes. */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("the wizard package", () => {
  it("has the bins nextanalytica and nextanalytica-wizard, both the one file, so `npx @nextanalytica/wizard` still runs it", () => {
    const { bin } = JSON.parse(read("package.json")) as { bin: Record<string, string> };
    expect(bin).toEqual({ "nextanalytica-wizard": "./dist/cli.js", nextanalytica: "./dist/cli.js" });
  });

  it("never writes to an env file: the only files it writes are the tag's file and Cursor's config (crawlers.ts only prints lines)", () => {
    expect(read("src/cli.ts")).not.toMatch(/["'`/]\.env|dotenv/);
    expect([...read("src/cli.ts").matchAll(/writeFileSync\(([^,]+),/g)].map(m => m[1])).toEqual(["file", "join(dir"]); // Cursor's config, and join(dir, p.file): the tag's file
  });

  it("does nothing to the computer beyond its folder, the agents' own commands and Cursor's config", () => {
    for (const f of readdirSync(new URL("../src/", import.meta.url))) expect(read(`src/${f}`), f).not.toMatch(/\.(bash|zsh)rc|\.profile|\.zprofile|\/usr\/local\/bin/);
  });
});
