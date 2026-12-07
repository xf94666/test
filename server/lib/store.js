// 文件存储：data/banks/<id>/{meta.json, questions.jsonl}
import fs from 'node:fs';
import path from 'node:path';

export function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

export function writeBank(dataDir, bank) {
  const dir = path.join(dataDir, 'banks', bank.id);
  ensureDir(dir);
  const metaPath = path.join(dir, 'meta.json');
  let version = 1;
  if (fs.existsSync(metaPath)) {
    try { version = (JSON.parse(fs.readFileSync(metaPath, 'utf8')).version || 0) + 1; } catch (e) {}
  }
  const meta = {
    schema: 'qbank/1',
    id: bank.id,
    title: bank.title,
    subject: bank.subject || '',
    ownerId: bank.ownerId || 'u1',
    ownerGroup: bank.ownerGroup || 'g1',
    version,
    updatedAt: new Date().toISOString(),
    topics: bank.topics || [],
    report: bank.report || null,
  };
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
  const jsonl = (bank.questions || []).map((q) => JSON.stringify(q)).join('\n') + '\n';
  fs.writeFileSync(path.join(dir, 'questions.jsonl'), jsonl);
  return meta;
}

export function listBanks(dataDir, opt = {}) {
  const dir = path.join(dataDir, 'banks');
  if (!fs.existsSync(dir)) return [];
  const userId = String(opt.userId || '');
  return fs.readdirSync(dir)
    .filter((n) => fs.existsSync(path.join(dir, n, 'meta.json')))
    .map((n) => JSON.parse(fs.readFileSync(path.join(dir, n, 'meta.json'), 'utf8')))
    .filter((m) => !userId || m.ownerId === userId)
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export function readBank(dataDir, id) {
  const dir = path.join(dataDir, 'banks', id);
  const metaPath = path.join(dir, 'meta.json');
  if (!fs.existsSync(metaPath)) return null;
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const qPath = path.join(dir, 'questions.jsonl');
  const questions = fs.existsSync(qPath)
    ? fs.readFileSync(qPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    : [];
  return { ...meta, questions };
}

export function appendAttempts(dataDir, userId, attempts) {
  const dir = path.join(dataDir, 'users', userId, 'attempts');
  ensureDir(dir);
  const seen = new Set();
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.jsonl')) continue;
    for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try { const a = JSON.parse(line); if (a && a.id) seen.add(a.id); } catch (e) { /* 跳过坏行 */ }
    }
  }
  const fresh = (attempts || []).filter((a) => {
    if (!a || !a.id || seen.has(a.id)) return false;
    seen.add(a.id);
    return true;
  });
  if (!fresh.length) return;
  const now = new Date();
  const name = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}.jsonl`;
  const lines = fresh.map((a) => JSON.stringify({ ...a, userId })).join('\n');
  fs.appendFileSync(path.join(dir, name), lines + '\n');
}

function attemptDay(a) {
  if (a && /^\d{4}-\d{2}-\d{2}$/.test(String(a.day || ''))) return String(a.day);
  const d = new Date(a && a.at ? a.at : '');
  if (isNaN(d.getTime())) return String((a && a.at) || '').slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function stats(dataDir, userId) {
  const dir = path.join(dataDir, 'users', userId, 'attempts');
  const out = { total: 0, correct: 0, today: 0, todayCorrect: 0, days: {} };
  if (!fs.existsSync(dir)) return out;
  const today = new Date();
  const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.jsonl')) continue;
    for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      let a; try { a = JSON.parse(line); } catch (e) { continue; }
      out.total++;
      if (a.correct) out.correct++;
      const d = attemptDay(a);
      if (d) out.days[d] = (out.days[d] || 0) + 1;
      if (d === ymd) { out.today++; if (a.correct) out.todayCorrect++; }
    }
  }
  return out;
}
