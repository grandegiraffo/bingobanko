# AGENTS.md — BingoBanko

Vue 3 + TypeScript SPA: bingo boards of movie/TV tropes, bilingual (Danish/English), hosted on Cloudflare Workers.
Additional conventions live in [`.github/copilot-instructions.md`](.github/copilot-instructions.md).

## Commands

```bash
pnpm check                          # THE gate: type-check → lint → format → test:run → audit
pnpm audit                          # any severity fails; also a CI job on every PR
pnpm test:run                       # one-shot tests (plain `pnpm test` is vitest WATCH mode — never use in an agent session)
pnpm test:run src/i18n.spec.ts      # single file
pnpm test:run -t 'should mount'     # single test by name
pnpm type-check                     # vue-tsc (tsconfig.app) + tsc (tsconfig.node)
pnpm lint:fix                       # auto-fix eslint errors
pnpm format:fix                     # auto-fix prettier formatting errors
pnpm build                          # type-check, then vite build into dist/
pnpm run deploy                     # wrangler deploy --config wrangler.jsonc (`run` is required: bare `pnpm deploy` is pnpm's built-in workspace deploy)
pnpm wrangler:preview               # wrangler preview (Workers Builds preview command)
```

Cloudflare Workers Builds (configured in the dashboard, not the repo) deploys from Git with root directory `/` and build command `pnpm build`. Pushes to `main` run the deploy command `pnpm run deploy`; other branches run the preview command `pnpm wrangler:preview`. Renaming or removing the `build`, `deploy`, or `wrangler:preview` scripts breaks those builds until the dashboard is updated too.

Run `pnpm check` before committing. CI (`.github/workflows/build.yml`, on PRs and pushes to `main`; a newer run on the same ref cancels the older one) runs `lint → format → build → test:coverage` with `pnpm install --frozen-lockfile` (`build` includes `type-check`). Actions are pinned to a commit SHA with a `# vX.Y.Z` comment. A separate `audit` job runs `pnpm audit` (no `--prod` or `--audit-level`, same as `pnpm check`) on PRs only, so a new advisory fails every open PR until an `overrides` entry in `pnpm-workspace.yaml` or an update fixes it.

Version updates come from Renovate (`.github/renovate.json`: `config:recommended`, Monday and Thursday 02:00–06:00 Europe/Copenhagen schedule, `rangeStrategy: bump`). It groups minor/patch npm + `.nvmrc` updates into one "Update npm dependencies" PR and GitHub Actions into another, both automerged once CI passes. Its `minimumReleaseAge` and exemptions mirror `pnpm-workspace.yaml`, so change both together (`src/test/renovate.spec.ts` checks). It does not touch TypeScript majors (held on 6.x until vue-tsc/typescript-eslint support TS 7), Node/`@types/node` majors, or `pnpm-workspace.yaml` `overrides`. Those are updated by hand.

Dependabot **security updates** are still enabled in the repo settings and open their own `Bump <pkg>` PRs for advisories. There is no `.github/dependabot.yml`; don't add one, since Renovate owns version updates.

Node is pinned in `.nvmrc` and `package.json` → `engines.node`; pnpm is pinned in `package.json` → `packageManager`. Mismatches break installs. A Node major bump (LTS lines only) changes `.nvmrc`, `engines.node`, `@types/node`, and the `@tsconfig/nodeNN` base of `tsconfig.node.json` together (`src/test/node-version.spec.ts` checks).

## Toolchain quirks

- **`pnpm-workspace.yaml` exists but this is NOT a monorepo** (no `packages:`). It carries `minimumReleaseAge: 2881` (minutes): packages published in the last ~48h are refused by the installer, except those in `minimumReleaseAgeExclude` (`@cloudflare/*`, `miniflare`, `wrangler`, `workerd`). It also holds `allowBuilds`, `allowedDeprecatedVersions`, and security `overrides`. Adding a freshly published dependency will fail install; that is expected, not a bug.
- **Do not use `pnpm dlx` for wrangler in Cloudflare Workers Builds**: `dlx` installs outside the workspace, so `allowBuilds` in `pnpm-workspace.yaml` does not apply and pnpm 12 fails with `ERR_PNPM_IGNORED_BUILDS` (esbuild, workerd). Use the pinned devDependency through a package script or `pnpm exec wrangler …`.
- **Vitest config lives inside `vite.config.ts`** (`test: { globals: true, environment: 'happy-dom' }`). There is no `vitest.config.ts`.
- **ESLint config is TypeScript** (`eslint.config.ts`, flat config, loaded via jiti) and uses `recommendedTypeChecked` with `projectService` — new files must be covered by a tsconfig or linting errors out.
- Two TS projects: `tsconfig.app.json` (`src/**`, owns the `@/*` path alias, extends `tsconfig.base.json` with `strict`, `noUnusedLocals`, `noUnusedParameters`) and `tsconfig.node.json` (`vite.config.ts`, `eslint.config.ts` only, extends `@tsconfig/node26`, not the base).
- Vite `base` comes from the `BASE_PATH` env var, default `/`.
- Prettier: single quotes, semicolons, `printWidth: 100`, `trailingComma: all`.

## Architecture

- `src/main.ts` → `App.vue` → `src/components/bingo-game.vue` (~650 lines; the whole game lives here). Styles in `src/components/bingo-game.css` + `src/style.css`. Plain CSS, no framework.
- `src/worker.ts` is the Cloudflare Workers entry (`wrangler.jsonc` → `main`), tested in `src/worker.spec.ts`. It serves `./dist` via the `ASSETS` binding with **no SPA fallback** (there is no client-side router, so unknown paths return a real 404). It allows only `GET`/`HEAD` (anything else gets `405`), adds `/health`, and serves `favicon.svg` for `/favicon.ico`. Cache headers: `/assets/*` immutable, HTML `no-cache`, 404s `max-age=7200`. Deploy requires a fresh `dist/`, so run `pnpm build` before `pnpm run deploy`.

### Game data (`src/game-data/*.ts`)

- Files are **auto-discovered** via `import.meta.glob('../game-data/*.ts', { eager: true })` — there is no registry to update. Each file must `export const GameModule: BingoGame` (`{ GameId, GameName, GameSquares }`).
- Name files `<locale>-<slug>.ts` where the stem equals `GameId` (the loader falls back to the filename stem) and the prefix is `da-` or `en-`. **The `da-`/`en-` prefix drives the UI locale**: selecting a game calls `setLocale()` from the id prefix, overriding `?lang=`/`localStorage`. A missing prefix silently leaves the locale unchanged.
- Each existing file holds **85 squares**; the board renders a random 15 (`MAX_BOARD_SIZE`). Square ids must be unique within a file (10-char ids from `short-unique-id`) — the shareable-order encoding rejects duplicates.
- `BingoSquare = { id, title, description, category, marked }`, `category ∈ mainPlot | subPlot | character | visual | quote | meta` (each maps to a HugeIcons icon in `bingo-game.vue`). Data files use `BingoSquareTemplate` (no `marked`).
- `DEFAULT_GAME_ID = 'en-80s-action-tv-tropes'` in `bingo-game.vue`; in December (local time) the default is `DECEMBER_GAME_ID = 'en-xmas-tv-tropes'` instead. A valid `?g=` always wins. `bingo-game.spec.ts` pins a non-December date with `vi.setSystemTime` in `beforeEach`.

### URL state

`?g=<GameId>&r=<order>` is written with `history.replaceState` on load, shuffle, and game change; `g` is always written before `r`, other params are preserved. `r` is base64url of the comma-joined square ids; it is rejected (and reshuffled) unless the length equals the board size, ids are unique, and all exist in the game. `?lang=da|en` is only honoured when the game id has no locale prefix.

### i18n

`src/i18n.ts` creates a **module-load singleton**; `getInitialLocale()` (URL `?lang` → `localStorage` → `navigator.language` → `da`) runs once at import and cannot be re-triggered in tests — that is why `i18n.spec.ts` asserts the source precedence indirectly. Keep `src/locales/da.json` and `src/locales/en.json` in key parity; no hardcoded UI strings.

## Testing

- Co-locate specs as `*.spec.ts` next to the file under test; mount with `@vue/test-utils` + `global: { plugins: [i18n] }`.
- Tests reach into `<script setup>` bindings via `wrapper.vm as unknown as { ... }` (e.g. `DEFAULT_GAME_ID`, `availableGames`). Renaming those locals breaks tests without a type error.
- `beforeEach` must reset URL state (`window.history.replaceState({}, '', window.location.pathname)`) and `localStorage`, since the component writes to both.

## Conventions

- Import from `src/` via the `@/` alias.
- Commits: short imperative, sentence-case subject with no conventional-commit prefix (e.g. `Add CI workflow dependency audit`, ``Fix `GHSA-…` ``). Squash-merged PRs append `(#N)`. Renovate has `semanticCommits` disabled to match.
- Add `$schema` to JSON/JSONC config files and a `# yaml-language-server: $schema=...` header to YAML files.
- Don't change the responsive breakpoints (mobile <768px, tablet 768–1199px, desktop ≥1200px) without being asked.
- No `console.*` / `debugger` (ESLint warns, so CI won't catch them). Never touch `node_modules/`, `dist/`, `coverage/`.
