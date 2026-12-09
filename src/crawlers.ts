/**
 * `crawlers`: which framework an app is on (from package.json and its files) and the lines that send AI crawler hits for
 * it, from the tag's crawler subpaths (`@nextanalytica/tag/next/crawlers`, `@nextanalytica/tag/cloudflare/crawlers`).
 * Pure: it never edits the developer's source files; the CLI installs the tag and prints the lines.
 * The same lines are in the MCP tool `get_tag` (apps/mcp), and a test there checks both against the tag's real exports.
 */
import { PACKAGE, type App } from "./plan.js";

export const CRAWLERS_DOCS = "https://nextanalytica.app/docs/tracking/ai-crawlers";

export type CrawlerFramework = "next" | "hono" | "express" | "cloudflare-pages" | "cloudflare-worker";

export type CrawlersPlan =
  | { ok: true; framework: CrawlerFramework; label: string; /** the file the lines go in, when it is one file */ file: string | null; /** the tag isn't there yet */ install: boolean; snippet: string; notes: string[] }
  | { ok: false; message: string };

const KEY = "process.env.NEXTANALYTICA_SERVER_KEY";
const IMPORT = `import { sendCrawlerHit } from "${PACKAGE}/next/crawlers";`;
const SERVER_KEY = "Your agent makes the server key with make_server_key; keep it in NEXTANALYTICA_SERVER_KEY on your host, never in a committed file.";
const WRANGLER_CONFIGS = ["wrangler.toml", "wrangler.json", "wrangler.jsonc"];

const SUPPORTED = "Next.js (middleware), Express, Hono, a Vercel deployment of one of them, and Cloudflare Workers and Pages";

function nextPlan(app: App, vercel: boolean): CrawlersPlan {
  const existing = ["middleware.ts", "middleware.js", "src/middleware.ts", "src/middleware.js", "proxy.ts", "proxy.js", "src/proxy.ts", "src/proxy.js"].find(f => app.has(f));
  const file = existing ?? (app.has("src/app") || app.has("src/pages") ? "src/middleware.ts" : "middleware.ts");
  const call = `sendCrawlerHit(req, event, { serverKey: ${KEY} });`;
  const snippet = existing
    ? [`// at the top of the file:`, IMPORT, ``, `// first thing in your middleware function, which takes (req: NextRequest, event: NextFetchEvent):`, call].join("\n")
    : [`import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";`, IMPORT, ``, `export function middleware(req: NextRequest, event: NextFetchEvent) {`, `  ${call}`, `  return NextResponse.next();`, `}`].join("\n");
  return {
    ok: true, framework: "next", label: "Next.js", file, install: !hasTag(app), snippet,
    notes: [
      SERVER_KEY,
      `Keep the key read as written (${KEY}) in this file: Next.js passes middleware the variables it finds in your code.`,
      "Middleware runs before your route, so these hits have no status and read as unknown in crawl_status. A page served from a CDN cache may never reach it.",
      vercel
        ? "On Vercel the sender sends the address Vercel sets, so each bot is checked."
        : "Only Vercel and Netlify give the sender the client's address. Anywhere else the hits are stored as unknown, never verified.",
    ],
  };
}

function honoPlan(app: App, onCloudflare: boolean): CrawlersPlan {
  const lines = onCloudflare
    ? [`app.use(async (c, next) => {`, `  sendCrawlerHit(c.req.raw, c.executionCtx, { serverKey: c.env.NEXTANALYTICA_SERVER_KEY, ip: r => r.headers.get("cf-connecting-ip") ?? undefined });`, `  await next();`, `});`]
    : [`app.use(async (c, next) => {`, `  sendCrawlerHit(c.req.raw, { waitUntil() {} }, { serverKey: ${KEY} });`, `  await next();`, `});`];
  return {
    ok: true, framework: "hono", label: onCloudflare ? "Hono on Cloudflare Workers" : "Hono", file: null, install: !hasTag(app),
    snippet: [IMPORT, ``, `// before your routes:`, ...lines].join("\n"),
    notes: [
      SERVER_KEY,
      ...(onCloudflare
        ? ["Store it as a secret: wrangler secret put NEXTANALYTICA_SERVER_KEY, and add NEXTANALYTICA_SERVER_KEY: string to your app's Bindings type. Cloudflare sets cf-connecting-ip, so each bot is checked."]
        : ["The sender sends the address Vercel and Netlify set; anywhere else the hits are stored as unknown, never verified."]),
      "The hit is sent after your response is on its way, never makes a visitor wait and is dropped after 1 second.",
    ],
  };
}

function expressPlan(app: App): CrawlersPlan {
  return {
    ok: true, framework: "express", label: "Express", file: null, install: !hasTag(app),
    snippet: [IMPORT, ``, `// before your routes:`, `app.use((req, _res, next) => {`, `  try {`, `    const url = \`\${req.protocol}://\${req.get("host")}\${req.originalUrl}\`;`,
      `    sendCrawlerHit(new Request(url, { headers: { "user-agent": req.get("user-agent") ?? "" } }), { waitUntil() {} }, { serverKey: ${KEY} });`,
      `  } catch { /* a bad Host header never breaks a request */ }`, `  next();`, `});`].join("\n"),
    notes: [
      SERVER_KEY,
      "Express has no Request, so the lines build one from the host, the path and the user agent. It needs Node 18 or later.",
      "No address is sent, so every hit is stored as unknown, never verified.",
      "No status is sent either, so the hits read as unknown in crawl_status.",
    ],
  };
}

function pagesPlan(app: App): CrawlersPlan {
  return {
    ok: true, framework: "cloudflare-pages", label: "Cloudflare Pages", file: "functions/_middleware.ts", install: !hasTag(app),
    snippet: [IMPORT, ``, `export const onRequest: PagesFunction<{ NEXTANALYTICA_SERVER_KEY: string }> = async ctx => {`,
      `  sendCrawlerHit(ctx.request, ctx, { serverKey: ctx.env.NEXTANALYTICA_SERVER_KEY, ip: r => r.headers.get("cf-connecting-ip") ?? undefined });`, `  return ctx.next();`, `};`].join("\n"),
    notes: [
      SERVER_KEY,
      "Store it as a Pages secret: wrangler pages secret put NEXTANALYTICA_SERVER_KEY, then deploy again. Cloudflare sets cf-connecting-ip, so each bot is checked.",
      "A request for a static file that Pages serves without a Function never reaches it: add `_routes.json` if you limited the Functions' routes.",
    ],
  };
}

function workerPlan(): CrawlersPlan {
  return {
    ok: true, framework: "cloudflare-worker", label: "Cloudflare Workers", file: "src/worker.ts", install: false,
    snippet: `export { default } from "${PACKAGE}/cloudflare/crawlers";`,
    notes: [
      "The sender is its own Worker in front of your site: make a new folder for it, and in that folder run pnpm add @nextanalytica/tag wrangler. Put the line above in src/worker.ts.",
      `wrangler.toml in that folder: the Worker's name, main = "src/worker.ts" and today's compatibility_date. Then pnpm wrangler deploy and pnpm wrangler secret put NEXTANALYTICA_SERVER_KEY.`,
      SERVER_KEY,
      "In the Cloudflare dashboard, add the route example.com/* (your domain) to that Worker, under Workers & Pages, Settings, Domains & Routes, and set the route to fail open, so the free plan's 100,000 requests a day can never take your site down.",
    ],
  };
}

function hasTag(app: App) { return PACKAGE in { ...app.pkg.dependencies, ...app.pkg.devDependencies }; }

export function crawlersPlan(app: App): CrawlersPlan {
  const deps = { ...app.pkg.dependencies, ...app.pkg.devDependencies };
  const has = (d: string) => d in deps;
  const vercel = app.has("vercel.json") || app.has(".vercel");
  const wrangler = WRANGLER_CONFIGS.find(f => app.has(f));
  const config = wrangler ? app.read(wrangler) ?? "" : "";
  if (has("next")) return nextPlan(app, vercel);
  if (has("hono")) return honoPlan(app, !!wrangler);
  if (has("express")) return expressPlan(app);
  if (wrangler) {
    // Pages: its own setting, or a functions folder with no Worker entry; anything else is a Worker
    const pages = /pages_build_output_dir/.test(config) || (app.has("functions") && !/\bmain\b/.test(config));
    return pages ? pagesPlan(app) : workerPlan();
  }
  return { ok: false, message: `No framework I know here${vercel ? " (it is deployed on Vercel, which runs Next.js, Express or Hono: none is in package.json)" : ""}. AI crawler tracking is set up for ${SUPPORTED}. For another setup, see ${CRAWLERS_DOCS}.` };
}
