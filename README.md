# @nextanalytica/wizard

Adds the [nextanalytica](https://nextanalytica.app) tag to a JavaScript app. Run it in the app's folder with your
project token (in nextanalytica, under Tracking):

```sh
npx -y @nextanalytica/wizard@latest na_…
```

It finds the framework (Next.js, React, Remix and React Router, Vue, Nuxt, SvelteKit, Astro, Gatsby) and the package
manager (from the lockfile), shows the change to one file, and on a yes writes it and installs `@nextanalytica/tag`.
When a file doesn't look as expected it says what to add by hand instead.

- `--yes` applies without asking
- `--no-install` changes the file only
- `--dir <path>` runs on another folder

## Check the key

No browser? Prove the key works from the terminal. This changes no file and needs no `package.json`:

```sh
npx -y @nextanalytica/wizard@latest check na_…
```

It exits 0 when nextanalytica knows the key and 1 when it doesn't (or can't be reached).
