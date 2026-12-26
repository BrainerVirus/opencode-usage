# AGENTS.md

OpenCode V2 Server + Desktop GUI (`./gui-experimental`) plugin (`@brainervirus/opencode-usage`) aggregating subscription usage limits into a native OpenCode Desktop modal, titlebar button, and composer pill.

## Commands

- `bun run check` — CI gate (`oxlint --deny-warnings` + `oxfmt --check` + `tsc --noEmit` + `bun test tests/`).
- `bun run build` — compiles `dist/index.js` and `.d.ts`.
- `bun run verify:release-candidate` — packs a local tarball and checks `dist/` + `gui/` payload.

## GUI & Security Invariants

- Keep `gui/plugin.toml` minimal-capability (`capabilities = ["server-rpc"]` only).
- Keep `gui/init.ts` ES2021-safe (no `#private` fields, no `Proxy`, no `Symbol` keys across host boundaries).
- Keep `readGooglePlanDirect` default `false` (zero credential reads by default).
- Path-gated releases (`scripts/analyze-release-scope.ts`) cut releases only on `fix|feat|perf` touching `src/**`, `gui/**`, or `package.json`; `chore` never releases.
