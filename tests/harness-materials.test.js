/* SportWire Studio — тесты материалов жгутов (Node.js, без зависимостей).
   Запуск:  node tests/harness-materials.test.js   (из корня проекта или репозитория) */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'app.js'), 'utf8');

function extractFn(name) {
  const i = SRC.indexOf('  function ' + name + '(');
  if (i < 0) throw new Error('function not found: ' + name);
  let j = SRC.indexOf('{', i), depth = 0, inStr = null;
  for (let k = j; k < SRC.length; k++) {
    const ch = SRC[k], prev = SRC[k - 1];
    if (inStr) { if (ch === inStr && prev !== '\\') inStr = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return SRC.slice(i, k + 1); }
  }
  throw new Error('unclosed function: ' + name);
}
function extractVar(name) {
  const key = '  var ' + name + ' = ';
  const i = SRC.indexOf(key);
  if (i < 0) throw new Error('var not found: ' + name);
  let depth = 0, inStr = null, inLine = false, inBlock = false;
  for (let k = i + key.length; k < SRC.length; k++) {
    const ch = SRC[k], prev = SRC[k - 1], next = SRC[k + 1];
    if (inLine) { if (ch === '\n') inLine = false; continue; }
    if (inBlock) { if (ch === '*' && next === '/') { inBlock = false; k++; } continue; }
    if (inStr) { if (ch === inStr && prev !== '\\') inStr = null; continue; }
    if (ch === '/' && next === '/') { inLine = true; k++; continue; }
    if (ch === '/' && next === '*') { inBlock = true; k++; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
    if (ch === '[' || ch === '{' || ch === '(') depth++;
    else if (ch === ']' || ch === '}' || ch === ')') depth--;
    else if (ch === ';' && depth === 0) return SRC.slice(i, k + 1);
  }
  throw new Error('unclosed var: ' + name);
}

const project = {
  harness: {
    /* n1 — точка излома (2 луча, не делит жгут); n2 — сращивание (butt, делит жгуты) */
    nodes: [{ id: 'n1', x: 100, y: 400 }, { id: 'n2', x: 500, y: 400, kind: 'butt' }],
    segments: [
      { id: 'hs1', a: 'c1', b: 'n1' },
      { id: 'hs2', a: 'n1', b: 'n2' },
      { id: 'hs3', a: 'n2', b: 'c2' },
    ],
    pos: { c1: { x: 0, y: 400 }, c2: { x: 600, y: 400 } },
    rot: {}, auto: {},
  },
};
const state = { sel: {}, hBendDraft: null };
let cfg = { show: false, enabled: false, pitch: 50, alternate: true };
const toasts = [];
const NODES = { c1: { x: 10, y: 400 }, c2: { x: 590, y: 400 }, n1: { x: 100, y: 400 }, n2: { x: 500, y: 400 } };
const sandbox = {
  project, state, toasts,
  braidCfg: () => cfg,
  hSegments: () => project.harness.segments,
  hNodeById: (id) => NODES[id] ? { id: id, x: NODES[id].x, y: NODES[id].y } : null,
  hSegEnds: (s) => ({ a: NODES[s.a], b: NODES[s.b] }),
  harnessBraidData: () => ({ segMap: {
    hs1: { pack: { entries: [{}, {}, {}], outerR: 5 } },
    hs2: { pack: { entries: [{}, {}, {}], outerR: 5 } },
    hs3: { pack: { entries: [{}, {}, {}], outerR: 5 } },
  } }),
  harnessStats: () => {
    const lay = sandbox.hBundleLayout(project.harness.segments);
    const bundleBySeg = {}, seen = {};
    lay.groups.forEach((g) => {
      const b = { id: g.id, segIds: g.segIds, mat: (g.segs[0] || {}).mat || '' };
      g.segIds.forEach((sid) => { bundleBySeg[sid] = b; });
    });
    return { bundleBySeg: bundleBySeg };
  },
  pushHistory: () => { }, scheduleAutosave: () => { }, renderAll: () => { },
  toast: (m) => { toasts.push(m); },
  projectDirty: false,
  console, Math, JSON, Object, Array, String, Number, isFinite, parseInt, parseFloat,
};
const code = [
  extractVar('HARNESS_MATERIALS'), extractVar('HMAT_STYLE'), extractVar('HMAT_SHORT'),
  'function round1(v){ return Math.round(v*10)/10; }',
  'function esc(s){ return String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }',
  'function clamp(v,a,b){ return Math.max(a, Math.min(b, v)); }',
  extractFn('hMatById'), extractFn('hMatShortName'), extractFn('hMatStyleFor'),
  extractFn('hBundleLayout'), extractFn('hApplyBundleMat'), extractFn('hSegmentMat'), extractFn('hMatOptionsHtml'),
  extractFn('hMatTubeSvg'), extractFn('hSegSVG'),
  extractFn('selectedHarnessBundles'), extractFn('hmAssignMaterial'),
].join('\n');
vm.createContext(sandbox);
vm.runInContext(code, sandbox);

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + String(extra).slice(0, 300) : '')); }
}
const seg = (id) => project.harness.segments.find((s) => s.id === id);

// ---- каталог материалов ----
const ids = sandbox.HARNESS_MATERIALS.map((m) => m.id);
check('каталог: есть «Кобра»', ids.includes('cobra'));
check('каталог: клеммы удалены', !ids.some((id) => id.startsWith('crimp-')));
check('каталог: цветная термоусадка удалена', !ids.includes('hs-21-color'));
check('каталог: состав', JSON.stringify(ids) === JSON.stringify(['hs-21', 'hs-31-glue', 'hs-41-glue', 'corr-pvc', 'corr-pp', 'corr-pa', 'corr-slit', 'cobra']), JSON.stringify(ids));
check('каталог: у каждого материала есть стиль отрисовки', sandbox.HARNESS_MATERIALS.every((m) => !!sandbox.hMatStyleFor(m)));
check('каталог: короткие подписи заданы', sandbox.HARNESS_MATERIALS.every((m) => !!sandbox.hMatShortName(m)));

// ---- назначение на логический жгут ----
check('hApplyBundleMat возвращает true', sandbox.hApplyBundleMat('hs2', 'cobra') === true);
check('назначение покрывает весь жгут с изломом (hs1+hs2), но не за сростком (hs3)', seg('hs1').mat === 'cobra' && seg('hs2').mat === 'cobra' && !seg('hs3').mat, JSON.stringify(project.harness.segments));
check('hSegmentMat читает материал', sandbox.hSegmentMat('hs1') && sandbox.hSegmentMat('hs1').id === 'cobra');
sandbox.hApplyBundleMat('hs1', '');
check('снятие материала очищает весь жгут', !seg('hs1').mat && !seg('hs2').mat);
sandbox.hApplyBundleMat('hs1', 'cobra');

// ---- мультивыбор ----
sandbox.hApplyBundleMat('hs3', '');
state.sel = { hs1: true, hs2: true };
let bundles = sandbox.selectedHarnessBundles();
check('выбраны участки одного жгута -> 1 логический жгут', bundles.length === 1 && bundles[0].id === 'hs2', JSON.stringify(bundles.map((b) => b.id)));
state.sel = { hs1: true, hs2: true, hs3: true };
bundles = sandbox.selectedHarnessBundles();
check('выбраны два жгута -> 2 логических жгута', bundles.length === 2, JSON.stringify(bundles.map((b) => b.id)));
toasts.length = 0;
sandbox.hmAssignMaterial('corr-pvc');
check('hmAssignMaterial назначает материал всем выбранным жгутам', seg('hs1').mat === 'corr-pvc' && seg('hs2').mat === 'corr-pvc' && seg('hs3').mat === 'corr-pvc', JSON.stringify(project.harness.segments));
check('toast для нескольких жгутов сообщает количество', toasts.some((t) => /выбранным жгутам \(2\)/.test(t)), JSON.stringify(toasts));
state.sel = {};
toasts.length = 0;
sandbox.hmAssignMaterial('cobra');
check('без выбранных жгутов материал не назначается + подсказка', seg('hs1').mat === 'corr-pvc' && toasts.some((t) => /Сначала выберите жгут/.test(t)), JSON.stringify(toasts));
sandbox.hApplyBundleMat('hs1', ''); seg('hs3') && delete seg('hs3').mat;

// ---- отрисовка ----
const st = { id: 'hs1', seg: seg('hs1'), count: 7, wires: [] };
for (const id of ids) {
  sandbox.hApplyBundleMat('hs1', id);
  cfg.show = false;
  const svg = sandbox.hSegSVG(st, false, null, null);
  check('канва: материал ' + id + ' рисуется без NaN', svg.includes('class="h-mat-group') && svg.includes('data-hmat="' + id + '"') && !svg.includes('NaN') && svg.includes('<path d="M'), svg.slice(0, 160));
}
// «Кобра» — диагональные полосы; гофра — рёбра; клеевая термоусадка — клеевой слой
sandbox.hApplyBundleMat('hs1', 'cobra'); cfg.show = false;
const cobraSvg = sandbox.hSegSVG(st, false, null, null);
check('Кобра: диагональные полосы', (cobraSvg.match(/stroke="#4a5d70"|stroke="#2a3847"/g) || []).length >= 4, 'bands=' + (cobraSvg.match(/stroke="#4a5d70"|stroke="#2a3847"/g) || []).length);
sandbox.hApplyBundleMat('hs1', 'corr-pvc'); cfg.show = false;
const corrSvg = sandbox.hSegSVG(st, false, null, null);
check('Гофра: поперечные рёбра', (corrSvg.match(/stroke="rgba\(8,12,18,\.58\)"/g) || []).length >= 3);
sandbox.hApplyBundleMat('hs1', 'hs-31-glue'); cfg.show = false;
const glueSvg = sandbox.hSegSVG(st, false, null, null);
check('Клеевая термоусадка: клеевой слой', glueSvg.includes('stroke="#d99b38"'));
// выделение — класс .selected на группе, а не перерисовка
sandbox.hApplyBundleMat('hs1', 'cobra');
state.sel = { hs1: true };
const selSvg = sandbox.hSegSVG(st, false, null, null);
check('выделение: группа получает класс selected и слой подсветки', selSvg.includes('class="h-mat-group selected"') && selSvg.includes('h-mat-halo'));
state.sel = {};
// толщина с материалом = толщине с плетением
const widB = Math.max(8, Math.min(22, 6 + Math.sqrt(st.count) * 2.6));
const haloW = /class="h-mat-halo" d="[^"]*" fill="none" stroke="#ffb866" stroke-width="([0-9.]+)"/.exec(selSvg);
check('толщина жгута с материалом совпадает с толщиной плетения', !!haloW && Math.abs(parseFloat(haloW[1]) - (widB + 5)) < 0.11, haloW && haloW[1] + ' vs ' + (widB + 5));
// печать: префикс clipPath, чтобы не конфликтовать с живой канвой
const printSvg = sandbox.hSegSVG(st, true, null, null);
check('печать: clipPath с префиксом hmatp-', printSvg.includes('id="hmatp-hs1"') && printSvg.includes('url(#hmatp-hs1)'), printSvg.slice(0, 160));
// плетение включено -> плетение вместо материала
sandbox.hApplyBundleMat('hs1', 'cobra'); cfg.show = true;
const braidSvg = sandbox.hSegSVG(st, false, null, null);
check('плетение вкл: рисуется плетение, без h-mat-group', braidSvg.includes('h-braid-bg') && !braidSvg.includes('h-mat-group'));
cfg.show = false;
sandbox.hApplyBundleMat('hs1', '');
const plainSvg = sandbox.hSegSVG(st, false, null, null);
check('плетение выкл + без материала: обычный жгут', plainSvg.includes('class="h-seg') && !plainSvg.includes('h-mat-group'));

// ---- статические проверки интеграции (без DOM) ----
const has = (needle) => SRC.includes(needle);
check('клавиатура: Enter/Space на кнопке «Назначить» не перехватывается', SRC.includes("if (e.target.closest && e.target.closest('button')) return;"));
check('карточка: шапка — отдельная кнопка (role=button, data-hm-head)', SRC.includes('data-hm-head=') && SRC.includes('role="button" tabindex="0"'));
check('спецификация: колонка «Материал» и сводка «Материалы жгутов»', SRC.includes('<th>Материал</th>') && SRC.includes('Материалы жгутов'));
check('CSV: блок «Жгуты» и «Материалы жгутов»', SRC.includes("rows.push(['Жгуты']);") && SRC.includes("rows.push(['Материалы жгутов']);"));
check('печать: материал в строках жгутов и сводка', SRC.includes("' · материал: '") && SRC.includes('Материалы жгутов: '));
check('экспорт: проверка контента учитывает жгуты', SRC.includes('function hasExportContent') && !/if \(!project\.components\.length\) \{ toast\('Схема пуста'/.test(SRC));
// метка материала у подписи длины
check('подпись длины: «м · <материал>»', /var ltext = fmtN\(st\.length, 2\) \+ ' м' \+ \(lbMat \? ' · ' \+ hMatShortName\(lbMat\) : ''\)/.test(SRC));

console.log('\nRESULT: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
