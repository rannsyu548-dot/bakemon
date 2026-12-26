// アカウント(ユーザー名+パスワード)とパーティの保存
// 環境変数 DATABASE_URL があればデータベース(Postgres)に、なければ accounts.json に保存する
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = path.join(process.env.DATA_DIR || __dirname, 'accounts.json');
const DB_URL = process.env.DATABASE_URL;
const users = new Map();
const fails = new Map(); // パスワードの失敗回数
let pool = null;

// ログイン札は署名つき(サーバーが再起動しても使える)
const SECRET = process.env.SESSION_SECRET
  || (DB_URL ? crypto.createHash('sha256').update(DB_URL).digest() : crypto.randomBytes(32));
const sign = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
const makeToken = (k) => {
  const body = `${Buffer.from(k).toString('base64url')}.${Date.now() + 30 * 86400000}`;
  return `${body}.${sign(body)}`;
};
function readToken(t) {
  const [name, exp, sig] = String(t || '').split('.');
  const good = sign(`${name}.${exp}`);
  if (!sig || sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  return Number(exp) > Date.now() ? Buffer.from(name, 'base64url').toString() : null;
}

const ready = (async () => {
  if (DB_URL) {
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: DB_URL, ssl: { rejectUnauthorized: false } });
    await pool.query('create table if not exists accounts (key text primary key, data jsonb not null)');
    const { rows } = await pool.query('select key, data from accounts');
    rows.forEach((r) => users.set(r.key, r.data));
    console.log(`データベースに接続しました(アカウント${rows.length}件)`);
  } else {
    try {
      for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(FILE, 'utf8')))) users.set(k, v);
    } catch { /* 初回はファイルがない */ }
    console.log('accounts.json に保存します(公開サーバーでは DATABASE_URL を設定してください)');
  }
})();

async function persist(k) {
  if (pool) {
    await pool.query(
      'insert into accounts (key, data) values ($1, $2::jsonb) on conflict (key) do update set data = excluded.data',
      [k, JSON.stringify(users.get(k))],
    );
  } else {
    fs.writeFileSync(FILE, JSON.stringify(Object.fromEntries(users)));
  }
}
const persistQuietly = (k) => persist(k).catch((e) => console.error('保存に失敗', e.message));
const hash = (pass, salt) => crypto.scryptSync(pass, salt, 64);

function cleanParties(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 20).map((p) => ({
    title: String(p?.title || '').slice(0, 16),
    team: (Array.isArray(p?.team) ? p.team : []).slice(0, 6).map(String),
    cfg: Object.fromEntries(Object.entries(p?.cfg && typeof p.cfg === 'object' ? p.cfg : {}).slice(0, 6).map(([id, c]) => [id, {
      item: String(c?.item || ''),
      ability: String(c?.ability || ''),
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
    socket.emit('authed', { name: u.name, token: makeToken(k), parties: u.parties });
  };

  socket.on('register', async (d) => {
    const name = String(d?.name || '').trim();
    const pass = String(d?.pass || '');
    if (name.length < 2 || name.length > 12) return bad('ユーザー名は2〜12文字にしてください');
    if (pass.length < 6 || pass.length > 64) return bad('パスワードは6文字以上にしてください');
    const k = name.toLowerCase();
    if (users.has(k)) return bad('その名前はすでに使われています');
    const salt = crypto.randomBytes(16).toString('hex');
    users.set(k, { name, salt, hash: hash(pass, salt).toString('hex'), parties: [] });
    try {
      await persist(k);
    } catch (e) {
      users.delete(k);
      console.error('登録の保存に失敗', e.message);
      return bad('保存に失敗しました。少し待ってからもう一度試してください');
    }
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
    const k = readToken(d?.token);
    if (k && users.has(k)) welcome(k);
  });

  socket.on('logout', () => {
    socket.user = null;
    key = null;
  });

  socket.on('saveParties', (list) => {
    if (!key || !users.has(key)) return;
    users.get(key).parties = cleanParties(list);
    persistQuietly(key);
  });
}

module.exports = { attach, ready };
