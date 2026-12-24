// ここを書き換えると、ばけもんや技を追加・調整できます
const TYPES = ['火', '水', '草', '雷', '岩', '風', '無'];

// CHART[攻撃タイプ][防御タイプ] = 倍率(書いていない組み合わせは1倍)
const CHART = {
  火: { 草: 2, 火: 0.5, 水: 0.5, 岩: 0.5 },
  水: { 火: 2, 岩: 2, 水: 0.5, 草: 0.5 },
  草: { 水: 2, 岩: 2, 火: 0.5, 草: 0.5, 風: 0.5 },
  雷: { 水: 2, 風: 2, 雷: 0.5, 草: 0.5, 岩: 0 },
  岩: { 火: 2, 風: 2, 雷: 2, 水: 0.5, 草: 0.5 },
  風: { 草: 2, 岩: 0.5, 雷: 0.5 },
  無: { 岩: 0.5 },
};

// cat: 物(こうげき/ぼうぎょ) 特(とくこう/とくぼう) 変(変化技)
const m = (name, type, cat, power, acc, pp, extra = {}) =>
  ({ name, type, cat, power, acc, pp, ...extra });

const MOVES = {
  tackle: m('たいあたり', '無', '物', 40, 100, 35),
  quick: m('さきがけ', '無', '物', 40, 100, 30, { priority: 1 }),
  slam: m('どすこい', '無', '物', 85, 100, 15, { status: 'まひ', chance: 30 }),
  rage: m('きあいため', '無', '変', 0, 100, 20, { stat: 'atk', stage: 2, self: true }),
  focus: m('めいそう', '無', '変', 0, 100, 20, { stat: 'spa', stage: 2, self: true }),
  scare: m('おどかし', '無', '変', 0, 100, 20, { stat: 'def', stage: -1 }),
  rest: m('ひとやすみ', '無', '変', 0, 100, 10, { heal: 0.5, self: true }),
  ember: m('ひのたま', '火', '特', 65, 100, 20, { status: 'やけど', chance: 10 }),
  blaze: m('ごうか', '火', '特', 110, 85, 5, { status: 'やけど', chance: 10 }),
  scorch: m('あぶり', '火', '変', 0, 85, 15, { status: 'やけど', chance: 100 }),
  splash: m('みずでっぽう', '水', '特', 60, 100, 25),
  wave: m('おおなみ', '水', '特', 95, 90, 10),
  slice: m('みずぎり', '水', '物', 80, 100, 15),
  leaf: m('はっぱぎり', '草', '物', 70, 95, 20),
  drain: m('すいとり', '草', '特', 60, 100, 15, { drain: 0.5 }),
  spore: m('どくのこな', '草', '変', 0, 90, 20, { status: 'どく', chance: 100 }),
  zap: m('でんげき', '雷', '特', 90, 100, 15, { status: 'まひ', chance: 10 }),
  numb: m('しびれなみ', '雷', '変', 0, 90, 20, { status: 'まひ', chance: 100 }),
  rock: m('いわおとし', '岩', '物', 75, 90, 10),
  boulder: m('だいがんせき', '岩', '物', 100, 80, 5),
  gust: m('かまいたち', '風', '物', 80, 95, 15),
  tornado: m('たつまき', '風', '特', 70, 100, 20),
};

// stats: [HP, こうげき, ぼうぎょ, とくこう, とくぼう, すばやさ]
const b = (name, emoji, type, stats, moves) => ({ name, emoji, type, stats, moves });

const MONSTERS = {
  
};

module.exports = { TYPES, CHART, MOVES, MONSTERS };
