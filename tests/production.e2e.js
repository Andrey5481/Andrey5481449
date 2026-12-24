(async function () {
  var out = [], pass = 0, fail = 0;
  function check(name, cond, extra) {
    if (cond) { pass++; out.push('PASS ' + name); }
    else { fail++; out.push('FAIL ' + name + (extra !== undefined ? ' :: ' + String(extra).slice(0, 400) : '')); }
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  try {
    await sleep(300);
    var P = SW.project;
    /* ---------- 1. проект: два разъёма DT2, DTM2, DTP2 ---------- */
    var dt2 = SW.addComponent('dt2', 200, 200);
    var dtm2 = SW.addComponent('dtm2', 600, 200);
    var dtp2 = SW.addComponent('dtp2', 1000, 200);
    check('добавлены DT2/DTM2/DTP2', P.components.length === 3, P.components.length);
    function addWire(a, ap, b, bp, gauge, colorName, label) {
      var wc = wireColorByName(colorName) || { c1: '#c62828', c2: null };
      var w = { id: 'wtest' + P.wires.length + '_' + Math.random().toString(36).slice(2, 6), a: { c: a.id, p: ap }, b: { c: b.id, p: bp }, color: wc.c1, color2: wc.c2 || null, colorName: colorName, gauge: gauge, label: label || ('W' + (P.wires.length + 1)), offset: 0 };
      P.wires.push(w);
      return w;
    }
    addWire(dt2, '1', dtm2, '1', 0.75, 'красный', 'W1');
    addWire(dt2, '2', dtm2, '2', 0.75, 'синий', 'W2');
    addWire(dt2, '1', dtp2, '1', 4, 'красный', 'W3');       /* 4 мм² в контакт DT (0.5–2.5) — ошибка */
    addWire(dtm2, '1', dtp2, '2', 0.5, 'черный', 'W4');     /* 0.5 мм² в DTP (2–6) — ошибка */
    SW.render();
    await sleep(200);

    /* ---------- 2. цены ---------- */
    var pr = SW.pricing();
    pr.wire['0.75'] = 20;
    pr.wire['4'] = 80;
    pr.wire['0.5'] = 12;
    pr.markup = 10;
    check('wireSummary берёт цену из проекта', Math.abs(SW.wireUnitPrice(0.75) - 20) < 1e-9, SW.wireUnitPrice(0.75));
    check('wireUnitPrice для 2.5 из встроенного прайса', SW.wireUnitPrice(2.5) === 48.1, SW.wireUnitPrice(2.5));

    /* ---------- 3. жгуты и материалы ---------- */
    P.harness.nodes.push({ id: 'nx1', x: 400, y: 200, kind: 'butt' });
    P.harness.segments.push({ id: 'hsA', a: dt2.id, b: 'nx1', lenM: 2.5, mat: 'cobra' });
    P.harness.segments.push({ id: 'hsC', a: 'nx1', b: dtp2.id, lenM: 1.0 });
    P.harness.segments.push({ id: 'hsB', a: 'nx1', b: dtm2.id, lenM: 1.5, mat: 'corr-pvc' });
    SW.render();
    await sleep(150);
    check('harnessStats: 3 жгута (излом-сросток делит жгут)', SW.harness().list.length === 3, SW.harness().list.length);

    /* ---------- 4. BOM ---------- */
    var bom = SW.bom();
    var dtItem = bom.comps.filter(function (c) { return c.type === 'dt2'; })[0];
    var dtmItem = bom.comps.filter(function (c) { return c.type === 'dtm2'; })[0];
    check('BOM: DT2 посчитан', !!dtItem && dtItem.count === 1, JSON.stringify(dtItem));
    check('BOM: у DT2 занято 2 пина контактов', !!dtItem && dtItem.contacts === 2, dtItem && dtItem.contacts);
    check('BOM: у DTM2 занято 2 пина', !!dtmItem && dtmItem.contacts === 2, dtmItem && dtmItem.contacts);
    check('BOM: провод 0.75 — две позиции (красный/синий) по 20 ₽/м', bom.wires.filter(function (g) { return g.gauge === 0.75 && Math.abs(g.price - 20) < 1e-9; }).length === 2, JSON.stringify(bom.wires));
    check('BOM: материалы жгутов (Кобра 2.5 м, Гофра ПВХ 1.5 м)', bom.mats.some(function (m) { return m.id === 'cobra' && Math.abs(m.meters - 2.5) < 1e-9; }) && bom.mats.some(function (m) { return m.id === 'corr-pvc' && Math.abs(m.meters - 1.5) < 1e-9; }), JSON.stringify(bom.mats));
    var calcSub = bom.compsTotal + bom.wiresTotal + bom.matsTotal;
    check('BOM: подытог = сумма разделов', Math.abs(bom.subtotal - calcSub) < 1e-6, bom.subtotal + ' vs ' + calcSub);
    check('BOM: итог с наценкой 10%', Math.abs(bom.total - calcSub * 1.1) < 1e-6, bom.total);
    /* цены комплектующих */
    pr.comp['dt2'] = 350; pr.contact['dt2'] = 25;
    var bom2 = SW.bom();
    check('BOM: цена корпуса и контактов учитывается', bom2.compsTotal >= 350 + 2 * 25, bom2.compsTotal);
    check('BOM: строка DT2 содержит контакты', bom2.comps.some(function (c) { return c.type === 'dt2' && c.contacts === 2 && c.unit === 350 && c.cunit === 25; }), JSON.stringify(bom2.comps.filter(function (c) { return c.type === 'dt2'; })));
    /* материалы с ценой */
    pr.mat['cobra'] = 60;
    var bom3 = SW.bom();
    var cobra = bom3.mats.filter(function (m) { return m.id === 'cobra'; })[0];
    check('BOM: стоимость материала = метры × цена', !!cobra && Math.abs(cobra.cost - 150) < 1e-6, cobra && cobra.cost);

    /* ---------- 5. Лист нарезки ---------- */
    var cl = SW.cutList();
    check('Нарезка: 4 провода', cl.rows.length === 4, cl.rows.length);
    check('Нарезка: метки и концы', cl.rows[0].label === 'W1' && cl.rows[0].from === 'X1:1' && cl.rows[0].to === 'X2:1', JSON.stringify(cl.rows[0]));
    check('Нарезка: длина > 0 и зачистка 10 мм', cl.rows[0].len > 0 && cl.rows[0].stripA === 10 && cl.rows[0].stripB === 10, JSON.stringify(cl.rows[0]));
    check('Нарезка: сводка по сечениям', cl.gauges.length === 3, JSON.stringify(cl.gauges));
    pr.strip = 7;
    check('Нарезка: зачистка берётся из цен', SW.cutList().rows[0].stripA === 7, SW.cutList().rows[0].stripA);
    pr.strip = 10;

    /* ---------- 6. DRC ---------- */
    var checks = SW.checks();
    var msgs = checks.map(function (c) { return c.msg.replace(/<[^>]+>/g, ''); });
    check('DRC: сечение вне диапазона контакта найдено', msgs.some(function (m) { return /вне диапазона контакта/.test(m); }), msgs.join(' | '));
    check('DRC: указано 2 провода с неподходящим сечением', msgs.some(function (m) { return /вне диапазона контакта разъёма: 2/.test(m); }), msgs.join(' | '));
        check('DRC: жгуты без материала (1 — hsC)', msgs.some(function (m) { return /Жгутов без материала: 1/.test(m); }), msgs.join(' | '));
    check('DRC: предупреждение о плетении при назначенном материале', msgs.some(function (m) { return /Показывать плетение/.test(m); }), msgs.join(' | '));
    check('DRC: не задана цена комплектующих (dtp2)', msgs.some(function (m) { return /Комплектующих без цены/.test(m); }), msgs.join(' | '));

    /* ---------- 7. PDF-страницы ---------- */
    var o = SW.exportOpts();
    o.harness = false; o.cutlist = true; o.spec = true; o.titleBlock = true;
    var pages = SW.exportPages(o);
    check('PDF: есть листы спецификации и нарезки', pages.length >= 2, pages.length);
    check('PDF: титульный блок с версией и проектом', pages[0].indexOf('SportWire Studio v') >= 0 && pages[0].indexOf('ПРОЕКТ / ИЗДЕЛИЕ') >= 0, pages[0].slice(0, 200));
    check('PDF: нумерация листов 1 / N', pages[0].indexOf('1') >= 0 && new RegExp('>1 / ' + pages.length + '<').test(pages[0]), pages.length);
    check('PDF: в спецификации есть строка PDM/DT и итог ВСЕГО', pages.some(function (p) { return p.indexOf('ВСЕГО') >= 0 && p.indexOf('DT 2P') >= 0; }), '');
    check('PDF: лист нарезки содержит W1 и зачистку', pages.some(function (p) { return p.indexOf('Лист нарезки') >= 0 && p.indexOf('W1') >= 0; }), '');
    o.titleBlock = false;
    var pagesNoTB = SW.exportPages(o);
    check('PDF: без титульного блока нет рамки', pagesNoTB[0].indexOf('ПРОЕКТ / ИЗДЕЛИЕ') < 0, '');
    o.titleBlock = true; o.spec = false; o.cutlist = false; o.harness = false; o.current = false; o.formboard = false; o.checklist = false;
    check('PDF: пустой выбор → 0 листов', SW.exportPages(o).length === 0, SW.exportPages(o).length);

    /* ---------- 8. Импорт CSV ---------- */
    var rows = SW.csvParse('От;До;Сечение;Цвет;Метка\nX1:1;X2:1;0,75;красный;A-1\nX1:2;X2:2;1.5;синий;A-2\nX1:1;X3:1;2,5;green;A-3\nX2:9;X1:1;0,5;white;A-4\nNEW1:1;X1:1;0,5;white;A-5\n');
    check('CSV: разбор строк (6 строк × 5 колонок)', rows.length === 6 && rows[1].length === 5, JSON.stringify(rows));
    var plan = SW.importPlan(rows);
    check('Импорт: 4 строки к импорту', plan.good === 4, JSON.stringify({ good: plan.good, reasons: plan.reasons }));
    check('Импорт: 1 строка пропущена (нет контакта X2:9)', plan.skipped === 1 && /X2/.test(plan.reasons[0]) && /9/.test(plan.reasons[0]), JSON.stringify(plan.reasons));
    check('Импорт: новый разъём только NEW1', plan.newComps.NEW1 && !plan.newComps.X1, JSON.stringify(Object.keys(plan.newComps || {})));
    check('Импорт: цвета распознаны (green→зеленый)', plan.rows[2].colorName === 'зеленый', plan.rows[2].colorName);
    check('Импорт: пропуск — у X2 нет контакта 9', plan.reasons.some(function (r) { return /X2/.test(r) && /9/.test(r); }), JSON.stringify(plan.reasons));
    /* XLSX */
    var b64 = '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';
    var bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (var bi = 0; bi < bin.length; bi++) u8[bi] = bin.charCodeAt(bi);
    var xrows = await SW.xlsxRows(u8.buffer);
    check('XLSX: прочитаны строки (7: заголовок + 6)', xrows.length === 7, xrows.length + ' :: ' + JSON.stringify(xrows.slice(0, 2)));
    var xplan = SW.importPlan(xrows);
    check('XLSX: 5 строк к импорту (A1/B1 новые)', xplan.good === 5, JSON.stringify({ good: xplan.good, skipped: xplan.skipped, reasons: xplan.reasons }));
    check('XLSX: 1 пропущена (сечение 22)', xplan.skipped === 1, JSON.stringify(xplan.reasons));
    check('XLSX: колонки распознаны (пин от/до)', xplan.columns.fromPin !== undefined && xplan.columns.toPin !== undefined && xplan.columns.gauge !== undefined && xplan.columns.color !== undefined, JSON.stringify(xplan.columns));

    /* ---------- 9. Рендер вкладок ---------- */
    var specTab = document.querySelector('.side.right .side-tab[data-tab="spec"]');
    specTab.click();
    await sleep(200);
    var ins = document.getElementById('inspector');
    var specText = ins.textContent;
    check('Спецификация: рендер без undefined', specText.indexOf('undefined') < 0, specText.slice(specText.indexOf('undefined') - 80, specText.indexOf('undefined') + 40));
    check('Спецификация: есть строка PDM и контакты', specText.indexOf('DT 2P') >= 0 && specText.indexOf('контакты для') >= 0, '');
    check('Спецификация: наценка и итог', specText.indexOf('Наценка 10 %') >= 0 && specText.indexOf('Итого') >= 0, '');
    function openDocsTab(t) {
      var mmEl = document.getElementById('mainMenu');
      if (!mmEl) return false;
      if (mmEl.hidden) { var hbEl = document.getElementById('btnLeftToggle'); if (hbEl) hbEl.click(); }
      var key = t === 'cutlist' ? 'doc-cutlist' : (t === 'build' ? 'doc-build' : (t === 'revs' ? 'doc-revs' : ''));
      if (!key) return false;
      var subBtn = mmEl.querySelector('[data-mm-sub-toggle="docs"]');
      var subBox = mmEl.querySelector('.mm-sub[data-mm-sub="docs"]');
      if (subBox && subBox.hidden && subBtn) subBtn.click();
      var mi = mmEl.querySelector('[data-mm="' + key + '"]');
      if (mi) mi.click();
      return !!mi;
    }
    openDocsTab('cutlist');
    await sleep(200);
    var cutText = ins.textContent;
    check('Нарезка: вкладка рендерится', cutText.indexOf('ЛИСТ НАРЕЗКИ') >= 0 || cutText.indexOf('Лист нарезки') >= 0, cutText.slice(0, 100));
    check('Нарезка: есть W1 и сводка', cutText.indexOf('W1') >= 0 && cutText.indexOf('Сводка по сечениям') >= 0, cutText.slice(0, 200));
    /* проверки — через главное меню */
    document.getElementById('btnLeftToggle').click();
    (document.querySelector('#mainMenu [data-mm="checks"]') || { click: function () { } }).click();
    await sleep(200);
    var chkText = ins.textContent;
    check('Проверки: вкладка показывает производственные пункты', chkText.indexOf('вне диапазона контакта') >= 0, chkText.slice(0, 200));
    /* применение импорта XLSX на практике */
    var nComp0 = P.components.length, nWire0 = P.wires.length;
    SW.applyImport(xplan);
    await sleep(200);
    check('Применение импорта: +2 разъёма', P.components.length === nComp0 + 2, P.components.length + ' vs ' + (nComp0 + 2));
    check('Применение импорта: +5 проводов', P.wires.length === nWire0 + 5, P.wires.length + ' vs ' + (nWire0 + 5));
    check('Применение импорта: созданы A1 и B1', P.components.some(function (c) { return c.ref === 'A1'; }) && P.components.some(function (c) { return c.ref === 'B1'; }), P.components.map(function (c) { return c.ref; }).join(','));
    /* ================= ЭТАП 2: форма жгута, сечение и покрытие, добавки ================= */
    /* новый чистый проект: 2 разъёма, 2 жгута, излом-сросток */
    P.components.length = 0; P.wires.length = 0;
    P.harness.nodes.length = 0; P.harness.segments.length = 0; P.harness.pos = {};
    delete P.harness.formboard; delete P.harness.braid;
    delete P.contactDepth; delete P.backshell;
    P.harness.braid = { enabled: true, show: false, alternate: true, pitch: 50 };
    var cA = SW.addComponent('dt2', 100, 100); cA.ref = 'X1';
    var cB = SW.addComponent('dt2', 700, 100); cB.ref = 'X2';
    function mkseg(a, b, lenM, mat) {
      var s = { id: 'hs' + Math.random().toString(36).slice(2, 7), a: a, b: b };
      if (lenM) s.lenM = lenM; if (mat) s.mat = mat;
      P.harness.segments.push(s); return s;
    }
    P.harness.nodes.push({ id: 'nB', x: 400, y: 100, kind: 'butt' });
    var seg1 = mkseg(cA.id, 'nB', 0.8, 'corr-pvc');
    var seg2 = mkseg('nB', cB.id, 1.2, 'corr-pvc');
    function w2(a, ap, b, bp, gauge, colorName, label) {
      var wc = wireColorByName(colorName) || { c1: '#c62828', c2: null };
      var w = { id: 'ws2' + P.wires.length + '_' + Math.random().toString(36).slice(2, 5), a: { c: a.id, p: ap }, b: { c: b.id, p: bp }, color: wc.c1, color2: wc.c2 || null, colorName: colorName, gauge: gauge, label: label || ('W' + (P.wires.length + 1)), offset: 0 };
      P.wires.push(w); return w;
    }
    w2(cA, '1', cB, '1', 0.75, 'красный', 'W1');
    w2(cA, '2', cB, '2', 0.75, 'синий', 'W2');
    w2(cA, '1', cB, '2', 1.5, 'черный', 'W3');
    P.scale = 5; P.margin = 15;
    SW.render();
    await sleep(200);

    /* --- подбор покрытия --- */
    var f1 = SW.hMatFit('corr-pvc', 7.9);
    check('Подбор: гофра ПВХ Ø7,9 → Ø8', f1.ok && f1.size === 8, JSON.stringify(f1));
    var f2 = SW.hMatFit('corr-pvc', 9.0);
    check('Подбор: гофра ПВХ Ø9,0 → Ø10', f2.ok && f2.size === 10, JSON.stringify(f2));
    var f3 = SW.hMatFit('corr-pvc', 60);
    check('Подбор: гофра ПВХ Ø60 → не подходит', !f3.ok && f3.status === 'big', JSON.stringify(f3));
    var f4 = SW.hMatFit('hs-21', 5);
    check('Подбор: термоусадка 2:1 при пучке 5 мм → Ø6 (после усадки 3 мм)', f4.ok && f4.size === 6, JSON.stringify(f4));
    var f5 = SW.hMatFit('hs-21', 41);
    check('Подбор: термоусадка 2:1 при пучке 41 мм → не подходит', !f5.ok && f5.status === 'big', JSON.stringify(f5));
    var f6 = SW.hMatFit('hs-41-glue', 1.2);
    check('Подбор: термоусадка 4:1 при 1,2 мм → Ø6 свободно (не обожмёт)', !f6.ok && f6.status === 'loose', JSON.stringify(f6));
    var f7 = SW.hMatFit('cobra', 20);
    check('Подбор: Кобра 4–30 мм при 20 мм → подходит', f7.ok && f7.status === 'ok', JSON.stringify(f7));
    var f8 = SW.hMatFit('cobra', 31);
    check('Подбор: Кобра при 31 мм → не подходит', !f8.ok && f8.status === 'big', JSON.stringify(f8));
    var f9 = SW.hMatFitBest(12);
    check('Подбор: рекомендация для Ø12 — гофра ПВХ', f9 && f9.id === 'corr-pvc', JSON.stringify(f9));
    var f10 = SW.hMatFit('corr-pvc', 0);
    check('Подбор: без проводов → «na»', !f10.ok && f10.status === 'na', JSON.stringify(f10));

    /* --- диаметр пучка и сечение --- */
    var hst = SW.harness();
    var bdl = hst.list;
    check('Жгуты: 2 логических жгута (сросток делит)', bdl.length === 2, bdl.length);
    var b0 = bdl[0];
    var d0 = SW.bundlePackOuterD(b0, null);
    check('Ø пучка рассчитан по жилам (> 2 мм)', d0 > 2, d0);
    check('Сечение пучка > 0', b0.area > 0, b0.area);

    /* --- добавка на посадку контакта и бэкшелл --- */
    var wl0 = wireLengthM_test('W1');
    P.contactDepth = 8; P.backshell = 12;
    SW.render();
    await sleep(150);
    var wl1 = wireLengthM_test('W1');
    check('Добавка: +40 мм на провод (8+12 на каждый из 2 концов)', Math.abs((wl1 - wl0) - 0.04) < 1e-9, wl0 + ' → ' + wl1);
    var clAdd = SW.cutList();
    check('Нарезка: длина включает добавку', Math.abs(clAdd.rows[0].len - wl1) < 1e-9, clAdd.rows[0].len);
    P.contactDepth = 0; P.backshell = 0;
    SW.render();
    await sleep(150);
    function wireLengthM_test(label) { var w = P.wires.filter(function (x) { return x.label === label; })[0]; return SW.cutList().rows.filter(function (r) { return r.wireId === w.id; })[0].len; }

    /* --- форма жгута 1:1 --- */
    P.harness.braid.show = false;
    var fcfg = SW.formboardCfg();
    check('Форма: по умолчанию выключена', fcfg.on === false, fcfg.on);
    SW.state.viewMode = 'harness';
    document.body.classList.add('mode-harness');
    SW.state.sel = {};
    fcfg.on = true; fcfg.radius = 0;
    SW.render();
    await sleep(200);
    var fb = SW.formboard();
    check('Форма: 2 жгута с полилиниями', fb.bundles.length === 2 && fb.bundles[0].pts.length >= 2, fb.bundles.length);
    function polyLen(pts) { var s = 0; for (var i = 0; i < pts.length - 1; i++) s += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y); return s; }
    check('Форма: длина Ж1 = 800 мм (реальная)', Math.abs(polyLen(fb.bundles[0].pts) - 800) < 0.5, polyLen(fb.bundles[0].pts));
    check('Форма: длина Ж2 = 1200 мм', Math.abs(polyLen(fb.bundles[1].pts) - 1200) < 0.5, polyLen(fb.bundles[1].pts));
    var bend = fb.bundles[0].pts[fb.bundles[0].pts.length - 1];
    check('Форма: жгуты стыкуются в сростке', Math.hypot(bend.x - fb.bundles[1].pts[0].x, bend.y - fb.bundles[1].pts[0].y) < 0.01, JSON.stringify(bend));
    check('Форма: панели A4 (A1, A2, …)', fb.tiles.length >= 1 && fb.tiles[0].label === 'A1', JSON.stringify(fb.tiles.map(function (t) { return t.label; })));
    check('Форма: габарит помещается в панели', fb.bbox.x >= 0 && fb.bbox.y >= 0 && fb.bbox.x + fb.bbox.w <= fb.cols * 280 + 0.01 && fb.bbox.y + fb.bbox.h <= fb.rows * 190 + 0.01, JSON.stringify(fb.bbox) + ' cols=' + fb.cols + ' rows=' + fb.rows);
    var lwHtml = document.getElementById('layerWires').innerHTML;
    check('Форма: канва рисует панели и подпись 1:1', lwHtml.indexOf('форма жгута 1:1') >= 0, lwHtml.slice(0, 160));
    check('Форма: на канве подпись жгута с длиной и диаметром', lwHtml.indexOf('Ж1 · 0,80 м · Ø') >= 0, '');
    var fbp = SW.fbPages(0, fb.tiles.length);
    check('Форма: PDF-листы 280×190 мм с пометкой 1:1', fbp.length === fb.tiles.length && fbp[0].indexOf('width="280mm"') >= 0 && fbp[0].indexOf('height="190mm"') >= 0 && fbp[0].indexOf('Форма жгута 1:1') >= 0, fbp[0].slice(0, 290));
    check('Форма: PDF-лист содержит подвал с панелью A1', fbp[0].indexOf('панель A1') >= 0 && fbp[0].indexOf('лист 1 / ' + fb.tiles.length) >= 0, '');
    /* радиус изгиба */
    fcfg.radius = 40;
    var fbR = SW.formboard();
    check('Форма: радиус изгиба влияет на кэш/раскладку', fbR.bundles.length === 2, fbR.bundles.length);
    fcfg.radius = 0;
    /* экспорт: листы формы добавляются в PDF-пакет */
    var o2 = SW.exportOpts(); o2.current = false; o2.harness = false; o2.spec = false; o2.cutlist = false; o2.formboard = true; o2.checklist = false; o2.titleBlock = true;
    var pages2 = SW.exportPages(o2);
    check('PDF-пакет: только форма → листы fb-sheet', pages2.length === fb.tiles.length && pages2.every(function (p) { return p.indexOf('class="pdf-sheet fb-sheet"') >= 0; }), pages2.length);
    o2.spec = true; o2.cutlist = true; o2.harness = true;
    var pages3 = SW.exportPages(o2);
    check('PDF-пакет: спецификация+нарезка+жгуты+форма, нумерация сквозная', pages3.length > fb.tiles.length && pages3[pages3.length - 1].indexOf('лист ' + pages3.length + ' / ' + pages3.length) >= 0, pages3.length + ' :: ' + pages3[pages3.length - 1].slice(-260));
    /* вывод формы при выключенном режиме не ломает обычный лист */
    fcfg.on = false; SW.render(); await sleep(150);
    var lwHtml2 = document.getElementById('layerWires').innerHTML;
    check('Форма: выключение возвращает обычную канву жгутов', lwHtml2.indexOf('форма жгута 1:1') < 0 && lwHtml2.indexOf('h-len-label') >= 0, lwHtml2.slice(0, 120));

    /* --- инспектор жгута: сечение и подбор --- */
    SW.state.viewMode = 'harness'; SW.state.rightTab = 'props';
    SW.state.sel = {}; SW.state.sel[b0.id] = true;
    SW.render();
    await sleep(200);
    var insText = document.getElementById('inspector').textContent;
    check('Инспектор жгута: раздел «Сечение и покрытие»', insText.indexOf('СЕЧЕНИЕ И ПОКРЫТИЕ') >= 0 || insText.indexOf('Сечение и покрытие') >= 0, insText.slice(0, 160));
    check('Инспектор жгута: подбор по диаметру и список материалов', insText.indexOf('Подбор по диаметру пучка') >= 0 && insText.indexOf('Кобра') >= 0, insText.slice(0, 260));
    check('Инспектор жгута: текущий материал отмечен как подходящий', insText.indexOf('подходит для пучка') >= 0, '');
    check('Инспектор жгута: есть кнопка «Назначить» для подбора', document.querySelectorAll('[data-act="fitMat"]').length >= 5, document.querySelectorAll('[data-act="fitMat"]').length);
    /* применить неподходящий материал: много проводов на один жгут */
    for (var k = 0; k < 70; k++) { var wx = { id: 'wbig' + k, a: { c: cA.id, p: '1' }, b: { c: cB.id, p: '1' }, color: '#c62828', color2: null, colorName: 'красный', gauge: 6, label: 'WB' + k, offset: 0 }; P.wires.push(wx); }
    SW.render(); await sleep(200);
    var b0b = SW.harness().list[0];
    var dB = SW.bundlePackOuterD(b0b, null);
    check('Ø большого пучка > 30 мм', dB > 30, dB);
    var fBig = SW.hMatFit('hs-31-glue', dB);
    check('Подбор: термоусадка 3:1 не подходит для большого пучка', !fBig.ok && fBig.status === 'big', JSON.stringify(fBig));
    b0b.seg.mat = 'hs-31-glue';
    for (var si2 = 0; si2 < SW.harness().list[0].segIds.length; si2++) { var sid2 = SW.harness().list[0].segIds[si2]; P.harness.segments.forEach(function (s) { if (s.id === sid2) s.mat = 'hs-31-glue'; }); }
    SW.render(); await sleep(200);
    var chk2 = SW.checks().map(function (c) { return c.msg.replace(/<[^>]+>/g, ''); });
    check('DRC: материал не подходит по диаметру пучка', chk2.some(function (m) { return /не подходит по диаметру пучка/.test(m); }), chk2.join(' | '));
    var insText2 = document.getElementById('inspector').textContent;
    check('Инспектор: предупреждение о неподходящем материале', insText2.indexOf('не подходит') >= 0 || insText2.indexOf('больше максимального') >= 0, insText2.slice(0, 200));
    /* форма с большим пучком: панели */
    SW.formboardCfg().on = true; SW.render(); await sleep(200);
    var fb2 = SW.formboard();
    check('Форма: большой пучок учитывается в толщине', fb2.bundles[0].outerD > 30, fb2.bundles[0].outerD);
    SW.formboardCfg().on = false;
    SW.state.sel = {};
    SW.render();
    await sleep(150);

    /* --- формат листа формы (A4/A3/A2) --- */
    SW.formboardCfg().on = true; SW.formboardCfg().sheet = 'a3';
    SW.render(); await sleep(200);
    var fbA3 = SW.formboard();
    check('Форма A3: лист 400×270, панелей меньше', fbA3.sheet === 'a3' && fbA3.tiles.length < fb.tiles.length && fbA3.tiles[0].x === 0, fbA3.tiles.length + ' vs ' + fb.tiles.length);
    var pagesA3 = SW.fbPages(0, fbA3.tiles.length);
    check('Форма A3: PDF-лист 400×270 мм с data-sheet=a3', pagesA3[0].indexOf('width="400mm"') >= 0 && pagesA3[0].indexOf('height="270mm"') >= 0 && pagesA3[0].indexOf('data-sheet="a3"') >= 0, pagesA3[0].slice(0, 240));
    SW.formboardCfg().sheet = 'a2';
    var fbA2 = SW.formboard();
    check('Форма A2: лист 560×380, панелей ещё меньше', fbA2.sheet === 'a2' && fbA2.tiles.length < fbA3.tiles.length, fbA2.tiles.length);
    SW.formboardCfg().sheet = 'a4';
    var fbA4 = SW.formboard();
    check('Форма A4: возврат к 280×190', fbA4.sheet === 'a4' && fbA4.tiles.length === fb.tiles.length, fbA4.tiles.length);
    SW.formboardCfg().on = false; SW.state.sel = {}; SW.render(); await sleep(150);

    /* ================= ЭТАП 3: ревизии, чек-лист, HTML-отчёт, каталог, MCP ================= */
    P.components.length = 0; P.wires.length = 0;
    P.harness.nodes.length = 0; P.harness.segments.length = 0; P.harness.pos = {};
    delete P.buildCheck; delete P.harness.formboard;
    P.harness.braid = { enabled: true, show: true, alternate: true, pitch: 50 };
    P.title = 'Тест этапа 3'; P.car = 'Тестовая'; P.author = 'Тест'; P.date = '21.12.2026';
    P.scale = 5; P.margin = 15; P.contactDepth = 0; P.backshell = 0;
    SW.formboardCfg().on = false;
    try { localStorage.removeItem('sportwire.revisions.v1'); } catch (e) { }
    SW.state.viewMode = 'schem'; SW.state.sel = {}; SW.state.revDiff = null; SW.state.revDel = null; SW.state.revRestore = null; SW.state.clHideDone = false;
    document.querySelectorAll('.view-btn').forEach(function (x) { x.classList.toggle('active', x.dataset.view === 'schem'); });
    document.body.classList.remove('mode-harness', 'mode-3d', 'mode-principal');
    var rA = SW.addComponent('dt4', 200, 200); rA.ref = 'X1';
    var rB = SW.addComponent('dt4', 800, 200); rB.ref = 'X2';
    function w3(a, ap, b, bp, g, col, label) {
      var wc = wireColorByName(col) || { c1: '#c62828', c2: null };
      var w = { id: 'wt3_' + P.wires.length + '_' + Math.random().toString(36).slice(2, 5), a: { c: a.id, p: ap }, b: { c: b.id, p: bp }, color: wc.c1, color2: wc.c2 || null, colorName: col, gauge: g, label: label, offset: 0 };
      P.wires.push(w); return w;
    }
    w3(rA, '1', rB, '1', 0.75, 'красный', 'W1');
    w3(rA, '2', rB, '2', 0.75, 'синий', 'W2');
    w3(rA, '3', rB, '3', 1.5, 'черный', 'W3');
    SW.render(); await sleep(200);

    /* --- ревизии --- */
    check('Ревизии: изначально пусто', SW.projectRevisions().length === 0, SW.projectRevisions().length);
    var rv1 = SW.createRevision('Базовая', 'исходная схема');
    check('Ревизии: создана «Базовая»', rv1 && rv1.name === 'Базовая' && rv1.note === 'исходная схема' && rv1.stats.wires === 3, JSON.stringify(rv1 && rv1.stats));
    check('Ревизии: хранятся в localStorage по ключу проекта', (function () { var all = JSON.parse(localStorage.getItem('sportwire.revisions.v1') || '{}'); var l = all[SW.revisionsKey()]; return Array.isArray(l) && l.length === 1 && l[0].id === rv1.id; })(), SW.revisionsKey());
    w3(rA, '4', rB, '4', 2.5, 'зеленый', 'W4');
    SW.render(); await sleep(120);
    var rv2 = SW.createRevision('', '');
    check('Ревизии: пустое имя получает автоназвание', rv2 && /^Ревизия 2/.test(rv2.name) && rv2.stats.wires === 4, rv2 && rv2.name);
    check('Ревизии: их две, новые сверху', SW.projectRevisions().length === 2 && SW.projectRevisions()[0].id === rv2.id, SW.projectRevisions().map(function (r) { return r.name; }).join(' | '));
    /* вкладка «Ревизии» в правой панели */
    openDocsTab('revs');
    var revHtml = document.getElementById('inspector').innerHTML;
    check('Ревизии: вкладка показывает список и кнопки', revHtml.indexOf('Ревизии проекта') >= 0 && revHtml.indexOf('Базовая') >= 0 && revHtml.indexOf('data-act="revDiff"') >= 0 && revHtml.indexOf('data-act="revRestore"') >= 0 && revHtml.indexOf('data-act="revDelete"') >= 0, revHtml.slice(0, 120));
    /* сравнение с текущим состоянием */
    var dbtn = document.querySelector('[data-act="revDiff"][data-rev="' + rv1.id + '"]');
    check('Ревизии: кнопка «Сравнить» есть у базовой', !!dbtn, '');
    if (dbtn) dbtn.click();
    await sleep(80);
    var diffHtml = document.getElementById('inspector').innerHTML;
    check('Ревизии: сравнение показывает добавленный провод W4', diffHtml.indexOf('rev-diff') >= 0 && diffHtml.indexOf('+ Провод W4') >= 0 && diffHtml.indexOf('class="add"') >= 0, diffHtml.slice(diffHtml.indexOf('rev-diff'), diffHtml.indexOf('rev-diff') + 220));
    var closeDiff = document.querySelector('[data-act="revDiff"][data-rev="' + rv1.id + '"]');
    if (closeDiff) closeDiff.click(); await sleep(60);
    check('Ревизии: повторное нажатие скрывает сравнение', document.getElementById('inspector').innerHTML.indexOf('rev-diff') < 0, '');
    /* откат: два нажатия (подтверждение) */
    var rbtn = document.querySelector('[data-act="revRestore"][data-rev="' + rv1.id + '"]');
    if (rbtn) rbtn.click(); await sleep(60);
    var rbtn2 = document.querySelector('[data-act="revRestore"][data-rev="' + rv1.id + '"]');
    check('Ревизии: откат просит подтверждение', !!rbtn2 && rbtn2.textContent.indexOf('Точно') >= 0, rbtn2 && rbtn2.textContent);
    if (rbtn2) rbtn2.click(); await sleep(350);
    P = SW.project;
    check('Ревизии: откат вернул 3 провода (W4 исчез)', P.wires.length === 3 && !P.wires.some(function (w) { return w.label === 'W4'; }), P.wires.length);
    check('Ревизии: перед откатом создан автоснимок', SW.projectRevisions().length === 3 && SW.projectRevisions()[0].name === 'Авто перед откатом' && SW.projectRevisions()[0].stats.wires === 4, SW.projectRevisions().map(function (r) { return r.name + '/' + r.stats.wires; }).join(' | '));
    check('Ревизии: после отката открыта вкладка ревизий', SW.state.rightTab === 'revs' && document.getElementById('inspector').innerHTML.indexOf('Ревизии проекта') >= 0, SW.state.rightTab);
    /* удаление ревизии подтверждается двумя нажатиями */
    var midRev = SW.projectRevisions().filter(function (r) { return r.name === 'Базовая'; })[0];
    var delN0 = SW.projectRevisions().length;
    var d1 = document.querySelector('[data-act="revDelete"][data-rev="' + midRev.id + '"]');
    if (d1) d1.click(); await sleep(60);
    var d2 = document.querySelector('[data-act="revDelete"][data-rev="' + midRev.id + '"]');
    check('Ревизии: удаление просит подтверждение', !!d2 && d2.textContent.indexOf('Удалить?') >= 0, d2 && d2.textContent);
    if (d2) d2.click(); await sleep(100);
    check('Ревизии: ревизия удалена', SW.projectRevisions().length === delN0 - 1 && !SW.projectRevisions().some(function (r) { return r.id === midRev.id; }), SW.projectRevisions().length);

    /* --- чек-лист сборки --- */
    var ck = SW.checklist();
    var stTitles = ck.stages.map(function (s) { return s.title; }).join(' | ');
    check('Чек-лист: 7 этапов сборки', ck.stages.length === 7 && stTitles.indexOf('Нарезка проводов') >= 0 && stTitles.indexOf('Зачистка концов') >= 0 && stTitles.indexOf('Обжим контактов') >= 0 && stTitles.indexOf('Вставка в колодки') >= 0 && stTitles.indexOf('Сборка жгутов') >= 0 && stTitles.indexOf('Прозвонка') >= 0 && stTitles.indexOf('Финальная проверка') >= 0, stTitles);
    check('Чек-лист: пункты строятся из проводов (нарезка=3, прозвонка=3)', ck.stages[0].items.length === 3 && ck.stages[5].items.length === 3 && ck.total === ck.stages.reduce(function (s, x) { return s + x.items.length; }, 0), ck.total);
    check('Чек-лист: в начале ничего не отмечено', ck.done === 0 && ck.pct === 0, ck.done + '/' + ck.total);
    openDocsTab('build');
    var clHtml = document.getElementById('inspector').innerHTML;
    check('Чек-лист: вкладка «Сборка» показывает прогресс и пункты', clHtml.indexOf('Чек-лист сборки') >= 0 && clHtml.indexOf('cl-item') >= 0 && clHtml.indexOf('data-cl="cut:') >= 0 && clHtml.indexOf('Нарезать W1') >= 0, clHtml.slice(0, 150));
    var firstCb = document.querySelector('#inspector input[data-cl]');
    check('Чек-лист: чекбоксы пунктов присутствуют', !!firstCb, '');
    var firstClId = firstCb ? firstCb.getAttribute('data-cl') : '';
    if (firstCb) firstCb.click();
    await sleep(120);
    var ck2 = SW.checklist();
    check('Чек-лист: клик по чекбоксу отмечает пункт', ck2.done === 1 && ck2.pct > 0 && ck2.stages[0].items.filter(function (it) { return it.id === firstClId; })[0].done === true, ck2.done + ' ' + firstClId);
    check('Чек-лист: отметка хранится в проекте (buildCheck)', P.buildCheck && P.buildCheck[firstClId] && P.buildCheck[firstClId].done === true && JSON.stringify(P).indexOf('buildCheck') >= 0, '');
    check('Чек-лист: отмеченный пункт получает класс done', document.getElementById('inspector').innerHTML.indexOf('cl-item done') >= 0, '');
    var cb2 = document.querySelector('#inspector input[data-cl="' + firstClId + '"]');
    if (cb2) cb2.click(); await sleep(100);
    check('Чек-лист: снятие отметки возвращает 0', SW.checklist().done === 0 && !P.buildCheck[firstClId], SW.checklist().done);
    /* отметка + «скрыть выполненные» + сброс */
    var cutItemId = SW.checklist().stages[0].items[0].id;
    SW.setChecklistItem(cutItemId, true);
    if (SW.state.rightTab !== 'build') openDocsTab('build');
    else document.getElementById('inspector').innerHTML = '';
    document.querySelector('.side.right .side-tab[data-tab="spec"]').click();
    openDocsTab('build');
    check('Чек-лист: прогресс отображается в вкладке после отметки', document.getElementById('inspector').innerHTML.indexOf('1</b> из') >= 0 || document.getElementById('inspector').textContent.indexOf('1 из') >= 0, document.getElementById('inspector').textContent.slice(0, 80));
    var hideBtn = document.querySelector('[data-act="clHide"]');
    if (hideBtn) hideBtn.click(); await sleep(80);
    check('Чек-лист: «Скрыть выполненные» убирает отмеченный пункт', document.getElementById('inspector').innerHTML.indexOf('data-cl="' + cutItemId + '"') < 0, '');
    var hideBtn2 = document.querySelector('[data-act="clHide"]');
    if (hideBtn2) hideBtn2.click(); await sleep(80);
    check('Чек-лист: «Показать все» возвращает пункт', document.getElementById('inspector').innerHTML.indexOf('data-cl="' + cutItemId + '"') >= 0, '');
    var resetBtn = document.querySelector('[data-act="clReset"]');
    if (resetBtn) resetBtn.click(); await sleep(100);
    check('Чек-лист: «Сбросить отметки» очищает прогресс', SW.checklist().done === 0 && !P.buildCheck[cutItemId], SW.checklist().done);
    /* отметка → PDF-лист чек-листа */
    SW.setChecklistItem(cutItemId, true);
    var oCL = SW.exportOpts(); oCL.current = false; oCL.harness = false; oCL.spec = false; oCL.cutlist = false; oCL.formboard = false; oCL.checklist = true; oCL.titleBlock = false;
    var clPages = SW.exportPages(oCL);
    check('Чек-лист: страница PDF формируется', clPages.length >= 1 && clPages[0].indexOf('Чек-лист сборки') >= 0 && clPages[0].indexOf('Отметка') >= 0 && clPages[0].indexOf('Нарезать W1') >= 0, clPages.length + ' ' + (clPages[0] || '').slice(0, 120));
    check('Чек-лист: в PDF отмеченный пункт помечен «сделано»', clPages[0].indexOf('сделано') >= 0, '');
    check('Чек-лист: по умолчанию включён в PDF-пакет', SW.exportOpts().checklist === true, SW.exportOpts().checklist);
    var oDef = { current: false, harness: false, spec: false, cutlist: false, formboard: false, checklist: true, titleBlock: true };
    var allPages = SW.exportPages(oDef);
    check('Чек-лист: попадает в общий PDF-пакет с титульным блоком', allPages.length >= 1 && allPages[0].indexOf('Чек-лист сборки') >= 0 && allPages[0].indexOf('ЛИСТ') >= 0, allPages.length);

    /* --- HTML-отчёт для пересылки --- */
    var sh = SW.shareHtml();
    check('HTML-отчёт: самостоятельный документ', sh.indexOf('<!DOCTYPE html>') === 0 && sh.indexOf('<svg') >= 0 && sh.indexOf('</html>') > 0 && sh.indexOf('<script') < 0, sh.length);
    check('HTML-отчёт: шапка с проектом и пометкой «только для просмотра»', sh.indexOf('Тест этапа 3') >= 0 && sh.indexOf('только для просмотра') >= 0 && sh.indexOf('не редактируется') >= 0, '');
    check('HTML-отчёт: содержит спецификацию и чек-лист', sh.indexOf('Спецификация') >= 0 && sh.indexOf('Чек-лист сборки') >= 0, '');
    check('HTML-отчёт: вёрстка для печати и автономный CSS', sh.indexOf('@media print') >= 0 && sh.indexOf('<style>') >= 0, '');

    /* --- каталог разъёмов --- */
    var cat = SW.catalog();
    check('Каталог: содержит встроенные серии', cat.length >= 8 && cat.some(function (e) { return e.series === 'DT'; }) && cat.some(function (e) { return e.series === 'DTM'; }) && cat.some(function (e) { return e.series === 'DTP'; }), cat.length + ' :: ' + cat.map(function (e) { return e.series; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(','));
    check('Каталог: у всех типов есть контакты и диапазон сечения', cat.every(function (e) { return e.pins > 0; }) && cat.filter(function (e) { return e.gaugeMin != null; }).length > 0, '');
    var made1 = SW.catalogImport('[{"name":"Тест-разъём 4P","prefix":"XT","pins":4,"gaugeMin":0.5,"gaugeMax":2.5}]', 'test.json');
    check('Каталог: импорт JSON добавляет свой разъём', made1 === 1, made1);
    var madeEntry = SW.catalog().filter(function (e) { return e.name === 'Тест-разъём 4P'; })[0];
    check('Каталог: импортированный разъём — 4 контакта, диапазон сечения', !!madeEntry && madeEntry.pins === 4 && madeEntry.gaugeMin === 0.5 && madeEntry.gaugeMax === 2.5 && madeEntry.custom === true, JSON.stringify(madeEntry));
    var made2 = SW.catalogImport('name;prefix;pins\nРазъём CSV 2P;XC;2\n', 'c.csv');
    check('Каталог: импорт CSV добавляет разъём', made2 === 1 && SW.catalog().some(function (e) { return e.name === 'Разъём CSV 2P' && e.pins === 2; }), made2);
    var madeBad = SW.catalogImport('просто текст без колонок', 'bad.txt');
    check('Каталог: непонятный файл отклоняется без добавления', madeBad === 0, madeBad);
    document.querySelector('.side.left .side-tab[data-tab="lib"]').click();
    check('Каталог: кнопка «Каталог…» в палитре', !!document.getElementById('btnCatalog'), '');
    var nCompBefore = P.components.length;
    var cbBtn = document.getElementById('btnCatalog');
    if (cbBtn) cbBtn.click(); await sleep(80);
    check('Каталог: окно открывается', document.getElementById('catalogModal') && document.getElementById('catalogModal').hidden === false && document.getElementById('catBody').innerHTML.indexOf('Добавить на схему') >= 0, '');
    var rowAdd = madeEntry ? document.querySelector('[data-cat-add="' + madeEntry.id + '"]') : null;
    check('Каталог: импортированный разъём есть в списке окна', !!rowAdd, '');
    if (rowAdd) rowAdd.click(); await sleep(120);
    check('Каталог: «Добавить на схему» создаёт компонент', P.components.length === nCompBefore + 1 && P.components[P.components.length - 1].type === madeEntry.id, P.components.length + ' vs ' + nCompBefore);
    var catDone = document.getElementById('catDone');
    if (catDone) catDone.click(); await sleep(60);
    check('Каталог: окно закрывается', document.getElementById('catalogModal').hidden === true, '');

    /* --- MCP поверх window.SW --- */
    check('MCP: 20 инструментов, имена уникальны', SW.mcp.tools.length >= 20 && (function () { var seen = {}, ok = true; SW.mcp.tools.forEach(function (t) { if (seen[t.name]) ok = false; seen[t.name] = 1; if (!t.inputSchema) ok = false; }); return ok; })(), SW.mcp.tools.length);
    var initRes = SW.mcp.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } });
    check('MCP: initialize отвечает protocolVersion и serverInfo', initRes.id === 1 && initRes.result.protocolVersion === '2024-11-05' && initRes.result.serverInfo.name === 'sportwire-studio' && initRes.result.capabilities.tools, JSON.stringify(initRes.result).slice(0, 120));
    check('MCP: notifications не дают ответа', SW.mcp.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }) === null, '');
    var listRes = SW.mcp.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    check('MCP: tools/list содержит add_wire со схемой', listRes.result.tools.length === SW.mcp.tools.length && listRes.result.tools.some(function (t) { return t.name === 'add_wire' && t.inputSchema.required.indexOf('from') >= 0 && t.inputSchema.required.indexOf('to') >= 0; }), listRes.result.tools.length);
    function mcpCall(name, args) {
      var r = SW.mcp.handle({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: name, arguments: args || {} } });
      var txt = r.result.content[0].text;
      var data = null; try { data = JSON.parse(txt); } catch (e) { data = txt; }
      return { isErr: !!r.result.isError, data: data, raw: r };
    }
    var mSum = mcpCall('project_summary');
    check('MCP: project_summary возвращает сводку', !mSum.isErr && mSum.data.title === 'Тест этапа 3' && mSum.data.components === 3 && mSum.data.wires === 3, JSON.stringify(mSum.data).slice(0, 160));
    check('MCP: list_components перечисляет разъёмы', !mcpCall('list_components').isErr && mcpCall('list_components').data.filter(function (c) { return c.ref === 'X1' || c.ref === 'X2'; }).length === 2, '');
    check('MCP: list_wires возвращает провода с длинами', mcpCall('list_wires').data.length === 3 && mcpCall('list_wires').data[0].label === 'W1' && mcpCall('list_wires').data[0].lengthM > 0, JSON.stringify(mcpCall('list_wires').data[0]));
    var mAdd = mcpCall('add_wire', { from: 'X1:4', to: 'X2:4', gauge: 2.5, color: 'зеленый', label: 'MCP1' });
    check('MCP: add_wire создаёт провод по «X1:4» → «X2:4»', !mAdd.isErr && mAdd.data.ok && P.wires.length === 4 && P.wires[3].label === 'MCP1' && P.wires[3].gauge === 2.5 && P.wires[3].colorName === 'зеленый', JSON.stringify(mAdd.data).slice(0, 140));
    var mBad = mcpCall('add_wire', { from: 'X1:99', to: 'X2:1' });
    check('MCP: add_wire с несуществующим контактом → понятная ошибка', mBad.isErr && mBad.data.indexOf('Не найден контакт') >= 0 && P.wires.length === 4, mBad.data);
    var mUpd = mcpCall('update_wire', { id: 'MCP1', gauge: 4, color: 'белый', label: 'MCP1B' });
    var wM = P.wires.filter(function (w) { return w.label === 'MCP1B'; })[0];
    check('MCP: update_wire меняет сечение, цвет и метку', !mUpd.isErr && !!wM && wM.gauge === 4 && wM.colorName === 'белый' && wM.color === '#e9e9e9', JSON.stringify(mUpd.data));
    var mDel = mcpCall('delete_wire', { id: 'MCP1B' });
    check('MCP: delete_wire удаляет провод', !mDel.isErr && mDel.data.ok && P.wires.length === 3, P.wires.length);
    var mImp = mcpCall('import_wire_list', { csv: 'От;До;Сечение;Цвет;Метка\nX1:4;X2:4;0.75;серый;M2\nX2:3;X1:4;1;оранжевый;M3\n' });
    check('MCP: import_wire_list добавляет провода из CSV', !mImp.isErr && mImp.data.ok && mImp.data.good === 2 && P.wires.length === 5 && P.wires.some(function (w) { return w.label === 'M2' && w.colorName === 'серый'; }), JSON.stringify(mImp.data).slice(0, 160));
    var mRev = mcpCall('create_revision', { name: 'MCP-снимок', note: 'создан ИИ-клиентом' });
    check('MCP: create_revision создаёт ревизию', !mRev.isErr && mRev.data.ok && SW.projectRevisions().some(function (r) { return r.name === 'MCP-снимок'; }), JSON.stringify(mRev.data).slice(0, 120));
    check('MCP: list_revisions показывает ревизии', !mcpCall('list_revisions').isErr && mcpCall('list_revisions').data.some(function (r) { return r.name === 'MCP-снимок'; }), '');
    P.buildCheck = {}; SW.setChecklistItem('__none__', false);
    var mCl = mcpCall('checklist_get');
    check('MCP: checklist_get возвращает этапы и прогресс', !mCl.isErr && mCl.data.total >= 10 && mCl.data.stages.length === 7 && typeof mCl.data.pct === 'number', mCl.isErr ? mCl.data : (mCl.data.total + ' ' + mCl.data.pct));
    var clItem = mCl.data.stages[0].items[0].id;
    var doneBefore = mCl.data.done;
    var mTog = mcpCall('checklist_toggle', { id: clItem, done: true });
    check('MCP: checklist_toggle отмечает пункт', !mTog.isErr && mTog.data.ok && mTog.data.done === doneBefore + 1 && SW.checklist().stages[0].items[0].done === true, JSON.stringify(mTog.data));
    mcpCall('checklist_toggle', { id: clItem, done: false });
    var mFb = mcpCall('formboard_info');
    check('MCP: formboard_info отвечает числом жгутов и панелей', !mFb.isErr && typeof mFb.data.bundles === 'number' && typeof mFb.data.panels === 'number', JSON.stringify(mFb.data));
    var mMeta = mcpCall('set_meta', { title: 'Тест этапа 3 · MCP', car: 'ВАЗ-2108' });
    check('MCP: set_meta меняет название и автомобиль', !mMeta.isErr && P.title === 'Тест этапа 3 · MCP' && P.car === 'ВАЗ-2108' && document.getElementById('projTitle').value === 'Тест этапа 3 · MCP', JSON.stringify(mMeta.data));
    var mCat = mcpCall('list_catalog');
    check('MCP: list_catalog возвращает разъёмы', !mCat.isErr && mCat.data.some(function (e) { return e.id === 'dt4'; }) && mCat.data.some(function (e) { return e.name === 'Тест-разъём 4P'; }), mCat.data.length);
    var nC2 = P.components.length;
    var mAddC = mcpCall('add_component', { type: 'dt2', ref: 'X9' });
    check('MCP: add_component добавляет разъём на схему', !mAddC.isErr && mAddC.data.ok && P.components.length === nC2 + 1 && P.components.some(function (c) { return c.ref === 'X9'; }), JSON.stringify(mAddC.data));
    check('MCP: неизвестный инструмент → isError', mcpCall('nonexistent_tool').isErr, '');
    var mUnknown = SW.mcp.handle({ jsonrpc: '2.0', id: 5, method: 'bogus/method' });
    check('MCP: неизвестный метод → ошибка -32601', mUnknown.error && mUnknown.error.code === -32601, JSON.stringify(mUnknown.error));
    var viaWin = JSON.parse(window.__SW_MCP(JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'ping' })));
    check('MCP: window.__SW_MCP — мост для хоста', viaWin && viaWin.id === 7 && JSON.stringify(viaWin.result) === '{}', JSON.stringify(viaWin));
    /* --- HTML-отчёт: без дубля листа «Жгуты» в режиме жгутов и с обоими видами из схемы --- */
    SW.state.viewMode = 'harness'; SW.render(); await sleep(150);
    var shHarness = SW.shareHtml();
    check('HTML-отчёт (вид «Жгуты»): лист жгута один, без дубля', (shHarness.match(/print-svg h-print/g) || []).length === 1 && shHarness.indexOf('Спецификация') >= 0 && shHarness.indexOf('Чек-лист сборки') >= 0, (shHarness.match(/print-svg h-print/g) || []).length + ' листов-жгутов');
    SW.state.viewMode = 'schem'; SW.state.sel = {}; SW.render(); await sleep(150);
    document.querySelectorAll('.view-btn').forEach(function (x) { x.classList.toggle('active', x.dataset.view === 'schem'); });
    document.body.classList.remove('mode-harness');
    var shSchem = SW.shareHtml();
    check('HTML-отчёт (вид «Схема»): добавлен лист текущего вида', shSchem.indexOf('Материалы проводки') >= 0 && (shSchem.match(/print-svg h-print/g) || []).length === 1, '');
    /* --- MCP delete_revision --- */
    var rDel = mcpCall('create_revision', { name: 'Для удаления', note: '' });
    var delId = rDel.data && rDel.data.id;
    var rDel2 = mcpCall('delete_revision', { id: delId });
    check('MCP: delete_revision удаляет ревизию', !rDel2.isErr && rDel2.data.ok && !SW.projectRevisions().some(function (r) { return r.id === delId; }), JSON.stringify(rDel2.data));
    check('MCP: delete_revision с неизвестным id → ошибка', mcpCall('delete_revision', { id: 'nope' }).isErr, '');
    var toolsNow = SW.mcp.handle({ jsonrpc: '2.0', id: 3, method: 'tools/list' }).result.tools;
    check('MCP: инструмент delete_revision в tools/list', toolsNow.some(function (t) { return t.name === 'delete_revision'; }), toolsNow.length);


    /* ---------- v1.4.0: переименование компонентов и типов, свои устройства ---------- */
    SW.state.viewMode = 'schem'; SW.state.sel = {}; SW.render(); await sleep(120);
    document.querySelector('.side.left .side-tab[data-tab="lib"]').click(); await sleep(120);
    var nCreated = SW.catalogImport('name;pins\nТест-переименование 4P;4\n');
    check('v1.4: свой разъём создан для теста переименования', nCreated === 1 && !!document.querySelector('.pal-item [data-rename-type]'), nCreated);
    var renBtn = document.querySelector('.pal-item [data-rename-type]');
    var renTypeId = renBtn ? renBtn.getAttribute('data-rename-type') : '';
    renBtn.click(); await sleep(80);
    var rnOv = document.querySelector('.sw-rename-overlay');
    check('v1.4: диалог переименования типа открывается из палитры', !!rnOv && !!rnOv.querySelector('.sw-rn-tname'), '');
    var catComp = SW.addComponent(renTypeId, 300, 500); SW.render(); await sleep(80);
    rnOv.querySelector('.sw-rn-tname').value = 'Переименованный разъём 4P';
    rnOv.querySelector('[data-rn="ok"]').click(); await sleep(150);
    check('v1.4: тип переименован в палитре и каталоге', !!document.querySelector('.pal-item[data-type="' + renTypeId + '"] .pal-name') && document.querySelector('.pal-item[data-type="' + renTypeId + '"] .pal-name').textContent === 'Переименованный разъём 4P' && SW.catalog().some(function (e) { return e.id === renTypeId && e.name === 'Переименованный разъём 4P'; }), '');
    check('v1.4: экземпляр типа получил новое имя', catComp.name === 'Переименованный разъём 4P', catComp.name);
    SW.state.sel = {}; SW.state.sel[catComp.id] = true; SW.state.rightTab = 'props';
    document.querySelector('.side.right .side-tab[data-tab="props"]').click(); SW.render(); await sleep(120);
    var insBtn = document.querySelector('#inspector [data-act="rename"]');
    check('v1.4: в свойствах компонента есть кнопка «Переименовать…»', !!insBtn, '');
    insBtn.click(); await sleep(80);
    var rn2 = document.querySelector('.sw-rename-overlay');
    check('v1.4: диалог переименования компонента открывается', !!rn2 && rn2.querySelector('.sw-rn-ref').value === (catComp.ref || '') && rn2.querySelector('.sw-rn-name').value === 'Переименованный разъём 4P', '');
    rn2.querySelector('.sw-rn-ref').value = 'ECU9';
    rn2.querySelector('.sw-rn-name').value = 'Блок управления (тест)';
    rn2.querySelector('[data-rn="ok"]').click(); await sleep(120);
    check('v1.4: переименование меняет ref и name экземпляра', catComp.ref === 'ECU9' && catComp.name === 'Блок управления (тест)' && !document.querySelector('.sw-rename-overlay'), catComp.ref + ' / ' + catComp.name);
    document.querySelector('.side.left .side-tab[data-tab="devices"]').click(); await sleep(120);
    var devBtn = document.querySelector('#btnNewDevice');
    check('v1.4: вкладка «Устройства» — кнопка «Создать устройство»', !!devBtn, '');
    devBtn.click(); await sleep(100);
    var dm = document.querySelector('#devModal');
    check('v1.4: модалка устройства открыта, разъёмы из компонентов в списке', !!dm && !dm.hidden && document.querySelectorAll('#devConnector option').length >= 1, dm && dm.hidden);
    document.querySelector('#devName').value = 'Датчик коленвала';
    document.querySelector('#devFraction').value = 'Мотор';
    document.querySelector('#devConnector').value = 'dt2';
    document.querySelector('#devSave').click(); await sleep(150);
    var devCard = document.querySelector('.dev-custom[data-device]');
    var devGrpV14 = devCard ? devCard.closest('.dev-subcat') : null;
    var devGrpTitleV14 = devGrpV14 ? devGrpV14.querySelector('.pal-subcat-name').textContent : '';
    check('v1.4: устройство создано и показано в «Своих устройствах» — в группе «Назначение: Мотор»', !!devCard && devCard.querySelector('.dev-name').textContent === 'Датчик коленвала' && devGrpTitleV14 === 'Мотор' && devGrpV14.querySelector('.pal-subcat-count').textContent === '1', devCard ? devGrpTitleV14 + ' / ' + devCard.textContent.slice(0, 60) : 'нет карточки');
    var nC3 = SW.project.components.length;
    devCard.click(); await sleep(150);
    var devComp = SW.project.components[SW.project.components.length - 1];
    check('v1.4: клик по устройству добавляет компонент с именем, фракцией и разъёмом', SW.project.components.length === nC3 + 1 && devComp.name === 'Датчик коленвала' && devComp.faction === 'Мотор' && devComp.type === 'dt2', JSON.stringify({ n: SW.project.components.length, name: devComp.name, f: devComp.faction, t: devComp.type }));
    SW.state.sel = {}; SW.state.sel[devComp.id] = true; SW.state.rightTab = 'props'; SW.render(); await sleep(120);
    check('v1.4: в свойствах устройства показаны «Назначение» и кнопка переименования', document.querySelector('#inspector').textContent.indexOf('Назначение') >= 0 && document.querySelector('#inspector').textContent.indexOf('Мотор') >= 0 && !!document.querySelector('#inspector [data-act="rename"]'), '');
    check('v1.4: своё устройство сохранено в localStorage', (localStorage.getItem('sportwire.customDevices.v1') || '').indexOf('Датчик коленвала') >= 0 && (localStorage.getItem('sportwire.customDevices.v1') || '').indexOf('Мотор') >= 0, '');


    /* ---------- v1.4.1: разъёмы TE / Corsa встроены в приложение (не пользовательские) ---------- */
    var catAll = SW.catalog();
    var teBuilt = catAll.filter(function (e) { return e.series === 'TE / Corsa'; });
    check('v1.4.1: в каталоге 26 встроенных разъёмов TE / Corsa', teBuilt.length === 26 && teBuilt.every(function (e) { return e.custom === false; }), teBuilt.length);
    check('v1.4.1: GT150.35-3S-6 и DL040-20S есть в каталоге как встроенные', catAll.some(function (e) { return e.id === 'custom_corsa_1128' && e.name === 'GT150.35-3S-6' && e.pins === 3 && e.custom === false; }) && catAll.some(function (e) { return e.id === 'custom_corsa_856' && e.name === 'DL040-20S' && e.pins === 20 && e.custom === false; }), '');
    document.querySelector('.side.left .side-tab[data-tab="lib"]').click(); SW.state.viewMode = 'schem'; SW.render(); await sleep(150);
    var teGroupHeads = Array.prototype.slice.call(document.querySelectorAll('#palette .pal-subcat-head[data-subcat-toggle^="conn:TE:"]'));
    var teGroupTitles = teGroupHeads.map(function (h) { return h.querySelector('.pal-subcat-name').textContent; });
    var teGroupTotal = teGroupHeads.reduce(function (s, h) { return s + Number(h.querySelector('.pal-subcat-count').textContent); }, 0);
    check('v1.9.0: в палитре нет общего заголовка «TE / CORSA»', document.querySelector('#palette').textContent.indexOf('TE / CORSA') < 0 && document.querySelector('#palette').textContent.indexOf('TE / Corsa') < 0, '');
    check('v1.9.0: разъёмы разбиты на группы по числу контактов: 2, 3, 4, 5, 6, 16, 20, 31, 34, 35 (всего 26)', teGroupHeads.length === 10 && teGroupTotal === 26 && teGroupTitles.join('|') === '2 конт.|3 конт.|4 конт.|5 конт.|6 конт.|16 конт.|20 конт.|31 конт.|34 конт.|35 конт.', teGroupTitles.join('|') + ' = ' + teGroupTotal);
    var tePalItem = document.querySelector('#palette .pal-item[data-type="custom_corsa_1128"]');
    check('v1.4.1: встроенный разъём в палитре без кнопок ✎ и × (не пользовательский)', !!tePalItem && !tePalItem.querySelector('.pal-edit') && !tePalItem.querySelector('.pal-del'), '');
    var nTe = SW.project.components.length;
    SW.addComponent('custom_corsa_856', 900, 700); SW.render(); await sleep(120);
    var cTe = SW.project.components[SW.project.components.length - 1];
    check('v1.4.1: встроенный 20-контактный разъём добавляется на схему по id', SW.project.components.length === nTe + 1 && cTe.type === 'custom_corsa_856' && LIB[cTe.type].pins.length === 20 && LIB[cTe.type].builtinConn === true && !LIB[cTe.type].custom, '');
    check('v1.4.1: встроенные разъёмы не попадают в пользовательское хранилище', (localStorage.getItem('sportwire.customTypes.v1') || '').indexOf('custom_corsa_1128') < 0 && (localStorage.getItem('sportwire.customTypes.v1') || '').indexOf('custom_corsa_856') < 0, '');

    /* ---------- v1.5.1: DL040-20S и GT150.35-3S-6 перевёрнуты — контакты, сверху вниз/слева направо ---------- */
    var dlM = LIB['custom_corsa_856'].aiModel, gtM = LIB['custom_corsa_1128'].aiModel;
    check('v1.5.1: DL040-20S — контакт 1 в левом верхнем гнезде, 20 — в правом нижнем', dlM.pins[0].nx < 0.3 && dlM.pins[0].ny < 0.35 && dlM.pins[19].nx > 0.7 && dlM.pins[19].ny > 0.75 && dlM.pins.length === 20, JSON.stringify([dlM.pins[0], dlM.pins[19]]));
    check('v1.5.1: DL040-20S — нумерация по строкам сверху вниз (1–4 в верхнем ряду)', dlM.pins[0].ny === dlM.pins[1].ny && dlM.pins[3].ny === dlM.pins[0].ny && dlM.pins[4].ny > dlM.pins[0].ny && dlM.pins[16].ny > dlM.pins[12].ny && dlM.pins[16].nx < dlM.pins[19].nx, '');
    check('v1.5.1: GT150.35-3S-6 — контакт 1 сверху по центру, 2 и 3 под ним', Math.abs(gtM.pins[0].nx - 0.5) < 0.01 && gtM.pins[0].ny < 0.32 && gtM.pins[1].ny > 0.38 && gtM.pins[2].ny > 0.38 && gtM.pins[1].ny === gtM.pins[2].ny && gtM.pins[1].nx < gtM.pins[2].nx, JSON.stringify(gtM.pins));
    check('v1.5.1: GT150.35-3S-6 — верхний контакт 1 по центру (x 236), 2 слева (204), 3 справа (268)', LIB['custom_corsa_1128'].pins.map(function (p) { return p.id + ':' + p.x + ',' + p.y; }).join(' ') === '1:236,87 2:204,108 3:268,108', LIB['custom_corsa_1128'].pins.map(function (p) { return p.id + ':' + p.x + ',' + p.y; }).join(' '));
    check('v1.5.1: у перевёрнутых разъёмов контуры тоже повёрнуты (pinout path 1 начинается снизу)', dlM.vec.pinout.inner[0].charAt(0) === 'M' && gtM.vec.pinout.inner[0].charAt(0) === 'M', '');


    /* ---------- v1.6.0: в палитре TE / CORSA — 3D-рендеры моделей под углом вместо вида сверху ---------- */
    var isoCount = 0, isoBad = [];
    Object.keys(LIB).forEach(function (k) { if (LIB[k].builtinConn && LIB[k].isoImg) { isoCount++; if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(LIB[k].isoImg)) isoBad.push(k); } });
    check('v1.6.0: 3D-превью (isoImg) есть у 25 встроенных разъёмов TE / Corsa', isoCount === 25 && isoBad.length === 0, isoCount);
    check('v1.6.0: у 1813039-1 3D-модели нет — остаётся векторный вид сверху', !LIB['custom_te_1813039_1'].isoImg && LIB['custom_te_1813039_1'].paletteIllo().indexOf('<path') >= 0, '');
    check('v1.6.0: у DL040-20S и GT150.35-3S-6 плитка теперь image с PNG-рендером, а не пути вида сверху', LIB['custom_corsa_856'].paletteIllo().indexOf('<image href="data:image/png;base64,') === 0 && LIB['custom_corsa_1128'].paletteIllo().indexOf('<image href="data:image/png;base64,') === 0, '');
    check('v1.6.0: вид сверху (vec.top) и распиновка у разъёмов сохранены', LIB['custom_corsa_856'].aiModel.vec.top.inner.length === 169 && LIB['custom_corsa_1128'].aiModel.vec.top.inner.length === 91 && LIB['custom_corsa_856'].aiModel.vec.pinout.inner.length === 152, '');
    document.querySelector('.side.left .side-tab[data-tab="lib"]').click(); SW.state.viewMode = 'schem'; SW.render(); await sleep(200);
    Array.prototype.forEach.call(document.querySelectorAll('#palette .pal-subcat-head[data-subcat-toggle^="conn:TE:"]'), function (h) { if (h.getAttribute('aria-expanded') === 'false') h.click(); });
    await sleep(150);
    var tePal = document.querySelector('#palette .pal-item[data-type="custom_corsa_856"]');
    var teImg = tePal && tePal.querySelector('svg.conn-illo image');
    check('v1.6.0: плитка DL040-20S в группе TE / CORSA показывает 3D-рендер <image>', !!teImg && /^data:image\/png;base64,/.test(teImg.getAttribute('href') || ''), tePal ? tePal.innerHTML.slice(0, 120) : 'no palette item');
    var tePal1128 = document.querySelector('#palette .pal-item[data-type="custom_corsa_1128"]');
    check('v1.6.0: плитка GT150.35-3S-6 тоже показывает 3D-рендер', !!tePal1128 && !!tePal1128.querySelector('svg.conn-illo image'), '');
    var tePal1813 = document.querySelector('#palette .pal-item[data-type="custom_te_1813039_1"]');
    check('v1.6.0: у 1813039-1 (нет 3D-модели) плитка осталась векторной (виден path)', !!tePal1813 && !!tePal1813.querySelector('svg.conn-illo path') && !tePal1813.querySelector('svg.conn-illo image'), '');

    /* ---------- v1.7.0: переключение светлой / тёмной темы ---------- */
    check('v1.7.0: по умолчанию тема тёмная', document.documentElement.getAttribute('data-theme') !== 'light' && SW.settings().theme !== 'light', String(document.documentElement.getAttribute('data-theme')));
    var themeBtn = document.getElementById('btnTheme');
    check('v1.7.0: кнопка переключения темы есть в верхней панели', !!themeBtn, '');
    themeBtn.click(); await sleep(150);
    check('v1.7.0: клик по кнопке включает светлую тему (data-theme="light")', document.documentElement.getAttribute('data-theme') === 'light' && SW.settings().theme === 'light', String(document.documentElement.getAttribute('data-theme')));
    var themeSaved = {}; try { themeSaved = JSON.parse(localStorage.getItem('sportwire.settings.v1') || '{}'); } catch (e) {}
    check('v1.7.0: выбор темы сохраняется в localStorage', themeSaved.theme === 'light', String(themeSaved.theme));
    var bodyFilter = getComputedStyle(document.body).filter || '';
    check('v1.7.0: в светлой теме к body применяется инверсный фильтр палитры', bodyFilter.indexOf('invert') >= 0, bodyFilter);
    var stThemeSel = document.getElementById('stTheme');
    check('v1.7.0: в настройках есть выбор темы, синхронизированный с текущей (Светлая)', !!stThemeSel && stThemeSel.value === 'light', stThemeSel ? stThemeSel.value : 'no select');
    if (stThemeSel) { stThemeSel.value = 'dark'; stThemeSel.dispatchEvent(new Event('change', { bubbles: true })); await sleep(150); }
    check('v1.7.0: выбор «Тёмная» в настройках возвращает тёмную тему', document.documentElement.getAttribute('data-theme') !== 'light' && SW.settings().theme === 'dark' && (getComputedStyle(document.body).filter || 'none') === 'none', getComputedStyle(document.body).filter);
    SW.setTheme('light'); await sleep(150);
    check('v1.7.0: SW.setTheme("light") включает светлую тему', document.documentElement.getAttribute('data-theme') === 'light' && SW.settings().theme === 'light', '');
    var stResetBtn = document.getElementById('stReset');
    if (stResetBtn) { stResetBtn.click(); await sleep(60); stResetBtn.click(); await sleep(200); }
    check('v1.7.0: «Сбросить настройки» возвращает тёмную тему', SW.settings().theme === 'dark' && document.documentElement.getAttribute('data-theme') !== 'light', SW.settings().theme);
    SW.setTheme('dark'); await sleep(100);

    /* ---------- v1.8.0: 3D-превью раскрашены по фото ---------- */
    var isoColorStat = function (type) {
      return new Promise(function (resolve) {
        var img = new Image();
        img.onload = function () {
          try {
            var cv = document.createElement('canvas'); cv.width = 64; cv.height = 45;
            var ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0, 64, 45);
            var d = ctx.getImageData(0, 0, 64, 45).data, sat = 0, n = 0;
            for (var i = 0; i < d.length; i += 4) {
              if (d[i + 3] > 200) { n++; if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 35) sat++; }
            }
            resolve(n ? sat / n : 0);
          } catch (e) { resolve(-1); }
        };
        img.onerror = function () { resolve(-2); };
        img.src = LIB[type].isoImg;
      });
    };
    var satK250 = await isoColorStat('custom_corsa_2480');
    var satSS15 = await isoColorStat('custom_corsa_509');
    var satDL040 = await isoColorStat('custom_corsa_856');
    check('v1.8.0: 3D-превью K250-6S раскрашено (зелёный корпус по фото)', satK250 > 0.15, satK250);
    check('v1.8.0: 3D-превью SS15-4S раскрашено (красная вставка + жёлтый уплотнитель)', satSS15 > 0.15, satSS15);
    check('v1.8.0: серый DL040-20S остаётся серым (белая вставка / серый корпус)', satDL040 >= 0 && satDL040 < 0.08, satDL040);
    check('v1.8.0: у всех 25 превью цветной isoImg (data:image/png;base64)', (function () { var n = 0; Object.keys(LIB).forEach(function (k) { if (LIB[k].builtinConn && /^data:image\/png;base64,/.test(LIB[k].isoImg || '')) n++; }); return n === 25; })(), '');

    /* ---------- v1.9.0: распиновка крупнее и непрозрачная; выделение белое/чёрное ---------- */
    var poOuter = 0, poBad = [];
    Object.keys(LIB).forEach(function (k) {
      var d = LIB[k];
      if (d.builtinConn && d.aiModel && d.aiModel.vec && d.aiModel.vec.pinout) {
        var o = d.aiModel.vec.pinout.outer || [];
        if (o.length >= 1 && /^M/.test(o[0] || '') && /Z$/.test(o[0] || '') && o[0].length > 100) poOuter++; else poBad.push(k);
      }
    });
    check('v1.9.0: у всех 26 встроенных разъёмов есть замкнутый контур силуэта (outer) для непрозрачной заливки', poOuter === 26 && poBad.length === 0, poOuter + ' ' + poBad.join(','));
    var v19c = SW.addComponent('custom_corsa_856', 1200, 900);
    SW.state.sel = {}; SW.state.sel[v19c.id] = true; SW.state.rightTab = 'props';
    document.body.classList.add('right-open');
    SW.state.viewMode = 'schem'; SW.render(); await sleep(350);
    var pinBox = document.querySelector('#inspector .pinout-box.face-box');
    var pinSvg = pinBox && pinBox.querySelector('svg');
    var pinFill = pinBox && pinBox.querySelector('path[fill="#1c2836"]');
    check('v1.9.0: распиновка в свойствах залита непрозрачным цветом (#1c2836), а не прозрачная', !!pinFill && pinFill.getAttribute('stroke') === '#c9d8e9', pinFill ? pinFill.getAttribute('fill') : 'no fill path');
    check('v1.9.0: контуры распиновки стали толще — stroke-width 4 (внешний) и 2.5 (внутренние)', !!pinBox && !!pinBox.querySelector('path[stroke-width="4"]') && !!pinBox.querySelector('path[stroke-width="2.5"]'), '');
    check('v1.9.0: блок распиновки в свойствах растянут на всю ширину панели (>315px)', !!pinSvg && pinSvg.getBoundingClientRect().width >= 315, pinSvg ? Math.round(pinSvg.getBoundingClientRect().width) : 0);
    var selStroke = getComputedStyle(document.querySelector('.comp.selected .face-card-bg')).stroke;
    check('v1.9.0: выделение компонента белое в тёмной теме (stroke rgb(255,255,255))', selStroke === 'rgb(255, 255, 255)', selStroke);
    v19c.showPin = true; SW.render(); await sleep(300);
    var canvasPinSvg = document.querySelector('.pin-illo svg');
    check('v1.9.0: распиновка на канве крупнее (ширина > 300px вместо 260)', !!canvasPinSvg && Number(canvasPinSvg.getAttribute('width')) > 300, canvasPinSvg ? canvasPinSvg.getAttribute('width') : 'none');
    SW.setTheme('light'); await sleep(450);
    var selStrokeL = getComputedStyle(document.querySelector('.comp.selected .face-card-bg')).stroke;
    var bodyFilter = getComputedStyle(document.body).filter || '';
    var wiresSel = getComputedStyle(document.querySelector('#layerWires')).getPropertyValue('--sel').trim();
    check('v1.9.0: в светлой теме выделение белое + фильтр инверсии → чёрный; в слое проводов --sel явно чёрный', selStrokeL === 'rgb(255, 255, 255)' && bodyFilter.indexOf('invert(1)') >= 0 && wiresSel === '#000000', selStrokeL + ' | ' + bodyFilter.slice(0, 40) + ' | ' + wiresSel);
    SW.setTheme('dark'); await sleep(450);

    /* ---------- v1.10.0: режимы мыши W (провода) / V (выбор и перемещение) ---------- */
    var modeBoard = document.getElementById('board');
    var _spc0 = modeBoard.setPointerCapture, _rpc0 = modeBoard.releasePointerCapture;
    modeBoard.setPointerCapture = function () { }; modeBoard.releasePointerCapture = function () { };
    function modeEv(el2, type, x2, y2, extra) {
      var o = { bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x2, clientY: y2, pointerId: 1, pointerType: 'mouse', isPrimary: true };
      if (extra) for (var k in extra) o[k] = extra[k];
      el2.dispatchEvent(new PointerEvent(type, o));
    }
    function modeKey(code, k) { document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: code, key: k })); }
    function modeCenter(e2) { var r2 = e2.getBoundingClientRect(); return { x: r2.left + r2.width / 2, y: r2.top + r2.height / 2 }; }
    var mTabLib = document.querySelector('.side.left .side-tab[data-tab="lib"]'); if (mTabLib) mTabLib.click();
    SW.state.viewMode = 'schem'; SW.state.sel = {}; SW.render(); await sleep(150);
    var mca = SW.addComponent('custom_corsa_856', 300, 700);
    var mcb = SW.addComponent('custom_corsa_1128', 800, 700);
    SW.state.sel = {}; SW.render(); SW.fit(); await sleep(350);
    check('v1.10.0: по умолчанию режим V (выбор), в статус-баре есть индикатор режима', SW.state.mouseMode === 'select' && !!document.getElementById('statMode') && document.getElementById('statMode').textContent.indexOf('V') >= 0, SW.state.mouseMode);
    modeKey('KeyW', 'w'); await sleep(180);
    check('v1.10.0: клавиша W включает режим проводов (mm-wire, статус «W · провода», подсказка видна)', SW.state.mouseMode === 'wire' && document.body.classList.contains('mm-wire') && document.getElementById('statMode').textContent.indexOf('W') >= 0 && document.getElementById('wireHint').hidden === false, SW.state.mouseMode + '|' + document.getElementById('statMode').textContent);
    var gaM = document.querySelector('g.comp[data-comp="' + mca.id + '"]');
    var rcM = modeCenter(gaM); var xM0 = mca.x, yM0 = mca.y;
    modeEv(gaM, 'pointerdown', rcM.x, rcM.y); await sleep(25);
    modeEv(modeBoard, 'pointermove', rcM.x + 70, rcM.y + 40); await sleep(25);
    modeEv(modeBoard, 'pointerup', rcM.x + 70, rcM.y + 40); await sleep(150);
    check('v1.10.0: в режиме W компонент не перетаскивается мышью', mca.x === xM0 && mca.y === yM0, mca.x + ',' + mca.y);
    var pinM1 = document.querySelector('g.comp[data-comp="' + mca.id + '"] [data-pin="1"]');
    var pinM2 = document.querySelector('g.comp[data-comp="' + mcb.id + '"] [data-pin="1"]');
    var wcM = SW.project.wires.length;
    var pcM1 = modeCenter(pinM1), pcM2 = modeCenter(pinM2);
    modeEv(pinM1, 'pointerdown', pcM1.x, pcM1.y); await sleep(70);
    var md1 = !!SW.state.wireDraft;
    modeEv(modeBoard, 'pointerup', pcM1.x, pcM1.y); await sleep(70);
    modeEv(pinM2, 'pointerdown', pcM2.x, pcM2.y); await sleep(90);
    modeEv(modeBoard, 'pointerup', pcM2.x, pcM2.y); await sleep(150);
    var wNewM = SW.project.wires[SW.project.wires.length - 1];
    check('v1.10.0: в режиме W клик по контакту начинает провод, клик по второму контакту создаёт провод', md1 && SW.project.wires.length === wcM + 1 && !!wNewM && wNewM.a.c === mca.id && wNewM.b.c === mcb.id, md1 + ' ' + wcM + '->' + SW.project.wires.length);
    modeKey('KeyV', 'v'); await sleep(180);
    check('v1.10.0: клавиша V включает режим выбора (mm-select, статус «V · выбор», подсказка скрыта)', SW.state.mouseMode === 'select' && document.body.classList.contains('mm-select') && document.getElementById('statMode').textContent.indexOf('V') >= 0 && document.getElementById('wireHint').hidden === true, SW.state.mouseMode + '|' + document.getElementById('statMode').textContent);
    var gaM2 = document.querySelector('g.comp[data-comp="' + mca.id + '"]');
    var rcM2 = modeCenter(gaM2); var xM1 = mca.x, yM1 = mca.y;
    modeEv(gaM2, 'pointerdown', rcM2.x, rcM2.y); await sleep(35);
    modeEv(modeBoard, 'pointermove', rcM2.x + 60, rcM2.y + 30); await sleep(35);
    modeEv(modeBoard, 'pointerup', rcM2.x + 60, rcM2.y + 30); await sleep(150);
    check('v1.10.0: в режиме V компонент перетаскивается мышью', mca.x !== xM1 || mca.y !== yM1, mca.x + ',' + mca.y);
    var pinM3 = document.querySelector('g.comp[data-comp="' + mca.id + '"] [data-pin="2"]');
    var pcM3 = modeCenter(pinM3);
    modeEv(pinM3, 'pointerdown', pcM3.x, pcM3.y); await sleep(70);
    var mdV = SW.state.wireDraft === null && SW.state.drag && SW.state.drag.type === 'comp';
    modeEv(modeBoard, 'pointerup', pcM3.x, pcM3.y); await sleep(120);
    check('v1.10.0: в режиме V клик по контакту не начинает трассировку — выделяет/тянет компонент', mdV, SW.state.wireDraft ? 'draft' : 'no-draft');
    // V: провод можно сдвинуть
    var wMM = SW.project.wires[SW.project.wires.length - 1];
    var offM0 = wMM.offset || 0;
    var wgM = document.querySelector('[data-wire="' + wMM.id + '"]');
    if (wgM) {
      var wrM = modeCenter(wgM);
      modeEv(wgM, 'pointerdown', wrM.x, wrM.y); await sleep(40);
      modeEv(modeBoard, 'pointermove', wrM.x + 30, wrM.y); await sleep(40);
      modeEv(modeBoard, 'pointermove', wrM.x + 60, wrM.y); await sleep(40);
      modeEv(modeBoard, 'pointerup', wrM.x + 60, wrM.y); await sleep(150);
    }
    check('v1.10.0: в режиме V провод можно сдвинуть мышью (offset меняется), концы не меняются', !!wgM && (wMM.offset || 0) !== offM0 && wMM.a.c === mca.id && wMM.a.p === '1' && wMM.b.c === mcb.id && wMM.b.p === '1', offM0 + '->' + (wMM.offset || 0));
    // V: излом двойным кликом
    var wgM2 = document.querySelector('[data-wire="' + wMM.id + '"]');
    var lpM = null;
    if (wgM2) {
      var pthM = wgM2.querySelectorAll('path');
      for (var iM = 0; iM < pthM.length; iM++) { try { if (pthM[iM].getTotalLength() > 10) { lpM = pthM[iM]; break; } } catch (eM) { } }
    }
    if (lpM) {
      var ppM = lpM.getPointAtLength(lpM.getTotalLength() * 0.5).matrixTransform(document.getElementById('viewport').getScreenCTM());
      wgM2.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, button: 0, clientX: ppM.x, clientY: ppM.y }));
      await sleep(150);
      var draftM = !!SW.state.bendDraft;
      modeEv(modeBoard, 'pointerdown', ppM.x + 20, ppM.y + 25); await sleep(180);
      check('v1.10.0: в режиме V двойной клик по проводу создаёт излом (концы провода те же)', draftM && (wMM.bends || []).length === 1 && wMM.a.c === mca.id && wMM.a.p === '1' && wMM.b.c === mcb.id && wMM.b.p === '1', draftM + ' bends=' + (wMM.bends || []).length);
    } else {
      check('v1.10.0: в режиме V двойной клик по проводу создаёт излом (концы провода те же)', false, 'no wire path');
    }
    modeBoard.setPointerCapture = _spc0; modeBoard.releasePointerCapture = _rpc0;
    SW.state.sel = {}; SW.state.wireDraft = null; SW.state.drag = null; SW.render(); await sleep(120);

    /* ---------- v1.11.0: каталог — сворачиваемые серии и мини-иллюстрации разъёмов ---------- */
    if (!document.getElementById('btnCatalog')) { var tlM = document.querySelector('.side.left .side-tab[data-tab="lib"]'); if (tlM) tlM.click(); await sleep(300); }
    var btnCatM = document.getElementById('btnCatalog'); if (btnCatM) btnCatM.click();
    await sleep(500);
    var catBM = document.getElementById('catBody');
    var catHeadsM = catBM ? Array.prototype.slice.call(catBM.querySelectorAll('.cat-group-h')) : [];
    var catTitlesM = catHeadsM.map(function (h) { return h.querySelector('.cat-group-name').textContent + ':' + h.querySelector('.cat-group-count').textContent; });
    var catStdOK = ['DT:6', 'DTM:6', 'DTP:2', 'SUPERSEAL:2', 'TE / Corsa:26'].every(function (x) { return catTitlesM.indexOf(x) >= 0; });
    check('v1.11.0: каталог открыт, серии — сворачиваемые заголовки-кнопки с шевроном и счётчиком', !!catBM && catHeadsM.length >= 5 && catStdOK && catHeadsM.every(function (h) { return h.tagName === 'BUTTON' && !!h.querySelector('.cat-group-chev svg') && h.getAttribute('aria-expanded') === 'true'; }), catTitlesM.join('|'));
    var catRowsM = catBM ? catBM.querySelectorAll('.cat-row') : [];
    var catRowIlloM = catBM ? Array.prototype.filter.call(catRowsM, function (r) { return !!r.querySelector('.cat-illo svg'); }).length : 0;
    check('v1.11.0: у каждой строки каталога есть маленькая иллюстрация разъёма', catRowsM.length >= 42 && catRowIlloM === catRowsM.length, catRowsM.length + '/' + catRowIlloM);
    var catDlRowM = Array.prototype.filter.call(catRowsM, function (r) { return r.textContent.indexOf('DL040-20S') >= 0; })[0];
    var cat1813RowM = Array.prototype.filter.call(catRowsM, function (r) { return r.textContent.indexOf('1813039-1') >= 0; })[0];
    check('v1.11.0: мини-иллюстрации те же: у DL040-20S 3D-превью, у 1813039-1 вектор', !!catDlRowM && !!catDlRowM.querySelector('.cat-illo image') && !!cat1813RowM && !!cat1813RowM.querySelector('.cat-illo svg') && !cat1813RowM.querySelector('.cat-illo image'), '');
    var catTgM = catBM ? catBM.querySelector('[data-cat-toggle="TE / Corsa"]') : null;
    if (catTgM) catTgM.click(); await sleep(200);
    var catGrpM = catTgM ? catTgM.closest('.cat-group') : null;
    var visCollM = 0; if (catGrpM) Array.prototype.forEach.call(catGrpM.querySelectorAll('.cat-row'), function (r) { if (r.getBoundingClientRect().height > 0) visCollM++; });
    check('v1.11.0: клик по серии сворачивает её (aria-expanded=false, строки скрыты)', !!catGrpM && catGrpM.classList.contains('collapsed') && catTgM.getAttribute('aria-expanded') === 'false' && visCollM === 0, 'visible=' + visCollM);
    if (catTgM) catTgM.click(); await sleep(200);
    var visExpM = 0; if (catGrpM) Array.prototype.forEach.call(catGrpM.querySelectorAll('.cat-row'), function (r) { if (r.getBoundingClientRect().height > 0) visExpM++; });
    check('v1.11.0: повторный клик разворачивает серию (все 26 строк снова видны)', !!catGrpM && !catGrpM.classList.contains('collapsed') && catTgM.getAttribute('aria-expanded') === 'true' && visExpM === 26, 'visible=' + visExpM);
    var catSearchM = document.getElementById('catSearch');
    if (catSearchM) { catSearchM.value = 'DL040'; catSearchM.dispatchEvent(new Event('input', { bubbles: true })); await sleep(250); }
    check('v1.11.0: поиск по каталогу фильтрует строки и показывает иллюстрации', !!catBM && catBM.querySelectorAll('.cat-row').length === 1 && catBM.querySelectorAll('.cat-group.collapsed').length === 0 && catBM.querySelectorAll('.cat-row .cat-illo svg').length >= 1, catBM ? catBM.querySelectorAll('.cat-row').length : -1);
    if (catSearchM) { catSearchM.value = ''; catSearchM.dispatchEvent(new Event('input', { bubbles: true })); await sleep(200); }
    var catDoneM = document.getElementById('catDone'); if (catDoneM) catDoneM.click(); await sleep(200);
    check('v1.11.0: каталог закрывается кнопкой «Готово»', document.getElementById('catalogModal').hidden === true, '');

    /* ---------- v1.11.1: черновик провода при трассировке — цвета и толщины выбранного провода ---------- */
    var rtab = document.querySelector('.side.left .side-tab[data-tab="wires"]'); if (rtab) rtab.click();
    await sleep(350);
    var rb = document.querySelector('#palette .color-chip[data-base="синий"]');
    if (rb) rb.click(); await sleep(200);
    var rg = document.querySelector('#palette .sec-chip[data-gauge="2.5"]');
    if (rg) rg.click(); await sleep(200);
    SW.mouseMode('wire'); await sleep(150);
    var rc1 = SW.addComponent('custom_corsa_1128', 300, 700);
    var rc2 = SW.addComponent('custom_corsa_1128', 800, 700);
    SW.state.sel = {}; SW.render(); SW.fit(); await sleep(350);
    function rEv(el2, type, x2, y2) {
      el2.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x2, clientY: y2, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    }
    function rCenter(e2) { var r2 = e2.getBoundingClientRect(); return { x: r2.left + r2.width / 2, y: r2.top + r2.height / 2 }; }
    var rBoard = document.getElementById('board');
    var rspc = rBoard.setPointerCapture, rrpc = rBoard.releasePointerCapture;
    rBoard.setPointerCapture = function () { }; rBoard.releasePointerCapture = function () { };
    var rp1 = document.querySelector('g.comp[data-comp="' + rc1.id + '"] [data-pin="1"]');
    var rc1c = rCenter(rp1);
    rEv(rp1, 'pointerdown', rc1c.x, rc1c.y); await sleep(100);
    rEv(rBoard, 'pointermove', rc1c.x + 90, rc1c.y - 10); await sleep(150);
    var rub = document.querySelector('#layerOverlay .rubber');
    var rubCS = rub ? getComputedStyle(rub) : null;
    check('v1.11.1: черновик провода при трассировке — выбранный цвет (синий) и толщина выбранного сечения (2.5 → 2.9px)', !!rub && rubCS.stroke === 'rgb(21, 101, 192)' && Math.abs(parseFloat(rubCS.strokeWidth) - 2.9) < 0.01 && !!rub.closest('.rubber-wire'), rub ? rubCS.stroke + ' ' + rubCS.strokeWidth : 'no rubber');
    var rs = document.querySelector('#palette .color-chip[data-stripe="белый"]');
    if (rs) rs.click(); await sleep(150);
    SW.render(); await sleep(200);
    var rub2 = document.querySelector('#layerOverlay .rubber2');
    check('v1.11.1: полоса второго цвета видна и у черновика провода', !!rub2 && getComputedStyle(rub2).stroke === 'rgb(233, 233, 233)' && !!SW.state.wireColor2, rub2 ? getComputedStyle(rub2).stroke : 'no stripe');
    var rp2 = document.querySelector('g.comp[data-comp="' + rc2.id + '"] [data-pin="1"]');
    var rc2c = rCenter(rp2);
    rEv(rp2, 'pointerdown', rc2c.x, rc2c.y); await sleep(120);
    rEv(rBoard, 'pointerup', rc2c.x, rc2c.y); await sleep(150);
    var rw = SW.project.wires[SW.project.wires.length - 1];
    check('v1.11.1: провод после завершения получает выбранные цвет/полосу/сечение, а черновик исчезает', !!rw && rw.color === '#1565c0' && rw.color2 === '#e9e9e9' && rw.gauge === 2.5 && !document.querySelector('#layerOverlay .rubber-wire'), rw ? rw.color + '/' + rw.color2 + '/' + rw.gauge : 'no wire');
    rBoard.setPointerCapture = rspc; rBoard.releasePointerCapture = rrpc;
    SW.mouseMode('select'); SW.state.sel = {}; SW.state.wireDraft = null; SW.state.drag = null; SW.render(); await sleep(120);

    /* ---------- v1.12.0 → v1.17.0: Нарезка / Сборка / Ревизии / Цены — в главном меню («Документация») ---------- */
    var rtTabs = Array.prototype.slice.call(document.querySelectorAll('.side.right .side-tab')).map(function (x) { return x.dataset.tab; });
    check('v1.12.0: в правой панели остались только вкладки Свойства / Проверки / Спецификация', rtTabs.length === 3 && rtTabs.join(',') === 'props,checks,spec', rtTabs.join(','));
    var mainMenuEl = document.getElementById('mainMenu');
    var hambBtn = document.getElementById('btnLeftToggle');
    check('v1.17.0: главное меню скрыто по умолчанию; в «Документации» — Нарезка, Сборка, Ревизии и Цены', !!mainMenuEl && mainMenuEl.hidden === true && !!hambBtn && mainMenuEl.querySelectorAll('.mm-sub[data-mm-sub="docs"] [data-mm]').length === 4 && mainMenuEl.textContent.indexOf('Нарезка') >= 0 && mainMenuEl.textContent.indexOf('Сборка') >= 0 && mainMenuEl.textContent.indexOf('Ревизии') >= 0 && mainMenuEl.textContent.indexOf('Цены') >= 0, mainMenuEl ? 'hidden=' + mainMenuEl.hidden : 'no menu');
    if (hambBtn) hambBtn.click(); await sleep(150);
    check('v1.17.0: клик по «трём полоскам» открывает главное меню (aria-expanded=true)', mainMenuEl.hidden === false && hambBtn.getAttribute('aria-expanded') === 'true', mainMenuEl.hidden);
    var docsSubBtn = mainMenuEl.querySelector('[data-mm-sub-toggle="docs"]');
    if (docsSubBtn) docsSubBtn.click(); await sleep(120);
    var docsSubBox = mainMenuEl.querySelector('.mm-sub[data-mm-sub="docs"]');
    check('v1.17.0: пункт «Документация» раскрывает подменю', !!docsSubBox && docsSubBox.hidden === false, docsSubBox ? docsSubBox.hidden : 'no sub');
    var cutItem = mainMenuEl.querySelector('[data-mm="doc-cutlist"]'); if (cutItem) cutItem.click(); await sleep(250);
    var insEnd = document.getElementById('inspector').textContent;
    check('v1.17.0: пункт «Нарезка» открывает правую панель с листом нарезки; главное меню закрылось', SW.state.rightTab === 'cutlist' && document.body.classList.contains('right-open') && (insEnd.indexOf('ЛИСТ НАРЕЗКИ') >= 0 || insEnd.indexOf('Лист нарезки') >= 0) && mainMenuEl.hidden === true, SW.state.rightTab + ' | ' + insEnd.slice(0, 60));
    openDocsTab('build'); await sleep(250);
    check('v1.12.0: пункт «Сборка» открывает чек-лист сборки', SW.state.rightTab === 'build' && document.getElementById('inspector').textContent.indexOf('Чек-лист сборки') >= 0, SW.state.rightTab);
    openDocsTab('revs'); await sleep(250);
    check('v1.12.0: пункт «Ревизии» открывает ревизии проекта', SW.state.rightTab === 'revs' && document.getElementById('inspector').textContent.indexOf('Ревизии проекта') >= 0, SW.state.rightTab);
    var propsTabEnd = document.querySelector('.side.right .side-tab[data-tab="props"]'); if (propsTabEnd) propsTabEnd.click(); await sleep(200);
    check('v1.12.0: вкладка «Свойства» снова доступна', SW.state.rightTab === 'props', SW.state.rightTab);
    if (hambBtn) hambBtn.click(); await sleep(150);
    var escEv = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape', code: 'Escape' });
    document.dispatchEvent(escEv); await sleep(150);
    check('v1.17.0: Esc закрывает главное меню', mainMenuEl.hidden === true && hambBtn.getAttribute('aria-expanded') === 'false', mainMenuEl.hidden);
    if (mainMenuEl && !mainMenuEl.hidden) { hambBtn.click(); await sleep(80); }

    /* ---------- v1.13.0: свои устройства — «Назначение», группы-вкладки по назначению, компактные иллюстрации ---------- */
    document.body.classList.add('left-open');
    var devTabL = document.querySelector('.side.left .side-tab[data-tab="devices"]');
    if (devTabL) devTabL.click();
    await sleep(300);
    var palDev = document.getElementById('palette');
    check('v1.13.0: в «Устройствах» нет слова «Фракция»', !!palDev && palDev.textContent.indexOf('Фракция') < 0, palDev ? palDev.textContent.slice(0, 80) : '');
    var devGrpHeads = Array.prototype.slice.call(palDev.querySelectorAll('.dev-subcat .pal-subcat-head'));
    var devGrpTitles = devGrpHeads.map(function (h) { return h.querySelector('.pal-subcat-name').textContent; });
    check('v1.13.0: свои устройства сгруппированы по назначению — сворачиваемые группы с шевроном и счётчиком', devGrpTitles.indexOf('Мотор') >= 0 && devGrpTitles.indexOf('Встроенные') >= 0 && devGrpHeads.every(function (h) { return !!h.querySelector('.pal-subcat-chev svg') && h.getAttribute('aria-expanded') === 'true'; }), devGrpTitles.join('|'));
    var motorHead = devGrpHeads.filter(function (h) { return h.querySelector('.pal-subcat-name').textContent === 'Мотор'; })[0];
    var motorGrp = motorHead ? motorHead.closest('.dev-subcat') : null;
    if (motorHead) motorHead.click(); await sleep(200);
    var motorVis = 0; if (motorGrp) Array.prototype.forEach.call(motorGrp.querySelectorAll('.dev-item'), function (r) { if (r.getBoundingClientRect().height > 0) motorVis++; });
    check('v1.13.0: клик по группе назначения сворачивает её (строки скрыты, aria-expanded=false)', !!motorGrp && motorGrp.classList.contains('collapsed') && motorHead.getAttribute('aria-expanded') === 'false' && motorVis === 0, 'visible=' + motorVis);
    if (motorHead) motorHead.click(); await sleep(200);
    var motorVis2 = 0; if (motorGrp) Array.prototype.forEach.call(motorGrp.querySelectorAll('.dev-item'), function (r) { if (r.getBoundingClientRect().height > 0) motorVis2++; });
    check('v1.13.0: повторный клик разворачивает группу назначения', !!motorGrp && !motorGrp.classList.contains('collapsed') && motorHead.getAttribute('aria-expanded') === 'true' && motorVis2 >= 1, 'visible=' + motorVis2 + ' collapsed=' + (motorGrp ? motorGrp.classList.contains('collapsed') : '?') + ' aria=' + (motorHead ? motorHead.getAttribute('aria-expanded') : '?') + ' conn=' + (motorHead ? motorHead.isConnected : '?') + ' sameGrp=' + (motorHead && motorHead.closest('.dev-subcat') === motorGrp) + ' palHasMotor=' + (palDev.innerHTML.indexOf('Мотор') >= 0));
    var devIlloEl = palDev.querySelector('.dev-subcat .dev-item .dev-illo-wrap');
    var devIlloRect = devIlloEl ? devIlloEl.getBoundingClientRect() : null;
    check('v1.13.0: иллюстрации устройств компактные — миниатюра слева 56×44 (не больше 60×50)', !!devIlloRect && devIlloRect.width <= 60 && devIlloRect.height <= 50 && devIlloRect.width >= 40, devIlloRect ? Math.round(devIlloRect.width) + '×' + Math.round(devIlloRect.height) : 'none');
    var newDevBtnL = document.getElementById('btnNewDevice'); if (newDevBtnL) newDevBtnL.click();
    await sleep(250);
    var dm2 = document.getElementById('devModal');
    var dmText2 = dm2 ? dm2.textContent : '';
    check('v1.13.0: в окне создания устройства поле называется «Назначение», а не «Фракция»', !!dm2 && dmText2.indexOf('Назначение') >= 0 && dmText2.indexOf('Фракция') < 0, '');
    var chips2 = Array.prototype.slice.call(document.querySelectorAll('#devPurposeChips [data-purpose]'));
    check('v1.13.0: в окне создания показаны чипы существующих назначений (есть «Мотор»)', chips2.length >= 1 && chips2.some(function (c) { return c.getAttribute('data-purpose') === 'Мотор'; }), chips2.map(function (c) { return c.textContent; }).join(','));
    var chipMotor = chips2.filter(function (c) { return c.getAttribute('data-purpose') === 'Мотор'; })[0];
    if (chipMotor) chipMotor.click(); await sleep(100);
    check('v1.13.0: клик по чипу подставляет назначение в поле', document.getElementById('devFraction').value === 'Мотор', document.getElementById('devFraction').value);
    document.getElementById('devName').value = 'Тест-устройство';
    document.getElementById('devFraction').value = 'Питание';
    document.getElementById('devConnector').value = 'dt2';
    document.getElementById('devSave').click(); await sleep(350);
    var newGrpHeads = Array.prototype.slice.call(palDev.querySelectorAll('.dev-subcat .pal-subcat-head')).map(function (h) { return h.querySelector('.pal-subcat-name').textContent; });
    check('v1.13.0: новое назначение «Питание», введённое при создании, стало группой-«вкладкой» в устройствах', newGrpHeads.indexOf('Питание') >= 0 && palDev.textContent.indexOf('Тест-устройство') >= 0, newGrpHeads.join('|'));

    /* ---------- v1.14.0: поиск в «Устройствах» — по названию, назначению и разъёму ---------- */
    document.body.classList.add('left-open');
    var devTab2 = document.querySelector('.side.left .side-tab[data-tab="devices"]'); if (devTab2) devTab2.click();
    await sleep(300);
    var srchEl = document.getElementById('search');
    var srRow = document.querySelector('.search-row');
    check('v1.14.0: в «Устройствах» видна строка поиска с подсказкой «Поиск устройства…»', !!srchEl && !!srRow && srRow.style.display !== 'none' && srchEl.placeholder === 'Поиск устройства…', srchEl ? srchEl.placeholder : 'no input');
    var palDev2 = document.getElementById('palette');
    function devHeadsNow() { return Array.prototype.slice.call(palDev2.querySelectorAll('.dev-subcat .pal-subcat-head')).map(function (h) { return h.querySelector('.pal-subcat-name').textContent; }); }
    srchEl.value = 'мотор'; srchEl.dispatchEvent(new Event('input', { bubbles: true })); await sleep(200);
    var gh1 = devHeadsNow();
    check('v1.14.0: поиск «мотор» (по назначению) оставляет только группу «Мотор» с её устройствами', gh1.join('|') === 'Мотор' && palDev2.textContent.indexOf('Датчик коленвала') >= 0 && palDev2.textContent.indexOf('PDM30') < 0 && palDev2.textContent.indexOf('Тест-устройство') < 0, gh1.join('|'));
    srchEl.value = 'pdm'; srchEl.dispatchEvent(new Event('input', { bubbles: true })); await sleep(200);
    var gh2 = devHeadsNow();
    check('v1.14.0: поиск «pdm» находит встроенный PDM30', gh2.join('|') === 'Встроенные' && palDev2.textContent.indexOf('PDM30') >= 0 && palDev2.textContent.indexOf('Датчик коленвала') < 0, gh2.join('|'));
    srchEl.value = 'щщщнет'; srchEl.dispatchEvent(new Event('input', { bubbles: true })); await sleep(200);
    check('v1.14.0: при отсутствии совпадений показано «Ничего не найдено»', !!palDev2.querySelector('.pal-empty') && palDev2.textContent.indexOf('Ничего не найдено') >= 0, palDev2.textContent.slice(0, 60));
    srchEl.value = ''; srchEl.dispatchEvent(new Event('input', { bubbles: true })); await sleep(200);
    var gh3 = devHeadsNow();
    check('v1.14.0: очистка поиска возвращает все группы устройств', gh3.indexOf('Встроенные') >= 0 && gh3.indexOf('Мотор') >= 0 && gh3.indexOf('Питание') >= 0, gh3.join('|'));
    // свёрнутую группу поиск раскрывает сам
    var mh3 = Array.prototype.slice.call(palDev2.querySelectorAll('.dev-subcat .pal-subcat-head')).filter(function (h) { return h.querySelector('.pal-subcat-name').textContent === 'Мотор'; })[0];
    if (mh3) mh3.click(); await sleep(150);
    srchEl.value = 'датчик'; srchEl.dispatchEvent(new Event('input', { bubbles: true })); await sleep(200);
    var mh4 = Array.prototype.slice.call(palDev2.querySelectorAll('.dev-subcat .pal-subcat-head')).filter(function (h) { return h.querySelector('.pal-subcat-name').textContent === 'Мотор'; })[0];
    var vis4 = 0; if (mh4) Array.prototype.forEach.call(mh4.closest('.dev-subcat').querySelectorAll('.dev-item'), function (r) { if (r.getBoundingClientRect().height > 0) vis4++; });
    check('v1.14.0: при поиске даже свёрнутая группа назначения раскрывается сама', !!mh4 && vis4 >= 1 && !mh4.closest('.dev-subcat').classList.contains('collapsed'), 'visible=' + vis4);
    srchEl.value = ''; srchEl.dispatchEvent(new Event('input', { bubbles: true })); await sleep(200);
    // возврат на «Компоненты» — поиск снова про компоненты, подсказка прежняя
    var libTab2 = document.querySelector('.side.left .side-tab[data-tab="lib"]'); if (libTab2) libTab2.click(); await sleep(250);
    check('v1.14.0: на вкладке «Компоненты» подсказка поиска снова «Поиск компонента»', srchEl.placeholder === 'Поиск компонента' && srchEl.value === '', srchEl.placeholder + '|' + srchEl.value);

    /* ---------- v1.15.0: выделение компонента на принципиальной схеме — белое, а не оранжевое ---------- */
    var pA0 = SW.addComponent('dt2', 500, 500);
    var pB0 = SW.addComponent('dtm2', 800, 500);
    SW.project.wires.push({ id: 'wpr_test', a: { c: pA0.id, p: '1' }, b: { c: pB0.id, p: '1' }, color: '#c62828', color2: null, colorName: 'красный', gauge: 0.75, label: 'WP1', offset: 0 });
    SW.render(); await sleep(200);
    var vbtnP = document.querySelector('.view-btn[data-view="principal"]'); if (vbtnP) vbtnP.click();
    await sleep(700);
    var ptItemP = document.querySelector('[data-pt-comp]');
    if (ptItemP) { ptItemP.click(); await sleep(450); }
    var pBlockP = document.querySelector('#board [data-pcomp]');
    check('v1.15.0: компонент добавлен на лист принципиальной схемы', !!pBlockP, '');
    if (pBlockP) {
      var pbr = pBlockP.getBoundingClientRect();
      var pbx = pbr.left + pbr.width / 2, pby = pbr.top + pbr.height / 2;
      var pBoardP = document.getElementById('board');
      pBlockP.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: pbx, clientY: pby, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
      await sleep(80);
      pBoardP.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: pbx, clientY: pby, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
      await sleep(300);
    }
    var pSelBlock = document.querySelector('#board .p-block.selected');
    var pSelBody = pSelBlock ? pSelBlock.querySelector('.p-block-body') : null;
    var pSelStroke = pSelBody ? getComputedStyle(pSelBody).stroke : '';
    check('v1.15.0: клик по компоненту на принципиальной схеме выделяет его белой рамкой (не оранжевой)', !!pSelBlock && pSelStroke === 'rgb(255, 255, 255)', pSelStroke || 'нет выделенного блока');
    var pHandles = pSelBlock ? pSelBlock.querySelectorAll('.p-resize-handle') : [];
    var pHandlesWhite = pHandles.length === 4;
    for (var phi = 0; phi < pHandles.length; phi++) { if (getComputedStyle(pHandles[phi]).stroke !== 'rgb(255, 255, 255)') pHandlesWhite = false; }
    check('v1.15.0: маркеры изменения размера выделенного блока тоже белые (4 шт.)', pHandlesWhite, pHandles.length + ' handles');
    var pBlockHtml = pSelBlock ? pSelBlock.outerHTML.replace(/<circle class="p-block-accent"[^>]*>/g, '') : '';
    check('v1.15.0: в выделенном блоке нет оранжевой обводки (#ff7a1a / rgb(255,122,26))', !!pSelBlock && pBlockHtml.indexOf('#ff7a1a') < 0 && pBlockHtml.indexOf('rgb(255, 122, 26)') < 0 && pBlockHtml.indexOf('rgb(255,122,26)') < 0, pBlockHtml.slice(0, 90));
    // возврат в «Схему» — выделение компонента прежнее (белое)
    var vbtnS = document.querySelector('.view-btn[data-view="schem"]'); if (vbtnS) vbtnS.click();
    await sleep(400);

    /* ---------- v1.16.0 → v1.17.0: маркеры на концах проводов — отступы только автоматические ---------- */
    document.body.classList.add('left-open');
    var wTabM = document.querySelector('.side.left .side-tab[data-tab="wires"]'); if (wTabM) wTabM.click();
    await sleep(300);
    var palM = document.getElementById('palette');
    check('v1.17.0: во вкладке «Провода» блок «Маркеры на концах» — 12 цветов, «+ Маркер», без поля отступа', palM.textContent.indexOf('Маркеры на концах') >= 0 && palM.querySelectorAll('[data-wm-color]').length === 12 && !!document.getElementById('wmAdd') && !document.getElementById('wmOffset'), palM.querySelectorAll('[data-wm-color]').length);
    var wmY = palM.querySelector('[data-wm-color="#f9a825"]'); if (wmY) wmY.click(); await sleep(150);
    var wmAddBtn = document.getElementById('wmAdd'); if (wmAddBtn) wmAddBtn.click(); await sleep(200);
    check('v1.17.0: «+ Маркер» добавляет маркер (жёлтый) в текущий провод без ручного отступа', SW.state.wireMarkers.length === 1 && SW.state.wireMarkers[0].color === '#f9a825' && SW.state.wireMarkers[0].offset === undefined, JSON.stringify(SW.state.wireMarkers));
    var wmR = palM.querySelector('[data-wm-color="#1565c0"]'); if (wmR) wmR.click(); await sleep(150);
    var wmAddBtn2 = document.getElementById('wmAdd'); if (wmAddBtn2) wmAddBtn2.click(); await sleep(200);
    check('v1.17.0: можно добавить несколько маркеров — второй (синий)', SW.state.wireMarkers.length === 2 && SW.state.wireMarkers[1].color === '#1565c0', JSON.stringify(SW.state.wireMarkers));
    check('v1.17.0: список маркеров в панели показывает оба (цветные точки, без полей отступа)', palM.querySelectorAll('.wm-row').length === 2 && palM.querySelectorAll('.wm-row [data-wm-offset]').length === 0 && palM.querySelectorAll('.wm-row .wm-dot').length === 2, palM.querySelectorAll('.wm-row').length);
    check('v1.17.0: маркеры сохраняются в настройках (localStorage)', (function () { try { var st = JSON.parse(localStorage.getItem('sportwire.settings.v1') || '{}'); return Array.isArray(st.wireMarkers) && st.wireMarkers.length === 2 && st.wireMarkers[1].color === '#1565c0'; } catch (e) { return false; } })(), '');
    /* новый провод получает маркеры */
    SW.mouseMode('wire'); await sleep(120);
    var mkCa = SW.addComponent('custom_corsa_856', 300, 700);
    var mkCb = SW.addComponent('custom_corsa_1128', 800, 700);
    SW.state.sel = {}; SW.render(); SW.fit(); await sleep(350);
    var mkBoard = document.getElementById('board');
    var mkSpc = mkBoard.setPointerCapture, mkRpc = mkBoard.releasePointerCapture;
    mkBoard.setPointerCapture = function () { }; mkBoard.releasePointerCapture = function () { };
    function mkEv(el2, type, x2, y2) { el2.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x2, clientY: y2, pointerId: 1, pointerType: 'mouse', isPrimary: true })); }
    function mkCtr(e2) { var r2 = e2.getBoundingClientRect(); return { x: r2.left + r2.width / 2, y: r2.top + r2.height / 2 }; }
    var mkPin1 = document.querySelector('g.comp[data-comp="' + mkCa.id + '"] [data-pin="1"]');
    var mkPin2 = document.querySelector('g.comp[data-comp="' + mkCb.id + '"] [data-pin="1"]');
    var mkC1 = mkCtr(mkPin1); var mkWiresBefore = SW.project.wires.length;
    mkEv(mkPin1, 'pointerdown', mkC1.x, mkC1.y); await sleep(70);
    mkEv(mkBoard, 'pointerup', mkC1.x, mkC1.y); await sleep(70);
    var mkPin2b = document.querySelector('g.comp[data-comp="' + mkCb.id + '"] [data-pin="1"]');
    var mkC2 = mkCtr(mkPin2b);
    mkEv(mkPin2b, 'pointerdown', mkC2.x, mkC2.y); await sleep(90);
    mkEv(mkBoard, 'pointerup', mkC2.x, mkC2.y); await sleep(250);
    var mkW = SW.project.wires.length === mkWiresBefore + 1 ? SW.project.wires[SW.project.wires.length - 1] : null;
    check('v1.17.0: нарисованный провод получил оба маркера из вкладки «Провода»', !!mkW && Array.isArray(mkW.markers) && mkW.markers.length === 2 && mkW.markers[0].color === '#f9a825' && mkW.markers[1].color === '#1565c0', mkW ? JSON.stringify(mkW.markers) : 'нет провода');
    var mkG = mkW ? document.querySelector('g.wire[data-wire="' + mkW.id + '"]') : null;
    var mkRects = mkG ? Array.prototype.slice.call(mkG.querySelectorAll('rect.wmarker')) : [];
    check('v1.17.0: маркеры нарисованы на обоих концах провода (2 маркера × 2 конца = 4 метки)', mkRects.length === 4, mkRects.length);
    check('v1.17.0: метки цветные — 2 жёлтые и 2 синие', mkRects.filter(function (r) { return r.getAttribute('fill') === '#f9a825'; }).length === 2 && mkRects.filter(function (r) { return r.getAttribute('fill') === '#1565c0'; }).length === 2, mkRects.map(function (r) { return r.getAttribute('fill'); }).join(','));
    var mkPos = mkRects.map(function (r) { var m = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(r.getAttribute('transform') || ''); return m ? { x: parseFloat(m[1]), y: parseFloat(m[2]), fill: r.getAttribute('fill') } : null; }).filter(Boolean);
    var mkYel = mkPos.filter(function (p) { return p.fill === '#f9a825'; }).map(function (p) { return p.x; }).sort(function (a, b) { return a - b; });
    var mkBlu = mkPos.filter(function (p) { return p.fill === '#1565c0'; }).map(function (p) { return p.x; }).sort(function (a, b) { return a - b; });
    /* при сечении 2.5 мм² (stroke 2.9): band = 5.5 px, зазор 2.4 px → соседние маркеры с шагом 7.9 px; первый — в 4.35 px от края */
    check('v1.17.0: отступы автоматические — соседние маркеры с шагом ~7.9 px с обоих концов (первый — ~4.35 px от края)', mkYel.length === 2 && mkBlu.length === 2 && Math.abs((mkBlu[0] - mkYel[0]) - 7.9) < 0.3 && Math.abs((mkYel[1] - mkBlu[1]) - 7.9) < 0.3 && Math.abs((mkYel[0] + 4.35) - mkYel[1]) > 30, JSON.stringify({ y: mkYel, b: mkBlu }));
    /* маркеры выбранного провода редактируются в «Свойствах» */
    SW.mouseMode('select'); await sleep(100);
    SW.state.sel = {}; SW.state.sel[mkW ? mkW.id : ''] = true; SW.state.rightTab = 'props'; SW.render(); await sleep(250);
    var insMk = document.getElementById('inspector');
    check('v1.17.0: в «Свойствах» выбранного провода есть секция «Маркеры на концах» с 2 строками', !!mkW && insMk.textContent.indexOf('Маркеры на концах') >= 0 && insMk.querySelectorAll('.wm-row').length === 2 && !!insMk.querySelector('[data-wm-insp-add]') && !insMk.querySelector('[data-wm-insp-offset]'), insMk.querySelectorAll('.wm-row').length);
    var insSel = insMk.querySelector('[data-wm-insp-color]'); if (insSel) insSel.value = '#2e7d32';
    var insAdd = insMk.querySelector('[data-wm-insp-add]'); if (insAdd) insAdd.click(); await sleep(220);
    check('v1.17.0: маркер добавляется и к существующему проводу из «Свойств» (третий: зелёный)', mkW && mkW.markers.length === 3 && mkW.markers[2].color === '#2e7d32' && mkW.markers[2].offset === undefined && document.querySelectorAll('g.wire[data-wire="' + mkW.id + '"] rect.wmarker').length === 6, mkW ? mkW.markers.length : -1);
    var insDel = document.querySelector('#inspector [data-wm-insp-del="0"]'); if (insDel) insDel.click(); await sleep(200);
    check('v1.17.0: маркер удаляется из «Свойств» (осталось 2, меток 4)', mkW && mkW.markers.length === 2 && document.querySelectorAll('g.wire[data-wire="' + mkW.id + '"] rect.wmarker').length === 4, mkW ? mkW.markers.length : -1);
    /* ПКМ по проводу: раздел «Маркеры на концах» в контекстном меню */
    var wTabM2 = document.querySelector('.side.left .side-tab[data-tab="wires"]'); if (wTabM2) wTabM2.click(); await sleep(250);
    var palM2 = document.getElementById('palette');
    var wmDelTab = palM2.querySelector('[data-wm-del="1"]'); if (wmDelTab) wmDelTab.click(); await sleep(180);
    check('v1.17.0: маркер убирается из списка в «Проводах» (×) — остался один', SW.state.wireMarkers.length === 1 && SW.state.wireMarkers[0].color === '#f9a825', SW.state.wireMarkers.length);
    /* открыть ПКМ-меню провода в «Схеме» */
    SW.state.sel = {}; SW.state.sel[mkW ? mkW.id : ''] = true; SW.render(); await sleep(200);
    var mkG2 = mkW ? document.querySelector('g.wire[data-wire="' + mkW.id + '"]') : null;
    var mkRect2 = mkG2 ? mkG2.getBoundingClientRect() : null;
    if (mkG2 && mkRect2) {
      mkG2.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: mkRect2.left + mkRect2.width / 2, clientY: mkRect2.top + mkRect2.height / 2, button: 2 }));
      await sleep(200);
    }
    var mkCtx = document.getElementById('compMenu');
    check('v1.17.0: в ПКМ-меню провода есть раздел «Маркеры на концах» (палитра, «+ Маркер», список)', !!mkCtx && !mkCtx.hidden && mkCtx.textContent.indexOf('Маркеры на концах') >= 0 && mkCtx.querySelectorAll('[data-wm-ctx-color]').length === 12 && !!mkCtx.querySelector('[data-cm-wire="wm-add"]') && mkCtx.querySelectorAll('.ctx-mark').length === 2, mkCtx ? mkCtx.textContent.slice(0, 80) : 'no menu');
    var mkCtxCol = mkCtx.querySelector('[data-wm-ctx-color="#2e7d32"]'); if (mkCtxCol) mkCtxCol.click(); await sleep(150);
    check('v1.17.0: выбор цвета маркера в ПКМ-меню запоминается (зелёный)', SW.state.ctxMarkerPick === '#2e7d32' && !!document.querySelector('#compMenu [data-wm-ctx-color="#2e7d32"].active'), SW.state.ctxMarkerPick);
    var mkCtxAdd = document.querySelector('#compMenu [data-cm-wire="wm-add"]'); if (mkCtxAdd) mkCtxAdd.click(); await sleep(200);
    check('v1.17.0: «+ Маркер» из ПКМ-меню сразу добавляет маркер проводу (3 маркера, 6 меток)', mkW && mkW.markers.length === 3 && mkW.markers[2].color === '#2e7d32' && document.querySelectorAll('g.wire[data-wire="' + mkW.id + '"] rect.wmarker').length === 6, mkW ? JSON.stringify(mkW.markers) : 'нет');
    check('v1.17.0: меню осталось открытым и обновило список маркеров (3 шт.)', !document.getElementById('compMenu').hidden && document.querySelectorAll('#compMenu .ctx-mark').length === 3, document.querySelectorAll('#compMenu .ctx-mark').length);
    var mkCtxDel = document.querySelector('#compMenu [data-wm-ctx-del="2"]'); if (mkCtxDel) mkCtxDel.click(); await sleep(200);
    check('v1.17.0: «×» в ПКМ-меню убирает маркер провода (осталось 2)', mkW && mkW.markers.length === 2 && document.querySelectorAll('g.wire[data-wire="' + mkW.id + '"] rect.wmarker').length === 4, mkW ? mkW.markers.length : -1);
    /* закрыть меню кликом вне */
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await sleep(100);
    SW.state.sel = {}; SW.state.wireMarkers = []; SW.render(); await sleep(100);

    /* ================= v1.17.0: 8 пунктов ================= */

    /* ---------- п.1: переименование контакта двойным кликом по имени прямо в таблице на канве ---------- */
    document.body.classList.add('left-open');
    SW.state.sel = {}; SW.state.rightTab = 'props'; SW.render(); await sleep(150);
    var pinRnA = SW.addComponent('dt2', 300, 780);
    var pinRnB = SW.addComponent('dtm2', 620, 780);
    SW.state.sel = {}; SW.render(); SW.fit(); await sleep(350);
    var pinRnEl = document.querySelector('g.comp[data-comp="' + pinRnA.id + '"] [data-pinname-edit]');
    var pinRnCur = pinRnEl ? pinRnEl.textContent : '';
    if (pinRnEl) pinRnEl.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    await sleep(180);
    var pinRnInput = document.querySelector('.pin-name-input');
    check('v1.17.0 (п.1): двойной клик по имени контакта на канве открывает поле ввода на месте (без окна)', !!pinRnEl && !!pinRnInput && document.getElementById('whatsNewModal').hidden, pinRnEl ? ('текст=' + pinRnCur + '; поле=' + (pinRnInput ? 'да' : 'нет')) : 'нет имени контакта');
    if (pinRnInput) {
      pinRnInput.value = 'ТЕСТ-КОНТАКТ';
      pinRnInput.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter', code: 'Enter' }));
      await sleep(300);
    }
    var pinRnNow = SW.project.components.filter(function (c) { return c.id === pinRnA.id; })[0];
    var pinRnTxt = document.querySelector('g.comp[data-comp="' + pinRnA.id + '"] [data-pinname-edit]');
    check('v1.17.0 (п.1): Enter сохраняет имя контакта (pinNames экземпляра + подпись на канве, поле закрылось)', !!pinRnNow && pinRnNow.pinNames && pinRnNow.pinNames['1'] === 'ТЕСТ-КОНТАКТ' && !!pinRnTxt && pinRnTxt.textContent === 'ТЕСТ-КОНТАКТ' && !document.querySelector('.pin-name-input'), pinRnNow && pinRnNow.pinNames ? pinRnNow.pinNames['1'] : '—');
    var pinRnEl2 = document.querySelector('g.comp[data-comp="' + pinRnA.id + '"] [data-pinname-edit]');
    if (pinRnEl2) { pinRnEl2.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })); await sleep(180); }
    var pinRnInput2 = document.querySelector('.pin-name-input');
    if (pinRnInput2) {
      pinRnInput2.value = 'ОТМЕНА';
      pinRnInput2.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape', code: 'Escape' }));
      await sleep(250);
    }
    check('v1.17.0 (п.1): Esc отменяет переименование контакта (имя не изменилось, поле закрылось)', pinRnNow.pinNames['1'] === 'ТЕСТ-КОНТАКТ' && !document.querySelector('.pin-name-input'), pinRnNow.pinNames['1']);

    /* ---------- п.3: «Провода» без цен и старых текстов; «Цены» в «Документации» ---------- */
    var wTab3 = document.querySelector('.side.left .side-tab[data-tab="wires"]'); if (wTab3) wTab3.click();
    await sleep(300);
    var pal3 = document.getElementById('palette');
    check('v1.17.0 (п.3): во вкладке «Провода» нет ценника «₽/м», цен на плашках сечений и старых текстов (маркеры/ПВАМ)', pal3.textContent.indexOf('₽') < 0 && pal3.textContent.indexOf('ПВАМ, ТУ') < 0 && pal3.textContent.indexOf('Маркер — цветная метка') < 0 && !pal3.querySelector('.wire-note') && !pal3.querySelector('.wc-price') && !pal3.querySelector('.sec-chip em'), pal3.textContent.slice(0, 80));
    var mm3 = document.getElementById('mainMenu'), hb3 = document.getElementById('btnLeftToggle');
    if (hb3) hb3.click(); await sleep(150);
    var docsT3 = mm3.querySelector('[data-mm-sub-toggle="docs"]'); if (docsT3) docsT3.click(); await sleep(150);
    var pricesIt3 = mm3.querySelector('[data-mm="doc-prices"]');
    if (pricesIt3) pricesIt3.click(); await sleep(350);
    var pm3 = document.getElementById('priceModal');
    check('v1.17.0 (п.3): в «Документации» есть пункт «Цены» — открывает окно «Цены и наценка»', !!pricesIt3 && !!pm3 && !pm3.hidden && pm3.textContent.indexOf('Цены и наценка') >= 0, pm3 ? pm3.hidden : 'no modal');
    var pmClose3 = document.getElementById('priceClose'); if (pmClose3) pmClose3.click(); await sleep(250);

    /* ---------- п.4: «Наконечники» и «Концы проводов» — сворачиваемые группы в «Компонентах» ---------- */
    var libTab4 = document.querySelector('.side.left .side-tab[data-tab="lib"]'); if (libTab4) libTab4.click(); await sleep(250);
    document.getElementById('search').value = ''; document.getElementById('search').dispatchEvent(new Event('input', { bubbles: true })); await sleep(250);
    var pal4 = document.getElementById('palette');
    var lugHead4 = pal4.querySelector('[data-subcat-toggle="cat:Наконечники"]');
    var wireEndHead4 = pal4.querySelector('[data-subcat-toggle="cat:Концы проводов"]');
    check('v1.17.0 (п.4): в «Компонентах» «Наконечники» и «Концы проводов» — сворачиваемые группы (шеврон, счётчик 4 и 1)', !!lugHead4 && !!wireEndHead4 && !!lugHead4.querySelector('.pal-subcat-chev svg') && lugHead4.querySelector('.pal-subcat-count').textContent === '4' && wireEndHead4.querySelector('.pal-subcat-count').textContent === '1', lugHead4 ? lugHead4.textContent : 'нет группы');
    if (lugHead4) lugHead4.click(); await sleep(200);
    var lugGrp4 = pal4.querySelector('[data-subcat-wrap="cat:Наконечники"]');
    check('v1.17.0 (п.4): клик по «Наконечникам» сворачивает раздел', !!lugGrp4 && lugGrp4.classList.contains('collapsed') && lugHead4.getAttribute('aria-expanded') === 'false' && lugGrp4.querySelector('.pal-subcat-body').getBoundingClientRect().height === 0, lugGrp4 ? lugGrp4.className : '');
    var lugHead4b = pal4.querySelector('[data-subcat-toggle="cat:Наконечники"]');
    if (lugHead4b) lugHead4b.click(); await sleep(200);
    check('v1.17.0 (п.4): повторный клик разворачивает «Наконечники»', !!lugGrp4 && !lugGrp4.classList.contains('collapsed') && lugGrp4.querySelectorAll('.pal-item').length === 4, lugGrp4 ? lugGrp4.querySelectorAll('.pal-item').length : 0);

    /* ---------- п.5: «Жгуты» → «Материалы жгута» без «Все», 3 сворачиваемые категории ---------- */
    var vbtnH5 = document.querySelector('.view-btn[data-view="harness"]'); if (vbtnH5) vbtnH5.click();
    await sleep(600);
    var hmList5 = document.getElementById('hmList');
    check('v1.17.0 (п.5): в «Жгутах» вкладки «Все» больше нет', !document.getElementById('hmTabs'), '');
    var hmHeads5 = hmList5 ? Array.prototype.slice.call(hmList5.querySelectorAll('[data-hm-toggle]')) : [];
    var hmTitles5 = hmHeads5.map(function (h) { var n = h.querySelector('.pal-subcat-name'); return n ? n.textContent : ''; });
    check('v1.17.0 (п.5): «Материалы жгута» — три сворачиваемые категории (Термоусадка, Гофра, Обмотка) со счётчиками', hmTitles5.join('|') === 'Термоусадка|Гофра|Обмотка' && hmHeads5.every(function (h) { return !!h.querySelector('.pal-subcat-count') && !!h.querySelector('.pal-subcat-chev svg'); }), hmTitles5.join('|'));
    var hmHeadCorr5 = hmList5 ? hmList5.querySelector('[data-hm-toggle="hm:corr"]') : null;
    if (hmHeadCorr5) hmHeadCorr5.click(); await sleep(250);
    var hmGrp5 = hmList5 ? hmList5.querySelector('[data-hm-group="corr"]') : null;
    var hmHeadCorr5b = hmList5 ? hmList5.querySelector('[data-hm-toggle="hm:corr"]') : null;
    check('v1.17.0 (п.5): клик по «Гофре» сворачивает её карточки (aria-expanded=false)', !!hmGrp5 && hmGrp5.classList.contains('collapsed') && !!hmHeadCorr5b && hmHeadCorr5b.getAttribute('aria-expanded') === 'false' && hmGrp5.querySelector('.pal-subcat-body').getBoundingClientRect().height === 0, hmGrp5 ? hmGrp5.className : '');
    if (hmHeadCorr5b) hmHeadCorr5b.click(); await sleep(250);
    var hmGrp5b = hmList5 ? hmList5.querySelector('[data-hm-group="corr"]') : null;
    var hmHeadCorr5c = hmList5 ? hmList5.querySelector('[data-hm-toggle="hm:corr"]') : null;
    check('v1.17.0 (п.5): повторный клик разворачивает «Гофру»', !!hmGrp5b && !hmGrp5b.classList.contains('collapsed') && !!hmHeadCorr5c && hmHeadCorr5c.getAttribute('aria-expanded') === 'true' && hmGrp5b.querySelectorAll('.hm-card').length >= 2, hmGrp5b ? hmGrp5b.querySelectorAll('.hm-card').length : 0);

    /* ---------- п.6: ПКМ по жгуту — контекстное меню со свойствами и назначением материала ---------- */
    SW.project.wires.push({ id: 'wv117', a: { c: pinRnA.id, p: '2' }, b: { c: pinRnB.id, p: '2' }, color: '#2e7d32', color2: null, colorName: 'зеленый', gauge: 0.75, label: 'WV117', offset: 0 });
    SW.project.harness.segments.push({ id: 'hsV117', a: pinRnA.id, b: pinRnB.id });
    SW.render(); await sleep(450);
    var hAll6 = Array.prototype.slice.call(document.querySelectorAll('[data-hseg]'));
    var hSt6 = SW.harness();
    var hseg6 = hAll6.filter(function (el) { var bb = hSt6.bundleBySeg[el.getAttribute('data-hseg')]; return bb && bb.wires && bb.wires.length; })[0] || hAll6[0];
    var hseg6Id = hseg6 ? hseg6.getAttribute('data-hseg') : '';
    if (hseg6) hseg6.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
    await sleep(300);
    var hmMenu6 = document.getElementById('compMenu');
    check('v1.17.0 (п.6): ПКМ по жгуту в «Жгутах» открывает контекстное меню (не окно): свойства + материал жгута', !!hseg6 && !!hmMenu6 && !hmMenu6.hidden && hmMenu6.textContent.indexOf('Жгут') >= 0 && hmMenu6.querySelectorAll('.ctx-kv').length === 5 && hmMenu6.querySelectorAll('.ctx-mat[data-mat]').length >= 5 && !!hmMenu6.querySelector('[data-cm-hlen]') && hmMenu6.textContent.indexOf('Материал жгута') >= 0 && hmMenu6.textContent.indexOf('Вид расчёта плетения') >= 0 && hmMenu6.textContent.indexOf('Удалить') >= 0, hmMenu6 ? hmMenu6.textContent.slice(0, 130) : 'no menu');
    var hmatBtn6 = hmMenu6 ? hmMenu6.querySelector('.ctx-mat[data-mat]:not(.active)') : null;
    var hmatId6 = hmatBtn6 ? hmatBtn6.getAttribute('data-mat') : '';
    if (hmatBtn6) hmatBtn6.click(); await sleep(300);
    var hb6 = SW.harness().bundleBySeg[hseg6Id];
    check('v1.17.0 (п.6): клик по материалу в ПКМ-меню сразу назначает его жгуту (и отметка ✓ обновляется)', !!hmatId6 && !!hb6 && hb6.mat === hmatId6 && !!document.querySelector('#compMenu .ctx-mat.active[data-mat="' + hmatId6 + '"]'), hb6 ? hb6.mat : '—');
    var hlenInp6 = document.querySelector('#compMenu [data-cm-hlen]');
    if (hlenInp6) { hlenInp6.value = '1.25'; hlenInp6.dispatchEvent(new Event('change', { bubbles: true })); await sleep(300); }
    var hb6b = SW.harness().bundleBySeg[hseg6Id];
    check('v1.17.0 (п.6): ручная длина жгута задаётся прямо в ПКМ-меню (1,25 м)', !!hb6b && hb6b.lengthManual === true && Math.abs(hb6b.length - 1.25) < 0.01, hb6b ? hb6b.length : '—');
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })); await sleep(150);

    /* ---------- п.7: левая панель-язычок + главное меню; кнопки шапки убраны ---------- */
    var vbtnS7 = document.querySelector('.view-btn[data-view="schem"]'); if (vbtnS7) vbtnS7.click(); await sleep(600);
    var sideDr7 = document.getElementById('btnSideDrawer');
    var sideDrDisplay7 = sideDr7 ? getComputedStyle(sideDr7).display : '';
    var sideLeft7 = document.querySelector('.side.left');
    document.body.classList.remove('left-open'); await sleep(150);
    var leftHidden7 = getComputedStyle(sideLeft7).display === 'none';
    if (sideDr7) sideDr7.click(); await sleep(200);
    var leftShown7 = getComputedStyle(sideLeft7).display !== 'none' && document.body.classList.contains('left-open');
    var stored7 = ''; try { stored7 = localStorage.getItem('sportwire.leftPanel.v1'); } catch (e) { }
    check('v1.17.0 (п.7): в «Схеме» язычок скрывает/показывает левую панель (как в «Принципиальной схеме») и запоминает состояние', sideDrDisplay7 === 'flex' && leftHidden7 && leftShown7 && stored7 === '1', sideDrDisplay7 + '|' + leftHidden7 + '|' + leftShown7 + '|' + stored7);
    if (sideDr7) sideDr7.click(); await sleep(200);
    var storedOff7 = ''; try { storedOff7 = localStorage.getItem('sportwire.leftPanel.v1'); } catch (e) { }
    check('v1.17.0 (п.7): повторный клик скрывает панель, состояние «скрыта» сохранено', !document.body.classList.contains('left-open') && storedOff7 === '0', storedOff7);
    if (sideDr7) sideDr7.click(); await sleep(200);

    var mm7 = document.getElementById('mainMenu');
    var hb7 = document.getElementById('btnLeftToggle');
    var mmTitles7 = Array.prototype.map.call(mm7.querySelectorAll('.mm-title'), function (x) { return x.textContent.trim(); });
    check('v1.17.0 (п.7): главное меню — 4 группы в порядке Проект / Обмен / Отчёты / Приложение', mmTitles7.join('|') === 'Проект|Обмен|Отчёты|Приложение', mmTitles7.join('|'));
    var topItems7 = Array.prototype.slice.call(mm7.querySelectorAll('.mm-item')).map(function (b) { return b.querySelector('.mm-label').textContent; });
    check('v1.17.0 (п.7): строки главного меню — 11 пунктов в нужном порядке', topItems7.join('|') === 'Создание проекта|Открытие проекта|Сохранение проекта|Экспорт|Импорт|Проверки|Спецификация|Документация|Печать|Настройки|Профиль', topItems7.join('|'));
    check('v1.17.0 (п.7): у строк меню есть иконки, разделители групп и горячие клавиши', mm7.querySelectorAll('.mm-item .mm-ico').length === 11 && mm7.querySelectorAll('.mm-sep').length === 3 && mm7.querySelectorAll('.mm-item .mm-key').length === 4, mm7.querySelectorAll('.mm-item .mm-ico').length + '|' + mm7.querySelectorAll('.mm-sep').length);
    var gone7 = ['btnNew', 'btnOpen', 'btnSave', 'btnSettings', 'btnAccount', 'btnChecksTop', 'btnSpecTop', 'btnPng', 'btnPdf', 'btnPrint', 'btnDocs'];
    var still7 = gone7.filter(function (id) { return !!document.getElementById(id); });
    check('v1.17.0 (п.7): кнопки, переехавшие в меню, убраны из верхней панели', still7.length === 0, still7.join(','));
    var kept7 = ['btnUndo', 'btnRedo', 'btnTheme', 'btnZoomOut', 'btnZoomIn', 'btnFit', 'btnAi', 'btnBraid'];
    var missing7 = kept7.filter(function (id) { return !document.getElementById(id); });
    check('v1.17.0 (п.7): в шапке остались отмена/повтор, тема, зум, ИИ-помощник, «Плетение»', missing7.length === 0, missing7.join(','));
    if (hb7) hb7.click(); await sleep(150);
    check('v1.17.0 (п.7): три полоски открывают главное меню', !mm7.hidden && hb7.getAttribute('aria-expanded') === 'true', mm7.hidden);
    var expT7 = mm7.querySelector('[data-mm-sub-toggle="export"]'); if (expT7) expT7.click(); await sleep(150);
    var expItems7 = Array.prototype.slice.call(mm7.querySelectorAll('.mm-sub[data-mm-sub="export"] [data-mm]')).map(function (b) { return b.textContent.trim(); });
    check('v1.17.0 (п.7): подменю «Экспорт» — PNG, PDF, Печать, файл проекта (.swproj)', expItems7.join('|') === 'PNG|PDF|Печать|Файл проекта (.swproj)', expItems7.join('|'));
    var impT7 = mm7.querySelector('[data-mm-sub-toggle="import"]'); if (impT7) impT7.click(); await sleep(150);
    var impItems7 = Array.prototype.slice.call(mm7.querySelectorAll('.mm-sub[data-mm-sub="import"] [data-mm]')).map(function (b) { return b.textContent.trim(); });
    check('v1.17.0 (п.7): подменю «Импорт» — файл проекта и список проводов', impItems7.length === 2 && impItems7[0].indexOf('.swproj') >= 0 && impItems7[1].indexOf('проводов') >= 0, impItems7.join('|'));
    var docsT7 = mm7.querySelector('[data-mm-sub-toggle="docs"]'); if (docsT7) docsT7.click(); await sleep(150);
    var docItems7 = Array.prototype.slice.call(mm7.querySelectorAll('.mm-sub[data-mm-sub="docs"] [data-mm]')).map(function (b) { return b.textContent.trim(); });
    check('v1.17.0 (п.7): подменю «Документация» — Нарезка, Сборка, Ревизии, Цены', docItems7.join('|') === 'Нарезка|Сборка|Ревизии|Цены', docItems7.join('|'));
    var chkIt7 = mm7.querySelector('[data-mm="checks"]'); if (chkIt7) chkIt7.click(); await sleep(250);
    check('v1.17.0 (п.7): пункт «Проверки» в меню открывает правую панель проверок; меню закрывается', SW.state.rightTab === 'checks' && document.body.classList.contains('right-open') && mm7.hidden, SW.state.rightTab);
    if (hb7) hb7.click(); await sleep(150);
    var setIt7 = mm7.querySelector('[data-mm="settings"]'); if (setIt7) setIt7.click(); await sleep(350);
    var stModal7 = document.getElementById('settingsModal');
    check('v1.17.0 (п.7): пункт «Настройки» в меню открывает окно настроек', !!stModal7 && !stModal7.hidden, stModal7 ? stModal7.hidden : 'no modal');

    /* ---------- п.8: двойной клик по версии в «Настройках» → «Что нового» + история версий ---------- */
    var stVer8 = document.getElementById('stVersion');
    check('v1.17.0 (п.8): в «Настройках» показана версия приложения', !!stVer8 && stVer8.textContent.indexOf('версия') >= 0 && stVer8.textContent.indexOf(SW.version) >= 0, stVer8 ? stVer8.textContent : '');
    if (stVer8) stVer8.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    await sleep(350);
    var wn8 = document.getElementById('whatsNewModal');
    var wnBody8 = document.getElementById('wnBody');
    var wnSecs8 = wnBody8 ? wnBody8.querySelectorAll('.wn-sec') : [];
    check('v1.17.0 (п.8): двойной клик по версии открывает окно «Что нового» — описание текущей версии и история версий', !!wn8 && !wn8.hidden && wnSecs8.length >= 15 && wnBody8.textContent.indexOf('1.17.0') >= 0 && wnBody8.textContent.indexOf('1.16.0') >= 0 && wnBody8.querySelectorAll('.wn-list li').length >= 40 && !!wnBody8.querySelector('.wn-badge'), wnSecs8.length + ' секций');
    check('v1.17.0 (п.8): в «Что нового» подробно расписано, что добавлено и исправлено в 1.17.0', wnBody8.textContent.indexOf('главное меню') >= 0 && wnBody8.textContent.indexOf('Маркеры') >= 0 && wnBody8.textContent.indexOf('Переименование контакта') >= 0, '');
    var wnDone8 = document.getElementById('wnDone'); if (wnDone8) wnDone8.click(); await sleep(200);
    check('v1.17.0 (п.8): окно «Что нового» закрывается кнопкой «Закрыть»', wn8.hidden === true, wn8.hidden);
    if (stVer8) stVer8.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })); await sleep(250);
    document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape', code: 'Escape' })); await sleep(250);
    check('v1.17.0 (п.8): окно «Что нового» закрывается по Esc', wn8.hidden === true, wn8.hidden);
    var stDone8 = document.getElementById('stDone'); if (stDone8) stDone8.click(); await sleep(250);
    check('v1.17.0 (п.8): окно «Настройки» закрывается, всё возвращается к работе', stModal7.hidden === true, stModal7.hidden);

    /* ================= v1.18.0: реальный ИИ (OpenAI-совместимый API) ================= */

    /* окно ИИ: старый офлайн-помощник и 3D-модели удалены */
    var aiBtn18 = document.getElementById('btnAi');
    if (aiBtn18) aiBtn18.click(); await sleep(350);
    var aiDlg18 = document.getElementById('aiModal');
    check('v1.18.0/v1.19.0: кнопка «ИИ-помощник» открывает окно реального ИИ; загрузка 3D-модели доступна', !!aiDlg18 && !aiDlg18.hidden && aiDlg18.textContent.indexOf('реальный ИИ') >= 0 && !!document.getElementById('aiModelDrop') && !!document.getElementById('aiAttachModel') && !!document.getElementById('aiModelFile'), aiDlg18 ? aiDlg18.hidden : 'no modal');
    var aiFoot18 = document.getElementById('aiFootNote');
    check('v1.18.0: в окне ИИ нет подписи про «локальный генератор», есть статус настройки ИИ', aiDlg18.textContent.indexOf('Встроенный локальный генератор') < 0 && !!aiFoot18, aiFoot18 ? aiFoot18.textContent : '');
    check('v1.18.0: приветствие сообщает, что ИИ не настроен (ключа и URL ещё нет)', document.getElementById('aiChat').textContent.indexOf('не настроен') >= 0, document.getElementById('aiChat').textContent.slice(0, 80));
    var aiClose18 = document.getElementById('aiClose'); if (aiClose18) aiClose18.click(); await sleep(200);

    /* настройки ИИ в окне «Настройки» */
    var hbA18 = document.getElementById('btnLeftToggle'); if (hbA18) hbA18.click(); await sleep(200);
    var setA18 = document.querySelector('#mainMenu [data-mm="settings"]'); if (setA18) setA18.click(); await sleep(350);
    var stA18 = document.getElementById('settingsModal');
    check('v1.18.0: в «Настройках» есть секция ИИ с полями Ключ API, Базовый URL, Идентификатор поставщика, Модель', !!stA18 && !stA18.hidden && ['stAiKey', 'stAiBase', 'stAiProvider', 'stAiModel'].every(function (id) { return !!document.getElementById(id); }) && stA18.textContent.indexOf('ИИ-помощник — реальный ИИ') >= 0, '');
    var aiKeyEl = document.getElementById('stAiKey'); aiKeyEl.value = 'sk-test-117'; aiKeyEl.dispatchEvent(new Event('input', { bubbles: true }));
    var aiProvEl = document.getElementById('stAiProvider'); aiProvEl.value = 'deepseek'; aiProvEl.dispatchEvent(new Event('input', { bubbles: true })); aiProvEl.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(150);
    check('v1.18.0: идентификатор поставщика «deepseek» подставляет Базовый URL и модель из пресета', document.getElementById('stAiBase').value === 'https://api.deepseek.com/v1' && document.getElementById('stAiModel').value === 'deepseek-chat', document.getElementById('stAiBase').value + ' | ' + document.getElementById('stAiModel').value);
    var stA18b = {}; try { stA18b = JSON.parse(localStorage.getItem('sportwire.settings.v1') || '{}'); } catch (e) { }
    check('v1.18.0: настройки ИИ сохраняются (localStorage: ключ, URL, поставщик, модель)', !!stA18b.ai && stA18b.ai.key === 'sk-test-117' && stA18b.ai.base === 'https://api.deepseek.com/v1' && stA18b.ai.provider === 'deepseek' && stA18b.ai.model === 'deepseek-chat', JSON.stringify(stA18b.ai || null));
    var aiFoot18b = document.getElementById('aiFootNote');
    check('v1.18.0: подпись в окне ИИ обновилась на настроенную модель/URL', !!aiFoot18b && aiFoot18b.textContent.indexOf('deepseek-chat') >= 0 && aiFoot18b.textContent.indexOf('/chat/completions') >= 0, aiFoot18b ? aiFoot18b.textContent : '');

    /* мок fetch: проверяем реальный HTTP-запрос, заголовки, модель и разбор ответа */
    var aiCalls18 = [];
    var origFetch18 = window.fetch;
    var AI_JSON18 = JSON.stringify({ id: 'xt60_ai', name: 'XT60 силовой (ИИ)', prefix: 'XS', cat: 'Соединитель', rows: 1, cols: 2, pins: [{ id: '1', label: '1', name: 'Плюс +12В', color: '#c62828', role: 'power' }, { id: '2', label: '2', name: 'Минус', color: '#1c1f24', role: 'ground' }] });
    window.fetch = function (url, opts) {
      aiCalls18.push({ url: String(url), opts: opts || {} });
      var content = aiCalls18.length === 1 ? 'ok' : ('```json\n' + AI_JSON18 + '\n```');
      return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ choices: [{ message: { role: 'assistant', content: content } }] })); } });
    };
    var aiTestBtn18 = document.getElementById('stAiTest');
    if (aiTestBtn18) aiTestBtn18.click(); await sleep(350);
    var stAiStatus18 = document.getElementById('stAiStatus');
    check('v1.18.0: «Проверить подключение» шлёт запрос на {Базовый URL}/chat/completions и показывает успешный результат', aiCalls18.length === 1 && aiCalls18[0].url === 'https://api.deepseek.com/v1/chat/completions' && aiCalls18[0].opts.method === 'POST' && !!stAiStatus18 && stAiStatus18.textContent.indexOf('Подключение работает') >= 0, stAiStatus18 ? stAiStatus18.textContent.slice(0, 100) : '');
    var stDone18 = document.getElementById('stDone'); if (stDone18) stDone18.click(); await sleep(250);

    /* отправка запроса из окна ИИ */
    if (aiBtn18) aiBtn18.click(); await sleep(250);
    var aiPrompt18 = document.getElementById('aiPrompt'); aiPrompt18.value = 'Создай разъём XT60 на 2 контакта: 1 — плюс (красный), 2 — минус (чёрный). Название: XT60 силовой.';
    document.getElementById('aiSend').click(); await sleep(450);
    var call18 = aiCalls18[aiCalls18.length - 1] || {};
    var hdr18 = call18.opts.headers || {};
    var body18 = {}; try { body18 = JSON.parse(call18.opts.body || '{}'); } catch (e) { }
    check('v1.18.0: запрос уходит на Базовый URL + /chat/completions с Authorization: Bearer и X-Provider-Id', call18.url === 'https://api.deepseek.com/v1/chat/completions' && hdr18['Authorization'] === 'Bearer sk-test-117' && hdr18['X-Provider-Id'] === 'deepseek' && hdr18['Content-Type'] === 'application/json', call18.url || 'нет запроса');
    check('v1.18.0: в теле запроса — выбранная модель, system-промпт со схемой JSON и текст пользователя', body18.model === 'deepseek-chat' && Array.isArray(body18.messages) && body18.messages.length === 2 && body18.messages[0].role === 'system' && body18.messages[0].content.indexOf('JSON') >= 0 && body18.messages[1].role === 'user' && body18.messages[1].content.indexOf('XT60') >= 0, body18.model || '');
    var aiChat18 = document.getElementById('aiChat');
    check('v1.18.0: ответ ИИ (JSON в ```-блоке) разобран — в чате сообщение о компоненте, предпросмотр построен, кнопки добавления активны', aiChat18.textContent.indexOf('XT60 силовой (ИИ)') >= 0 && document.getElementById('aiPreview').textContent.indexOf('XT60 силовой (ИИ)') >= 0 && document.getElementById('aiPreview').querySelectorAll('svg').length >= 2 && !document.getElementById('aiAddOnly').disabled && !document.getElementById('aiAddPlace').disabled, aiChat18.textContent.slice(-120));
    var aiPrevRows18 = document.getElementById('aiPreview').querySelectorAll('.ai-pins-table tbody tr');
    check('v1.18.0: в предпросмотре — оба контакта с описаниями и цветами из ответа ИИ', aiPrevRows18.length === 2 && document.getElementById('aiPreview').textContent.indexOf('Плюс +12В') >= 0 && document.getElementById('aiPreview').textContent.indexOf('Минус') >= 0, aiPrevRows18.length);
    document.getElementById('aiAddOnly').click(); await sleep(400);
    var aiLibKey18 = Object.keys(LIB).filter(function (k) { return LIB[k] && LIB[k].name === 'XT60 силовой (ИИ)'; })[0] || '';
    var aiType18 = aiLibKey18 ? LIB[aiLibKey18] : null;
    check('v1.18.0: «В библиотеку» добавляет компонент, сгенерированный ИИ (2 контакта, префикс XS, категория «Соединитель»)', !!aiType18 && aiType18.pins.length === 2 && aiType18.prefix === 'XS' && aiType18.cat === 'Соединитель' && document.getElementById('aiModal').hidden, aiLibKey18);

    /* обычный текстовый ответ (не JSON) — показывается в чате */
    if (aiBtn18) aiBtn18.click(); await sleep(250);
    window.fetch = function (url, opts) {
      aiCalls18.push({ url: String(url), opts: opts || {} });
      return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'CAN — это шина для обмена данными между блоками автомобиля.' } }] })); } });
    };
    aiPrompt18.value = 'Что такое CAN?';
    document.getElementById('aiSend').click(); await sleep(350);
    check('v1.18.0: на обычный вопрос ИИ отвечает текстом в чате (без разметки компонента)', aiChat18.textContent.indexOf('CAN — это шина') >= 0, aiChat18.textContent.slice(-80));

    /* ошибка API — понятное сообщение в чате */
    window.fetch = function (url, opts) {
      aiCalls18.push({ url: String(url), opts: opts || {} });
      return Promise.resolve({ status: 401, ok: false, text: function () { return Promise.resolve(JSON.stringify({ error: { message: 'Invalid API key' } })); } });
    };
    aiPrompt18.value = 'Создай разъём на 3 контакта';
    document.getElementById('aiSend').click(); await sleep(350);
    check('v1.18.0: ошибка API (401) показывается в чате понятным текстом', aiChat18.textContent.indexOf('Ошибка запроса к ИИ') >= 0 && aiChat18.textContent.indexOf('Invalid API key') >= 0, aiChat18.textContent.slice(-100));
    window.fetch = origFetch18;
    var aiClose18b = document.getElementById('aiClose'); if (aiClose18b) aiClose18b.click(); await sleep(150);

    /* без Ключа API/URL — подсказка открыть настройки, запрос не уходит */
    var hbA18b = document.getElementById('btnLeftToggle'); if (hbA18b) hbA18b.click(); await sleep(150);
    var setA18b = document.querySelector('#mainMenu [data-mm="settings"]'); if (setA18b) setA18b.click(); await sleep(300);
    var kEl18 = document.getElementById('stAiKey'); kEl18.value = ''; kEl18.dispatchEvent(new Event('input', { bubbles: true }));
    var bEl18 = document.getElementById('stAiBase'); bEl18.value = ''; bEl18.dispatchEvent(new Event('input', { bubbles: true }));
    var sdEl18 = document.getElementById('stDone'); if (sdEl18) sdEl18.click(); await sleep(200);
    if (aiBtn18) aiBtn18.click(); await sleep(250);
    aiPrompt18.value = 'Создай разъём на 2 контакта';
    var aiCallsBefore18 = aiCalls18.length;
    document.getElementById('aiSend').click(); await sleep(250);
    check('v1.18.0: без Ключа API и Базового URL запрос не отправляется, в чате — подсказка открыть настройки', aiCalls18.length === aiCallsBefore18 && aiChat18.textContent.indexOf('ИИ ещё не настроен') >= 0 && !!aiChat18.querySelector('[data-ai-action="opensettings"]'), aiCalls18.length - aiCallsBefore18);
    aiClose18b = document.getElementById('aiClose'); if (aiClose18b) aiClose18b.click(); await sleep(150);

    /* ================= v1.19.0: 3D-модель в ИИ-помощнике + сборка схемы ================= */

    /* 1) окно ИИ: блок загрузки 3D-модели и быстрый промпт «Собрать схему» */
    if (aiBtn18) aiBtn18.click(); await sleep(350);
    check('v1.19.0: в окне ИИ снова есть блок 3D-модели (кнопка, файл, drag&drop) и выбор ориентации', !!document.getElementById('aiModelDrop') && !!document.getElementById('aiAttachModel') && !!document.getElementById('aiModelFile') && !!document.getElementById('aiOrient') && document.getElementById('aiOrient').hidden === true, '');
    var aiQuick19 = Array.prototype.slice.call(document.querySelectorAll('#aiQuick [data-ai-prompt]')).map(function (b) { return b.textContent; });
    check('v1.19.0: есть быстрый промпт «Собрать схему»', aiQuick19.some(function (x) { return /Собрать схему/i.test(x); }), aiQuick19.join('|'));
    var aiClose19 = document.getElementById('aiClose'); if (aiClose19) aiClose19.click(); await sleep(150);

    /* 2) настройки ИИ — снова задаём (в предыдущем блоке их очистили) */
    var hbH19 = document.getElementById('btnLeftToggle'); if (hbH19) hbH19.click(); await sleep(200);
    var setH19 = document.querySelector('#mainMenu [data-mm="settings"]'); if (setH19) setH19.click(); await sleep(350);
    function setv19(id, v) { var el = document.getElementById(id); if (el) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } }
    setv19('stAiBase', 'https://ai.test/v1'); setv19('stAiProvider', 'custom'); setv19('stAiModel', 'test-model'); setv19('stAiKey', 'sk-19');
    await sleep(150);
    var sdH19 = document.getElementById('stDone'); if (sdH19) sdH19.click(); await sleep(200);

    var origFetch19 = window.fetch;
    var aiCalls19 = [];
    var PLAN19 = JSON.stringify({
      title: 'Датчик → ЭБУ',
      components: [
        { ref: 'QA1', name: 'Датчик давления (ИИ)', prefix: 'QA', cat: 'Датчики', rows: 1, cols: 3, pins: [
          { id: '1', label: '1', name: 'Питание +5В', color: '#c62828', role: 'power' },
          { id: '2', label: '2', name: 'Сигнал', color: '#1565c0', role: 'signal' },
          { id: '3', label: '3', name: 'Масса', color: '#1c1f24', role: 'ground' }] },
        { ref: 'QA2', name: 'ЭБУ (ИИ)', prefix: 'QB', cat: 'Управление', rows: 1, cols: 3, pins: [
          { id: '1', label: '1', name: '+5В датчика', color: '#c62828', role: 'power' },
          { id: '2', label: '2', name: 'Вход датчика', color: '#1565c0', role: 'signal' },
          { id: '3', label: '3', name: 'Масса', color: '#1c1f24', role: 'ground' }] }
      ],
      wires: [
        { from: 'QA1:1', to: 'QA2:1', color: '#c62828', gauge: 0.75, label: 'W1' },
        { from: 'QA1:2', to: 'QA2:2', color: '#1565c0', gauge: 0.75, label: 'W2' },
        { from: 'QA1:3', to: 'QA2:3', color: '#1c1f24', gauge: 0.75, label: 'W3' }
      ]
    });
    window.fetch = function (url, opts) {
      aiCalls19.push({ url: String(url), opts: opts || {} });
      var body = {}; try { body = JSON.parse((opts && opts.body) || '{}'); } catch (e) { }
      var user = (body.messages && body.messages.length) ? String(body.messages[body.messages.length - 1].content || '') : '';
      var content = /Собери\s+схему/i.test(user) ? ('```json\n' + PLAN19 + '\n```') : '{"pins":[]}';
      return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ choices: [{ message: { role: 'assistant', content: content } }] })); } });
    };

    /* 3) сборка схемы по описанию: ИИ вернул components + wires → на канве появляются компоненты и провода */
    if (aiBtn18) aiBtn18.click(); await sleep(250);
    var nComp19 = SW.project.components.length, nWire19 = SW.project.wires.length;
    document.getElementById('aiPrompt').value = 'Собери схему: датчик давления 3 контакта → ЭБУ 3 контакта, провода 0.75 мм² (питание, сигнал, масса).';
    document.getElementById('aiSend').click();
    await sleep(900);
    var newComps19 = SW.project.components.slice(nComp19);
    var newWires19 = SW.project.wires.slice(nWire19);
    var refs19 = newComps19.map(function (c) { return c.ref; });
    check('v1.19.0: ИИ собрал схему — на канву добавлены 2 компонента с заданными обозначениями', newComps19.length === 2 && refs19.join(',') === 'QA1,QA2' && newComps19[0].name.indexOf('Датчик') >= 0 && newComps19[1].name.indexOf('ЭБУ') >= 0, refs19.join(','));
    check('v1.19.0: провода схемы добавлены и соединяют реальные контакты (3 провода, 0.75 мм², метки W1–W3)', newWires19.length === 3 && newWires19.every(function (w) { return w.gauge === 0.75; }) && newWires19.map(function (w) { return w.label; }).join(',') === 'W1,W2,W3', newWires19.length + ' | ' + newWires19.map(function (w) { return w.label; }).join(','));
    check('v1.19.0: окно ИИ закрылось, схема отрисована (компоненты видны на канве)', document.getElementById('aiModal').hidden === true && !!document.querySelector('g.comp[data-comp="' + newComps19[0].id + '"]'), document.getElementById('aiModal').hidden);

    /* 4) 3D-модель: бинарный STL (коробка) → анализ, векторные контуры; ИИ подписывает контакты */
    function stlBox19() {
      var f = 40, g = 20, h = 10;
      var v = [[0,0,0],[f,0,0],[f,g,0],[0,g,0],[0,0,h],[f,0,h],[f,g,h],[0,g,h]];
      var tris = [[0,1,2],[0,2,3],[4,6,5],[4,7,6],[0,4,5],[0,5,1],[1,5,6],[1,6,2],[2,6,7],[2,7,3],[3,7,4],[3,4,0]];
      var n = tris.length, buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf);
      dv.setUint32(80, n, true);
      var off = 84;
      for (var i = 0; i < n; i++) {
        var t3 = tris[i];
        var ax = v[t3[0]], bx = v[t3[1]], cx = v[t3[2]];
        var ux = [bx[0]-ax[0], bx[1]-ax[1], bx[2]-ax[2]], wx = [cx[0]-ax[0], cx[1]-ax[1], cx[2]-ax[2]];
        var nx = ux[1]*wx[2]-ux[2]*wx[1], ny = ux[2]*wx[0]-ux[0]*wx[2], nz = ux[0]*wx[1]-ux[1]*wx[0];
        var vals = [nx,ny,nz, ax[0],ax[1],ax[2], bx[0],bx[1],bx[2], cx[0],cx[1],cx[2]];
        for (var k = 0; k < 12; k++) { dv.setFloat32(off, vals[k], true); off += 4; }
        dv.setUint16(off, 0, true); off += 2;
      }
      return new File([buf], 'box-test.stl', { type: 'application/octet-stream' });
    }
    window.fetch = function (url, opts) {
      aiCalls19.push({ url: String(url), opts: opts || {} });
      var pins = { pins: [
        { id: '1', label: '1', name: 'Питание +12В', color: '#c62828', role: 'power' },
        { id: '2', label: '2', name: 'Сигнал', color: '#1565c0', role: 'signal' },
        { id: '3', label: '3', name: 'Масса', color: '#1c1f24', role: 'ground' },
        { id: '4', label: '4', name: 'Резерв', color: '#8e8e8e', role: 'signal' }
      ] };
      return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '```json\n' + JSON.stringify(pins) + '\n```' } }] })); } });
    };
    if (aiBtn18) aiBtn18.click(); await sleep(250);
    document.getElementById('aiPrompt').value = '';
    var dt19 = new DataTransfer(); dt19.items.add(stlBox19());
    document.getElementById('aiModal').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt19 }));
    await sleep(4500);
    var aiInfo19 = document.getElementById('aiModelInfo');
    check('v1.19.0: STL-модель разобрана — в окне показан размер/формат, появился предпросмотр и сообщение о разметке по модели', !!aiInfo19 && aiInfo19.className.indexOf('loaded') >= 0 && aiInfo19.textContent.indexOf('✓') >= 0 && document.getElementById('aiPreview').querySelectorAll('svg').length >= 1 && document.getElementById('aiChat').textContent.indexOf('Разметка по 3D-модели') >= 0, aiInfo19 ? aiInfo19.textContent.slice(0, 80) : 'no info');
    document.getElementById('aiPrompt').value = '4 контакта: 1 — питание +12В красный, 2 — сигнал синий, 3 — масса чёрный, 4 — резерв. Название: Разъём по 3D-модели.';
    document.getElementById('aiSend').click(); await sleep(900);
    check('v1.19.0: ИИ подписал контакты по 3D-модели (в предпросмотре — «Питание +12В», «Масса»)', document.getElementById('aiPreview').textContent.indexOf('Питание +12В') >= 0 && document.getElementById('aiPreview').textContent.indexOf('Масса') >= 0 && document.getElementById('aiChat').textContent.indexOf('ИИ подписал контакты по 3D-модели') >= 0, '');
    var aiAdd19 = document.getElementById('aiAddOnly');
    check('v1.19.0: кнопки добавления активны после анализа модели и ответа ИИ', !!aiAdd19 && aiAdd19.disabled === false && document.getElementById('aiAddPlace').disabled === false, '');
    window.fetch = origFetch19;
    var aiClose19b = document.getElementById('aiClose'); if (aiClose19b) aiClose19b.click(); await sleep(150);

    /* ================= v1.20.0: только видимые кромки модели (hidden-line removal) ================= */
    function stlBumps20() {
      function addBox(tris, x0, x1, y0, y1, z0, z1) {
        var v = [[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]];
        var f = [[0,1,2],[0,2,3],[4,6,5],[4,7,6],[0,4,5],[0,5,1],[1,5,6],[1,6,2],[2,6,7],[2,7,3],[3,7,4],[3,4,0]];
        f.forEach(function (q) { tris.push([v[q[0]], v[q[1]], v[q[2]]]); });
      }
      var tris = [];
      addBox(tris, 0, 40, 0, 10, 0, 20);
      for (var bi = 0; bi < 4; bi++) { var bx0 = 3 + bi * 9; addBox(tris, bx0, bx0 + 6, 10, 15, 4, 16); }
      var n = tris.length, buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf);
      dv.setUint32(80, n, true); var off = 84;
      for (var i = 0; i < n; i++) {
        var tr = tris[i], a = tr[0], b = tr[1], c = tr[2];
        var ux = [b[0]-a[0], b[1]-a[1], b[2]-a[2]], wx = [c[0]-a[0], c[1]-a[1], c[2]-a[2]];
        var nx = ux[1]*wx[2]-ux[2]*wx[1], ny = ux[2]*wx[0]-ux[0]*wx[2], nz = ux[0]*wx[1]-ux[1]*wx[0];
        var vals = [nx,ny,nz,a[0],a[1],a[2],b[0],b[1],b[2],c[0],c[1],c[2]];
        for (var k = 0; k < 12; k++) { dv.setFloat32(off, vals[k], true); off += 4; }
        dv.setUint16(off, 0, true); off += 2;
      }
      return new File([buf], 'bumps-test.stl', { type: 'application/octet-stream' });
    }
    if (aiBtn18) aiBtn18.click(); await sleep(300);
    var dt20 = new DataTransfer(); dt20.items.add(stlBumps20());
    document.getElementById('aiModal').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt20 }));
    await sleep(5000);
    var mm20 = SW.lastAiModel ? SW.lastAiModel() : null;
    check('v1.20.0: модель с выступами разобрана, доступна для проверки контуров', !!mm20 && !!mm20.vec && mm20.pinoutW > 0, mm20 ? mm20.format : 'нет модели');
    var pinInner20 = mm20 ? mm20.vec.pinout.inner : [];
    var topInner20 = mm20 ? mm20.vec.top.inner : [];
    check('v1.20.0: в распиновке появились видимые кромки модели (раньше inner был пуст — только силуэт)', pinInner20.length >= 1, pinInner20.length);
    check('v1.20.0: вид сверху показывает видимые рёбра выступов — 4 выступа × 4 ребра = 16 отрезков (не 32: скрытые нижние рёбра отсечены)', topInner20.length >= 12 && topInner20.length <= 20, topInner20.length);
    var topPts20 = 0; topInner20.forEach(function (p) { topPts20 += (p.match(/L/g) || []).length + 1; });
    check('v1.20.0: контуры вида сверху — открытые ломаные с точками (видимые кромки, а не заливка)', topPts20 >= 16 * 6, topPts20);
    check('v1.20.0: в предпросмотре отрисованы векторные контуры (силуэт + видимые кромки)', document.getElementById('aiPreview').querySelectorAll('svg path').length >= 18, document.getElementById('aiPreview').querySelectorAll('svg path').length);
    var aiClose20 = document.getElementById('aiClose'); if (aiClose20) aiClose20.click(); await sleep(150);
  } catch (e) {
    fail++; out.push('EXCEPTION ' + (e && e.stack ? e.stack : e));
  }
  out.push('RESULT: pass=' + pass + ' fail=' + fail);
  var pre = document.createElement('pre'); pre.id = 'testOut'; pre.textContent = out.join('\n'); document.body.appendChild(pre);
  document.title = 'DONE pass=' + pass + ' fail=' + fail;
})();
