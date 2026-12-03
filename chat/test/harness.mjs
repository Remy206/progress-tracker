// Mock MCP Apps host for testing progress-chat without Claude Desktop.
// node test/harness.mjs [port]  ->  http://localhost:4477/?theme=dark
import http from 'node:http'
import { spawn } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.argv[2] || 4477)
// Two copies of the server, like Claude Desktop: lane "model" gets Claude's calls, lane "view" the card's.
const env = { ...process.env, PROGRESS_CHAT_STATE: process.env.PROGRESS_CHAT_STATE || path.join(HERE, '.mock-state.json') }
try { fs.unlinkSync(env.PROGRESS_CHAT_STATE) } catch {}
let id = 1000
const waiting = new Map()
function lane() {
  const srv = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', path.join(HERE, '..', 'server.mjs')], { stdio: ['pipe', 'pipe', 'inherit'], env })
  let buf = ''
  srv.stdout.on('data', d => {
    buf += d
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1)
      if (!line.trim()) continue
      const m = JSON.parse(line)
      waiting.get(m.id)?.(m); waiting.delete(m.id)
    }
  })
  return (method, params) => new Promise(res => { const k = id++; waiting.set(k, res); srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: k, method, params }) + '\n') })
}
const lanes = { model: lane(), view: lane() }
for (const c of Object.values(lanes)) await c('initialize', { protocolVersion: '2025-06-18', capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } }, clientInfo: { name: 'mock-host', version: '0' } })

http.createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/rpc') {
    let body = ''
    for await (const c of req) body += c
    const { method, params, lane: ln } = JSON.parse(body)
    const out = await lanes[ln === 'view' ? 'view' : 'model'](method, params)
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(out))
    return
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  res.end(fs.readFileSync(path.join(HERE, 'host.html')))
}).listen(PORT, '127.0.0.1', () => console.log(`mock host on http://localhost:${PORT}/`))
