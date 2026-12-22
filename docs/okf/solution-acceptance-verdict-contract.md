---
type: invariant
title: Solution-acceptance verdict contract — why the marker lives outside the ledger
description: A "done" verdict is derived from a real preflight+OW run, HEAD-pinned, and written to an XDG state marker outside the agent-writable evidence-ledger because ledger rows are forgeable via ledger_add.
tags: [solution-acceptance, verdicts, anti-hacking, trust-boundary]
timestamp: 2026-12-02T19:31:57Z
sources:
  - packages/grounding-mcp/src/solution-verdict.ts
  - packages/grounding-mcp/src/solution-attempt-log.ts
  - packages/grounding-mcp/src/preflight-diagnostics.ts
  - packages/grounding-mcp/src/verdict-signing.ts
  - packages/grounding-mcp/src/ow-run-completeness.ts
  - packages/grounding-mcp/src/session-store.ts
  - packages/grounding-mcp/src/server.ts
  - packages/grounding-mcp/src/progress.ts
  - packages/grounding-mcp/tests/interop/harness-verifier.vendored.ts
  - packages/grounding-mcp/tests/interop/verdict-signing-interop.test.ts
  - packages/grounding-mcp/README.md
  - packages/grounding-mcp/docs/solution-acceptance-gate.md
---

# Solution-acceptance verdict contract

## The invariant

A solution-acceptance verdict is **derived, never claimed**, and it is recorded to a
marker file that lives **outside the repo working tree and outside the agent-writable
evidence-ledger**. The gate passes for an `id` only when a `ready` verdict exists that
was produced at *exactly the current git HEAD*.

Four properties hold, stated verbatim as the anti-hacking contract in the header of
`packages/grounding-mcp/src/solution-verdict.ts:26#"wiring follow-up."`:

1. **Derived, not claimed** — `ready` comes from preflight's real run; the caller
   supplies no result.
2. **Producer != solver**: `evaluateSolution` (`solution-verdict.ts:669#"export async function evaluateSolution("`) *runs* preflight; the evaluator
   accepts no check-list argument. Preflight loads the repository's configuration from
   the worktree when it runs, so this is not a guarantee that configuration was
   committed; it is a guarantee that the caller cannot replace the executed check set
   through this API.
3. **HEAD-pinned** — a verdict counts only at the HEAD it was produced at; any rework
   shifts HEAD and invalidates a green verdict (`evaluateGate`, `solution-verdict.ts:291#"re-run solution_evaluate"`, compares
   `verdict.head !== currentHead`).
4. **No stale green** — every valid-id evaluation invalidates its previous
   same-id marker before returning an evaluation error or writing a new marker
   (`invalidateVerdict`, `packages/grounding-mcp/src/solution-verdict.ts:216#"export function invalidateVerdict"`).
   The guarantee is sequential and applies when marker storage is writable. An
   invalidation I/O error is returned explicitly and the previous marker may
   remain; concurrent writers and id collisions are outside this contract.

The reason the marker sits outside the ledger is stated exactly at `solution-verdict.ts:23#"Documented residual:"`:

> The verdict marker lives OUTSIDE the agent-writable evidence-ledger on purpose: a
> ledger row is forgeable via `ledger_add` (the lesson behind understanding-gate moving
> its signal to a marker file).

So the verdict is a signal the solving agent's normal write path does not produce. This
is a trust-boundary decision: anything the agent can write as part of its solution diff
(ledger rows, working-tree files) cannot be the source of truth for "done".

### Advisory preflight diagnostics

`evaluateSolution` also returns `diagnostics` for the **same one** preflight process
that produced (or failed to produce) a verdict. This response-only object is never a
verdict field, is never signed, and is never persisted to or read from the marker. The
compact, signed verdict projection remains in `solution-verdict.ts`; the diagnostic
inspection helper is `preflight-diagnostics.ts`.

Diagnostics expose `availability`, the original parsed `payload` when there is one,
the process `execution` (`exitCode`, `signal`, and an optional error), `complete`, and
`issues`. The helper preserves the original JSON value, including unknown additive
properties, while checking the documented result shape. It marks diagnostics
unavailable when preflight did not produce usable JSON, and it records an unexpected
exit, signal, or execution error as an issue. See
`preflight-diagnostics.ts:77-110#"return {"` and
`preflight-diagnostics.ts:119-121#"availability: 'unavailable'"`.

`complete` means the diagnostic shape and its observed process outcome are internally
consistent: confidence is finite and within `[0,1]`, and the timestamp is a canonical
UTC ISO string that survives date parsing and serialization. It does **not** mean
`ready`, adequate test coverage, independently trusted evidence, or a cacheable result.
A complete diagnostic can describe a not-ready run; skipped and acknowledged checks
remain visible in the preserved payload. A same-scope, identical duplicate direct
evaluation may omit a run only after the previous result was complete and understood,
the repository, working directory, configuration, coverage, tool, and environment are
unchanged, and the installed requirements permit that reuse. Diagnostics themselves
never grant that permission.

### Execution and verdict-core acceptance

Diagnostics are broader than verdict acceptance. `evaluateSolution` accepts only an
object payload with boolean `ready`, finite `confidence` in `[0,1]`, and a string
array `blockers`; a ready payload must have an empty blocker array
(`packages/grounding-mcp/src/solution-verdict.ts:310-331#"blockers: parsed.blockers,"`).
Only exit `0` plus `ready:true` and exit `1` plus `ready:false`, without a signal or
execution error, can produce normal verdicts (`packages/grounding-mcp/src/solution-verdict.ts:334-342#"return null;"`). Malformed JSON, malformed core fields,
unknown exits, signals, and invocation errors return an explicit error while retaining
the captured diagnostics when available. Missing advisory fields remain diagnostic
issues rather than a separate verdict-policy gate.

## Where it's enforced

### Marker location: `verdictDir()` (`solution-verdict.ts:132#"'agent-grounding', 'solution-verdicts'"`)

Resolution order, exactly:

1. `process.env.SOLUTION_VERDICT_DIR` (explicit override, used by tests) — returned as-is
   when non-empty.
2. else `$XDG_STATE_HOME` when set/non-empty, else `path.join(os.homedir(), '.local', 'state')`.
3. that base is joined with the fixed suffix:

   ```js
   return path.join(base, 'agent-grounding', 'solution-verdicts');
   ```

`verdictPath(id)` (`solution-verdict.ts:170#"sanitizeVerdictId(id)}.json"`) is `path.join(verdictDir(), \`${sanitizeVerdictId(id)}.json\`)`.
One JSON file per `id`, deliberately outside the repo and outside the ledger.

### Path-traversal guard: `sanitizeVerdictId` (`solution-verdict.ts:166#"return base;"`)

```js
const cleaned = id.replace(/[^A-Za-z0-9._-]/g, '_');
const base = path.basename(cleaned);
if (base === '' || base === '.' || base === '..') throw ...
return base;
```

Non-portable chars collapse to `_`, then `path.basename` strips any residual separator so
`id` can never escape `verdictDir()`. Empty / dot-only ids are rejected. Its sibling
`sanitizeSessionId` in `session-store.ts:33-39#"return base;"` is byte-identical in logic (same regex,
same `basename`, same reject set) and explicitly documents that it mirrors
`sanitizeVerdictId` because the read verbs accept a client-controlled `sessionId` that
must be sanitised before reaching the filesystem.

### The verdict shape (7 pinned keys + 2 additive signing fields)

`Verdict` (`solution-verdict.ts:87#"signature?: string;"`): the 7 pinned keys `{ id, head, ready, confidence, blockers,
timestamp, source }` (`solution-verdict.ts:75#"source: string;"`), plus, since 0.8.0, two additive OPTIONAL fields
`alg?` (`solution-verdict.ts:85#"alg?: string;"`) and `signature?` (`solution-verdict.ts:87#"signature?: string;"`). `head` is a 40-hex sha; `ready` is derived;
`source` is `'preflight'`. The 7-key shape is pinned by this contract; harness's
solution-acceptance pack, removed in harness 1.0.0, was a consumer that pinned it; see the
`writeVerdict` docblock at `packages/grounding-mcp/src/solution-verdict.ts:189-200#"write-or-throw behavior."` ("`alg` + `signature` in addition to the 7
pinned fields", mirroring that consumer). The comments at `solution-verdict.ts:656#"OW state flows entirely through the"` and `solution-verdict.ts:782#"(Signing, which DOES add"`
scope the OW arms: they fold into `ready`/`blockers` only and do NOT add fields. `alg`/`signature` are the one addition
to that pinning rule, and deliberately additive-only (see "Verdict marker signing"
below): they are optional on the TypeScript type only because a hand-constructed
`Verdict` inside `evaluateSolution` has not been signed yet at construction time;
every marker `writeVerdict` actually puts on disk carries both, unconditionally.

### Verdict marker signing (0.8.0): `verdict-signing.ts`

Since 0.8.0, `writeVerdict` (`solution-verdict.ts:207#"return target;"`) no longer writes the 7 pinned
fields alone: it calls `signVerdict(resolveGeneratedDir(), verdict)` (`solution-verdict.ts:204#"signVerdict(resolveGeneratedDir()"`, from the
new `src/verdict-signing.ts`) BEFORE writing, and persists the signed copy. There is no
unsigned fallback: signing is unconditional (grounding-mcp
CHANGELOG 0.8.0): an unsigned-when-no-key escape hatch would reproduce exactly the
"producer doesn't sign" universal-deny failure mode this feature exists to close.

- **Same key file, same scheme, no package dependency.** `verdict-signing.ts`
  independently mirrors the signing/verification implementation of the harness
  CONSUMER (harness's solution-acceptance pack, removed in harness 1.0.0;
  `src/runtime/approval-signing.ts`, `src/policy-packs/builtin/solution-acceptance-runtime.ts`
  on harness branch `batch19/sign-verdict-marker`) field-for-field and byte-for-byte,
  the same independent-mirroring convention `verdictDir()`/`sanitizeVerdictId()` above
  already use, with no runtime dependency between the two repos' packages.
- **Key path**: `signingKeyPathFor(generatedDir)` (`verdict-signing.ts:136-137#"path.join(generatedDir, SIGNING_KEY_BASENAME)"`) is
  `<generatedDir>/.approval-signing.key` (`SIGNING_KEY_BASENAME`, `verdict-signing.ts:43#".approval-signing.key"`), and
  `resolveGeneratedDir()` (`verdict-signing.ts:131#"export function resolveGeneratedDir"`) is `<harness-home>/harness.generated`
  (`GENERATED_DIRNAME`, `verdict-signing.ts:46#"= 'harness.generated'"`), so the full path is
  `<harness-home>/harness.generated/.approval-signing.key`.
- **Env projection (primary since 0.8.0)**: when
  `$SOLUTION_VERDICT_SIGNING_KEY` is set (an absolute path to the key FILE,
  set by the operator in the server env; harness projected it at apply time
  until harness 1.0.0 removed that projection),
  `resolveSigningKeyPath()` (`SIGNING_KEY_ENV`, end of verdict-signing.ts)
  returns it verbatim and the mirrored resolution below is the FALLBACK when
  the variable is unset. `getOrCreateSigningKey` (`verdict-signing.ts:156-189#"fs.readFileSync(filePath), filePath, created: false"`)
  resolves through it, so `getOrCreate` semantics apply at the projected
  path too.
- **`<harness-home>` resolution**: `resolveHarnessHome()` (`verdict-signing.ts:100-109#"  return newPath;"`),
  mirrors harness `resolveHomeDir`. Precedence, exactly:
  1. `$HARNESS_HOME` env var, if non-empty (also the test-isolation knob).
  2. `~/.harness/` if it already exists on disk (`existsDir`, `verdict-signing.ts:112-116#"return false;"`).
  3. `~/.claude/` (legacy) if it carries harness state, either `harness.yaml` or a
     `harness.generated/` subdir (`legacyHasHarnessState`, `verdict-signing.ts:120-127#"return false;"`).
  4. else `~/.harness/`, the create-on-first-use default (no `--home` CLI-flag tier
     here; grounding-mcp has no such flag to mirror).
- **`getOrCreateSigningKey(generatedDir)` (`verdict-signing.ts:156-189#"fs.readFileSync(filePath), filePath, created: false"`).** Reads an
  existing key file when it is `>= 32` bytes; otherwise generates
  `crypto.randomBytes(32)` and writes it at mode `0600` with the exclusive `wx` flag
  (an `EEXIST` from a concurrent creator is read back rather than clobbered: race
  tolerant, "whoever runs first creates, both sides share the same file"). A key file
  shorter than 32 bytes is treated as corrupt and unconditionally regenerated
  (truncated-key repair).
- **Signed payload**: `canonicalPayload`/`signMarker`/`signVerdict` (`verdict-signing.ts:208-214#"JSON.stringify({ markerId, approvedAt, approvedBy, reportContentHash })"`,
  `verdict-signing.ts:230-245#"alg: SIGNING_ALG,"`, `verdict-signing.ts:284-300#"...verdict, alg: signed.alg, signature: signed.signature"`). `markerId = verdictMarkerId(verdict.id)` =
  `'solution-verdict-' + id` (`VERDICT_MARKER_ID_PREFIX`, `verdict-signing.ts:66#"= 'solution-verdict-'"`); the HMAC-SHA256 hex
  signature is computed over `JSON.stringify({ markerId, approvedAt, approvedBy,
  reportContentHash })` in that FIXED key order, with `approvedAt <- verdict.timestamp`,
  `approvedBy <- verdict.source`, and `reportContentHash` = a sha256 hex digest of
  `JSON.stringify({ head, ready, confidence, blockers })` (also fixed key order), so
  the signature transitively covers `head`/`ready`/`confidence`/`blockers` even though
  they have no dedicated slot in the payload tuple. `alg` is the versioned tag
  `'hmac-sha256-v1'` (`SIGNING_ALG`, `verdict-signing.ts:40#"= 'hmac-sha256-v1'"`). Binding `markerId` (hence `verdict.id`)
  into the signed bytes is what makes a copy-and-relabel of a validly-signed marker
  onto a different id's lookup path fail signature verification.
- **On a harness-less machine, this creates `~/.harness/harness.generated/` and the key
  file as a side effect of the FIRST signed verdict** (documented, not a bug):
  the producer always signs, so `getOrCreateSigningKey` always runs, and its
  `fs.mkdirSync(path.dirname(filePath), { recursive: true })` creates the directory
  tree of whichever path is in effect (the mirrored `<generatedDir>` in the fallback
  case, `dirname($SOLUTION_VERDICT_SIGNING_KEY)` under the env projection) if
  nothing else on that machine already has.
- **Threat model, unchanged from the posture harness documented for its solution-acceptance pack (removed in harness 1.0.0):** this is pragmatic
  defense-in-depth, not a new authorization boundary: the key is read under the SAME
  UID `grounding-mcp` and a shell-capable forger both run under, so signing does not
  stop a shell-capable agent from reading (or first-creating) the key and computing a
  valid signature itself. What it closes is casual/accidental forgery: a marker cannot
  be hand-typed by a tool unaware of the key file, and any content mutation after
  signing (intentional or a bug) invalidates the signature and is rejected as forged.
  See "What breaks it" below.
- **The "genuinely unsigned, not forged" carve-out is narrower than it may sound (T-002
  finding, corrected from an earlier plan paraphrase).** The harness consumer's
  `evaluateGate` (harness's solution-acceptance pack, removed in harness 1.0.0)
  classified a marker `forged: false` ("treating as unsigned, not
  forged") ONLY when a required signed field reads blank (`verdict.timestamp` or
  `verdict.source` mapping to an empty `approvedAt`/`approvedBy`) AND `alg` and
  `signature` are BOTH absent from the marker. A realistic legacy marker, one written
  by a pre-0.8.0 grounding-mcp, with a perfectly valid `timestamp`/`source` and simply
  no `alg`/`signature` fields at all, does NOT hit that narrow reason; it hits the
  generic "missing signature (legacy pre-signing marker, or forged file)" branch
  instead and is classified `forged: true`. Proven by
  `packages/grounding-mcp/tests/interop/verdict-signing-interop.test.ts`, describe
  block "signature AND alg both removed, timestamp/source still valid => STILL
  forged:true, not the carve-out", which matches harness' own golden-fixture assertion
  for its 0.3.2/0.5.0 markers from before the consumer wiring. This is the exact mechanism behind the
  CHANGELOG 0.8.0 release-sequencing warning: releasing the harness consumer before
  every producer was on 0.8.0 would deny the completion gate universally, not selectively
  (that consumer is the pack harness removed in 1.0.0).
- **Drift guard: the interop suite (`packages/grounding-mcp/tests/interop/`).**
  `harness-verifier.vendored.ts` is a TEST-ONLY, source-stamped (branch + file + line
  citations in its header) transcription of the verification logic of the harness
  consumer (harness's solution-acceptance pack, removed in harness 1.0.0),
  deliberately NOT derived from this package's own producer mirror (copying the
  producer to test itself would not catch a drift between the two independently
  mirrored implementations; that drift is exactly the risk this drift guard exists to catch).
  `verdict-signing-interop.test.ts` (15 tests) runs the REAL `writeVerdict` against a
  tempdir `HARNESS_HOME`, reads the marker back off disk, and feeds it to the vendored
  verifier: a positive round-trip, tamper negatives (`ready`/`head`/`confidence`/
  `blockers`/one signature byte each independently flipped), cross-id replay at both
  the signature-binding layer and the belt-and-braces `verdict.id !== id` layer, `alg`
  negatives, and the carve-out-vs-generic-forged distinction above. Any drift between
  this producer and the signature scheme the harness consumer verified until harness
  1.0.0 removed that pack is meant to surface here first; the vendored verifier stays
  as that scheme's frozen reference.

### The four MCP tools (server.ts, version read from package.json at `server.ts:104#"const PACKAGE_VERSION = readPackageVersion();"`)

None of the four is routed through grounding-mcp's arrival-ordered request
queue (the mechanism `ledger_add`, the `grounding_*` session tools and the
`hypothesis_*` tools use, see `server.ts`'s "Arrival-ordered request routing"
comment's "Not routed" note): no tool description promises an ordering
between two `solution_evaluate` calls or between `solution_evaluate` and
its two read-only lookups; the attempt registry already joins a duplicate
call for the same id onto the one running attempt, and `solution_evaluate`
writes its HEAD-pinned verdict marker only once preflight has actually
completed, so `solution_gate` and the two lookups below only ever see no
marker yet or the complete, final one, never a half-written one.

- **`solution_evaluate`** (registered `server.ts:912#"'solution_evaluate'"`): the producer. Runs preflight against
  the repo, records a HEAD-pinned verdict for `id`. Args: `id` (min 1, max 200,
  `MAX_ID_FILENAME_LENGTH`, the same bound the two lookups below enforce), optional
  `repoPath` (defaults to cwd), optional `forceNewAttempt`. It no longer calls
  `evaluateSolution` directly: the call goes through the attempt registry
  (`packages/grounding-mcp/src/solution-attempt-log.ts`), which owns the bounded wait,
  the per-id lock and the attempt log, and which invokes the SAME unchanged
  `evaluateSolution` underneath. Still wrapped in `withProgressPings`
  (`packages/grounding-mcp/src/progress.ts`) when the request carries a `progressToken`;
  that only sends `notifications/progress` pings and has no effect on the verdict.
- **`solution_gate`** (registered `server.ts:987#"'solution_gate'"`): read-only checker. Resolves current HEAD
  via `getHeadSha`, then `evaluateGate(id, head)`. Deny reasons are precise: no verdict /
  not ready + blockers / HEAD drift / unresolvable HEAD. Unchanged by the attempt
  lifecycle: it reads the marker and nothing else, and never consults the attempt log
  or the lock. It does not verify `alg` or `signature`: `readVerdict`
  (`solution-verdict.ts:227#"export function readVerdict"`) keeps only the seven pinned
  fields, so an unsigned or hand-written marker with `ready: true` at the current HEAD
  passes `solution_gate`. Only a consumer that verifies the signature rejects it.
- **`solution_evaluate_status`** and **`solution_evaluate_result`** (registered right
  after `solution_evaluate` in the same block) are read-only attempt lookups. Neither
  starts a preflight process, and neither is gate authority: an attempt reported
  `completed` grants nothing on its own, exactly as a diagnostics payload does not.
  What they add over the marker is attempt HISTORY (one append-only JSONL file per
  sanitized id under the same `verdictDir()`), which is audit material, never the
  thing `solution_gate` reads. The per-id lock they consult for liveness bounds
  duplicate preflight RUNS, not marker validity: the gate already fails closed on every
  outcome a duplicate run can produce. The package's [solution-acceptance gate
  reference](../../packages/grounding-mcp/docs/solution-acceptance-gate.md) is
  authoritative for the poll-versus-retry rules and the state list.

`evaluateSolution` returns an `error` for an invalid `id`, an unresolvable git HEAD, a
missing `preflight` binary (ENOENT), malformed JSON/core, or a process outcome outside
exit `0` plus `ready:true` and exit `1` plus `ready:false`, without a signal or invocation
error (`packages/grounding-mcp/src/solution-verdict.ts:669-764#"invalid execution outcome"`). For writable marker storage, a valid-id
evaluation invalidates its earlier same-id marker before any such error return; deletion
failure is explicit and the old marker may remain. The binary is
`SOLUTION_PREFLIGHT_BIN ?? 'preflight'` (`packages/grounding-mcp/src/solution-verdict.ts:711#"SOLUTION_PREFLIGHT_BIN ?? 'preflight'"`); `writeVerdict`, and therefore signing,
is reached only after a valid core and accepted execution outcome, and, since the
attempt lifecycle, only when the optional `preWriteGuard` passed by the attempt
registry does not veto the write. The one caller that vetoes is a holder whose lock the
lock library reported compromised: it writes no marker for its attempt and returns an
explicit error
(`packages/grounding-mcp/src/solution-verdict.ts:767-824#"const markerPath = writeVerdict(verdict);"`).

### The OW process-completeness arm (cross-repo coupling)

Beyond preflight's technical floor, `solution_evaluate` folds in **orchestrator-workflow
(OW) process-completeness** via `owBlockersFor` (`solution-verdict.ts:394#"export async function owBlockersFor"`), whose blockers are folded into
`ready` and `blockers` only (`solution-verdict.ts:799#"...pf.blockers, ...owBlockers"`): `ready = pf.ready && owBlockers.length === 0`
(`solution-verdict.ts:798#"owBlockers.length === 0"`). Each OW blocker is prefixed `orchestrator-workflow: ` (`solution-verdict.ts:408#"orchestrator-workflow: "`).

`ow-run-completeness.ts` is a **pure, side-effect-free reader** (no subprocess, no
mutation — comment `ow-run-completeness.ts:3#"Pure, side-effect-free read"`, spelled out again at `ow-run-completeness.ts:9-11#"here writes, spawns, or mutates."`: "This module only READS...
nothing here writes, spawns, or mutates"). Given a `repoPath`, it reads a *third* repo's
OW run files under `<repoPath>/.ai/runs/`:

- **Active run selection, pointer-first**: the worktree root is found by walking
  up from `repoPath` for the nearest `.git` entry — a directory, a linked
  worktree's `.git` FILE, or even a DANGLING symlink, checked with `fs.lstatSync`
  so a broken symlink still marks the root
  (`findWorktreeRoot`, `ow-run-completeness.ts:917-920#"fs.lstatSync(path.join(dir, '.git'));"`).
  A `.ai/run` pointer file at that root, when present, has its target resolved
  with `fs.realpathSync` before the directory/dated-prefix checks — a
  symlinked pointer target is therefore transparent, its REAL directory is
  what is checked and returned. Only the first non-empty line of the pointer
  file matters; an optional second line (for example `base=<sha>`) is
  ignored outright — the named run directory's own files are the source of
  truth, never the pointer file
  (`resolveRunPointer`, `ow-run-completeness.ts:937-940#"why an invalid pointer is a distinct fail-closed blocker rather than a"`,
  `ow-run-completeness.ts:951-990#"return { kind: 'run', dir: realTarget };"`)
  and WINS OUTRIGHT over the newest-run scan
  (`ow-run-completeness.ts:348-362#"runSource: 'pointer',"`); the scan
  (`findActiveRun`, `ow-run-completeness.ts:1074-1091#"return path.join(runsDir, dirs[0]);"`:
  newest dated dir, only dirs matching `/^\d{4}-\d{2}-\d{2}-/` are eligible;
  name-descending sort, mtime tiebreak) runs ONLY when no pointer file exists at
  all (`ow-run-completeness.ts:345-371#"runSource = activeRun === null ? null : 'scan';"`).
  A pointer file that exists but does not resolve (unreadable, empty, a relative
  path, or a target missing / not a directory / not date-prefixed) is a DISTINCT
  fail-closed blocker and never falls back to the scan. Which channel actually
  resolved the run is reported on `runSource: 'pointer' | 'scan' | null`
  (`ow-run-completeness.ts:255-264#"runSource: 'pointer' | 'scan' | null;"`).
- **`06-handoff.md`** → `final-status` marker (`resolveAcceptanceValue`, `ow-run-completeness.ts:390#"'final-status', 'Final Status'"`); must
  be in `{accepted, accepted_with_notes}` (`ow-run-completeness.ts:304#"ACCEPTED_FINAL_STATUS"`).
- **`05-review-findings.md`** → `acceptance-recommendation` marker (`ow-run-completeness.ts:407#"const recommendation = resolveAcceptanceValue"`); must be in
  `{accept, accept_with_notes}` (`ow-run-completeness.ts:305#"ACCEPT_RECOMMENDATION"`). Plus the **findings table**: rows are located
  by anchoring on a header row whose cells include both `Severity` and `Decision`
  (`parseFindingsHeaderRow`, `ow-run-completeness.ts:1300#"function parseFindingsHeaderRow"`), not by the `## Findings` heading text. A concrete
  `high`/`critical` severity row ARMS the gate UNLESS its Decision is explicitly in
  `{accepted, defer}` (`RESOLVED_DECISIONS`, `ow-run-completeness.ts:310#"RESOLVED_DECISIONS = new Set(['accepted', 'defer'])"`) — fix, reject, blank, `open`,
  `TODO`, unknown all block (fail-closed). All tables are parsed (appended second-round
  tables count); a findings section with content but no table yields an explicit format
  blocker (`findingsFormatBlocker`, `ow-run-completeness.ts:1323#"function findingsFormatBlocker"`).
- **Mixed-state bypass guard**: completeness above is not enough:
  an operator could flip the acceptance markers to an accepted value without ever
  transferring the reviewer's findings into the table. `scanFindings` (`ow-run-completeness.ts:1221-1278#"  return scan;"`)
  additionally tracks whether the shipped review template's placeholder/legend row
  survived untouched (`placeholderRowSeen`, matched byte-exactly cell-by-cell by
  `isPlaceholderRow`, `ow-run-completeness.ts:1286-1289#"PLACEHOLDER_ROW_CELLS[idx]"`, against `OW_FINDINGS_PLACEHOLDER_ROW`,
  `ow-run-completeness.ts:324-325#"correctness/architecture/security/tests/maintainability/performance/docs"`) and whether any row anywhere carries a real concrete severity
  (`concreteRowSeen`). When the placeholder row survived AND no concrete row was ever
  seen, `readOwRunCompleteness` blocks with `complete: false` (`ow-run-completeness.ts:436-441#"genuinely a zero-findings review"`), naming
  both escape hatches: transfer the reviewer's findings into the table, or delete the
  placeholder row for a genuine zero-findings review. A header row with no data rows at
  all (the placeholder already deleted) still reads `complete: true`, and a concrete
  finding row sitting next to a left-behind placeholder row is unaffected.
- **`00-goal.md`** → the `run-base` marker, keyed per repo, is a GRAMMAR rather than
  one regex per accepted shape. `collectKeyedRunBaseMarkers` walks
  `goal.split(/\r?\n/)` and treats a keyed marker as a WHOLE-LINE HTML comment
  (leading/trailing whitespace only): a strict-shape line
  `<!-- solution-acceptance: run-base[<key>] = <value> -->` is well-formed.
  The strict shape is EXACT — lowercase `solution-acceptance:` and
  `run-base`, no whitespace before the colon, exactly two dashes in the
  comment opener — the same exactness the legacy unkeyed matcher already
  demands. The separate LOOSE net that decides whether a line was an ATTEMPT
  at a keyed marker is deliberately more tolerant: case-insensitive
  (`RUN-BASE[`), whitespace allowed around the colon
  (`solution-acceptance : run-base[`) and before the bracket
  (`run-base [alpha]`), one or more dashes in the comment opener (`<!--- `).
  A line the loose net catches but the strict shape rejects is collected as
  MALFORMED instead of silently degrading
  (`ow-run-completeness.ts:712-739#"return { markers, malformedLines };"`;
  grammar constants at
  `ow-run-completeness.ts:525-543#"const PLACEHOLDER_KEY = /^<[^>]*>$/;"`). A
  strict match whose key is placeholder-shaped (`<repo-basename>`-style,
  `/^<[^>]*>$/`) is a documentation example, not a marker, and is skipped
  entirely — not counted as present, not malformed; an example that itself
  deviates from the strict shape (case, colon spacing, comment opener) is an
  attempt like any other and blocks as malformed. Both nets stay anchored at
  the LINE START and require the literal tokens `solution-acceptance`, a
  colon and `run-base[`; that anchoring and exactness widen the STRICT
  shape's own tokens (case, spacing, dash count), not the line position.

  **Decision: an attempted-but-unreadable marker fails closed, not open.**
  A THIRD, position-independent check closes the line-position residual the
  two nets above left standing: ANY line anywhere in `00-goal.md` (a list
  bullet (`- <!-- ... -->`), a marker embedded in prose, a bare
  `run-base[alpha] = <sha>` with no comment wrapper, an attempt preceded by
  leading text, or a whole-line comment deviating in those tokens, the colon
  omitted) that names BOTH exact, case-sensitive tokens `solution-acceptance`
  and `run-base` is now collected as malformed too, unless it is already
  accepted as a well-formed keyed or unkeyed marker
  (`lineCarriesRunBasePhrase`,
  `ow-run-completeness.ts:690-692#"return line.includes('solution-acceptance') && line.includes('run-base');"`).
  The rationale: an attempted marker that cannot be read is worse than no
  marker at all: it signals the run intended to bind a `run-base` and
  failed, which must block rather than silently fall through to the legacy
  date heuristic.

  **Quotation exemption (added in grounding-mcp 0.10.0, together with the
  phrase net it narrows; see that CHANGELOG entry).** A phrase occurrence that is
  entirely inside backtick-delimited inline code, or entirely inside a FENCED
  code block, reads as a QUOTATION of the marker syntax, not an attempted
  marker, and does not trip this check. This is a HEURISTIC, not a CommonMark
  parser, and stays deliberately narrow: an inline span is a single backtick
  pair that may cross one or more consecutive non-blank line breaks but never
  a BLANK line (a code span cannot contain a paragraph break). A fenced block
  is a line, indented up to 3 spaces, starting with a run of 3+ backticks or
  3+ tildes; a fence CLOSES only on a later line whose run is the SAME
  character and AT LEAST AS LONG as the opener's: an opener with no matching
  closer fences NOTHING (fails closed, not "everything to EOF"), and a
  blockquoted fence (`> \`\`\``) is not recognised as a fence at all. Only
  this third (phrase) net is quoting-aware; the keyed loose net above is NOT:
  a deliberate ASYMMETRY: a genuine keyed-marker attempt at the line start,
  well-formed or malformed, is read or blocked inside a fence exactly as
  outside it. A phrase occurrence that survives quoting removal, including
  one on a line that ALSO carries a code span elsewhere when the phrase
  itself sits outside it, still blocks, unchanged. A separate, ACCEPTED
  residual: a purely QUOTED unkeyed marker that is the only occurrence of the
  marker tokens in the file is still resolved by the legacy substring matcher
  (`matchMarker`), which is not quote-aware at all. Anchored by a corpus
  measurement, see `packages/grounding-mcp/CHANGELOG.md` `0.10.0`.
  A well-formed LEGACY UNKEYED marker line
  (`<!-- solution-acceptance: run-base = <value> -->`) is explicitly exempted
  from this check, or every ordinary unkeyed marker in the corpus, which
  itself names both tokens, would misreport as an attempted-but-broken keyed
  one. The exemption tracks what the resolver (`matchMarker`) actually reads a
  value from: a line starting, after optional whitespace, with the HTML
  comment opener, `solution-acceptance:`, `run-base`, `=`, and a
  non-whitespace value, WHATEVER follows on the line, rather than requiring
  the whole line to be nothing but that marker
  (`isUnkeyedRunBaseMarkerLine`/`UNKEYED_RUN_BASE_LINE_START`,
  `ow-run-completeness.ts:559#"const UNKEYED_RUN_BASE_LINE_START = /^\s*<!--\s*solution-acceptance:\s*run-base\s*=\s*\S+/;"`).
  The earlier whole-line-only shape under-matched relative to the resolver: an
  unkeyed marker whose value is followed by a trailing annotation resolved a
  value AND was reported malformed, regressing from `complete: true` before
  this check existed to `complete: false` (measured against the real corpus,
  see `packages/grounding-mcp/CHANGELOG.md` `0.10.0`).
  TODO stays fail-open either way: a well-formed marker (keyed or unkeyed)
  that still carries the template's `TODO` placeholder resolves to
  `runBaseKind: 'todo'`, per the orchestrator-workflow kit's own documented
  contract that a `TODO` run-base does not block. With NO UNQUOTED line
  naming both marker tokens, the run stays truly MARKERLESS and falls
  through to the legacy date heuristic (fail-open by design, the kit's
  documented markerless path). All well-formed keyed markers are collected in
  one scan and matched CASE-INSENSITIVELY against each candidate key from
  `repoKeys`, tried in order — the worktree's own basename, then (for a LINKED
  git worktree) the main repository's basename, resolved via the worktree's
  `.git` `gitdir:` file and `commondir`
  (`repoKeys`/`resolveMainWorktreeRoot`,
  `ow-run-completeness.ts:999-1006#"return keys;"`,
  `ow-run-completeness.ts:1023-1060#"if (worktreesMatch) return worktreesMatch[1];"`)
  — and the FIRST key whose WELL-FORMED keyed marker is present decides (its
  value, or `null` for `TODO`) without falling through to a later key or to
  the legacy unkeyed `run-base` marker
  (`ow-run-completeness.ts:833-897#"exists; add a run-base[<key>] marker for this repo or an unkeyed run-base marker"`).
  Only when no well-formed keyed marker matches any key does the unkeyed
  marker apply; the `none` value (below) comes before this
  whole order. Whenever malformed near-miss lines were found, their blocker
  reason is reported REGARDLESS of whether a keyed match or the unkeyed
  marker also resolved a value (the value is still returned, but the run is
  not complete either way); when NOTHING resolved a value AND malformed
  lines exist, that takes priority over "no key matches"
  (`runBaseKind: 'malformed'` beats `'unmatched-keyed'`) — never a silent
  fallback to the date heuristic. A malformed line reports ONE of two
  DIFFERENT reasons depending on how it was caught: a `keyed-attempt` line
  (the loose net matched `run-base[` at the line start) keeps the keyed-shape
  hint naming the expected grammar; a `phrase-only` line (caught only by the
  third, position-independent net: prose, a quoted marker, a bullet-wrapped
  attempt) gets a DIFFERENT message naming the tokens found instead, so an
  operator whose line never attempted bracket syntax at all is not pointed at
  the keyed shape as the fix
  (`malformedRunBaseReasons`,
  `ow-run-completeness.ts:778-786#"(expected '<!-- solution-acceptance: run-base[<key>] = <sha> -->' on its own line)"`).
  Both blocker messages are bounded (keys truncated to 64 chars / 10 shown,
  malformed-line excerpts truncated to 80 chars with up to 5 excerpts shown
  per reason category, `(+N more)` beyond that) so a goal file with many or
  very long keys cannot blow up the reason string; the excerpt is truncated
  BEFORE the `line N: ` prefix is added, so the prefix does not eat into the
  excerpt's own character budget.
  `owBindingBlockers` in the verdict layer skips the legacy date heuristic
  outright for `'unmatched-keyed'`, `'malformed'` and `'no-repository'`, so it
  adds no second blocker to the reader's own
  (`solution-verdict.ts:481#"if (ow.runBaseKind === 'unmatched-keyed' || ow.runBaseKind === 'malformed' || ow.runBaseKind === 'no-repository') return [];"`).

  **A run that binds no repository never accepts a change.** The value `none`
  in a `run-base` marker is what the orchestrator-workflow kit records for a
  run created without a repository. A value (the text up to the first space)
  counts as `none` when its first word is `none`, in any case: whatever is
  neither letter nor digit is skipped before the word and ends it
  (`ow-run-completeness.ts:579-580#"(?![\p{L}\p{N}])/iu.test(value);"`).
  `selectRunBase` checks every `run-base = <value>` on every unkeyed marker
  line, and every keyed marker line that matches this worktree (a later
  duplicate of its key included), before any marker is selected, so neither a
  matching keyed marker nor a commit marker beside it binds the run
  (`ow-run-completeness.ts:855-864#"if (saysNoRepository) return noRepository;"`).
  Like a keyed marker line, a `none` marker line inside a fenced code block is
  read as a real one; a mention inside a sentence is not a marker line. A
  marker split over two lines, and a marker name in another case, are not read
  for this. A keyed marker counts only as a whole line, so a keyed `none`
  comment behind a commit marker on one line is not read. A mention of
  `run-base = none` in the remark of an unkeyed marker line does count and
  blocks. The result is `runBaseKind: 'no-repository'`, `runBase: null` and
  one blocker that names the run and says to start a new one.

  Raw `\S+` capture for the value. `runBaseKind` (`'sha' | 'todo' | 'absent' |
  'no-repository' | 'unmatched-keyed' | 'malformed'`) names WHY `runBase` has the value it has,
  so the verdict layer can branch without re-deriving this key logic
  (`ow-run-completeness.ts:265-295#"runBaseKind: 'sha' | 'todo' | 'absent' | 'no-repository' | 'unmatched-keyed' | 'malformed';"`).
  This module only *extracts* the value; git verification happens in the
  verdict layer. Documented asymmetry: the legacy UNKEYED `run-base` matcher
  (`matchMarker`) stays NOT line-anchored (a substring match anywhere in the
  file) and resolves values exactly as before this change; only the keyed
  grammar itself was hardened; a well-formed unkeyed marker line is exempt
  from the phrase check above (see the decision paragraph) so it is never
  misread as an attempted-but-broken keyed one.

**Marker-first, prose fallback** throughout (`resolveAcceptanceValue`, `ow-run-completeness.ts:1114-1132#"kind: 'value', value: prose"`): the
machine-readable `<!-- solution-acceptance: <field> = <value> -->` marker wins; only when
the field is entirely absent does it fall back to the `## <heading>` prose value. A `TODO`
or malformed marker surfaces its own blocker and never silently falls back (fail-closed).

**Change binding** (`owBindingBlockers`, `solution-verdict.ts:525#"no OW run claims this change"`): completeness alone
would let one old accepted run keep the gate green for every later change, so the active
run must also *claim the current change*. New-kit runs carry a `run-base` sha in
`00-goal.md` — possibly a keyed one, and the run itself may have been resolved via the
pointer or the scan; either way `ow.runBase`/`ow.runName` are already resolved by the time
this check sees them (`solution-verdict.ts:429#"run claims the current change iff the recorded base"`).
It must (1) resolve to a commit here, (2) be an ancestor of HEAD, and (3)
not lie strictly behind the fork point (merge-base of HEAD with the remote default branch).
`RUN_BASE_SHA = /^[0-9a-f]{7,40}$/i` (`solution-verdict.ts:415#"RUN_BASE_SHA = /^[0-9a-f]{7,40}$/i"`) validates the agent-writable value BEFORE
any git call (argv-injection guard). Legacy markerless runs downgrade to a day-granular
date heuristic (`solution-verdict.ts:525#"no OW run claims this change"`). The knob `<repoPath>/.ai/solution-acceptance.json`
`{ "orchestratorWorkflow": "auto"|"on"|"off" }` resolves **fail-SAFE** to `auto` on any
missing/unparseable/invalid config (`resolveOwKnob`, `solution-verdict.ts:361#"v === 'auto' || v === 'on' || v === 'off'"`); a malformed file can
never silently disable the gate. When enforced but no run was found at all (pointer absent
AND no `.ai/runs/` dir), the `on` knob names both channels in its blocker
(`solution-verdict.ts:404#"no OW run was found (no .ai/run pointer and no .ai/runs/ run directory)"`).

## What breaks it

- **Hand-writing the marker, still not a closed hole under shared UID.** As of 0.8.0
  every marker is signed (see "Verdict marker signing" above), so a naive hand-typed
  JSON file (no `alg`/`signature`, or a wrong signature) is rejected as forged by a
  consumer that verifies the signature, such as harness's solution-acceptance pack,
  a consumer removed in harness 1.0.0. `solution_gate`
  itself does not verify it (see the tool list above), so such a file passes
  `solution_gate`. But this is explicitly pragmatic defense-in-depth, not a new
  authorization boundary: a shell-capable agent runs under the SAME UID that reads and
  first-creates `<harness-home>/harness.generated/.approval-signing.key`, so it could
  read that key and compute a valid signature too, same as the threat model the pack
  harness removed in 1.0.0 had documented for its own signing. The residual comment at `solution-verdict.ts:26#"wiring follow-up."` (unchanged
  since before 0.8.0) still names "signing... is the harness wiring follow-up" as the
  next step for this specific residual; the producer-side signing above delivers that
  step, and harness's solution-acceptance pack was the consumer that verified it until
  harness 1.0.0 removed it (see the boundary note below). The
  ledger-forge hole was closed earlier (marker moved outside the ledger); the
  shell-forge hole is now *harder* (a forger needs the shared key, not just a text
  editor), but still open under a same-UID threat model, by design.
- **Self-serving the OW knob.** The knob is read from the agent-writable working tree, so
  an agent can write `{"orchestratorWorkflow":"off"}` to disable the OW *process* arm.
  Bounded and NOT closed (`solution-verdict.ts:34#"non-agent-writable source."`): it disables only the process arm; the preflight
  technical floor (lint/typecheck/test/audit/secrets) still gates regardless.
- **Committing after a green evaluate, then not re-running.** HEAD moves; `evaluateGate`
  returns `stale verdict ... (re-run solution_evaluate)`. Re-running is required after any
  change. preflight's own clean-worktree check also fails a dirty tree, so a fresh
  evaluate on uncommitted work is not-ready.
- **Evaluating at an already-pushed default-branch tip.** Pre-merge by design: the binding
  arm false-blocks (fork == HEAD), which is deliberate and pinned by a test (`solution-verdict.ts:465#"matches the ship-flow, which evaluates before pushing."`).
  The remedy in the blocker text — start a new run — matches the ship-flow, which evaluates
  before pushing.
- **Marker-shadowing in run files.** First marker match wins; a quoted mention of marker
  syntax earlier in a run file can shadow the real marker — a known non-goal, run files are
  agent-authored honor-system (`ow-run-completeness.ts:24-26#"agent-authored, honor-system"`).

## Out-of-repo boundary note (harness consumer)

A consumer can read the marker to gate task-finishing actions. harness's opt-in
solution-acceptance pack was such a consumer: it gated the agent-tasks completion
verbs (`task_finish`, `task_submit_pr`, `task_merge`, `pull_requests_merge`) and the
`git push` / `gh pr merge` bash commands. harness 1.0.0 (released 2026-10-25) removed
that pack and its hook verbs (`harness pack hook solution-acceptance`,
`solution-acceptance-writeguard`), so harness no longer reads or verifies the marker;
this contract does not depend on any one consumer. This doc does not assert harness internals; the contract this repo guarantees is only the
marker's location (`verdictDir()`), its pinned 7-key shape plus (since 0.8.0) the two
additive signing fields `alg`/`signature` and the exact HMAC scheme + key-file contract
those are computed against ("Verdict marker signing" above), and the `solution_gate`
allow/deny semantics. How harness wired those into a gate, including its
`forged`-classification carve-out logic, lived out of this repo, in the pack harness
removed in 1.0.0; this doc's account of that carve-out is a read of the harness source
at a stamped commit (see the interop suite's vendored-verifier header), measured via
the interop suite, not assumed.

## Where the `run-base` marker comes from

The `run-base` marker this module verifies is **not emitted by this repo**. It is
written into `00-goal.md` by the orchestrator-workflow kit (agent-dx); this repo
ships no `00-goal.md` template and only *reads and verifies* the marker
(`packages/grounding-mcp/docs/solution-acceptance-gate.md`). Runs that predate the kit change carry no marker and
fall back to the day-granular date heuristic. Treat marker emission as a
cross-repo contract owned by agent-dx, and the verification semantics above as
owned here.
