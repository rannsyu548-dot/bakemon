const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');

const FILE = path.join(__dirname, 'custom.json');
const KEY_FILE = path.join(__dirname, 'admin-key.txt');
const STATS = ['atk', 'def', 'spa', 'spd', 'spe'];
const STATUS = ['やけど', 'まひ', 'どく'];
const KINDS = ['power', 'guard', 'stat', 'regen', 'berry', 'endure', 'noStatus', 'intimidate'];

const hash = (s) => crypto.createHash('sha256').update(s).digest();
const check = (ok, message) => { if (!ok) throw new Error(message); };
const num = (v, min, max) => {
  const n = Number(v);
  check(v !== '' && Number.isFinite(n) && n >= min && n <= max, `数値は ${min}〜${max} で入力してください`);
  return n;
};

module.exports = (app, DATA) => {
  DATA.ABILITIES = {};
  DATA.ITEMS = {};
  const tables = { monsters: DATA.MONSTERS, moves: DATA.MOVES, abilities: DATA.ABILITIES, items: DATA.ITEMS };
  const saved = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};
  for (const k in tables) Object.assign(tables[k], (saved[k] ||= {}));

  const build = {
    moves(d, name) {
      check(DATA.TYPES.includes(d.type) && ['物', '特', '変'].includes(d.cat), 'タイプと分類を選んでください');
      const move = {
        name, type: d.type, cat: d.cat, power: d.cat === '変' ? 0 : num(d.power, 1, 250),
        acc: num(d.acc, 1, 100), pp: num(d.pp, 1, 64), priority: num(d.priority || 0, -3, 3),
      };
      const heal = num(d.heal || 0, 0, 100) / 100;
      if (STATUS.includes(d.status)) Object.assign(move, { status: d.status, chance: num(d.chance, 1, 100) });
      if (d.cat !== '変') {
        if (heal) move.drain = heal;
      } else if (!move.status) {
        if (STATS.includes(d.stat)) Object.assign(move, { stat: d.stat, stage: num(d.stage, -6, 6), self: d.self === 'はい' });
        else {
          check(heal, '変化技には状態異常・能力変化・回復のどれかが必要です');
          Object.assign(move, { heal, self: true });
        }
      }
      return move;
    },
    monsters(d, name, old) {
      const types = [...new Set([d.type1, d.type2].filter((t) => DATA.TYPES.includes(t)))];
      check(types.length, 'タイプを選んでください');
      const moves = [...new Set([d.move0, d.move1, d.move2, d.move3].filter((k) => Object.hasOwn(DATA.MOVES, k)))];
      check(moves.length, '技を1つ以上選んでください');
      const image = d.image || old?.image || '';
      check(!image || (image.startsWith('data:image/png;base64,') && image.length < 400000), '画像が不正か大きすぎます');
      return {
        name, emoji: '❔', image, types, type: types.join('/'), moves,
        stats: [0, 1, 2, 3, 4, 5].map((i) => Math.round(num(d[`s${i}`], 1, 255))),
        ability: Object.hasOwn(DATA.ABILITIES, d.ability) ? d.ability : '',
      };
    },
    abilities(d, name) {
      check(KINDS.includes(d.kind), '効果を選んでください');
      const fx = { name, kind: d.kind, type: d.type, stat: d.stat };
      if (['power', 'guard'].includes(d.kind)) check(DATA.TYPES.includes(d.type), 'タイプを選んでください');
      if (['stat', 'intimidate'].includes(d.kind)) check(STATS.includes(d.stat), '能力を選んでください');
      if (['power', 'guard', 'stat'].includes(d.kind)) fx.value = num(d.value, 0.1, 3);
      if (['regen', 'berry'].includes(d.kind)) fx.value = num(d.value, 1, 100);
      return fx;
    },
  };
  build.items = build.abilities;

  const admin = (req, res, next) => {
    const key = process.env.ADMIN_KEY || (fs.existsSync(KEY_FILE) ? fs.readFileSync(KEY_FILE, 'utf8').trim() : '');
    const given = decodeURIComponent(req.get('x-admin-key') || '');
    if (key.length >= 8 && crypto.timingSafeEqual(hash(key), hash(given))) return next();
    res.status(403).json({ error: '管理パスワードが違うか、未設定(8文字以上)です' });
  };
  const write = () => fs.writeFileSync(FILE, JSON.stringify(saved));

  app.get('/api/data', (req, res) => res.json({ data: DATA, custom: saved }));
  app.post('/api/:table', admin, express.json({ limit: '1mb' }), (req, res) => {
    try {
      const t = req.params.table;
      check(Object.hasOwn(tables, t), '不明な種類です');
      const name = String(req.body.name || '').trim().slice(0, 16);
      check(name, '名前を入力してください');
      const id = `c_${name}`;
      saved[t][id] = tables[t][id] = build[t](req.body, name, saved[t][id]);
      write();
      res.json({ ok: true });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  app.delete('/api/monsters/:id', admin, (req, res) => {
    const { id } = req.params;
    if (!Object.hasOwn(saved.monsters, id)) return res.status(404).json({ error: '自作キャラではありません' });
    delete saved.monsters[id];
    delete DATA.MONSTERS[id];
    write();
    res.json({ ok: true });
  });
};
