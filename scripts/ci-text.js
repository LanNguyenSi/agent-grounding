'use strict';

/**
 * Text helpers shared by the CI checker scripts in this directory.
 *
 * Every value a script prints that the script did not write itself (a
 * directory or file name, a package name, a version, a heading, a lockfile
 * key, the text of an error or of a child process) can come from the
 * repository under check. A line feed in such a value followed by `::error::`
 * would start a forged GitHub workflow command at the beginning of a log
 * line. `visible()` turns a value into one visible line, and every script
 * passes each such value through it where the value is put into a message.
 * The fixed text of a message, including its intended line breaks, is not
 * escaped.
 */

const { writeSync } = require('fs');
const path = require('path');
const { inspect } = require('util');

// Control characters other than tab: C0 (CR and LF included), DEL, C1, and
// the Unicode line and paragraph separators.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\x00-\x08\x0a-\x1f\x7f-\x9f\u2028\u2029]/g;

function visibleChar(ch) {
  if (ch === '\n') return '\\n';
  if (ch === '\r') return '\\r';
  const code = ch.charCodeAt(0);
  return code < 0x80 ? `\\x${code.toString(16).padStart(2, '0')}` : `\\u${code.toString(16).padStart(4, '0')}`;
}

/**
 * Returns `value` as text on a single visible line: every control character
 * other than tab becomes an escape such as `\n`, `\r`, `\x1b` or `\u0085`,
 * and the legacy `##[` command form, which the runner reads anywhere in a
 * line, is broken up.
 */
function visible(value) {
  return String(value).replace(CONTROL_CHARS, visibleChar).replace(/##\[/g, '#\\x23[');
}

/**
 * Returns a copy of `record` in which every string field, and every item of
 * an array field, has gone through `visible()`. For a message builder that
 * interpolates many fields of one violation record: the builder reads the
 * escaped copy, the record itself stays as it is. Array items count because
 * a manifest can hold an array where a string belongs, and a template literal
 * joins it into text. Numbers, booleans and missing values are copied as they
 * are; a template literal prints any other object as `[object Object]`.
 */
function visibleFields(record) {
  const out = {};
  for (const [key, value] of Object.entries(record)) {
    if (Array.isArray(value)) out[key] = value.map(visible);
    else out[key] = typeof value === 'string' ? visible(value) : value;
  }
  return out;
}

// A failure inside the handler cannot recurse: it is guarded and falls back
// to a fixed line.
let handling = false;

function onFatal(err) {
  if (!handling) {
    handling = true;
    try {
      const script = path.basename(process.argv[1] ?? 'script');
      const text = inspect(err, { colors: false, depth: 4, breakLength: Infinity });
      writeSync(2, `${visible(`${script}: uncaught error: ${text}`)}\n`);
      process.exit(1);
    } catch {
      // fall through to the fixed line below
    }
  }
  try {
    writeSync(2, 'uncaught error (details not printable)\n');
  } catch {
    // nothing left to report to
  }
  process.exit(1);
}

/**
 * Makes an error that no branch catches end the process with exit code 1 and
 * one escaped line on stderr (stack, cause and aggregated errors included),
 * instead of Node's default report, which prints the failing source line,
 * the cause and any aggregated errors raw. A source line can be repository
 * text, for example a `package.json` that does not parse.
 *
 * A script calls this only when it runs as the main module: the scripts are
 * also loaded with `require` by their tests and by a workflow, and a handler
 * installed by a `require` would change the host process. A syntax error in
 * a script file itself is raised while Node loads the module, before this
 * handler exists, and cannot be caught here.
 */
function installFatalHandler() {
  process.on('uncaughtException', onFatal);
}

module.exports = { visible, visibleFields, installFatalHandler };
