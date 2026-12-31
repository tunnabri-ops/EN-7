'use strict';
const readline = require('node:readline');
const { validate, diffEnv, makeExample, formatEnv, gitignoreCoversEnv } = require('./env');

const TOOLS = [
  { name: 'validate_env', description: 'Validate .env text against optional .env.example text and/or a JSON schema. Secret values are masked in the result.',
    inputSchema: { type: 'object', properties: { env: { type: 'string' }, example: { type: 'string' }, schema: { type: 'object' } }, required: ['env'] } },
  { name: 'diff_env', description: 'Compare two env texts; added/removed/changed keys with masked values.',
    inputSchema: { type: 'object', properties: { a: { type: 'string' }, b: { type: 'string' } }, required: ['a', 'b'] } },
  { name: 'make_example', description: 'Turn a real env text into a shareable .env.example with values replaced by safe samples.',
    inputSchema: { type: 'object', properties: { env: { type: 'string' } }, required: ['env'] } },
  { name: 'format_env', description: 'Sort env keys alphabetically, keeping comments with their keys.',
    inputSchema: { type: 'object', properties: { env: { type: 'string' } }, required: ['env'] } },
  { name: 'check_gitignore', description: 'Check whether .gitignore text actually ignores .env.',
    inputSchema: { type: 'object', properties: { gitignore: { type: 'string' } }, required: ['gitignore'] } },
];

function callTool(name, args = {}) {
  switch (name) {
    case 'validate_env': return validate(args.env || '', { exampleText: args.example || null, schema: args.schema || null });
    case 'diff_env': return diffEnv(args.a || '', args.b || '');
    case 'make_example': return { text: makeExample(args.env || '') };
    case 'format_env': return { text: formatEnv(args.env || '') };
    case 'check_gitignore': return gitignoreCoversEnv(args.gitignore == null ? null : args.gitignore);
    default: throw new Error(`Unknown tool: ${name}`);
  }
}

function handle(message) {
  const { id, method, params } = message;
  if (method === 'initialize') {
    return { jsonrpc: '2.0', id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} },
      serverInfo: { name: 'en7', version: '1.0.0' } } };
  }
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  if (method === 'tools/call') {
    try {
      const result = callTool(params.name, params.arguments || {});
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] } };
    } catch (err) {
      return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: String(err.message || err) }] } };
    }
  }
  if (id == null) return null; // notification
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
}

function start(input = process.stdin, output = process.stdout) {
  const rl = readline.createInterface({ input });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let message;
    try { message = JSON.parse(line); } catch { return; }
    const reply = handle(message);
    if (reply) output.write(JSON.stringify(reply) + '\n');
  });
  return rl;
}

module.exports = { TOOLS, callTool, handle, start };
