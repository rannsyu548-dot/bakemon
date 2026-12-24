// アカウント(ユーザー名+パスワード)とパーティの保存
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = path.join(process.env.DATA_DIR || __dirname, 'accounts.json');
const users = new Map();
try {
  for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(FILE, 'utf8')))) users.set(k, v);
} catch { /* 初回はファイルがない */ }
const sessions = new Map(); // ログイン札 → アカウント
const fails = new Map(); // パスワードの失敗回数

const save = () => {
  try { fs.writeFileSync(FILE, JSON.stringify(Object.fromEntries(users))); } catch (e) { console.error('保存に失敗', e.message); }
};
const hash = (pass, salt) => crypto.scryptSync(pass, salt, 64);

function cleanParties(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 20).map((p) => ({
    title: String(p?.title || '').slice(0, 16),
    team: (Array.isArray(p?.team) ? p.team : []).slice(0, 6).map(String),
    cfg: Object.fromEntries(Object.entries(p?.cfg && typeof p.cfg === 'object' ? p.cfg : {}).slice(0, 6).map(([id, c]) => [id, {
      item: String(c?.item || ''),
      moves: (Array.isArray(c?.moves) ? c.moves : []).slice(0, 4).map(String),
    }])),
  }));
}

function attach(socket) {
  socket.user = null;
  let key = null;
  const bad = (m) => socket.emit('authError', m);
  const welcome = (k) => {
    key = k;
    const u = users.get(k);
    socket.user = u.name;
    const token = crypto.randomBytes(24).toString('hex');
    if (sessions.size > 5000) sessions.delete(sessions.keys().next().value);
    sessions.set(token, k);
    socket.emit('authed', { name: u.name, token, parties: u.parties });
  };

  socket.on('register', (d) => {
    const name = String(d?.name || '').trim();
    const pass = String(d?.pass || '');
    if (name.length < 2 || name.length > 12) return bad('ユーザー名は2〜12文字にしてください');
    if (pass.length < 6 || pass.length > 64) return bad('パスワードは6文字以上にしてください');
    const k = name.toLowerCase();
    if (users.has(k)) return bad('その名前はすでに使われています');
    const salt = crypto.randomBytes(16).toString('hex');
    users.set(k, { name, salt, hash: hash(pass, salt).toString('hex'), parties: [] });
    save();
    welcome(k);
  });

  socket.on('login', (d) => {
    const k = String(d?.name || '').trim().toLowerCase();
    const u = users.get(k);
    const f = fails.get(k) || { n: 0, until: 0 };
    if (Date.now() < f.until) return bad('失敗が続いたため、1分ほど待ってからやり直してください');
    const pass = String(d?.pass || '').slice(0, 64);
    if (!u || !crypto.timingSafeEqual(hash(pass, u.salt), Buffer.from(u.hash, 'hex'))) {
      f.n++;
      if (f.n >= 5) Object.assign(f, { n: 0, until: Date.now() + 60000 });
      fails.set(k, f);
      return bad('ユーザー名かパスワードが違います');
    }
    fails.delete(k);
    welcome(k);
  });

  // ブラウザに残したログイン札で、パスワードなしで再ログインする
  socket.on('resume', (d) => {
    const t = String(d?.token || '');
    const k = sessions.get(t);
    if (!k || !users.has(k)) return;
    sessions.delete(t);
    welcome(k);
  });

  socket.on('logout', (d) => {
    sessions.delete(String(d?.token || ''));
    socket.user = null;
    key = null;
  });

  socket.on('saveParties', (list) => {
    if (!key || !users.has(key)) return;
    users.get(key).parties = cleanParties(list);
    save();
  });
}

module.exports = { attach };
