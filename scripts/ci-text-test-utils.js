'use strict';

/**
 * Shared helpers for the tests of the checker scripts' output escaping.
 * Used by every `check-*.test.js` and `release-exception.test.js`, so the
 * capture and the line rules exist once instead of in a dozen test files.
 * Not a test file itself (no `.test.js` suffix), not loaded by any script.
 */

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/** A repository value that, printed raw, starts a forged workflow command. */
const FORGED = '\n::error::forged';

/**
 * Runs `fn` while `console.log` and `console.error` are captured. Returns
 * `{ result, stdout, stderr }`; the captured text is what the process would
 * have written to its stdout and stderr.
 */
function captureConsole(fn) {
  const out = [];
  const err = [];
  const origLog = console.log;
  const origError = console.error;
  console.log = (...args) => out.push(args.join(' '));
  console.error = (...args) => err.push(args.join(' '));
  let result;
  try {
    result = fn();
  } finally {
    console.log = origLog;
    console.error = origError;
  }
  return { result, stdout: out.join('\n'), stderr: err.join('\n') };
}

/**
 * Asserts the safety rule for a block of output: no line starts with `::`
 * or holds a legacy `##[` command, and no control character other than a
 * line feed (the line breaks a script writes itself) and a tab is left.
 */
function assertSafeOutput(text, label = 'output') {
  for (const line of text.split('\n')) {
    assert.ok(!line.startsWith('::'), `${label}: a line starts with "::": ${JSON.stringify(line)}`);
    assert.ok(!line.includes('##['), `${label}: a line holds a raw "##[": ${JSON.stringify(line)}`);
  }
  // eslint-disable-next-line no-control-regex
  const raw = text.match(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u2028\u2029]/);
  assert.equal(raw, null, `${label}: raw control character ${JSON.stringify(raw && raw[0])} in ${JSON.stringify(text)}`);
}

/**
 * A preload module (`node --require`) that makes the process runner and the
 * output calls of the script under test fail with an error whose message
 * holds `FORGED`, to drive the uncaught-error path of a script that has no
 * natural way to throw one. Each option names what fails.
 */
function preloadSource({
  consoleThrows = false,
  stdoutWriteThrows = false,
  stderrWriteThrows = false,
  writeSyncThrows = 0,
  execFileSyncReturns = null,
  tmpdirIs = null,
} = {}) {
  return [
    `const forged = new Error(${JSON.stringify(`boom${FORGED}`)});`,
    consoleThrows ? 'console.log = () => { throw forged; }; console.error = () => { throw forged; };' : '',
    stdoutWriteThrows ? 'process.stdout.write = () => { throw forged; };' : '',
    stderrWriteThrows ? 'process.stderr.write = () => { throw forged; };' : '',
    // The first `writeSyncThrows` synchronous writes fail, as on a closed pipe.
    writeSyncThrows > 0
      ? `const fs = require('fs'); const write = fs.writeSync; let left = ${writeSyncThrows};` +
        'fs.writeSync = (...args) => { if (left-- > 0) throw forged; return write(...args); };'
      : '',
    execFileSyncReturns !== null
      ? `require('child_process').execFileSync = () => ${JSON.stringify(execFileSyncReturns)};`
      : '',
    tmpdirIs !== null ? `require('os').tmpdir = () => ${JSON.stringify(tmpdirIs)};` : '',
  ].join('\n');
}

/**
 * Runs a checker script as a real process, as CI does (`node scripts/x.js`).
 * The scripts derive their repo root from their own location, so the script
 * files are copied into `<root>/scripts/` of a temp fixture root first;
 * `setup(root)` fills the root. `rootName` lets a test put hostile text into
 * the root directory's own name; `env` is an object or a function of the root
 * path. Returns `{ status, stdout, stderr, root }`
 * (the root is removed again before returning).
 */
function runScriptInFixtureRoot(scriptNames, { setup = () => {}, rootName = 'ci-text', input, preload, env = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `${rootName}-`));
  try {
    fs.mkdirSync(path.join(root, 'scripts'));
    for (const name of [...scriptNames, 'ci-text.js']) {
      fs.copyFileSync(path.join(__dirname, name), path.join(root, 'scripts', name));
    }
    // `require('semver')` and the like resolve through the repo's node_modules.
    const repoModules = path.join(__dirname, '..', 'node_modules');
    if (fs.existsSync(repoModules)) fs.symlinkSync(repoModules, path.join(root, 'node_modules'));
    setup(root);
    const args = [];
    if (preload) {
      const preloadPath = path.join(root, 'preload.js');
      fs.writeFileSync(preloadPath, preloadSource(preload));
      args.push('--require', preloadPath);
    }
    args.push(path.join(root, 'scripts', scriptNames[0]));
    const r = spawnSync(process.execPath, args, {
      cwd: root,
      encoding: 'utf8',
      input,
      timeout: 60_000,
      env: { ...process.env, ...(typeof env === 'function' ? env(root) : env) },
    });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, root };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Asserts that `stderr` is exactly one visible line holding the escaped
 * uncaught-error report for `script`, with the forged text shown as an escape.
 */
function assertEscapedUncaughtReport(stderr, script) {
  assertSafeOutput(stderr, 'stderr');
  const lines = stderr.split('\n').filter((l) => l !== '');
  assert.equal(lines.length, 1, `expected one stderr line, got ${JSON.stringify(stderr)}`);
  assert.ok(lines[0].startsWith(`${script}: uncaught error: `), lines[0]);
  assert.ok(lines[0].includes('\\n::error::forged'), lines[0]);
}

/**
 * Writes an executable shell script `<dir>/<name>` that prints `stderrText`
 * on stderr and `stdoutText` on stdout and exits with `status`, to stand in
 * for a child process (`npm`, `tar`) on PATH. Returns the PATH value that
 * puts `dir` first.
 */
function installFakeCommand(dir, name, { stderrText = '', stdoutText = '', status = 0 }) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(`${file}.stderr`, stderrText);
  fs.writeFileSync(`${file}.stdout`, stdoutText);
  fs.writeFileSync(file, `#!/bin/sh\ncat "$0.stderr" >&2\ncat "$0.stdout"\nexit ${status}\n`, { mode: 0o755 });
  return `${dir}${path.delimiter}${process.env.PATH}`;
}

module.exports = {
  FORGED,
  installFakeCommand,
  captureConsole,
  assertSafeOutput,
  runScriptInFixtureRoot,
  assertEscapedUncaughtReport,
};
