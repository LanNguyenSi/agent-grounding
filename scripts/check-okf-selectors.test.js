/**
 * Unit tests for scripts/check-okf-selectors.js.
 *
 * `extractSelectors` tests run against in-memory fixture strings
 * (including negative controls: a workflow missing a named selector, and
 * one missing the blocking-verdict pattern). `checkFixture`/`run` tests
 * run the real `jq` binary against the three committed reports under
 * scripts/fixtures/okf-selectors/, plus disposable temp copies for
 * negative controls -- never mutating the committed fixtures or ci.yml in
 * place. Uses Node's built-in test runner (`node --test`), matching
 * check-okf-kit-pin.test.js.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  FIXTURES_DIR,
  CLEAN_REPORT,
  DRIFTED_REPORT,
  ERROR_REPORT,
  FIXTURE_VERSION_FILE,
  EXPECTED,
  extractSelectors,
  readFixtureVersion,
  extractCiPin,
  evaluateBlockingCondition,
  checkFixture,
  run,
} = require('./check-okf-selectors');
const {
  FORGED,
  captureConsole,
  assertSafeOutput,
  installFakeCommand,
  runScriptInFixtureRoot,
  assertEscapedUncaughtReport,
} = require('./ci-text-test-utils');

const ROOT_DIR = path.join(__dirname, '..');
const REAL_CI_YAML = path.join(ROOT_DIR, '.github', 'workflows', 'ci.yml');
const REAL_CI_YAML_CONTENT = fs.readFileSync(REAL_CI_YAML, 'utf8');
const { found: REAL_SELECTORS, missing: REAL_MISSING } = extractSelectors(REAL_CI_YAML_CONTENT);
const CLEAN_REPORT_PATH = path.join(ROOT_DIR, FIXTURES_DIR, CLEAN_REPORT);
const DRIFTED_REPORT_PATH = path.join(ROOT_DIR, FIXTURES_DIR, DRIFTED_REPORT);
const ERROR_REPORT_PATH = path.join(ROOT_DIR, FIXTURES_DIR, ERROR_REPORT);
const FIXTURE_VERSION_PATH = path.join(ROOT_DIR, FIXTURES_DIR, FIXTURE_VERSION_FILE);

/** Makes a fresh temp dir with a full, untouched copy of
 * scripts/fixtures/okf-selectors/*.json (all three reports plus
 * fixture-version.json) under it, mirroring FIXTURES_DIR's layout so
 * `run(tmpRoot, ciYamlPath)` finds everything it expects. Returns
 * `{ tmpRoot, fixturesDir, cleanup }`. Callers that want to mutate one
 * fixture do so on the copy, never on the committed original. */
function setupFullFixturesDir(prefix) {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const fixturesDir = path.join(tmpRoot, FIXTURES_DIR);
  fs.mkdirSync(fixturesDir, { recursive: true });
  fs.copyFileSync(CLEAN_REPORT_PATH, path.join(fixturesDir, CLEAN_REPORT));
  fs.copyFileSync(DRIFTED_REPORT_PATH, path.join(fixturesDir, DRIFTED_REPORT));
  fs.copyFileSync(ERROR_REPORT_PATH, path.join(fixturesDir, ERROR_REPORT));
  fs.copyFileSync(FIXTURE_VERSION_PATH, path.join(fixturesDir, FIXTURE_VERSION_FILE));
  return {
    tmpRoot,
    fixturesDir,
    cleanup: () => fs.rmSync(tmpRoot, { recursive: true, force: true }),
  };
}

// ── extractSelectors (pure) ──────────────────────────────────────────────

test('extractSelectors: finds all six patterns (five jq selectors plus blockingCondition) in the real ci.yml', () => {
  assert.deepEqual(REAL_MISSING, []);
  assert.equal(typeof REAL_SELECTORS.logFindings, 'string');
  assert.equal(typeof REAL_SELECTORS.citationFindings, 'string');
  assert.equal(typeof REAL_SELECTORS.ambiguousFindings, 'string');
  assert.equal(typeof REAL_SELECTORS.otherNotices, 'string');
  assert.equal(typeof REAL_SELECTORS.errors, 'string');
  assert.equal(typeof REAL_SELECTORS.blockingCondition, 'string');
  assert.match(REAL_SELECTORS.blockingCondition, /\$\{errors\}/);
  assert.match(REAL_SELECTORS.blockingCondition, /\$\{count\}/);
  assert.match(REAL_SELECTORS.blockingCondition, /\$\{ambiguousCount\}/);
});

test('extractSelectors: negative control -- a workflow missing a selector reports it by name', () => {
  const partial = [
    'logFindings=$(jq \'[\\n  .findings[]\\n]\' okf-anchor-report.json)',
    'citationFindings=$(jq \'[\\n  .findings[]\\n]\' okf-anchor-report.json)',
    // ambiguousFindings deliberately omitted
    'otherNotices=$(jq \'[\\n  .findings[]\\n]\' okf-anchor-report.json)',
    'errors=$(jq -e \'.summary.errors | numbers\' okf-anchor-report.json)',
    'if [ "${errors}" -gt 0 ] || [ "${count}" -gt 0 ] || [ "${ambiguousCount}" -gt 0 ]; then',
  ].join('\n');
  const { found, missing } = extractSelectors(partial);
  assert.deepEqual(missing, ['ambiguousFindings']);
  assert.equal(typeof found.logFindings, 'string');
  assert.equal(typeof found.blockingCondition, 'string');
});

test('extractSelectors: negative control -- content with none of the patterns reports all six missing', () => {
  const { missing } = extractSelectors('jobs:\n  x:\n    steps:\n      - run: echo hi\n');
  assert.deepEqual(missing.sort(), [
    'ambiguousFindings',
    'blockingCondition',
    'citationFindings',
    'errors',
    'logFindings',
    'otherNotices',
  ]);
});

test('extractSelectors: F3 negative control -- the ambiguousCount leg dropped from the blocking line is reported missing', () => {
  const withoutAmbiguousLeg = REAL_CI_YAML_CONTENT.replace(
    'if [ "${errors}" -gt 0 ] || [ "${count}" -gt 0 ] || [ "${ambiguousCount}" -gt 0 ]; then',
    'if [ "${errors}" -gt 0 ] || [ "${count}" -gt 0 ]; then',
  );
  assert.notEqual(withoutAmbiguousLeg, REAL_CI_YAML_CONTENT, 'the blocking line must actually be present to mutate');
  const { missing } = extractSelectors(withoutAmbiguousLeg);
  assert.deepEqual(missing, ['blockingCondition']);
});

// ── evaluateBlockingCondition (pure) ─────────────────────────────────────

test('evaluateBlockingCondition: true iff any of the three legs is > 0', () => {
  assert.equal(evaluateBlockingCondition({ errors: 0, count: 0, ambiguousCount: 0 }), false);
  assert.equal(evaluateBlockingCondition({ errors: 1, count: 0, ambiguousCount: 0 }), true);
  assert.equal(evaluateBlockingCondition({ errors: 0, count: 1, ambiguousCount: 0 }), true);
  assert.equal(evaluateBlockingCondition({ errors: 0, count: 0, ambiguousCount: 1 }), true);
});

// ── readFixtureVersion / extractCiPin (pure) ─────────────────────────────

test('readFixtureVersion: the real fixture-version.json has a non-empty okfKitVersion', () => {
  const result = readFixtureVersion(ROOT_DIR);
  assert.equal(result.ok, true);
  assert.equal(typeof result.version, 'string');
  assert.notEqual(result.version, '');
});

test('extractCiPin: the real ci.yml has exactly one okf-kit pin, matching the fixture version', () => {
  const pin = extractCiPin(REAL_CI_YAML_CONTENT);
  assert.equal(pin.ok, true);
  const fixtureVersion = readFixtureVersion(ROOT_DIR);
  assert.equal(pin.version, fixtureVersion.version);
});

// ── checkFixture against the real committed fixtures ────────────────────

test('checkFixture: real ci.yml selectors against clean-report.json produce zero violations', () => {
  const violations = checkFixture(REAL_SELECTORS, CLEAN_REPORT_PATH, EXPECTED[CLEAN_REPORT], CLEAN_REPORT);
  assert.deepEqual(violations, []);
});

test('checkFixture: real ci.yml selectors against drifted-report.json produce zero violations (each selector selects exactly the expected finding(s))', () => {
  const violations = checkFixture(REAL_SELECTORS, DRIFTED_REPORT_PATH, EXPECTED[DRIFTED_REPORT], DRIFTED_REPORT);
  assert.deepEqual(violations, []);
});

test('checkFixture: real ci.yml selectors against error-report.json produce zero violations and the errors leg alone blocks', () => {
  const violations = checkFixture(REAL_SELECTORS, ERROR_REPORT_PATH, EXPECTED[ERROR_REPORT], ERROR_REPORT);
  assert.deepEqual(violations, []);
  assert.ok(EXPECTED[ERROR_REPORT].errors > 0, 'this fixture must exercise the errors-leg at a real positive value');
  const wouldBlock = evaluateBlockingCondition({
    errors: EXPECTED[ERROR_REPORT].errors,
    count: EXPECTED[ERROR_REPORT].citationFindings.length,
    ambiguousCount: EXPECTED[ERROR_REPORT].ambiguousFindings.length,
  });
  assert.equal(wouldBlock, true, 'error-report.json must make the guard block on the errors leg alone');
});

test('drifted-report.json: contains exactly one sources-fresh notice (regeneration regression guard)', () => {
  // Guards against a future in-place regeneration silently losing this
  // notice: it only reproduces when the fixture's declared `sources:`
  // file is untracked by git AT THE MOMENT the report is generated (see
  // scripts/fixtures/okf-selectors/README.md's Regenerating section). A
  // regeneration run after the source file has already been committed
  // produces a report with zero sources-fresh notices instead, and this
  // assertion is what turns that into a loud test failure rather than a
  // silently stale fixture.
  const drifted = JSON.parse(fs.readFileSync(DRIFTED_REPORT_PATH, 'utf8'));
  const sourcesFreshNotices = drifted.findings.filter(
    (f) => f.ruleId === 'sources-fresh' && f.severity === 'notice',
  );
  assert.equal(
    sourcesFreshNotices.length,
    1,
    'drifted-report.json must carry exactly one sources-fresh notice',
  );
});

// ── run() (CLI core, exit code) ──────────────────────────────────────────

test('run(): the real repo (rootDir=ROOT_DIR, real ci.yml) exits 0', () => {
  assert.equal(run(ROOT_DIR), 0);
});

test('run(): a nonexistent ci.yml path exits 1 without throwing', () => {
  const bogus = path.join(os.tmpdir(), 'check-okf-selectors-does-not-exist-ci.yml');
  assert.equal(run(ROOT_DIR, bogus), 1);
});

test('run(): AC3 negative control -- a one-character typo in citationFindings\' severity selector against a TEMP copy of ci.yml exits 1, and the committed ci.yml is untouched', () => {
  const before = fs.readFileSync(REAL_CI_YAML, 'utf8');
  const mutated = before.replace(
    '.ruleId == "citations-resolve" and .severity == "warning" and .file != "log.md"',
    '.ruleId == "citations-resolve" and .severity == "warnin" and .file != "log.md"',
  );
  assert.notEqual(mutated, before, 'the citationFindings selector text must actually be present to mutate');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'check-okf-selectors-mutant-'));
  try {
    const tmpCiYaml = path.join(tmpRoot, 'ci.yml');
    fs.writeFileSync(tmpCiYaml, mutated);

    assert.equal(run(ROOT_DIR, tmpCiYaml), 1);

    // The mutation probe must never touch the real, committed ci.yml.
    assert.equal(fs.readFileSync(REAL_CI_YAML, 'utf8'), before);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('run(): a citationFindings selector that has been widened to match log.md too is caught (the log-md-leaked check)', () => {
  const before = fs.readFileSync(REAL_CI_YAML, 'utf8');
  const mutated = before.replace(
    '.ruleId == "citations-resolve" and .severity == "warning" and .file != "log.md"',
    '.ruleId == "citations-resolve" and .severity == "warning"',
  );
  assert.notEqual(mutated, before);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'check-okf-selectors-widen-'));
  try {
    const tmpCiYaml = path.join(tmpRoot, 'ci.yml');
    fs.writeFileSync(tmpCiYaml, mutated);
    assert.equal(run(ROOT_DIR, tmpCiYaml), 1);
    assert.equal(fs.readFileSync(REAL_CI_YAML, 'utf8'), before);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('run(): F3 negative control -- the ambiguousCount leg dropped from the blocking line, run against a TEMP copy of ci.yml, exits 1 naming the missing blockingCondition pattern', () => {
  const before = fs.readFileSync(REAL_CI_YAML, 'utf8');
  const mutated = before.replace(
    'if [ "${errors}" -gt 0 ] || [ "${count}" -gt 0 ] || [ "${ambiguousCount}" -gt 0 ]; then',
    'if [ "${errors}" -gt 0 ] || [ "${count}" -gt 0 ]; then',
  );
  assert.notEqual(mutated, before, 'the blocking line must actually be present to mutate');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'check-okf-selectors-blocking-leg-'));
  try {
    const tmpCiYaml = path.join(tmpRoot, 'ci.yml');
    fs.writeFileSync(tmpCiYaml, mutated);
    assert.equal(run(ROOT_DIR, tmpCiYaml), 1);
    assert.equal(fs.readFileSync(REAL_CI_YAML, 'utf8'), before);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('run(): M1 negative control -- a ci.yml copy pinning okf-kit@0.29.1 (fixtures unchanged, still 0.29.0) exits 1 on the version mismatch', () => {
  const before = fs.readFileSync(REAL_CI_YAML, 'utf8');
  const mutated = before.replace('npm install -g okf-kit@0.29.0', 'npm install -g okf-kit@0.29.1');
  assert.notEqual(mutated, before, 'the okf-kit pin must actually be present to mutate');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'check-okf-selectors-pin-bump-'));
  try {
    const tmpCiYaml = path.join(tmpRoot, 'ci.yml');
    fs.writeFileSync(tmpCiYaml, mutated);
    assert.equal(run(ROOT_DIR, tmpCiYaml), 1);
    assert.equal(fs.readFileSync(REAL_CI_YAML, 'utf8'), before);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('run(): a drifted-report.json with the anchor-required finding\'s ruleId renamed exits 1 (citationFindings under-selects)', () => {
  const drifted = JSON.parse(fs.readFileSync(DRIFTED_REPORT_PATH, 'utf8'));
  const target = drifted.findings.find((f) => f.message.includes('[anchor-required]'));
  assert.ok(target, 'fixture must still contain an [anchor-required] finding to mutate');
  target.ruleId = 'rule_id_renamed_by_okf_kit';

  const { tmpRoot, fixturesDir, cleanup } = setupFullFixturesDir('check-okf-selectors-fixture-mutant-');
  try {
    fs.writeFileSync(path.join(fixturesDir, DRIFTED_REPORT), JSON.stringify(drifted, null, 2));
    assert.equal(run(tmpRoot, REAL_CI_YAML), 1);
  } finally {
    cleanup();
  }
});

test('run(): field-rename probe -- "severity" renamed to "level" in drifted-report.json exits 1', () => {
  const before = fs.readFileSync(DRIFTED_REPORT_PATH, 'utf8');
  const renamed = before.replace(/"severity":/g, '"level":');
  assert.notEqual(renamed, before);

  const { tmpRoot, fixturesDir, cleanup } = setupFullFixturesDir('check-okf-selectors-severity-rename-');
  try {
    fs.writeFileSync(path.join(fixturesDir, DRIFTED_REPORT), renamed);
    assert.equal(run(tmpRoot, REAL_CI_YAML), 1);
  } finally {
    cleanup();
  }
});

test('run(): field-rename probe -- "file" renamed to "path" in drifted-report.json exits 1', () => {
  const before = fs.readFileSync(DRIFTED_REPORT_PATH, 'utf8');
  const renamed = before.replace(/"file":/g, '"path":');
  assert.notEqual(renamed, before);

  const { tmpRoot, fixturesDir, cleanup } = setupFullFixturesDir('check-okf-selectors-file-rename-');
  try {
    fs.writeFileSync(path.join(fixturesDir, DRIFTED_REPORT), renamed);
    assert.equal(run(tmpRoot, REAL_CI_YAML), 1);
  } finally {
    cleanup();
  }
});

test('run(): message-suffix probe -- "[anchor-required]" changed to "(anchor-required)" in drifted-report.json exits 1', () => {
  const before = fs.readFileSync(DRIFTED_REPORT_PATH, 'utf8');
  const changed = before.replace('[anchor-required]', '(anchor-required)');
  assert.notEqual(changed, before);

  const { tmpRoot, fixturesDir, cleanup } = setupFullFixturesDir('check-okf-selectors-suffix-change-');
  try {
    fs.writeFileSync(path.join(fixturesDir, DRIFTED_REPORT), changed);
    assert.equal(run(tmpRoot, REAL_CI_YAML), 1);
  } finally {
    cleanup();
  }
});

// ── fail-closed paths ─────────────────────────────────────────────────────

test('run(): fail-closed -- malformed (non-JSON) fixture file exits 1', () => {
  const { tmpRoot, fixturesDir, cleanup } = setupFullFixturesDir('check-okf-selectors-malformed-json-');
  try {
    fs.writeFileSync(path.join(fixturesDir, CLEAN_REPORT), '{ this is not valid json');
    assert.equal(run(tmpRoot, REAL_CI_YAML), 1);
  } finally {
    cleanup();
  }
});

test('run(): fail-closed -- non-numeric .summary.errors exits 1', () => {
  const clean = JSON.parse(fs.readFileSync(CLEAN_REPORT_PATH, 'utf8'));
  clean.summary.errors = 'zero';

  const { tmpRoot, fixturesDir, cleanup } = setupFullFixturesDir('check-okf-selectors-nonnumeric-errors-');
  try {
    fs.writeFileSync(path.join(fixturesDir, CLEAN_REPORT), JSON.stringify(clean, null, 2));
    assert.equal(run(tmpRoot, REAL_CI_YAML), 1);
  } finally {
    cleanup();
  }
});

test('run(): fail-closed -- jq missing from PATH throws (never falls back to a reimplementation)', () => {
  const scriptPath = path.join(__dirname, 'check-okf-selectors.js');
  const nodeDir = path.dirname(process.execPath);
  const result = spawnSync(process.execPath, [scriptPath], {
    cwd: ROOT_DIR,
    env: { PATH: nodeDir },
    encoding: 'utf8',
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /requires the real `jq` binary on PATH/);
});

// ── FIXTURE_OKF_KIT_VERSION coupling (F2) fail-closed paths ──────────────

test('run(): fail-closed -- missing fixture-version.json exits 1', () => {
  const { tmpRoot, fixturesDir, cleanup } = setupFullFixturesDir('check-okf-selectors-missing-version-');
  try {
    fs.rmSync(path.join(fixturesDir, FIXTURE_VERSION_FILE));
    assert.equal(run(tmpRoot, REAL_CI_YAML), 1);
  } finally {
    cleanup();
  }
});

test('run(): fail-closed -- fixture-version.json with a blank okfKitVersion exits 1', () => {
  const { tmpRoot, fixturesDir, cleanup } = setupFullFixturesDir('check-okf-selectors-blank-version-');
  try {
    fs.writeFileSync(path.join(fixturesDir, FIXTURE_VERSION_FILE), JSON.stringify({ okfKitVersion: '' }));
    assert.equal(run(tmpRoot, REAL_CI_YAML), 1);
  } finally {
    cleanup();
  }
});

// ── escaping of repository text in the output ──────────────────────────────

test('run(): a ci.yml path that cannot be read, with a line feed in its name, shows as an escape', () => {
  const bogus = path.join(os.tmpdir(), `check-okf-selectors-missing${FORGED}-ci.yml`);
  const { result, stderr } = captureConsole(() => run(ROOT_DIR, bogus));
  assert.equal(result, 1);
  assertSafeOutput(stderr);
  assert.ok(stderr.includes('could not read '), stderr);
  assert.ok(stderr.includes('check-okf-selectors-missing\\n::error::forged-ci.yml (ENOENT)'), stderr);
});

const HOSTILE_FIXTURE_CASES = [
  {
    label: 'a fixture version that differs from the ci.yml pin',
    mutate: ({ fixturesDir }) =>
      fs.writeFileSync(path.join(fixturesDir, FIXTURE_VERSION_FILE), JSON.stringify({ okfKitVersion: `0.0.1${FORGED}` })),
    shown: 'were generated with okf-kit@0.0.1\\n::error::forged, but',
  },
  {
    label: 'a fixture-version.json that does not parse (the JSON.parse excerpt holds the file text)',
    mutate: ({ fixturesDir }) =>
      fs.writeFileSync(path.join(fixturesDir, FIXTURE_VERSION_FILE), `{ "okfKitVersion": bad${FORGED} }`),
    // V8 quotes a window of the file text around the bad token.
    shown: 'bad\\n::erro',
  },
  {
    label: 'a missing report fixture in a root whose name holds a line feed',
    rootPrefix: `check-okf-selectors-root${FORGED}-`,
    mutate: ({ fixturesDir }) => fs.rmSync(path.join(fixturesDir, CLEAN_REPORT)),
    shown: 'fixture not found at ',
    shownRoot: 'check-okf-selectors-root\\n::error::forged-',
  },
];

for (const { label, mutate, shown, shownRoot, rootPrefix } of HOSTILE_FIXTURE_CASES) {
  test(`run(): ${label} shows as an escape and forges no line`, () => {
    const fixtures = setupFullFixturesDir(rootPrefix ?? 'check-okf-selectors-hostile-');
    try {
      mutate(fixtures);
      const { result, stderr } = captureConsole(() => run(fixtures.tmpRoot, REAL_CI_YAML));
      assert.equal(result, 1);
      assertSafeOutput(stderr);
      assert.ok(stderr.includes(shown), stderr);
      if (shownRoot) assert.ok(stderr.includes(shownRoot), stderr);
    } finally {
      fixtures.cleanup();
    }
  });
}

test('run(): a ci.yml read that fails with an error that has no code shows the whole error as an escape', () => {
  const origRead = fs.readFileSync;
  try {
    fs.readFileSync = () => {
      throw new Error(`read failed${FORGED}`);
    };
    const { result, stderr } = captureConsole(() => run(ROOT_DIR));
    assert.equal(result, 1);
    assertSafeOutput(stderr);
    assert.ok(stderr.includes('(Error: read failed\\n::error::forged).'), stderr);
  } finally {
    fs.readFileSync = origRead;
  }
});

test('run(): a ci.yml path with a line feed in its name shows as an escape when its patterns are missing and when its pin differs from the fixtures', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `check-okf-selectors-ci${FORGED}-`));
  const fixtures = setupFullFixturesDir('check-okf-selectors-hostile-ci-');
  try {
    const hostileCi = path.join(dir, 'ci.yml');
    fs.writeFileSync(hostileCi, 'name: nothing here\n');
    const missing = captureConsole(() => run(fixtures.tmpRoot, hostileCi));
    assert.equal(missing.result, 1);
    assertSafeOutput(missing.stderr);
    assert.ok(missing.stderr.includes('check-okf-selectors-ci\\n::error::forged-'), missing.stderr);
    assert.ok(missing.stderr.includes('could not extract '), missing.stderr);

    // The real ci.yml with a pin the fixtures were not generated with.
    fs.writeFileSync(hostileCi, REAL_CI_YAML_CONTENT.replace(/okf-kit@\d+\.\d+\.\d+/, 'okf-kit@0.0.1'));
    const mismatch = captureConsole(() => run(fixtures.tmpRoot, hostileCi));
    assert.equal(mismatch.result, 1);
    assertSafeOutput(mismatch.stderr);
    assert.ok(mismatch.stderr.includes('but '), mismatch.stderr);
    assert.ok(mismatch.stderr.includes('check-okf-selectors-ci\\n::error::forged-'), mismatch.stderr);
    assert.ok(mismatch.stderr.includes(' pins okf-kit@0.0.1'), mismatch.stderr);
  } finally {
    fixtures.cleanup();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('run(): the stderr of a failing jq shows as an escape inside the violation line', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-okf-selectors-fake-jq-'));
  const origPath = process.env.PATH;
  const fixtures = setupFullFixturesDir('check-okf-selectors-fake-jq-root-');
  try {
    process.env.PATH = installFakeCommand(dir, 'jq', { stderrText: `jq: error${FORGED}\n`, status: 3 });
    const { result, stderr } = captureConsole(() => run(fixtures.tmpRoot, REAL_CI_YAML));
    assert.equal(result, 1);
    assertSafeOutput(stderr);
    assert.ok(stderr.includes('jq exited 3: jq: error\\n::error::forged'), stderr);
  } finally {
    process.env.PATH = origPath;
    fixtures.cleanup();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI: an error no branch catches ends the run with exit 1 and one escaped line', () => {
  const r = runScriptInFixtureRoot(['check-okf-selectors.js', 'check-okf-kit-pin.js'], {
    preload: { consoleThrows: true },
  });
  assert.equal(r.status, 1);
  assertEscapedUncaughtReport(r.stderr, 'check-okf-selectors.js');
});

// ── Citation guard prints no raw finding text ────────────────────────────

/** Returns the `run:` script of the "Citation guard" step, dedented. Plain
 * line scan over ci.yml (this repo avoids a YAML dependency in checks that
 * run before `npm ci`). */
function extractCitationGuardScript(content) {
  const lines = content.split('\n');
  const start = lines.findIndex((l) => l.trim() === '- name: Citation guard');
  assert.notEqual(start, -1, 'ci.yml has no "Citation guard" step');
  const runAt = lines.findIndex((l, i) => i > start && l.trim() === 'run: |');
  const body = [];
  for (let i = runAt + 1; i < lines.length && !/^ {6}- name:/.test(lines[i]); i += 1) {
    body.push(lines[i].replace(/^ {10}/, ''));
  }
  return body.join('\n');
}

const REPLAY_TIMEOUT_MS = 30000;

/** Replays the real step under `bash --noprofile --norc -eo pipefail` with a
 * stub `okf-kit` that prints `reportText` and exits `okfExit`. */
function replayCitationGuard(reportText, okfExit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-okf-selectors-guard-'));
  try {
    const binDir = path.join(dir, 'bin');
    fs.mkdirSync(binDir);
    fs.writeFileSync(path.join(dir, 'report.txt'), reportText);
    fs.writeFileSync(
      path.join(binDir, 'okf-kit'),
      `#!/bin/sh\ncat "${path.join(dir, 'report.txt')}"\nexit ${okfExit}\n`,
      { mode: 0o755 },
    );
    fs.writeFileSync(path.join(dir, 'summary.md'), '');
    const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', extractCitationGuardScript(REAL_CI_YAML_CONTENT)], {
      cwd: dir,
      env: {
        PATH: `${binDir}${path.delimiter}${process.env.PATH}`,
        BUNDLE_PATH: 'docs/okf',
        GITHUB_STEP_SUMMARY: path.join(dir, 'summary.md'),
      },
      encoding: 'utf8',
      timeout: REPLAY_TIMEOUT_MS,
      killSignal: 'SIGKILL',
      detached: true,
    });
    // Own process group (detached): end whatever the step left behind. A
    // failed spawn reports pid 0, and kill(0) would hit this process's group.
    if (result.pid > 0) {
      try {
        process.kill(-result.pid, 'SIGKILL');
      } catch {
        // group already gone
      }
    }
    assert.ok(!result.error, `Citation guard replay failed to finish within ${REPLAY_TIMEOUT_MS} ms: ${result.error && result.error.message}`);
    return { status: result.status, stdout: result.stdout, summary: fs.readFileSync(path.join(dir, 'summary.md'), 'utf8') };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const FENCE = '`'.repeat(3);
const HOSTILE_FILE = 'evil\r\u0085\u202e%0A::error::pwned.md';
const HOSTILE_MESSAGE = `m\r\u0085\u007f\u061c\u2028\u2029\u2066%0A::error::injected ${FENCE}\n## fake`;
// The same two strings as the step must print them: `san` for the summary,
// `ann` (which also turns `%` into %25) for annotations.
const SAN_FILE = 'evil\\x0d\\x85\\u202e%0A::error::pwned.md';
const SAN_MESSAGE = 'm\\x0d\\x85\\x7f\\u061c\\u2028\\u2029\\u2066%0A::error::injected \\x60\\x60\\x60\\x0a## fake';
const ANN_FILE = SAN_FILE.replace('%0A', '%250A');
const ANN_MESSAGE = SAN_MESSAGE.replace('%0A', '%250A');

/** The `san_defs` heredoc block (from its `san_defs=$(cat <<'JQ'` line to the
 * closing `)`), dedented, or a loud failure when it is not there. */
function extractSanDefs(content, label) {
  const lines = content.split('\n');
  const start = lines.findIndex((l) => l.trim() === "san_defs=$(cat <<'JQ'");
  assert.notEqual(start, -1, `${label}: no san_defs block found`);
  const end = lines.findIndex((l, i) => i > start && l.trim() === ')');
  assert.notEqual(end, -1, `${label}: san_defs block is not closed`);
  const indent = lines[start].match(/^ */)[0].length;
  return lines.slice(start, end + 1).map((l) => l.slice(indent)).join('\n');
}

test('Citation guard: the san/ann definitions equal the ones in okf-staleness.yml', () => {
  const staleness = fs.readFileSync(path.join(ROOT_DIR, '.github', 'workflows', 'okf-staleness.yml'), 'utf8');
  const ours = extractSanDefs(REAL_CI_YAML_CONTENT, 'ci.yml');
  assert.ok(ours.includes('def san: conv(false);') && ours.includes('def ann: conv(true);'));
  assert.equal(ours, extractSanDefs(staleness, 'okf-staleness.yml'));
});

test('Citation guard: hostile file name and message start no log line, no workflow command and do not end the fence', () => {
  const report = {
    findings: [
      { ruleId: 'citations-resolve', severity: 'warning', file: HOSTILE_FILE, message: HOSTILE_MESSAGE },
      { ruleId: 'citations-resolve', severity: 'notice', file: HOSTILE_FILE, message: `[unresolved-ambiguous] ${HOSTILE_MESSAGE}` },
      { ruleId: 'citations-resolve', severity: 'warning\n::error::sev', file: 'log.md', message: HOSTILE_MESSAGE },
      { ruleId: 'sources-fresh\n::error::rule', severity: 'notice', file: HOSTILE_FILE, message: HOSTILE_MESSAGE },
    ],
    summary: { errors: 0, warnings: 2, notices: 2 },
  };
  const { status, stdout, summary } = replayCitationGuard(JSON.stringify(report), 1);
  assert.equal(status, 1);
  // The whole log is exactly the two annotations, in `ann` form.
  assert.equal(
    stdout,
    `::error title=OKF citation drift::${ANN_FILE}: ${ANN_MESSAGE}\n` +
      `::error title=OKF citation not evaluated::${ANN_FILE}: [unresolved-ambiguous] ${ANN_MESSAGE}\n`,
  );
  const summaryLines = summary.split('\n');
  assert.equal(summaryLines.filter((l) => l.startsWith('::') || l.startsWith('## fake')).length, 0);
  // Every finding is one `san` line inside its fence; exactly the eight
  // opening and closing fences are lines of their own.
  assert.ok(summary.includes(`${SAN_FILE}: ${SAN_MESSAGE}\n`));
  assert.ok(summary.includes(`${SAN_FILE}: [unresolved-ambiguous] ${SAN_MESSAGE}\n`));
  assert.ok(summary.includes(`warning\\x0a::error::sev [citations-resolve]: ${SAN_MESSAGE}\n`));
  assert.ok(summary.includes(`${SAN_FILE} [sources-fresh\\x0a::error::rule]: ${SAN_MESSAGE}\n`));
  assert.equal(summaryLines.filter((l) => l.includes(FENCE)).every((l) => l === FENCE), true);
  assert.equal(summaryLines.filter((l) => l === FENCE).length, 8);
  assert.equal(/[\r\u0085\u007f\u061c\u2028\u2029\u202e\u2066]/.test(stdout + summary), false);
});

test('Citation guard: a tool error prints the report as the data of one annotation, never as plain log text', () => {
  const { status, stdout } = replayCitationGuard(`::error::boom\n##[stop-commands]x\n${FENCE}\nnot json %0A`, 2);
  assert.equal(status, 2);
  assert.equal(
    stdout,
    '::error title=OKF citation guard::okf-kit check exited 2 (tool/usage error, not bundle findings)\n' +
      '::error title=OKF citation guard::okf-kit output: ::error::boom\\x0a##[stop-commands]x\\x0a\\x60\\x60\\x60\\x0anot json %250A\n',
  );
});
