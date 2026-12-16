/* SportWire Studio — библиотека компонентов и модулей */

const L = (x1, y1, x2, y2, c) => '<line class="' + (c || 's-line') + '" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"/>';
const R = (x, y, w, h, c, rx) => '<rect class="' + (c || 's-box') + '" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + (rx || 0) + '"/>';
const C = (x, y, r, c) => '<circle class="' + (c || 's-line') + '" cx="' + x + '" cy="' + y + '" r="' + r + '"/>';
const P = (d, c) => '<path class="' + (c || 's-line') + '" d="' + d + '"/>';
const T = (x, y, txt, c, a) => '<text class="' + (c || 's-text') + '" x="' + x + '" y="' + y + '" text-anchor="' + (a || 'middle') + '">' + txt + '</text>';

const PANEL_W = 220, PANEL_HEADER = 50, PANEL_ROW = 15;
function panelH(n) { return PANEL_HEADER + n * PANEL_ROW + 8; }
function panelPinY(i) { return PANEL_HEADER + i * PANEL_ROW + PANEL_ROW / 2; }

const LIB = {};
const CAT_ORDER = ['Питание', 'Коммутация', 'Управление', 'Исполнители', 'Датчики', 'Пассивные элементы', 'Соединитель', 'Наконечники', 'Концы проводов', 'Пользовательские'];
const PREFIX = {};

function def(o) { LIB[o.id] = o; if (o.prefix) PREFIX[o.id] = o.prefix; }

const E = { x: 1, y: 0 }, Wd = { x: -1, y: 0 }, N = { x: 0, y: -1 }, S = { x: 0, y: 1 };

/* ---------------- Питание ---------------- */
def({
  id: 'battery', name: 'АКБ 12 В', short: 'АКБ', cat: 'Питание', prefix: 'G', w: 84, h: 56,
  pins: [
    { id: '+', x: 84, y: 16, dir: E, label: '+', role: 'power' },
    { id: '-', x: 84, y: 40, dir: E, label: '−', role: 'ground' }
  ],
  sym: () => R(6, 6, 44, 44, 's-box', 3) +
    L(52, 16, 84, 16) + L(52, 40, 84, 40) +
    P('M14 20h28M20 26h16M14 32h28M20 38h16', 's-line') +
    T(63, 12, '+', 's-text-sm') + T(63, 52, '−', 's-text-sm')
});

def({
  id: 'ground', name: 'Масса', short: 'Масса', cat: 'Питание', prefix: 'M', w: 46, h: 36,
  pins: [{ id: '1', x: 23, y: 0, dir: N, label: '', role: 'ground' }],
  sym: () => L(23, 0, 23, 9) + L(8, 10, 38, 10) + L(12, 16, 34, 16) + L(17, 22, 29, 22) + L(21, 28, 25, 28)
});

def({
  id: 'fuse', name: 'Предохранитель', short: 'Предохр.', cat: 'Питание', prefix: 'F', w: 66, h: 26,
  pins: [
    { id: '1', x: 0, y: 13, dir: Wd, label: '', role: 'power' },
    { id: '2', x: 66, y: 13, dir: E, label: '', role: 'power' }
  ],
  sym: () => L(0, 13, 8, 13) + R(8, 4, 50, 18, 's-box', 2) + L(8, 13, 58, 13) + L(58, 13, 66, 13)
});

def({
  id: 'fusebox', name: 'Блок предохранителей', short: 'Блок пред.', cat: 'Питание', prefix: 'FB', w: PANEL_W, h: panelH(4), panel: true,
  pins: [
    { id: 'in', x: 0, y: 22, dir: Wd, label: '', role: 'power' },
    { id: 'o1', x: 134, y: 22, dir: E, label: '1', role: 'power' },
    { id: 'o2', x: 134, y: 50, dir: E, label: '2', role: 'power' },
    { id: 'o3', x: 134, y: 78, dir: E, label: '3', role: 'power' }
  ],
  icon: () => R(4, 4, 32, 26, 's-box', 3) + R(9, 9, 22, 5, 's-fill', 1) + L(9, 11.5, 31, 11.5) + R(9, 18, 22, 5, 's-fill', 1) + L(9, 20.5, 31, 20.5),
  sym: () => '<rect class="s-box" x="4" y="4" width="126" height="88" rx="4" stroke-dasharray="5 4"/>' +
    T(67, 16, 'БЛОК ПРЕДОХРАНИТЕЛЕЙ', 's-text-sm') +
    [22, 50, 78].map(y => R(16, y - 8, 40, 16, 's-box', 2) + L(16, y, 56, y) + L(56, y, 134, y)).join('') +
    L(0, 22, 16, 22)
});

def({
  id: 'terminal', name: 'Клемма', short: 'Клемма', cat: 'Питание', prefix: 'X', w: 64, h: 30,
  pins: [
    { id: '1', x: 0, y: 15, dir: Wd, label: '', role: 'power' },
    { id: '2', x: 64, y: 15, dir: E, label: '', role: 'power' }
  ],
  sym: () => L(0, 15, 16, 15) + L(48, 15, 64, 15) + C(32, 15, 12, 's-box') + C(32, 15, 4, 's-accent')
});

def({
  id: 'splice', name: 'Скрутка', short: 'Скрутка', cat: 'Питание', prefix: 'SP', w: 30, h: 30,
  pins: [
    { id: 'n', x: 15, y: 0, dir: N, label: '', role: 'power' },
    { id: 'e', x: 30, y: 15, dir: E, label: '', role: 'power' },
    { id: 's', x: 15, y: 30, dir: S, label: '', role: 'power' },
    { id: 'w', x: 0, y: 15, dir: Wd, label: '', role: 'power' }
  ],
  sym: () => L(0, 15, 30, 15) + L(15, 0, 15, 30) + C(15, 15, 5, 's-fill')
});

/* ---------------- Коммутация ---------------- */
def({
  id: 'relay', name: 'Реле 4-контактное', short: 'Реле', cat: 'Коммутация', prefix: 'K', w: 88, h: 78,
  pins: [
    { id: '85', x: 0, y: 18, dir: Wd, label: '85', role: 'signal' },
    { id: '86', x: 0, y: 58, dir: Wd, label: '86', role: 'signal' },
    { id: '30', x: 88, y: 16, dir: E, label: '30', role: 'power' },
    { id: '87', x: 88, y: 44, dir: E, label: '87', role: 'load' }
  ],
  sym: () => R(2, 2, 84, 74, 's-box', 4) +
    R(10, 16, 24, 46, 's-box', 2) +
    P('M22 22l-6 6 12 6-6 6 12 6', 's-accent') +
    L(88, 16, 72, 16) + C(64, 24, 3.5, 's-fill') + L(64, 24, 76, 40) +
    L(88, 44, 78, 44) + L(76, 40, 78, 44) +
    L(0, 18, 10, 18) + L(10, 18, 10, 16) + L(0, 58, 10, 58) + L(10, 58, 10, 62)
});

def({
  id: 'relay5', name: 'Реле 5-контактное', short: 'Реле 5к', cat: 'Коммутация', prefix: 'K', w: 88, h: 88,
  pins: [
    { id: '85', x: 0, y: 18, dir: Wd, label: '85', role: 'signal' },
    { id: '86', x: 0, y: 62, dir: Wd, label: '86', role: 'signal' },
    { id: '30', x: 88, y: 16, dir: E, label: '30', role: 'power' },
    { id: '87', x: 88, y: 42, dir: E, label: '87', role: 'load' },
    { id: '87a', x: 88, y: 68, dir: E, label: '87a', role: 'load' }
  ],
  sym: () => R(2, 2, 84, 84, 's-box', 4) +
    R(10, 20, 24, 46, 's-box', 2) + P('M22 26l-6 6 12 6-6 6 12 6', 's-accent') +
    L(88, 16, 72, 16) + C(64, 24, 3.5, 's-fill') + L(64, 24, 76, 40) + L(76, 40, 78, 42) + L(88, 42, 78, 42) +
    L(88, 68, 78, 68) + L(78, 68, 76, 64) +
    L(0, 18, 10, 18) + L(10, 18, 10, 20) + L(0, 62, 10, 62) + L(10, 62, 10, 66)
});

def({
  id: 'switch', name: 'Выключатель', short: 'Выключатель', cat: 'Коммутация', prefix: 'S', w: 66, h: 34,
  pins: [
    { id: '1', x: 0, y: 17, dir: Wd, label: '', role: 'signal' },
    { id: '2', x: 66, y: 17, dir: E, label: '', role: 'signal' }
  ],
  sym: () => L(0, 17, 14, 17) + C(16, 17, 2.5, 's-fill') + L(18, 15, 46, 5) + C(49, 17, 2.5, 's-fill') + L(51, 17, 66, 17)
});

def({
  id: 'button', name: 'Кнопка', short: 'Кнопка', cat: 'Коммутация', prefix: 'SB', w: 66, h: 44,
  pins: [
    { id: '1', x: 0, y: 24, dir: Wd, label: '', role: 'signal' },
    { id: '2', x: 66, y: 24, dir: E, label: '', role: 'signal' }
  ],
  sym: () => L(0, 24, 14, 24) + C(16, 24, 2.5, 's-fill') + L(18, 22, 46, 12) + C(49, 24, 2.5, 's-fill') + L(51, 24, 66, 24) +
    L(24, 5, 41, 5) + L(32.5, 5, 32.5, 11)
});

def({
  id: 'ignition', name: 'Замок зажигания', short: 'Замок заж.', cat: 'Коммутация', prefix: 'S', w: PANEL_W, h: panelH(4), panel: true,
  pins: [
    { id: '30', x: 0, y: 20, dir: Wd, label: '30', role: 'power' },
    { id: '15', x: 96, y: 20, dir: E, label: '15', role: 'power' },
    { id: 'acc', x: 96, y: 48, dir: E, label: 'ACC', role: 'signal' },
    { id: '50', x: 96, y: 76, dir: E, label: '50', role: 'signal' }
  ],
  icon: () => C(20, 17, 13, 's-line') + C(20, 17, 3, 's-fill') + P('M20 8v6M20 20v6M11 17h6M23 17h6', 's-dim'),
  sym: () => R(8, 8, 80, 80, 's-box', 40) + C(48, 48, 22, 's-line') + C(48, 48, 6, 's-fill') +
    P('M48 26v10M48 60v10M26 48h10M60 48h10', 's-dim') + T(48, 52, 'KEY', 's-text-sm')
});

/* ---------------- Управление ---------------- */
def({
  id: 'ecu', name: 'ЭБУ', short: 'ЭБУ', cat: 'Управление', prefix: 'A', w: PANEL_W, h: panelH(8), panel: true,
  pins: [
    { id: 'A1', x: 0, y: 40, dir: Wd, label: 'A1', role: 'signal' },
    { id: 'A2', x: 0, y: 80, dir: Wd, label: 'A2', role: 'signal' },
    { id: 'A3', x: 0, y: 120, dir: Wd, label: 'A3', role: 'signal' },
    { id: 'A4', x: 0, y: 160, dir: Wd, label: 'A4', role: 'signal' },
    { id: 'B1', x: 150, y: 40, dir: E, label: 'B1', role: 'signal' },
    { id: 'B2', x: 150, y: 80, dir: E, label: 'B2', role: 'signal' },
    { id: 'B3', x: 150, y: 120, dir: E, label: 'B3', role: 'signal' },
    { id: 'B4', x: 150, y: 160, dir: E, label: 'B4', role: 'signal' }
  ],
  icon: () => R(3, 4, 34, 26, 's-box', 3) + L(9, 12, 15, 12) + L(9, 18, 15, 18) + L(9, 24, 15, 24) + L(25, 12, 31, 12) + L(25, 18, 31, 18) + L(25, 24, 31, 24) + C(20, 17, 2.5, 's-accent'),
  sym: () => R(8, 8, 134, 174, 's-box', 6) + R(8, 8, 134, 34, 's-fill', 6) +
    T(75, 30, 'ЭБУ', 's-text') + T(75, 96, 'ENGINE', 's-hint') + T(75, 110, 'CONTROL', 's-hint') +
    T(75, 132, 'UNIT', 's-hint') +
    L(22, 150, 128, 150, 's-dim') + L(22, 160, 128, 160, 's-dim') + L(22, 170, 128, 170, 's-dim')
});

def({
  id: 'connector', name: 'Разъём', short: 'Разъём', cat: 'Управление', prefix: 'X', w: PANEL_W, h: panelH(4), panel: true,
  pins: [
    { id: '1', x: 0, y: 26, dir: Wd, label: '1', role: 'signal' },
    { id: '2', x: 0, y: 86, dir: Wd, label: '2', role: 'signal' },
    { id: '3', x: 80, y: 26, dir: E, label: '3', role: 'signal' },
    { id: '4', x: 80, y: 86, dir: E, label: '4', role: 'signal' }
  ],
  icon: () => R(5, 3, 30, 28, 's-box', 3) + C(13, 10, 1.8, 's-fill') + C(27, 10, 1.8, 's-fill') + C(13, 17, 1.8, 's-fill') + C(27, 17, 1.8, 's-fill') + C(13, 24, 1.8, 's-fill') + C(27, 24, 1.8, 's-fill') + L(0, 10, 5, 10) + L(35, 10, 40, 10),
  sym: () => R(12, 8, 56, 96, 's-box', 5) + T(40, 40, 'X', 's-text') +
    P('M22 52h36M22 60h36M22 68h36', 's-dim') +
    L(0, 26, 12, 26) + L(0, 86, 12, 86) + L(68, 26, 80, 26) + L(68, 86, 80, 86)
});

/* ---------------- PDM30 ---------------- */
/* Группировка контактов PDM30 по PDF (стр. 2–3, eDash v1.5).
   Выходы сгруппированы по номинальному току; силовые выходы занимают несколько пинов
   разъёма: 20А — 2 пина, 25А — 3 пина, 10А PWM — 2 пина; выходы 8А — по одному пину. */
const PDM30_GROUPS = [
  {
    key: '20a', title: 'Выходы 20А', short: '20А', kind: 'output', amp: 20, color: '#d0503f',
    note: 'Силовые выходы 20 А. Группировка нужна, если потребителю требуется ток больше номинального тока одного выхода. Выходы 20 А можно группировать только с выходами 20 А.',
    outputs: [
      { num: 1, pins: ['A1', 'A10'] },
      { num: 3, pins: ['A7', 'A16'] },
      { num: 4, pins: ['A9', 'A17'] },
      { num: 5, pins: ['B1', 'B10'] },
      { num: 6, pins: ['B3', 'B12'] },
      { num: 8, pins: ['B9', 'B17'] }
    ]
  },
  {
    key: '25a', title: 'Выходы 25А', short: '25А', kind: 'output', amp: 25, color: '#d0503f',
    note: 'Силовые выходы 25 А. Группируются только с силовыми выходами 20 А / 25 А.',
    outputs: [
      { num: 2, pins: ['A3', 'A11', 'A12'] },
      { num: 7, pins: ['B7', 'B15', 'B16'] }
    ]
  },
  {
    key: 'pwm', title: 'Выходы 10А PWM', short: '10А PWM', kind: 'output', amp: 10, pwm: true, color: '#c040b2',
    note: 'Выходы 10 А с ШИМ. Группировка выходов PWM не допускается.',
    outputs: [
      { num: 29, pins: ['A18', 'A19'] },
      { num: 30, pins: ['B24', 'B25'] }
    ]
  },
  {
    key: '8a', title: 'Выходы 8А', short: '8А', kind: 'output', amp: 8, color: '#b99a2e',
    note: 'Выходы 8 А. Группируются только с выходами 8 А. Не рекомендуется для мотора печки, вентиляторов, крупных соленоидов и стартера.',
    outputs: [
      { num: 9, pins: ['A2'] }, { num: 10, pins: ['A4'] }, { num: 11, pins: ['A5'] }, { num: 12, pins: ['A6'] },
      { num: 13, pins: ['A8'] }, { num: 14, pins: ['A26'] }, { num: 15, pins: ['A28'] }, { num: 16, pins: ['A30'] },
      { num: 17, pins: ['A32'] }, { num: 18, pins: ['A34'] },
      { num: 19, pins: ['B2'] }, { num: 20, pins: ['B4'] }, { num: 21, pins: ['B5'] }, { num: 22, pins: ['B6'] },
      { num: 23, pins: ['B8'] }, { num: 24, pins: ['B26'] }, { num: 25, pins: ['B28'] }, { num: 26, pins: ['B30'] },
      { num: 27, pins: ['B32'] }, { num: 28, pins: ['B34'] }
    ]
  },
  {
    key: 'inputs', title: 'Входы', short: 'Вход', kind: 'input', color: '#9aa4ad',
    note: 'Входы 1–10: подтяжка к питанию или к 0V (настраивается). Входы 11–20: подтяжка только к питанию. Вход #20 — служебный (сброс пароля Wi-Fi). Для размыкателя — вход 15 (пин A15) или вход 14 (пин B11).',
    outputs: [
      { num: 1, pins: ['A33'] }, { num: 2, pins: ['A22'] }, { num: 3, pins: ['B21'] }, { num: 4, pins: ['B20'] },
      { num: 5, pins: ['B19'] }, { num: 6, pins: ['B29'] }, { num: 7, pins: ['B22'] }, { num: 8, pins: ['B23'] },
      { num: 9, pins: ['B31'] }, { num: 10, pins: ['B33'] }, { num: 11, pins: ['B27'] }, { num: 12, pins: ['B18'] },
      { num: 13, pins: ['B13'] }, { num: 14, pins: ['B11'] }, { num: 15, pins: ['A15'] }, { num: 16, pins: ['A24'] },
      { num: 17, pins: ['A23'] }, { num: 18, pins: ['A27'] }, { num: 19, pins: ['A31'] }, { num: 20, pins: ['A25'], service: true }
    ]
  },
  {
    key: 'can', title: 'CAN', short: 'CAN', kind: 'bus', color: '#3fae4a',
    note: 'CAN-шина. Терминатор внутри подключён к CAN Low через резистор 120 Ом; снаружи подключается к CAN High, когда нужен терминатор со стороны PDM30.',
    pins: [
      { id: 'A20', name: 'CAN High', note: 'CAN-шина High. Для связи с кейпадом, ECU или eDash. К линии CAN High при необходимости подключается пин терминирования.' },
      { id: 'A21', name: 'CAN Low', note: 'CAN-шина Low. Для связи с кейпадом, ECU или eDash.' },
      { id: 'A29', name: 'CAN terminator', note: 'Терминатор шины CAN. Внутри подключён к CAN Low через резистор 120 Ом; снаружи подключается к линии CAN High, когда нужен терминатор со стороны PDM30.' }
    ]
  },
  {
    key: 'gnd', title: '0V (GND)', short: 'GND', kind: 'gnd', color: '#3f6fd8',
    note: 'Земля 0 В. ОБЯЗАТЕЛЬНО подключать оба пина GND (A13 и B14) — либо к блоку двигателя, либо к кузову. Разделять их запрещается.',
    pins: [
      { id: 'A13', name: '0V (GND)' },
      { id: 'B14', name: '0V (GND)' }
    ]
  },
  {
    key: 'reserve', title: 'Резерв', short: 'Резерв', kind: 'reserve', color: '#6b7785',
    note: 'Резерв. Не использовать.',
    pins: [
      { id: 'A14', name: 'Резерв (не использовать)' }
    ]
  }
];
function pdmPlural(n, one, few, many) {
  var n10 = n % 10, n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return one;
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
  return many;
}
const PDM30_PIN_INFO = {};
PDM30_GROUPS.forEach(function (g) {
  g.items = [];
  if (g.outputs) {
    g.outputs.forEach(function (o) {
      var label = g.kind === 'input'
        ? ('Вход #' + o.num + (o.service ? ' (Служебный вход)' : ''))
        : ('Выход ' + g.amp + 'А' + (g.pwm ? ' PWM' : '') + ' #' + o.num);
      g.items.push({ num: o.num, label: label, pins: o.pins.slice() });
      var share = o.pins.length > 1 ? ('Занимает ' + o.pins.length + ' ' + pdmPlural(o.pins.length, 'пин', 'пина', 'пинов') + ' разъёма: ' + o.pins.join(' + ') + '. ') : '';
      o.pins.forEach(function (pid) {
        var note;
        if (g.kind === 'input') {
          if (o.num === 20) {
            note = 'Вход 20 — служебный: сброс пароля Wi-Fi. Подайте GND на этот вход и включите PDM30, удерживая GND 15–20 с. Если снять GND сразу после включения — пароль не сбросится, а PDM30 загрузится в режим установки обновлений.';
          } else {
            note = 'Вход ' + o.num + '. ' + (o.num <= 10 ? 'Подтяжка к питанию или к 0V (настраивается).' : 'Подтяжка только к питанию (входы 11–20).');
            if (o.num === 14 || o.num === 15) note += ' Для функции размыкателя использовать вход 15 (пин A15) или вход 14 (пин B11).';
          }
        } else if (g.pwm) {
          note = 'Выход 10 А с ШИМ (PWM). ' + share + 'Группировка выходов PWM не допускается.';
        } else if (g.amp === 8) {
          note = 'Выход 8 А. Не рекомендуется для мотора печки, вентиляторов, крупных соленоидов и стартера. Группируется только с выходами 8 А.';
        } else if (g.amp === 25) {
          note = 'Выход 25 А (силовой). ' + share + 'Группируется только с силовыми выходами 20 А / 25 А.';
        } else {
          note = 'Выход 20 А (силовой). ' + share + 'Группируется только с выходами 20 А.';
        }
        PDM30_PIN_INFO[pid] = {
          name: label, note: note, group: g.key, groupTitle: g.title, groupShort: g.short, groupColor: g.color,
          kind: g.kind, amp: g.amp == null ? null : g.amp, pwm: !!g.pwm, out: o.num, outPins: o.pins.slice(), outShared: o.pins.length > 1
        };
      });
    });
  } else {
    (g.pins || []).forEach(function (e) {
      g.items.push({ num: null, label: e.name, pins: [e.id] });
      PDM30_PIN_INFO[e.id] = {
        name: e.name, note: e.note || g.note || '', group: g.key, groupTitle: g.title, groupShort: g.short, groupColor: g.color,
        kind: g.kind, amp: null, pwm: false, out: null, outPins: [e.id], outShared: false
      };
    });
  }
});
function pdmPinSeq(prefix) {
  var arr = [];
  for (var i = 1; i <= 34; i++) {
    arr.push(PDM30_PIN_INFO[prefix + i] || { name: '—', note: '' });
  }
  return arr;
}
function pdmPinColor(name) {
  var s = String(name);
  if (/Выход 20|Выход 25/.test(s)) return '#d0503f';
  if (/Выход 8/.test(s)) return '#b99a2e';
  if (/PWM/.test(s)) return '#c040b2';
  if (/CAN/.test(s)) return '#3fae4a';
  if (/0V|GND/.test(s)) return '#3f6fd8';
  if (/Вход/.test(s)) return '#9aa4ad';
  return '#39434d';
}
function buildPdmFace(prefix, names, ox, oy, fw, fh) {
  var rows = [9, 8, 8, 9], pins = [], k = 0;
  for (var r = 0; r < rows.length; r++) {
    var n = rows[r];
    var y = oy + 40 + r * ((fh - 78) / 3);
    for (var i = 0; i < n; i++) {
      var x = ox + 22 + i * ((fw - 44) / (n - 1));
      var d = names[k] || {};
      var nm = typeof d === 'string' ? d : (d.name || '');
      var idx = (prefix === 'A' ? 0 : 34) + k;
      pins.push({
        id: prefix + (k + 1), x: x, y: y, dir: prefix === 'A' ? Wd : E,
        tx: 554, ty: 27.5 + idx * 8.7,
        label: String(k + 1), name: nm, role: 'signal', color: pdmPinColor(nm),
        note: (typeof d === 'object' && d.note) || ''
      });
      k++;
    }
  }
  return pins;
}
/* Разъёмы A и B — TE AMP SUPERSEAL 1.0 Plug Housing 34 pos (SINGLE) по чертежу TE C-2389578, лист 1:
   A — 2389578-1 (Coding 1, один вырез под нижним рядом), B — 2389578-2 (Coding 2, два выреза).
   Поле гнёзд: 4 ряда 9/8/8/9, ряды 2–3 сдвинуты на полшага, шаг 3 мм (16.8 ед.),
   межрядный шаг 24.2 ед., нумерация слева направо 1…34. */
function buildSuperSeal34(prefix, names, colorFn, tx) {
  var rows = [9, 8, 8, 9], pins = [], k = 0;
  var cx = prefix === 'A' ? 120 : 351, y0 = 83, pitchX = 16.8, pitchY = 24.2;
  var base = prefix === 'A' ? 0 : 34;
  for (var r = 0; r < rows.length; r++) {
    var n = rows[r];
    var y = y0 + r * pitchY;
    for (var i = 0; i < n; i++) {
      var x = cx + (i - (n - 1) / 2) * pitchX;
      var d = names[k] || {};
      var nm = typeof d === 'string' ? d : (d.name || '');
      var hasGrp = d && typeof d === 'object' && d.group;
      var pin = {
        id: prefix + (k + 1), x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, dir: E,
        label: String(k + 1), name: nm, role: 'signal', color: (hasGrp && d.groupColor) || colorFn(nm),
        note: (typeof d === 'object' && d.note) || ''
      };
      if (hasGrp) {
        pin.group = d.group; pin.groupTitle = d.groupTitle; pin.groupShort = d.groupShort; pin.groupColor = d.groupColor;
        pin.kind = d.kind; pin.amp = d.amp; pin.pwm = d.pwm; pin.out = d.out;
        pin.outPins = d.outPins ? d.outPins.slice() : null; pin.outShared = !!d.outShared;
      }
      if (tx != null) { pin.tx = tx; pin.ty = 27.5 + (base + k) * 8.7; }
      pins.push(pin);
      k++;
    }
  }
  return pins;
}
const PDM30_PINS = buildSuperSeal34('A', pdmPinSeq('A'), pdmPinColor, 554)
  .concat(buildSuperSeal34('B', pdmPinSeq('B'), pdmPinColor, 554));
def({
  id: 'pdm30', name: 'PDM30', short: 'PDM30', cat: 'Управление', prefix: 'PDM',
  w: 430, h: 790, previewW: 472, previewH: 238, panel: true, face: true, table: true, pins: PDM30_PINS,
  groups: PDM30_GROUPS, tableW: 196,
  legacyPinDefaults: {
    A1: 'Выход 20А #1', A2: 'Выход 8A #9', A3: 'Выход 10A PWM #30', A4: 'Выход 8A #10', A5: 'Выход 8A #11', A6: 'Выход 8A #12',
    A7: 'Выход 20А #3', A8: 'Выход 8A #13', A9: 'Выход 20А #4', A10: '—', A11: 'Выход 25А #2', A12: '—', A13: '0V (GND)',
    A14: 'резерв', A15: 'Вход #15', A16: '—', A17: '—', A18: '—', A19: 'Выход 10A PWM #29', A20: 'CAN High', A21: 'CAN Low',
    A22: 'Вход #2', A23: 'Вход #17', A24: 'Вход #16', A25: 'Вход #20 (служ.)', A26: 'Выход 8A #14', A27: 'Вход #18',
    A28: 'Выход 8A #15', A29: 'CAN terminator', A30: 'Выход 8A #16', A31: 'Вход #19', A32: 'Выход 8A #17', A33: 'Вход #1', A34: 'Выход 8A #18',
    B1: 'Выход 20А #5', B2: 'Выход 8A #19', B3: 'Выход 20А #6', B4: 'Выход 8A #20', B5: 'Выход 8A #21', B6: 'Выход 8A #22',
    B7: 'Выход 25А #7', B8: 'Выход 8A #23', B9: '—', B10: '—', B11: 'Вход #14', B12: '—', B13: 'Вход #13', B14: '0V (GND)',
    B15: '—', B16: '—', B17: '—', B18: 'Вход #12', B19: 'Вход #5', B20: 'Вход #4', B21: 'Вход #3', B22: 'Вход #7', B23: 'Вход #8',
    B24: '—', B25: '—', B26: 'Выход 8A #24', B27: 'Вход #11', B28: 'Выход 8A #25', B29: 'Вход #6', B30: 'Выход 8A #26',
    B31: 'Вход #9', B32: 'Выход 8A #27', B33: 'Вход #10', B34: 'Выход 8A #28'
  },
  icon: () => R(2, 4, 16, 26, 's-box', 4) + C(6, 11, 1.6, 's-fill') + C(6, 17, 1.6, 's-fill') + C(6, 23, 1.6, 's-fill') +
    C(13, 11, 1.6, 's-fill') + C(13, 17, 1.6, 's-fill') + C(13, 23, 1.6, 's-fill') +
    R(22, 4, 16, 26, 's-box', 4) + C(26, 11, 1.6, 's-fill') + C(26, 17, 1.6, 's-fill') + C(26, 23, 1.6, 's-fill') +
    C(33, 11, 1.6, 's-fill') + C(33, 17, 1.6, 's-fill') + C(33, 23, 1.6, 's-fill'),
  sym: () => '',
  pinDefaults: PDM30_PINS.reduce(function (o, p) { o[p.id] = p.name; return o; }, {})
});

/* ---------------- Link G4X Fury ---------------- */
var FURY_A = [
  { name: 'Inj 4', note: 'Форсунка 4. Подключайте Inj 1 → цилиндр 1, Inj 2 → цилиндр 2 и т.д. Свободные каналы Inj можно использовать как вспомогательные выходы.' },
  { name: 'Inj 3', note: 'Форсунка 3. Инжекторный выход, низкоомный драйвер. Подключайте Inj 1 → цилиндр 1, Inj 2 → цилиндр 2 и т.д.' },
  { name: 'Inj 2', note: 'Форсунка 2. Свободные Inj-каналы можно использовать как вспомогательные выходы.' },
  { name: 'Inj 1', note: 'Форсунка 1. Подключайте Inj 1 → цилиндр 1, Inj 2 → цилиндр 2 и т.д.' },
  { name: '+14V', note: 'Питание ЭБУ от АКБ (14 В). Подключается к плюсу через главный предохранитель.' },
  { name: '+8V', note: '+8 В питание датчиков (например TPS и MAP). Не перегружать, суммарный ток ограничен.' },
  { name: 'Shield/Gnd', note: 'Экран и земля сигналов. Общая земля аналоговых/цифровых сигналов.' },
  { name: 'Trig 1', note: 'Датчик угла коленвала (кривошипа): релюктор, индуктивный, оптический или датчик Холла.' },
  { name: 'Trig 2', note: 'Датчик угла распределительного вала (второй триггер): релюктор, индуктивный, оптический или Холла.' },
  { name: 'Ign 4', note: 'Зажигание (канал 4). Свободные Ign-каналы можно использовать как вспомогательные выходы.' },
  { name: 'Ign 3', note: 'Зажигание (канал 3). Повторитель/катушка.' },
  { name: 'Ign 2', note: 'Зажигание (канал 2). Низкоомный драйвер.' },
  { name: 'Ign 1', note: 'Зажигание (канал 1). Низкоомный драйвер катушки.' },
  { name: 'An Volt 4', note: 'Аналоговый вход 0–5 В (MAP, TPS и т.п.).' },
  { name: 'Temp 1', note: 'Аналоговый вход температуры 1. Терморезистор, подтяжка выбирается (есть/нет).' },
  { name: 'Temp 2', note: 'Аналоговый вход температуры 2. Терморезистор, подтяжка выбирается (есть/нет).' },
  { name: 'An Volt 1', note: 'Аналоговый вход 0–5 В (например TPS, MAP).' },
  { name: 'Aux 4', note: 'Вспомогательный выход 4. ШИМ / управление VVT / общее переключение.' },
  { name: 'Aux 3', note: 'Вспомогательный выход 3. ШИМ / VVT / общее переключение.' },
  { name: 'Aux 2', note: 'Вспомогательный выход 2. Трёхпроводной ISC-соленоид: Aux1+Aux2 или Aux3+Aux4.' },
  { name: 'Aux 1', note: 'Вспомогательный выход 1. Трёхпроводной ISC-соленоид: Aux1+Aux2 или Aux3+Aux4.' },
  { name: 'An Volt 2', note: 'Аналоговый вход 0–5 В (MAP, TPS и т.п.).' },
  { name: 'DI 3', note: 'Цифровой вход 3: частота, переключатель или позиция VVT.' },
  { name: 'Gnd Out', note: 'Выход земли (общая масса для датчиков/нагрузок).' },
  { name: 'Ground', note: 'Масса ЭБУ. Подключается к минусу через главный разъём.' },
  { name: 'Aux 8', note: 'Вспомогательный выход 8. ШИМ / VVT / общее переключение.' },
  { name: 'Aux 7', note: 'Вспомогательный выход 7. ШИМ / VVT / общее переключение.' },
  { name: 'Aux 6', note: 'Вспомогательный выход 6. ШИМ / VVT / общее переключение.' },
  { name: 'Aux 5', note: 'Вспомогательный выход 5. ШИМ / VVT / общее переключение.' },
  { name: 'DI 1', note: 'Цифровой вход 1: частота, переключатель или VVT-позиция.' },
  { name: 'DI 2', note: 'Цифровой вход 2: частота, переключатель или VVT-позиция.' },
  { name: '+5V', note: '+5 В питание датчиков (TPS, MAP). Не перегружать.' },
  { name: 'An Volt 3', note: 'Аналоговый вход 0–5 В (MAP, TPS и т.п.).' },
  { name: 'Ground', note: 'Масса ЭБУ.' }
];
var FURY_B = [
  { name: 'Inj 8', note: 'Форсунка 8. Подключайте Inj 1 → цилиндр 1, Inj 2 → цилиндр 2 и т.д.' },
  { name: 'Inj 7', note: 'Форсунка 7. Свободные Inj-каналы — вспомогательные выходы.' },
  { name: 'Inj 6', note: 'Форсунка 6. Свободные Inj-каналы — вспомогательные выходы.' },
  { name: 'Inj 5', note: 'Форсунка 5. Свободные Inj-каналы — вспомогательные выходы.' },
  { name: 'V Ethrottle', note: 'Питание мотора электронной дроссельной заслонки (E-Throttle) или общий выход.' },
  { name: 'Temp 3', note: 'Аналоговый вход температуры 3. Терморезистор с фиксированной подтяжкой 1 кОм.' },
  { name: 'Temp 4', note: 'Аналоговый вход температуры 4. Терморезистор с фиксированной подтяжкой 1 кОм.' },
  { name: 'Knock 2', note: 'Вход датчика детонации 2 (пьезо).' },
  { name: 'Knock 1', note: 'Вход датчика детонации 1 (пьезо).' },
  { name: 'Heater', note: 'Подогреватель широкополосной лямбды LSU 4.9 (красный провод датчика, пин 1).' },
  { name: 'MES', note: 'Широкополосная лямбда LSU 4.9: MES (жёлтый провод, пин 2).' },
  { name: 'Ign 6', note: 'Зажигание (канал 6). Свободные Ign-каналы — вспомогательные выходы.' },
  { name: 'Ign 5', note: 'Зажигание (канал 5).' },
  { name: 'RE', note: 'Лямбда LSU 4.9: RE (белый провод, пин 3).' },
  { name: 'Volt 6', note: 'Аналоговый вход 0–5 В (MAP, TPS и т.п.).' },
  { name: 'Volt 7', note: 'Аналоговый вход 0–5 В (MAP, TPS и т.п.).' },
  { name: 'Shield/Gnd', note: 'Экран и земля сигналов.' },
  { name: 'Aux 9', note: 'Вспомогательный выход 9. ШИМ / VVT / общее переключение.' },
  { name: 'DI 6', note: 'Цифровой вход 6: частота, переключатель или VVT-позиция.' },
  { name: 'DI 5', note: 'Цифровой вход 5: частота, переключатель или VVT-позиция.' },
  { name: 'DI 4', note: 'Цифровой вход 4: частота, переключатель или VVT-позиция.' },
  { name: 'Gnd Out', note: 'Выход земли для датчиков/нагрузок.' },
  { name: 'An Volt 8', note: 'Аналоговый вход 0–5 В (MAP, TPS и т.п.).' },
  { name: 'An Volt 9', note: 'Аналоговый вход 0–5 В (MAP, TPS и т.п.).' },
  { name: 'Ground', note: 'Масса ЭБУ.' },
  { name: 'Aux 10', note: 'Вспомогательный выход 10. ШИМ / VVT / общее переключение.' },
  { name: '*DI 10 / CAN 2 H', note: 'Может использоваться как DI 10 или CAN2 High (шина CAN 2).' },
  { name: '*DI 9 / CAN 2 L', note: 'Может использоваться как DI 9 или CAN2 Low (шина CAN 2).' },
  { name: 'DI 8', note: 'Цифровой вход 8: частота, переключатель или VVT-позиция.' },
  { name: 'DI 7', note: 'Цифровой вход 7: частота, переключатель или VVT-позиция.' },
  { name: 'IPE', note: 'Лямбда LSU 4.9: IPE (зелёный провод, пин 5).' },
  { name: 'APE', note: 'Лямбда LSU 4.9: APE (чёрный провод, пин 6).' },
  { name: 'An Volt 5', note: 'Аналоговый вход 0–5 В (MAP, TPS и т.п.).' },
  { name: 'Ground', note: 'Масса ЭБУ.' }
];
function furyPinColor(name) {
  var s = String(name);
  if (/Ground|Gnd/.test(s)) return '#3f6fd8';
  if (/\+14|\+8|\+5|V Ethr/.test(s)) return '#d0503f';
  if (/Inj|Ign|Aux|Heater|MES|RE|IPE|APE/.test(s)) return '#b99a2e';
  if (/CAN/.test(s)) return '#3fae4a';
  if (/Knock|DI|Volt|Temp|An Volt|Trig/.test(s)) return '#9aa4ad';
  return '#39434d';
}
function buildFuryFace(prefix, names, ox, oy, fw, fh) {
  var rows = [9, 8, 8, 9], pins = [], k = 0;
  for (var r = 0; r < rows.length; r++) {
    var n = rows[r];
    var y = oy + 40 + r * ((fh - 78) / 3);
    for (var i = 0; i < n; i++) {
      var x = ox + 22 + i * ((fw - 44) / (n - 1));
      var d = names[k] || {};
      var nm = typeof d === 'string' ? d : (d.name || '');
      pins.push({
        id: prefix + (k + 1), x: x, y: y, dir: prefix === 'A' ? Wd : E,
        label: String(k + 1), name: nm, role: 'signal', color: furyPinColor(nm),
        note: (typeof d === 'object' && d.note) || ''
      });
      k++;
    }
  }
  return pins;
}
const FURY_PINS = buildSuperSeal34('A', FURY_A, furyPinColor, null)
  .concat(buildSuperSeal34('B', FURY_B, furyPinColor, null));
def({
  id: 'fury', name: 'Link G4X Fury', short: 'G4X Fury', cat: 'Управление', prefix: 'ECU',
  w: 430, h: 790, previewW: 472, previewH: 238, panel: true, face: true, table: true, tableW: 196, pins: FURY_PINS,
  icon: () => R(2, 4, 16, 26, 's-box', 4) + C(6, 11, 1.6, 's-fill') + C(6, 17, 1.6, 's-fill') + C(6, 23, 1.6, 's-fill') +
    C(13, 11, 1.6, 's-fill') + C(13, 17, 1.6, 's-fill') + C(13, 23, 1.6, 's-fill') +
    R(22, 4, 16, 26, 's-box', 4) + C(26, 11, 1.6, 's-fill') + C(26, 17, 1.6, 's-fill') + C(26, 23, 1.6, 's-fill') +
    C(33, 11, 1.6, 's-fill') + C(33, 17, 1.6, 's-fill') + C(33, 23, 1.6, 's-fill'),
  sym: () => '',
  pinDefaults: FURY_PINS.reduce(function (o, p) { o[p.id] = p.name; return o; }, {})
});

/* ---------------- TE AMP SUPERSEAL 1.0 34 pos — отдельные разъёмы 2389578-1 (A) / 2389578-2 (B) ----------------
   Те же корпуса, что входят в PDM30 и Link G4X Fury: Plug Housing 34 pos, 4 ряда 9/8/8/9,
   шаг 3 мм; 2389578-1 — Coding 1 (один ключевой вырез), 2389578-2 — Coding 2 (два выреза).
   В библиотеке доступны в том числе для 3D-вкладки (объёмные модели). */
function buildSuperSeal34Single(prefix) {
  var rows = [9, 8, 8, 9], pins = [], k = 0;
  var cx = 236, y0 = 83, pitchX = 16.8, pitchY = 24.2;
  for (var r = 0; r < rows.length; r++) {
    var n = rows[r], y = y0 + r * pitchY;
    for (var i = 0; i < n; i++) {
      var x = cx + (i - (n - 1) / 2) * pitchX;
      pins.push({
        id: prefix + (k + 1), x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, dir: E,
        label: String(k + 1), name: '', role: 'signal', color: '#9aa4ad', note: ''
      });
      k++;
    }
  }
  return pins;
}
function superSealPaletteIllo(coding) {
  function r1(v) { return Math.round(v * 10) / 10; }
  var uid = 'ssPal' + coding;
  var s = '<defs>' +
    '<linearGradient id="' + uid + 'b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b4754"/><stop offset=".55" stop-color="#222b35"/><stop offset="1" stop-color="#12181f"/></linearGradient>' +
    '<linearGradient id="' + uid + 'h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5b6a79"/><stop offset="1" stop-color="#2a333e"/></linearGradient>' +
    '</defs>';
  s += '<ellipse cx="60" cy="79" rx="36" ry="3.2" fill="#000" opacity=".38"/>';
  s += '<rect x="44" y="4" width="32" height="6" rx="3" fill="url(#' + uid + 'h)" stroke="#aebdca" stroke-width="1"/>';
  s += '<rect x="48" y="9" width="24" height="9" rx="3" fill="url(#' + uid + 'b)" stroke="#8c9dad" stroke-width="1"/>';
  s += '<circle cx="60" cy="13.5" r="1.6" fill="#111820" stroke="#7e8d9c" stroke-width=".6"/>';
  s += '<rect x="14" y="28" width="5" height="13" rx="2" fill="#1b232c" stroke="#8c9dad" stroke-width="1"/>';
  s += '<rect x="101" y="28" width="5" height="13" rx="2" fill="#1b232c" stroke="#8c9dad" stroke-width="1"/>';
  s += '<rect x="19" y="15" width="82" height="58" rx="11" fill="url(#' + uid + 'b)" stroke="#b6c4d1" stroke-width="1.4"/>';
  s += '<rect x="23.5" y="19" width="73" height="50" rx="8" fill="none" stroke="rgba(255,255,255,.16)" stroke-width=".7"/>';
  s += '<rect x="28" y="23" width="64" height="42" rx="6" fill="#0c131a" stroke="#566779" stroke-width="1"/>';
  var rows = [9, 8, 8, 9], px = 5.9, py = 9.3, x0 = 60, y0 = 29.6;
  for (var r = 0; r < rows.length; r++) {
    var n = rows[r];
    for (var i = 0; i < n; i++) {
      var x = x0 + (i - (n - 1) / 2) * px, y = y0 + r * py;
      s += '<circle cx="' + r1(x) + '" cy="' + r1(y) + '" r="2.15" fill="#061016" stroke="#708396" stroke-width=".75"/>';
      s += '<circle cx="' + r1(x) + '" cy="' + r1(y) + '" r=".95" fill="#e3b65e"/>';
    }
  }
  if (coding === 2) {
    s += '<rect x="45" y="65.5" width="9" height="3.6" rx="1" fill="#0b1117" stroke="#7f93a6" stroke-width=".7"/>';
    s += '<rect x="66" y="65.5" width="9" height="3.6" rx="1" fill="#0b1117" stroke="#7f93a6" stroke-width=".7"/>';
  } else {
    s += '<rect x="55.5" y="65.5" width="9" height="3.6" rx="1" fill="#0b1117" stroke="#7f93a6" stroke-width=".7"/>';
  }
  s += '<path d="M42 73 V76 Q42 78 44 78 H76 Q78 78 78 76 V73" fill="none" stroke="#8c9dad" stroke-width="1.1"/>';
  s += '<text x="106" y="24" text-anchor="middle" fill="#ffb15c" font-size="8" font-weight="800" font-family="Corbel,Segoe UI,Arial,sans-serif">' + (coding === 2 ? 'B' : 'A') + '</text>';
  return s;
}
function superSealMiniIcon(coding) {
  var s = R(16, 2, 8, 6, 's-box', 2) + R(8, 7, 24, 25, 's-box', 5);
  var rows = [9, 8, 8, 9], k = 0;
  for (var r = 0; r < rows.length; r++) {
    var n = rows[r], y = 13 + r * 5.2;
    for (var i = 0; i < n; i++) { s += C(20 + (i - (n - 1) / 2) * 2.35, y, 0.85, 's-fill'); k++; }
  }
  return s;
}
function addSuperSeal34Connector(coding, pn) {
  var id = 'te' + pn.replace(/-/g, '_');
  var prefix = coding === 2 ? 'B' : 'A';
  var title = coding === 2 ? 'Фишка B · TE 2389578-2' : 'Фишка A · TE 2389578-1';
  var pins = buildSuperSeal34Single(prefix);
  def({
    id: id, name: title, short: 'TE ' + pn, cat: 'Соединитель', prefix: 'X',
    w: 300, h: 790, previewW: 472, previewH: 238, panel: true, face: true, table: true, tableW: 196,
    inPalette: true, ss34: coding, pn: pn, pins: pins,
    search: ('te connectivity amp superseal 1.0 2389578 ' + pn + ' 34 pos 34pin фишка ' + (coding === 2 ? 'b' : 'a') + ' разъём разъем соединитель 3d модель model').toLowerCase(),
    icon: function () { return superSealMiniIcon(coding); },
    paletteIllo: function () { return superSealPaletteIllo(coding); },
    sym: function () { return ''; },
    pinDefaults: {}
  });
}
addSuperSeal34Connector(1, '2389578-1');
addSuperSeal34Connector(2, '2389578-2');

/* ---------------- DEUTSCH DT / DTM / DTP (TE Connectivity) ----------------
   Серии герметичных соединителей DEUTSCH (TE Connectivity):
   DT — контакт size 16 (13 А), 14–20 AWG, 2/3/4/6/8/12 конт.;
   DTM — контакт size 20 (7,5 А), 16–22 AWG, 2/3/4/6/8/12 конт.;
   DTP — контакт size 12 (25 А), 10–14 AWG, 2 и 4 конт.
   Корпуса: …04 — гнездо под штыревые контакты (P), …06 — вилка под гнездовые (S);
   для 8 и 12 конт. DT/DTM выпускаются ключи A–D, поэтому в обозначении ключ A (…PA / …SA). */
const DEUTSCH_SERIES = {
  DT: {
    title: 'DEUTSCH DT', positions: [2, 3, 4, 6, 8, 12],
    shortSpec: 'контакт size 16 · 13 А · 14–20 AWG (2,5–0,50 мм²)',
    contacts: 'Контакт size 16, длительно допустимый ток 13 А, провод 14–20 AWG (2,5–0,50 мм²)',
    seal: 'Герметичное исполнение с силиконовыми уплотнителями, защита до IP68 в сочленённом состоянии',
    keyNote: 'Ключи A, B, C, D (цвет корпуса соответствует ключу)',
    pitchX: 40, pitchY: 24, cavR: 7.2, bodyW: 122, topGap: 38, minBodyH: 84, padBottom: 22,
    rx: 20, latchW: 54, accent: '#d7dde5'
  },
  DTM: {
    title: 'DEUTSCH DTM', positions: [2, 3, 4, 6, 8, 12],
    shortSpec: 'контакт size 20 · 7,5 А · 16–22 AWG (1,0–0,50 мм²)',
    contacts: 'Контакт size 20, длительно допустимый ток 7,5 А, провод 16–22 AWG (1,0–0,50 мм²)',
    seal: 'Герметичное исполнение с силиконовыми уплотнителями',
    keyNote: 'Ключи A, B, C, D: A — серый, B — чёрный, C — зелёный, D — коричневый',
    pitchX: 34, pitchY: 20, cavR: 6.2, bodyW: 104, topGap: 34, minBodyH: 78, padBottom: 20,
    rx: 18, latchW: 46, accent: '#8fe08f'
  },
  DTP: {
    title: 'DEUTSCH DTP', positions: [2, 4],
    shortSpec: 'контакт size 12 · 25 А · 10–14 AWG (6,00–2,00 мм²)',
    contacts: 'Контакт size 12, длительно допустимый ток 25 А, провод 10–14 AWG (6,00–2,00 мм²)',
    seal: 'Герметичное исполнение с силиконовыми уплотнителями',
    keyNote: 'Без ключа (стандартное исполнение)',
    pitchX: 46, pitchY: 30, cavR: 8.4, bodyW: 136, topGap: 42, minBodyH: 96, padBottom: 24,
    rx: 22, latchW: 58, accent: '#ffb454'
  }
};
/* Раскладка контактов по чертежам TE Connectivity (вид со стороны проводов):
   2P — в ряд 1–2; 3P — треугольником 1,2 сверху и 3 снизу;
   4P — 2×2 (слева 1,2; справа 4,3); 6P — 2 столбца × 3 ряда (1,2,3 / 6,5,4);
   8P — 4×2 (верх 4,3,2,1; низ 5,6,7,8); 12P — 6×2 (верх 12…7; низ 1…6). */
function deutschLayout(n) {
  var slots;
  if (n === 2) slots = [[1, 2]];
  else if (n === 3) slots = [[1, 2], [3]];
  else if (n === 4) slots = [[1, 4], [2, 3]];
  else if (n === 6) slots = [[1, 6], [2, 5], [3, 4]];
  else if (n === 8) slots = [[4, 3, 2, 1], [5, 6, 7, 8]];
  else if (n === 12) slots = [[12, 11, 10, 9, 8, 7], [1, 2, 3, 4, 5, 6]];
  else {
    slots = [];
    for (var i = 1; i <= n; i += 2) slots.push(i + 1 <= n ? [i, i + 1] : [i]);
  }
  var cols = 0;
  slots.forEach(function (row) { if (row.length > cols) cols = row.length; });
  return { cols: cols, rows: slots.length, slots: slots };
}
function deutschRows(n) {
  return deutschLayout(n).rows;
}
function deutschPart(seriesKey, n) {
  var st = seriesKey.toUpperCase();
  if (n >= 8) {
    var pn = (n < 10 ? '0' : '') + n;
    return { r: st + '04-' + pn + 'PA', p: st + '06-' + pn + 'SA' };
  }
  return { r: st + '04-' + n + 'P', p: st + '06-' + n + 'S' };
}
/* Геометрия для крупного превью и палитры — по раскладке TE. */
function deutschGeometry(seriesKey, n) {
  var S = DEUTSCH_SERIES[seriesKey];
  var lay = deutschLayout(n);
  var cx = 236, cols = lay.cols, rows = lay.rows;
  var gridW = (cols - 1) * S.pitchX;
  var gridH = (rows - 1) * S.pitchY;
  var bodyW = Math.max(S.bodyW, gridW + S.pitchX * 1.15);
  var bodyH = Math.max(S.minBodyH, S.topGap + gridH + S.padBottom);
  var top = Math.round((238 - (bodyH + 56)) / 2 + 30);
  var cells = {};
  lay.slots.forEach(function (row, ri) {
    var k = row.length, yy = top + S.topGap + ri * S.pitchY;
    row.forEach(function (id, ci) {
      if (id == null) return;
      cells[id] = { x: k === 1 ? cx : cx + (ci - (k - 1) / 2) * S.pitchX, y: yy };
    });
  });
  var pins = [];
  for (var k = 1; k <= n; k++) {
    pins.push({
      id: String(k), x: Math.round(cells[k].x * 10) / 10, y: Math.round(cells[k].y * 10) / 10,
      dir: Wd, label: String(k), name: '', role: 'signal', color: S.accent
    });
  }
  var part = deutschPart(seriesKey, n);
  return {
    rows: rows, cols: cols,
    pins: pins,
    housing: {
      cx: cx, top: top, bodyW: bodyW, bodyH: bodyH, rx: S.rx, latchW: S.latchW,
      cavR: S.cavR, accent: S.accent, partLine: part.r + ' / ' + part.p, contactLine: S.shortSpec
    }
  };
}
function deutschIcon(seriesKey, n) {
  var lay = deutschLayout(n), cols = lay.cols, rows = lay.rows, s = '';
  s += R(16, 2, 8, 6, 's-box', 2);
  s += R(8, 7, 24, 25, 's-box', 5);
  var gridW = cols > 1 ? Math.min(22, (cols - 1) * (cols >= 6 ? 4.2 : cols >= 4 ? 5.2 : 9)) : 0;
  var gridH = rows > 1 ? Math.min(15, (rows - 1) * (rows >= 3 ? 4.4 : 7)) : 0;
  var rad = cols >= 6 ? 0.95 : cols >= 4 ? 1.1 : 1.4;
  lay.slots.forEach(function (row, ri) {
    var k = row.length;
    var yy = rows === 1 ? 20 : 20 + (ri - (rows - 1) / 2) * gridH;
    row.forEach(function (id, ci) {
      if (id == null) return;
      var xx = k === 1 ? 20 : 20 + (ci - (k - 1) / 2) * gridW;
      s += C(xx, yy, rad, 's-fill');
    });
  });
  return s;
}
function deutschPaletteIllo(seriesKey, n) {
  function r1(v) { return Math.round(v * 10) / 10; }
  var lay = deutschLayout(n), cols = lay.cols, rows = lay.rows;
  var cfg = seriesKey === 'DT'
    ? { bodyW: 54, stroke: '#a9bccf', accent: '#c7d5e4', c1: '#5b6c7f', c2: '#2d3947', c3: '#18212b', gold: '#e8b24e' }
    : seriesKey === 'DTM'
      ? { bodyW: 46, stroke: '#84d695', accent: '#8fe08f', c1: '#315545', c2: '#19352b', c3: '#0d1c16', gold: '#e8b24e' }
      : { bodyW: 62, stroke: '#ffb454', accent: '#ffb454', c1: '#5e452b', c2: '#302217', c3: '#1a120b', gold: '#f0bc55' };
  var rad = cols >= 6 ? (seriesKey === 'DT' ? 2.7 : seriesKey === 'DTM' ? 2.15 : 3.5)
    : cols >= 4 ? (seriesKey === 'DT' ? 3.1 : seriesKey === 'DTM' ? 2.5 : 4.0)
    : rows >= 3 ? (seriesKey === 'DT' ? 3.6 : seriesKey === 'DTM' ? 2.9 : 4.2)
    : seriesKey === 'DTP' ? 5.2 : (seriesKey === 'DT' ? 4.5 : 3.8);
  var gapX = cols >= 4 ? 2.3 : (rows >= 2 && cols === 2 ? 5.2 : 4.4);
  var gapY = rows === 1 ? 0 : (rows >= 3 ? 5.4 : (cols >= 4 ? 6.0 : 7.6));
  var stepX = 2 * rad + gapX, stepY = 2 * rad + gapY;
  var innerW = cols > 1 ? (cols - 1) * stepX + 2 * rad : 2 * rad;
  var innerH = rows > 1 ? (rows - 1) * stepY + 2 * rad : 2 * rad;
  var bodyW = Math.min(96, Math.max(cfg.bodyW, innerW + 18));
  if (cols > 1 && innerW > bodyW - 12) stepX = (bodyW - 12 - 2 * rad) / (cols - 1);
  var bodyH = rows === 1 ? (seriesKey === 'DTP' ? 37 : 33) : Math.max(33, innerH + 16);
  var cx = 60, latchH = 11, assemblyH = latchH + bodyH;
  var latchTop = Math.max(3.5, r1((84 - assemblyH) / 2));
  var bodyTop = latchTop + latchH, bodyBottom = bodyTop + bodyH;
  var latchW = Math.min(bodyW * 0.62, seriesKey === 'DTM' ? 21 : 26);
  var uid = 'cgi-' + seriesKey.toLowerCase() + n;
  var s = '<defs>' +
    '<linearGradient id="' + uid + 'b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + cfg.c1 + '"/><stop offset=".55" stop-color="' + cfg.c2 + '"/><stop offset="1" stop-color="' + cfg.c3 + '"/></linearGradient>' +
    '<linearGradient id="' + uid + 'l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + cfg.c1 + '"/><stop offset="1" stop-color="' + cfg.c2 + '"/></linearGradient>' +
    '</defs>';
  s += '<ellipse cx="' + cx + '" cy="' + r1(bodyBottom + 4) + '" rx="' + r1(bodyW * 0.62) + '" ry="2.8" fill="#000" opacity=".38"/>';
  var earY = bodyTop + bodyH * 0.34;
  var earW = cols >= 6 ? 3.2 : seriesKey === 'DTP' ? 4.6 : 4.2;
  var earH = Math.min(15, bodyH * 0.34);
  s += '<rect x="' + r1(cx - bodyW / 2 - earW) + '" y="' + r1(earY) + '" width="' + (earW + 2) + '" height="' + r1(earH) + '" rx="1.8" fill="' + cfg.c3 + '" stroke="' + cfg.stroke + '" stroke-width="1"/>';
  s += '<rect x="' + r1(cx + bodyW / 2 - 2) + '" y="' + r1(earY) + '" width="' + (earW + 2) + '" height="' + r1(earH) + '" rx="1.8" fill="' + cfg.c3 + '" stroke="' + cfg.stroke + '" stroke-width="1"/>';
  s += '<rect x="' + r1(cx - latchW / 2 + 5) + '" y="' + r1(latchTop) + '" width="' + r1(latchW - 10) + '" height="5.5" rx="2" fill="' + cfg.accent + '" stroke="' + cfg.stroke + '" stroke-width=".9"/>';
  s += '<rect x="' + r1(cx - latchW / 2) + '" y="' + r1(latchTop + 4) + '" width="' + r1(latchW) + '" height="' + latchH + '" rx="4" fill="url(#' + uid + 'l)" stroke="' + cfg.stroke + '" stroke-width="1.1"/>';
  s += '<rect x="' + r1(cx - latchW * 0.24) + '" y="' + r1(latchTop + 7.6) + '" width="' + r1(latchW * 0.48) + '" height="2.4" rx="1.1" fill="' + cfg.c3 + '" opacity=".8"/>';
  var bodyR = seriesKey === 'DTM' ? 9 : 11;
  s += '<rect x="' + r1(cx - bodyW / 2) + '" y="' + r1(bodyTop) + '" width="' + r1(bodyW) + '" height="' + r1(bodyH) + '" rx="' + bodyR + '" fill="url(#' + uid + 'b)" stroke="' + cfg.stroke + '" stroke-width="1.4"/>';
  var gx = cx - bodyW / 2 + 4.2, gy = bodyTop + 4.2, gw = bodyW - 8.4, gh = bodyH - 10.5;
  s += '<rect x="' + r1(gx) + '" y="' + r1(gy) + '" width="' + r1(gw) + '" height="' + r1(gh) + '" rx="' + (seriesKey === 'DTM' ? 6 : 7.5) + '" fill="rgba(5,9,14,.38)" stroke="rgba(255,255,255,.16)" stroke-width=".9"/>';
  s += '<rect x="' + r1(cx - bodyW / 2 + 5.5) + '" y="' + r1(bodyTop + 2.3) + '" width="' + r1(bodyW - 11) + '" height="2" rx="1" fill="rgba(255,255,255,.18)"/>';
  var midY = gy + gh / 2 + 0.5;
  lay.slots.forEach(function (row, ri) {
    var k = row.length;
    var yy = rows === 1 ? midY : midY + (ri - (rows - 1) / 2) * (2 * rad + gapY);
    row.forEach(function (id, ci) {
      if (id == null) return;
      var xx = k === 1 ? cx : cx + (ci - (k - 1) / 2) * stepX;
      s += '<circle cx="' + r1(xx) + '" cy="' + r1(yy) + '" r="' + r1(rad) + '" fill="#070c12" stroke="' + cfg.stroke + '" stroke-width="1.05"/>';
      s += '<circle cx="' + r1(xx) + '" cy="' + r1(yy) + '" r="' + r1(rad * 0.58) + '" fill="#132030" stroke="rgba(255,255,255,.22)" stroke-width=".55"/>';
      s += '<circle cx="' + r1(xx) + '" cy="' + r1(yy) + '" r="' + r1(rad * 0.28) + '" fill="' + cfg.gold + '"/>';
      s += '<circle cx="' + r1(xx - rad * 0.1) + '" cy="' + r1(yy - rad * 0.1) + '" r="' + r1(Math.max(0.45, rad * 0.1)) + '" fill="#fff3c9" opacity=".85"/>';
    });
  });
  return s;
}
function addDeutschConnector(seriesKey, n) {
  var S = DEUTSCH_SERIES[seriesKey];
  var geo = deutschGeometry(seriesKey, n);
  var part = deutschPart(seriesKey, n);
  var keyed = (seriesKey !== 'DTP' && (n === 8 || n === 12));
  var keying = seriesKey === 'DTP'
    ? 'Без ключа (стандартное исполнение)'
    : keyed ? S.keyNote
      : 'Без ключа; для исполнений на 8 и 12 конт. доступны ключи A, B, C, D';
  var id = seriesKey.toLowerCase() + n;
  var name = seriesKey + ' ' + n + 'P';
  var pinH = 30 + n * 15 + 8;
  def({
    id: id, name: name, short: name, cat: 'Соединитель', prefix: 'X',
    w: 150, h: pinH, tableW: 150, previewW: 472, previewH: 238,
    panel: true, face: true, table: true, inPalette: true, showPinDefault: true,
    series: seriesKey, positions: n, rowsCount: geo.rows,
    pins: geo.pins, housing: geo.housing,
    search: ('te connectivity deutsch ' + seriesKey + ' ' + part.r + ' ' + part.p + ' ' + n + 'p ' + n + ' pin контактов разъём соединитель герметичный').toLowerCase(),
    icon: function () { return deutschIcon(seriesKey, n); },
    paletteIllo: function () { return deutschPaletteIllo(seriesKey, n); },
    sym: function () { return ''; },
    pinDefaults: {},
    deutschInfo: {
      title: S.title + ' · ' + n + ' конт',
      contacts: S.contacts, seal: S.seal,
      housings: part.r + ' (гнездо, штыревые контакты) / ' + part.p + ' (вилка, гнездовые контакты)',
      keying: keying,
      note: 'Нумерация контактов — по корпусу-гнезду ' + seriesKey + '04; у вилки ' + seriesKey + '06 она зеркальна.'
    }
  });
}
['DT', 'DTM', 'DTP'].forEach(function (s) {
  DEUTSCH_SERIES[s].positions.forEach(function (n) { addDeutschConnector(s, n); });
});

def({
  id: 'canbus', name: 'CAN-шина', short: 'CAN', cat: 'Управление', prefix: 'CAN', w: 180, h: 56,
  pins: [
    { id: 'h1', x: 0, y: 18, dir: Wd, label: 'H', role: 'signal' },
    { id: 'l1', x: 0, y: 38, dir: Wd, label: 'L', role: 'signal' },
    { id: 'h2', x: 180, y: 18, dir: E, label: 'H', role: 'signal' },
    { id: 'l2', x: 180, y: 38, dir: E, label: 'L', role: 'signal' }
  ],
  sym: () => L(0, 18, 22, 18) + L(0, 38, 22, 38) + L(158, 18, 180, 18) + L(158, 38, 180, 38) +
    L(22, 18, 158, 18, 's-accent') + L(22, 38, 158, 38, 's-accent') +
    P('M50 18l8 20M70 18l8 20M90 18l8 20M110 18l8 20M130 18l8 20', 's-dim') +
    T(90, 32, 'CAN', 's-text-sm')
});

/* ---------------- Исполнители ---------------- */
def({
  id: 'lamp', name: 'Лампа', short: 'Лампа', cat: 'Исполнители', prefix: 'H', w: 58, h: 54,
  pins: [
    { id: '1', x: 0, y: 27, dir: Wd, label: '', role: 'load' },
    { id: '2', x: 58, y: 27, dir: E, label: '', role: 'load' }
  ],
  sym: () => L(0, 27, 12, 27) + L(46, 27, 58, 27) + C(29, 27, 17, 's-line') +
    L(17, 15, 41, 39) + L(41, 15, 17, 39)
});

def({
  id: 'motor', name: 'Электромотор', short: 'Мотор', cat: 'Исполнители', prefix: 'M', w: 66, h: 64,
  pins: [
    { id: '1', x: 0, y: 32, dir: Wd, label: '', role: 'load' },
    { id: '2', x: 66, y: 32, dir: E, label: '', role: 'load' }
  ],
  sym: () => L(0, 32, 12, 32) + L(54, 32, 66, 32) + C(33, 32, 21, 's-line') + T(33, 38, 'M', 's-text')
});

def({
  id: 'fan', name: 'Вентилятор', short: 'Вентилятор', cat: 'Исполнители', prefix: 'M', w: 68, h: 66,
  pins: [
    { id: '1', x: 0, y: 33, dir: Wd, label: '', role: 'load' },
    { id: '2', x: 68, y: 33, dir: E, label: '', role: 'load' }
  ],
  sym: () => L(0, 33, 12, 33) + L(56, 33, 68, 33) + C(34, 33, 22, 's-line') +
    P('M34 33c-2-12 6-16 0-20-6 4-2 12-6 14M34 33c10-6 18 0 20-6-8-2-12 2-16 0M34 33c8 8 2 16 8 18 2-8-2-12 0-16', 's-accent') +
    C(34, 33, 3, 's-fill')
});

def({
  id: 'pump', name: 'Топливный насос', short: 'Насос', cat: 'Исполнители', prefix: 'M', w: 68, h: 60,
  pins: [
    { id: '1', x: 0, y: 30, dir: Wd, label: '', role: 'load' },
    { id: '2', x: 68, y: 30, dir: E, label: '', role: 'load' }
  ],
  sym: () => L(0, 30, 12, 30) + L(56, 30, 68, 30) + C(34, 30, 21, 's-line') +
    P('M24 40h20l-6-14H30z', 's-accent') + T(34, 22, 'FUEL', 's-text-sm')
});

def({
  id: 'injector', name: 'Форсунка', short: 'Форсунка', cat: 'Исполнители', prefix: 'Y', w: 64, h: 46,
  pins: [
    { id: '1', x: 0, y: 23, dir: Wd, label: '', role: 'load' },
    { id: '2', x: 64, y: 23, dir: E, label: '', role: 'load' }
  ],
  sym: () => L(0, 23, 8, 23) + R(8, 8, 32, 30, 's-box', 3) + P('M40 17h8v12h-8', 's-accent') +
    P('M48 20l8 3-8 3', 's-accent') + L(56, 26, 64, 26)
});

def({
  id: 'coil', name: 'Катушка зажигания', short: 'Катушка', cat: 'Исполнители', prefix: 'T', w: 70, h: 68,
  pins: [
    { id: '+', x: 14, y: 0, dir: N, label: '+', role: 'power' },
    { id: 'tr', x: 56, y: 0, dir: N, label: 'IGT', role: 'signal' },
    { id: 'out', x: 35, y: 68, dir: S, label: 'HT', role: 'load' }
  ],
  sym: () => L(14, 0, 14, 14) + L(56, 0, 56, 14) + L(35, 54, 35, 68) +
    R(8, 14, 54, 40, 's-box', 3) +
    P('M18 22c8 0 8 6 0 6s-8 6 0 6 8 6 0 6', 's-accent') +
    P('M36 22c8 0 8 6 0 6s-8 6 0 6 8 6 0 6', 's-dim') +
    T(35, 12, 'T', 's-text-sm')
});

def({
  id: 'horn', name: 'Сигнал', short: 'Сигнал', cat: 'Исполнители', prefix: 'H', w: 60, h: 50,
  pins: [
    { id: '1', x: 0, y: 25, dir: Wd, label: '', role: 'load' },
    { id: '2', x: 60, y: 25, dir: E, label: '', role: 'load' }
  ],
  sym: () => L(0, 25, 10, 25) + P('M10 16v18l18-6V10z', 's-line') + P('M34 16c6 3 6 15 0 18M40 11c10 6 10 22 0 28', 's-accent') + L(48, 25, 60, 25)
});

/* ---------------- Датчики ---------------- */
def({
  id: 'sensor', name: 'Датчик', short: 'Датчик', cat: 'Датчики', prefix: 'B', w: 68, h: 58,
  pins: [
    { id: '1', x: 0, y: 29, dir: Wd, label: '', role: 'signal' },
    { id: '2', x: 68, y: 29, dir: E, label: '', role: 'signal' }
  ],
  sym: () => L(0, 29, 12, 29) + L(56, 29, 68, 29) + C(34, 29, 21, 's-line') + T(34, 33, 'S', 's-text') +
    P('M26 38c3 4 6 4 9 0M33 38c3 4 6 4 9 0', 's-dim')
});

def({
  id: 'crank', name: 'ДПКВ', short: 'ДПКВ', cat: 'Датчики', prefix: 'B', w: 76, h: 56,
  pins: [{ id: 'sig', x: 76, y: 28, dir: E, label: '', role: 'signal' }],
  sym: () => L(76, 28, 56, 28) + R(40, 18, 16, 20, 's-box', 2) +
    P('M8 28a20 20 0 1 1 20 20', 's-accent') +
    P('M29 6v4M35 7l-1 4M40 10l-2 3', 's-line') + C(24, 28, 3, 's-fill')
});

def({
  id: 'temp', name: 'ДТОЖ', short: 'ДТОЖ', cat: 'Датчики', prefix: 'B', w: 58, h: 60,
  pins: [{ id: 'sig', x: 29, y: 60, dir: S, label: '', role: 'signal' }],
  sym: () => L(29, 60, 29, 46) + R(21, 20, 16, 28, 's-box', 2) +
    P('M24 44V26M29 42V24M34 44V28', 's-dim') + P('M12 46h34', 's-line') +
    P('M44 8l10 10M54 8l-4 4', 's-accent')
});

def({
  id: 'map', name: 'Датчик давления', short: 'MAP', cat: 'Датчики', prefix: 'B', w: 68, h: 60,
  pins: [{ id: 'sig', x: 34, y: 60, dir: S, label: '', role: 'signal' }],
  sym: () => L(34, 60, 34, 46) + C(34, 30, 20, 's-box') + T(34, 36, 'P', 's-text') + P('M14 46h40', 's-dim')
});

def({
  id: 'lambda', name: 'Лямбда-зонд', short: 'Лямбда', cat: 'Датчики', prefix: 'B', w: 70, h: 54,
  pins: [{ id: 'sig', x: 70, y: 27, dir: E, label: '', role: 'signal' }],
  sym: () => L(70, 27, 54, 27) + C(34, 27, 20, 's-line') + T(34, 33, 'λ', 's-text') +
    P('M12 27h4M14 17v20', 's-dim')
});

def({
  id: 'wss', name: 'Датчик скорости', short: 'ДСК', cat: 'Датчики', prefix: 'B', w: 74, h: 56,
  pins: [{ id: 'sig', x: 74, y: 28, dir: E, label: '', role: 'signal' }],
  sym: () => L(74, 28, 56, 28) + R(42, 18, 14, 20, 's-box', 2) +
    C(22, 28, 16, 's-line') + P('M22 12v6M22 38v6M6 28h6M32 28h6M11 17l4 4M29 35l4 4M33 17l-4 4M15 35l-4 4', 's-dim')
});

/* ---------------- Пассивные ---------------- */
def({
  id: 'resistor', name: 'Резистор', short: 'Резистор', cat: 'Пассивные элементы', prefix: 'R', w: 64, h: 26,
  pins: [
    { id: '1', x: 0, y: 13, dir: Wd, label: '', role: 'signal' },
    { id: '2', x: 64, y: 13, dir: E, label: '', role: 'signal' }
  ],
  sym: () => L(0, 13, 12, 13) + R(12, 4, 40, 18, 's-box', 2) + L(52, 13, 64, 13)
});

def({
  id: 'diode', name: 'Диод', short: 'Диод', cat: 'Пассивные элементы', prefix: 'V', w: 62, h: 26,
  pins: [
    { id: 'a', x: 0, y: 13, dir: Wd, label: 'A', role: 'signal' },
    { id: 'k', x: 62, y: 13, dir: E, label: 'K', role: 'signal' }
  ],
  sym: () => L(0, 13, 18, 13) + P('M18 4l18 9-18 9z', 's-accent') + L(36, 4, 36, 22) + L(36, 13, 62, 13)
});

/* ---------------- Наконечники и концы проводов ---------------- */
def({
  id: 'lug_ring', name: 'Наконечник кольцевой', short: 'Кольцевой након.', cat: 'Наконечники', prefix: 'NR', w: 60, h: 26, inPalette: true,
  search: 'наконечник кольцевой клемма луг ring lug обжим',
  pins: [{ id: '1', x: 0, y: 13, dir: Wd, label: '', role: 'signal' }],
  sym: () => L(0, 13, 16, 13) + R(16, 7, 12, 12, 's-box', 2) + L(28, 13, 36, 13) + C(45, 13, 9, 's-line') + C(45, 13, 4.6, 's-line')
});
def({
  id: 'lug_fork', name: 'Наконечник вилочный', short: 'Вилочный након.', cat: 'Наконечники', prefix: 'NV', w: 60, h: 26, inPalette: true,
  search: 'наконечник вилочный штыревой раздвоенный fork spade обжим',
  pins: [{ id: '1', x: 0, y: 13, dir: Wd, label: '', role: 'signal' }],
  sym: () => L(0, 13, 16, 13) + R(16, 7, 12, 12, 's-box', 2) + L(28, 13, 35, 13) +
    P('M35 8 H54 V10.5 H46 V15.5 H54 V18 H35 Z', 's-line')
});
def({
  id: 'lug_pin', name: 'Наконечник штыревой', short: 'Штыревой након.', cat: 'Наконечники', prefix: 'NP', w: 60, h: 26, inPalette: true,
  search: 'наконечник штыревой штифт pin blade обжим',
  pins: [{ id: '1', x: 0, y: 13, dir: Wd, label: '', role: 'signal' }],
  sym: () => L(0, 13, 16, 13) + R(16, 7, 12, 12, 's-box', 2) + L(28, 13, 35, 13) + R(35, 10.2, 21, 5.6, 's-line', 2.4)
});
def({
  id: 'lug_tube', name: 'Наконечник трубчатый', short: 'Трубчатый након.', cat: 'Наконечники', prefix: 'NT', w: 60, h: 26, inPalette: true,
  search: 'наконечник трубчатый втулка гильза ферула tube ferrule обжим',
  pins: [{ id: '1', x: 0, y: 13, dir: Wd, label: '', role: 'signal' }],
  sym: () => L(0, 13, 13, 13) + R(12, 6, 14, 14, 's-box', 3) + R(26, 8.5, 24, 9, 's-line', 3) + R(31, 10.6, 19, 4.8, 's-box', 2)
});
def({
  id: 'wire_end', name: 'Конец провода', short: 'Свободный конец', cat: 'Концы проводов', prefix: 'WE', w: 62, h: 24, inPalette: true,
  search: 'конец провода зачищенный свободный обрез провод',
  pins: [{ id: '1', x: 0, y: 12, dir: Wd, label: '', role: 'signal' }],
  sym: () => L(0, 12, 10, 12) + R(10, 6, 17, 12, 's-box', 2) +
    P('M27 9 L48 7 M27 12 L52 12 M27 15 L48 17 M27 11 L44 10 M27 13 L44 14', 's-accent')
});

/* ---------------- Модули ---------------- */
const MODULES = [
  {
    id: 'power', name: 'Питание и масса', desc: 'АКБ, главный предохранитель, клеммы 30 и 15, масса.',
    items: [
      { k: 'bat', t: 'battery', x: 40, y: 60, name: 'АКБ 12 В', ref: 'G1' },
      { k: 'fuseMain', t: 'fuse', x: 190, y: 66, name: 'Главный предохранитель 100 А', ref: 'F1' },
      { k: 't30', t: 'terminal', x: 336, y: 60, name: 'Клемма 30', ref: 'X1' },
      { k: 't15', t: 'terminal', x: 336, y: 140, name: 'Клемма 15', ref: 'X2' },
      { k: 'gr', t: 'ground', x: 60, y: 200, name: 'Масса кузова', ref: 'M1' }
    ],
    wires: [
      { a: 'bat.+', b: 'fuseMain.1', color: '#d32f2f', gauge: 6, label: 'W1' },
      { a: 'fuseMain.2', b: 't30.1', color: '#d32f2f', gauge: 6, label: 'W2' },
      { a: 't30.2', b: 't15.1', color: '#d32f2f', gauge: 4, label: 'W3' },
      { a: 'bat.-', b: 'gr.1', color: '#1c1f24', gauge: 6, label: 'W4' }
    ]
  },
  {
    id: 'starter', name: 'Стартер', desc: 'Замок зажигания, реле стартера, тяговое реле и масса.',
    items: [
      { k: 'bat', t: 'battery', x: 30, y: 190, name: 'АКБ 12 В', ref: 'G1' },
      { k: 'ign', t: 'ignition', x: 30, y: 30, name: 'Замок зажигания', ref: 'S1' },
      { k: 'fuseSt', t: 'fuse', x: 190, y: 50, name: 'Предохранитель 30 А', ref: 'F2' },
      { k: 'relSt', t: 'relay', x: 190, y: 140, name: 'Реле стартера', ref: 'K1' },
      { k: 'mot', t: 'motor', x: 360, y: 150, name: 'Стартер', ref: 'M2' },
      { k: 'grSt', t: 'ground', x: 380, y: 250, name: 'Масса двигателя', ref: 'M3' }
    ],
    wires: [
      { a: 'bat.+', b: 'ign.30', color: '#d32f2f', gauge: 6, label: 'W1' },
      { a: 'ign.50', b: 'relSt.86', color: '#f9a825', gauge: 1.5, label: 'W2' },
      { a: 'relSt.85', b: 'grSt.1', color: '#1c1f24', gauge: 1.5, label: 'W3' },
      { a: 'bat.+', b: 'fuseSt.1', color: '#d32f2f', gauge: 6, label: 'W4' },
      { a: 'fuseSt.2', b: 'relSt.30', color: '#d32f2f', gauge: 6, label: 'W5' },
      { a: 'relSt.87', b: 'mot.1', color: '#795548', gauge: 4, label: 'W6' },
      { a: 'mot.2', b: 'grSt.1', color: '#1c1f24', gauge: 4, label: 'W7' }
    ]
  },
  {
    id: 'ignition', name: 'Зажигание', desc: 'Катушка, ДПКВ и управление по сигналу ЭБУ.',
    items: [
      { k: 'ecu', t: 'ecu', x: 40, y: 40, name: 'ЭБУ двигателя', ref: 'A1' },
      { k: 'coilIg', t: 'coil', x: 250, y: 50, name: 'Катушка зажигания', ref: 'T1' },
      { k: 'crankD', t: 'crank', x: 250, y: 190, name: 'ДПКВ', ref: 'B1' },
      { k: 'fuseIg', t: 'fuse', x: 400, y: 66, name: 'Предохранитель 15 А', ref: 'F3' },
      { k: 'relIg', t: 'relay', x: 400, y: 150, name: 'Главное реле', ref: 'K2' },
      { k: 'grIg', t: 'ground', x: 490, y: 260, name: 'Масса двигателя', ref: 'M1' }
    ],
    wires: [
      { a: 'ecu.B2', b: 'coilIg.tr', color: '#f9a825', gauge: 0.75, label: 'W1' },
      { a: 'crankD.sig', b: 'ecu.A3', color: '#1565c0', gauge: 0.75, label: 'W2' },
      { a: 'fuseIg.2', b: 'coilIg.+', color: '#d32f2f', gauge: 2.5, label: 'W3' },
      { a: 'relIg.87', b: 'fuseIg.1', color: '#d32f2f', gauge: 2.5, label: 'W4' },
      { a: 'relIg.85', b: 'grIg.1', color: '#1c1f24', gauge: 1.5, label: 'W5' },
      { a: 'coilIg.out', b: 'grIg.1', color: '#1c1f24', gauge: 1.5, label: 'W6' }
    ]
  },
  {
    id: 'lights', name: 'Освещение', desc: 'Переключатель, реле, предохранитель и две фары.',
    items: [
      { k: 'swL', t: 'switch', x: 40, y: 60, name: 'Переключатель света', ref: 'S2' },
      { k: 'fuseLt', t: 'fuse', x: 180, y: 56, name: 'Предохранитель 15 А', ref: 'F4' },
      { k: 'relLt', t: 'relay', x: 180, y: 130, name: 'Реле света', ref: 'K3' },
      { k: 'lampL', t: 'lamp', x: 350, y: 100, name: 'Фара левая', ref: 'H1' },
      { k: 'lampR', t: 'lamp', x: 350, y: 200, name: 'Фара правая', ref: 'H2' },
      { k: 'grLt', t: 'ground', x: 470, y: 150, name: 'Масса кузова', ref: 'M1' }
    ],
    wires: [
      { a: 'swL.2', b: 'relLt.86', color: '#f9a825', gauge: 1, label: 'W1' },
      { a: 'relLt.85', b: 'grLt.1', color: '#1c1f24', gauge: 1, label: 'W2' },
      { a: 'fuseLt.2', b: 'relLt.30', color: '#d32f2f', gauge: 4, label: 'W3' },
      { a: 'relLt.87', b: 'lampL.1', color: '#d32f2f', gauge: 2.5, label: 'W4' },
      { a: 'lampL.2', b: 'lampR.1', color: '#d32f2f', gauge: 2.5, label: 'W5' },
      { a: 'lampR.2', b: 'grLt.1', color: '#1c1f24', gauge: 2.5, label: 'W6' }
    ]
  },
  {
    id: 'cooling', name: 'Вентилятор охлаждения', desc: 'Управление реле вентилятора от ЭБУ по ДТОЖ.',
    items: [
      { k: 'ecuCo', t: 'ecu', x: 40, y: 40, name: 'ЭБУ двигателя', ref: 'A1' },
      { k: 'relCo', t: 'relay', x: 250, y: 60, name: 'Реле вентилятора', ref: 'K4' },
      { k: 'fuseCo', t: 'fuse', x: 250, y: 190, name: 'Предохранитель 30 А', ref: 'F5' },
      { k: 'fanCo', t: 'fan', x: 430, y: 60, name: 'Вентилятор', ref: 'M4' },
      { k: 'temCo', t: 'temp', x: 250, y: 280, name: 'ДТОЖ', ref: 'B2' },
      { k: 'grCo', t: 'ground', x: 470, y: 170, name: 'Масса кузова', ref: 'M1' }
    ],
    wires: [
      { a: 'ecuCo.B3', b: 'relCo.86', color: '#f9a825', gauge: 0.75, label: 'W1' },
      { a: 'relCo.85', b: 'grCo.1', color: '#1c1f24', gauge: 1, label: 'W2' },
      { a: 'fuseCo.2', b: 'relCo.30', color: '#d32f2f', gauge: 4, label: 'W3' },
      { a: 'relCo.87', b: 'fanCo.1', color: '#d32f2f', gauge: 4, label: 'W4' },
      { a: 'fanCo.2', b: 'grCo.1', color: '#1c1f24', gauge: 4, label: 'W5' },
      { a: 'temCo.sig', b: 'ecuCo.A4', color: '#1565c0', gauge: 0.75, label: 'W6' }
    ]
  },
  {
    id: 'fuel', name: 'Топливная система', desc: 'Реле насоса, форсунки и сигналы управления.',
    items: [
      { k: 'ecuFu', t: 'ecu', x: 30, y: 40, name: 'ЭБУ двигателя', ref: 'A1' },
      { k: 'relFu', t: 'relay', x: 230, y: 60, name: 'Реле насоса', ref: 'K5' },
      { k: 'fuseFu', t: 'fuse', x: 230, y: 220, name: 'Предохранитель 15 А', ref: 'F6' },
      { k: 'pumpFu', t: 'pump', x: 430, y: 60, name: 'Топливный насос', ref: 'M5' },
      { k: 'inj1', t: 'injector', x: 430, y: 180, name: 'Форсунка 1', ref: 'Y1' },
      { k: 'inj2', t: 'injector', x: 430, y: 250, name: 'Форсунка 2', ref: 'Y2' },
      { k: 'grFu', t: 'ground', x: 520, y: 140, name: 'Масса кузова', ref: 'M1' }
    ],
    wires: [
      { a: 'ecuFu.B1', b: 'relFu.86', color: '#f9a825', gauge: 0.75, label: 'W1' },
      { a: 'relFu.85', b: 'grFu.1', color: '#1c1f24', gauge: 1, label: 'W2' },
      { a: 'fuseFu.2', b: 'relFu.30', color: '#d32f2f', gauge: 2.5, label: 'W3' },
      { a: 'relFu.87', b: 'pumpFu.1', color: '#795548', gauge: 2.5, label: 'W4' },
      { a: 'pumpFu.2', b: 'grFu.1', color: '#1c1f24', gauge: 2.5, label: 'W5' },
      { a: 'relFu.87', b: 'inj1.1', color: '#d32f2f', gauge: 1, label: 'W6' },
      { a: 'relFu.87', b: 'inj2.1', color: '#d32f2f', gauge: 1, label: 'W7' },
      { a: 'ecuFu.B4', b: 'inj1.2', color: '#2e7d32', gauge: 0.75, label: 'W8' },
      { a: 'ecuFu.B4', b: 'inj2.2', color: '#2e7d32', gauge: 0.75, label: 'W9' }
    ]
  },
  {
    id: 'abs', name: 'ABS', desc: 'Блок ABS, датчики скорости колёс, питание и масса.',
    items: [
      { k: 'ecuAb', t: 'ecu', x: 60, y: 40, name: 'Блок ABS', ref: 'A2' },
      { k: 'ws1', t: 'wss', x: 300, y: 40, name: 'Датчик скорости ПП', ref: 'B3' },
      { k: 'ws2', t: 'wss', x: 300, y: 120, name: 'Датчик скорости ПЛ', ref: 'B4' },
      { k: 'ws3', t: 'wss', x: 300, y: 200, name: 'Датчик скорости ЗП', ref: 'B5' },
      { k: 'ws4', t: 'wss', x: 300, y: 280, name: 'Датчик скорости ЗЛ', ref: 'B6' },
      { k: 'fuseAb', t: 'fuse', x: 60, y: 270, name: 'Предохранитель 30 А', ref: 'F7' },
      { k: 'grAb', t: 'ground', x: 180, y: 330, name: 'Масса кузова', ref: 'M1' }
    ],
    wires: [
      { a: 'ws1.sig', b: 'ecuAb.A2', color: '#1565c0', gauge: 0.75, label: 'W1' },
      { a: 'ws2.sig', b: 'ecuAb.A3', color: '#1565c0', gauge: 0.75, label: 'W2' },
      { a: 'ws3.sig', b: 'ecuAb.A4', color: '#1565c0', gauge: 0.75, label: 'W3' },
      { a: 'ws4.sig', b: 'ecuAb.B4', color: '#1565c0', gauge: 0.75, label: 'W4' },
      { a: 'fuseAb.2', b: 'ecuAb.A1', color: '#d32f2f', gauge: 4, label: 'W5' },
      { a: 'ecuAb.B1', b: 'grAb.1', color: '#1c1f24', gauge: 4, label: 'W6' }
    ]
  },
  {
    id: 'can', name: 'CAN-шина', desc: 'Магистраль между ЭБУ, блоком ABS и щитком приборов.',
    items: [
      { k: 'ecuEn', t: 'ecu', x: 40, y: 30, name: 'ЭБУ двигателя', ref: 'A1' },
      { k: 'canB', t: 'canbus', x: 280, y: 90, name: 'CAN-шина', ref: 'CAN1' },
      { k: 'ecuAb', t: 'ecu', x: 520, y: 30, name: 'Блок ABS', ref: 'A2' },
      { k: 'ecuDa', t: 'ecu', x: 280, y: 230, name: 'Щиток приборов', ref: 'A3' },
      { k: 'rTerm1', t: 'resistor', x: 280, y: 30, name: 'Терминатор 120 Ом', ref: 'R1' },
      { k: 'rTerm2', t: 'resistor', x: 520, y: 230, name: 'Терминатор 120 Ом', ref: 'R2' }
    ],
    wires: [
      { a: 'ecuEn.B1', b: 'canB.h1', color: '#6a1b9a', gauge: 0.75, label: 'W1' },
      { a: 'ecuEn.B2', b: 'canB.l1', color: '#6a1b9a', gauge: 0.75, label: 'W2' },
      { a: 'canB.h2', b: 'ecuAb.A1', color: '#6a1b9a', gauge: 0.75, label: 'W3' },
      { a: 'canB.l2', b: 'ecuAb.A2', color: '#6a1b9a', gauge: 0.75, label: 'W4' },
      { a: 'ecuEn.B3', b: 'ecuDa.A3', color: '#6a1b9a', gauge: 0.75, label: 'W5' },
      { a: 'rTerm1.1', b: 'canB.h1', color: '#6a1b9a', gauge: 0.75, label: 'W6' },
      { a: 'rTerm2.1', b: 'canB.l2', color: '#6a1b9a', gauge: 0.75, label: 'W7' }
    ]
  }
];

const WIRE_COLORS = [
  { name: 'Красный', hex: '#d32f2f' },
  { name: 'Чёрный', hex: '#1c1f24' },
  { name: 'Коричневый', hex: '#795548' },
  { name: 'Синий', hex: '#1565c0' },
  { name: 'Жёлтый', hex: '#f9a825' },
  { name: 'Зелёный', hex: '#2e7d32' },
  { name: 'Белый', hex: '#e6e6e6' },
  { name: 'Серый', hex: '#9e9e9e' },
  { name: 'Оранжевый', hex: '#ef6c00' },
  { name: 'Фиолетовый', hex: '#6a1b9a' },
  { name: 'Розовый', hex: '#d81b60' },
  { name: 'Салатовый', hex: '#9ccc65' }
];

const GAUGES = [0.5, 0.75, 1, 1.5, 2.5, 4, 6, 10, 16, 25];

const WIRE_MATERIAL = 'ПВАМ · медь · ПВХ';
const WIRE_SOURCE = 'snabcable.ru';
const WIRE_PRICE_DATE = '13.12.2026';

const WIRE_SECTIONS = [
  { mm2: 0.35, price: 9.4,   d: 1.4, mass: 5 },
  { mm2: 0.5,  price: 11.9,  d: 1.6, mass: 6 },
  { mm2: 0.75, price: 16.5,  d: 1.9, mass: 9 },
  { mm2: 1,    price: 21.1,  d: 2.1, mass: 12 },
  { mm2: 1.5,  price: 30.1,  d: 2.4, mass: 17 },
  { mm2: 2.5,  price: 48.1,  d: 3.0, mass: 28 },
  { mm2: 4,    price: 77.1,  d: 3.7, mass: 44 },
  { mm2: 6,    price: 113.1, d: 4.3, mass: 63 }
];

const WIRE_BASE = {
  'белый': '#e9e9e9', 'голубой': '#2f6fb0', 'синий': '#1565c0', 'желтый': '#e8b400', 'зеленый': '#2e7d32',
  'коричневый': '#6d4c41', 'красный': '#c62828', 'оранжевый': '#ef6c00', 'розовый': '#e05a8a',
  'серый': '#8d8d8d', 'фиолетовый': '#6a1b9a', 'черный': '#171717'
};

const WIRE_ADJ = {
  'бело': 'белый', 'голубо': 'голубой', 'сине': 'синий', 'желто': 'желтый', 'зелено': 'зеленый',
  'коричнево': 'коричневый', 'красно': 'красный', 'оранжево': 'оранжевый',
  'розово': 'розовый', 'серо': 'серый', 'фиолетово': 'фиолетовый', 'черно': 'черный'
};

const WIRE_COLOR_NAMES = [
  'белый', 'голубой', 'синий', 'желтый', 'зеленый', 'коричневый', 'красный', 'оранжевый', 'розовый', 'серый', 'фиолетовый', 'черный',
  'бело-голубой', 'бело-желтый', 'бело-зеленый', 'бело-коричневый', 'бело-красный', 'бело-розовый', 'бело-серый', 'бело-фиолетовый', 'бело-черный',
  'голубо-белый', 'голубо-желтый', 'голубо-зеленый', 'голубо-коричневый', 'голубо-красный', 'голубо-оранжевый', 'голубо-розовый', 'голубо-серый', 'голубо-черный',
  'желто-белый', 'желто-голубой', 'желто-зеленый', 'желто-коричневый', 'желто-красный', 'желто-оранжевый', 'желто-серый', 'желто-черный',
  'зелено-белый', 'зелено-голубой', 'зелено-желтый', 'зелено-коричневый', 'зелено-красный', 'зелено-оранжевый', 'зелено-розовый', 'зелено-серый', 'зелено-фиолетовый', 'зелено-черный',
  'коричнево-белый', 'коричнево-голубой', 'коричнево-зеленый', 'коричнево-красный', 'коричнево-оранжевый', 'коричнево-серый', 'коричнево-черный',
  'красно-белый', 'красно-голубой', 'красно-желтый', 'красно-зеленый', 'красно-оранжевый', 'красно-серый', 'красно-черный',
  'оранжево-белый', 'оранжево-голубой', 'оранжево-желтый', 'оранжево-зеленый', 'оранжево-красный', 'оранжево-черный',
  'розово-белый', 'розово-голубой', 'розово-желтый', 'розово-зеленый', 'розово-красный', 'розово-черный',
  'серо-белый', 'серо-голубой', 'серо-желтый', 'серо-зеленый', 'серо-коричневый', 'серо-красный', 'серо-розовый', 'серо-черный',
  'фиолетово-белый', 'фиолетово-голубой', 'фиолетово-желтый', 'фиолетово-зеленый', 'фиолетово-коричневый', 'фиолетово-красный', 'фиолетово-черный',
  'черно-белый', 'черно-голубой', 'черно-желтый', 'черно-зеленый', 'черно-красный', 'черно-серый'
];

function wireColorInfo(name) {
  var parts = String(name).split('-');
  if (parts.length === 1) {
    return { name: name, c1: WIRE_BASE[name] || '#888888', c2: null };
  }
  var a = WIRE_ADJ[parts[0]] || parts[0];
  var b = WIRE_ADJ[parts[1]] || parts[1];
  return { name: name, c1: WIRE_BASE[a] || '#888888', c2: WIRE_BASE[b] || '#eeeeee' };
}

const WIRE_COLORS_FULL = WIRE_COLOR_NAMES.map(wireColorInfo);
const WIRE_COLORS_MAIN = WIRE_COLORS_FULL.filter(function (c) { return !c.c2; });

function wireSection(mm2) {
  for (var i = 0; i < WIRE_SECTIONS.length; i++) if (Math.abs(WIRE_SECTIONS[i].mm2 - mm2) < 0.0001) return WIRE_SECTIONS[i];
  return null;
}
function wirePrice(mm2) {
  var s = wireSection(mm2);
  return s ? s.price : 0;
}
function wireColorByName(name) {
  for (var i = 0; i < WIRE_COLORS_FULL.length; i++) if (WIRE_COLORS_FULL[i].name === name) return WIRE_COLORS_FULL[i];
  return null;
}
