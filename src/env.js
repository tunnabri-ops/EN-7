'use strict';

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_.]*$/;
const SECRET_KEY_RE = /(SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE|CREDENTIAL|AUTH)/i;
const PLACEHOLDERS = new Set([
  'changeme', 'change-me', 'your-key-here', 'your_key_here', 'xxx', 'xxxx',
  'todo', 'example', 'placeholder', 'replace-me', 'insert-here', 'none',
  'null', 'undefined', 'test', 'demo', 'sample', 'secret', 'password',
]);

function unquote(raw) {
  let v = raw.trim();
  // A quoted value may be followed by a comment: NAME="abc" # greeting
  const quoted = v.match(/^("[^"]*"|'[^']*')\s*(?:#.*)?$/);
  if (quoted) v = quoted[1];
  if (v.startsWith('#')) return ''; // KEY= # comment means an empty value
  if (v.length >= 2 && v[0] === '"' && v[v.length - 1] === '"') {
    return v.slice(1, -1).replace(/\\n/g, '\n').replace(/\\r/g, '\r')
      .replace(/\\t/g, '\t').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  if (v.length >= 2 && v[0] === "'" && v[v.length - 1] === "'") {
    return v.slice(1, -1);
  }
  const hash = v.indexOf(' #');
  return (hash >= 0 ? v.slice(0, hash) : v).trim();
}

function parseEnv(text) {
  const entries = [];
  const issues = [];
  const lines = String(text == null ? '' : text).split(/\r?\n/);
  let pendingComment = [];
  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    let line = lines[i].trim();
    if (!line) { pendingComment = []; continue; }
    if (line.startsWith('#')) { pendingComment.push(line.replace(/^#\s?/, '')); continue; }
    if (/^export\s+/.test(line)) line = line.replace(/^export\s+/, '');
    const eq = line.indexOf('=');
    if (eq < 0) {
      issues.push({ severity: 'error', code: 'no-equals', line: lineNo, message: `Line ${lineNo} has no "=" and is not a comment.` });
      pendingComment = [];
      continue;
    }
    const key = line.slice(0, eq).trim();
    let rawValue = line.slice(eq + 1);
    // Multi-line double-quoted value.
    if (rawValue.trim().startsWith('"') && !/^"([^"\\]|\\.)*"/.test(rawValue.trim())) {
      const parts = [rawValue];
      while (i + 1 < lines.length) {
        i++;
        parts.push(lines[i]);
        if (lines[i].trim().endsWith('"')) break;
      }
      rawValue = parts.join('\n');
    }
    if (!KEY_RE.test(key)) {
      issues.push({ severity: 'error', code: 'bad-key', line: lineNo, key, message: `Line ${lineNo}: "${key}" is not a valid variable name.` });
      pendingComment = [];
      continue;
    }
    const value = unquote(rawValue);
    const annotation = parseAnnotation(pendingComment.join(' '));
    entries.push({ key, value, line: lineNo, comment: pendingComment.join(' ').trim(), annotation });
    pendingComment = [];
  }
  const seen = new Map();
  for (const e of entries) {
    if (seen.has(e.key)) {
      issues.push({ severity: 'warning', code: 'duplicate', line: e.line, key: e.key,
        message: `${e.key} is defined again on line ${e.line} (first on line ${seen.get(e.key)}); the later value usually wins.` });
    } else seen.set(e.key, e.line);
  }
  return { entries, issues };
}

// Annotations live in the comment above a key in an example file, e.g.
//   # type: port, required, min: 1, max: 65535
//   # type: enum(dev,staging,prod)
function parseAnnotation(comment) {
  const out = {};
  if (!comment) return out;
  const type = comment.match(/type:\s*([a-z]+)(?:\(([^)]*)\))?/i);
  if (type) {
    out.type = type[1].toLowerCase();
    if (type[2]) out.values = type[2].split(',').map((s) => s.trim()).filter(Boolean);
  }
  if (/\brequired\b/i.test(comment)) out.required = true;
  if (/\boptional\b/i.test(comment)) out.required = false;
  const min = comment.match(/min:\s*(-?\d+(?:\.\d+)?)/i);
  const max = comment.match(/max:\s*(-?\d+(?:\.\d+)?)/i);
  if (min) out.min = Number(min[1]);
  if (max) out.max = Number(max[1]);
  const pattern = comment.match(/pattern:\s*(\S+)/i);
  if (pattern) out.pattern = pattern[1];
  return out;
}

function inferType(key, value) {
  if (/^(true|false|yes|no|on|off)$/i.test(value)) return 'boolean';
  if (/PORT$/i.test(key) && /^\d+$/.test(value)) return 'port';
  if (/^-?\d+$/.test(value)) return 'integer';
  if (/^-?\d+\.\d+$/.test(value)) return 'number';
  if (/^https?:\/\//i.test(value)) return 'url';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return 'email';
  if (/^[\[{]/.test(value)) {
    try { JSON.parse(value); return 'json'; } catch { return 'string'; }
  }
  return 'string';
}

function checkType(key, value, spec) {
  const problems = [];
  const type = spec.type;
  if (!type || type === 'string') {
    // still fall through to pattern/length checks below
  } else if (type === 'boolean') {
    if (!/^(true|false|yes|no|on|off|1|0)$/i.test(value)) problems.push(`${key} should be a boolean (true/false), got "${mask(key, value)}".`);
  } else if (type === 'port') {
    const n = Number(value);
    if (!/^\d+$/.test(value) || n < 1 || n > 65535) problems.push(`${key} should be a port number between 1 and 65535, got "${value}".`);
  } else if (type === 'integer') {
    if (!/^-?\d+$/.test(value)) problems.push(`${key} should be an integer, got "${value}".`);
  } else if (type === 'number') {
    if (!/^-?\d+(\.\d+)?$/.test(value)) problems.push(`${key} should be a number, got "${value}".`);
  } else if (type === 'url') {
    try { new URL(value); } catch { problems.push(`${key} should be a valid URL, got "${mask(key, value)}".`); }
  } else if (type === 'email') {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) problems.push(`${key} should be an email address.`);
  } else if (type === 'json') {
    try { JSON.parse(value); } catch { problems.push(`${key} should contain valid JSON.`); }
  } else if (type === 'enum') {
    if (spec.values && spec.values.length && !spec.values.includes(value)) {
      problems.push(`${key} should be one of ${spec.values.join(', ')}, got "${value}".`);
    }
  } else if (type === 'path') {
    if (/\s/.test(value)) problems.push(`${key} looks like a path but contains spaces; quote it or remove the spaces.`);
  }
  if (spec.min != null && /^-?\d+(\.\d+)?$/.test(value) && Number(value) < spec.min) {
    problems.push(`${key} is ${value}, below the minimum of ${spec.min}.`);
  }
  if (spec.max != null && /^-?\d+(\.\d+)?$/.test(value) && Number(value) > spec.max) {
    problems.push(`${key} is ${value}, above the maximum of ${spec.max}.`);
  }
  if (spec.pattern) {
    let re = null;
    try { re = new RegExp(spec.pattern); } catch { /* invalid pattern in schema: ignore */ }
    if (re && !re.test(value)) problems.push(`${key} does not match the required pattern ${spec.pattern}.`);
  }
  return problems;
}

function isSecretKey(key) { return SECRET_KEY_RE.test(key); }

function mask(key, value) {
  if (!value) return '(empty)';
  if (isSecretKey(key)) return value.length <= 4 ? '••••' : `${value.slice(0, 2)}••••${value.slice(-2)}`;
  return value.length > 60 ? value.slice(0, 57) + '…' : value;
}

function secretProblems(entry) {
  const problems = [];
  const { key, value } = entry;
  if (!value) return problems;
  const lower = value.toLowerCase();
  if (PLACEHOLDERS.has(lower) || /^(your|insert|replace|change)[-_ ]/.test(lower)) {
    problems.push({ severity: 'error', code: 'placeholder', key, line: entry.line,
      message: `${key} still holds a placeholder value; set a real one before deploying.` });
    return problems;
  }
  if (isSecretKey(key)) {
    if (value.length < 12) {
      problems.push({ severity: 'warning', code: 'weak-secret', key, line: entry.line,
        message: `${key} is only ${value.length} characters; secrets should be long and random.` });
    } else if (/^(.)\1+$/.test(value) || /^(0123456789|abcdefghij|qwerty)/i.test(value)) {
      problems.push({ severity: 'warning', code: 'weak-secret', key, line: entry.line,
        message: `${key} looks predictable; use a randomly generated value.` });
    }
  }
  return problems;
}

function referencesOf(value) {
  const refs = [];
  const re = /\$\{([A-Za-z_][A-Za-z0-9_.]*)\}|\$([A-Za-z_][A-Za-z0-9_.]*)/g;
  let m;
  while ((m = re.exec(value)) !== null) refs.push(m[1] || m[2]);
  return refs;
}

// Validate an env text against an example text and/or a schema object.
// Schema shape: { KEY: { type, required, values, min, max, pattern } }
function validate(envText, options = {}) {
  const env = parseEnv(envText);
  const issues = [...env.issues];
  const byKey = new Map();
  for (const e of env.entries) byKey.set(e.key, e);

  const specs = new Map();
  if (options.exampleText != null) {
    const example = parseEnv(options.exampleText);
    for (const e of example.entries) {
      const spec = { ...e.annotation };
      if (!spec.type && e.value) spec.type = inferType(e.key, e.value);
      if (spec.required == null) spec.required = true;
      specs.set(e.key, spec);
    }
  }
  if (options.schema) {
    for (const [key, spec] of Object.entries(options.schema)) {
      specs.set(key, { ...(specs.get(key) || {}), ...spec });
    }
  }

  const knownTypes = ['string', 'boolean', 'port', 'integer', 'number', 'url', 'email', 'json', 'enum', 'path'];
  for (const [key, spec] of specs) {
    if (spec.type && !knownTypes.includes(spec.type)) {
      issues.push({ severity: 'warning', code: 'unknown-type', key,
        message: `${key} declares unknown type "${spec.type}"; it will not be type-checked. Known types: ${knownTypes.join(', ')}.` });
    }
    const entry = byKey.get(key);
    if (!entry) {
      if (spec.required !== false) {
        issues.push({ severity: 'error', code: 'missing', key, message: `${key} is in the example/schema but missing from your env file.` });
      }
      continue;
    }
    if (entry.value === '') {
      if (spec.required !== false) {
        issues.push({ severity: 'error', code: 'empty', key, line: entry.line, message: `${key} is set but empty.` });
      }
      continue;
    }
    for (const message of checkType(key, entry.value, spec)) {
      issues.push({ severity: 'error', code: 'type', key, line: entry.line, message });
    }
  }

  if (specs.size) {
    for (const e of env.entries) {
      if (!specs.has(e.key)) {
        issues.push({ severity: 'warning', code: 'extra', key: e.key, line: e.line,
          message: `${e.key} is not in the example/schema; it may be a typo or an undocumented setting.` });
      }
    }
  }

  for (const e of env.entries) {
    issues.push(...secretProblems(e));
    for (const ref of referencesOf(e.value)) {
      if (ref !== e.key && !byKey.has(ref) && !specs.has(ref)) {
        issues.push({ severity: 'warning', code: 'unresolved-ref', key: e.key, line: e.line,
          message: `${e.key} references $${ref}, which is not defined in this file.` });
      }
    }
    if (e.key !== e.key.toUpperCase()) {
      issues.push({ severity: 'warning', code: 'key-case', key: e.key, line: e.line,
        message: `${e.key} is not UPPER_SNAKE_CASE; most tools expect uppercase names.` });
    }
  }

  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.length - errors;
  return {
    ok: errors === 0,
    errors, warnings,
    keys: env.entries.map((e) => ({ key: e.key, value: mask(e.key, e.value), type: inferType(e.key, e.value), line: e.line })),
    issues: issues.sort((a, b) => (a.line || 0) - (b.line || 0)),
  };
}

function diffEnv(aText, bText) {
  const a = new Map(parseEnv(aText).entries.map((e) => [e.key, e.value]));
  const b = new Map(parseEnv(bText).entries.map((e) => [e.key, e.value]));
  const added = [], removed = [], changed = [], same = [];
  for (const [key, value] of b) {
    if (!a.has(key)) added.push({ key, value: mask(key, value) });
    else if (a.get(key) !== value) changed.push({ key, from: mask(key, a.get(key)), to: mask(key, value) });
    else same.push(key);
  }
  for (const [key, value] of a) if (!b.has(key)) removed.push({ key, value: mask(key, value) });
  const byKeyName = (x, y) => x.key.localeCompare(y.key);
  return { added: added.sort(byKeyName), removed: removed.sort(byKeyName), changed: changed.sort(byKeyName), same: same.sort() };
}

// Build a shareable .env.example: keys and comments kept, real values removed.
function makeExample(envText, options = {}) {
  const { entries } = parseEnv(envText);
  const seen = new Set();
  const out = [];
  for (const e of entries) {
    if (seen.has(e.key)) continue;
    seen.add(e.key);
    if (e.comment) out.push(`# ${e.comment}`);
    let value = '';
    if (!isSecretKey(e.key) && e.value && options.keepSafeValues) value = e.value;
    else if (e.value) value = sampleFor(e.key, e.value);
    out.push(`${e.key}=${value}`);
  }
  return out.join('\n') + '\n';
}

function sampleFor(key, value) {
  const type = inferType(key, value);
  if (isSecretKey(key)) return 'replace-me';
  if (type === 'port') return '3000';
  if (type === 'boolean') return 'false';
  if (type === 'url') return 'https://example.com';
  if (type === 'email') return 'you@example.com';
  if (type === 'integer' || type === 'number') return '0';
  if (type === 'json') return '{}';
  return '';
}

// Sort keys alphabetically, keeping each key's comment with it.
function formatEnv(envText) {
  const { entries } = parseEnv(envText);
  const seen = new Map();
  for (const e of entries) seen.set(e.key, e);
  const sorted = [...seen.values()].sort((a, b) => a.key.localeCompare(b.key));
  const out = [];
  for (const e of sorted) {
    if (e.comment) out.push(`# ${e.comment}`);
    const needsQuotes = /[\s#]/.test(e.value);
    out.push(`${e.key}=${needsQuotes ? JSON.stringify(e.value) : e.value}`);
  }
  return out.join('\n') + '\n';
}

function gitignoreCoversEnv(gitignoreText) {
  if (gitignoreText == null) return { covered: false, reason: 'No .gitignore found; a committed .env leaks every secret in it.' };
  const lines = String(gitignoreText).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const negated = lines.some((l) => l === '!.env' || l === '!/.env');
  const covered = lines.some((l) => ['.env', '.env*', '*.env', '.env.*', '**/.env',
    '/.env', '/.env*', '**/.env*', '/*.env'].includes(l));
  const exampleAllowed = lines.some((l) => l === '!.env.example' || l === '!.env.sample');
  if (!covered || negated) {
    return { covered: false, reason: '.gitignore does not ignore .env; add ".env" (and keep "!.env.example" so the template stays tracked).' };
  }
  return { covered: true, exampleAllowed, reason: exampleAllowed
    ? '.env is ignored and .env.example stays tracked. Good.'
    : '.env is ignored. Consider adding "!.env.example" so the template can be committed.' };
}

module.exports = {
  parseEnv, parseAnnotation, inferType, checkType, isSecretKey, mask,
  validate, diffEnv, makeExample, formatEnv, gitignoreCoversEnv, referencesOf,
};
