// 资料库：把上传的试卷/照片当文件管理，元信息存在每个文件自己的目录里。
import fs from 'node:fs';
import path from 'node:path';

const MAX_FILE = 25 * 1024 * 1024;
const EXT_MIME = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.zip': 'application/zip',
};
const DEFAULT_CATEGORIES = ['期末试卷', '模拟卷', '复习资料', '错题整理', '课堂笔记', '待分类'];

function libDir(dataDir) { return path.join(dataDir, 'library'); }
function fileDir(dataDir, id) { return path.join(libDir(dataDir), id); }

function ensureLib(dataDir) {
  const d = libDir(dataDir);
  if (!d) return;
  try { fs.mkdirSync(d, { recursive: true }); } catch (e) {}
}

function readMeta(dataDir, id) {
  try {
    return JSON.parse(fs.readFileSync(path.join(fileDir(dataDir, id), 'meta.json'), 'utf8'));
  } catch (e) { return null; }
}

function allMeta(dataDir) {
  ensureLib(dataDir);
  const dirs = fs.readdirSync(libDir(dataDir)).filter((n) => !n.startsWith('.'));
  const out = [];
  for (const id of dirs) {
    const m = readMeta(dataDir, id);
    if (m) out.push(m);
  }
  return out;
}

function nextNo(dataDir) {
  const seqFile = path.join(libDir(dataDir), 'seq.json');
  let n = 0;
  try { n = Number(JSON.parse(fs.readFileSync(seqFile, 'utf8')).next || 0); } catch (e) {}
  if (!n) {
    for (const m of allMeta(dataDir)) n = Math.max(n, Number(m.no) || 0);
    n += 1;
  }
  try { fs.writeFileSync(seqFile, JSON.stringify({ next: n + 1 })); } catch (e) {}
  return n;
}

function codeOf(no) { return 'F' + String(no).padStart(4, '0'); }

function withCode(m) {
  return Object.assign({}, m, {
    code: codeOf(m.no),
    trashed: !!m.trashedAt,
    url: '/api/v1/files/' + m.id + '/raw',
  });
}

export function canRead(meta, user) {
  if (!meta || !user) return false;
  if (meta.ownerId === user.id) return true;
  const group = meta.ownerGroup || 'g1';
  return meta.visibility !== 'private' && group === user.groupId;
}

export function canWrite(meta, user) {
  return !!(meta && user && meta.ownerId === user.id);
}

export function listFiles(dataDir, opt = {}) {
  const q = String(opt.q || '').trim().toLowerCase();
  const category = String(opt.category || '').trim();
  const user = opt.user || { id: String(opt.userId || 'u1'), groupId: String(opt.groupId || 'g1') };
  const trash = !!opt.trash;
  let list = allMeta(dataDir).filter((m) => (trash ? !!m.trashedAt : !m.trashedAt));
  list = list.filter((m) => canRead(m, user));
  if (trash) list = list.filter((m) => canWrite(m, user));
  if (!trash && category) list = list.filter((m) => m.category === category);
  if (!trash && q) {
    list = list.filter((m) => [m.name, m.code, m.category, (m.tags || []).join(' '), m.note]
      .join(' ').toLowerCase().includes(q));
  }
  list.sort((a, b) => trash
    ? String(b.trashedAt || '').localeCompare(String(a.trashedAt || ''))
    : (a.no || 0) - (b.no || 0));
  return list.map(withCode);
}

export function getFile(dataDir, id) {
  const m = readMeta(dataDir, id);
  return m ? withCode(m) : null;
}

export function readRaw(dataDir, id) {
  const m = readMeta(dataDir, id);
  if (!m) return null;
  const p = path.join(fileDir(dataDir, id), m.stored);
  if (!fs.existsSync(p)) return null;
  return { meta: m, path: p };
}

export function saveUpload(dataDir, body = {}) {
  const name = String(body.name || '未命名').replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 120);
  const displayName = String(body.displayName || name).replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 120);
  const ext = (path.extname(name) || '').toLowerCase();
  if (!EXT_MIME[ext]) throw new Error('不支持的格式：' + (ext || '无扩展名'));
  const buf = Buffer.from(String(body.data || '').replace(/^data:.*?;base64,/, ''), 'base64');
  if (!buf.length) throw new Error('文件为空');
  if (buf.length > MAX_FILE) throw new Error('文件超过 25MB');

  const replaceId = body.id && /^[A-Za-z0-9_-]{4,40}$/.test(String(body.id)) ? String(body.id) : '';
  let old = replaceId ? readMeta(dataDir, replaceId) : null;
  const id = old ? old.id : 'file_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const dir = fileDir(dataDir, id);
  ensureLib(dataDir);
  fs.mkdirSync(dir, { recursive: true });

  const stored = 'original' + ext;
  const target = path.join(dir, stored);
  if (old && old.stored && old.stored !== stored) {
    try { fs.unlinkSync(path.join(dir, old.stored)); } catch (e) {}
  }
  fs.writeFileSync(target, buf);

  const now = new Date().toISOString();
  const meta = {
    id,
    no: old && old.no ? old.no : nextNo(dataDir),
    code: '',
    name: displayName,
    ext,
    mime: EXT_MIME[ext],
    size: buf.length,
    stored,
    category: String(body.category || (old && old.category) || '待分类').slice(0, 30),
    tags: Array.isArray(body.tags) ? body.tags.map((x) => String(x).slice(0, 20)).slice(0, 8)
      : (old && old.tags) || [],
    note: String(body.note != null ? body.note : (old && old.note) || '').slice(0, 500),
    ownerId: (old && old.ownerId) || String(body.userId || 'u1'),
    ownerGroup: (old && old.ownerGroup) || String(body.groupId || 'g1'),
    visibility: String(body.visibility || (old && old.visibility) || 'public') === 'private' ? 'private' : 'public',
    rawUpload: !!body.rawUpload,
    version: old ? Number(old.version || 1) + 1 : 1,
    createdAt: (old && old.createdAt) || now,
    updatedAt: now,
  };
  meta.code = codeOf(meta.no);
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2));
  return withCode(meta);
}

export function updateFile(dataDir, id, patch = {}) {
  const m = readMeta(dataDir, id);
  if (!m) return null;
  if (patch.name != null) m.name = String(patch.name).replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 120);
  if (patch.category != null) m.category = String(patch.category).slice(0, 30) || '待分类';
  if (Array.isArray(patch.tags)) m.tags = patch.tags.map((x) => String(x).slice(0, 20)).slice(0, 8);
  if (patch.note != null) m.note = String(patch.note).slice(0, 500);
  if (patch.visibility != null) m.visibility = patch.visibility === 'private' ? 'private' : 'public';
  if (patch.ownerId != null) m.ownerId = String(patch.ownerId);
  m.updatedAt = new Date().toISOString();
  fs.writeFileSync(path.join(fileDir(dataDir, id), 'meta.json'), JSON.stringify(m, null, 2));
  return withCode(m);
}

export function deleteFile(dataDir, id) {
  const m = readMeta(dataDir, id);
  if (!m) return false;
  m.trashedAt = new Date().toISOString();
  m.trashedBy = String(m.ownerId || 'u1');
  m.updatedAt = m.trashedAt;
  fs.writeFileSync(path.join(fileDir(dataDir, id), 'meta.json'), JSON.stringify(m, null, 2));
  return true;
}

export function restoreFile(dataDir, id) {
  const m = readMeta(dataDir, id);
  if (!m || !m.trashedAt) return null;
  delete m.trashedAt;
  delete m.trashedBy;
  m.updatedAt = new Date().toISOString();
  fs.writeFileSync(path.join(fileDir(dataDir, id), 'meta.json'), JSON.stringify(m, null, 2));
  return withCode(m);
}

export function purgeFile(dataDir, id) {
  const dir = fileDir(dataDir, id);
  if (!fs.existsSync(dir)) return false;
  const meta = readMeta(dataDir, id);
  if (!meta || !meta.trashedAt) return false;
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

 /** 保存用户在内置查看器里生成的批注副本：原件不动，另存 marked.pdf / marked.jpg */
export function saveMarked(dataDir, id, body = {}) {
  const m = readMeta(dataDir, id);
  if (!m) throw new Error('文件不存在');
  const ext = (String(body.ext || '.pdf')).toLowerCase();
  if (!['.pdf', '.jpg', '.jpeg', '.png'].includes(ext)) throw new Error('批注版只支持 pdf/jpg/png');
  const buf = Buffer.from(String(body.data || '').replace(/^data:.*?;base64,/, ''), 'base64');
  if (!buf.length) throw new Error('批注内容为空');
  if (buf.length > MAX_FILE) throw new Error('批注版超过 25MB');
  const dir = fileDir(dataDir, id);
  if (m.marked && m.marked.stored && m.marked.stored !== 'marked' + ext) {
    try { fs.unlinkSync(path.join(dir, m.marked.stored)); } catch (e) {}
  }
  const stored = 'marked' + ext;
  fs.writeFileSync(path.join(dir, stored), buf);
  const now = new Date().toISOString();
  m.version = Number(m.version || 1) + 1;
  m.marked = {
    stored,
    ext,
    mime: EXT_MIME[ext] || 'application/octet-stream',
    size: buf.length,
    name: String(body.name || ('marked' + ext)).slice(0, 120),
    note: String(body.note || '').slice(0, 500),
    version: m.version,
    updatedAt: now,
  };
  m.updatedAt = now;
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(m, null, 2));
  return withCode(m);
}

export function readMarked(dataDir, id) {
  const m = readMeta(dataDir, id);
  if (!m || !m.marked || !m.marked.stored) return null;
  const p = path.join(fileDir(dataDir, id), m.marked.stored);
  if (!fs.existsSync(p)) return null;
  return { meta: m, mark: m.marked, path: p };
}

export function categories(dataDir) {
  const used = new Set();
  for (const m of allMeta(dataDir)) if (m.category && !m.trashedAt) used.add(m.category);
  return Array.from(new Set(DEFAULT_CATEGORIES.concat(Array.from(used))));
}

export function rawName(meta) {
  return meta.name;
}
