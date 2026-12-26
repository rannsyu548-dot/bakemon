const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { TYPES: NEW_TYPES, CHART: NEW_CHART, OLD: OLD_TYPES } = require('./types');

const FILE = path.join(__dirname, 'custom.json');
const KEY_FILE = path.join(__dirname, 'admin-key.txt');
const STATS = ['atk', 'def', 'spa', 'spd', 'spe'];
const STATUS = ['やけど', 'まひ', 'どく', 'ねむり'];
const WHEN = ['passive', 'enter', 'turnEnd', 'attack', 'defend', 'afterHit', 'ko'];
const COND = ['always', 'hpBelow', 'hpAbove', 'hpFull', 'hasStatus', 'moveType', 'moveCat', 'foeType', 'chance'];
const THEN = ['statMult', 'damageMult', 'stage', 'heal', 'damage', 'status', 'noStatus', 'endure', 'form'];

const hash = (s) => crypto.createHash('sha256').update(s).digest();
const check = (ok, message) => { if (!ok) throw new Error(message); };
const num = (v, min, max) => {
  const n = Number(v);
  check(v !== '' && Number.isFinite(n) && n >= min && n <= max, `数値は ${min}〜${max} で入力してください`);
  return n;
};

module.exports = (app, DATA) => {
  // タイプを18種類の新しい相性表に差し替える(data.js を書き換えなくてよい)
  DATA.TYPES.splice(0, DATA.TYPES.length, ...NEW_TYPES);
  Object.keys(DATA.CHART).forEach((k) => delete DATA.CHART[k]);
  Object.assign(DATA.CHART, NEW_CHART);
  const fix = (t) => OLD_TYPES[t] || t;
  for (const mv of Object.values(DATA.MOVES)) mv.type = fix(mv.type);
  for (const mn of Object.values(DATA.MONSTERS)) mn.type = fix(mn.type);
  DATA.ABILITIES = {};
  DATA.ITEMS = {};
  const tables = { monsters: DATA.MONSTERS, moves: DATA.MOVES, abilities: DATA.ABILITIES, items: DATA.ITEMS };
  const saved = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};
  // 自作データの古いタイプ名も新しい名前に直す
  for (const mv of Object.values(saved.moves || {})) mv.type = fix(mv.type);
  for (const mn of Object.values(saved.monsters || {})) {
    mn.types = mn.types.map(fix);
    mn.abilities ||= mn.ability ? [mn.ability] : [];
    mn.type = mn.types.join('/');
  }
  for (const t of ['abilities', 'items']) {
    for (const f of Object.values(saved[t] || {})) for (const k of ['type', 'ctype', 'ctype2']) if (f[k]) f[k] = fix(f[k]);
  }
  // 古い形式の特性・持ち物を新しい形式に変換する
  const base = { cond: 'always', ctype: '', cnum: 0, cond2: 'always', ctype2: '', cnum2: 0, target: 'self', stat: '', status: '', value: 0, once: false, form: '', lock: false };
  const legacy = {
    power: (f) => ({ when: 'attack', cond: 'moveType', ctype: f.type, then: 'damageMult' }),
    guard: (f) => ({ when: 'defend', cond: 'moveType', ctype: f.type, then: 'damageMult' }),
    stat: () => ({ when: 'passive', then: 'statMult' }),
    regen: () => ({ when: 'turnEnd', then: 'heal' }),
    berry: () => ({ when: 'afterHit', cond: 'hpBelow', cnum: 50, then: 'heal', once: true }),
    endure: () => ({ when: 'defend', cond: 'hpFull', then: 'endure', once: true }),
    noStatus: () => ({ when: 'passive', then: 'noStatus' }),
    intimidate: () => ({ when: 'enter', target: 'foe', then: 'stage', value: -1 }),
  };
  for (const t of ['abilities', 'items']) {
    for (const [id, f] of Object.entries(saved[t] || {})) {
      if (f.kind) saved[t][id] = { ...base, name: f.name, stat: f.stat || '', value: f.value || 0, ...legacy[f.kind](f) };
    }
  }
  for (const k in tables) Object.assign(tables[k], (saved[k] ||= {}));

  const build = {
    moves(d, name) {
      check(DATA.TYPES.includes(d.type) && ['物', '特', '変'].includes(d.cat), 'タイプと分類を選んでください');
      const move = {
        name, type: d.type, cat: d.cat, power: d.cat === '変' ? 0 : num(d.power, 1, 250),
        acc: num(d.acc, 0, 100), pp: num(d.pp, 1, 64), priority: num(d.priority || 0, -3, 3),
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
      const moves = [...new Set(Array.isArray(d.moves) ? d.moves : [])].filter((k) => Object.hasOwn(DATA.MOVES, k)).slice(0, 60);
      check(moves.length, '覚える技を1つ以上選んでください');
      const abilities = [...new Set([d.ability, d.ability2, d.ability3])].filter((k) => Object.hasOwn(DATA.ABILITIES, k));
      const image = d.image || old?.image || '';
      check(!image || (image.startsWith('data:image/png;base64,') && image.length < 400000), '画像が不正か大きすぎます');
      return {
        name, emoji: '❔', image, types, type: types.join('/'), moves,
        stats: [0, 1, 2, 3, 4, 5].map((i) => Math.round(num(d[`s${i}`], 1, 255))),
        abilities, ability: abilities[0] || '',
      };
    },
    abilities(d, name) {
      check(WHEN.includes(d.when) && THEN.includes(d.then), 'タイミングと効果を選んでください');
      const fx = {
        name, when: d.when, then: d.then, target: d.target === 'foe' ? 'foe' : 'self',
        stat: d.stat || '', status: d.status || '', value: 0, once: d.once === 'はい', form: d.form || '', lock: d.lock === 'はい',
      };
      for (const s of ['', '2']) {
        const cond = d[`cond${s}`] || 'always';
        const ctype = d[`ctype${s}`] || '';
        check(COND.includes(cond), '条件が不正です');
        Object.assign(fx, { [`cond${s}`]: cond, [`ctype${s}`]: ctype, [`cnum${s}`]: 0 });
        if (['hpBelow', 'hpAbove', 'chance'].includes(cond)) fx[`cnum${s}`] = num(d[`cnum${s}`], 1, 100);
        if (['moveType', 'foeType'].includes(cond)) check(DATA.TYPES.includes(ctype), '条件のタイプを選んでください');
        if (cond === 'moveCat') check(['物', '特', '変'].includes(ctype), '条件の分類を選んでください');
        if (cond === 'hasStatus') check(!ctype || STATUS.includes(ctype), '条件の状態異常が不正です');
        check(!['moveType', 'moveCat'].includes(cond) || ['attack', 'defend', 'afterHit', 'ko'].includes(d.when),
          '技の条件は「技を使う/受ける/攻撃を受けた後/倒したとき」でだけ使えます');
        check(!(cond === 'chance' && d.when === 'passive'), '確率は常時の効果では使えません');
      }
      check(!fx.lock || d.when === 'passive', '「最初に使った技に固定」は、タイミングが常時のときだけ使えます');
      const need = { statMult: ['passive'], noStatus: ['passive'], damageMult: ['attack', 'defend'], endure: ['defend'] }[d.then];
      const free = !['attack', 'defend', 'passive'].includes(d.when);
      check(need ? need.includes(d.when) : free, 'そのタイミングと効果の組み合わせは使えません');
      if (['statMult', 'stage'].includes(d.then)) check(STATS.includes(fx.stat), '能力を選んでください');
      if (d.then === 'status') check(STATUS.includes(fx.status), '状態異常を選んでください');
      const range = { statMult: [0.1, 3], damageMult: [0, 3], stage: [-6, 6], heal: [1, 100], damage: [1, 100] }[d.then];
      if (range) fx.value = num(d.value, ...range);
      if (d.then === 'form') {
        check(!fx.form || Object.hasOwn(DATA.MONSTERS, fx.form), '変身先のキャラが不正です');
        fx.target = 'self';
      }
      if (d.then === 'stage') check(Number.isInteger(fx.value) && fx.value !== 0, '段階は0以外の整数です');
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
      // 名前を変えて保存したときは、元のキャラの画像を引き継いで、元のキャラを消す
      const from = String(req.body.from || '');
      const renamed = t === 'monsters' && from !== id && Object.hasOwn(saved.monsters, from);
      saved[t][id] = tables[t][id] = build[t](req.body, name, saved[t][id] || (renamed ? saved.monsters[from] : undefined));
      if (renamed) {
        delete saved.monsters[from];
        delete DATA.MONSTERS[from];
      }
      write();
      res.json({ ok: true });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  // 技・特性・持ち物・キャラの削除(自作のものだけ)
  app.delete('/api/:table/:id', admin, (req, res) => {
    const { table, id } = req.params;
    if (!Object.hasOwn(tables, table) || !Object.hasOwn(saved[table], id)) {
      return res.status(404).json({ error: '自作のものではありません(最初から入っているものは data.js から消します)' });
    }
    // 技・特性は、覚えているキャラからも外す
    const field = { moves: 'moves', abilities: 'abilities' }[table];
    const owners = field ? Object.values(DATA.MONSTERS).filter((m) => (m[field] || []).includes(id)) : [];
    if (table === 'moves') {
      const stuck = owners.filter((m) => m.moves.length === 1);
      if (stuck.length) {
        return res.status(400).json({ error: `「${stuck.map((m) => m.name).join('、')}」の唯一の技なので消せません。先に別の技を覚えさせてください` });
      }
    }
    owners.forEach((m) => {
      m[field] = m[field].filter((k) => k !== id);
      if (field === 'abilities') m.ability = m.abilities[0] || '';
    });
    delete saved[table][id];
    delete tables[table][id];
    write();
    res.json({ ok: true, note: owners.length ? `削除しました(${owners.length}体のキャラから外しました)` : '削除しました' });
  });
};
