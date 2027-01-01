# Changelog

All notable changes to the published library packages in this repository
are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/),
and the published packages adhere to [Semantic Versioning](https://semver.org/).

This monorepo currently version-locks four published library packages
together: a single tag `vX.Y.Z` releases all of them at the same version.
That coupling can be loosened later if a package's release cadence
diverges.

Version-locked published packages:

- `@lannguyensi/grounding-wrapper`
- `@lannguyensi/evidence-ledger`
- `@lannguyensi/claim-gate`
- `@lannguyensi/hypothesis-tracker`

Independently-versioned published packages (own tag, own CHANGELOG):

- `@lannguyensi/understanding-gate`: see [`packages/understanding-gate/CHANGELOG.md`](packages/understanding-gate/CHANGELOG.md). Released under tags of the form `understanding-gate-vX.Y.Z` (handled by `publish-understanding-gate.yml`) so its cadence does not bump the four version-locked packages.
- `@lannguyensi/grounding-mcp`: see [`packages/grounding-mcp/CHANGELOG.md`](packages/grounding-mcp/CHANGELOG.md).
- `@lannguyensi/grounding-sdk`: see [`packages/grounding-sdk/CHANGELOG.md`](packages/grounding-sdk/CHANGELOG.md).
- `@lannguyensi/review-claim-gate`: see [`packages/review-claim-gate/CHANGELOG.md`](packages/review-claim-gate/CHANGELOG.md).
- `@lannguyensi/runtime-reality-checker`: see [`packages/runtime-reality-checker/CHANGELOG.md`](packages/runtime-reality-checker/CHANGELOG.md).
- `@lannguyensi/debug-playbook-engine`: see [`packages/debug-playbook-engine/CHANGELOG.md`](packages/debug-playbook-engine/CHANGELOG.md).
- `@lannguyensi/domain-router`: see [`packages/domain-router/CHANGELOG.md`](packages/domain-router/CHANGELOG.md).
- `@lannguyensi/readme-first-resolver`: see [`packages/readme-first-resolver/CHANGELOG.md`](packages/readme-first-resolver/CHANGELOG.md).

The seven packages above (other than understanding-gate) each carry their own version and CHANGELOG and are released under per-package tags of the form `<pkg>-vX.Y.Z` by `publish-libs.yml`; they move independently of the four version-locked packages.

## [Unreleased]

### Changed

- A new `workflow-guard` check runs the slop-detector `workflow-slop` pack over the workflow files on every pull request against `master` and every push to it. It fails when a statement in a registered npm audit gate block of `audit.yml` changes; after reviewing the change, enter the new digest the finding prints in `slop.config.yml`. The check does not cover the `env:` and `if:` of the gate step.
- Documentation: the root README now opens with a plain-language scenario of what the framework prevents, and the `grounding-sdk` and `grounding-mcp` READMEs open with the problem they solve.
- Dependency updates: `renovate.json` extends the shared `github>LanNguyenSi/renovate-config` preset (weekly grouped patch/minor pull requests, 7-day minimum release age, no automerge, majors only through the Dependency Dashboard).
- CI: the okf-kit pin moves from 0.18.0 to 0.29.0 in `ci.yml` and `okf-staleness.yml` together, the okf-staleness workflow is re-synced to the okf-kit template (text that a pull request controls, such as file names and messages, now reaches the job summary and the annotations only escaped), and the okf-selectors fixtures are regenerated against 0.29.0. CI only; no package code change.

### Security

- **CI `Citation guard`** (`ci.yml`): text that a pull request controls (file names, messages, rule ids, severities in the okf-kit report) now reaches the log, the annotations and the job summary only escaped, with the same `san`/`ann` jq filters `okf-staleness.yml` uses; a file name holding a line feed and `::error::`, or a message with `%0A` and a code fence, can no longer start a workflow command or end the fence. The tool-error path prints the report as one escaped annotation. Blocking verdict and exit codes unchanged.
- **`hono` 4.13.18** (GHSA-46wx-v44x-9hh2, GHSA-4h7h-rv7c-7m2v, GHSA-4m76-xfj5-7975, GHSA-h7mg-cq63-vhpq, GHSA-3gg2-335m-rxc6): the lockfile resolves 4.13.18 (was 4.13.13), which fixes `csrf()` ignoring `text/ping` requests, `validator('form')` skipping multipart bodies with extra parameters, `mount()` forwarding paths that bypass scoped middleware, RegExpRouter skipping wildcard middleware, and the `css` helper HTML injection (affected: `< 4.13.16`). Lockfile only, pulled in through `@modelcontextprotocol/sdk`; the declared ranges are unchanged.
- **`@hono/node-server` 2.1.5** (GHSA-rmxm-3fg6-px4f): the lockfile resolves 2.1.5 (was 2.0.12), which fixes `serveStatic` decoding the request path a second time and so letting a request bypass middleware on static paths (affected: `>= 1.19.10, < 2.1.3`). Lockfile only, pulled in through `@modelcontextprotocol/sdk`, whose range is unchanged.
- **`@hono/node-server` 2.1.8** (GHSA-jpvv-r467-5p4w): the lockfile resolves 2.1.8 (was 2.1.5), which answers a request path containing a raw backslash with 400 instead of treating the backslash as `/`.
- **`minimatch` 11.0.8** (GHSA-g3hv-75wg-m249): the globparts amplification DoS affects `minimatch >= 7.0.0, <= 11.0.0`, and the lockfile resolved the dev-only `minimatch` 10.2.5 through `glob` 10.5.0 under `jest` 30.4.2 and through `test-exclude` 8.0.0 (and its nested `glob` 13.0.6). Bumping the dev `jest` 30.4.2 to 30.5.2 (with `ts-jest` 29.4.12 to 29.4.15) drops `glob` 10.5.0 for `glob` 13.0.7, and the root `overrides` `minimatch` range moves from `^10.2.5` to `^11.0.1`, resolving 11.0.8, so no vulnerable `minimatch` remains in the tree. Lockfile and dev dependencies only; no published package ships these.
- **cross-spawn 7.1.2 in every lockfile.** Lockfile-only update from 7.0.6 for GHSA-ghv9-86vm-4v8m (critical; command injection on Windows when spawning batch files). No direct dependency or code changed.
- **`minimatch` 11.0.10** (GHSA-3924-r96c-gp9w, low): the lockfile resolves 11.0.10 (was 11.0.8), which fixes a `__proto__` key bypassing the cache-key weighting of minimatch's shared matcher cache (affected: `>= 11.0.6, <= 11.0.9`). Lockfile only, dev dependency; the root `overrides` range `^11.0.1` is unchanged.
- **semver 7.8.6 in the lockfile.** Lockfile-only update of 4 vulnerable records for GHSA-rfgr-cjwv-66j6 (moderate; quadratic CPU use when parsing a crafted version range). No source or dependency-range changes.
- **glob 14.0.9 under jest coverage (dev only).** The override `glob@^13.0.6 || ^14.0.9` resolves to `^14.0.9`, because GHSA-c6wh-w8c3-cv3g and GHSA-qxr8-q827-836c (moderate) have no 13.x fix. jest 30 and `test-exclude` call only `glob()` and `glob.sync()`, which both majors export.
- **vite 8.3.8 in the lockfile.** Lockfile-only update for GHSA-p4f5-76q4-ffq7 (critical; code execution through a Vite dev server that is exposed to the network), together with the packages the new release needs. No source or dependency-range changes.
- **hono 4.13.28 in the lockfile.** Lockfile-only update from 4.13.18 for GHSA-fchq-xxfc-3c5m (low; the AWS Lambda adapters put the `Host` header into the request URL without a check), GHSA-mw99-gmf7-9h45 (high; the response body of a `HEAD` request is not cancelled, so its handler keeps running) and six medium advisories (GHSA-35wx-x9pq-979x, GHSA-4g8q-x826-x59j, GHSA-c3fr-c59r-vjqg, GHSA-j3r2-rrfw-mq2r, GHSA-w7f3-43qv-6mx9, GHSA-wc4m-2pcm-27j4). No source or dependency-range changes.
- **`minimatch` 11.0.33 and `brace-expansion` 5.1.6 in the lockfile.** Lockfile-only update for denial-of-service and cache-poisoning advisories: minimatch 11.0.33 (GHSA-58cg-cf7x-xrp8, GHSA-p9q2-3w37-w9wr, GHSA-69rp-mmxg-f33g and GHSA-x3pc-7mcg-p4r2, moderate; GHSA-j45f-28x4-x885, GHSA-49wm-jrhm-7jr8 and GHSA-2mvf-44v5-7m6v, low), `@isaacs/nonrecursive-glob-match` 1.1.15 (GHSA-69rp-mmxg-f33g and GHSA-5r2g-5pfx-4x5m, moderate) and `brace-expansion` (GHSA-6jwq-xf8q-xcwh, high). Development tools only. No source or dependency-range changes.

## [0.6.1] - 2026-10-25

### Security

- Bump the dev-only `handlebars` 4.7.9 to 4.7.10 (GHSA-xw65-4hp5-5hc7, GHSA-p8wg-vrv2-v86f, GHSA-8r5x-fm3f-whwj).

### Changed

- `evidence-ledger`: `getSummary` now returns `LedgerSummary`, which adds the `session` field (the session id) to the returned object. Additive: existing fields are unchanged, and `getSummary` output can be passed straight to `grounding-sdk`'s `validate` as `ledgerSummary` without a spread workaround. (task 782327c3)

- The published tarballs of all four packages now include the MIT `LICENSE`.

- `evidence-ledger`: `ledger summary` on an empty session now suggests `ledger fact "<content>" --session <id>` instead of the non-existent `ledger add`.

- The package READMEs are restructured; reference material moved to each package's `docs/` in the repository.

- CI: the okf-kit pin moves from 0.10.0 to 0.18.0 (through 0.16.0) in `ci.yml` and `okf-staleness.yml` together, the okf-staleness workflow is re-synced to the okf-kit template (the pin-deviation comment is removed), and the okf-selectors fixtures are regenerated against 0.16.0 (report content unchanged). CI only; no package code change.

- Publish workflows now install npm with `npm install -g npm@^11.5.1` (the documented trusted-publishing floor) instead of the floating `npm@11`. CI only; no package code change.

- `publish-libs.yml`: the tag-derived package name (`PKG`) is no longer spliced into the JavaScript source of the version-verify step; node now reads it from `process.env`, so a crafted tag cannot inject code. `publish-npm.yml` (matrix-derived `PACKAGE`, never tag-controlled) gets the same change for consistency. CI only; no package code change.

- `claim-gate`: `readVersion()` now writes one `process.stderr` line naming
  the package and the failure (read error, parse error, or a missing,
  empty, or non-string `version` field) before returning the unchanged
  `'0.0.0'` fallback, instead of swallowing the failure silently; it also
  now takes an injectable `packageJsonUrl`/`read` pair so the failure path
  is unit-testable. Its tarball-inclusion comment now says npm always
  includes `package.json` in the published tarball independent of
  `files`, matching `grounding-mcp`'s wording (the prior wording named
  the `files` field as the reason, which is backwards). The diagnostic
  write itself is wrapped in its own try/catch, so a throwing
  `process.stderr.write` (closed or bad fd) is swallowed and
  `readVersion()` still returns `'0.0.0'` instead of throwing; that
  never-throws guarantee also covers formatting the failure reason itself
  (a throwing `Error#message` getter or a throwing `String(err)` on a
  non-Error value), and the reason is collapsed to a single line before
  being written. (task f31ad37f)

- `evidence-ledger`: `readVersion()` now writes one `process.stderr` line
  naming the package and the failure (read error, parse error, or a
  missing, empty, or non-string `version` field) before returning the
  unchanged `'0.0.0'` fallback, instead of swallowing the failure
  silently; it also now takes an injectable `packageJsonUrl`/`read` pair
  so the failure path is unit-testable. Its tarball-inclusion comment now
  says npm always includes `package.json` in the published tarball
  independent of `files`, matching `grounding-mcp`'s wording (the prior
  wording named the `files` field as the reason, which is backwards). The
  diagnostic write itself is wrapped in its own try/catch, so a throwing
  `process.stderr.write` (closed or bad fd) is swallowed and
  `readVersion()` still returns `'0.0.0'` instead of throwing; that
  never-throws guarantee also covers formatting the failure reason itself
  (a throwing `Error#message` getter or a throwing `String(err)` on a
  non-Error value), and the reason is collapsed to a single line before
  being written. (task f31ad37f)
- CI: `release.yml`, `publish-libs.yml` and `publish-npm.yml` now pass step values into `run:` scripts through `env:` and shell variables instead of interpolating `${{ }}` expressions into the script text. No behavior change for normal tags and versions.
- CI: the `release.yml` missing-changelog error no longer loses its guidance. Backticks inside the double-quoted `echo` ran as a command substitution, so the "Add a ... section before tagging" hint was dropped from the message; it now prints the literal `## [VERSION] - YYYY-MM-DD` heading form. CI only; no package code change.

## [0.6.0] - 2026-07-18

### Fixed

- `evidence-ledger`: `getDb(dbPath?)` no longer silently ignores an explicit
  `dbPath` while the singleton is open. Previously `if (_db) return _db;`
  returned the existing handle regardless of the argument, so a caller
  re-pointing the ledger mid-process (tests, CLI tools with `--ledger-db`)
  could write to the wrong database without any indication. `getDb` now
  throws `evidence-ledger: ledger already open at "<current>", requested
  "<new>" — call resetDb() first to switch to a different path.` when the
  requested path names a different database. Calls with no argument, or
  with a path equivalent to the open one (relative vs. absolute resolve to
  the same file; `:memory:` compared literally, never through
  `path.resolve`), still return the existing handle unchanged. `resetDb()`
  continues to allow switching paths cleanly, and a failed open no longer
  leaves a stale remembered path behind. (Platform task `56e26999`; found
  in the agent-tasks backend 0.5.1-upgrade review, PR #408 there.)

### Added

- All twelve published workspace packages now declare
  `engines: { node: ">=20" }` as a uniform supported-Node baseline
  (policy decision 2026-07-18: uniform across the monorepo rather than
  native-chain-only, because the packages release together and a mixed
  policy invites drift). Motivated by `better-sqlite3` `^12.9`, which
  effectively requires Node >= 20. Note `engines` is advisory under
  npm's defaults (an `EBADENGINE` warning; installs still proceed unless
  the consumer sets `engine-strict=true`) — it surfaces the requirement
  clearly above the eventual native-build failure rather than hard-stopping
  it. `scripts/check-pins.js` now guards the policy: every published
  package must declare `engines.node`, and all declared values must agree.
  Per-package CHANGELOGs of the independently-versioned packages pick this
  note up at their next release, per existing convention. (Reviewer
  follow-up from the 0.5.1 train, PR #147.)

### Documentation

- Retroactive correction in the `[0.1.0]` notes below: `evidence-ledger`
  has never read the `EVIDENCE_LEDGER_DB` environment variable — that
  variable belongs to the caller layer (`grounding-mcp` bridge and the
  `review-claim-gate` CLI), which passes an explicit `dbPath`. The 0.1.0 release note claimed
  otherwise and has carried the error since; see the correction note there
  and the clarified `evidence-ledger` README.

## [0.5.1] - 2026-07-17

### Fixed

- `evidence-ledger`: bump `better-sqlite3` from `^9.4.3` to `^12.9.0`. The 9.x
  series ships no prebuilds for Node 26 and fails to compile from source
  because the Node 26 headers require C++20 while better-sqlite3 9.x builds
  with C++17 — this broke every registry install of a consumer (first hit:
  `harness init --interactive` installing `@lannguyensi/grounding-mcp` on
  Node 26.5.0, darwin x64). `^12.9.0` matches the pin agent-memory's
  memory-router already uses; 12.x installs a working Node 26 prebuild. No
  API changes in the ledger itself.

### Changed

- `grounding-wrapper`, `claim-gate`, `hypothesis-tracker`: version-locked
  ride-along bumps, no code changes.

## [0.5.0] - 2026-07-02

### Security / Reliability

- `evidence-ledger`: harden the SQLite store (audit findings M3, M4). The DB
  now opens in WAL mode so concurrent hook processes read while one writes
  instead of colliding on `SQLITE_BUSY`; the native `Database` open is
  wrapped so a broken binding or un-creatable path throws a clear,
  path-named error instead of a raw addon string; and `addEntry` /
  `rejectHypothesis` run their read-modify-read in a transaction. The ledger
  directory is created `0700` and the DB file `0600` so captured evidence is
  not world-readable on a shared host. WAL is a no-op for `:memory:`.

### Changed

- `hypothesis-tracker`: `importStore` now validates the parsed shape (audit
  finding M7) and throws a clear, field-named error instead of a bare
  `JSON.parse(...) as HypothesisStore` that crashed downstream on a non-array.
  **BREAKING (pre-1.0):** `supportHypothesis` now refuses to confirm a
  hypothesis while its own declared `required_checks` are still pending
  (returns null where it previously confirmed); evidence stays optional by
  design, since support is the manual escape hatch for out-of-band evidence.
- `grounding-wrapper` / `claim-gate`: CLI entrypoints refactored for direct
  test coverage (#130); no behavior change.

## [0.4.0] - 2026-06-16

Surfaces the `policy_decision` bucket in the `evidence-ledger` CLI display
and handoff, and clears the esbuild build-tool advisories. The four
version-locked packages all bump to 0.4.0; only `evidence-ledger` has new
feature code, `claim-gate` and `evidence-ledger` also carry the security
bump, and `grounding-wrapper` / `hypothesis-tracker` go along by repo
convention with no code change. Pre-1.0: the public API surface continues
to be subject to change between minor releases.

Sibling packages (`grounding-mcp` 0.4.0, `grounding-sdk` 0.1.2,
`review-claim-gate` 0.1.2) are bumped in the same commit so their pinned
exact `0.3.0` references on the lockstep set move to `0.4.0` and the
workspace stays drift-free. `grounding-mcp` 0.4.0 additionally ships its
own `hypothesis_reset` verb (see its package CHANGELOG) and re-pins
`runtime-reality-checker` to `0.3.0`.

### `@lannguyensi/evidence-ledger`

- **Render the `policy_decision` bucket in the CLI display and handoff**
  (#111). The ledger CLI now surfaces `policy_decision` entries in its
  display and handoff output, so recorded policy decisions are visible
  alongside the existing buckets.

### Security (`@lannguyensi/claim-gate`, `@lannguyensi/evidence-ledger`)

- **Bump `tsx` to `^4.22.4`** to clear esbuild advisories
  GHSA-gv7w-rqvm-qjhr and GHSA-g7r4-m6w7-qqqr (#107).

## [0.3.0] - 2026-05-27

Hardens the `grounding-wrapper` public surface against degenerate input
and tightens the lifecycle-state shape exposed over MCP. The four
version-locked packages all bump to 0.3.0; only `grounding-wrapper` has
new code, the others go along by repo convention. Pre-1.0: the public
API surface continues to be subject to change between minor releases.

Sibling packages (`grounding-mcp` 0.3.1, `grounding-sdk` 0.1.1,
`review-claim-gate` 0.1.1) are bumped in the same commit so their pinned
exact `0.2.0` references on the lockstep set move to `0.3.0` and the
workspace stays drift-free.

### `@lannguyensi/grounding-wrapper`

#### Added

- **`validateKeyword(keyword)`** (#98, task `7db33828`). Exported
  helper that throws when the keyword is non-string, empty, longer
  than `KEYWORD_MAX_LENGTH` (64), or normalises to an empty slug
  (`toLowerCase` → `[^a-z0-9]+` collapse → trim leading/trailing `-`).
  `initSession` calls it first so previously-silent degenerate inputs
  (`""`, whitespace-only, pure-Unicode, oversize) now throw instead of
  emitting ids like `gs--<ts>` and empty `resolved_scope`. Mixed inputs
  with at least one ASCII alphanumeric after normalisation (e.g.
  `"クラウド-monitor"` → `"monitor"`) still pass. README "Public API for
  enforcement" gains an "Input invariants" bullet naming the rule.

#### Fixed

- **`phase_status.complete` set to `'done'` on terminal transition**
  (#97, task `9a258d6d`). Previously left at `'pending'` after
  `advancePhase` reached `complete`, so `summarizeSession` over MCP
  emitted a shape where `current_phase: 'complete'` disagreed with
  `phase_status.complete: 'pending'`. Now symmetric with every other
  transitioned-out phase. Two new tests pin the invariant + idempotent
  persistence.
- `advancePhase` is now idempotent once `current_phase === 'complete'`.
  Previously, calling `advancePhase` on an already-complete session
  silently reset `current_phase` to `scope-resolution`. New behavior:
  the call is a no-op. Pinned by test `is idempotent once complete is
  reached` in `src/__tests__/lib.test.ts`.

#### Changed

- README rewritten to match actual behavior. The package is a session
  *planner*, not an orchestrator: it does not invoke the seven
  downstream tools. Enforcement is the caller's job (typically a
  harness Policy). Added a "Public API for enforcement" section
  describing the consumption contract for downstream enforcers.
- Test coverage on `src/lib.ts` raised to 100% (added an explicit
  test for the `arch|design|system` guardrail path that was previously
  uncovered).

### `@lannguyensi/evidence-ledger`, `@lannguyensi/claim-gate`, `@lannguyensi/hypothesis-tracker`

No code changes. Bumped to 0.3.0 to keep the version-locked invariant.

## [0.2.0] - 2026-05-01

Coordinated release with harness Phase 5 (LanNguyenSi/harness v0.5.0).
The four version-locked packages all bump to 0.2.0; `evidence-ledger`
is the only one with new code, the others go along by repo convention.
Pre-1.0: the public API surface continues to be subject to change
between minor releases.

### `@lannguyensi/evidence-ledger`

#### Added

- **`policy_decision` first-class entry type** (Phase 5 #4 / harness PR
  #47). `EntryType` union extended; `getSummary` returns a 5th bucket
  `policyDecisions: LedgerEntry[]`; the four evidence buckets
  (`facts/hypotheses/rejected/unknowns`) now exclude policy_decision
  rows so audit/evidence consumers don't contaminate each other. Old
  CHECK constraints are auto-migrated on first open via the canonical
  rename-recreate dance, preserving rows.
- **`getSummary` server-side filters** (Phase 5 #5 / harness PR #46).
  Optional `sinceIso` (`created_at >= datetime(@sinceIso)`) and
  `contentPrefix` (`content LIKE prefix% ESCAPE '\\'`, with LIKE
  metacharacter escape so a literal `_` in the prefix doesn't act as
  a wildcard) keep the wire payload narrow when consumers only need a
  recent or prefix-bound slice.
- **`parseLedgerTimestamp` UTC normalisation** at the SQL layer for
  the new `sinceIso` filter (Phase 5 #8). SQLite's `datetime('now')`
  writes UTC `YYYY-MM-DD HH:MM:SS`; lexicographic compare against an
  ISO-8601 `YYYY-MM-DDTHH:MM:SSZ` cutoff fails (`T` > space). Filter
  now compares via `datetime(...)` on both sides.

#### Changed

- `getSummary` signature: third optional `filters` arg
  (`{ sinceIso?, contentPrefix? }`). Existing 2-arg callers continue
  to work unchanged.
- `LedgerSummary` type adds `policyDecisions: LedgerEntry[]`. Old
  consumers that only read the four evidence buckets are unaffected.

### `grounding-mcp`

Internal-only (kept `private: true`). The MCP server's `ledger_add`
zod enum now accepts `policy_decision`, and `ledger_summary` surfaces
the new bucket + counts. Used by harness via direct binary spawn
(`node grounding-mcp/dist/server.js`).

### `@lannguyensi/grounding-wrapper`, `@lannguyensi/claim-gate`, `@lannguyensi/hypothesis-tracker`

No code changes. Bumped to 0.2.0 to keep the version-locked invariant.

## understanding-gate v0.1.0 - 2026-05-01

First public release of `@lannguyensi/understanding-gate` (independently versioned, tag `understanding-gate-v0.1.0`). Implements Phases -1 through 1 of the package's [`ROADMAP`](packages/understanding-gate/ROADMAP.md): claude-code MVP (UserPromptSubmit hook, fast_confirm + grill_me modes), opencode adapter (rules + plugin), structured Markdown → Report parser, content-hash-keyed local persistence, claude-code Stop hook + opencode `message.updated` plugin auto-capture, and the hypothesis-tracker bridge that registers assumptions + open questions. Plus the Phase 1 robustness, observability, and ergonomics follow-ups.

Full release notes: [`packages/understanding-gate/CHANGELOG.md`](packages/understanding-gate/CHANGELOG.md).

## [0.1.0] - 2026-04-28

First public release of the four library packages. Pre-1.0: the public
API surface (especially `GroundingSession` shape, `evaluateClaim` context
flags, and the evidence-ledger SQLite schema) may shift between minor
versions until v1.0.0.

### Added

- Scoped npm publish under `@lannguyensi/`. The four library packages can
  now be installed from outside this monorepo. Internal monorepo
  consumers (`grounding-mcp`, `grounding-sdk`, `review-claim-gate`)
  reference them by scoped name.
- `@lannguyensi/grounding-wrapper`: orchestration of the grounding stack,
  `initSession`, `advancePhase`, `resolveGuardrails`, mandatory-sequence
  resolution, and the `GroundingSession` shape consumers persist
  themselves.
- `@lannguyensi/evidence-ledger`: SQLite-backed evidence store with
  `addEntry`, `rejectHypothesis`, `getSummary`, `listEntries`,
  `pruneEntries`, plus a `ledger` CLI. Native dependency on
  `better-sqlite3`. Database path overridable via the
  `EVIDENCE_LEDGER_DB` env var; defaults to `~/.evidence-ledger/ledger.db`.
  *(Retroactive correction, added 2026-07-18: the env-var sentence above
  was wrong when written — no version of `evidence-ledger` has ever read
  `EVIDENCE_LEDGER_DB` (or any env var); `getDb(dbPath?)` resolves
  `~/.evidence-ledger/ledger.db` unless a path is passed explicitly.
  The variable is honored one layer up, by `grounding-mcp`
  (`ledger-bridge`) and `review-claim-gate`, which read it and pass an
  explicit `dbPath` down. Left in place with this note rather than
  rewritten, so the historical record of the error is preserved.)*
- `@lannguyensi/claim-gate`: deterministic policy engine that decides
  whether a claim is allowed given a `ClaimContext` (evidence presence,
  reproduction state, and similar flags). Pure functions, no IO.
- `@lannguyensi/hypothesis-tracker`: in-memory tracker for competing
  hypotheses across a debugging session, ensures hypothesis transitions
  are explicit instead of silent overwrites.
- Tag-driven publish workflow (`.github/workflows/publish-npm.yml`) that
  matrix-publishes all four packages on a `v*` tag, validates each
  package's `version` field matches the tag, runs the package-specific
  test suite, and uses provenance.
- Release workflow (`.github/workflows/release.yml`) that creates a
  GitHub Release with notes extracted from this CHANGELOG for the tagged
  version.

### Notes for consumers

- The grounding session JSON is stateless on the wrapper side; it is the
  caller's job to persist sessions. The session-store implementation
  inside `grounding-mcp` writes to `~/.grounding-mcp/sessions/` on the
  local filesystem, so any cross-host integration (server-side starts +
  agent-side advances on a different machine) needs its own persistence
  layer or a future shared backend.
- `evidence-ledger` writes to a single SQLite file. Multi-process
  callers should serialize writes themselves; the package does not
  provide a higher-level lock.
