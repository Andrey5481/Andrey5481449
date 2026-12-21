#!/usr/bin/env node
/*
 * SportWire Studio — MCP-сервер (stdio) поверх window.SW.
 *
 * Запускает SportWire Studio (exe или веб-версия в браузере с мостом — только exe), затем подключите этот сервер к любому
 * MCP-клиенту (Claude Desktop, Cursor, VS Code, OpenClaw и т.п.):
 *
 *   { "mcpServers": { "sportwire": { "command": "node", "args": ["C:\\...\\SportWire\\tools\\sportwire-mcp.js"] } } }
 *
 * Как это работает: приложение (C#-хост) раз в 200 мс читает %LOCALAPPDATA%\SportWire\mcp\inbox, выполняет запрос
 * через window.__SW_MCP(...) в открытом проекте и пишет ответ в outbox. Этот скрипт переводит stdio-MCP в такие файлы.
 * Никаких зависимостей, сеть не используется. Пока приложение закрыто, tools/list и tools/call вернут понятную ошибку.
 *
 * CLI для проверки без MCP-клиента:
 *   node tools/sportwire-mcp.js --list
 *   node tools/sportwire-mcp.js --call project_summary
 *   node tools/sportwire-mcp.js --call add_wire "{\"from\":\"X1:1\",\"to\":\"X2:1\",\"gauge\":0.75,\"color\":\"красный\"}"
 *   node tools/sportwire-mcp.js --status
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const DIR = process.env.SPORTWIRE_MCP_DIR || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'SportWire', 'mcp');
const INBOX = path.join(DIR, 'inbox');
const OUTBOX = path.join(DIR, 'outbox');
const STATUS = path.join(DIR, 'status.json');
const SERVER_INFO = { name: 'sportwire-studio', version: '1.0.0' };
let fileSeq = 0;

function log(msg) { try { process.stderr.write('[sportwire-mcp] ' + msg + '\n'); } catch (e) { } }

function ensureDirs() { try { fs.mkdirSync(INBOX, { recursive: true }); fs.mkdirSync(OUTBOX, { recursive: true }); } catch (e) { } }

function cleanupStale() {
  const now = Date.now();
  for (const d of [INBOX, OUTBOX]) {
    try {
      for (const f of fs.readdirSync(d)) {
        const p = path.join(d, f);
        try { if (now - fs.statSync(p).mtimeMs > 180000) fs.unlinkSync(p); } catch (e) { }
      }
    } catch (e) { }
  }
}

function appStatus() {
  try {
    const st = JSON.parse(fs.readFileSync(STATUS, 'utf8'));
    const age = Date.now() - Date.parse(st.updated || 0);
    return { alive: !!st.alive && age < 4000, ageMs: age, pid: st.pid || null };
  } catch (e) { return { alive: false, ageMs: null, pid: null }; }
}

/** Отправить JSON-RPC запрос в приложение через файловый мост. Возвращает ответ (объект) или null при таймауте. */
function forward(req, timeoutMs) {
  ensureDirs();
  const id = 'mcp-' + process.pid + '-' + Date.now().toString(36) + '-' + (++fileSeq) + '-' + crypto.randomBytes(3).toString('hex');
  const reqFile = path.join(INBOX, id + '.req.json');
  const tmp = reqFile + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ id: id, request: req }), 'utf8');
  fs.renameSync(tmp, reqFile);
  const resFile = path.join(OUTBOX, id + '.res.json');
  const deadline = Date.now() + (timeoutMs || 20000);
  return new Promise(function (resolve) {
    (function poll() {
      let txt = null;
      try { txt = fs.readFileSync(resFile, 'utf8'); } catch (e) { }
      if (txt != null) {
        try { fs.unlinkSync(resFile); } catch (e) { }
        try { resolve(JSON.parse(txt)); } catch (e) { resolve({ jsonrpc: '2.0', id: req && req.id != null ? req.id : null, error: { code: -32603, message: 'Повреждённый ответ приложения' } }); }
        return;
      }
      if (Date.now() > deadline) {
        try { fs.unlinkSync(reqFile); } catch (e) { }
        const st = appStatus();
        resolve({ jsonrpc: '2.0', id: req && req.id != null ? req.id : null, error: { code: -32000, message: st.alive ? ('SportWire Studio не ответил за ' + Math.round((timeoutMs || 20000) / 1000) + ' с — возможно, открыт модальный диалог или идёт перерисовка. Повторите запрос.') : 'SportWire Studio не запущен. Откройте SportWire.exe (окно «SportWire Studio v… — схемы электропроводок») и повторите запрос.' } });
        return;
      }
      setTimeout(poll, 25);
    })();
  });
}

function localInitialize(params) {
  return {
    protocolVersion: (params && params.protocolVersion) || '2024-11-05',
    capabilities: { tools: { listChanged: false } },
    serverInfo: SERVER_INFO,
    instructions: 'SportWire Studio — редактор электропроводок. Проект открыт в приложении SportWire.exe. Для чтения используйте project_summary, list_components, list_wires, list_bundles, run_checks, get_bom, get_cut_list, checklist_get, list_revisions, formboard_info, list_catalog. Для изменений — add_wire, update_wire, delete_wire, import_wire_list, set_meta, add_component, create_revision, restore_revision, checklist_toggle. Контакты задаются как «X1:3» (обозначение разъёма : контакт). Перед изменениями полезно вызвать create_revision.'
  };
}

async function handleMessage(msg) {
  if (Array.isArray(msg)) {
    const out = [];
    for (const m of msg) { const r = await handleOne(m); if (r) out.push(r); }
    return out.length ? out : null;
  }
  return handleOne(msg);
}

async function handleOne(req) {
  if (!req || typeof req !== 'object' || typeof req.method !== 'string') {
    return { jsonrpc: '2.0', id: req && req.id != null ? req.id : null, error: { code: -32600, message: 'Invalid Request' } };
  }
  const isNotification = req.id === undefined || req.id === null;
  const m = req.method;
  if (m === 'initialize') return { jsonrpc: '2.0', id: req.id, result: localInitialize(req.params) };
  if (m.indexOf('notifications/') === 0 || m === 'initialized') return null;
  if (m === 'ping') return { jsonrpc: '2.0', id: req.id, result: {} };
  if (m === 'tools/list') {
    const r = await forward({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, 6000);
    return Object.assign({ jsonrpc: '2.0', id: req.id }, r && r.error ? { error: r.error } : { result: r && r.result ? r.result : { tools: [] } });
  }
  if (m === 'tools/call') {
    const name = req.params && req.params.name;
    const r = await forward({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: name, arguments: (req.params && req.params.arguments) || {} } }, name === 'import_wire_list' || name === 'restore_revision' ? 60000 : 25000);
    return Object.assign({ jsonrpc: '2.0', id: req.id }, r && r.error ? { error: r.error } : { result: r && r.result ? r.result : { content: [{ type: 'text', text: 'Пустой ответ приложения' }], isError: true } });
  }
  if (m === 'resources/list') return { jsonrpc: '2.0', id: req.id, result: { resources: [] } };
  if (m === 'prompts/list') return { jsonrpc: '2.0', id: req.id, result: { prompts: [] } };
  if (isNotification) return null;
  return { jsonrpc: '2.0', id: req.id, error: { code: -32601, message: 'Method not found: ' + m } };
}

async function main() {
  ensureDirs();
  cleanupStale();
  const args = process.argv.slice(2);
  if (args[0] === '--list') {
    const r = await forward({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, 6000);
    if (r.error) { console.error(r.error.message); process.exit(1); }
    for (const t of (r.result.tools || [])) console.log(t.name + ' — ' + t.description);
    process.exit(0);
  }
  if (args[0] === '--status') {
    const st = appStatus();
    console.log(JSON.stringify(st, null, 2));
    try { console.log(fs.readFileSync(STATUS, 'utf8')); } catch (e) { console.log('status.json ещё не создан — приложение не запущено или мост не активен.'); }
    process.exit(st.alive ? 0 : 1);
  }
  if (args[0] === '--call') {
    const name = args[1];
    if (!name) { console.error('Использование: node sportwire-mcp.js --call <tool> [json-аргументы]'); process.exit(2); }
    let a = {};
    if (args[2]) { try { a = JSON.parse(args[2]); } catch (e) { console.error('Аргументы не JSON: ' + e.message); process.exit(2); } }
    const r = await forward({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: name, arguments: a } }, 60000);
    if (r.error) { console.error(r.error.message); process.exit(1); }
    const text = (r.result && r.result.content && r.result.content[0] && r.result.content[0].text) || JSON.stringify(r.result);
    console.log(text);
    process.exit(r.result && r.result.isError ? 1 : 0);
  }
  /* stdio MCP: newline-delimited JSON-RPC 2.0 */
  let buf = '';
  process.stdin.setEncoding('utf8');
  let chain = Promise.resolve();
  process.stdin.on('data', function (chunk) {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      chain = chain.then(async function () {
        let msg;
        try { msg = JSON.parse(line); } catch (e) {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n');
          return;
        }
        let out;
        try { out = await handleMessage(msg); } catch (e) { out = { jsonrpc: '2.0', id: msg && msg.id != null ? msg.id : null, error: { code: -32603, message: String(e && e.message || e) } }; }
        if (out !== null && out !== undefined) process.stdout.write(JSON.stringify(out) + '\n');
      });
    }
  });
  process.stdin.on('end', function () { chain.then(function () { process.exit(0); }); });
  process.stdin.on('error', function () { process.exit(0); });
}

main().catch(function (e) { log(e && e.stack || e); process.exit(1); });
