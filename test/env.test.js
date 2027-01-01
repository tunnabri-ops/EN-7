'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseEnv, validate, diffEnv, makeExample, formatEnv, gitignoreCoversEnv, mask } = require('../src/env');
const { handle, TOOLS } = require('../src/mcp');
const { createServer } = require('../src/studio');

test('parses comments, export prefix, quotes and inline comments', () => {
  const { entries } = parseEnv('# hello\nexport A=1\nB="two words"\nC=three # note\nD=\'single\'\n');
  assert.deepEqual(entries.map((e) => [e.key, e.value]), [['A', '1'], ['B', 'two words'], ['C', 'three'], ['D', 'single']]);
  assert.equal(entries[0].comment, 'hello');
});

test('parses multi-line double-quoted values', () => {
  const { entries } = parseEnv('KEY="line1\nline2"\nNEXT=ok\n');
  assert.equal(entries[0].value, 'line1\nline2');
  assert.equal(entries[1].key, 'NEXT');
});

test('reports bad lines and duplicates', () => {
  const { issues } = parseEnv('NOEQUALS\nA=1\nA=2\n1BAD=x\n');
  assert.ok(issues.some((i) => i.code === 'no-equals'));
  assert.ok(issues.some((i) => i.code === 'duplicate'));
  assert.ok(issues.some((i) => i.code === 'bad-key'));
});

test('missing and empty required keys are errors', () => {
  const r = validate('A=\n', { exampleText: 'A=1\nB=2\n' });
  assert.equal(r.ok, false);
  assert.ok(r.issues.some((i) => i.code === 'empty' && i.key === 'A'));
  assert.ok(r.issues.some((i) => i.code === 'missing' && i.key === 'B'));
});

test('optional keys may be missing', () => {
  const r = validate('A=1\n', { exampleText: 'A=1\n# type: string, optional\nB=x\n' });
  assert.equal(r.ok, true);
});

test('type checks: port, boolean, url, email, enum, json', () => {
  const example = '# type: port\nPORT=3000\n# type: boolean\nDEBUG=false\n# type: url\nSITE=https://x.com\n# type: email\nMAIL=a@b.com\n# type: enum(dev,prod)\nMODE=dev\n# type: json\nCFG={}\n';
  const bad = validate('PORT=99999\nDEBUG=maybe\nSITE=notaurl\nMAIL=nope\nMODE=stage\nCFG={bad\n', { exampleText: example });
  assert.equal(bad.issues.filter((i) => i.code === 'type').length, 6);
  const good = validate('PORT=8080\nDEBUG=true\nSITE=https://x.com\nMAIL=a@b.com\nMODE=prod\nCFG={"a":1}\n', { exampleText: example });
  assert.equal(good.ok, true);
});

test('type is inferred from the example value when no annotation exists', () => {
  const r = validate('PORT=abc\n', { exampleText: 'PORT=3000\n' });
  assert.ok(r.issues.some((i) => i.code === 'type'));
});

test('min/max and pattern annotations are enforced', () => {
  const r = validate('WORKERS=99\nREGION=xx\n', { exampleText: '# type: integer, min: 1, max: 8\nWORKERS=2\n# pattern: ^[a-z]{2}-[a-z]+-[0-9]$\nREGION=us-east-1\n' });
  assert.equal(r.issues.filter((i) => i.code === 'type').length, 2);
});

test('schema object overrides and extends the example', () => {
  const r = validate('A=1\n', { schema: { B: { type: 'string', required: true } } });
  assert.ok(r.issues.some((i) => i.code === 'missing' && i.key === 'B'));
});

test('placeholder secrets are errors, short secrets warn', () => {
  const r = validate('API_KEY=changeme\nSESSION_SECRET=short\n');
  assert.ok(r.issues.some((i) => i.code === 'placeholder'));
  assert.ok(r.issues.some((i) => i.code === 'weak-secret'));
});

test('extra keys and unresolved references warn', () => {
  const r = validate('A=1\nEXTRA=${MISSING}/x\n', { exampleText: 'A=1\n' });
  assert.ok(r.issues.some((i) => i.code === 'extra'));
  assert.ok(r.issues.some((i) => i.code === 'unresolved-ref'));
});

test('secret values are masked in reports', () => {
  const r = validate('API_KEY=sk-live-1234567890abcdef\nPLAIN=visible\n');
  const text = JSON.stringify(r);
  assert.ok(!text.includes('sk-live-1234567890abcdef'));
  assert.ok(text.includes('visible'));
  assert.equal(mask('PLAIN', 'x'.repeat(80)).length, 58);
});

test('diff reports added, removed, changed, same — masked', () => {
  const d = diffEnv('A=1\nB=2\nAPI_KEY=oldsecretvalue1\n', 'A=1\nB=3\nC=4\n');
  assert.deepEqual(d.added.map((x) => x.key), ['C']);
  assert.deepEqual(d.removed.map((x) => x.key), ['API_KEY']);
  assert.deepEqual(d.changed.map((x) => x.key), ['B']);
  assert.deepEqual(d.same, ['A']);
  assert.ok(!JSON.stringify(d).includes('oldsecretvalue1'));
});

test('makeExample strips real values but keeps keys and comments', () => {
  const out = makeExample('# the port\nPORT=8080\nAPI_KEY=sk-real-secret-value\nSITE=https://internal.example.org\n');
  assert.ok(out.includes('# the port'));
  assert.ok(out.includes('PORT=3000'));
  assert.ok(out.includes('API_KEY=replace-me'));
  assert.ok(!out.includes('sk-real-secret-value'));
  assert.ok(!out.includes('internal.example.org'));
});

test('formatEnv sorts keys and keeps comments attached', () => {
  const out = formatEnv('B=2\n# about a\nA=hello world\n');
  assert.equal(out, '# about a\nA="hello world"\nB=2\n');
});

test('gitignore coverage check', () => {
  assert.equal(gitignoreCoversEnv(null).covered, false);
  assert.equal(gitignoreCoversEnv('node_modules\n').covered, false);
  assert.equal(gitignoreCoversEnv('.env\n!.env.example\n').covered, true);
  assert.equal(gitignoreCoversEnv('.env\n!.env\n').covered, false);
  assert.equal(gitignoreCoversEnv('.env*\n!.env.example\n').exampleAllowed, true);
});

test('lowercase keys warn', () => {
  const r = validate('database_url=postgres://x\n');
  assert.ok(r.issues.some((i) => i.code === 'key-case'));
});

test('MCP lists 5 tools and validates through tools/call', () => {
  assert.equal(TOOLS.length, 5);
  const reply = handle({ jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'validate_env', arguments: { env: 'A=1\n', example: 'A=1\nB=2\n' } } });
  const result = JSON.parse(reply.result.content[0].text);
  assert.equal(result.ok, false);
});

test('studio API validates and masks over HTTP', async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = server.address().port;
    const res = await fetch(`http://127.0.0.1:${port}/api/validate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ env: 'API_KEY=sk-real-secret-value\n', example: 'API_KEY=x\nOTHER=y\n' }),
    });
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.ok(!JSON.stringify(body).includes('sk-real-secret-value'));
    const page = await fetch(`http://127.0.0.1:${port}/`);
    assert.ok((await page.text()).includes('EN-7'));
  } finally {
    server.close();
  }
});

test('a clean env passes with no issues', () => {
  const r = validate('PORT=3000\nDEBUG=false\n', { exampleText: 'PORT=3000\nDEBUG=false\n' });
  assert.equal(r.ok, true);
  assert.equal(r.issues.length, 0);
});

test('quoted values may carry a trailing comment; empty values stay empty', () => {
  const { entries, issues } = parseEnv('NAME="abc" # greeting\nEMPTY= # not set yet\nexport\tPORT=3000\n');
  assert.deepEqual(entries.map((e) => [e.key, e.value]), [['NAME', 'abc'], ['EMPTY', ''], ['PORT', '3000']]);
  assert.equal(issues.length, 0);
});

test('gitignore check accepts root-anchored env patterns', () => {
  assert.equal(gitignoreCoversEnv('/.env\n!.env.example\n').covered, true);
  assert.equal(gitignoreCoversEnv('**/.env*\n!.env.example\n').covered, true);
  assert.equal(gitignoreCoversEnv('.env.local\n').covered, false);
  assert.equal(gitignoreCoversEnv('/.env\n!/.env\n').covered, false);
});

test('a misspelled schema type warns instead of passing silently', () => {
  const r = validate('PORT=abc\n', { schema: { PORT: { type: 'prot' } } });
  assert.ok(r.issues.some((i) => i.code === 'unknown-type' && /prot/.test(i.message)));
  const ok = validate('PORT=3000\n', { schema: { PORT: { type: 'port' } } });
  assert.equal(ok.issues.length, 0);
});
