/**
 * The wizard's crawlers command: which framework an app is on (from package.json and its files), and the lines to add
 * for it. The plan never edits a file; the lines come from the tag's crawler subpaths.
 */
import { describe, expect, it } from "vitest";
import { CRAWLERS_DOCS, crawlersPlan, type CrawlersPlan } from "../src/crawlers.ts";
import type { App } from "../src/plan.ts";

const fixture = (deps: Record<string, string>, files: Record<string, string> = {}): App => ({
  pkg: { dependencies: deps }, has: p => p in files || Object.keys(files).some(f => f.startsWith(`${p}/`)), read: p => files[p] ?? null,
  list: d => Object.keys(files).filter(f => f.startsWith(`${d}/`) && !f.slice(d.length + 1).includes("/")).map(f => f.slice(d.length + 1)),
});
const found = (app: App) => { const p = crawlersPlan(app); if (!p.ok) throw new Error(p.message); return p as Extract<CrawlersPlan, { ok: true }>; };

describe("crawlers: Next.js", () => {
  it("a new middleware.ts, the whole file, with the key read in the app's own code", () => {
    const p = found(fixture({ next: "15" }, { "app/layout.tsx": "" }));
    expect(p).toMatchObject({ framework: "next", file: "middleware.ts", install: true });
    expect(p.snippet).toContain(`import { sendCrawlerHit } from "@nextanalytica/tag/next/crawlers";`);
    expect(p.snippet).toContain("sendCrawlerHit(req, event, { serverKey: process.env.NEXTANALYTICA_SERVER_KEY });");
    expect(p.snippet).toContain("return NextResponse.next();");
  });

  it("src/middleware.ts when the app lives under src/", () => {
    expect(found(fixture({ next: "15" }, { "src/app/layout.tsx": "" })).file).toBe("src/middleware.ts");
  });

  it("an existing middleware keeps what it does: the import and one call at its top, in its own file", () => {
    const p = found(fixture({ next: "15" }, { "middleware.ts": "export function middleware() {}" }));
    expect(p.file).toBe("middleware.ts");
    expect(p.snippet).not.toContain("NextResponse.next()");
    expect(p.snippet).toContain("sendCrawlerHit(req, event, { serverKey: process.env.NEXTANALYTICA_SERVER_KEY });");
    expect(found(fixture({ next: "16" }, { "src/proxy.ts": "" })).file).toBe("src/proxy.ts");
  });

  it("Vercel is a note about the address, not another framework", () => {
    const p = found(fixture({ next: "15" }, { "vercel.json": "{}" }));
    expect(p.framework).toBe("next");
    expect(p.notes.join(" ")).toMatch(/Vercel/);
    expect(p.notes.join(" ")).toMatch(/address/);
    expect(found(fixture({ next: "15" })).notes.join(" ")).not.toMatch(/Vercel sets/);
  });
});

describe("crawlers: Hono", () => {
  it("on Node: the real request, no execution context, the key from process.env", () => {
    const p = found(fixture({ hono: "4", "@hono/node-server": "1" }));
    expect(p).toMatchObject({ framework: "hono", install: true, file: null });
    expect(p.snippet).toContain(`import { sendCrawlerHit } from "@nextanalytica/tag/next/crawlers";`);
    expect(p.snippet).toContain("sendCrawlerHit(c.req.raw, { waitUntil() {} }, { serverKey: process.env.NEXTANALYTICA_SERVER_KEY });");
    expect(p.snippet).not.toContain("executionCtx");
  });

  it("on Cloudflare Workers (a wrangler config): the execution context, the binding and Cloudflare's address header", () => {
    const p = found(fixture({ hono: "4" }, { "wrangler.jsonc": "{}" }));
    expect(p.framework).toBe("hono");
    expect(p.snippet).toContain("sendCrawlerHit(c.req.raw, c.executionCtx, { serverKey: c.env.NEXTANALYTICA_SERVER_KEY");
    expect(p.snippet).toContain(`r.headers.get("cf-connecting-ip") ?? undefined`);
    expect(p.notes.join(" ")).toMatch(/wrangler secret put NEXTANALYTICA_SERVER_KEY/);
  });

  it("wins over Express and a Worker when the app has both", () => {
    expect(found(fixture({ hono: "4", express: "5" }, { "wrangler.toml": "" })).framework).toBe("hono");
  });
});

describe("crawlers: Express", () => {
  it("builds a Request from the user agent and the address, and can never throw into a request", () => {
    const p = found(fixture({ express: "5" }));
    expect(p).toMatchObject({ framework: "express", install: true, file: null });
    expect(p.snippet).toContain(`import { sendCrawlerHit } from "@nextanalytica/tag/next/crawlers";`);
    expect(p.snippet).toContain(`new Request(url, { headers: { "user-agent": req.get("user-agent") ?? "" } })`);
    expect(p.snippet).toContain("process.env.NEXTANALYTICA_SERVER_KEY");
    expect(p.snippet).toMatch(/try \{[\s\S]*\} catch/);
    expect(p.snippet).toContain("next();");
  });

  it("says the hits are stored as unknown, because no address is sent", () => {
    expect(found(fixture({ express: "5" })).notes.join(" ")).toMatch(/unknown/);
  });
});

describe("crawlers: Cloudflare", () => {
  it("Pages: a Pages Function in functions/_middleware.ts", () => {
    const p = found(fixture({ wrangler: "4" }, { "wrangler.toml": `name = "site"\npages_build_output_dir = "./dist"\n` }));
    expect(p).toMatchObject({ framework: "cloudflare-pages", file: "functions/_middleware.ts", install: true });
    expect(p.snippet).toContain("sendCrawlerHit(ctx.request, ctx, { serverKey: ctx.env.NEXTANALYTICA_SERVER_KEY");
    expect(p.snippet).toContain("return ctx.next();");
    expect(crawlersPlan(fixture({}, { "functions/api.ts": "" })).ok).toBe(false); // a functions folder alone proves nothing
  });

  it("Pages with a functions folder and no Worker entry is Pages too", () => {
    expect(found(fixture({ wrangler: "4" }, { "functions/_middleware.ts": "", "wrangler.json": "{}" })).framework).toBe("cloudflare-pages");
  });

  it("a Worker: the sender is its own Worker in front, in a new folder, so nothing is installed here", () => {
    const p = found(fixture({ wrangler: "4" }, { "wrangler.toml": `name = "api"\nmain = "src/index.ts"\n` }));
    expect(p).toMatchObject({ framework: "cloudflare-worker", install: false });
    expect(p.snippet).toContain(`export { default } from "@nextanalytica/tag/cloudflare/crawlers";`);
    expect(p.notes.join(" ")).toMatch(/pnpm add @nextanalytica\/tag wrangler|add @nextanalytica\/tag wrangler/);
    expect(p.notes.join(" ")).toMatch(/fail open/);
    expect(p.notes.join(" ")).toMatch(/NEXTANALYTICA_SERVER_KEY/);
  });
});

describe("crawlers: install and package manager", () => {
  it("skips the install when the tag is already a dependency, or a dev dependency", () => {
    expect(found(fixture({ express: "5", "@nextanalytica/tag": "1" })).install).toBe(false);
    const dev: App = { ...fixture({ express: "5" }), pkg: { dependencies: { express: "5" }, devDependencies: { "@nextanalytica/tag": "1" } } };
    expect(found(dev).install).toBe(false);
  });
});

describe("crawlers: nothing it knows", () => {
  it("names the supported frameworks and the docs page", () => {
    const p = crawlersPlan(fixture({ react: "19" }));
    expect(p.ok).toBe(false);
    if (p.ok) return;
    for (const w of ["Next.js", "Express", "Hono", "Vercel", "Cloudflare"]) expect(p.message).toContain(w);
    expect(p.message).toContain(CRAWLERS_DOCS);
    expect(CRAWLERS_DOCS).toBe("https://nextanalytica.app/docs/tracking/ai-crawlers");
  });

  it("a Vercel deployment with no framework it knows: still no match, and the message says Vercel runs one of them", () => {
    const p = crawlersPlan(fixture({}, { "vercel.json": "{}" }));
    expect(p.ok).toBe(false);
    if (!p.ok) expect(p.message).toMatch(/Vercel/);
  });
});

describe("crawlers: never a real key", () => {
  it("no snippet holds a key or a token", () => {
    for (const app of [fixture({ next: "15" }), fixture({ hono: "4" }), fixture({ hono: "4" }, { "wrangler.toml": "" }), fixture({ express: "5" }), fixture({ wrangler: "4" }, { "wrangler.toml": "pages_build_output_dir = \"d\"" }), fixture({ wrangler: "4" }, { "wrangler.toml": "main = \"x\"" })]) {
      const p = found(app);
      expect(p.snippet + p.notes.join(" ")).not.toMatch(/nask_[A-Za-z0-9]|na_[A-Za-z0-9]{8}/);
    }
  });
});
