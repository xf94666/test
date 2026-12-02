// 极简账号体系：用户名 + 6 位 PIN，签发 HMAC token；账号和文件都按群组隔离。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const TOKEN_TTL = 30 * 24 * 60 * 60 * 1000;
const GROUP_ID = 'g1';
const GROUP_NAME = '我的圈子';

function accountsPath(dataDir) { return path.join(dataDir, 'accounts.json'); }
function secretPath(dataDir) { return path.join(dataDir, 'auth-secret'); }
function invitePath(dataDir) { return path.join(dataDir, 'invite.txt'); }

function ensureData(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
}

function readSecret(dataDir) {
  ensureData(dataDir);
  try {
    const s = fs.readFileSync(secretPath(dataDir), 'utf8').trim();
    if (s.length >= 32) return s;
  } catch (e) {}
  const s = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretPath(dataDir), s, { mode: 0o600 });
  return s;
}

function base64url(buf) { return Buffer.from(buf).toString('base64url'); }

function signToken(dataDir, payload) {
  const body = base64url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', readSecret(dataDir)).update(body).digest('base64url');
  return body + '.' + sig;
}

function verifyToken(dataDir, token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expect = crypto.createHmac('sha256', readSecret(dataDir)).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch (e) { return null; }
  if (!payload || !payload.uid || Number(payload.exp || 0) < Date.now()) return null;
  return payload;
}

function hashPin(pin, salt) {
  return crypto.scryptSync(String(pin), salt, 32).toString('hex');
}

function safeEqualHex(a, b) {
  const ba = Buffer.from(String(a), 'hex');
  const bb = Buffer.from(String(b), 'hex');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function emptyAccounts() {
  return { schema: 1, groups: [{ id: GROUP_ID, name: GROUP_NAME }], users: [] };
}

function dataError(message) {
  const e = new Error(message);
  e.status = 500;
  return e;
}

function readAccounts(dataDir) {
  let raw;
  try {
    raw = fs.readFileSync(accountsPath(dataDir), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return emptyAccounts();
    throw dataError('账号数据读取失败，请检查 data/accounts.json');
  }
  let a;
  try { a = JSON.parse(raw); } catch (e) { throw dataError('账号数据已损坏，未自动覆盖，请检查 data/accounts.json'); }
  if (!a || !Array.isArray(a.users)) throw dataError('账号数据格式不正确，请检查 data/accounts.json');
  if (!Array.isArray(a.groups) || !a.groups.length) a.groups = [{ id: GROUP_ID, name: GROUP_NAME }];
  return a;
}

function saveAccounts(dataDir, a) {
  const target = accountsPath(dataDir);
  const tmp = target + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(a, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, target);
}

function publicUser(user, group) {
  return {
    id: user.id,
    name: user.name,
    groupId: user.groupId || GROUP_ID,
    groupName: (group && group.name) || GROUP_NAME,
  };
}

export function getInviteCode(dataDir) {
  const env = String(process.env.QUIZBOOK_INVITE || '').trim();
  if (env) return env.toUpperCase();
  ensureData(dataDir);
  try {
    const s = fs.readFileSync(invitePath(dataDir), 'utf8').trim();
    if (s) return s.toUpperCase();
  } catch (e) {}
  const code = crypto.randomBytes(3).toString('hex').toUpperCase();
  fs.writeFileSync(invitePath(dataDir), code + '\n', { mode: 0o600 });
  return code;
}

export function accountStatus(dataDir) {
  const a = readAccounts(dataDir);
  return {
    needsSetup: a.users.length === 0,
    groupId: GROUP_ID,
    groupName: (a.groups.find((g) => g.id === GROUP_ID) || {}).name || GROUP_NAME,
  };
}

export function register(dataDir, body = {}) {
  const name = String(body.name || '').trim().replace(/[\r\n\t]/g, ' ');
  const pin = String(body.pin || '').trim();
  if (name.length < 1 || name.length > 20) throw Object.assign(new Error('名字需要 1–20 个字符'), { status: 400 });
  if (!/^\d{6}$/.test(pin)) throw Object.assign(new Error('PIN 需要 6 位数字'), { status: 400 });
  const a = readAccounts(dataDir);
  if (!a.users.length) {
    // 第一个账号直接创建，之后加入需要邀请码
  } else {
    const invite = String(body.invite || '').trim().toUpperCase();
    if (!invite || invite !== getInviteCode(dataDir)) {
      throw Object.assign(new Error('群组邀请码不正确'), { status: 403 });
    }
  }
  if (a.users.some((u) => u.name.toLowerCase() === name.toLowerCase())) {
    throw Object.assign(new Error('这个名字已经存在'), { status: 409 });
    }
  const maxNo = a.users.reduce((n, u) => Math.max(n, Number(String(u.id).replace(/^u/, '')) || 0), 0);
  const id = 'u' + (maxNo + 1);
  const salt = crypto.randomBytes(16).toString('hex');
  const user = {
    id,
    name,
    groupId: GROUP_ID,
    pinSalt: salt,
    pinHash: hashPin(pin, salt),
    createdAt: new Date().toISOString(),
  };
  a.users.push(user);
  saveAccounts(dataDir, a);
  const group = a.groups.find((g) => g.id === GROUP_ID);
  const token = signToken(dataDir, { uid: id, name, gid: GROUP_ID, exp: Date.now() + TOKEN_TTL });
  return { token, user: publicUser(user, group) };
}

export function login(dataDir, body = {}) {
  const name = String(body.name || '').trim();
  const pin = String(body.pin || '').trim();
  const a = readAccounts(dataDir);
  const user = a.users.find((u) => u.name.toLowerCase() === name.toLowerCase());
  if (!user || !safeEqualHex(hashPin(pin, user.pinSalt), user.pinHash)) {
    throw Object.assign(new Error('名字或 PIN 不正确'), { status: 401 });
  }
  const group = a.groups.find((g) => g.id === (user.groupId || GROUP_ID));
  const token = signToken(dataDir, { uid: user.id, name: user.name, gid: user.groupId || GROUP_ID, exp: Date.now() + TOKEN_TTL });
  return { token, user: publicUser(user, group) };
}

export function authenticate(dataDir, token) {
  const payload = verifyToken(dataDir, token);
  if (!payload) return null;
  const a = readAccounts(dataDir);
  const user = a.users.find((u) => u.id === payload.uid);
  if (!user) return null;
  const group = a.groups.find((g) => g.id === (user.groupId || GROUP_ID));
  return publicUser(user, group);
}
