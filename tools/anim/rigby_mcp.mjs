// Calls one tool of the Rigby2D MCP server from the command line (no AI client needed).
//
//   node tools/anim/rigby_mcp.mjs <tool> '<json arguments>'
//   node tools/anim/rigby_mcp.mjs validate_project '{"path":"assets/animals/rigby/cat/cat.json"}'
//
// RIGBY2D_SRC points at a Rigby2D checkout (default D:/Develop/Tools/rigby2d-src); the server
// may only touch files under the current folder.
import { spawn } from 'node:child_process';
import path from 'node:path';

const [tool, argJson = '{}'] = process.argv.slice(2);
if (!tool) {
  console.error('usage: node tools/anim/rigby_mcp.mjs <tool> \'<json arguments>\'');
  process.exit(2);
}
const src = process.env.RIGBY2D_SRC || 'D:/Develop/Tools/rigby2d-src';
const server = spawn(process.execPath, [path.join(src, 'src/mcp/server.js'), '--root', process.cwd()],
  { stdio: ['pipe', 'pipe', 'inherit'] });

let buffer = '';
const waiting = new Map();
server.stdout.on('data', (chunk) => {
  buffer += chunk;
  let nl;
  while ((nl = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.id !== undefined && waiting.has(msg.id)) {
      waiting.get(msg.id)(msg);
      waiting.delete(msg.id);
    }
  }
});

let nextId = 1;
function request(method, params) {
  const id = nextId++;
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  return new Promise((resolve) => waiting.set(id, resolve));
}

await request('initialize', {
  protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'g04-cli', version: '1' },
});
server.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
const reply = await request('tools/call', { name: tool, arguments: JSON.parse(argJson) });
server.kill();
if (reply.error) {
  console.error(JSON.stringify(reply.error, null, 1));
  process.exit(1);
}
const result = reply.result;
const text = (result.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
console.log(text);
process.exit(result.isError ? 1 : 0);
