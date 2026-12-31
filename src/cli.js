'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { validate, diffEnv, makeExample, formatEnv, gitignoreCoversEnv } = require('./env');

function read(file) {
  try { return fs.readFileSync(file, 'utf8'); }
  catch { return null; }
}

function printReport(report) {
  for (const issue of report.issues) {
    const mark = issue.severity === 'error' ? 'ERROR' : 'warn ';
    console.log(`${mark}  ${issue.message}`);
  }
  console.log(report.ok
    ? `OK — ${report.keys.length} keys, ${report.warnings} warning(s).`
    : `FAILED — ${report.errors} error(s), ${report.warnings} warning(s).`);
}

function main(argv) {
  const [command, ...rest] = argv;
  const json = rest.includes('--json');
  const args = rest.filter((a) => a !== '--json');

  if (!command || command === 'help' || command === '--help') {
    console.log(`EN-7 — validate .env files against .env.example before your build breaks.

Usage:
  en7 check [envFile] [exampleFile] [--json]   Validate (defaults: .env, .env.example)
  en7 diff <fileA> <fileB> [--json]            Compare two env files (values masked)
  en7 example [envFile]                        Print a safe .env.example from a real env file
  en7 format [envFile]                         Print the file sorted, comments kept with keys
  en7 doctor [dir]                             Check .gitignore covers .env, then validate
  en7 studio [port]                            Local web studio on 127.0.0.1 (default 4177)
  en7 mcp                                      MCP stdio server (5 tools)

Exit code is 1 when validation finds errors, so "en7 check" works as a CI gate.`);
    return 0;
  }

  if (command === 'check') {
    const envFile = args[0] || '.env';
    const exampleFile = args[1] || '.env.example';
    const envText = read(envFile);
    if (envText == null) { console.error(`Cannot read ${envFile}`); return 1; }
    const exampleText = read(exampleFile);
    let schema = null;
    const schemaText = read('env.schema.json');
    if (schemaText) { try { schema = JSON.parse(schemaText); } catch { console.error('env.schema.json is not valid JSON; ignoring it.'); } }
    const report = validate(envText, { exampleText, schema });
    if (json) console.log(JSON.stringify(report, null, 2)); else printReport(report);
    return report.ok ? 0 : 1;
  }

  if (command === 'diff') {
    const [a, b] = args;
    const aText = a && read(a); const bText = b && read(b);
    if (aText == null || bText == null) { console.error('Usage: en7 diff <fileA> <fileB>'); return 1; }
    const d = diffEnv(aText, bText);
    if (json) { console.log(JSON.stringify(d, null, 2)); return 0; }
    for (const x of d.added) console.log(`+ ${x.key}=${x.value}`);
    for (const x of d.removed) console.log(`- ${x.key}=${x.value}`);
    for (const x of d.changed) console.log(`~ ${x.key}: ${x.from} -> ${x.to}`);
    console.log(`${d.added.length} added, ${d.removed.length} removed, ${d.changed.length} changed, ${d.same.length} same.`);
    return 0;
  }

  if (command === 'example' || command === 'format') {
    const envText = read(args[0] || '.env');
    if (envText == null) { console.error(`Cannot read ${args[0] || '.env'}`); return 1; }
    process.stdout.write(command === 'example' ? makeExample(envText) : formatEnv(envText));
    return 0;
  }

  if (command === 'doctor') {
    const dir = args[0] || '.';
    const cover = gitignoreCoversEnv(read(path.join(dir, '.gitignore')));
    console.log(`${cover.covered ? 'OK  ' : 'ERROR'}  ${cover.reason}`);
    const envText = read(path.join(dir, '.env'));
    if (envText == null) { console.log('No .env in this directory; nothing else to check.'); return cover.covered ? 0 : 1; }
    const report = validate(envText, { exampleText: read(path.join(dir, '.env.example')) });
    printReport(report);
    return cover.covered && report.ok ? 0 : 1;
  }

  if (command === 'studio') {
    require('./studio').start(Number(args[0]) || 4177);
    return 0;
  }

  if (command === 'mcp') {
    require('./mcp').start();
    return 0;
  }

  console.error(`Unknown command: ${command}. Run "en7 help".`);
  return 1;
}

module.exports = { main };
