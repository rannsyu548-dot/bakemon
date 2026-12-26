const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const DATA = require('./data');
const { CHART, MOVES, MONSTERS } = DATA;
const accounts = require('./accounts');

const app = express();
require('./custom')(app, DATA);
app.use(express.static(path.join(__dirname, 'public')));
const server = http.createServer(app);
const io = new Server(server);
const rooms = new Map();
const STRUGGLE = { name: 'やけくそ', type: 'ノーマル', cat: '物', power: 50, acc: 100 };

// レベル50相当の能力値
function createMon(id, itemId, picked, abilityKey) {
  const d = MONSTERS[id];
  const ab = DATA.ABILITIES[abilityKey] || DATA.ABILITIES[d.abilities?.[0] || d.ability];
  const [hp, atk, def, spa, spd, spe] = d.stats;
  return {
    id, name: d.name, emoji: d.emoji, type: d.type, types: d.types || [d.type], base: id,
    ability: ab, baseAbility: ab, item: DATA.ITEMS[itemId], used: {},
    hp: hp + 75, maxHp: hp + 75,
    stats: { atk: atk + 20, def: def + 20, spa: spa + 20, spd: spd + 20, spe: spe + 20 },
    stages: { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    status: null,
    moves: (picked || d.moves.slice(0, 4)).map((key) => ({ key, pp: MOVES[key].pp })),
  };
}

const active = (p) => p.team[p.active];
const alive = (p) => p.team.some((x) => x.hp > 0);
// 特性と持ち物は「タイミング・条件・効果」の組み合わせで動く
const LABEL = { atk: 'こうげき', def: 'ぼうぎょ', spa: 'とくこう', spd: 'とくぼう', spe: 'すばやさ' };
const rules = (mon, when, then) => ['ability', 'item']
  .map((slot) => mon[slot] && { ...mon[slot], slot })
  .filter((fx) => fx && fx.when === when && (!then || fx.then === then));

function test(cond, t, n, me, foe, move) {
  const pct = (me.hp / me.maxHp) * 100;
  switch (cond) {
    case 'hpBelow': return pct <= n;
    case 'hpAbove': return pct >= n;
    case 'hpFull': return me.hp === me.maxHp;
    case 'hasStatus': return t ? me.status === t : !!me.status;
    case 'moveType': return move?.type === t;
    case 'moveCat': return move?.cat === t;
    case 'foeType': return !!foe?.types.includes(t);
    case 'chance': return Math.random() * 100 < n;
    default: return true;
  }
}
const ok = (fx, me, foe, move) =>
  test(fx.cond, fx.ctype, fx.cnum, me, foe, move) && test(fx.cond2, fx.ctype2, fx.cnum2, me, foe, move);

// 条件に合う効果を取り出す(1回だけの効果は使用済みにする)
function pick(mon, when, then, foe, move) {
  return rules(mon, when, then)
    .filter((fx) => ok(fx, mon, foe, move) && !(fx.once && mon.used[fx.slot]))
    .map((fx) => { if (fx.once) mon.used[fx.slot] = true; return fx; });
}

// 「最初に使った技に固定」の効果がある間は、同じ技しか出せない
const isLocked = (mon) => mon.lockMove !== undefined && ['ability', 'item'].some((k) => mon[k]?.lock && ok(mon[k], mon));

function heal(room, mon, percent, source) {
  if (mon.hp <= 0 || mon.hp >= mon.maxHp) return;
  mon.hp = Math.min(mon.maxHp, mon.hp + Math.ceil((mon.maxHp * percent) / 100));
  room.log.push(`${mon.name}は ${source}で 回復した!`);
}

// 姿を変える(別のキャラの種族値・タイプ・特性になる。技・持ち物・HPはそのまま)
function changeForm(room, mon, id, source) {
  const d = MONSTERS[id];
  if (!d || mon.id === id) return;
  const [, atk, def, spa, spd, spe] = d.stats;
  Object.assign(mon, {
    id, name: d.name, emoji: d.emoji, type: d.type, types: d.types || [d.type],
    stats: { atk: atk + 20, def: def + 20, spa: spa + 20, spd: spd + 20, spe: spe + 20 },
    ability: id === mon.base ? mon.baseAbility : DATA.ABILITIES[d.abilities?.[0] || d.ability],
  });
  delete mon.used.ability;
  if (source) room.log.push(`${source}で ${d.name}の すがたに かわった!`);
}

function apply(room, fx, me, foe) {
  const t = fx.target === 'foe' ? foe : me;
  if (!t || t.hp <= 0) return;
  if (fx.then === 'stage') {
    t.stages[fx.stat] = Math.max(-6, Math.min(6, t.stages[fx.stat] + fx.value));
    room.log.push(`${fx.name}で ${t.name}の ${LABEL[fx.stat]}が ${fx.value > 0 ? '上がった' : '下がった'}!`);
  } else if (fx.then === 'heal') {
    heal(room, t, fx.value, fx.name);
  } else if (fx.then === 'damage') {
    const hit = Math.min(t.hp, Math.ceil((t.maxHp * fx.value) / 100));
    t.hp -= hit;
    room.log.push(`${fx.name}で ${t.name}は ${hit}ダメージ!`);
    if (t.hp === 0) room.log.push(`${t.name}は たおれた!`);
  } else if (fx.then === 'status') {
    applyStatus(room, t, fx.status);
  } else if (fx.then === 'form') {
    changeForm(room, me, fx.form || me.base, fx.name);
  }
}

function react(room, me, foe, move, when) {
  pick(me, when, null, foe, move).forEach((fx) => apply(room, fx, me, foe));
}

function onEnter(room, p) {
  react(room, active(p), active(room.players.find((x) => x !== p)), null, 'enter');
}

function stat(mon, key, foe) {
  const s = mon.stages[key];
  let v = mon.stats[key] * (s >= 0 ? (2 + s) / 2 : 2 / (2 - s));
  rules(mon, 'passive', 'statMult').forEach((fx) => fx.stat === key && ok(fx, mon, foe) && (v *= fx.value));
  if (key === 'spe' && mon.status === 'まひ') v *= 0.5;
  return v;
}

function doSwitch(room, p, index) {
  const old = active(p);
  changeForm(room, old, old.base);
  old.lockMove = undefined;
  Object.keys(old.stages).forEach((k) => (old.stages[k] = 0));
  p.active = index;
  room.log.push(`${p.name}は ${active(p).name}を くりだした!`);
  onEnter(room, p);
}

function applyStatus(room, mon, status) {
  const immune = { やけど: ['ほのお'], まひ: ['でんき'], どく: ['どく', 'はがね'] };
  if (mon.status || mon.types.some((t) => (immune[status] || []).includes(t)) || rules(mon, 'passive', 'noStatus').some((fx) => ok(fx, mon))) return false;
  mon.status = status;
  if (status === 'ねむり') mon.sleep = 1 + Math.floor(Math.random() * 3);
  room.log.push(status === 'ねむり' ? `${mon.name}は ねむってしまった!` : `${mon.name}は ${status}になった!`);
  return true;
}

function useMove(room, p, foe, choice) {
  const me = active(p);
  const target = active(foe);
  if (me.hp <= 0) return;
  if (me.status === 'ねむり') {
    if (me.sleep > 0) {
      me.sleep--;
      return room.log.push(`${me.name}は ぐうぐう ねむっている`);
    }
    me.status = null;
    room.log.push(`${me.name}は めをさました!`);
  }
  if (me.status === 'まひ' && Math.random() < 0.25) {
    room.log.push(`${me.name}は しびれて うごけない!`);
    return;
  }
  const slot = me.moves[choice.index];
  const move = (slot && MOVES[slot.key]) || STRUGGLE;
  if (slot) slot.pp--;
  if (slot && ['ability', 'item'].some((k) => me[k]?.lock)) me.lockMove = choice.index;
  room.log.push(`${p.name}の ${me.name}の ${move.name}!`);

  if (!move.self && target.hp <= 0) return room.log.push('しかし 相手がいない!');
  if (!move.self && move.acc && Math.random() * 100 >= move.acc) return room.log.push('こうげきは はずれた!');
  const eff = move === STRUGGLE ? 1 : target.types.reduce((v, t) => v * (CHART[move.type][t] ?? 1), 1);

  if (move.cat === '変') {
    if (move.heal) {
      me.hp = Math.min(me.maxHp, me.hp + Math.floor(me.maxHp * move.heal));
      room.log.push(`${me.name}の HPが かいふくした!`);
    } else if (move.stat) {
      const t = move.self ? me : target;
      t.stages[move.stat] = Math.max(-6, Math.min(6, t.stages[move.stat] + move.stage));
      const label = { atk: 'こうげき', def: 'ぼうぎょ', spa: 'とくこう', spd: 'とくぼう', spe: 'すばやさ' }[move.stat];
      room.log.push(`${t.name}の ${label}が ${move.stage > 0 ? '上がった' : '下がった'}!`);
    } else if (eff === 0 || !applyStatus(room, target, move.status)) {
      room.log.push('しかし うまく決まらなかった!');
    }
    return;
  }

  if (eff === 0) return room.log.push(`${target.name}には こうかがないようだ…`);
  const physical = move.cat === '物';
  const a = stat(me, physical ? 'atk' : 'spa', target);
  const d = stat(target, physical ? 'def' : 'spd', me);
  let damage = Math.floor((22 * move.power * a) / d / 50) + 2;
  if (move !== STRUGGLE && me.types.includes(move.type)) damage *= 1.5;
  const mult = [...pick(me, 'attack', 'damageMult', target, move), ...pick(target, 'defend', 'damageMult', me, move)]
    .reduce((v, fx) => v * fx.value, 1);
  if (mult === 0) return room.log.push(`${target.name}には こうかがないようだ…`);
  damage *= mult;
  if (physical && me.status === 'やけど') damage *= 0.5;
  const crit = Math.random() < 1 / 24;
  if (crit) damage *= 1.5;
  damage = Math.max(1, Math.floor(damage * eff * (0.85 + Math.random() * 0.15)));
  if (damage >= target.hp) {
    const e = pick(target, 'defend', 'endure', me, move)[0];
    if (e) {
      damage = target.hp - 1;
      room.log.push(`${target.name}は ${e.name}で こらえた!`);
    }
  }
  const dealt = Math.min(damage, target.hp);
  target.hp -= dealt;

  if (crit) room.log.push('急所に当たった!');
  if (eff > 1) room.log.push('こうかは ばつぐんだ!');
  if (eff < 1) room.log.push('こうかは いまひとつのようだ');
  room.log.push(`${target.name}に ${dealt}ダメージ!`);
  if (move.drain) me.hp = Math.min(me.maxHp, me.hp + Math.ceil(dealt * move.drain));
  if (move === STRUGGLE) me.hp = Math.max(0, me.hp - Math.floor(me.maxHp / 4));
  if (target.hp > 0 && move.status && Math.random() * 100 < move.chance) {
    applyStatus(room, target, move.status);
  }
  [target, me].forEach((x) => x.hp === 0 && room.log.push(`${x.name}は たおれた!`));
  react(room, target, me, move, 'afterHit');
  if (target.hp === 0) react(room, me, target, move, 'ko');
}

function resolveTurn(room) {
  const [a, b] = room.players;
  room.turn++;
  room.log.push(`--- ターン${room.turn} ---`);
  const order = room.players.map((p) => {
    const c = p.choice;
    const slot = c.type === 'move' ? active(p).moves[c.index] : null;
    const priority = c.type === 'switch' ? 6 : (slot && MOVES[slot.key]?.priority) || 0;
    return { p, c, priority, speed: stat(active(p), 'spe', active(room.players.find((x) => x !== p))), rand: Math.random() };
  });
  order.sort((x, y) => y.priority - x.priority || y.speed - x.speed || x.rand - y.rand);

  for (const { p, c } of order) {
    if (!alive(a) || !alive(b)) break;
    if (c.type === 'switch') doSwitch(room, p, c.index);
    else useMove(room, p, p === a ? b : a, c);
  }
  // ターン終了時
  for (const p of room.players) {
    const mon = active(p);
    const rate = { やけど: 16, どく: 8 }[mon.status];
    if (mon.hp <= 0 || !alive(a) || !alive(b)) continue;
    if (rate) {
      mon.hp = Math.max(0, mon.hp - Math.floor(mon.maxHp / rate));
      room.log.push(`${mon.name}は ${mon.status}の ダメージを受けた!`);
      if (mon.hp === 0) room.log.push(`${mon.name}は たおれた!`);
    }
    react(room, mon, active(room.players.find((x) => x !== p)), null, 'turnEnd');
  }
}

// 相手の控えは見せずに、各プレイヤーへ状況を送る
function sendState(room, result) {
  const replacing = room.players.some((p) => active(p).hp <= 0);
  room.players.forEach((p) => {
    const m = active(p);
    m.lockedTo = isLocked(m) ? m.lockMove : null;
  });
  room.players.forEach((p, i) => {
    const foe = room.players[1 - i];
    let need = replacing ? (active(p).hp <= 0 ? 'switch' : 'wait') : 'move';
    if (result) need = 'end';
    else if (p.choice) need = 'wait';
    const f = active(foe);
    io.to(p.id).emit('state', {
      need,
      result: result ? result[i] : null,
      log: room.log,
      me: { name: p.name, active: p.active, team: p.team },
      foe: {
        name: foe.name,
        left: foe.team.filter((x) => x.hp > 0).length,
        mon: { id: f.id, name: f.name, emoji: f.emoji, type: f.type, hp: f.hp, maxHp: f.maxHp, status: f.status },
      },
    });
  });
}

function checkEnd(room) {
  const [a, b] = room.players.map(alive);
  if (a && b) return sendState(room);
  const result = !a && !b ? ['引き分け', '引き分け'] : a ? ['勝ち', '負け'] : ['負け', '勝ち'];
  sendState(room, result);
  rooms.delete(room.code);
}

function validTeam(team) {
  return Array.isArray(team) && team.length === 6 && new Set(team).size === 6 &&
    team.every((id) => Object.hasOwn(MONSTERS, id));
}

io.on('connection', (socket) => {
  socket.emit('data', DATA);
  accounts.attach(socket);
  let room = null;
  let me = null;

  socket.on('join', (d) => {
    if (room && rooms.get(room.code) === room) return;
    if (!socket.user) return socket.emit('problem', 'ログインしてください');
    if ([...rooms.values()].some((x) => x.players.some((p) => p.name === socket.user))) {
      return socket.emit('problem', 'このアカウントはすでに待機中か対戦中です');
    }
    if (!d || !validTeam(d.team)) return socket.emit('problem', 'ばけもんを6体選んでください');
    // 覚える技の中から選んだ1〜4個だけを使う
    const picks = d.team.map((id, i) => {
      const learn = MONSTERS[id].moves;
      const p = Array.isArray(d.moves?.[i]) ? [...new Set(d.moves[i])] : learn.slice(0, 4);
      return p.length >= 1 && p.length <= 4 && p.every((k) => learn.includes(k)) ? p : null;
    });
    if (picks.includes(null)) return socket.emit('problem', '技は1〜4個、覚える技の中から選んでください');
    // 特性は、そのばけもんの候補の中から1つ
    const abils = d.team.map((id, i) => {
      const m = MONSTERS[id];
      const learn = m.abilities || (m.ability ? [m.ability] : []);
      const a = d.abilities?.[i];
      return !a ? learn[0] : learn.includes(a) ? a : null;
    });
    if (abils.includes(null)) return socket.emit('problem', '特性が正しくありません');
    const code = String(d.room || '').trim().slice(0, 20);
    if (!code) return socket.emit('problem', '合言葉を入力してください');
    let r = rooms.get(code);
    if (r && r.players.length >= 2) return socket.emit('problem', 'その部屋は満員です');
    if (!r) rooms.set(code, (r = { code, players: [], log: [], turn: 0 }));
    const name = socket.user;
    me = { id: socket.id, name, team: d.team.map((id, i) => createMon(id, d.items?.[i], picks[i], abils[i])), active: 0, choice: null };
    room = r;
    r.players.push(me);
    if (r.players.length === 1) return socket.emit('waiting', code);
    r.log.push('対戦スタート!');
    r.players.forEach((p) => r.log.push(`${p.name}は ${active(p).name}を くりだした!`));
    r.players.forEach((p) => onEnter(r, p));
    sendState(r);
  });

  socket.on('action', (c) => {
    if (!c || !room || rooms.get(room.code) !== room || room.players.length < 2 || me.choice) return;
    const mon = active(me);
    const replacing = room.players.some((p) => active(p).hp <= 0);
    const canSwitch = c.type === 'switch' && Number.isInteger(c.index) &&
      c.index !== me.active && me.team[c.index]?.hp > 0;
    const locked = isLocked(mon);
    const noPp = (locked ? [mon.moves[mon.lockMove]] : mon.moves).every((s) => s.pp <= 0);
    const canMove = c.type === 'move' &&
      (noPp ? c.index === -1 : (!locked || c.index === mon.lockMove) && mon.moves[c.index]?.pp > 0);

    if (replacing) {
      if (mon.hp > 0 || !canSwitch) return;
      doSwitch(room, me, c.index);
      return sendState(room);
    }
    if (!canSwitch && !canMove) return;
    me.choice = { type: c.type, index: c.index };
    if (!room.players.every((p) => p.choice)) return sendState(room);
    resolveTurn(room);
    room.players.forEach((p) => (p.choice = null));
    checkEnd(room);
  });

  socket.on('disconnect', () => {
    if (!room || rooms.get(room.code) !== room) return;
    rooms.delete(room.code);
    room.players.filter((p) => p !== me).forEach((p) => io.to(p.id).emit('left'));
  });
});

const PORT = process.env.PORT || 3000;
accounts.ready
  .then(() => server.listen(PORT, () => console.log(`http://localhost:${PORT} を開いてください`)))
  .catch((e) => { console.error('起動に失敗しました', e); process.exit(1); });
