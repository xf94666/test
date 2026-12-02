// QuizBook 服务端：单进程、零运行时依赖（docx 解析自己实现）
// 用法：node server/server.js  （默认 8730，监听 0.0.0.0）
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { docxToLines } from './lib/docx.js';
import { parseExam } from './lib/exam.js';
import { ensureDir, writeBank, listBanks, readBank, appendAttempts, stats } from './lib/store.js';
import { listFiles, getFile, saveUpload, updateFile, deleteFile, restoreFile, purgeFile, categories, readRaw, saveMarked, readMarked, canRead, canWrite } from './lib/files.js';
import { accountStatus, authenticate, getInviteCode, login, register } from './lib/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, 'web');
const DATA = process.env.QUIZBOOK_DATA ? path.resolve(process.env.QUIZBOOK_DATA) : path.join(ROOT, 'data');
const PORT = Number(process.env.QUIZBOOK_PORT || 8730);
const MAX_BODY = 40 * 1024 * 1024;
const AUTH_WINDOW = 10 * 60 * 1000;
const AUTH_MAX_FAILS = 15;
const authFails = new Map();

function authIp(req) {
  return String(req.socket.remoteAddress || 'unknown');
}

function authBlocked(req) {
  const rec = authFails.get(authIp(req));
  if (!rec) return false;
  if (rec.reset < Date.now()) { authFails.delete(authIp(req)); return false; }
  return rec.count >= AUTH_MAX_FAILS;
}

function noteAuthFail(req) {
  const ip = authIp(req);
  const now = Date.now();
  const rec = authFails.get(ip);
  if (!rec || rec.reset < now) authFails.set(ip, { count: 1, reset: now + AUTH_WINDOW });
  else rec.count += 1;
}

function noteAuthOk(req) {
  authFails.delete(authIp(req));
}

ensureDir(DATA);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
};

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, {
    'Content-Type': type,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

const json = (res, code, obj) => send(res, code, JSON.stringify(obj));

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function api(req, res, pathname, query) {
  if (req.method === 'OPTIONS') return send(res, 204, '');
  const override = String(req.headers['x-http-method-override'] || '').toUpperCase();
  if (['PATCH', 'DELETE', 'PUT'].includes(override)) req.method = override;

  if (pathname === '/api/v1/auth/status' && req.method === 'GET') {
    return json(res, 200, { ok: true, ...accountStatus(DATA) });
  }

  if (pathname === '/api/v1/auth/register' && req.method === 'POST') {
    if (authBlocked(req)) return json(res, 429, { ok: false, error: '尝试次数太多，请 10 分钟后再试' });
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return json(res, 400, { ok: false, error: 'bad json' }); }
    try {
      const r = register(DATA, body || {});
      noteAuthOk(req);
      return json(res, 200, { ok: true, ...r });
    }
    catch (e) { noteAuthFail(req); return json(res, e.status || 400, { ok: false, error: String(e.message || e) }); }
  }

  if (pathname === '/api/v1/auth/login' && req.method === 'POST') {
    if (authBlocked(req)) return json(res, 429, { ok: false, error: '尝试次数太多，请 10 分钟后再试' });
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return json(res, 400, { ok: false, error: 'bad json' }); }
    try {
      const r = login(DATA, body || {});
      noteAuthOk(req);
      return json(res, 200, { ok: true, ...r });
    }
    catch (e) { noteAuthFail(req); return json(res, e.status || 401, { ok: false, error: String(e.message || e) }); }
  }

  const authToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '') || query.get('token') || '';
  const user = authenticate(DATA, authToken);
  if (!user) return json(res, 401, { ok: false, error: '请先登录' });

  if (pathname === '/api/v1/auth/me') {
    return json(res, 200, { ok: true, user });
  }

  if (pathname === '/api/v1/meta') {
    return json(res, 200, {
      ok: true,
      name: 'QuizBook',
      apiVersion: 1,
      version: readVersion(),
      minShell: 1,
      user,
    });
  }

  if (pathname === '/api/v1/banks' && req.method === 'GET') {
    return json(res, 200, { ok: true, banks: listBanks(DATA, { userId: user.id }) });
  }

  const bankMatch = pathname.match(/^\/api\/v1\/banks\/([A-Za-z0-9_-]+)$/);
  if (bankMatch && req.method === 'GET') {
    const bank = readBank(DATA, bankMatch[1]);
    if (!bank) return json(res, 404, { ok: false, error: 'not found' });
    if (bank.ownerId !== user.id) return json(res, 403, { ok: false, error: '无权访问这个题库' });
    return json(res, 200, { ok: true, bank });
  }

  if (pathname === '/api/v1/import/docx' && req.method === 'POST') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return json(res, 400, { ok: false, error: 'bad json' }); }
    if (!body || !body.data) return json(res, 400, { ok: false, error: 'missing data' });
    try {
      const buf = Buffer.from(String(body.data).replace(/^data:.*?;base64,/, ''), 'base64');
      if (buf.length < 1000) return json(res, 400, { ok: false, error: 'file too small' });
      const lines = docxToLines(buf);
      const bank = parseExam(lines, { title: body.name || '导入题库', sourceName: body.name || '' });
      bank.id = 'bank_' + user.id + '_' + (body.bankId || shortHash(bank.title));
      return json(res, 200, { ok: true, bank, lines: lines.length });
    } catch (e) {
      return json(res, 500, { ok: false, error: String(e.message || e) });
    }
  }

  if (pathname === '/api/v1/banks' && req.method === 'POST') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return json(res, 400, { ok: false, error: 'bad json' }); }
    if (!body || !body.bank || !Array.isArray(body.bank.questions)) {
      return json(res, 400, { ok: false, error: 'bank.questions missing' });
    }
    if (!body.bank.id) body.bank.id = 'bank_' + user.id + '_' + shortHash(body.bank.title || 'bank');
    if (body.bank.questions.length > 8000) return json(res, 400, { ok: false, error: '题目超过 8000' });
    const existing = readBank(DATA, body.bank.id);
    if (existing && existing.ownerId !== user.id) return json(res, 403, { ok: false, error: '无权修改这个题库' });
    body.bank.ownerId = user.id;
    body.bank.ownerGroup = user.groupId;
    const meta = writeBank(DATA, body.bank);
    return json(res, 200, { ok: true, meta });
  }

  if (pathname === '/api/v1/attempts' && req.method === 'POST') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return json(res, 400, { ok: false, error: 'bad json' }); }
    const list = (body && body.attempts) || [];
    appendAttempts(DATA, user.id, list);
    return json(res, 200, { ok: true, accepted: list.length });
  }

  if (pathname === '/api/v1/stats' && req.method === 'GET') {
    return json(res, 200, { ok: true, stats: stats(DATA, user.id) });
  }

  // ── 资料库 ──────────────────────────────────────────────
  if (pathname === '/api/v1/categories' && req.method === 'GET') {
    return json(res, 200, { ok: true, categories: categories(DATA) });
  }

  if (pathname === '/api/v1/files' && req.method === 'GET') {
    const trash = query.get('trash') === '1';
    return json(res, 200, {
      ok: true,
      files: listFiles(DATA, {
        q: query.get('q') || '',
        category: query.get('category') || '',
        user,
        trash,
      }),
      trashCount: listFiles(DATA, { user, trash: true }).length,
    });
  }

  if (pathname === '/api/v1/files' && req.method === 'POST') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return json(res, 400, { ok: false, error: 'bad json' }); }
    if (body && body.id) {
      const old = getFile(DATA, body.id);
      if (old && !canWrite(old, user)) return json(res, 403, { ok: false, error: '无权修改这个文件' });
    }
    try {
      body.userId = user.id;
      body.groupId = user.groupId;
      const file = saveUpload(DATA, body || {});
      return json(res, 200, { ok: true, file });
    } catch (e) {
      return json(res, 400, { ok: false, error: String(e.message || e) });
    }
  }

  const rawMatch = pathname.match(/^\/api\/v1\/files\/([A-Za-z0-9_-]+)\/raw$/);
  if (rawMatch && req.method === 'GET') {
    const meta = getFile(DATA, rawMatch[1]);
    if (!meta || !canRead(meta, user)) return send(res, 404, 'not found', 'text/plain; charset=utf-8');
    const raw = readRaw(DATA, rawMatch[1]);
    if (!raw) return send(res, 404, 'not found', 'text/plain; charset=utf-8');
    const name = String(raw.meta.name || 'file').replace(/["\r\n]/g, '');
    const ext = raw.meta.ext || '';
    res.writeHead(200, {
      'Content-Type': raw.meta.mime || 'application/octet-stream',
      'Content-Length': raw.meta.size,
      'Content-Disposition': 'inline; filename="file' + ext + '"; filename*=UTF-8\'\'' + encodeURIComponent(name),
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    });
    return fs.createReadStream(raw.path).pipe(res);
  }

  const markMatch = pathname.match(/^\/api\/v1\/files\/([A-Za-z0-9_-]+)\/marks$/);
  if (markMatch && req.method === 'POST') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return json(res, 400, { ok: false, error: 'bad json' }); }
    const meta = getFile(DATA, markMatch[1]);
    if (!meta || !canWrite(meta, user)) return json(res, 403, { ok: false, error: '只有文件所有者能保存批注版' });
    try {
      const file = saveMarked(DATA, markMatch[1], body || {});
      return json(res, 200, { ok: true, file });
    } catch (e) {
      return json(res, 400, { ok: false, error: String(e.message || e) });
    }
  }

  const markedMatch = pathname.match(/^\/api\/v1\/files\/([A-Za-z0-9_-]+)\/marked$/);
  if (markedMatch && req.method === 'GET') {
    const meta = getFile(DATA, markedMatch[1]);
    if (!meta || !canRead(meta, user)) return send(res, 404, 'not found', 'text/plain; charset=utf-8');
    const raw = readMarked(DATA, markedMatch[1]);
    if (!raw) return send(res, 404, 'not found', 'text/plain; charset=utf-8');
    const name = String(raw.mark.name || 'marked.pdf').replace(/["\r\n]/g, '');
    res.writeHead(200, {
      'Content-Type': raw.mark.mime || 'application/octet-stream',
      'Content-Length': raw.mark.size,
      'Content-Disposition': 'inline; filename="marked' + (raw.mark.ext || '') + '"; filename*=UTF-8\'\'' + encodeURIComponent(name),
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    });
    return fs.createReadStream(raw.path).pipe(res);
  }

  const restoreMatch = pathname.match(/^\/api\/v1\/files\/([A-Za-z0-9_-]+)\/restore$/);
  if (restoreMatch && req.method === 'POST') {
    const meta = getFile(DATA, restoreMatch[1]);
    if (!meta || !canWrite(meta, user)) return json(res, 403, { ok: false, error: '无权还原这个文件' });
    const file = restoreFile(DATA, restoreMatch[1]);
    if (!file) return json(res, 404, { ok: false, error: 'not found or not trashed' });
    return json(res, 200, { ok: true, file });
  }

  const purgeMatch = pathname.match(/^\/api\/v1\/files\/([A-Za-z0-9_-]+)\/purge$/);
  if (purgeMatch && req.method === 'DELETE') {
    const meta = getFile(DATA, purgeMatch[1]);
    if (!meta || !canWrite(meta, user)) return json(res, 403, { ok: false, error: '无权彻底删除这个文件' });
    const purged = purgeFile(DATA, purgeMatch[1]);
    if (!purged) return json(res, 404, { ok: false, error: 'not found or not trashed' });
    return json(res, 200, { ok: true, purged: true });
  }

  const fileMatch = pathname.match(/^\/api\/v1\/files\/([A-Za-z0-9_-]+)$/);
  if (fileMatch && req.method === 'GET') {
    const file = getFile(DATA, fileMatch[1]);
    if (!file) return json(res, 404, { ok: false, error: 'not found' });
    if (!canRead(file, user)) return json(res, 403, { ok: false, error: '无权访问这个文件' });
    return json(res, 200, { ok: true, file });
  }

  if (fileMatch && req.method === 'PATCH') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return json(res, 400, { ok: false, error: 'bad json' }); }
    const meta = getFile(DATA, fileMatch[1]);
    if (!meta || !canWrite(meta, user)) return json(res, 403, { ok: false, error: '无权修改这个文件' });
    delete body.ownerId;
    const file = updateFile(DATA, fileMatch[1], body || {});
    if (!file) return json(res, 404, { ok: false, error: 'not found' });
    return json(res, 200, { ok: true, file });
  }

  if (fileMatch && req.method === 'DELETE') {
    const meta = getFile(DATA, fileMatch[1]);
    if (!meta || !canWrite(meta, user)) return json(res, 403, { ok: false, error: '无权删除这个文件' });
    const trashed = deleteFile(DATA, fileMatch[1]);
    if (!trashed) return json(res, 404, { ok: false, error: 'not found or already trashed' });
    return json(res, 200, { ok: true, trashed: true });
  }

  return json(res, 404, { ok: false, error: 'no route', path: pathname });
}

function shortHash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

function readVersion() {
  try { return fs.readFileSync(path.join(ROOT, 'android', 'version.txt'), 'utf8').trim(); } catch (e) { return '0.0.0'; }
}

function serveStatic(req, res, pathname) {
  let p = pathname === '/' ? '/index.html' : pathname;
  p = decodeURIComponent(p);
  if (p.includes('..')) return send(res, 400, 'bad path', 'text/plain');
  const file = path.join(WEB, p);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    return send(res, 404, 'not found', 'text/plain');
  }
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  try {
    if (pathname.startsWith('/api/')) return await api(req, res, pathname, url.searchParams);
    return serveStatic(req, res, pathname);
  } catch (e) {
    console.error('[api]', e);
    json(res, 500, { ok: false, error: String(e.message || e) });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = Object.values(os.networkInterfaces()).flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal)
    .map((n) => n.address);
  console.log(`QuizBook server: http://localhost:${PORT}`);
  ips.forEach((ip) => console.log(`  局域网: http://${ip}:${PORT}`));
  console.log(`  data: ${DATA}`);
  console.log(`  群组邀请码: ${getInviteCode(DATA)}（也可用 QUIZBOOK_INVITE 指定）`);
});
