# `scripts/check-okf-selectors.js` fixtures

`clean-report.json`, `drifted-report.json`, and `error-report.json` are
all real `okf-kit@0.29.0` `check --require-anchors --json` output, not
hand-written JSON -- produced from the small synthetic OKF bundles
checked in here (`bundle-clean/`, `bundle-drifted/`, `bundle-error/`,
`src/`), so the fixture's field names and message shapes are exactly
what a real run produces, not what this task assumed from memory. Each
report's `bundleDir` field was normalized by hand after generation
(`scripts/fixtures/okf-selectors/bundle-*`, repo-relative) so it doesn't
embed a throwaway checkout's absolute path; `findings` and `summary` are
untouched tool output.

`fixture-version.json`'s `"okfKitVersion"` field records which `okf-kit`
version generated all three reports above. `scripts/check-okf-selectors.js`
compares it against `.github/workflows/ci.yml`'s own `okf-kit@...` pin on
every run and fails loud on a mismatch -- bumping the pin in ci.yml
without regenerating these fixtures (below) and updating this field
together is a check failure, not a silent no-op.

## Regenerating

Before anything else: `bundle-drifted/doc.md`'s one `sources:` entry
must point at a `src/*` file that has never been committed to this
repo, or the `sources-fresh` "untracked by git, staleness unknown"
notice this fixture depends on cannot be reproduced (see below). Pick
the next unused number under `src/fixture-source-<N>.ts` (the file
currently in use, checked in below, is `fixture-source-6.ts`; the next
bump uses `fixture-source-7.ts`), rename it, and update
`bundle-drifted/doc.md`'s `sources:` entry and its own citation into
that file, all BEFORE you run `okf-kit` and BEFORE `git add`ing the
renamed file.

From the repo root, with the pinned `okf-kit` version reachable via
`npx` (`<VERSION>` below must match `.github/workflows/ci.yml`'s
`okf-kit@...` pin and this directory's `fixture-version.json` once
you're done):

```sh
npx -y okf-kit@<VERSION> check --require-anchors --json scripts/fixtures/okf-selectors/bundle-clean > scripts/fixtures/okf-selectors/clean-report.json
npx -y okf-kit@<VERSION> check --require-anchors --json scripts/fixtures/okf-selectors/bundle-drifted > scripts/fixtures/okf-selectors/drifted-report.json
npx -y okf-kit@<VERSION> check --require-anchors --json scripts/fixtures/okf-selectors/bundle-error > scripts/fixtures/okf-selectors/error-report.json
```

Then patch `bundleDir` in all three files back to the repo-relative form
shown above (`jq '.bundleDir = "scripts/fixtures/okf-selectors/bundle-clean"'`
etc.), update `fixture-version.json`'s `"okfKitVersion"` to `<VERSION>`,
`git add` the renamed `src/fixture-source-<N>.ts` (only now, after the
report above was captured), and re-run `npm run test:check-okf-selectors`
(it asserts `drifted-report.json` still carries exactly one
`sources-fresh` notice, so a regeneration that silently loses it fails
loud).

`src/fixture-source-2.ts` was deliberately left untracked (never `git
add`ed) at the moment `drifted-report.json` was generated -- it's the
one source `bundle-drifted/doc.md` declares under `sources:`, so
`okf-kit`'s `sources-fresh` rule reported exactly the one "untracked by
git, staleness unknown" notice this fixture wants and nothing else.
`sources-fresh` determines "untracked" via `git log -1 --format=%ct --
<path>` against the CURRENT COMMIT HISTORY, not the index: once a path
has ever been committed, that history is permanent and `git rm --cached`
alone can no longer reproduce the notice for it (confirmed against both
okf-kit@0.8.0 and okf-kit@0.9.0 while this fixture still pointed at the
original `src/untracked.ts`, which had been committed by an earlier
regeneration -- neither version's `sources-fresh` treated it as
untracked once it had git history, `git rm --cached` or not). Because of
that, this fixture's source file was renamed from `src/untracked.ts` to
`src/never-committed.ts` for the okf-kit@0.9.0 pin bump, and that name
turned out to have the same problem one round later: once
`never-committed.ts` was itself committed as part of that bump, a
literal re-run of the commands above stopped reproducing the notice
verbatim, because the "never committed" name was no longer true. It was
renamed again, to `src/fixture-source-2.ts`, specifically so the notice
could keep being reproduced honestly rather than left stale in the
checked-in JSON -- and to make that failure mode impossible to repeat,
the filename is now a plain sequence number instead of a claim
("never-committed") that a future commit falsifies. `fixture-source-6.ts`
is committed here as part of this fixture set (so the fixture directory
is complete and self-contained), which means it is now git-tracked and,
by the same mechanism, a literal re-run of the commands above will NOT
reproduce that one notice verbatim starting with the next regeneration
-- follow the renaming step at the top of this section instead. None of
the other `src/*` files are declared under any doc's `sources:` key, so
their git-tracked state doesn't matter.

## What each fixture is engineered to contain

`bundle-clean/`: one doc, no `sources:` key, one citation that resolves
and anchors cleanly. Real `okf-kit` output: 0 findings, 0/0/0 summary.

`bundle-drifted/`: `doc.md` plus a reserved `log.md` (no frontmatter, per
`docs/okf/log.md`'s own convention), engineered so the real tool reports,
in order:

- `reserved-files-structure` / warning / `log.md`: the fixture's `log.md`
  has no `## YYYY-MM-DD` date heading (reported by okf-kit 0.19.0 and
  later, a rule no selector in ci.yml reads, so it never blocks). The
  fixture keeps its flat log, as this repo's own `docs/okf/log.md` does.
- `sources-fresh` / notice / `doc.md`: the one untracked source above --
  this task's example of a non-citation notice `otherNotices` must select
  and the guard must never block on.
- `citations-resolve` / warning / `doc.md` / `[missing-file]`: citation
  into a file that does not exist -- the "base" `citations-resolve`
  warning, not one of the four `--require-anchors`-only subtypes below.
- `citations-resolve` / warning / `doc.md` / `[anchor-required]`: a full
  citation with no `#anchor` at all.
- `citations-resolve` / warning / `doc.md` / `[anchor-not-on-last-line]`:
  an anchor that resolves, but not on the cited range's last line.
- `citations-resolve` / warning / `doc.md` / `[anchor-not-unique-in-range]`:
  an anchor text that occurs on more than one line of the cited range.
- `citations-resolve` / warning / `doc.md` / `[test-range-straddles-block]`:
  a `*.test.ts` citation range that starts mid-body and straddles into a
  sibling `it(` block.
- `citations-resolve` / notice / `doc.md` / `[unresolved-ambiguous]`: a
  bare filename (`shared.ts`) that matches two files
  (`src/dirA/shared.ts`, `src/dirB/shared.ts`).
- `citations-resolve` / warning / `log.md` / `[anchor-not-found-in-range]`:
  the same base rule as above, but filed against the reserved `log.md`
  doc -- this must be selected by `logFindings` and must NOT leak into
  either blocking selector (`citationFindings`, `ambiguousFindings`).

`bundle-error/`: one doc (`doc.md`) with no opening `---` frontmatter
delimiter at all, no citations. Real `okf-kit` output: exactly one
`frontmatter-required` / `error` / `doc.md` finding ("Missing frontmatter
block..."), `.summary.errors: 1`, nothing else. `clean-report.json` and
`drifted-report.json` both leave `.summary.errors` at 0, so without this
fixture the `errors` selector's contribution to the blocking verdict
(the first `-gt 0` leg in ci.yml's `if [ "${errors}" -gt 0 ] || ...`
line) was never asserted at a real positive value.

Which `okf-kit` version produced these: recorded in `fixture-version.json`
(`0.29.0` as of this pin bump; matches the pin in
`.github/workflows/ci.yml` and `okf-staleness.yml` at the same time --
see `scripts/check-okf-kit-pin.js` for the check that keeps those two in
sync going forward, and `scripts/check-okf-selectors.js` for the check
that keeps `fixture-version.json` itself coupled to ci.yml's pin).
