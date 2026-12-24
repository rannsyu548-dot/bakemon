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
  
};

// stats: [HP, こうげき, ぼうぎょ, とくこう, とくぼう, すばやさ]
const b = (name, emoji, type, stats, moves) => ({ name, emoji, type, stats, moves });

const MONSTERS = {
  
};

module.exports = { TYPES, CHART, MOVES, MONSTERS };
