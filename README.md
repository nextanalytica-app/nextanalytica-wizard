# @nextanalytica/wizard

Sets up [nextanalytica](https://nextanalytica.app) with one command. Run it in your app's folder (or any folder):

```sh
curl -fsSL https://nextanalytica.app/install.sh | sh
```

That checks for Node.js 18 or newer and runs this wizard. It adds nothing to your PATH and edits no shell file. Or run the wizard yourself, the same thing:

```sh
npx -y @nextanalytica/wizard@latest
```

It also installs as `nextanalytica`. It does these things, in order:

1. Opens your browser to sign in to nextanalytica. A new email gets an account.
2. Makes a project named after your app or folder, or lets you pick one you already have.
3. In a JavaScript app (a `package.json`): finds the framework (Next.js, React, Remix and React Router, Vue, Nuxt,
   SvelteKit, Astro, Gatsby) and the package manager (from the lockfile), shows the change to one file, and on a yes
   writes it and installs `@nextanalytica/tag`. When a file doesn't look as expected it says what to add by hand
   instead. In any other folder it adds no tag and changes nothing unless you take the skills.
4. Connects the agents it finds on your computer to the nextanalytica MCP server, asking before each: Claude Code,
   Codex and VS Code by their own command, Cursor by `~/.cursor/mcp.json`. For any other agent it prints the address
   to add.
5. Offers to install two skills for your agent, `nextanalytica-setup` (adds the tag for any stack and proves the
   first visit arrives) and `nextanalytica-ask` (answers from your data), with
   `npx -y skills add https://nextanalytica.app/skills`.

Then it says what to ask your agent: in a folder with no `package.json`, to set up nextanalytica for the project it made.

The sign-in is kept in memory only and ended as soon as the wizard has your project's token. No key is written to
your agent's settings: each agent signs in by itself.

- `--yes` applies the change and connects the agents without asking (it does not install the skills: they write into the folder)
- `--skills` installs the skills without asking
- `--no-install` changes the file only
- `--dir <path>` runs on another folder
- `--mcp <url>` signs in to another nextanalytica server (a self-host's)

## No browser on this computer?

Open the address the wizard prints on another computer. After **Allow**, that browser lands on a page that can't
load: copy the page's address (it starts with `http://127.0.0.1`) and paste it into the terminal.

## With a project token

Already have a project? Pass its token (in nextanalytica, under Tracking) and the wizard only adds the tag: no
sign-in, and no agent is connected.

```sh
npx -y @nextanalytica/wizard@latest na_…
```

## An MCP server?

For a server built with the official TypeScript MCP SDK, run the wizard's `mcp-analytics` command in the server's
folder. It installs [`@nextanalytica/mcp-analytics`](https://nextanalytica.app/docs/tracking/mcp-analytics) with your
package manager (asking first) and prints the lines to add; it never edits your source files. The lines are for a
server that lives across requests, such as one over stdio. A server that makes a new `McpServer` for each request
passes the request's `User-Agent` and a connection key to `track`; the command points to that part of the docs.

```sh
npx -y @nextanalytica/wizard@latest mcp-analytics
```

- `--yes` installs without asking
- `--no-install` prints the lines only
- `--dir <path>` runs on another folder

## AI crawlers?

AI crawlers (ChatGPT, Claude, Perplexity and others) never run the tag, so a sender on your server counts them. Run
the wizard's `crawlers` command in the app's folder. It finds the framework from `package.json` and your files
(Next.js middleware, Express, Hono, a Vercel deployment, Cloudflare Workers and Pages), installs
`@nextanalytica/tag` with your package manager when it is missing (asking first) and prints the exact lines for your
framework from the tag's crawler subpaths. It never edits your source files. With a framework it doesn't know, it
says which ones it supports and points to the
[docs](https://nextanalytica.app/docs/tracking/ai-crawlers).

```sh
npx -y @nextanalytica/wizard@latest crawlers
```

- `--yes` installs without asking
- `--no-install` prints the lines only
- `--dir <path>` runs on another folder

Your agent can do the same from one prompt, "add AI crawler tracking": the `crawlers` section of `get_tag` has these
lines and this command.

## Check the key

Prove the key works from the terminal. This changes no file and needs no `package.json`:

```sh
npx -y @nextanalytica/wizard@latest check na_…
```

It exits 0 when nextanalytica knows the key and 1 when it doesn't (or can't be reached).
