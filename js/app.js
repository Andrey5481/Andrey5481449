/* SportWire Studio — редактор схем электропроводок */

(function () {
  'use strict';

  /* Версия приложения. Должна совпадать с тегом релиза на GitHub (vX.Y.Z).
     Это единственный источник версии: build.ps1 и заголовок окна читают её отсюда. */
  var APP_VERSION = '1.18.1';

  var SVGNS = 'http://www.w3.org/2000/svg';
  var KEY = 'sportwire.autosave.v1';
  var PROJECTS_KEY = 'sportwire.projects.v1';
  var CUR_ID_KEY = 'sportwire.currentProjectId.v1';
  var ACCOUNTS_KEY = 'sportwire.accounts.v1';
  var ACCOUNT_SESSION_KEY = 'sportwire.accountSession.v1';
  var GRID = 20;
  var GRID_VERSION = 2;
  var FACE_TOP = 40, FACE_ROW_H = 40, FACE_GRP_H = 40, FACE_BOTTOM = 0;
  var FACE_PIN_INSET = 0;
  var FACE_HEADER_X = 18, FACE_NUM_X = 18, FACE_NAME_X = 52, FACE_PAD_RIGHT = 16, FACE_RX = 14;
  var ROUTE_STUB = GRID;
  var P_SHEET_W = 1188, P_SHEET_H = 840;
  var P_FRAME = 16, P_HEADER_LINE = 56, P_DRAW_TOP = 80;
  var P_PINOUT_H = 180, P_PINOUT_TOP = P_SHEET_H - P_FRAME - P_PINOUT_H;
  var P_BLOCK_MIN_W = 80, P_BLOCK_MIN_H = 60;

  function $(s) { return document.querySelector(s); }
  function esc(t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function snap(v) { return Math.round(v / GRID) * GRID; }
  function uid(p) { var r = Math.random().toString(36).slice(2, 8); return (p || 'c') + r + (Date.now() % 10000).toString(36); }
  function round1(n) { return Math.round(n * 10) / 10; }
  var focusCtx = { mode: null, selWire: null, selComp: null, wireIds: {}, pinKeys: {}, compIds: {} };
  function emptyFocusCtx() {
    return { mode: null, selWire: null, selComp: null, wireIds: {}, pinKeys: {}, compIds: {} };
  }
  function computeFocusCtx() {
    var keys = Object.keys(state.sel || {}).filter(function (k) { return !!state.sel[k]; });
    var out = emptyFocusCtx();
    if (keys.length !== 1) return out;
    var wsel = wireById(keys[0]), csel = compById(keys[0]);
    if (wsel) { out.mode = 'wire'; out.selWire = wsel.id; }
    else if (csel) { out.mode = 'comp'; out.selComp = csel.id; out.compIds[csel.id] = true; }
    else return out;
    var queue = [], seenW = {};
    function addWire(id) {
      if (!id || seenW[id] || !wireById(id)) return;
      seenW[id] = true; out.wireIds[id] = true; queue.push(id);
    }
    if (out.mode === 'wire') addWire(wsel.id);
    else {
      project.wires.forEach(function (w) {
        if ((w.a && w.a.c === csel.id) || (w.b && w.b.c === csel.id)) addWire(w.id);
      });
    }
    while (queue.length) {
      var wid = queue.shift(), w = wireById(wid);
      if (!w) continue;
      ['a', 'b'].forEach(function (side) {
        var ep = w[side];
        if (!ep) return;
        if (ep.c && ep.p) {
          out.pinKeys[ep.c + ':' + ep.p] = true;
          project.wires.forEach(function (ow) {
            if (seenW[ow.id]) return;
            if ((ow.a && ow.a.c === ep.c && ow.a.p === ep.p) || (ow.b && ow.b.c === ep.c && ow.b.p === ep.p)) addWire(ow.id);
          });
        }
        if (ep.w) addWire(ep.w);
      });
      project.wires.forEach(function (ow) {
        if (seenW[ow.id]) return;
        if ((ow.a && ow.a.w === wid) || (ow.b && ow.b.w === wid)) addWire(ow.id);
      });
    }
    return out;
  }
  function compHasKeptPin(cid) {
    if (!focusCtx || !focusCtx.pinKeys) return false;
    var pre = cid + ':';
    for (var k in focusCtx.pinKeys) if (focusCtx.pinKeys[k] && k.indexOf(pre) === 0) return true;
    return false;
  }
  function pinFocusKeep(cid, pid) {
    if (!focusCtx || !focusCtx.mode) return false;
    return !!focusCtx.pinKeys[cid + ':' + pid];
  }
  function compFocusClass(c, sel, inPrint) {
    var cls = sel ? ' selected' : '';
    if (!inPrint && focusCtx && focusCtx.mode) {
      if (focusCtx.mode === 'comp' && focusCtx.selComp === c.id) cls += ' is-focus';
      else if (compHasKeptPin(c.id)) cls += ' is-linked';
      else cls += ' is-dim';
    }
    return cls;
  }
  function wireFocusClass(w, sel) {
    if (!focusCtx || !focusCtx.mode || sel) return '';
    return focusCtx.wireIds[w.id] ? ' is-related' : ' is-dim';
  }

  /* ===================== state ===================== */
  var project = newProject();
  var hostProject = null;
  var currentProjectId = null;
  var projectDirty = false;
  var accounts = [];
  var currentAccount = null;
  var state = {
    tool: 'select',
    mouseMode: 'select', /* v1.10.0: 'select' (V) — выбор/перемещение; 'wire' (W) — подключение проводов */
    viewMode: 'schem',
    zoom: 1,
    pan: { x: 80, y: 80 },
    view3d: { yaw: 0.66, elev: 0.56, tx: 0, ty: 0, tz: 0 },
    sel: {},
    hStack: [],
    hIndex: -1,
    hPinoutId: null,
    wireDraft: null,
    bendDraft: null,
    wireColor: '#c62828',
    wireColor2: null,
    wireColorName: 'красный',
    wireGauge: 1.5,
    wireMarkers: [],
    wireMarkerPick: '#f9a825',
    wireMarkerOffset: 20,
    ctxMarkerPick: '#f9a825',
    drag: null,
    lugRot: null,
    hover: null,
    snapshotMode: true,
    rightTab: 'props',
    ptDrag: null,
    pageRenaming: null,
    principalDraft: null,
    principalHoverEdge: null,
    principalBreakHover: null,
    principalLinkHover: null,
    principalBendDraft: null,
    harnessClickCandidate: null,
    harnessMatTab: 'all',
    harnessMatOpen: null,
    hPinoutOff: null,
    hBendDraft: null
  };

  /* ===================== настройки приложения ===================== */
  var SETTINGS_KEY = 'sportwire.settings.v1';
  var DEFAULT_SETTINGS = { showGrid: true, showWirePaths: false, principalColoredWires: true, autosave: true, theme: 'dark', wireGauge: 1.5, wireColor: 'красный', wireStripe: '', wireMarkers: [] };
  function loadAppSettings() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null'); } catch (e) { raw = null; }
    var o = (raw && typeof raw === 'object') ? raw : {};
    var out = {
      showGrid: o.showGrid !== false,
      showWirePaths: o.showWirePaths === true,
      principalColoredWires: o.principalColoredWires !== false,
      autosave: o.autosave !== false,
      theme: o.theme === 'light' ? 'light' : 'dark',
      wireGauge: DEFAULT_SETTINGS.wireGauge,
      wireColor: DEFAULT_SETTINGS.wireColor,
      wireStripe: '',
      wireMarkers: []
    };
    var g = Number(o.wireGauge);
    if (isFinite(g) && typeof wireSection === 'function' && wireSection(g)) out.wireGauge = g;
    if (typeof WIRE_BASE !== 'undefined') {
      if (o.wireColor && WIRE_BASE[o.wireColor]) out.wireColor = o.wireColor;
      if (o.wireStripe && WIRE_BASE[o.wireStripe]) out.wireStripe = o.wireStripe;
    }
    var oai = (o.ai && typeof o.ai === 'object') ? o.ai : {};
    out.ai = {
      key: typeof oai.key === 'string' ? oai.key : '',
      base: typeof oai.base === 'string' ? oai.base : '',
      provider: typeof oai.provider === 'string' ? oai.provider : '',
      model: typeof oai.model === 'string' ? oai.model : ''
    };
    if (Array.isArray(o.wireMarkers)) {
      out.wireMarkers = o.wireMarkers.filter(function (m) { return m && typeof m.color === 'string' && isFinite(Number(m.offset)); })
        .slice(0, 16).map(function (m) { return { color: m.color, offset: Math.max(0, Math.min(500, Number(m.offset) || 0)) }; });
    }
    return out;
  }
  var appSettings = loadAppSettings();
  function saveAppSettings() {
    if (!appSettings) return;
    var bn = (typeof baseNameOf === 'function') ? baseNameOf(state.wireColor) : '';
    if (bn) appSettings.wireColor = bn;
    appSettings.wireStripe = state.wireColor2 ? ((typeof baseNameOf === 'function' && baseNameOf(state.wireColor2)) || '') : '';
    if (state.wireGauge != null) appSettings.wireGauge = state.wireGauge;
    appSettings.wireMarkers = cloneWireMarkers(state.wireMarkers);
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(appSettings)); } catch (e) { }
  }
  function applyTheme() {
    var light = appSettings && appSettings.theme === 'light';
    if (light) document.documentElement.setAttribute('data-theme', 'light');
    else document.documentElement.removeAttribute('data-theme');
    var bt = document.getElementById('btnTheme');
    if (bt) bt.title = light ? 'Включить тёмную тему' : 'Включить светлую тему';
  }
  function setTheme(theme) {
    appSettings.theme = theme === 'light' ? 'light' : 'dark';
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(appSettings)); } catch (e) { }
    applyTheme();
    if (typeof syncSettingsModal === 'function') syncSettingsModal();
  }
  function applySettingsToRuntime() {
    applyTheme();
    state.showWirePaths = !!appSettings.showWirePaths;
    state.principalColoredWires = appSettings.principalColoredWires !== false;
    state.wireGauge = appSettings.wireGauge;
    if (typeof WIRE_BASE !== 'undefined' && WIRE_BASE[appSettings.wireColor]) state.wireColor = WIRE_BASE[appSettings.wireColor];
    state.wireColor2 = (appSettings.wireStripe && typeof WIRE_BASE !== 'undefined' && WIRE_BASE[appSettings.wireStripe]) ? WIRE_BASE[appSettings.wireStripe] : null;
    var bn = (typeof baseNameOf === 'function' && baseNameOf(state.wireColor)) || appSettings.wireColor;
    var sn = state.wireColor2 ? ((typeof baseNameOf === 'function' && baseNameOf(state.wireColor2)) || null) : null;
    state.wireColorName = (typeof comboName === 'function') ? comboName(bn, sn) : bn;
    state.wireMarkers = cloneWireMarkers(appSettings.wireMarkers || []);
    var gr = document.getElementById('gridRect');
    if (gr) gr.style.display = appSettings.showGrid ? '' : 'none';
    var bp = document.getElementById('btnPaths');
    if (bp) bp.classList.toggle('active', !!state.showWirePaths);
  }
  applySettingsToRuntime();

  function newProject() {
    var np = {
      v: 1,
      title: 'Новый проект',
      car: '',
      author: '',
      date: new Date().toISOString().slice(0, 10),
      notes: '',
      snap: true,
      gridV: GRID_VERSION,
      scale: 5,
      margin: 15,
      minOrder: 5,
      harness: { bg: null, bgX: 0, bgY: 0, bgW: 1200, bgH: 800, bgOpacity: 0.5, showBg: true, nodes: [], segments: [], pos: {} },
      components: [],
      wires: [],
      view: null,
      principal: { activeId: null, pages: [] }
    };
    ensurePrincipal(np);
    return np;
  }
  function makePrincipalPage(root, name) {
    return {
      id: uid('pg'),
      name: name || 'Лист 1',
      title: name || 'Лист 1',
      v: 1,
      layoutV: 2,
      snap: root && root.snap === false ? false : true,
      gridV: GRID_VERSION,
      scale: root && root.scale != null ? root.scale : 5,
      margin: root && root.margin != null ? root.margin : 15,
      minOrder: root && root.minOrder != null ? root.minOrder : 5,
      components: [],
      links: [],
      breaks: [],
      splices: [],
      wires: [],
      view: null
    };
  }
  function principalDefaultBlockSize(type) {
    var def = (typeof LIB !== 'undefined' && LIB[type]) || {};
    if (type === 'pdm30' || type === 'fury') return { w: 280, h: 140 };
    if (def.face || def.grid || def.series) return { w: 240, h: 110 };
    return { w: 200, h: 90 };
  }
  function principalEnsureCompSize(c) {
    if (!c) return;
    var d = principalDefaultBlockSize(c.type);
    if (!(c.bw > 0)) c.bw = d.w;
    if (!(c.bh > 0)) c.bh = d.h;
    c.bw = Math.max(P_BLOCK_MIN_W, snap(c.bw));
    c.bh = Math.max(P_BLOCK_MIN_H, snap(c.bh));
    if (typeof c.x !== 'number' || !isFinite(c.x)) c.x = 80;
    if (typeof c.y !== 'number' || !isFinite(c.y)) c.y = 80;
  }
  function ensurePrincipal(root) {
    if (!root) return null;
    if (!root.principal || typeof root.principal !== 'object') root.principal = { activeId: null, activeAssemblyId: null, assemblies: [], pages: [], junctions: [] };
    var pr = root.principal;
    if (!Array.isArray(pr.pages)) pr.pages = [];
    if (!Array.isArray(pr.junctions)) pr.junctions = [];
    if (!Array.isArray(pr.assemblies)) pr.assemblies = [];
    pr.junctions = pr.junctions.filter(function (j) { return j && j.id && j.code; });
    pr.pages = pr.pages.filter(function (p) { return p && typeof p === 'object' && Array.isArray(p.components); });
    pr.assemblies = pr.assemblies.filter(function (a) { return a && typeof a === 'object'; });
    var seenAsm = {};
    pr.assemblies.forEach(function (a, i) {
      if (!a.id || seenAsm[a.id]) a.id = uid('asm');
      seenAsm[a.id] = true;
      if (!a.name) a.name = 'Сборка ' + (i + 1);
    });
    if (!pr.assemblies.length) pr.assemblies.push({ id: uid('asm'), name: 'Сборка 1' });
    var asmIds = {};
    pr.assemblies.forEach(function (a) { asmIds[a.id] = true; });
    pr.pages.forEach(function (p) {
      if (!p.assemblyId || !asmIds[p.assemblyId]) p.assemblyId = pr.assemblies[0].id;
    });
    var orderedPages = [];
    pr.assemblies.forEach(function (a) {
      pr.pages.forEach(function (p) { if (p.assemblyId === a.id) orderedPages.push(p); });
    });
    pr.pages = orderedPages;
    pr.pages.forEach(function (p, i) {
      if (!p.id) p.id = uid('pg');
      if (!p.name) p.name = 'Лист ' + (i + 1);
      p.title = p.name;
      if (!Array.isArray(p.wires)) p.wires = [];
      if (!Array.isArray(p.links)) p.links = [];
      if (!Array.isArray(p.breaks)) p.breaks = [];
      if (!Array.isArray(p.splices)) p.splices = [];
      p.v = 1;
      if (p.gridV == null) p.gridV = GRID_VERSION;
      if (p.snap == null) p.snap = root.snap !== false;
      if (p.layoutV !== 2) {
        p.layoutV = 2;
        p.view = null;
        p.wires = [];
        p.links = [];
        p.components.forEach(function (c) { delete c.bw; delete c.bh; });
        p.components.forEach(function (c) { principalEnsureCompSize(c); });
        if (typeof principalAutoPlacePage === 'function') principalAutoPlacePage(p);
      } else {
        p.components.forEach(function (c) { principalEnsureCompSize(c); });
      }
      var ids = {};
      p.components.forEach(function (c) { ids[c.id] = true; });
      var brkIds = {};
      (p.breaks || []).forEach(function (b) { if (b && b.id) brkIds[b.id] = true; });
      var linkIds = {};
      (p.links || []).forEach(function (l) { if (l && l.id) linkIds[l.id] = true; });
      p.splices = p.splices.filter(function (sp) {
        return sp && sp.id && sp.linkId && linkIds[sp.linkId];
      });
      var spIds = {};
      p.splices.forEach(function (sp) { if (sp && sp.id) spIds[sp.id] = true; });
      function principalEpOk(ep) {
        if (!ep) return false;
        if (ep.free) return isFinite(Number(ep.free.x)) && isFinite(Number(ep.free.y));
        if (ep.brk) return !!brkIds[ep.brk];
        if (ep.sp) return !!spIds[ep.sp];
        return !!ep.edge && !!ids[ep.c];
      }
      p.links = p.links.filter(function (l) {
        if (!(l && l.id && l.a && l.b)) return false;
        if (!principalEpOk(l.a) || !principalEpOk(l.b)) return false;
        if (l.a.brk && l.b.brk) return false;
        return true;
      });
      var linkIdsAfter = {};
      p.links.forEach(function (l) { linkIdsAfter[l.id] = true; });
      p.splices = p.splices.filter(function (sp) { return linkIdsAfter[sp.linkId]; });
      var spIdsAfter = {};
      p.splices.forEach(function (sp) { spIdsAfter[sp.id] = true; });
      p.links = p.links.filter(function (l) {
        return !((l.a.sp && !spIdsAfter[l.a.sp]) || (l.b.sp && !spIdsAfter[l.b.sp]));
      });
    });
    if (!pr.pages.length) {
      var firstPg = makePrincipalPage(root, 'Лист 1');
      firstPg.assemblyId = pr.assemblies[0].id;
      pr.pages.push(firstPg);
    }
    if (!pr.activeId || !pr.pages.some(function (p) { return p.id === pr.activeId; })) pr.activeId = pr.pages[0].id;
    if (!pr.activeAssemblyId || !asmIds[pr.activeAssemblyId]) {
      var activePg = null;
      for (var api = 0; api < pr.pages.length; api++) if (pr.pages[api].id === pr.activeId) { activePg = pr.pages[api]; break; }
      pr.activeAssemblyId = (activePg && activePg.assemblyId) || pr.assemblies[0].id;
    }
    return pr;
  }
  function principalPageById(root, id) {
    var pr = ensurePrincipal(root);
    if (!pr || !id) return null;
    for (var i = 0; i < pr.pages.length; i++) if (pr.pages[i].id === id) return pr.pages[i];
    return null;
  }
  function principalActivePage(root) {
    var pr = ensurePrincipal(root);
    if (!pr) return null;
    return principalPageById(root, pr.activeId) || pr.pages[0];
  }
  function editingPrincipalPage() {
    return !!(hostProject && state.viewMode === 'principal' && hostProject.principal && Array.isArray(hostProject.principal.pages) && hostProject.principal.pages.indexOf(project) >= 0);
  }
  function canonicalProject() {
    return editingPrincipalPage() ? hostProject : project;
  }
  function rootHasAnyContent(root) {
    if (!root) return false;
    if ((root.components && root.components.length) || (root.wires && root.wires.length)) return true;
    if (root.principal && Array.isArray(root.principal.pages)) {
      return root.principal.pages.some(function (p) { return (p.components && p.components.length) || (p.links && p.links.length) || (p.wires && p.wires.length); });
    }
    return false;
  }
  function syncPrincipalPageMeta() {
    if (!editingPrincipalPage()) return;
    project.title = project.name || project.title || 'Лист';
    project.snap = hostProject.snap !== false;
    project.gridV = GRID_VERSION;
    project.scale = hostProject.scale == null ? 5 : hostProject.scale;
    project.margin = hostProject.margin == null ? 15 : hostProject.margin;
    project.minOrder = hostProject.minOrder == null ? 5 : hostProject.minOrder;
    project.author = hostProject.author || '';
    project.car = hostProject.car || '';
  }
  function savePrincipalView() {
    if (!editingPrincipalPage()) return;
    project.view = { zoom: state.zoom, pan: { x: state.pan.x, y: state.pan.y } };
  }
  function enterPrincipalContext() {
    if (!hostProject) {
      hostProject = project;
      ensurePrincipal(hostProject);
      project = principalActivePage(hostProject);
    }
    syncPrincipalPageMeta();
  }
  function leavePrincipalContext() {
    if (!hostProject) return;
    savePrincipalView();
    project = hostProject;
    hostProject = null;
  }
  function projName() {
    var t = (canonicalProject().title || 'schema').trim();
    return t.replace(/[\\/:*?"<>|]+/g, '_') || 'schema';
  }

  /* ===================== geometry ===================== */
  function compById(id) {
    for (var i = 0; i < project.components.length; i++) if (project.components[i].id === id) return project.components[i];
    return null;
  }
  function wireById(id) {
    for (var i = 0; i < project.wires.length; i++) if (project.wires[i].id === id) return project.wires[i];
    return null;
  }
  function findPin(c, pid) {
    if (!c) return null;
    var def = LIB[c.type];
    for (var i = 0; i < def.pins.length; i++) if (def.pins[i].id === pid) return def.pins[i];
    return null;
  }
  function pinPos(c, pid) {
    var def = LIB[c.type], p = findPin(c, pid);
    if (def.face) {
      var t = pinTermPos(c, p);
      return { x: c.x + t.x, y: c.y + t.y };
    }
    if (def.panel) {
      var idx = def.pins.indexOf(p);
      var sd = (c.pinSides && c.pinSides[p.id]) || 'R';
      return { x: c.x + (sd === 'L' ? 0 : def.w), y: c.y + panelPinY(idx) };
    }
    var cx = def.w / 2, cy = def.h / 2;
    var rad = (c.rot || 0) * Math.PI / 180;
    var dx = p.x - cx, dy = p.y - cy;
    var rx = dx * Math.cos(rad) - dy * Math.sin(rad);
    var ry = dx * Math.sin(rad) + dy * Math.cos(rad);
    return { x: c.x + cx + rx, y: c.y + cy + ry };
  }
  function pinDir(c, pid) {
    var def = LIB[c.type], p = findPin(c, pid);
    if (def.face) {
      if (p.tx != null) return { x: p.tx >= def.w / 2 ? 1 : -1, y: 0 };
      return p.dir;
    }
    if (def.panel) {
      var sd = (c.pinSides && c.pinSides[p.id]) || 'R';
      return { x: sd === 'L' ? -1 : 1, y: 0 };
    }
    var rad = (c.rot || 0) * Math.PI / 180;
    return { x: p.dir.x * Math.cos(rad) - p.dir.y * Math.sin(rad), y: p.dir.x * Math.sin(rad) + p.dir.y * Math.cos(rad) };
  }
  function connAt(compId, pinId) {
    var out = [];
    for (var i = 0; i < project.wires.length; i++) {
      var w = project.wires[i];
      if ((w.a.c === compId && w.a.p === pinId) || (w.b.c === compId && w.b.p === pinId)) out.push(w);
    }
    return out;
  }

  /* ===================== pin name inheritance ===================== */
  function pinDisplayName(c, pid) {
    if (!c) return '';
    var p = findPin(c, pid);
    var raw = c.pinNames && c.pinNames[pid];
    if (raw != null && String(raw).trim() !== '') return String(raw);
    if (p && p.name && String(p.name).trim() !== '') return String(p.name);
    return '';
  }
  function pinRootOf(c, pid) {
    var curC = c, curP = pid, guard = 0;
    while (curC && guard++ < 32) {
      var fromKey = curC.pinNameFrom && curC.pinNameFrom[curP];
      if (!fromKey) break;
      var str = String(fromKey);
      var idx = str.lastIndexOf(':');
      if (idx <= 0) break;
      var nc = compById(str.slice(0, idx)), np = str.slice(idx + 1);
      if (!nc || !findPin(nc, np)) break;
      if (nc.id === curC.id && np === curP) break;
      curC = nc; curP = np;
    }
    return { c: curC, p: curP };
  }
  function wireNet(seedIds) {
    var seenW = {}, seenP = {}, pins = [], wires = [], queue = [];
    (seedIds || []).forEach(function (id) { if (id) queue.push(id); });
    function visit(id) {
      if (!id || seenW[id]) return;
      var w = wireById(id);
      if (!w) { seenW[id] = true; return; }
      seenW[id] = true;
      wires.push(id);
      var eps = [w.a, w.b];
      for (var i = 0; i < eps.length; i++) {
        var ep = eps[i];
        if (!ep) continue;
        if (ep.c) {
          var cc = compById(ep.c);
          if (!cc || !findPin(cc, ep.p)) continue;
          var k = pinKey(ep.c, ep.p);
          if (!seenP[k]) { seenP[k] = true; pins.push({ c: ep.c, p: ep.p }); }
        } else if (ep.w) queue.push(ep.w);
      }
      for (var j = 0; j < project.wires.length; j++) {
        var ow = project.wires[j];
        if (!ow || seenW[ow.id]) continue;
        if ((ow.a && ow.a.w === id) || (ow.b && ow.b.w === id)) queue.push(ow.id);
      }
    }
    while (queue.length) visit(queue.shift());
    return { pins: pins, wires: wires };
  }
  function inheritPinName(targetC, targetPid, sourceC, sourcePid) {
    if (!targetC || !sourceC) return false;
    if (targetC.id === sourceC.id && targetPid === sourcePid) return false;
    if (pinDisplayName(targetC, targetPid)) return false;
    var nm = pinDisplayName(sourceC, sourcePid);
    if (!nm) return false;
    var root = pinRootOf(sourceC, sourcePid);
    if (!targetC.pinNames) targetC.pinNames = {};
    targetC.pinNames[targetPid] = nm;
    if (!targetC.pinNameFrom) targetC.pinNameFrom = {};
    targetC.pinNameFrom[targetPid] = pinKey(root.c.id, root.p);
    return true;
  }
  function linkedPinTargets(sourceKey) {
    var out = [];
    for (var i = 0; i < project.components.length; i++) {
      var c = project.components[i];
      if (!c.pinNameFrom) continue;
      for (var pid in c.pinNameFrom) {
        if (Object.prototype.hasOwnProperty.call(c.pinNameFrom, pid) && c.pinNameFrom[pid] === sourceKey) out.push({ c: c, p: pid });
      }
    }
    return out;
  }
  function setPinNameManual(c, pid, value) {
    if (!c) return 0;
    if (!c.pinNames) c.pinNames = {};
    c.pinNames[pid] = value;
    if (c.pinNameFrom && c.pinNameFrom[pid]) {
      delete c.pinNameFrom[pid];
      var left = false;
      for (var k in c.pinNameFrom) if (Object.prototype.hasOwnProperty.call(c.pinNameFrom, k)) { left = true; break; }
      if (!left) delete c.pinNameFrom;
    }
    var eff = pinDisplayName(c, pid);
    var targets = linkedPinTargets(pinKey(c.id, pid));
    for (var i = 0; i < targets.length; i++) {
      var tc = targets[i].c, tp = targets[i].p;
      if (!tc.pinNames) tc.pinNames = {};
      tc.pinNames[tp] = eff;
    }
    return targets.length;
  }
  /* v1.17.0: переименование контакта двойным кликом по его названию прямо в таблице на канве (без окон) */
  var _pinNameEditInput = null;
  function closePinNameEditor() {
    if (_pinNameEditInput && _pinNameEditInput.parentNode) _pinNameEditInput.parentNode.removeChild(_pinNameEditInput);
    _pinNameEditInput = null;
  }
  function openPinNameInlineEditor(el) {
    closePinNameEditor();
    if (!el) return;
    var parts = String(el.getAttribute('data-pinname-edit') || '').split('|');
    var c = compById(parts[0]); var pid = parts[1];
    if (!c || !findPin(c, pid)) return;
    var cur = pinDisplayName(c, pid) || '';
    var r = el.getBoundingClientRect();
    var inp = document.createElement('input');
    inp.className = 'wire-label-input pin-name-input';
    inp.type = 'text';
    inp.maxLength = 80;
    inp.value = cur;
    inp.placeholder = 'Имя контакта';
    inp.title = 'Имя контакта. Enter — сохранить, Esc — отмена. Пусто — имя по умолчанию';
    document.body.appendChild(inp);
    _pinNameEditInput = inp;
    inp.style.left = Math.round(r.left - 6) + 'px';
    inp.style.top = Math.round(r.top - 3) + 'px';
    inp.style.width = Math.max(120, Math.round(r.width + 30)) + 'px';
    inp.style.height = Math.max(24, Math.round(r.height + 6)) + 'px';
    inp.style.fontSize = '13px';
    var done = false;
    function finish(apply) {
      if (done) return;
      done = true;
      var val = String(inp.value || '').trim();
      if (_pinNameEditInput === inp) _pinNameEditInput = null;
      if (inp.parentNode) inp.parentNode.removeChild(inp);
      if (!apply || val === cur) return;
      pushHistory();
      setPinNameManual(c, pid, val);
      projectDirty = true; scheduleAutosave();
      renderAll();
    }
    inp.addEventListener('keydown', function (ev) {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
    });
    inp.addEventListener('blur', function () { finish(true); });
    inp.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
    inp.addEventListener('dblclick', function (ev) { ev.stopPropagation(); });
    setTimeout(function () { try { inp.focus(); inp.select(); } catch (e) { } }, 0);
  }
  function pickNetNameSource(pins, preferredPins) {
    function isNamed(pr) { var cc = compById(pr.c); return !!cc && pinDisplayName(cc, pr.p) !== ''; }
    function isRoot(pr) { var cc = compById(pr.c); return !!cc && !(cc.pinNameFrom && cc.pinNameFrom[pr.p]); }
    var lists = [];
    if (preferredPins && preferredPins.length) {
      lists.push(preferredPins.filter(function (pr) { return isNamed(pr) && isRoot(pr); }));
      lists.push(preferredPins.filter(isNamed));
    }
    lists.push(pins.filter(function (pr) { return isNamed(pr) && isRoot(pr); }));
    lists.push(pins.filter(isNamed));
    for (var i = 0; i < lists.length; i++) if (lists[i].length) return lists[i][0];
    return null;
  }
  function autoNameNetPins(pins, preferredPins) {
    if (!pins || !pins.length) return 0;
    var unnamed = [];
    for (var i = 0; i < pins.length; i++) {
      var cc = compById(pins[i].c);
      if (cc && !pinDisplayName(cc, pins[i].p)) unnamed.push(pins[i]);
    }
    if (!unnamed.length) return 0;
    var src = pickNetNameSource(pins, preferredPins);
    if (!src) return 0;
    var sc = compById(src.c);
    if (!sc) return 0;
    var changed = 0;
    for (var j = 0; j < unnamed.length; j++) {
      var tc = compById(unnamed[j].c);
      if (inheritPinName(tc, unnamed[j].p, sc, src.p)) changed++;
    }
    return changed;
  }
  function autoNameWireNet(wireId, preferredPins) {
    var net = wireNet([wireId]);
    return autoNameNetPins(net.pins, preferredPins);
  }
  function syncWirePinNames() {
    if (!Array.isArray(project.wires)) return 0;
    var seen = {}, changed = 0;
    for (var i = 0; i < project.wires.length; i++) {
      var wid = project.wires[i].id;
      if (!wid || seen[wid]) continue;
      var net = wireNet([wid]);
      for (var j = 0; j < net.wires.length; j++) seen[net.wires[j]] = true;
      seen[wid] = true;
      changed += autoNameNetPins(net.pins, null);
    }
    return changed;
  }

  /* ===================== routing ===================== */
  function norm(v, r) {
    var len = Math.sqrt(v.x * v.x + v.y * v.y) || 1;
    return { x: v.x / len * r, y: v.y / len * r };
  }
  function simplify(pts) {
    var out = [];
    for (var i = 0; i < pts.length; i++) {
      if (out.length === 0) { out.push(pts[i]); continue; }
      var p0 = out[out.length - 1], p1 = pts[i];
      if (Math.abs(p0.x - p1.x) < 0.01 && Math.abs(p0.y - p1.y) < 0.01) continue;
      if (out.length >= 2) {
        var a = out[out.length - 2];
        if ((a.x === p0.x && p0.x === p1.x) || (a.y === p0.y && p0.y === p1.y)) out[out.length - 1] = p1;
        else out.push(p1);
      } else out.push(p1);
    }
    return out;
  }
function wireBends(w) {
    if (Array.isArray(w.bends)) return w.bends;
    if (w.bend && typeof w.bend.x === 'number' && typeof w.bend.y === 'number') return [w.bend];
    return [];
  }
  function towardDir(from, to, baseDir) {
    if (Math.abs(baseDir.x) >= 0.5) return { x: to.x >= from.x ? 1 : -1, y: 0 };
    if (Math.abs(baseDir.y) >= 0.5) return { x: 0, y: to.y >= from.y ? 1 : -1 };
    return baseDir;
  }
  function wireEndPosBase(ep) {
    if (!ep) return null;
    if (ep.c) {
      var c = compById(ep.c);
      if (!c || !findPin(c, ep.p)) return null;
      return pinPos(c, ep.p);
    }
    if (ep.w) return { x: ep.x, y: ep.y };
    return null;
  }
  function routePoints(w) { return routePointsWithOffset(w, Number(w && w.offset) || 0); }
  function routePointsWithOffset(w, off) {
    var aBase = wireEndPosBase(w.a), bBase = wireEndPosBase(w.b);
    if (!aBase || !bBase) return [];
    var ca = w.a.c ? compById(w.a.c) : null, cb = w.b.c ? compById(w.b.c) : null;
    var pa = ca ? (pinPosToward(ca, w.a.p, bBase.x) || aBase) : aBase;
    var pb = cb ? (pinPosToward(cb, w.b.p, aBase.x) || bBase) : bBase;
    var baseDa = ca ? pinDir(ca, w.a.p) : { x: 1, y: 0 };
    var baseDb = cb ? pinDir(cb, w.b.p) : { x: 1, y: 0 };
    var bends = wireBends(w);
    var stub = ROUTE_STUB;
    off = Number(off) || 0;
    var ta = bends.length ? bends[0] : pb;
    var tb = bends.length ? bends[bends.length - 1] : pa;
    var da = towardDir(pa, ta, baseDa);
    var db = towardDir(pb, tb, baseDb);
    var a2 = { x: pa.x + da.x * stub, y: pa.y + da.y * stub };
    var b2 = { x: pb.x + db.x * stub, y: pb.y + db.y * stub };
    if (bends.length) {
      var ptsB = [{ x: pa.x, y: pa.y }, a2];
      for (var bi = 0; bi < bends.length; bi++) ptsB.push({ x: bends[bi].x, y: bends[bi].y });
      ptsB.push(b2, { x: pb.x, y: pb.y });
      return ptsB;
    }
    var pts = [{ x: pa.x, y: pa.y }];
    var hA = !(Math.abs(da.x) < 0.5), hB = !(Math.abs(db.x) < 0.5);
    if (hA && hB) {
      var midX = (a2.x + b2.x) / 2 + off;
      if (project.snap !== false) midX = snap(midX);
      pts.push(a2, { x: midX, y: a2.y }, { x: midX, y: b2.y }, b2, { x: pb.x, y: pb.y });
    } else if (!hA && !hB) {
      var midY = (a2.y + b2.y) / 2 + off;
      if (project.snap !== false) midY = snap(midY);
      pts.push(a2, { x: a2.x, y: midY }, { x: b2.x, y: midY }, b2, { x: pb.x, y: pb.y });
    } else if (hA) {
      if (Math.abs(off) > 0.01) {
        var vx = b2.x + off;
        if (project.snap !== false) vx = snap(vx);
        pts.push(a2, { x: vx, y: a2.y }, { x: vx, y: b2.y }, { x: b2.x, y: b2.y }, b2, { x: pb.x, y: pb.y });
      } else {
        pts.push(a2, { x: b2.x, y: a2.y }, b2, { x: pb.x, y: pb.y });
      }
    } else {
      if (Math.abs(off) > 0.01) {
        var hy = b2.y + off;
        if (project.snap !== false) hy = snap(hy);
        pts.push(a2, { x: a2.x, y: hy }, { x: b2.x, y: hy }, { x: b2.x, y: b2.y }, b2, { x: pb.x, y: pb.y });
      } else {
        pts.push(a2, { x: a2.x, y: b2.y }, b2, { x: pb.x, y: pb.y });
      }
    }
    return pts;
  }
  function wireEndpointPinKey(ep) {
    return ep && ep.c && ep.p != null ? ep.c + ':' + ep.p : null;
  }
  function wiresSharePin(w1, w2) {
    var a1 = wireEndpointPinKey(w1 && w1.a), b1 = wireEndpointPinKey(w1 && w1.b);
    var a2 = wireEndpointPinKey(w2 && w2.a), b2 = wireEndpointPinKey(w2 && w2.b);
    return !!( (a1 && (a1 === a2 || a1 === b2)) || (b1 && (b1 === a2 || b1 === b2)) );
  }
  function wireSegmentOverlapScore(ptsA, ptsB, tol) {
    var score = 0;
    for (var i = 0; i < ptsA.length - 1; i++) {
      var a1 = ptsA[i], a2 = ptsA[i + 1];
      var aH = Math.abs(a1.y - a2.y) <= Math.abs(a1.x - a2.x);
      for (var j = 0; j < ptsB.length - 1; j++) {
        var b1 = ptsB[j], b2 = ptsB[j + 1];
        var bH = Math.abs(b1.y - b2.y) <= Math.abs(b1.x - b2.x);
        if (aH !== bH) continue;
        if (aH) {
          var dy = Math.abs(a1.y - b1.y);
          if (dy > tol) continue;
          var lo = Math.max(Math.min(a1.x, a2.x), Math.min(b1.x, b2.x));
          var hi = Math.min(Math.max(a1.x, a2.x), Math.max(b1.x, b2.x));
          if (hi - lo > 2) score += (hi - lo) * (1 - dy / (tol + 1));
        } else {
          var dx = Math.abs(a1.x - b1.x);
          if (dx > tol) continue;
          var lo2 = Math.max(Math.min(a1.y, a2.y), Math.min(b1.y, b2.y));
          var hi2 = Math.min(Math.max(a1.y, a2.y), Math.max(b1.y, b2.y));
          if (hi2 - lo2 > 2) score += (hi2 - lo2) * (1 - dx / (tol + 1));
        }
      }
    }
    return score;
  }
  function routeEndpointsForOffset(w, off) { return simplify(routePointsWithOffset(w, off)); }
  function pickAutoWireOffset(w) {
    if (!w || wireBends(w).length) return 0;
    var base = routeEndpointsForOffset(w, 0);
    if (base.length < 2) return 0;
    var others = [];
    (project.wires || []).forEach(function (ow) {
      if (!ow || ow.id === w.id) return;
      if (wiresSharePin(w, ow)) return;
      var pts = routeEndpoints(ow);
      if (pts.length >= 2) others.push(pts);
    });
    if (!others.length) return 0;
    var tol = 6;
    var cands = [0];
    for (var k = 1; k <= 14; k++) { cands.push(k * GRID); cands.push(-k * GRID); }
    var bestOff = 0, bestScore = Infinity;
    for (var ci = 0; ci < cands.length; ci++) {
      var off = cands[ci];
      var pts = off === 0 ? base : routeEndpointsForOffset(w, off);
      var sc = 0;
      for (var oi = 0; oi < others.length; oi++) sc += wireSegmentOverlapScore(pts, others[oi], tol);
      if (sc < bestScore) { bestScore = sc; bestOff = off; if (sc === 0) break; }
    }
    return bestOff;
  }
  function assignAutoWireOffset(w) {
    if (!w || wireBends(w).length) return;
    w.offset = pickAutoWireOffset(w);
  }
  function autoSeparateExistingWires() {
    var changed = 0;
    (project.wires || []).forEach(function (w) {
      if (!w || wireBends(w).length) return;
      if (Number(w.offset) || 0) return;
      var off = pickAutoWireOffset(w);
      if (off) { w.offset = off; changed++; }
    });
    return changed;
  }
  function routeEndpoints(w) { return simplify(routePoints(w)); }
  function nearestOnPolyline(pts, p) {
    var best = null, bd = Infinity, bi = -1;
    for (var i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1];
      var vx = b.x - a.x, vy = b.y - a.y;
      var len2 = vx * vx + vy * vy;
      var t = len2 ? ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      var qx = a.x + vx * t, qy = a.y + vy * t;
      var dd = (qx - p.x) * (qx - p.x) + (qy - p.y) * (qy - p.y);
      if (dd < bd) { bd = dd; best = { x: qx, y: qy }; bi = i; }
    }
    return best ? { pt: best, seg: bi } : null;
  }
  function snapOnSeg(a, b, pt) {
    if (project.snap === false) return { x: round1(pt.x), y: round1(pt.y) };
    if (Math.abs(a.y - b.y) < 0.5) {
      var x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
      var sx = snap(pt.x);
      if (sx >= x0 - 0.01 && sx <= x1 + 0.01) return { x: sx, y: round1(pt.y) };
    } else if (Math.abs(a.x - b.x) < 0.5) {
      var y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
      var sy = snap(pt.y);
      if (sy >= y0 - 0.01 && sy <= y1 + 0.01) return { x: round1(pt.x), y: sy };
    }
    return { x: round1(pt.x), y: round1(pt.y) };
  }
  function snapOnPolyline(pts, wpt) {
    var near = nearestOnPolyline(pts, wpt);
    if (!near) return null;
    near.pt = snapOnSeg(pts[near.seg], pts[near.seg + 1], near.pt);
    return near;
  }
  function wireOffsetAxis(w) {
    if (!w) return null;
    var ca = w.a && w.a.c ? compById(w.a.c) : null;
    var cb = w.b && w.b.c ? compById(w.b.c) : null;
    var da = (ca && w.a.p) ? pinDir(ca, w.a.p) : { x: 1, y: 0 };
    var db = (cb && w.b.p) ? pinDir(cb, w.b.p) : { x: 1, y: 0 };
    var hA = Math.abs(da.x) >= 0.5, hB = Math.abs(db.x) >= 0.5;
    if (hA && hB) return 'x';
    if (!hA && !hB) return 'y';
    return null;
  }
  function addWireBendAt(w, wpt) {
    var raw = routePoints(w);
    if (!raw.length) return false;
    var near = snapOnPolyline(raw, wpt);
    if (!near) return false;
    var bends = wireBends(w);
    var idx;
    if (!bends.length) idx = 0;
    else idx = near.seg <= 1 ? 0 : Math.min(bends.length, near.seg - 1);
    pushHistory();
    if (!Array.isArray(w.bends)) { w.bends = []; if (bends.length) w.bends.push({ x: bends[0].x, y: bends[0].y }); delete w.bend; }
    w.bends.splice(idx, 0, { x: round1(near.pt.x), y: round1(near.pt.y) });
    state.lastBendAdd = Date.now();
    return true;
  }
  function startBendDraft(w, wpt) {
    if (!w) return false;
    if (state.bendDraft && state.bendDraft.wireId === w.id && Date.now() - (state.lastBendDraftStart || 0) < 800) return false;
    var raw = routePoints(w);
    if (!raw.length) return false;
    var near = nearestOnPolyline(raw, wpt);
    if (!near) return false;
    var bends = wireBends(w);
    var idx = !bends.length ? 0 : (near.seg <= 1 ? 0 : Math.min(bends.length, near.seg - 1));
    var bx = wpt.x, by = wpt.y;
    if (project.snap !== false) { bx = snap(bx); by = snap(by); }
    state.bendDraft = { wireId: w.id, x: round1(bx), y: round1(by), idx: idx };
    state.lastBendDraftStart = Date.now();
    state.lastWireClick = null;
    state.wireDraft = null;
    state.hover = null;
    state.wireTarget = null;
    state.sel = {};
    state.sel[w.id] = true;
    return true;
  }
  function cancelBendDraft(quiet) {
    if (!state.bendDraft) return false;
    var wid = state.bendDraft.wireId;
    state.bendDraft = null;
    var w = wireById(wid);
    if (w) refreshWireDom(w);
    if (!quiet) renderOverlay();
    return true;
  }
  function commitBendDraft(pt) {
    var bd = state.bendDraft;
    if (!bd) return false;
    state.bendDraft = null;
    var w = wireById(bd.wireId);
    if (!w || !pt) { renderOverlay(); return false; }
    var bends = wireBends(w);
    var idx = Math.max(0, Math.min(bends.length, bd.idx));
    var bx = pt.x, by = pt.y;
    if (project.snap !== false) { bx = snap(bx); by = snap(by); }
    pushHistory();
    if (!Array.isArray(w.bends)) {
      w.bends = [];
      if (bends.length) w.bends.push({ x: bends[0].x, y: bends[0].y });
      delete w.bend;
    }
    w.bends.splice(idx, 0, { x: round1(bx), y: round1(by) });
    state.lastBendAdd = Date.now();
    renderAll();
    return true;
  }
  function routeFree(a, da, cursor) {
    var stub = ROUTE_STUB;
    var dd = towardDir(a, cursor, da);
    var s = { x: a.x + dd.x * stub, y: a.y + dd.y * stub };
    var pts = [{ x: a.x, y: a.y }, s];
    var hA = !(Math.abs(dd.x) < 0.5);
    if (hA) pts.push({ x: cursor.x, y: s.y }, cursor);
    else pts.push({ x: s.x, y: cursor.y }, cursor);
    return simplify(pts);
  }
  function roundedPath(pts, r) {
    r = r || 8;
    if (!pts.length) return '';
    var d = 'M' + Math.round(pts[0].x) + ' ' + Math.round(pts[0].y);
    for (var i = 1; i < pts.length - 1; i++) {
      var p0 = pts[i - 1], p1 = pts[i], p2 = pts[i + 1];
      var v1 = norm({ x: p0.x - p1.x, y: p0.y - p1.y }, r), v2 = norm({ x: p2.x - p1.x, y: p2.y - p1.y }, r);
      d += ' L' + round1(p1.x + v1.x) + ' ' + round1(p1.y + v1.y);
      d += ' Q' + round1(p1.x) + ' ' + round1(p1.y) + ' ' + round1(p1.x + v2.x) + ' ' + round1(p1.y + v2.y);
    }
    var last = pts[pts.length - 1];
    d += ' L' + round1(last.x) + ' ' + round1(last.y);
    return d;
  }
  function strokeFor(gauge) {
    var map = { 0.5: 1.6, 0.75: 1.9, 1: 2.1, 1.5: 2.4, 2.5: 2.9, 4: 3.5, 6: 4.1, 10: 5, 16: 5.9, 25: 7 };
    return map[gauge] || 2.6;
  }
  function colorName(hex) {
    for (var i = 0; i < WIRE_COLORS.length; i++) if (WIRE_COLORS[i].hex === hex) return WIRE_COLORS[i].name;
    return hex;
  }
  function fmtN(n, d) {
    return Number(n).toLocaleString('ru-RU', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  }
  function gaugeLabel(g) { return String(g).replace('.', ',') + ' мм²'; }
  function wireName(w) {
    return w.colorName || colorName(w.color).toLowerCase();
  }
  function baseNameOf(hex) {
    for (var k in WIRE_BASE) if (String(WIRE_BASE[k]).toLowerCase() === String(hex).toLowerCase()) return k;
    return null;
  }
  function baseToAdj(name) {
    for (var k in WIRE_ADJ) if (WIRE_ADJ[k] === name) return k;
    return name;
  }
  function comboName(base, stripe) {
    return stripe ? baseToAdj(base) + '-' + stripe : base;
  }
  function wireBase(w) { return baseNameOf(w.color) || (w.colorName && w.colorName.split('-')[0]) || 'красный'; }
  function wireStripe(w) { return w.color2 ? (baseNameOf(w.color2) || null) : null; }
  function dotStyle(o) {
    return 'background:' + (o.color2 ? 'linear-gradient(90deg,' + o.color + ' 0 55%,' + o.color2 + ' 55% 100%)' : o.color);
  }
  function wireLengthM(w) {
    var scale = project.scale == null ? 5 : project.scale;
    var margin = project.margin == null ? 15 : project.margin;
    /* добавка на посадку контакта и вход в бэкшелл — на каждый конец, приходящий в контакт компонента */
    var ex = wireEndsExtraM(w);
    var hp = editingPrincipalPage() ? null : harnessWirePath(w);
    if (hp) {
      var bd = harnessBraidData();
      var bi = bd.byWire[w.id];
      if (bi && bi.routed) return bi.finalM; /* finalM уже включает добавку (extraM) */
      return hp.len * scale / 1000 * (1 + margin / 100) + ex;
    }
    var pts = routeEndpoints(w), px = 0;
    for (var i = 0; i < pts.length - 1; i++) {
      px += Math.sqrt(Math.pow(pts[i + 1].x - pts[i].x, 2) + Math.pow(pts[i + 1].y - pts[i].y, 2));
    }
    return px * scale / 1000 * (1 + margin / 100) + ex;
  }
  function wireSummary() {
    var map = {}, order = [];
    project.wires.forEach(function (w) {
      var name = wireName(w);
      var key = w.gauge + '|' + name;
      if (!map[key]) {
        map[key] = { gauge: w.gauge, colorName: name, color: w.color, color2: w.color2 || null, count: 0, meters: 0, price: wireUnitPrice(w.gauge) };
        order.push(key);
      }
      map[key].count++;
      map[key].meters += wireLengthM(w);
    });
    var groups = order.map(function (k) { return map[k]; });
    groups.sort(function (a, b) { return a.gauge - b.gauge || a.colorName.localeCompare(b.colorName); });
    var totalM = 0, totalCost = 0, purchase = 0;
    var minOrder = project.minOrder == null ? 5 : project.minOrder;
    groups.forEach(function (g) {
      g.cost = g.meters * g.price;
      totalM += g.meters;
      totalCost += g.cost;
      purchase += Math.max(g.meters, minOrder) * g.price;
    });
    return { groups: groups, meters: totalM, cost: totalCost, purchase: purchase };
  }

  /* ===================== harness model ===================== */
  function ensureHarness() {
    var h = project.harness;
    if (!h) {
      h = project.harness = { bg: null, bgX: 0, bgY: 0, bgW: 1200, bgH: 800, bgOpacity: 0.5, showBg: true, nodes: [], segments: [], pos: {} };
    }
    if (!h.pos) h.pos = {};
    if (!h.rot) h.rot = {};
    if (!h.auto) h.auto = {};
    if (!h.nodes) h.nodes = [];
    if (!h.segments) h.segments = [];
    var missing = [];
    project.components.forEach(function (c) { if (!h.pos[c.id]) missing.push(c); });
    if (missing.length) {
      var cols = 4, x0 = 120, y0 = 140, dx = 240, dy = 160;
      var start = Object.keys(h.pos).length;
      missing.forEach(function (c, i) {
        var n = start + i;
        h.pos[c.id] = { x: x0 + (n % cols) * dx, y: y0 + Math.floor(n / cols) * dy };
      });
    }
    return h;
  }
  function hNodeById(id) {
    ensureHarness();
    if (!id) return null;
    if (id[0] === 'n') {
      for (var i = 0; i < project.harness.nodes.length; i++) {
        var n = project.harness.nodes[i];
        if (n.id === id) return { id: id, type: 'point', kind: n.kind || null, x: n.x, y: n.y };
      }
      return null;
    }
    var c = compById(id);
    if (!c) return null;
    var p = project.harness.pos[id] || { x: 0, y: 0 };
    return { id: id, type: 'comp', comp: c, x: p.x, y: p.y };
  }
  function hNodes() {
    ensureHarness();
    var out = [];
    project.components.forEach(function (c) {
      var p = project.harness.pos[c.id];
      out.push({ id: c.id, type: 'comp', comp: c, x: p.x, y: p.y });
    });
    project.harness.nodes.forEach(function (n) { out.push({ id: n.id, type: 'point', kind: n.kind || null, x: n.x, y: n.y }); });
    return out;
  }
  function hSegments() {
    ensureHarness();
    return project.harness.segments.filter(function (s) {
      return s.a !== s.b && hNodeById(s.a) && hNodeById(s.b);
    });
  }
  function hTapIndexForPin(comp, pinId) {
    if (!comp) return -1;
    var t = comp.type;
    if (t !== 'pdm30' && t !== 'fury') return -1;
    return /^B/i.test(String(pinId || '')) ? 1 : 0;
  }
  function hWireEndKey(ep) {
    if (!ep || !ep.c) return '';
    var c = compById(ep.c);
    var tap = hTapIndexForPin(c, ep.p);
    return tap >= 0 ? (ep.c + '#' + tap) : ep.c;
  }
  function hNodeGraphKey(id, tapIdx) {
    var n = hNodeById(id);
    if (n && isDualTapNode(n)) return id + '#' + (tapIdx >= 0 ? tapIdx : 0);
    return id;
  }
  function hGraph() {
    var g = {};
    hNodes().forEach(function (n) {
      if (isDualTapNode(n)) { g[n.id + '#0'] = []; g[n.id + '#1'] = []; }
      else g[n.id] = [];
    });
    hSegments().forEach(function (s) {
      var a = hNodeById(s.a), b = hNodeById(s.b);
      if (!a || !b) return;
      var ka = hNodeGraphKey(s.a, hSegEffectiveTapOf(s, s.a));
      var kb = hNodeGraphKey(s.b, hSegEffectiveTapOf(s, s.b));
      if (!g[ka] || !g[kb]) return;
      var len = Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2));
      g[ka].push({ to: kb, len: len, seg: s.id });
      g[kb].push({ to: ka, len: len, seg: s.id });
    });
    return g;
  }
  function hPath(aId, bId) {
    if (!aId || !bId || aId === bId) return null;
    var g = hGraph();
    if (!g[aId] || !g[bId]) return null;
    var dist = {}, prev = {}, visited = {}, queue = [aId];
    dist[aId] = 0;
    while (queue.length) {
      var bi = 0;
      for (var i = 1; i < queue.length; i++) if (dist[queue[i]] < dist[queue[bi]]) bi = i;
      var u = queue.splice(bi, 1)[0];
      if (visited[u]) continue;
      visited[u] = true;
      if (u === bId) break;
      var edges = g[u] || [];
      for (var e = 0; e < edges.length; e++) {
        var edge = edges[e];
        var nd = dist[u] + edge.len;
        if (dist[edge.to] === undefined || nd < dist[edge.to]) {
          dist[edge.to] = nd;
          prev[edge.to] = { node: u, seg: edge.seg };
          if (!visited[edge.to]) queue.push(edge.to);
        }
      }
    }
    if (dist[bId] === undefined) return null;
    var nodes = [bId], segs = [], cur = bId;
    while (cur !== aId) {
      var p = prev[cur];
      if (!p) return null;
      segs.push(p.seg);
      cur = p.node;
      nodes.push(cur);
    }
    nodes.reverse(); segs.reverse();
    return { nodes: nodes, segs: segs, len: dist[bId] };
  }
  function tubeFor(area) {
    var inner = Math.sqrt(4 * area / (Math.PI * 0.55));
    var std = [6, 8, 10, 12, 16, 20, 25, 32];
    for (var i = 0; i < std.length; i++) if (inner <= std[i]) return std[i];
    return 40;
  }
  function hSegManualLen(s) {
    if (!s) return 0;
    var v = s.lenM;
    return (typeof v === 'number' && isFinite(v) && v > 0) ? v : 0;
  }
  /* ---------- логические жгуты: точка излома (2 луча) не делит жгут на разные участки ---------- */
  function hBundleLayout(segs) {
    segs = segs || hSegments();
    var parent = {};
    segs.forEach(function (s) { parent[s.id] = s.id; });
    function find(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
    function union(a, b) { a = find(a); b = find(b); if (a !== b) parent[b] = a; }
    var inc = {};
    segs.forEach(function (s) {
      (inc[s.a] = inc[s.a] || []).push(s);
      (inc[s.b] = inc[s.b] || []).push(s);
    });
    var nodes = (project.harness && project.harness.nodes) || [];
    nodes.forEach(function (n) {
      if ((n.kind || '') === 'butt') return;
      var arr = inc[n.id] || [];
      if (arr.length === 2) union(arr[0].id, arr[1].id);
    });
    var groups = [], byRoot = {};
    segs.forEach(function (s) {
      var r = find(s.id);
      if (!byRoot[r]) { byRoot[r] = { root: r, segs: [], segIds: [] }; groups.push(byRoot[r]); }
      byRoot[r].segs.push(s); byRoot[r].segIds.push(s.id);
    });
    var ofSeg = {};
    groups.forEach(function (g) {
      var degIn = {};
      g.segs.forEach(function (s) {
        degIn[s.a] = (degIn[s.a] || 0) + 1;
        degIn[s.b] = (degIn[s.b] || 0) + 1;
      });
      var endsIn = Object.keys(degIn).filter(function (k) { return degIn[k] === 1; });
      var ordered = [], poly = [], used = {};
      if (endsIn.length) {
        var curNode = endsIn[0], guard = 0;
        var h0 = hNodeById(curNode); if (h0) poly.push({ id: curNode, x: h0.x, y: h0.y });
        while (guard++ < g.segs.length + 2) {
          var next = null;
          for (var i = 0; i < g.segs.length; i++) {
            var s = g.segs[i];
            if (!used[s.id] && (s.a === curNode || s.b === curNode)) { next = s; break; }
          }
          if (!next) break;
          used[next.id] = true; ordered.push(next);
          var other = next.a === curNode ? next.b : next.a;
          var ho = hNodeById(other); if (ho) poly.push({ id: other, x: ho.x, y: ho.y });
          curNode = other;
        }
      }
      g.segs.forEach(function (s) { if (!used[s.id]) { used[s.id] = true; ordered.push(s); } });
      var rep = g.segs[0], best = -1;
      g.segs.forEach(function (s) {
        var e = hSegEnds(s);
        var l = e ? Math.sqrt(Math.pow(e.b.x - e.a.x, 2) + Math.pow(e.b.y - e.a.y, 2)) : 0;
        if (l > best) { best = l; rep = s; }
      });
      g.rep = rep; g.id = rep.id; g.ordered = ordered; g.poly = poly;
      g.endA = poly.length >= 2 ? poly[0].id : rep.a;
      g.endB = poly.length >= 2 ? poly[poly.length - 1].id : rep.b;
      g.segIds.forEach(function (sid) { ofSeg[sid] = g; });
    });
    return { groups: groups, ofSeg: ofSeg };
  }
  function hBundleEnds(bundle) {
    if (!bundle) return { a: '', b: '' };
    if (bundle.endA != null) return { a: bundle.endA, b: bundle.endB };
    return { a: bundle.seg.a, b: bundle.seg.b };
  }
  function hBundleIndex(id) {
    var lay = hBundleLayout(hSegments());
    for (var i = 0; i < lay.groups.length; i++) if (lay.groups[i].segIds.indexOf(id) >= 0) return i + 1;
    return 0;
  }
  function hBundleEndLabel(bundle, nodeId) {
    var tap = '';
    if (bundle && bundle.members) {
      for (var i = 0; i < bundle.members.length; i++) {
        var s = bundle.members[i].seg;
        if (s.a === nodeId || s.b === nodeId) { tap = hNodeTapName(nodeId, hSegEffectiveTapOf(s, nodeId)); break; }
      }
    }
    return nodeLabel(nodeId) + tap;
  }
  /* ручная длина задаётся на весь жгут (цепочку участков через точки излома) */
  function hApplyBundleLen(refId, v) {
    if (!project.harness || !refId) return false;
    var lay = hBundleLayout(hSegments());
    var g = lay.ofSeg[refId];
    if (!g) return false;
    var segsAll = project.harness.segments || [];
    var repId = g.rep ? g.rep.id : g.id;
    g.segIds.forEach(function (sid) {
      for (var i = 0; i < segsAll.length; i++) if (segsAll[i].id === sid) { delete segsAll[i].lenM; break; }
    });
    if (isFinite(v) && v > 0) {
      for (var j = 0; j < segsAll.length; j++) if (segsAll[j].id === repId) { segsAll[j].lenM = Math.round(v * 1000) / 1000; break; }
    }
    return true;
  }
  /* ---------- материал жгута: назначение на весь логический жгут (включая изломы) ---------- */
  function hMatById(id) {
    if (!id) return null;
    for (var i = 0; i < HARNESS_MATERIALS.length; i++) if (HARNESS_MATERIALS[i].id === id) return HARNESS_MATERIALS[i];
    return null;
  }
  var HMAT_STYLE = {
    'hs-21': { kind: 'shrink', base: '#2c3742', edge: '#70859a', hi: 'rgba(190,215,240,.22)' },
    'hs-31-glue': { kind: 'shrink', base: '#27313b', edge: '#6a7e92', hi: 'rgba(190,215,240,.18)', glue: true },
    'hs-41-glue': { kind: 'shrink', base: '#232d37', edge: '#63778b', hi: 'rgba(190,215,240,.16)', glue: true },
    'corr-pvc': { kind: 'corr', base: '#5c6978', edge: '#a3b3c4', rib: 'rgba(8,12,18,.58)', ridge: 'rgba(215,230,245,.24)' },
    'corr-pp': { kind: 'corr', base: '#40596c', edge: '#8fa8bd', rib: 'rgba(6,12,16,.58)', ridge: 'rgba(200,225,245,.24)' },
    'corr-pa': { kind: 'corr', base: '#33414f', edge: '#8ea1b3', rib: 'rgba(4,8,12,.62)', ridge: 'rgba(200,220,240,.20)' },
    'corr-slit': { kind: 'slit', base: '#4c5864', edge: '#94a7ba', rib: 'rgba(8,12,18,.58)', ridge: 'rgba(215,230,245,.22)' },
    'cobra': { kind: 'cobra', base: '#1f2a35', edge: '#7f93a8', band: '#4a5d70', hi: 'rgba(170,195,220,.22)' }
  };
  var HMAT_SHORT = { 'hs-21': 'Термоусадка', 'hs-31-glue': 'Термоусадка 3:1', 'hs-41-glue': 'Термоусадка 4:1', 'corr-pvc': 'Гофра ПВХ', 'corr-pp': 'Гофра ПП', 'corr-pa': 'Гофра ПА', 'corr-slit': 'Гофра с разр.', 'cobra': 'Кобра' };
  function hMatShortName(mat) { return mat ? (HMAT_SHORT[mat.id] || mat.name) : ''; }
  function hMatStyleFor(mat) { return mat ? (HMAT_STYLE[mat.id] || null) : null; }
  function hApplyBundleMat(refId, matId) {
    if (!project.harness || !refId) return false;
    var lay = hBundleLayout(hSegments());
    var g = lay.ofSeg[refId];
    if (!g) return false;
    var segsAll = project.harness.segments || [];
    var def = matId ? hMatById(matId) : null;
    g.segIds.forEach(function (sid) {
      for (var i = 0; i < segsAll.length; i++) if (segsAll[i].id === sid) {
        if (def) segsAll[i].mat = def.id; else delete segsAll[i].mat;
        break;
      }
    });
    return true;
  }
  function hSegmentMat(segId) {
    var segs = (project.harness && project.harness.segments) || [];
    for (var i = 0; i < segs.length; i++) if (segs[i].id === segId) return hMatById(segs[i].mat);
    return null;
  }
  function hMatOptionsHtml(cur) {
    var s = '<option value="">— без материала —</option>';
    HARNESS_MATERIALS.forEach(function (m) {
      s += '<option value="' + esc(m.id) + '"' + (m.id === cur ? ' selected' : '') + '>' + esc(m.name) + '</option>';
    });
    return s;
  }
  function harnessStats() {
    var segs = hSegments(), map = {}, routed = 0;
    var plan = project.scale == null ? 5 : project.scale;
    segs.forEach(function (s) {
      var se = hSegEnds(s);
      if (!se) return;
      var a = se.a, b = se.b;
      var geoLen = Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2)) * plan / 1000;
      var manLen = hSegManualLen(s);
      map[s.id] = { id: s.id, seg: s, wires: [], count: 0, area: 0, tube: 0, length: manLen > 0 ? manLen : geoLen, lengthAuto: geoLen, lengthManual: manLen > 0 };
    });
    project.wires.forEach(function (w) {
      var p = hPath(hWireEndKey(w.a), hWireEndKey(w.b));
      if (!p) return;
      routed++;
      p.segs.forEach(function (id) { if (map[id]) map[id].wires.push(w); });
    });
    /* сырые записи по сегментам — для отрисовки и укладки жил */
    var rawList = segs.map(function (s) { return map[s.id]; }).filter(function (x) { return !!x; });
    rawList.forEach(function (st) {
      st.count = st.wires.length;
      var area = 0;
      st.wires.forEach(function (w) {
        var d = wireOuterMm(w);
        area += Math.PI * Math.pow(d / 2, 2);
      });
      st.area = area;
      st.tube = area > 0 ? tubeFor(area) : 0;
    });
    /* логические жгуты — цепочки, соединённые точками излома, считаются одним участком */
    var lay = hBundleLayout(segs);
    var bundles = lay.groups.map(function (g) {
      var members = g.segIds.map(function (id) { return map[id]; }).filter(function (x) { return !!x; });
      var geoSum = 0, manSum = 0;
      members.forEach(function (m) {
        geoSum += m.lengthAuto || 0;
        if (m.lengthManual) manSum += m.length;
      });
      var wires = [], seen = {};
      members.forEach(function (m) {
        m.wires.forEach(function (w) { if (!seen[w.id]) { seen[w.id] = true; wires.push(w); } });
      });
      var area = 0;
      wires.forEach(function (w) { var d = wireOuterMm(w); area += Math.PI * Math.pow(d / 2, 2); });
      var mat = '';
      members.forEach(function (m) { if (!mat && m.seg && m.seg.mat) mat = m.seg.mat; });
      return {
        id: g.id, seg: g.rep, segIds: g.segIds.slice(), ordered: g.ordered, poly: g.poly,
        endA: g.endA, endB: g.endB, members: members, wires: wires, mat: mat,
        count: wires.length, area: area, tube: area > 0 ? tubeFor(area) : 0,
        length: manSum > 0 ? manSum : geoSum, lengthAuto: geoSum, lengthManual: manSum > 0,
        bendCount: Math.max(0, g.segIds.length - 1)
      };
    });
    var bundleBySeg = {};
    bundles.forEach(function (b) { b.segIds.forEach(function (sid) { bundleBySeg[sid] = b; }); });
    return { map: map, rawList: rawList, list: bundles, bundleBySeg: bundleBySeg, routed: routed };
  }
  function harnessWirePath(w) { return hPath(hWireEndKey(w.a), hWireEndKey(w.b)); }

  /* ===================== концентричное плетение ===================== */
  var WIRE_OD_EXTRA = { 10: 6.8, 16: 8.6, 25: 10.8 };
  function wireOuterMm(w) {
    var sec = wireSection(w && w.gauge);
    if (sec && sec.d) return sec.d;
    return WIRE_OD_EXTRA[w && w.gauge] || 2.6;
  }
  function braidCfg() {
    var h = ensureHarness();
    if (!h.braid || typeof h.braid !== 'object') h.braid = {};
    var b = h.braid;
    if (typeof b.enabled !== 'boolean') b.enabled = true;
    if (typeof b.show !== 'boolean') b.show = true;
    if (typeof b.alternate !== 'boolean') b.alternate = true;
    var p = parseFloat(b.pitch);
    b.pitch = isFinite(p) && p >= 5 ? p : 50;
    return b;
  }
  /* Укладка проводов концентрическими слоями: сердечник (1 жила) + кольцевые слои.
     Для пучков до 6 проводов — один кольцевой слой без сердечника. */
  function braidPackWires(wires, pitch, alternate) {
    pitch = pitch > 0 ? pitch : 50;
    var items = (wires || []).map(function (w, idx) { return { w: w, idx: idx, d: wireOuterMm(w) }; });
    items.sort(function (a, b) { return (b.d - a.d) || (a.idx - b.idx); });
    var layers = [], entries = [], outerR = 0;
    function dirFor(layer) { return alternate ? ((layer % 2 === 1) ? 1 : -1) : 1; }
    function mkEntry(it, layer, radius, angle, dir) {
      var turn = radius > 0 && pitch > 0 ? (2 * Math.PI * radius / pitch) : 0;
      var factor = Math.sqrt(1 + turn * turn);
      var angDeg = Math.atan(turn) * 180 / Math.PI;
      var e = { w: it.w, idx: it.idx, layer: layer, radius: radius, angle: angle, diameter: it.d, dir: dir, pitch: pitch, factor: factor, angleDeg: angDeg };
      entries.push(e);
      return e;
    }
    function addRing(arr, layer, radius) {
      var dir = dirFor(layer);
      var dmax = 0;
      arr.forEach(function (it) { if (it.d > dmax) dmax = it.d; });
      var phase = radius > 0 ? (layer - 1) * 0.55 : 0;
      var rw = arr.map(function (it, j) {
        var ang = phase + (Math.PI * 2 * j / arr.length) * dir;
        return mkEntry(it, layer, radius, ang, dir);
      });
      var turn = radius > 0 && pitch > 0 ? (2 * Math.PI * radius / pitch) : 0;
      var factor = Math.sqrt(1 + turn * turn);
      var angDeg = Math.atan(turn) * 180 / Math.PI;
      layers.push({ index: layer, radius: radius, count: arr.length, diameter: dmax, wires: rw, factor: factor, angleDeg: angDeg, dir: dir, pitch: pitch });
      return radius + dmax / 2;
    }
    if (!items.length) return { layers: [], entries: [], outerR: 0, outerD: 0, pitch: pitch };
    if (items.length <= 6) {
      if (items.length === 1) {
        var e0 = mkEntry(items[0], 0, 0, 0, 1);
        layers.push({ index: 0, radius: 0, count: 1, diameter: items[0].d, wires: [e0], factor: 1, angleDeg: 0, dir: 1, pitch: pitch });
        outerR = items[0].d / 2;
      } else {
        var dmax0 = items[0].d;
        var r0 = dmax0 / (2 * Math.sin(Math.PI / items.length));
        outerR = addRing(items, 1, r0);
      }
    } else {
      var core = items.shift();
      var ec = mkEntry(core, 0, 0, 0, 1);
      layers.push({ index: 0, radius: 0, count: 1, diameter: core.d, wires: [ec], factor: 1, angleDeg: 0, dir: 1, pitch: pitch });
      outerR = core.d / 2;
      var k = 1;
      while (items.length) {
        var d = items[0].d;
        var rBase = outerR + d / 2;
        var capBase = Math.floor(Math.PI / Math.asin(Math.min(0.999, d / (2 * rBase))));
        if (!isFinite(capBase) || capBase < 1) capBase = 1;
        var take = Math.min(capBase, items.length);
        var rUse = rBase;
        if (items.length > take && items.length <= capBase + 3) {
          var reqR = d / (2 * Math.sin(Math.PI / items.length));
          if (reqR <= rBase * 1.45) { take = items.length; rUse = Math.max(rBase, reqR); }
        }
        var ring = items.splice(0, take);
        outerR = addRing(ring, k, rUse);
        k++;
        if (k > 32) break;
      }
    }
    entries.sort(function (a, b) { return a.idx - b.idx; });
    var rMax = 0;
    entries.forEach(function (e) { var rr = e.radius + e.diameter / 2; if (rr > rMax) rMax = rr; });
    outerR = Math.max(outerR, rMax);
    return { layers: layers, entries: entries, outerR: outerR, outerD: outerR * 2, pitch: pitch };
  }
  var _braidCache = { key: '', data: null };
  function braidCacheKey() {
    var cfg = braidCfg();
    var h = project.harness || {};
    var parts = [project.scale == null ? 5 : project.scale, cfg.enabled ? 1 : 0, cfg.pitch, cfg.alternate ? 1 : 0, project.margin == null ? 15 : project.margin];
    parts.push('ex' + (Number(project.contactDepth) || 0) + '+' + (Number(project.backshell) || 0));
    (project.components || []).forEach(function (c) {
      var p = h.pos && h.pos[c.id] || { x: 0, y: 0 };
      parts.push(c.id + '@' + p.x + ',' + p.y);
    });
    (h.nodes || []).forEach(function (n) { parts.push(n.id + '@' + n.x + ',' + n.y); });
    (h.segments || []).forEach(function (s) { parts.push(s.id + ':' + s.a + '>' + s.b + (s.lenM ? '@' + s.lenM : '') + (s.mat ? '#' + s.mat : '')); });
    (project.wires || []).forEach(function (w) { parts.push(w.id + ':' + (w.a && w.a.c) + '>' + (w.b && w.b.c) + ':' + w.gauge); });
    return parts.join('|');
  }
  function harnessBraidData() {
    var key = braidCacheKey();
    if (_braidCache.data && _braidCache.key === key) return _braidCache.data;
    var cfg = braidCfg();
    var stats = harnessStats();
    var scale = project.scale == null ? 5 : project.scale;
    var margin = project.margin == null ? 15 : project.margin;
    var segMap = {}, rawList = [], bundleMap = {}, list = [], maxLayers = 0, maxOuterD = 0, segWithWires = 0, harnessLenM = 0;
    var rawLen = {};
    /* геометрические длины сырых сегментов */
    hSegments().forEach(function (s) {
      var na = hNodeById(s.a), nb = hNodeById(s.b);
      rawLen[s.id] = na && nb ? Math.sqrt(Math.pow(na.x - nb.x, 2) + Math.pow(na.y - nb.y, 2)) : 0;
    });
    /* если задана ручная длина жгута — распределяем её по сегментам цепочки пропорционально геометрии */
    stats.list.forEach(function (b) {
      if (!b.lengthManual || !b.segIds.length) return;
      var gsum = 0;
      b.segIds.forEach(function (sid) { gsum += rawLen[sid] || 0; });
      var totalPx = b.length * 1000 / scale;
      b.segIds.forEach(function (sid) {
        rawLen[sid] = gsum > 0 ? totalPx * ((rawLen[sid] || 0) / gsum) : totalPx / b.segIds.length;
      });
    });
    /* укладка жил по сырым сегментам — для отрисовки на канве */
    stats.rawList.forEach(function (st, idx) {
      var pack = braidPackWires(st.wires, cfg.pitch, cfg.alternate);
      var wmap = {};
      pack.entries.forEach(function (e) { wmap[e.w.id] = e; });
      var item = { index: idx + 1, st: st, pack: pack, wireMap: wmap };
      segMap[st.id] = item;
      rawList.push(item);
    });
    /* сводные данные и список участков — по логическим жгутам (изломы не дробят жгут) */
    stats.list.forEach(function (st, idx) {
      harnessLenM += st.length;
      var pack = braidPackWires(st.wires, cfg.pitch, cfg.alternate);
      var wmap = {};
      pack.entries.forEach(function (e) { wmap[e.w.id] = e; });
      var item = { index: idx + 1, st: st, pack: pack, wireMap: wmap };
      bundleMap[st.id] = item;
      list.push(item);
      if (st.wires.length) {
        segWithWires++;
        if (pack.layers.length > maxLayers) maxLayers = pack.layers.length;
        if (pack.outerD > maxOuterD) maxOuterD = pack.outerD;
      }
    });
    var byWire = {}, routed = 0, totalAxialM = 0, totalBraidM = 0, totalFinalM = 0, totalDeltaM = 0, braidWires = 0;
    project.wires.forEach(function (w) {
      var hp = hPath(hWireEndKey(w.a), hWireEndKey(w.b));
      var info = { w: w, routed: false, axialM: 0, factor: 1, braidM: 0, finalM: 0, deltaM: 0, deltaPct: 0, layerMin: null, layerMax: null, radiusMax: 0, Kmin: 1, Kmax: 1, segs: [] };
      if (hp) {
        routed++;
        var axialPx = 0, weighted = 0, axialM = 0, minL = null, maxL = null, maxR = 0, minK = Infinity, maxK = 0;
        hp.segs.forEach(function (sid) {
          var raw = rawLen[sid] || 0;
          var sd = segMap[sid];
          var e = sd ? sd.wireMap[w.id] : null;
          var kf = 1;
          if (e) {
            minL = (minL == null) ? e.layer : Math.min(minL, e.layer);
            maxL = (maxL == null) ? e.layer : Math.max(maxL, e.layer);
            if (e.radius > maxR) maxR = e.radius;
            kf = cfg.enabled ? e.factor : 1;
            if (e.factor < minK) minK = e.factor;
            if (e.factor > maxK) maxK = e.factor;
          }
          axialPx += raw;
          weighted += raw * kf;
          axialM += raw * scale / 1000;
          info.segs.push({ id: sid, layer: e ? e.layer : null, radius: e ? e.radius : 0, factor: kf, axialM: raw * scale / 1000 });
        });
        info.axialM = axialM;
        info.factor = axialPx > 0 ? weighted / axialPx : 1;
        info.braidM = info.axialM * info.factor;
        info.extraM = wireEndsExtraM(w);
        info.finalM = info.braidM * (1 + margin / 100) + info.extraM;
        info.deltaM = info.braidM - info.axialM;
        info.deltaPct = info.axialM > 0 ? (info.factor - 1) * 100 : 0;
        info.routed = true;
        info.layerMin = minL; info.layerMax = maxL; info.radiusMax = maxR;
        info.Kmin = isFinite(minK) ? minK : 1; info.Kmax = maxK || 1;
        if (info.factor > 1.0000001) braidWires++;
        totalAxialM += info.axialM;
        totalBraidM += info.braidM;
        totalFinalM += info.finalM;
        totalDeltaM += info.deltaM;
      }
      byWire[w.id] = info;
    });
    var data = {
      cfg: cfg, enabled: cfg.enabled, pitch: cfg.pitch, alternate: cfg.alternate, margin: margin, scale: scale,
      stats: stats, segMap: segMap, rawList: rawList, bundleMap: bundleMap, list: list, byWire: byWire, routed: routed, maxLayers: maxLayers,
      maxOuterD: maxOuterD, segmentsWithWires: segWithWires, harnessLenM: harnessLenM,
      totalAxialM: totalAxialM, totalBraidM: totalBraidM, totalFinalM: totalFinalM, totalDeltaM: totalDeltaM, braidWires: braidWires
    };
    _braidCache.key = key; _braidCache.data = data;
    return data;
  }
  function setBraidOption(name, val) {
    var b = braidCfg();
    if (name === 'enabled') b.enabled = !!val;
    else if (name === 'show') b.show = !!val;
    else if (name === 'alternate') b.alternate = !!val;
    else if (name === 'pitch') {
      var v = parseFloat(val);
      b.pitch = isFinite(v) ? Math.max(5, Math.min(500, v)) : 50;
    }
    projectDirty = true;
    scheduleAutosave();
    syncBraidInputs(document.activeElement);
    renderCanvas();
    renderStatus();
    updateBraidInspectorSummary();
    renderBraidResults();
    var ae = document.activeElement;
    if (ae && ae.closest && ae.closest('#braidModal') && state.viewMode === 'harness' && state.rightTab === 'props') renderInspector();
  }
  function syncBraidInputs(except) {
    var b = braidCfg();
    Array.prototype.forEach.call(document.querySelectorAll('[data-braid]'), function (el) {
      if (el === except) return;
      var n = el.getAttribute('data-braid');
      if (el.type === 'checkbox') el.checked = !!b[n];
      else if (n === 'pitch') el.value = b.pitch;
    });
    var map = { bmEnabled: 'enabled', bmShow: 'show', bmAlternate: 'alternate' };
    Object.keys(map).forEach(function (id) {
      var el = document.getElementById(id);
      if (el && el !== except) el.checked = !!b[map[id]];
    });
    var bp = document.getElementById('bmPitch');
    if (bp && bp !== except) bp.value = b.pitch;
  }

  /* ---------- поворот узлов жгутов (шаг 45°) и автоповорот вслед за жгутом ---------- */
  function hRotNorm(a) {
    a = Number(a) || 0;
    return ((Math.round(a / 45) * 45) % 360 + 360) % 360;
  }
  function hNodeRot(comp) {
    if (!comp) return 0;
    var h = project.harness;
    return hRotNorm(h && h.rot ? h.rot[comp.id] : 0);
  }
  function hNeighborDir(id) {
    var me = hNodeById(id);
    if (!me) return null;
    var nx = 0, ny = 0, cnt = 0;
    hSegments().forEach(function (s) {
      var oid = s.a === id ? s.b : (s.b === id ? s.a : null);
      if (!oid) return;
      var o = hNodeById(oid);
      if (!o) return;
      var dx = o.x - me.x, dy = o.y - me.y;
      if (!isFinite(dx) || !isFinite(dy)) return;
      var len = Math.sqrt(dx * dx + dy * dy);
      if (!isFinite(len) || len < 1) return;
      nx += dx / len; ny += dy / len; cnt++;
    });
    if (!cnt) return null;
    var mag = Math.sqrt(nx * nx + ny * ny);
    if (!isFinite(mag) || mag < 0.25) return null;
    return { x: nx / mag, y: ny / mag };
  }
  function desiredHarnessRot(comp) {
    if (!comp) return null;
    var dir = hNeighborDir(comp.id);
    if (!dir) return null;
    var deg;
    if (isConnNode(comp)) {
      deg = Math.atan2(-dir.x, dir.y) * 180 / Math.PI;
    } else {
      deg = Math.atan2(dir.y, dir.x) * 180 / Math.PI;
      deg = ((deg + 180) % 360) - 180;
      if (deg > 90) deg -= 180;
      if (deg <= -90) deg += 180;
    }
    if (!isFinite(deg)) return null;
    return hRotNorm(Math.round(deg / 45) * 45);
  }
  function harnessAutoOrient(ids, force) {
    var h = ensureHarness();
    if (!h.rot) h.rot = {};
    if (!h.auto) h.auto = {};
    var list = ids && ids.length ? ids : project.components.map(function (c) { return c.id; });
    var changed = false;
    list.forEach(function (id) {
      var c = compById(id);
      if (!c) return;
      var d = desiredHarnessRot(c);
      if (d == null) { if (h.auto[id] !== undefined) delete h.auto[id]; return; }
      if (force || h.auto[id] !== d) {
        h.auto[id] = d;
        if ((h.rot[id] || 0) !== d) { h.rot[id] = d; changed = true; }
      }
    });
    return changed;
  }
  function rotateHarnessSelection(dirOrMode) {
    var h = ensureHarness();
    var keys = Object.keys(state.sel || {});
    var ids = keys.filter(function (id) { return id[0] !== 'n' && id.indexOf('hs') !== 0 && compById(id); });
    if (!ids.length) return;
    var pre = serialize();
    ids.forEach(function (id) {
      var cur = hNodeRot(compById(id));
      var next;
      if (dirOrMode === 0 || dirOrMode === 'reset') next = 0;
      else next = hRotNorm(cur + (dirOrMode < 0 ? -45 : 45));
      h.rot[id] = next;
    });
    state.preDrag = pre;
    recordDrag();
    renderAll();
  }

  function bgFit() {
    var h = ensureHarness();
    if (!h.bg) return;
    pushHistory();
    var ratio = (h.bgH || 800) / (h.bgW || 1200);
    h.bgW = 1400;
    h.bgH = Math.round(1400 * ratio);
    h.bgX = 0;
    h.bgY = 0;
    renderAll();
    fitView();
  }

  /* ===================== rendering: canvas ===================== */
  var board = $('#board'), viewport = $('#viewport');
  function layerWires() { return $('#layerWires'); }
  function layerComps() { return $('#layerComps'); }
  function layerOverlay() { return $('#layerOverlay'); }

  function shortName(t, n) {
    t = String(t || '');
    return t.length > n ? t.slice(0, n - 1) + '…' : t;
  }
  var CUSTOM_KEY = 'sportwire.customTypes.v1';
  var CUSTOM_DEVICES_KEY = 'sportwire.customDevices.v1';
  var customDevices = [];
  function customIcon() {
    return R(5, 3, 30, 28, 's-box', 3) + C(13, 10, 1.8, 's-fill') + C(27, 10, 1.8, 's-fill') + C(13, 17, 1.8, 's-fill') + C(27, 17, 1.8, 's-fill') + C(13, 24, 1.8, 's-fill') + C(27, 24, 1.8, 's-fill') + L(0, 10, 5, 10) + L(35, 10, 40, 10);
  }
  var modalPhoto = null, modalSide = 'front';
  function pinoutSVG(pins, rows, cols, side, cell, maxW, cid) {
    cell = cell || 34;
    var n = pins.length;
    cols = Math.max(1, cols || n || 1);
    rows = Math.max(1, rows || Math.ceil(n / cols));
    if (rows * cols < n) rows = Math.ceil(n / cols);
    var pad = 8;
    var W = cols * cell + pad * 2, H = rows * cell + pad * 2;
    var sw = Math.min(W, maxW || 360);
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + sw + '" height="' + Math.round(sw * H / W) + '" preserveAspectRatio="xMidYMid meet">';
    for (var i = 0; i < n; i++) {
      var r = Math.floor(i / cols), cc = i % cols;
      var dc = side === 'back' ? cols - 1 - cc : cc;
      var x = pad + dc * cell + cell / 2, y = pad + r * cell + cell / 2;
      var rad = cell * 0.31;
      s += '<circle' + (cid ? ' class="face-cavity" data-fpin="' + cid + ':' + pins[i].id + '"' : '') + ' cx="' + x + '" cy="' + y + '" r="' + rad + '" fill="#101820" stroke="#ff9a4d" stroke-width="1.3"/>';
      s += '<text x="' + x + '" y="' + (y + cell * 0.1) + '" text-anchor="middle" fill="#e6eef7" font-family="Segoe UI,Inter,system-ui,sans-serif" font-size="' + Math.round(cell * 0.3) + '">' + esc(pins[i].id) + '</text>';
    }
    s += '</svg>';
    return s;
  }
  function parseTypePins() {
    var names = ($('#typePins').value || '').split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var n = Math.max(1, parseInt($('#typeCount').value, 10) || names.length || 1);
    var mode = $('#typeNumMode').value;
    var ids = [];
    for (var i = 0; i < n; i++) {
      if (mode === 'upper') ids.push(String.fromCharCode(65 + i));
      else if (mode === 'lower') ids.push(String.fromCharCode(97 + i));
      else ids.push(String(i + 1));
    }
    return ids.map(function (id, i) { return { id: id, name: (names[i] || '') }; });
  }
  function updateTypePreview() {
    var pins = parseTypePins();
    var rows = parseInt($('#typeRows').value, 10) || 1;
    var cols = parseInt($('#typeCols').value, 10) || Math.max(1, pins.length);
    if (rows * cols < pins.length) rows = Math.ceil(pins.length / cols);
    $('#typePinout').innerHTML = pins.length ? pinoutSVG(pins, rows, cols, modalSide, 34) : '<div class="spec-empty">Добавьте контакты</div>';
  }
  function gridLayout(n, rows, cols) {
    cols = Math.max(1, Math.min(cols || n || 1, 10));
    rows = Math.max(1, rows || Math.ceil(n / cols));
    while (rows * cols < n) cols++;
    var cw = 26, ch = 26, pad = 12;
    var hw = cols * cw + pad * 2;
    var hh = rows * ch + pad * 2;
    var w = 270;
    var h = FACE_TOP + n * FACE_ROW_H + FACE_BOTTOM;
    return {
      w: w, h: h, hx: 20, hy: 54, hw: hw, hh: hh, rows: rows, cols: cols, tableRows: n,
      cw: cw, ch: ch, pad: pad, previewW: hw, previewH: hh
    };
  }
  /* Шаблонный пользовательский компонент: копия компоновки TE 2389578-1/-2 или PDM30 / Link G4X Fury */
  function aiTemplateDefFromRec(rec) {
    var isS = rec.aiTemplate === 'ss34';
    var pins = (rec.pins || []).map(function (p) {
      var dir = (p.dir && typeof p.dir.x === 'number') ? p.dir : ((p.x != null && p.x < 236) ? { x: -1, y: 0 } : { x: 1, y: 0 });
      return { id: p.id, x: Number(p.x) || 0, y: Number(p.y) || 0, dir: dir, label: (p.label != null ? String(p.label) : String(p.id)),
        name: p.name || '', role: p.role || 'signal', color: p.color || '#9aa4ad', note: p.note || '' };
    });
    var coding = rec.coding === 2 ? 2 : 1;
    var def = {
      id: rec.id, name: rec.name, short: rec.name, cat: rec.cat || (isS ? 'Соединитель' : 'Управление'), prefix: rec.prefix || 'X',
      w: isS ? 300 : 430, h: 790, previewW: 472, previewH: 238, panel: true, face: true, table: true, tableW: 196,
      custom: rec.custom !== false, aiTemplate: rec.aiTemplate, coding: coding, baseTemplate: rec.baseTemplate || null, pins: pins,
      photo: rec.photo || null, view: rec.view || 'front', sym: function () { return ''; },
      pinDefaults: pins.reduce(function (o, p) { if (p.name) o[p.id] = p.name; return o; }, {})
    };
    if (isS) {
      def.ss34 = coding;
      def.icon = function () { try { return superSealMiniIcon(coding); } catch (e) { return ''; } };
      def.paletteIllo = function () { try { return superSealPaletteIllo(coding); } catch (e) { return ''; } };
    } else {
      def.icon = function () { try { var b = LIB[rec.baseTemplate === 'fury' ? 'fury' : 'pdm30']; return b && b.icon ? b.icon() : ''; } catch (e) { return ''; } };
      try {
        var bb = LIB[rec.baseTemplate === 'fury' ? 'fury' : 'pdm30'];
        if (bb && bb.paletteIllo) def.paletteIllo = function () { try { return LIB[rec.baseTemplate === 'fury' ? 'fury' : 'pdm30'].paletteIllo(); } catch (e) { return ''; } };
        /* группировка по току как у PDM30 — компактная карточка компонента */
        if (bb && bb.groups && bb.groups.length) def.groups = JSON.parse(JSON.stringify(bb.groups));
      } catch (e) { }
    }
    return def;
  }
  /* Компонент, созданный по загруженной 3D-модели: распиновка и вид сверху — из меша */
  function aiModelDefFromRec(rec) {
    var m = rec.aiModel || null;
    var pins = (rec.pins || []).map(function (p) {
      return { id: p.id, x: Number(p.x) || 0, y: Number(p.y) || 0, dir: (p.dir && typeof p.dir.x === 'number') ? p.dir : ((p.x != null && p.x < 236) ? { x: -1, y: 0 } : { x: 1, y: 0 }),
        label: (p.label != null ? String(p.label) : String(p.id)), name: p.name || '', role: p.role || 'signal', color: p.color || '#9aa4ad', note: p.note || '' };
    });
    var def = {
      id: rec.id, name: rec.name, short: rec.name, cat: rec.cat || 'Пользовательские', prefix: rec.prefix || 'X',
      w: 340, h: 790, previewW: 472, previewH: 238, panel: true, face: true, table: true, tableW: 196,
      custom: rec.custom !== false, aiTemplate: 'model', aiModel: m, pins: pins, photo: rec.photo || null, view: rec.view || 'front',
      viewSide: rec.flip ? 'front' : 'back',
      sym: function () { return ''; },
      pinDefaults: pins.reduce(function (o, p) { if (p.name) o[p.id] = p.name; return o; }, {})
    };
    if (m && m.vec && m.vec.pinout) { def.previewW = m.pinoutW; def.previewH = m.pinoutH; }
    if (m && m.vec && m.vec.top) {
      def.icon = function () {
        return '<svg x="2" y="2" width="36" height="30" viewBox="0 0 ' + m.topW + ' ' + m.topH + '" preserveAspectRatio="xMidYMid meet">' + aiModelVecBody(m, null, 'top', false) + '</svg>';
      };
      def.paletteIllo = function () {
        return '<svg x="4" y="4" width="112" height="76" viewBox="0 0 ' + m.topW + ' ' + m.topH + '" preserveAspectRatio="xMidYMid meet">' + aiModelVecBody(m, null, 'top', false) + '</svg>';
      };
    } else if (m && m.topImg) {
      def.icon = function () {
        var tw = 36, th = Math.max(10, Math.min(30, Math.round(tw * m.topH / m.topW)));
        return '<image x="2" y="' + round1(17 - th / 2) + '" width="' + tw + '" height="' + th + '" href="' + m.topImg + '" preserveAspectRatio="xMidYMid meet"/>';
      };
      def.paletteIllo = function () {
        return '<image x="6" y="6" width="108" height="72" href="' + m.topImg + '" preserveAspectRatio="xMidYMid meet"/>';
      };
    }
    /* v1.6.0: в плитке палитры TE / CORSA — 3D-рендер модели под углом вместо вида сверху */
    if (rec.isoImg) {
      def.isoImg = rec.isoImg;
      def.paletteIllo = function () {
        return '<image href="' + rec.isoImg + '" x="0" y="0" width="120" height="84" preserveAspectRatio="xMidYMid meet"/>';
      };
    }
    return def;
  }
  function defineCustomType(rec) {
    if (rec.aiTemplate === 'model') {
      var amDef = aiModelDefFromRec(rec);
      LIB[rec.id] = amDef;
      PREFIX[rec.id] = amDef.prefix;
      return amDef;
    }
    if (rec.aiTemplate === 'ss34' || rec.aiTemplate === 'pdm') {
      var aiDef = aiTemplateDefFromRec(rec);
      LIB[rec.id] = aiDef;
      PREFIX[rec.id] = aiDef.prefix;
      return aiDef;
    }
    var lay = gridLayout(rec.pins.length, rec.rows, rec.cols);
    var pins = rec.pins.map(function (p, i) {
      var r = Math.floor(i / lay.cols), c = i % lay.cols;
      var x = lay.hx + lay.pad + c * lay.cw + lay.cw / 2;
      var y = lay.hy + lay.pad + r * lay.ch + lay.ch / 2;
      var dir = c < lay.cols / 2 ? { x: -1, y: 0 } : { x: 1, y: 0 };
      return { id: p.id, x: x, y: y, dir: dir, label: p.id, name: p.name || '', role: 'signal',
        color: p.color || null, tx: lay.w - 6, ty: 27.5 + i * 10.6 };
    });
    var def = {
      id: rec.id, name: rec.name, short: rec.name, cat: rec.cat || 'Пользовательские', prefix: rec.prefix || 'X',
      w: lay.w, h: lay.h, panel: true, custom: true, face: true, grid: true, layout: lay,
      rows: lay.rows, cols: lay.cols, pins: pins,
      photo: rec.photo || null, view: rec.view || 'front',
      sym: function () { return ''; },
      pinDefaults: pins.reduce(function (o, p) { if (p.name) o[p.id] = p.name; return o; }, {})
    };
    /* характеристики разъёма из каталога/импорта (серия, допустимое сечение контакта) */
    if (rec.series) def.series = rec.series;
    if (rec.gaugeMin != null && isFinite(rec.gaugeMin)) def.gaugeMin = rec.gaugeMin;
    if (rec.gaugeMax != null && isFinite(rec.gaugeMax)) def.gaugeMax = rec.gaugeMax;
    def.icon = function () {
      if (def.photo) {
        return '<image href="' + def.photo + '" x="1" y="1" width="38" height="30" preserveAspectRatio="xMidYMid slice"/>' +
          '<rect x="1" y="1" width="38" height="30" rx="3" fill="none" stroke="#9fb1c4" stroke-width="1.2"/>';
      }
      var n = def.pins.length, c = Math.max(1, def.cols), r = Math.max(1, def.rows);
      var s = '';
      for (var i = 0; i < n; i++) {
        var rr = Math.floor(i / c), cc = i % c;
        if (rr >= r) break;
        var x = 6 + (cc + 0.5) * (28 / c), y = 5 + (rr + 0.5) * (24 / r);
        s += '<circle cx="' + x + '" cy="' + y + '" r="1.9" fill="#ff9a4d"/>';
      }
      return s;
    };
    LIB[rec.id] = def;
    PREFIX[rec.id] = def.prefix;
    return def;
  }
  /* Встроенные разъёмы TE / Corsa (и «Дополнительный PDM») — часть приложения, не пользовательские.
     Данные лежат в lib.js (BUILTIN_CONNECTOR_RECORDS); id те же, что были у «своих» — проекты открываются как раньше. */
  function registerBuiltinConnectors() {
    var recs = (typeof BUILTIN_CONNECTOR_RECORDS !== 'undefined' && BUILTIN_CONNECTOR_RECORDS) || [];
    recs.forEach(function (rec) {
      if (!rec || !rec.id || LIB[rec.id]) return;
      try {
        var d = defineCustomType(Object.assign({}, rec, { custom: false }));
        if (!d) return;
        d.custom = false;
        d.builtinConn = true;
        d.inPalette = true;
        if (rec.gaugeMin != null && isFinite(rec.gaugeMin)) d.gaugeMin = rec.gaugeMin;
        if (rec.gaugeMax != null && isFinite(rec.gaugeMax)) d.gaugeMax = rec.gaugeMax;
      } catch (e) { }
    });
  }
  function loadCustomTypes() {
    var applyStore = function (raw) {
      if (!raw) return;
      try {
        JSON.parse(raw).forEach(function (rec) {
          if (rec && rec.id && rec.pins && rec.pins.length && !LIB[rec.id]) defineCustomType(rec);
        });
      } catch (e) { }
    };
    var dedupeAi = function () {
      var seen = {}, changed = false;
      Object.keys(LIB).forEach(function (id) {
        var d = LIB[id];
        if (!d || !d.custom) return;
        if (!(d.aiTemplate || String(id).indexOf('custom_ai_') === 0)) return;
        var key = (d.aiModel && d.aiModel.filename ? ('3d|' + d.aiModel.filename + '|' + d.aiModel.tris) : ((d.aiTemplate || '') + '|' + d.pins.length)) + '|' + String(d.name || '').toLowerCase() + '|' + d.pins.length + '|' + ((d.pins[0] && d.pins[0].name) || '');
        if (seen[key]) { delete LIB[id]; delete PREFIX[id]; changed = true; }
        else seen[key] = id;
      });
      if (changed) { try { saveCustomTypes(); } catch (e) { } try { renderPalette(); } catch (e) { } }
    };
    var raw = null;
    try { raw = localStorage.getItem(CUSTOM_KEY); } catch (e) { }
    applyStore(raw);
    /* надёжная копия библиотеки в файле (host store): не теряется при быстром закрытии WebView2 */
    var finishLoad = function () { try { dedupeAi(); } catch (e) { } };
    try {
      if (typeof HOST !== 'undefined' && HOST.available) {
        HOST.call('storeLoad', { name: 'custom-types.json' }).then(function (txt) {
          if (txt) {
            applyStore(txt);
            try { renderPalette(); } catch (e) { }
          }
          finishLoad();
        }).catch(function () { finishLoad(); });
      } else finishLoad();
    } catch (e) { finishLoad(); }
  }
  function saveCustomTypes() {
    var arr = [];
    Object.keys(LIB).forEach(function (id) {
      var d = LIB[id];
      if (d.custom) arr.push({
        id: d.id, name: d.name, prefix: d.prefix, cat: d.cat,
        aiTemplate: d.aiTemplate || null, coding: d.coding || null, baseTemplate: d.baseTemplate || null,
        aiModel: d.aiModel || null,
        pins: d.pins.map(function (p) {
          return { id: p.id, name: p.name || '', label: p.label != null ? p.label : null, color: p.color || null, note: p.note || '',
            x: p.x, y: p.y, dir: p.dir || null, role: p.role || 'signal' };
        }),
        series: d.series || null, gaugeMin: d.gaugeMin != null ? d.gaugeMin : null, gaugeMax: d.gaugeMax != null ? d.gaugeMax : null,
        photo: d.photo || null, rows: Array.isArray(d.rows) ? 9 : d.rows, cols: Array.isArray(d.cols) ? 9 : d.cols, view: d.view,
        flip: d.viewSide === 'front'
      });
    });
    var rawCust = '';
    try { rawCust = JSON.stringify(arr); localStorage.setItem(CUSTOM_KEY, rawCust); } catch (e) { }
    try {
      if (rawCust && typeof HOST !== 'undefined' && HOST.available) {
        HOST.call('storeSave', { name: 'custom-types.json', content: rawCust }).catch(function () { });
      }
    } catch (e) { }
  }
  function openTypeModal() {
    $('#typeModal').hidden = false;
    $('#typeName').value = '';
    $('#typePrefix').value = 'X';
    if ($('#typeCat')) $('#typeCat').value = 'Пользовательские';
    $('#typePins').value = '';
    $('#typeCount').value = 4;
    $('#typeNumMode').value = 'num';
    modalPhoto = null;
    modalSide = 'front';
    var pp = $('#typePhotoPrev'); pp.src = ''; pp.hidden = true; $('#typePhotoClear').hidden = true;
    $('#typeRows').value = 1;
    $('#typeCols').value = 4;
    $('#typeFlip').textContent = 'Вид: спереди';
    updateTypePreview();
    setTimeout(function () { $('#typeName').focus(); }, 30);
  }
  function closeTypeModal() { $('#typeModal').hidden = true; }
  function createCustomType() {
    var name = ($('#typeName').value || '').trim();
    var prefix = ($('#typePrefix').value || 'X').trim().toUpperCase() || 'X';
    var pins = parseTypePins();
    if (!name || !pins.length) { toast('Укажите название и хотя бы один контакт', 'err'); return; }
    if (pins.length > 60) { toast('Слишком много контактов (максимум 60)', 'err'); return; }
    var cols = parseInt($('#typeCols').value, 10) || Math.max(1, pins.length);
    cols = Math.max(1, Math.min(20, cols));
    var rows = parseInt($('#typeRows').value, 10) || 1;
    rows = Math.max(Math.max(1, rows), Math.ceil(pins.length / cols));
    var cat = $('#typeCat') ? $('#typeCat').value : 'Пользовательские';
    var rec = { id: 'custom_' + Date.now().toString(36), name: name, prefix: prefix, cat: cat, pins: pins, photo: modalPhoto, rows: rows, cols: cols, view: modalSide };
    defineCustomType(rec);
    saveCustomTypes();
    closeTypeModal();
    renderPalette();
    toast('Компонент «' + name + '» добавлен в библиотеку', 'ok');
  }
  /* Корпус TE AMP SUPERSEAL 1.0 Plug Housing 34 pos (SINGLE) по чертежу TE C-2389578, лист 1:
     вид со стороны проводов — корпус с верхней защёлкой, нижним язычком и полем гнёзд 9/8/8/9.
     coding 1 — один вырез под нижним рядом (2389578-1), coding 2 — два выреза (2389578-2). */
  function superSealHousingSvg(cx, coding, inPrint) {
    var line = inPrint ? '#6f7c89' : '#48545f';
    var dim = inPrint ? '#9aa5b0' : '#3c4956';
    var s = '';
    s += '<rect x="' + (cx - 107) + '" y="43" width="214" height="144" rx="28" fill="none" stroke="' + line + '" stroke-width="1.6"/>';
    s += '<rect x="' + (cx - 102) + '" y="48" width="204" height="134" rx="24" fill="none" stroke="' + dim + '" stroke-width="1"/>';
    s += '<rect x="' + (cx - 96) + '" y="54" width="192" height="122" rx="20" fill="none" stroke="' + dim + '" stroke-width="1"/>';
    s += '<rect x="' + (cx - 111) + '" y="102" width="4" height="24" rx="2" fill="none" stroke="' + line + '" stroke-width="1.4"/>';
    s += '<rect x="' + (cx + 107) + '" y="102" width="4" height="24" rx="2" fill="none" stroke="' + line + '" stroke-width="1.4"/>';
    s += '<rect x="' + (cx - 48) + '" y="12" width="96" height="9" rx="4.5" fill="none" stroke="' + line + '" stroke-width="1.5"/>';
    s += '<rect x="' + (cx - 42) + '" y="20" width="84" height="36" rx="7" fill="none" stroke="' + line + '" stroke-width="1.5"/>';
    s += '<path d="M' + (cx - 31) + ' 56 V39 Q' + (cx - 31) + ' 27 ' + (cx - 19) + ' 27 H' + (cx + 19) + ' Q' + (cx + 31) + ' 27 ' + (cx + 31) + ' 39 V56" fill="none" stroke="' + line + '" stroke-width="1.3"/>';
    s += '<rect x="' + (cx - 19) + '" y="31" width="38" height="25" rx="1.5" fill="none" stroke="' + line + '" stroke-width="1.3"/>';
    s += '<line x1="' + (cx - 19) + '" y1="47" x2="' + (cx + 19) + '" y2="47" stroke="' + dim + '" stroke-width="1"/>';
    s += '<circle cx="' + cx + '" cy="39" r="4.5" fill="none" stroke="' + dim + '" stroke-width="1"/>';
    s += '<rect x="' + (cx - 77) + '" y="67" width="154" height="109" rx="14" fill="' + (inPrint ? 'none' : '#0c1218') + '" stroke="' + line + '" stroke-width="1.4"/>';
    s += '<rect x="' + (cx - 58) + '" y="67" width="16" height="9" rx="1.5" fill="none" stroke="' + line + '" stroke-width="1.3"/>';
    s += '<rect x="' + (cx + 42) + '" y="67" width="16" height="9" rx="1.5" fill="none" stroke="' + line + '" stroke-width="1.3"/>';
    s += '<rect x="' + (cx - 75) + '" y="95" width="6" height="14" rx="1.5" fill="none" stroke="' + dim + '" stroke-width="1.1"/>';
    s += '<rect x="' + (cx - 75) + '" y="123" width="6" height="15" rx="1.5" fill="none" stroke="' + dim + '" stroke-width="1.1"/>';
    s += '<rect x="' + (cx + 69) + '" y="95" width="6" height="14" rx="1.5" fill="none" stroke="' + dim + '" stroke-width="1.1"/>';
    s += '<rect x="' + (cx + 69) + '" y="123" width="6" height="15" rx="1.5" fill="none" stroke="' + dim + '" stroke-width="1.1"/>';
    if (coding === 2) {
      s += '<rect x="' + (cx - 33) + '" y="166" width="13" height="8" rx="1" fill="none" stroke="' + line + '" stroke-width="1.2"/>';
      s += '<rect x="' + (cx + 20) + '" y="166" width="13" height="8" rx="1" fill="none" stroke="' + line + '" stroke-width="1.2"/>';
    } else {
      s += '<rect x="' + (cx - 7) + '" y="166" width="14" height="8" rx="1" fill="none" stroke="' + line + '" stroke-width="1.2"/>';
    }
    s += '<path d="M' + (cx - 34) + ' 186 V195 Q' + (cx - 34) + ' 198.5 ' + (cx - 31) + ' 198.5 H' + (cx + 31) + ' Q' + (cx + 34) + ' 198.5 ' + (cx + 34) + ' 195 V186" fill="none" stroke="' + line + '" stroke-width="1.5"/>';
    s += '<rect x="' + (cx - 16) + '" y="186" width="9" height="4.5" rx="1" fill="none" stroke="' + dim + '" stroke-width="1.1"/>';
    s += '<rect x="' + (cx + 7) + '" y="186" width="9" height="4.5" rx="1" fill="none" stroke="' + dim + '" stroke-width="1.1"/>';
    return s;
  }
  function superSealSingleFaceIllo(c, def, inPrint) {
    var ink = inPrint ? '#1a2026' : '#dbe4ee';
    var front = c.viewSide === 'front';
    var cx = 236, coding = def.ss34 === 2 ? 2 : 1;
    var g = '<g>';
    g += superSealHousingSvg(cx, coding, inPrint);
    (def.pins || []).forEach(function (p) {
      var px = front ? 2 * cx - p.x : p.x;
      var nm = (c.pinNames && c.pinNames[p.id]) || p.name || '';
      g += '<circle class="face-cavity" data-fpin="' + c.id + ':' + p.id + '" cx="' + px + '" cy="' + p.y + '" r="8.2" fill="#0b1118" stroke="' + (p.color || '#5a6673') + '" stroke-width="2.2"><title>' + esc(p.id + (nm ? ' — ' + nm : '')) + '</title></circle>';
      g += '<text x="' + px + '" y="' + (p.y + 3.1) + '" text-anchor="middle" fill="#eff5fb" font-size="8.6" font-weight="700" font-family="Segoe UI,Inter,system-ui,sans-serif" pointer-events="none">' + esc(p.label) + '</text>';
    });
    g += '<text x="236" y="231" text-anchor="middle" fill="' + ink + '" font-size="9.5" font-weight="600" font-family="Segoe UI,Inter,system-ui,sans-serif">' + (coding === 2 ? 'B · TE 2389578-2' : 'A · TE 2389578-1') + '</text>';
    g += '</g>';
    return g;
  }
  function faceIllo(c, def, inPrint) {
    if (def.series) return deutschFaceIllo(c, def, inPrint);
    if (def.ss34) return superSealSingleFaceIllo(c, def, inPrint);
    var ink = inPrint ? '#1a2026' : '#dbe4ee';
    var front = c.viewSide === 'front';
    var g = '<g>';
    g += superSealHousingSvg(120, 1, inPrint);
    g += '<text x="120" y="231" text-anchor="middle" fill="' + ink + '" font-size="9.5" font-weight="600" font-family="Segoe UI,Inter,system-ui,sans-serif">A · TE 2389578-1</text>';
    g += superSealHousingSvg(351, 2, inPrint);
    g += '<text x="351" y="231" text-anchor="middle" fill="' + ink + '" font-size="9.5" font-weight="600" font-family="Segoe UI,Inter,system-ui,sans-serif">B · TE 2389578-2</text>';
    def.pins.forEach(function (p) {
      var cx = p.id.charAt(0) === 'A' ? 120 : 351;
      var px = front ? 2 * cx - p.x : p.x;
      var nm = (c.pinNames && c.pinNames[p.id]) || p.name || '';
      g += '<circle class="face-cavity" data-fpin="' + c.id + ':' + p.id + '" cx="' + px + '" cy="' + p.y + '" r="8.2" fill="#0b1118" stroke="' + (p.color || '#5a6673') + '" stroke-width="2.2"><title>' + esc(p.id + (nm ? ' — ' + nm : '')) + '</title></circle>';
      g += '<text x="' + px + '" y="' + (p.y + 3.1) + '" text-anchor="middle" fill="#eff5fb" font-size="8.6" font-weight="700" font-family="Segoe UI,Inter,system-ui,sans-serif" pointer-events="none">' + esc(p.label) + '</text>';
    });
    g += '</g>';
    return g;
  }
  function deutschSpecsText(def) {
    var d = def.deutschInfo || {};
    return (d.title || def.name) + ': ' + (d.contacts || '') + '. ' + (d.seal || '') +
      '. Корпуса TE: ' + (d.housings || '') + '. ' + (d.keying || '') + '. ' + (d.note || '');
  }
  function deutschInfoHtml(def, vs) {
    var d = def.deutschInfo;
    if (!d) return '';
    return '<p style="margin:8px 0 6px;font-size:10.5px;color:var(--dim)"><b>' + esc(d.title) + '</b>. ' +
      esc(d.contacts) + '. ' + esc(d.seal) + '.</p>' +
      '<p style="margin:0 0 6px;font-size:10.5px;color:var(--dim)"><b>Корпуса TE:</b> ' +
      esc(d.housings) + '. ' + esc(d.keying) + '.</p>' +
      '<p style="margin:0;font-size:10.5px;color:var(--dim)">' + esc(d.note) + ' ' +
      (vs === 'front' ? 'Включён вид спереди — зеркально.' : 'Включён вид сзади — со стороны проводов, как на чертеже TE.') + '</p>';
  }
  /* Точный контур треугольного корпуса DT 3P (по чертежу TE C-DT04-3P). */
  function deutschTriPath(cx, top, w, h) {
    function r(v) { return Math.round(v * 10) / 10; }
    var x0 = cx - w / 2, x1 = cx + w / 2, yb = top + h;
    return 'M' + r(x0 + w * 0.20) + ' ' + r(top) +
      ' Q' + r(cx) + ' ' + r(top - h * 0.035) + ' ' + r(x1 - w * 0.20) + ' ' + r(top) +
      ' Q' + r(x1 - w * 0.015) + ' ' + r(top + h * 0.02) + ' ' + r(x1) + ' ' + r(top + h * 0.17) +
      ' C' + r(x1) + ' ' + r(top + h * 0.56) + ' ' + r(cx + w * 0.27) + ' ' + r(yb - h * 0.15) + ' ' + r(cx + w * 0.085) + ' ' + r(yb - h * 0.025) +
      ' Q' + r(cx) + ' ' + r(yb + h * 0.025) + ' ' + r(cx - w * 0.085) + ' ' + r(yb - h * 0.025) +
      ' C' + r(cx - w * 0.27) + ' ' + r(yb - h * 0.15) + ' ' + r(x0) + ' ' + r(top + h * 0.56) + ' ' + r(x0) + ' ' + r(top + h * 0.17) +
      ' Q' + r(x0 + w * 0.015) + ' ' + r(top + h * 0.02) + ' ' + r(x0 + w * 0.20) + ' ' + r(top) + ' Z';
  }
  function deutschEMarkSvg(x, y, r, col, inPrint) {
    return '<g opacity="' + (inPrint ? '.86' : '.78') + '">' +
      '<circle cx="' + round1(x) + '" cy="' + round1(y) + '" r="' + round1(r) + '" fill="none" stroke="' + col + '" stroke-width=".65"/>' +
      '<text x="' + round1(x) + '" y="' + round1(y + r * 0.43) + '" text-anchor="middle" fill="' + col + '" font-size="' + round1(r * 1.28) + '" font-weight="700" font-family="Segoe UI,Inter,system-ui,sans-serif">E</text></g>';
  }
  /* Иллюстрация корпуса DEUTSCH DT/DTM/DTP по чертежам TE Connectivity:
     корпус с защёлкой и боковыми ушками, уплотнитель-громмет, гнёзда,
     маркировка DEUTSCH и знак E; при виде спереди — зеркально. */
  function deutschRenderIllo(c, def, inPrint, m) {
    var front = c.viewSide === 'front';
    var ink = inPrint ? '#1a2026' : '#e6eef8';
    var shellFill = inPrint ? '#ffffff' : '#172430';
    var shellStroke = inPrint ? '#1a2026' : '#8194a8';
    var shellHi = inPrint ? '#7c8995' : '#9bb0c5';
    var gromFill = inPrint ? '#ffffff' : (front ? '#1b2a39' : '#0b131b');
    var gromStroke = inPrint ? '#2f3a45' : '#52677b';
    var brandCol = inPrint ? '#4f5b67' : '#73889d';
    var holeFill = inPrint ? '#ffffff' : (front ? '#243548' : '#050a0f');
    var holeStroke = inPrint ? '#1a2026' : '#b9c9da';
    var g = '<g class="de-illo" data-series="' + esc(m.series) + '">';
    function r1(v) { return Math.round(v * 10) / 10; }
    m.feet.forEach(function (f) {
      g += '<rect x="' + r1(f.x) + '" y="' + r1(m.bodyY + m.bodyH - 1.6) + '" width="' + r1(f.w) + '" height="' + r1(m.footH + 2.4) + '" rx="1.4" fill="' + shellFill + '" stroke="' + shellStroke + '" stroke-width="1.2"/>';
    });
    var earY = m.earY, earH = m.earH, earW = m.earW;
    g += '<rect x="' + r1(m.bodyX - earW) + '" y="' + r1(earY) + '" width="' + r1(earW + 4) + '" height="' + r1(earH) + '" rx="2" fill="' + shellFill + '" stroke="' + shellStroke + '" stroke-width="1.25"/>';
    g += '<rect x="' + r1(m.bodyX + m.bodyW - 4) + '" y="' + r1(earY) + '" width="' + r1(earW + 4) + '" height="' + r1(earH) + '" rx="2" fill="' + shellFill + '" stroke="' + shellStroke + '" stroke-width="1.25"/>';
    g += '<line x1="' + r1(m.bodyX - earW * 0.48) + '" y1="' + r1(earY + 2.6) + '" x2="' + r1(m.bodyX - earW * 0.48) + '" y2="' + r1(earY + earH - 2.6) + '" stroke="' + brandCol + '" stroke-width=".8" stroke-linecap="round" opacity=".65"/>';
    g += '<line x1="' + r1(m.bodyX + m.bodyW + earW * 0.48) + '" y1="' + r1(earY + 2.6) + '" x2="' + r1(m.bodyX + m.bodyW + earW * 0.48) + '" y2="' + r1(earY + earH - 2.6) + '" stroke="' + brandCol + '" stroke-width=".8" stroke-linecap="round" opacity=".65"/>';
    var lx = m.cx - m.latchW / 2, ly = 0.8;
    g += '<rect x="' + r1(lx) + '" y="' + r1(ly) + '" width="' + r1(m.latchW) + '" height="' + r1(m.latchH + 3.8) + '" rx="3" fill="' + shellFill + '" stroke="' + shellStroke + '" stroke-width="1.35"/>';
    g += '<rect x="' + r1(m.cx - m.latchTopW / 2) + '" y="0.2" width="' + r1(m.latchTopW) + '" height="' + r1(Math.max(3.0, m.latchH * 0.32)) + '" rx="1.5" fill="' + shellFill + '" stroke="' + shellStroke + '" stroke-width="1.1"/>';
    var winW = Math.max(7, m.latchW * 0.48), winH = Math.max(2.8, m.latchH * 0.38);
    g += '<rect x="' + r1(m.cx - winW / 2) + '" y="' + r1(ly + m.latchH * 0.34) + '" width="' + r1(winW) + '" height="' + r1(winH) + '" rx="1.1" fill="' + (inPrint ? '#ffffff' : '#0a121a') + '" stroke="' + shellStroke + '" stroke-width=".9"/>';
    g += '<line x1="' + r1(m.cx - 2) + '" y1="' + r1(ly + 2.6) + '" x2="' + r1(m.cx + 2) + '" y2="' + r1(ly + 2.6) + '" stroke="' + brandCol + '" stroke-width=".7" opacity=".55"/>';
    if (m.shape === 'tri') {
      g += '<path d="' + deutschTriPath(m.cx, m.bodyY, m.bodyW, m.bodyH) + '" fill="' + shellFill + '" stroke="' + shellStroke + '" stroke-width="1.55" stroke-linejoin="round"/>';
    } else {
      g += '<rect x="' + r1(m.bodyX) + '" y="' + r1(m.bodyY) + '" width="' + r1(m.bodyW) + '" height="' + r1(m.bodyH) + '" rx="' + r1(m.bodyR) + '" fill="' + shellFill + '" stroke="' + shellStroke + '" stroke-width="1.55"/>';
      g += '<rect x="' + r1(m.bodyX + 2.0) + '" y="' + r1(m.bodyY + 2.0) + '" width="' + r1(m.bodyW - 4.0) + '" height="' + r1(m.bodyH - 4.0) + '" rx="' + r1(Math.max(3, m.bodyR - 2.2)) + '" fill="none" stroke="' + shellHi + '" stroke-width=".65" opacity="' + (inPrint ? '.55' : '.5') + '"/>';
    }
    if (m.shape === 'tri') {
      g += '<path d="' + deutschTriPath(m.cx, m.gromY, m.gromW, m.gromH) + '" fill="' + gromFill + '" stroke="' + gromStroke + '" stroke-width="1.15" stroke-linejoin="round"/>';
      g += '<path d="' + deutschTriPath(m.cx, m.gromY + 1.8, m.gromW - 4.4, m.gromH - 3.6) + '" fill="none" stroke="' + gromStroke + '" stroke-width=".55" opacity=".6"/>';
    } else {
      g += '<rect x="' + r1(m.gromX) + '" y="' + r1(m.gromY) + '" width="' + r1(m.gromW) + '" height="' + r1(m.gromH) + '" rx="' + r1(m.gromR) + '" fill="' + gromFill + '" stroke="' + gromStroke + '" stroke-width="1.15"/>';
      g += '<rect x="' + r1(m.gromX + 1.7) + '" y="' + r1(m.gromY + 1.7) + '" width="' + r1(m.gromW - 3.4) + '" height="' + r1(m.gromH - 3.4) + '" rx="' + r1(Math.max(3, m.gromR - 1.4)) + '" fill="none" stroke="' + gromStroke + '" stroke-width=".55" opacity=".6"/>';
    }
    if (front) {
      if (m.gromH >= 20) {
        var kw = Math.min(12, Math.max(7, m.gromW * 0.18));
        g += '<rect x="' + r1(m.cx - kw / 2) + '" y="' + r1(m.bodyY + 4.6) + '" width="' + r1(kw) + '" height="2.4" rx="1.2" fill="' + (inPrint ? '#ffffff' : '#0b131b') + '" stroke="' + gromStroke + '" stroke-width=".55"/>';
      }
      if (m.shape !== 'tri') {
        var ky = m.bodyY + m.bodyH * 0.5;
        g += '<line x1="' + r1(m.gromX + 3.4) + '" y1="' + r1(ky - 4.5) + '" x2="' + r1(m.gromX + 3.4) + '" y2="' + r1(ky + 4.5) + '" stroke="' + gromStroke + '" stroke-width=".8" opacity=".7"/>';
        g += '<line x1="' + r1(m.gromX + m.gromW - 3.4) + '" y1="' + r1(ky - 4.5) + '" x2="' + r1(m.gromX + m.gromW - 3.4) + '" y2="' + r1(ky + 4.5) + '" stroke="' + gromStroke + '" stroke-width=".8" opacity=".7"/>';
      }
    }
    var brand = '<g class="de-brand" pointer-events="none" opacity="' + (inPrint ? '.86' : '.72') + '">';
    if (m.n >= 8) {
      var topId = m.slots[0].filter(function (v) { return v != null; })[0];
      var lastSlots = m.slots[m.slots.length - 1];
      var botId = lastSlots.filter(function (v) { return v != null; })[0];
      var yT = m.cells[String(topId)] ? m.cells[String(topId)].y : m.cx;
      var yB = m.cells[String(botId)] ? m.cells[String(botId)].y : m.cx;
      var midY = (yT + yB) / 2;
      var gap = m.py - 2 * (m.r + 0.9);
      if (gap >= 2.4) {
        var fs = Math.min(4.0, Math.max(2.6, gap * 0.78));
        var tw = fs * 4.4;
        brand += '<text x="' + r1(m.cx + 1.5) + '" y="' + r1(midY + fs * 0.35) + '" text-anchor="middle" fill="' + brandCol + '" font-size="' + r1(fs) + '" font-weight="700" letter-spacing=".3" font-family="Segoe UI,Inter,Arial,sans-serif">DEUTSCH</text>';
        if (m.gromW >= 44) brand += deutschEMarkSvg(m.cx - tw / 2 - 3.6, midY, Math.max(2.0, fs * 0.62), brandCol, inPrint);
      }
    } else if (m.n === 3 && m.shape === 'tri') {
      var c1 = m.cells['1'], c3 = m.cells['3'];
      var ey = (c1 && c3) ? (c1.y + c1.y + c3.y) / 3 : m.bodyY + m.bodyH / 2;
      brand += deutschEMarkSvg(m.cx, ey, Math.max(2.6, m.r * 0.52), brandCol, inPrint);
    } else if (m.n === 2) {
      var cy2 = m.cells['1'] ? m.cells['1'].y : m.bodyY + m.bodyH / 2;
      var fs2 = Math.min(3.2, Math.max(2.4, m.gromH * 0.13));
      brand += '<text x="' + r1(m.gromX + 3.4) + '" y="' + r1(cy2) + '" transform="rotate(-90 ' + r1(m.gromX + 3.4) + ' ' + r1(cy2) + ')" text-anchor="middle" fill="' + brandCol + '" font-size="' + r1(fs2) + '" font-weight="700" letter-spacing=".25" font-family="Segoe UI,Inter,Arial,sans-serif">DEUTSCH</text>';
      if (m.gromW >= 36) brand += deutschEMarkSvg(m.gromX + m.gromW - 3.0, cy2, Math.min(1.9, m.r * 0.36), brandCol, inPrint);
    } else if (m.cols === 2 && m.rows >= 2) {
      var firstId = m.slots[0][0];
      var yTop = m.cells[String(firstId)] ? m.cells[String(firstId)].y : m.cx;
      var lastId = m.slots[m.slots.length - 1][0];
      var yBot = m.cells[String(lastId)] ? m.cells[String(lastId)].y : yTop;
      var midYV = (yTop + yBot) / 2;
      var gapX = m.px - 2 * (m.r + 0.9);
      if (gapX >= 2.2) {
        var fsV = Math.min(4.0, Math.max(2.6, gapX * 0.64));
        var tyV = m.rows >= 3 ? midYV - 1.5 : midYV;
        brand += '<text x="' + r1(m.cx) + '" y="' + r1(tyV) + '" transform="rotate(-90 ' + r1(m.cx) + ' ' + r1(tyV) + ')" text-anchor="middle" fill="' + brandCol + '" font-size="' + r1(fsV) + '" font-weight="700" letter-spacing=".2" font-family="Segoe UI,Inter,Arial,sans-serif">DEUTSCH</text>';
        if (m.rows >= 3) brand += deutschEMarkSvg(m.cx, midYV + fsV * 3.7, Math.min(2.7, fsV * 0.68), brandCol, inPrint);
      }
    }
    brand += '</g>';
    g += brand;
    def.pins.forEach(function (p) {
      var cell = m.cells[String(p.id)];
      if (!cell) return;
      var x = front ? 2 * m.cx - cell.x : cell.x;
      var y = cell.y;
      var nm = pinDisplayName(c, p.id);
      var idLen = String(p.id).length;
      var fs = idLen > 1 ? Math.max(4.5, Math.min(5.8, m.r * 1.3)) : Math.max(5.8, Math.min(7.8, m.r * 1.5));
      var ty = y + fs * 0.35;
      g += '<circle cx="' + r1(x) + '" cy="' + r1(y) + '" r="' + r1(m.r + 0.9) + '" fill="none" stroke="' + gromStroke + '" stroke-width=".7" opacity=".8" pointer-events="none"/>';
      g += '<circle class="face-cavity" data-fpin="' + c.id + ':' + p.id + '" cx="' + r1(x) + '" cy="' + r1(y) + '" r="' + r1(m.r) + '" fill="' + holeFill + '" stroke="' + holeStroke + '" stroke-width="1.35"><title>' + esc(p.id + (nm ? ' — ' + nm : '')) + '</title></circle>';
      if (front && !inPrint) {
        g += '<circle cx="' + r1(x) + '" cy="' + r1(y) + '" r="' + r1(m.r * 0.58) + '" fill="none" stroke="' + holeStroke + '" stroke-width=".55" opacity=".7" pointer-events="none"/>';
        g += '<rect x="' + r1(x - Math.max(0.9, m.r * 0.16)) + '" y="' + r1(y - m.r * 0.36) + '" width="' + r1(Math.max(1.8, m.r * 0.32)) + '" height="' + r1(m.r * 0.72) + '" rx=".5" fill="#d9b36b" opacity=".5" pointer-events="none"/>';
      } else if (!inPrint) {
        g += '<circle cx="' + r1(x) + '" cy="' + r1(y) + '" r="' + r1(Math.max(1, m.r - 1.35)) + '" fill="none" stroke="' + gromStroke + '" stroke-width=".45" opacity=".55" pointer-events="none"/>';
      }
      g += '<text x="' + r1(x) + '" y="' + r1(ty) + '" text-anchor="middle" fill="' + ink + '" font-size="' + r1(fs) + '" font-weight="700" font-family="Segoe UI,Inter,system-ui,sans-serif" pointer-events="none">' + esc(p.id) + '</text>';
    });
    g += '</g>';
    return g;
  }
  /* Иллюстрация корпуса DEUTSCH DT / DTM / DTP в поле 472×238 (как у PDM30). */
  function deutschFaceIllo(c, def, inPrint) {
    var m = compactDeutschMeta(def);
    var h = def.housing || {};
    var ink = inPrint ? '#1a2026' : '#dbe4ee';
    var dim = inPrint ? '#3f4a55' : '#8ea0b6';
    var maxW = 320, maxH = 178;
    var sc = Math.min(maxW / m.totalW, maxH / m.totalH, 4.2);
    var x = (472 - m.totalW * sc) / 2;
    var y = 14 + (maxH - m.totalH * sc) / 2;
    var g = '<g transform="translate(' + round1(x) + ',' + round1(y) + ') scale(' + (Math.round(sc * 100) / 100) + ')">' + deutschRenderIllo(c, def, inPrint, m) + '</g>';
    g += '<text x="236" y="220" text-anchor="middle" fill="' + ink + '" font-size="11" font-weight="600" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(h.partLine || '') + '</text>';
    g += '<text x="236" y="234" text-anchor="middle" fill="' + dim + '" font-size="8.4" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(h.contactLine || '') + '</text>';
    return g;
  }
  /* Вид сверху на разъёмы DEUTSCH DT/DTM/DTP для вкладки «Жгуты» (по чертежам TE Connectivity:
     DTM06-12SX — 30,10 × 15,24 мм; DT06-2S/4S; DT06-08SX/12SX; DTP04-4P — 47,27 мм).
     Сверху видны корпус, рифлёный передний уплотнитель, задний колпачок/уплотнитель и защёлка. */
  function deutschHarnessTopDims(series, n) {
    var w, l;
    if (series === 'DTM') {
      if (n === 2) { w = 21; l = 38; }
      else if (n === 3 || n === 4) { w = 23; l = 40; }
      else if (n === 6) { w = 24; l = 42; }
      else if (n === 8) { w = 25; l = 44; }
      else { w = 27; l = 48; }
    } else if (series === 'DTP') {
      if (n === 2) { w = 29; l = 50; }
      else { w = 33; l = 58; }
    } else {
      if (n === 2) { w = 25; l = 44; }
      else if (n === 3) { w = 29; l = 45; }
      else if (n === 4) { w = 30; l = 47; }
      else if (n === 6) { w = 31; l = 49; }
      else if (n === 8) { w = 32; l = 48; }
      else { w = 35; l = 52; }
    }
    var cy = -20;
    return { w: w, l: l, top: cy - l / 2, bot: cy + l / 2 };
  }
  function deutschHarnessSvg(n, def, inPrint) {
    var series = def.series || 'DT';
    n = n || def.positions || def.pins.length;
    var c = tpColors(inPrint, '#ff9a4d');
    var dm = deutschHarnessTopDims(series, n);
    var w = dm.w, l = dm.l, top = dm.top, bot = dm.bot;
    var g = '<g class="h-de-top">';
    var bodyR = 6;
    var capW, capH, bodyH;
    if (series === 'DTP') {
      capW = w * 1.04; capH = Math.round(l * 0.21); bodyH = l - capH;
    } else if (series === 'DTM') {
      capW = w * 0.80; capH = Math.max(8, Math.round(l * 0.20)); bodyH = l - capH;
    } else {
      capW = w * 0.82; capH = Math.max(8, Math.round(l * 0.17)); bodyH = l - capH;
    }
    g += tpRect(-capW / 2, top + bodyH - 3, capW, capH + 3, series === 'DTP' ? 4 : 3.5, c.bg2, c.st, 1.3);
    if (series === 'DTP') {
      g += tpLine(-capW / 2 + 3, top + bodyH + 2.2, capW / 2 - 3, top + bodyH + 2.2, c.dm, 0.9, 'round', '.8');
      g += tpLine(-capW / 2 + 3, bot - 3.2, capW / 2 - 3, bot - 3.2, c.dm, 0.9, 'round', '.8');
    } else {
      g += tpLine(-capW * 0.30, bot - 3.6, capW * 0.30, bot - 3.6, c.dm, 0.9, 'round', '.75');
      if (series === 'DT') g += tpLine(-capW * 0.30, bot - 6.0, capW * 0.30, bot - 6.0, c.dm, 0.9, 'round', '.55');
    }
    g += tpRect(-w / 2, top, w, bodyH, bodyR, c.bg2, c.st, 1.5);
    if (series !== 'DTM') {
      var ribW = w * 0.78;
      var ribN = series === 'DTP' ? 2 : 3;
      for (var ri = 0; ri < ribN; ri++) {
        var ry = top + 4.7 + ri * 2.5;
        g += tpLine(-ribW / 2, ry, ribW / 2, ry, c.dm, 1.0, 'round', '.9');
      }
    }
    if (series === 'DTM') {
      var sy = top + 6.2, sh = Math.min(8.5, bodyH * 0.24), sw = Math.max(3.6, w * 0.16);
      g += tpRect(-w * 0.33 - sw / 2, sy, sw, sh, sw / 2, c.bg, c.st, 1.05);
      g += tpRect(w * 0.33 - sw / 2, sy, sw, sh, sw / 2, c.bg, c.st, 1.05);
      var lx = -w * 0.21, lw = w * 0.42, ly = top + 11.0, lh = Math.max(8, bodyH * 0.32);
      g += tpRect(lx, ly, lw, lh, 3, c.bg3, c.st, 1.1);
      var tw = Math.max(5.5, w * 0.20), tx = -tw / 2, ty = ly + lh - 0.6, th = Math.max(7, top + bodyH - 5 - ty);
      g += tpRect(tx, ty, tw, th, 2, c.bg, c.st, 1.1);
      g += tpRect(tx - 5.0, ty + 2.0, 3.0, 3.2, 1, c.bg, c.dm, 0.9);
      g += tpRect(tx + tw + 2.0, ty + 2.0, 3.0, 3.2, 1, c.bg, c.dm, 0.9);
    } else if (series === 'DTP') {
      var dl = w * 0.46, dh = Math.max(11, bodyH * 0.40), dx = -dl / 2, dy = top + bodyH * 0.30;
      g += tpRect(dx, dy, dl, dh, 3.5, c.bg3, c.st, 1.2);
      g += tpRect(-dl * 0.30, dy + dh * 0.26, dl * 0.60, dh * 0.42, 2, c.bg2, c.dm, 0.9);
      g += tpLine(-dl * 0.20, dy + dh * 0.40, dl * 0.20, dy + dh * 0.40, c.dm, 0.9, 'round', '.8');
      g += tpLine(-dl * 0.20, dy + dh * 0.54, dl * 0.20, dy + dh * 0.54, c.dm, 0.9, 'round', '.8');
      g += tpRect(-w / 2 - 2.0, top + bodyH * 0.22, 2.4, 6.5, 1.2, c.bg, c.st, 1.1);
      g += tpRect(w / 2 - 0.4, top + bodyH * 0.22, 2.4, 6.5, 1.2, c.bg, c.st, 1.1);
      g += tpRect(-w / 2 - 2.0, top + bodyH * 0.62, 2.4, 6.5, 1.2, c.bg, c.st, 1.1);
      g += tpRect(w / 2 - 0.4, top + bodyH * 0.62, 2.4, 6.5, 1.2, c.bg, c.st, 1.1);
    } else {
      var dtY = top + bodyH * 0.57;
      g += '<text x="0" y="0" transform="translate(0,' + round1(dtY) + ') rotate(-90)" text-anchor="middle" fill="' + c.dm + '" font-size="5.4" font-weight="600" letter-spacing=".4" font-family="Segoe UI,Inter,Arial,sans-serif" opacity=".9">' + esc(series + ' ' + n + 'P') + '</text>';
    }
    g += '<path class="h-conn-stub" d="M0 ' + round1(bot) + ' V44"/>';
    g += '<circle class="h-conn-dot" cx="0" cy="44" r="2.2"/>';
    g += '</g>';
    return g;
  }
  function faceSideTexts(c) {
    var front = c.viewSide === 'front';
    return {
      front: front,
      title: front ? 'Смотреть спереди (зеркально)' : 'Смотреть сзади (со стороны проводов)',
      sub: front ? 'Счёт номеров: справа налево' : 'Счёт номеров: слева направо'
    };
  }
  function faceSideLegendHtml(c) {
    var t = faceSideTexts(c);
    return '<div class="side-legend clickable" data-flip-side="' + c.id + '" role="button" title="Нажмите, чтобы сменить вид: со стороны проводов / со стороны пинов"><span class="sl-arrow">' + (t.front ? '←' : '→') + '</span><span class="sl-txt"><b>' + esc(t.title) + '</b><i>' + esc(t.sub) + '</i></span></div>';
  }
  function wirePathCalloutSvg(c, p, w, txt, textY, lineY) {
    if (!txt) return '';
    var s = '';
    if (pinAttachedLeft(c, p, w)) {
      s += '<text x="' + (w + 3) + '" y="' + textY + '" fill="#ffd166" font-size="7" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(txt) + '</text>';
      s += '<line x1="' + (w + 8) + '" y1="' + lineY + '" x2="' + (w + 1) + '" y2="' + lineY + '" stroke="#ffd166" stroke-width="1"/>';
      s += '<line x1="' + (w + 1) + '" y1="' + lineY + '" x2="' + (w + 5) + '" y2="' + (lineY - 3) + '" stroke="#ffd166" stroke-width="1"/>';
      s += '<line x1="' + (w + 1) + '" y1="' + lineY + '" x2="' + (w + 5) + '" y2="' + (lineY + 3) + '" stroke="#ffd166" stroke-width="1"/>';
    } else {
      var dw = txt.length * 4.2 + 6;
      s += '<text x="' + (-dw + 3) + '" y="' + textY + '" fill="#ffd166" font-size="7" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(txt) + '</text>';
      s += '<line x1="-8" y1="' + lineY + '" x2="-1" y2="' + lineY + '" stroke="#ffd166" stroke-width="1"/>';
      s += '<line x1="-1" y1="' + lineY + '" x2="-5" y2="' + (lineY - 3) + '" stroke="#ffd166" stroke-width="1"/>';
      s += '<line x1="-1" y1="' + lineY + '" x2="-5" y2="' + (lineY + 3) + '" stroke="#ffd166" stroke-width="1"/>';
    }
    return s;
  }
  function toggleFaceSide(id) {
    var c = compById(id);
    if (!c) return false;
    var def = LIB[c.type];
    if (!(def && def.face && !def.grid)) return false;
    var pre = serialize();
    c.viewSide = (c.viewSide === 'front') ? 'back' : 'front';
    state.preDrag = pre;
    recordDrag();
    renderAll();
    var hpf = document.getElementById('hPinout');
    if (hpf && !hpf.hidden && state.hPinoutId === c.id) openHPinout(c.id);
    return true;
  }
  var PIN_ILLO_SC = 0.68;
  var PIN_ILLO_TOGGLE_SZ = 20;
  var PIN_ILLO_TOGGLE_TOP = 21;
  var PIN_ILLO_TOP_OFF = 8;
  function compactFaceRightEdge(def, iw) {
    if (def && def.series) {
      var dm = compactDeutschMeta(def);
      return Math.round((iw - dm.totalW) / 2) + dm.totalW;
    }
    return iw;
  }
  function faceSideLegendSvg(c, rightEdge, inPrint) {
    if (inPrint) return '';
    var front = c.viewSide === 'front';
    var bx = round1(rightEdge - PIN_ILLO_TOGGLE_SZ), by = -PIN_ILLO_TOGGLE_TOP;
    var ink = '#c9d6e4', acc = '#ff9a4d', line = '#5d7085';
    var s = '<g class="pin-illo-legend clickable" data-flip-side="' + c.id + '" data-side="' + (front ? 'front' : 'back') + '" role="button" aria-label="Сменить обзор: со стороны проводов / со стороны пинов">';
    s += '<title>Сменить обзор: со стороны проводов / со стороны пинов</title>';
    s += '<rect class="side-toggle-bg" x="' + bx + '" y="' + by + '" width="' + PIN_ILLO_TOGGLE_SZ + '" height="' + PIN_ILLO_TOGGLE_SZ + '" rx="5.5" fill="' + (inPrint ? 'none' : '#0a0f16') + '" stroke="' + line + '" stroke-width="1"/>';
    s += '<g class="side-toggle-ico">';
    /* Разъём в профиль: корпус, ответная часть слева, защёлка сверху, уплотнитель и провода справа. */
    s += '<rect x="' + (bx + 4.0) + '" y="' + (by + 10.2) + '" width="7.6" height="5.2" rx="1.5" fill="none" stroke="' + ink + '" stroke-width="1.15"/>';
    s += '<rect x="' + (bx + 2.6) + '" y="' + (by + 11.8) + '" width="1.7" height="2.0" rx=".5" fill="none" stroke="' + ink + '" stroke-width="1.05"/>';
    s += '<path d="M' + (bx + 5.9) + ' ' + (by + 10.2) + ' V' + (by + 8.4) + ' H' + (bx + 9.7) + ' V' + (by + 10.2) + '" fill="none" stroke="' + ink + '" stroke-width="1.15" stroke-linejoin="round"/>';
    s += '<rect x="' + (bx + 11.4) + '" y="' + (by + 11.0) + '" width="1.35" height="3.6" rx=".55" fill="none" stroke="' + ink + '" stroke-width="1.05"/>';
    s += '<path d="M' + (bx + 12.75) + ' ' + (by + 11.9) + ' H' + (bx + 15.4) + ' M' + (bx + 12.75) + ' ' + (by + 13.8) + ' H' + (bx + 16.0) + '" fill="none" stroke="' + ink + '" stroke-width="1.05" stroke-linecap="round"/>';
    /* Стрелка указывает на текущую сторону обзора: назад (провода справа) — вправо, вперёд (пины слева) — влево. */
    if (front) {
      s += '<path d="M' + (bx + 16.4) + ' ' + (by + 4.9) + ' H' + (bx + 3.4) + ' M' + (bx + 6.0) + ' ' + (by + 2.8) + ' L' + (bx + 3.4) + ' ' + (by + 4.9) + ' L' + (bx + 6.0) + ' ' + (by + 7.0) + '" fill="none" stroke="' + acc + '" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>';
    } else {
      s += '<path d="M' + (bx + 3.6) + ' ' + (by + 4.9) + ' H' + (bx + 16.6) + ' M' + (bx + 14.0) + ' ' + (by + 2.8) + ' L' + (bx + 16.6) + ' ' + (by + 4.9) + ' L' + (bx + 14.0) + ' ' + (by + 7.0) + '" fill="none" stroke="' + acc + '" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>';
    }
    s += '</g></g>';
    return s;
  }
  function compactPdmMeta() {
    return { w: 200, h: 64, blockW: 96, gap: 8, r: 4.5, pitchX: 10.6, pitchY: 11.8, row0: 21.2, rows: [9, 8, 8, 9] };
  }
  function compactDeutschMeta(def) {
    var series = def.series || 'DT';
    var n = (def.positions != null ? def.positions : def.pins.length);
    var st = (typeof DEUTSCH_SERIES !== 'undefined' && DEUTSCH_SERIES[series]) || null;
    var lay = (typeof deutschLayout === 'function') ? deutschLayout(n) : { cols: 2, rows: Math.max(1, Math.ceil(n / 2)), slots: [] };
    var dense = n >= 8;
    var cfg;
    if (series === 'DTM') {
      cfg = { r: dense ? 3.55 : (n <= 2 ? 4.3 : 4.0), gapX: dense ? 2.4 : (n <= 2 ? 3.2 : 6.2), gapY: dense ? 5.8 : (n <= 2 ? 5.8 : 5.0), wall: 3.8, padX: dense ? 5.2 : 6.0, padY: dense ? 5.2 : (n <= 2 ? 6.5 : 5.4), earW: 3.0, latchH: 9.2, footH: 2.8, bodyR: 8.5 };
    } else if (series === 'DTP') {
      cfg = { r: 6.2, gapX: n === 2 ? 4.2 : 8.2, gapY: 6.8, wall: 5.2, padX: 7.2, padY: 7.0, earW: 4.8, latchH: 12.0, footH: 3.8, bodyR: 12.0 };
    } else {
      cfg = { r: dense ? 4.15 : (n <= 2 ? 5.2 : 4.75), gapX: dense ? 2.7 : (n <= 2 ? 3.6 : 7.2), gapY: dense ? 6.2 : (n <= 2 ? 6.0 : 5.4), wall: 4.6, padX: dense ? 6.0 : 6.8, padY: dense ? 5.8 : (n <= 2 ? 7.0 : 5.8), earW: 3.8, latchH: 10.5, footH: 3.3, bodyR: 10.5 };
    }
    var r = cfg.r, px = 2 * r + cfg.gapX, py = 2 * r + cfg.gapY;
    var cols = Math.max(1, lay.cols), rows = Math.max(1, lay.rows);
    var shape = (series === 'DT' && n === 3) ? 'tri' : 'rect';
    var spanX = cols > 1 ? (cols - 1) * px + 2 * r : 2 * r;
    var spanY = rows > 1 ? (rows - 1) * py + 2 * r : 2 * r;
    if (shape === 'tri') { spanX = px + 2 * r; spanY = py * 0.86 + 2 * r; }
    var padX = shape === 'tri' ? 8.4 : cfg.padX;
    var padY = shape === 'tri' ? 9.0 : cfg.padY;
    var gromW = spanX + 2 * padX;
    var gromH = spanY + 2 * padY;
    if (shape === 'tri') gromW = Math.max(gromW, 42);
    var wall = cfg.wall;
    var bodyW = gromW + 2 * wall;
    var bodyH = gromH + 2 * wall;
    if (shape === 'tri') bodyH = Math.max(bodyH, 55);
    var sideOut = cfg.earW + 1.2;
    var totalW = Math.ceil(bodyW + 2 * sideOut);
    var cx = totalW / 2;
    var bodyX = (totalW - bodyW) / 2;
    var latchH = cfg.latchH;
    var bodyY = latchH + 1.4;
    var footH = cfg.footH;
    var totalH = Math.ceil(bodyY + bodyH + footH + 1.4);
    var gromX = cx - gromW / 2;
    var gromY = bodyY + wall;
    var cells = {};
    if (shape === 'tri') {
      var ty0 = bodyY + wall + padY + r * 0.9;
      cells['1'] = { x: cx - px / 2, y: ty0 };
      cells['2'] = { x: cx + px / 2, y: ty0 };
      cells['3'] = { x: cx, y: ty0 + py * 0.86 };
    } else {
      var y0 = gromY + padY + r;
      for (var ri = 0; ri < lay.slots.length; ri++) {
        var row = lay.slots[ri];
        var k = row.length;
        var yy = y0 + ri * py;
        for (var ci = 0; ci < k; ci++) {
          var id = row[ci];
          if (id == null) continue;
          cells[String(id)] = { x: cx + (ci - (k - 1) / 2) * px, y: yy };
        }
      }
    }
    var earY = bodyY + bodyH * (shape === 'tri' ? 0.34 : (n <= 2 ? 0.34 : 0.30));
    var earH = shape === 'tri' ? Math.max(12, Math.min(17, bodyH * 0.28)) : Math.max(11, Math.min(20, bodyH * 0.34));
    var latchW = Math.min(34, Math.max(16, bodyW * (shape === 'tri' ? 0.54 : 0.46)));
    var latchTopW = Math.max(9, latchW * 0.4);
    var footW = Math.max(5.5, bodyW * 0.14);
    var footOff = bodyW * 0.31;
    var feet = [];
    if (series === 'DTP') {
      feet.push({ x: cx - footW * 0.75, w: footW * 1.5 });
    } else {
      feet.push({ x: cx - footOff - footW / 2, w: footW });
      feet.push({ x: cx + footOff - footW / 2, w: footW });
    }
    return {
      series: series, n: n, r: r, px: px, py: py, cols: cols, rows: rows, slots: lay.slots, shape: shape,
      bodyX: bodyX, bodyY: bodyY, bodyW: bodyW, bodyH: bodyH, bodyR: cfg.bodyR,
      gromX: gromX, gromY: gromY, gromW: gromW, gromH: gromH, gromR: Math.max(6, cfg.bodyR - 3.4),
      wall: wall, padX: padX, padY: padY, earW: cfg.earW, earY: earY, earH: earH,
      latchH: latchH, latchW: latchW, latchTopW: latchTopW, footH: footH, feet: feet,
      cx: cx, cells: cells, totalW: totalW, totalH: totalH,
      accent: (st && st.accent) || '#d7dde5'
    };
  }
  function compactDeutschIllo(c, def, inPrint, meta) {
    return deutschRenderIllo(c, def, inPrint, meta);
  }
  function compactPdmIllo(c, def, inPrint, meta) {
    var ink = inPrint ? '#1a2026' : '#dbe4ee';
    var line = inPrint ? '#6f7c89' : '#48545f';
    var fill = inPrint ? 'none' : '#111820';
    var front = c.viewSide === 'front';
    var g = '<g>';
    ['A', 'B'].forEach(function (pre, bi) {
      var x0 = bi * (meta.blockW + meta.gap), cx = x0 + meta.blockW / 2;
      g += '<rect x="' + round1(x0 + 0.7) + '" y="0.7" width="' + (meta.blockW - 1.4) + '" height="' + (meta.h - 1.4) + '" rx="9" fill="' + fill + '" stroke="' + line + '" stroke-width="1.4"/>';
      g += '<text x="' + round1(cx) + '" y="11.6" text-anchor="middle" fill="' + ink + '" font-size="7.4" font-weight="700" font-family="Segoe UI,Inter,system-ui,sans-serif">' + pre + '</text>';
    });
    def.pins.forEach(function (p) {
      var id = String(p.id || ''), pre = id.charAt(0);
      if (pre !== 'A' && pre !== 'B') return;
      var local = parseInt(id.slice(1), 10);
      if (!(local >= 1 && local <= 34)) return;
      var k = local - 1, r = 0;
      while (r < meta.rows.length && k >= meta.rows[r]) { k -= meta.rows[r]; r++; }
      if (r >= meta.rows.length) return;
      var bi = pre === 'A' ? 0 : 1;
      var cx = bi * (meta.blockW + meta.gap) + meta.blockW / 2;
      var nrow = meta.rows[r];
      var px = cx + (k - (nrow - 1) / 2) * meta.pitchX;
      if (front) px = 2 * cx - px;
      var py = meta.row0 + r * meta.pitchY;
      var nm = pinDisplayName(c, p.id);
      var lab = p.label != null ? String(p.label) : String(local);
      var idLen = lab.length;
      var fs = idLen > 1 ? 5.8 : 6.8;
      var ty = py + (idLen > 1 ? 2.0 : 2.3);
      g += '<circle class="face-cavity" data-fpin="' + c.id + ':' + p.id + '" cx="' + round1(px) + '" cy="' + round1(py) + '" r="' + meta.r + '" fill="' + (inPrint ? '#ffffff' : '#0b1118') + '" stroke="' + (inPrint ? '#1a2026' : (p.color || '#5a6673')) + '" stroke-width="1.5"><title>' + esc(p.id + (nm ? ' — ' + nm : '')) + '</title></circle>';
      g += '<text x="' + round1(px) + '" y="' + round1(ty) + '" text-anchor="middle" fill="' + ink + '" font-size="' + fs + '" font-weight="600" font-family="Segoe UI,Inter,system-ui,sans-serif" pointer-events="none">' + esc(lab) + '</text>';
    });
    g += '</g>';
    return g;
  }
  function compactGridMeta(def) {
    var n = def.pins.length;
    var cols = Math.max(1, Math.min(def.cols || n || 1, 20));
    var rows = Math.max(1, def.rows || Math.ceil(n / cols));
    while (rows * cols < n) cols++;
    var step = 16, r = 5.7, pad = 4.5, outer = 4;
    var bw = Math.max((cols - 1) * step + 2 * r + 2 * pad, 34);
    var bh = (rows - 1) * step + 2 * r + 2 * pad;
    return { w: Math.ceil(bw + 2 * outer), h: Math.ceil(bh + 2 * outer), bw: bw, bh: bh, cols: cols, rows: rows, step: step, r: r, pad: pad, outer: outer };
  }
  function compactGridIllo(c, def, inPrint, meta) {
    var ink = inPrint ? '#1a2026' : '#dbe4ee';
    var line = inPrint ? '#6f7c89' : '#48545f';
    var g = '<g>';
    var bx = meta.outer, by = meta.outer;
    g += '<rect x="' + bx + '" y="' + by + '" width="' + round1(meta.bw) + '" height="' + round1(meta.bh) + '" rx="' + (meta.rows > 1 ? 9 : 10) + '" fill="' + (inPrint ? 'none' : '#111820') + '" stroke="' + line + '" stroke-width="1.5"/>';
    def.pins.forEach(function (p, i) {
      var rr = Math.floor(i / meta.cols), cc = i % meta.cols, r = meta.r;
      var px = bx + meta.pad + r + cc * meta.step;
      var py = by + meta.pad + r + rr * meta.step;
      var lab = p.label || p.id;
      var idLen = String(lab).length;
      var fs = idLen > 2 ? 6.1 : idLen > 1 ? 6.9 : 7.8;
      var ty = py + (idLen > 1 ? 2.3 : 2.7);
      g += '<circle class="face-cavity" data-fpin="' + c.id + ':' + p.id + '" cx="' + round1(px) + '" cy="' + round1(py) + '" r="' + r + '" fill="' + (inPrint ? '#ffffff' : '#0b1118') + '" stroke="' + (inPrint ? '#1a2026' : '#ff9a4d') + '" stroke-width="1.5"><title>' + esc(p.id + (p.name ? ' — ' + p.name : '')) + '</title></circle>';
      g += '<text x="' + round1(px) + '" y="' + round1(ty) + '" text-anchor="middle" fill="' + ink + '" font-size="' + fs + '" font-weight="600" font-family="Segoe UI,Inter,system-ui,sans-serif" pointer-events="none">' + esc(lab) + '</text>';
    });
    g += '</g>';
    return g;
  }
  function pinIlloSize(def) {
    if (def && def.series) {
      var dm = compactDeutschMeta(def);
      return { w: Math.max(dm.totalW, 184), h: dm.totalH };
    }
    /* Иллюстрация по 3D-модели: пропорции берём из ортогонального вида модели */
    if (def && def.aiModel && def.aiModel.pinoutW) {
      var mw = Math.round(472 * PIN_ILLO_SC);
      /* высота — по пропорциям контура, без обрезки: иначе высокие разъёмы (DL040-20S и др.) залезали под карточку */
      return { w: mw, h: Math.max(82, Math.round(mw * def.aiModel.pinoutH / def.aiModel.pinoutW)) };
    }
    /* PDM30 и Fury — два корпуса TE 2389578, размер иллюстрации как у TE C-2389578 */
    return { w: Math.round(472 * PIN_ILLO_SC), h: Math.round(238 * PIN_ILLO_SC) };
  }
  function pinIlloPos(c) {
    var sz = pinIlloSize(LIB[c.type]);
    if (c.pinPos && typeof c.pinPos.x === 'number' && typeof c.pinPos.y === 'number') return { x: c.pinPos.x, y: c.pinPos.y };
    var cw = compW(c);
    var x = c.x + Math.round((cw - sz.w) / 2), y = c.y - sz.h - PIN_ILLO_TOP_OFF;
    if (project.snap !== false) return { x: snap(x), y: snap(y) };
    return { x: Math.round(x), y: Math.round(y) };
  }
  function pinIlloBounds(c) {
    if (!c.showPin) return null;
    var def = LIB[c.type];
    if (!(def && def.face && !def.grid)) return null;
    var sz = pinIlloSize(def), p = pinIlloPos(c);
    return { x: p.x, y: p.y - PIN_ILLO_TOGGLE_TOP, w: sz.w, h: sz.h + PIN_ILLO_TOGGLE_TOP };
  }
  function compactFaceIllo(c, def, inPrint, iw) {
    if (def.aiModel && def.aiModel.vec && def.aiModel.vec.pinout) {
      var amv = def.aiModel, aszv = pinIlloSize(def), availv = iw || aszv.w;
      var dispWv = Math.min(aszv.w, availv), dispHv = Math.round(dispWv * amv.pinoutH / amv.pinoutW);
      return '<g transform="translate(' + Math.round((availv - dispWv) / 2) + ',0)"><svg x="0" y="0" width="' + dispWv + '" height="' + dispHv + '" viewBox="0 0 ' + amv.pinoutW + ' ' + amv.pinoutH + '" preserveAspectRatio="xMidYMid meet">' + aiModelVecBody(amv, def.pins, 'pinout', inPrint, false, c.viewSide === 'front') + '</svg></g>';
    }
    if (def.aiModel && def.aiModel.pinoutImg) {
      var am = def.aiModel, asz = pinIlloSize(def), avail = iw || asz.w;
      var dispW = Math.min(asz.w, avail), dispH = Math.round(dispW * am.pinoutH / am.pinoutW);
      return '<g transform="translate(' + Math.round((avail - dispW) / 2) + ',0)"><svg x="0" y="0" width="' + dispW + '" height="' + dispH + '" viewBox="0 0 ' + am.pinoutW + ' ' + am.pinoutH + '" preserveAspectRatio="xMidYMid meet">' + aiModelPinoutBody(am, def.pins) + '</svg></g>';
    }
    if (def.series) {
      var dm = compactDeutschMeta(def);
      var off = Math.round((iw - dm.totalW) / 2);
      return '<g transform="translate(' + off + ',0)">' + compactDeutschIllo(c, def, inPrint, dm) + '</g>';
    }
    /* PDM30 и Fury — по два корпуса TE 2389578 (A — 2389578-1, B — 2389578-2):
       та же иллюстрация с рамкой-корпусом, что и у одиночной фишки TE C-2389578 */
    return '<g transform="scale(' + PIN_ILLO_SC + ')">' + faceIllo(c, def, inPrint) + '</g>';
  }
  function gridIllo(c, def, inPrint) {
    var lay = def.layout;
    var ink = inPrint ? '#1a2026' : '#dbe4ee';
    var line = inPrint ? '#6f7c89' : '#48545f';
    var g = '<g>';
    g += '<rect x="' + lay.hx + '" y="' + lay.hy + '" width="' + lay.hw + '" height="' + lay.hh + '" rx="14" fill="none" stroke="' + line + '" stroke-width="1.6"/>';
    def.pins.forEach(function (p) {
      g += '<circle class="face-cavity" data-fpin="' + c.id + ':' + p.id + '" cx="' + p.x + '" cy="' + p.y + '" r="8.4" fill="#0b1118" stroke="#ff9a4d" stroke-width="2"/>';
      g += '<text x="' + p.x + '" y="' + (p.y + 3.0) + '" text-anchor="middle" fill="' + ink + '" font-size="8.6" font-weight="700" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(p.label) + '</text>';
    });
    g += '</g>';
    return g;
  }
  function facePalette(inPrint) {
    return inPrint
      ? { bg: '#ffffff', border: '#1a2026', line: '#8a96a2', ink: '#1a2026', num: '#1a2026', name: '#1a2026', sub: '#4a5560', muted: '#5a6672' }
      : { bg: '#1b1e22', border: '#4b5158', line: '#3d4349', ink: '#e6e9ec', num: '#e8ebee', name: '#d5d9de', sub: '#9aa1a8', muted: '#8b939c' };
  }
  function faceCardFrame(w, h, inPrint) {
    var col = facePalette(inPrint);
    return '<rect class="face-card-bg" x="0" y="0" width="' + w + '" height="' + h + '" rx="' + FACE_RX + '" fill="' + col.bg + '" stroke="' + col.border + '" stroke-width="1.4"/>';
  }
  function faceRowSep(w, y, inPrint) {
    var col = facePalette(inPrint);
    return '<line x1="0" y1="' + y + '" x2="' + w + '" y2="' + y + '" stroke="' + col.line + '" stroke-width="1"/>';
  }
  function faceRowBase(top, h) {
    return round1(top + h / 2 + 5);
  }
  function faceHeaderText(c, def, w, inPrint) {
    var col = facePalette(inPrint);
    var ref = c.ref || '';
    var reserve = ref ? (ref.length * 7.2 + 12) : 0;
    var maxChars = Math.max(6, Math.floor((w - FACE_HEADER_X - FACE_PAD_RIGHT - reserve) / 7.6));
    var nm = shortName(c.name || def.name, maxChars);
    var s = '<g class="face-head">' + faceRowSep(w, FACE_TOP, inPrint);
    s += '<text x="' + FACE_HEADER_X + '" y="26" fill="' + col.ink + '" font-size="16" font-weight="600" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(nm) + '</text>';
    if (ref) s += '<text x="' + (w - FACE_PAD_RIGHT) + '" y="25" text-anchor="end" fill="' + col.sub + '" font-size="12" font-weight="500" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(ref) + '</text>';
    return s + '</g>';
  }
  function facePinStrip(c, p, side, cy, w) {
    var cx = side < 0 ? 0 : w;
    var sw = 16, sh = 4;
    return '<g class="face-pin-strip-wrap">' +
      '<rect class="face-pin-strip-hit" data-pin="' + p.id + '" data-fpin="' + c.id + ':' + p.id + '" data-comp="' + c.id + '" x="' + (cx - 12) + '" y="' + (cy - 8) + '" width="24" height="16" fill="transparent"/>' +
      '<rect class="face-pin-strip" x="' + (cx - sw / 2) + '" y="' + (cy - sh / 2) + '" width="' + sw + '" height="' + sh + '" rx="2"/>' +
      '</g>';
  }
  function facePinZones(c, p, cy, w, rowTop, rowH, inPrint) {
    if (inPrint) return '';
    return '<rect class="pin-hit" data-pin="' + p.id + '" data-fpin="' + c.id + ':' + p.id + '" data-comp="' + c.id + '" x="0" y="' + rowTop + '" width="' + w + '" height="' + rowH + '" fill="transparent"/>' +
      facePinStrip(c, p, -1, cy, w) + facePinStrip(c, p, 1, cy, w);
  }
  function gridPanelSVG(c, inPrint, noTable) {
    var def = LIB[c.type];
    var w = compW(c), h = compH(c);
    var col = facePalette(inPrint);
    if (noTable) return gridIllo(c, def, inPrint);
    var sel = !inPrint && state.sel && state.sel[c.id];
    var s = '<g class="comp panel face-card' + compFocusClass(c, sel, inPrint) + '" data-comp="' + c.id + '" transform="translate(' + c.x + ',' + c.y + ')">';
    var top = 0;
    if (c.showPin) {
      var gm = compactGridMeta(def), iw = gm.w, ih = gm.h;
      s += '<g transform="translate(0,' + (-ih - 8) + ')">';
      if (!inPrint) s += '<rect class="pin-illo-hit" x="0" y="0" width="' + iw + '" height="' + ih + '" fill="transparent" pointer-events="all"/>';
      s += compactGridIllo(c, def, inPrint, gm);
      s += '</g>';
      top = -ih - 8;
    }
    var photo = c.photo || def.photo;
    if (c.showPhoto && photo) {
      var ph = 110, py = top - ph - 8;
      s += '<image href="' + photo + '" x="0" y="' + py + '" width="200" height="' + ph + '" preserveAspectRatio="xMidYMid meet"/>';
      s += '<rect x="0" y="' + py + '" width="200" height="' + ph + '" fill="none" stroke="' + col.border + '" stroke-width="1"/>';
    }
    s += faceCardFrame(w, h, inPrint);
    s += faceHeaderText(c, def, w, inPrint);
    var step = pinRowStep(def);
    compVisiblePins(c).forEach(function (p, i) {
      var rowTop = FACE_TOP + i * step;
      var t = pinTermPos(c, p);
      var cy = t.y, ry = faceRowBase(rowTop, step);
      var hRow = '';
      if (i > 0) hRow += '<line x1="0" y1="' + rowTop + '" x2="' + w + '" y2="' + rowTop + '" stroke="' + col.line + '" stroke-width="1"/>';
      var nm = (c.pinNames && c.pinNames[p.id]) || p.name || '—';
      var dstTxt = '';
      if (state.showWirePaths) {
        var ws0 = wiresAtPin(c.id, p.id);
        if (ws0.length) {
          var o = (ws0[0].a.c === c.id && ws0[0].a.p === p.id) ? ws0[0].b : ws0[0].a;
          dstTxt = refOf(o.c) + ':' + o.p;
        }
      }
      hRow += '<text x="' + FACE_NUM_X + '" y="' + ry + '" fill="' + col.num + '" font-weight="500" font-size="15" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(p.id) + '</text>';
      hRow += '<text class="pin-name-edit" data-pinname-edit="' + esc(c.id) + '|' + esc(p.id) + '" x="' + FACE_NAME_X + '" y="' + ry + '" fill="' + col.name + '" font-size="15" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(nm) + '</text>';
      if (dstTxt) hRow += wirePathCalloutSvg(c, p, w, dstTxt, cy + 2, cy);
      hRow += facePinZones(c, p, cy, w, rowTop, step, inPrint);
      s += '<g class="face-pin-row' + (pinFocusKeep(c.id, p.id) ? ' keep' : '') + '">' + hRow + '</g>';
    });
    s += '</g>';
    return s;
  }
  /* ---------- Группировка контактов PDM30 по току (по PDF) ---------- */
  function grpPlural(n, one, few, many) {
    var n10 = n % 10, n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return one;
    if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
    return many;
  }
  function groupCountText(g, nOut, nPins) {
    if (g.kind === 'output') return nOut + ' ' + grpPlural(nOut, 'выход', 'выхода', 'выходов') + ' · ' + nPins + ' ' + grpPlural(nPins, 'пин', 'пина', 'пинов');
    if (g.kind === 'input') return nPins + ' ' + grpPlural(nPins, 'вход', 'входа', 'входов');
    if (g.kind === 'gnd') return nPins + ' ' + grpPlural(nPins, 'пин', 'пина', 'пинов');
    return nPins + ' ' + grpPlural(nPins, 'контакт', 'контакта', 'контактов');
  }
  function faceUsesGroups(def) { return !!(def && def.face && def.table && !def.grid && def.groups && def.groups.length); }
  function faceTableLayout(c, def) {
    var vis = compVisiblePins(c);
    var rows = [], y = FACE_TOP;
    if (!faceUsesGroups(def)) {
      vis.forEach(function (p) { rows.push({ type: 'pin', p: p, top: y, h: FACE_ROW_H, span: 1, merged: false }); y += FACE_ROW_H; });
      return { rows: rows, height: y + FACE_BOTTOM, bottom: y, grouped: false };
    }
    var visMap = {};
    vis.forEach(function (p) { visMap[p.id] = p; });
    def.groups.forEach(function (g) {
      var items = [];
      (g.items || []).forEach(function (it) {
        var ps = it.pins.map(function (id) { return visMap[id]; }).filter(Boolean);
        if (ps.length) items.push({ num: it.num, label: it.label, pins: ps, merged: ps.length > 1 && g.kind === 'output' });
      });
      if (!items.length) return;
      var nPins = 0; items.forEach(function (it) { nPins += it.pins.length; });
      var gh = { type: 'group', group: g, top: y, h: FACE_GRP_H, nOut: items.length, nPins: nPins, pinTop: y + FACE_GRP_H, pinBottom: y + FACE_GRP_H };
      rows.push(gh);
      y += FACE_GRP_H;
      items.forEach(function (it) {
        it.pins.forEach(function (p, k) {
          rows.push({
            type: 'pin', p: p, top: y, h: FACE_ROW_H, span: it.pins.length, idx: k,
            first: k === 0, last: k === it.pins.length - 1, merged: it.merged, item: it, group: g
          });
          y += FACE_ROW_H;
        });
      });
      gh.pinBottom = y;
    });
    return { rows: rows, height: y + FACE_BOTTOM, bottom: y, grouped: true };
  }
  function facePinRow(c, def, pid) {
    var lay = faceTableLayout(c, def);
    for (var i = 0; i < lay.rows.length; i++) {
      var r = lay.rows[i];
      if (r.type === 'pin' && r.p.id === pid) return r;
    }
    return null;
  }
  function groupedTableBody(c, def, w, inPrint, ink, line) {
    var lay = faceTableLayout(c, def);
    var col = facePalette(inPrint);
    var s = '';
    lay.rows.forEach(function (r) {
      var rowHtml = '';
      if (r.top > FACE_TOP) rowHtml += faceRowSep(w, r.top, inPrint);
      if (r.type === 'group') {
        var g = r.group;
        rowHtml += '<rect x="0" y="' + r.top + '" width="' + w + '" height="' + r.h + '" fill="' + (inPrint ? '#f1f3f5' : '#1f2227') + '"/>';
        var gy = faceRowBase(r.top, r.h) - 1;
        rowHtml += '<text x="' + FACE_NUM_X + '" y="' + gy + '" fill="' + (inPrint ? '#1a2026' : g.color) + '" font-size="10" font-weight="700" letter-spacing="0.4" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(String(g.title).toUpperCase()) + '</text>';
        rowHtml += '<text x="' + (w - FACE_PAD_RIGHT) + '" y="' + gy + '" text-anchor="end" fill="' + col.muted + '" font-size="10" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(groupCountText(g, r.nOut, r.nPins)) + '</text>';
        s += '<g class="face-group-row">' + rowHtml + '</g>';
        return;
      }
      var p = r.p, t = pinTermPos(c, p), cy = t.y;
      var nm = (c.pinNames && c.pinNames[p.id]) || p.name || '—';
      var baseY = faceRowBase(r.top, r.h);
      if (r.merged) {
        if (r.first) {
          var fp = r.item.pins[0];
          var mname = (c.pinNames && c.pinNames[fp.id]) || fp.name || nm;
          rowHtml += '<text x="' + FACE_NAME_X + '" y="' + baseY + '" fill="' + col.name + '" font-size="15" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(mname) + '</text>';
          rowHtml += '<text x="' + round1(FACE_NAME_X + mname.length * 7.8 + 5) + '" y="' + baseY + '" fill="' + col.muted + '" font-size="11" font-family="Segoe UI,Inter,system-ui,sans-serif">×' + r.span + '</text>';
        }
      } else {
        rowHtml += '<text class="pin-name-edit" data-pinname-edit="' + esc(c.id) + '|' + esc(p.id) + '" x="' + FACE_NAME_X + '" y="' + baseY + '" fill="' + col.name + '" font-size="15" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(nm) + '</text>';
      }
      rowHtml += '<text x="' + FACE_NUM_X + '" y="' + baseY + '" fill="' + col.num + '" font-weight="500" font-size="15" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(p.id) + '</text>';
      var dstTxt = '';
      if (state.showWirePaths) {
        var ws0 = wiresAtPin(c.id, p.id);
        if (ws0.length) {
          var o = (ws0[0].a.c === c.id && ws0[0].a.p === p.id) ? ws0[0].b : ws0[0].a;
          dstTxt = refOf(o.c) + ':' + o.p;
        }
      }
      if (dstTxt) rowHtml += wirePathCalloutSvg(c, p, w, dstTxt, cy + 2, cy);
      rowHtml += facePinZones(c, p, cy, w, r.top, r.h, inPrint);
      s += '<g class="face-pin-row' + (pinFocusKeep(c.id, p.id) ? ' keep' : '') + '">' + rowHtml + '</g>';
    });
    return s;
  }
  function facePanelSVG(c, inPrint, noTable) {
    var def = LIB[c.type];
    if (def.grid) return gridPanelSVG(c, inPrint, noTable);
    var col = facePalette(inPrint);
    var w = compW(c), h = compH(c);
    if (noTable) {
      if (def.aiModel && def.aiModel.vec && def.aiModel.vec.pinout) return aiModelVecBody(def.aiModel, def.pins, 'pinout', inPrint, false, c.viewSide === 'front');
      if (def.aiModel && def.aiModel.pinoutImg) return compactFaceIllo(c, def, inPrint, pinIlloSize(def).w);
      return faceIllo(c, def, inPrint);
    }
    var sel = !inPrint && state.sel && state.sel[c.id];
    var s = '<g class="comp panel face-card' + compFocusClass(c, sel, inPrint) + '" data-comp="' + c.id + '" transform="translate(' + c.x + ',' + c.y + ')">';
    var top = 0;
    if (c.showPin) {
      var sz = pinIlloSize(def), iw = sz.w, ih = sz.h;
      var ip = pinIlloPos(c);
      s += '<g class="pin-illo" data-pin-illo="' + c.id + '" transform="translate(' + round1(ip.x - c.x) + ',' + round1(ip.y - c.y) + ')">';
      if (!inPrint) s += '<rect class="pin-illo-hit" x="0" y="0" width="' + iw + '" height="' + ih + '" fill="transparent" pointer-events="all"/>';
      s += compactFaceIllo(c, def, inPrint, iw);
      s += faceSideLegendSvg(c, compactFaceRightEdge(def, iw), inPrint);
      s += '</g>';
      top = -(ih + PIN_ILLO_TOP_OFF + PIN_ILLO_TOGGLE_TOP);
    }
    var photo = c.photo || def.photo;
    if (c.showPhoto && photo) {
      var ph = 110, py = top - ph - 8;
      s += '<image href="' + photo + '" x="0" y="' + py + '" width="200" height="' + ph + '" preserveAspectRatio="xMidYMid meet"/>';
      s += '<rect x="0" y="' + py + '" width="200" height="' + ph + '" fill="none" stroke="' + col.border + '" stroke-width="1"/>';
    }
    s += faceCardFrame(w, h, inPrint);
    s += faceHeaderText(c, def, w, inPrint);
    if (faceUsesGroups(def)) {
      s += groupedTableBody(c, def, w, inPrint, col.ink, col.line);
      s += '</g>';
      return s;
    }
    var step = pinRowStep(def);
    compVisiblePins(c).forEach(function (p, i) {
      var rowTop = FACE_TOP + i * step;
      var t = pinTermPos(c, p);
      var cy = t.y, ry = faceRowBase(rowTop, step);
      var hRow = '';
      if (i > 0) hRow += '<line x1="0" y1="' + rowTop + '" x2="' + w + '" y2="' + rowTop + '" stroke="' + col.line + '" stroke-width="1"/>';
      var nm = (c.pinNames && c.pinNames[p.id]) || p.name || '—';
      var dstTxt = '';
      if (state.showWirePaths) {
        var ws0 = wiresAtPin(c.id, p.id);
        if (ws0.length) {
          var o = (ws0[0].a.c === c.id && ws0[0].a.p === p.id) ? ws0[0].b : ws0[0].a;
          dstTxt = refOf(o.c) + ':' + o.p;
        }
      }
      hRow += '<text x="' + FACE_NUM_X + '" y="' + ry + '" fill="' + col.num + '" font-weight="500" font-size="15" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(p.id) + '</text>';
      hRow += '<text class="pin-name-edit" data-pinname-edit="' + esc(c.id) + '|' + esc(p.id) + '" x="' + FACE_NAME_X + '" y="' + ry + '" fill="' + col.name + '" font-size="15" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(nm) + '</text>';
      if (dstTxt) hRow += wirePathCalloutSvg(c, p, w, dstTxt, cy + 2, cy);
      hRow += facePinZones(c, p, cy, w, rowTop, step, inPrint);
      s += '<g class="face-pin-row' + (pinFocusKeep(c.id, p.id) ? ' keep' : '') + '">' + hRow + '</g>';
    });
    s += '</g>';
    return s;
  }
  function compPinMarkerSvg(cid, pid, x, y, inPrint, printR) {
    if (inPrint) {
      return '<circle class="pin-dot" data-pin="' + pid + '" data-comp="' + cid + '" cx="' + x + '" cy="' + y + '" r="' + (printR || 2.6) + '"/><circle class="pin-hit" data-pin="' + pid + '" data-comp="' + cid + '" cx="' + x + '" cy="' + y + '" r="8"/>';
    }
    return '<circle class="pin-hit comp-pin-hit" data-pin="' + pid + '" data-comp="' + cid + '" cx="' + x + '" cy="' + y + '" r="9"/>' +
      '<g class="pin-strip-wrap">' +
        '<rect class="pin-strip-hit" data-pin="' + pid + '" data-comp="' + cid + '" x="' + (x - 10) + '" y="' + (y - 6) + '" width="20" height="12" fill="transparent"/>' +
        '<rect class="pin-strip" x="' + (x - 6) + '" y="' + (y - 2) + '" width="12" height="4" rx="2"/>' +
      '</g>';
  }
  function panelSVG(c, inPrint) {
    var def = LIB[c.type];
    if (def.face) return facePanelSVG(c, inPrint);
    var w = def.w, h = def.h;
    var sel = !inPrint && state.sel && state.sel[c.id];
    var s = '<g class="comp panel' + compFocusClass(c, sel, inPrint) + '" data-comp="' + c.id + '" transform="translate(' + c.x + ',' + c.y + ')">';
    s += '<g class="comp-body">';
    s += '<rect class="panel-bg" x="0" y="0" width="' + w + '" height="' + h + '" rx="9"/>';
    s += '<line class="panel-sep" x1="0" y1="' + PANEL_HEADER + '" x2="' + w + '" y2="' + PANEL_HEADER + '"/>';
    if (def.icon) s += '<svg x="8" y="7" width="40" height="34" viewBox="0 0 40 34">' + def.icon() + '</svg>';
    s += '<text class="panel-ref" x="56" y="21">' + esc(c.ref || '') + '</text>';
    s += '<text class="panel-name" x="56" y="35">' + esc(shortName(c.name || def.name, 24)) + '</text>';
    s += '</g>';
    def.pins.forEach(function (p, i) {
      var y = panelPinY(i);
      var side = (c.pinSides && c.pinSides[p.id]) || 'R';
      var px = side === 'L' ? 0 : w;
      var name = (c.pinNames && c.pinNames[p.id]) || p.name || '';
      var keep = !inPrint && pinFocusKeep(c.id, p.id);
      s += '<g class="comp-pin' + (keep ? ' keep' : '') + '">';
      s += '<text class="panel-num" x="' + (side === 'L' ? 13 : 10) + '" y="' + (y + 3) + '">' + esc(p.label || p.id) + '</text>';
      s += '<text class="panel-pinname pin-name-edit" data-pinname-edit="' + esc(c.id) + '|' + esc(p.id) + '" x="34" y="' + (y + 3) + '">' + esc(shortName(name, 19) || '—') + '</text>';
      if (side === 'R') s += '<line class="panel-leader" x1="150" y1="' + (y + 0.5) + '" x2="' + (w - 8) + '" y2="' + (y + 0.5) + '"/>';
      s += compPinMarkerSvg(c.id, p.id, px, y, inPrint, 2.6);
      s += '</g>';
    });
    s += '</g>';
    return s;
  }
  function compSVG(c, inPrint) {
    var def = LIB[c.type];
    if (def.panel) return panelSVG(c, inPrint);
    var pads = -7, padb = (def.h || 0) + (inPrint ? 10 : 20);
    var sel = !inPrint && state.sel && state.sel[c.id];
    var s = '<g class="comp' + compFocusClass(c, sel, inPrint) + '" data-comp="' + c.id + '" transform="translate(' + c.x + ',' + c.y + ')">';
    s += '<g transform="rotate(' + (c.rot || 0) + ' ' + (def.w / 2) + ' ' + (def.h / 2) + ')">';
    s += '<g class="comp-body">' + def.sym(c, def) + '</g>';
    s += def.pins.map(function (p) {
      var d = pinDir(c, p.id);
      var lx = p.x - d.x * 9, ly = p.y - d.y * 9 + 3;
      var lbl = p.label ? '<text class="pin-lbl" x="' + lx + '" y="' + ly + '" text-anchor="middle">' + p.label + '</text>' : '';
      var keep = !inPrint && pinFocusKeep(c.id, p.id);
      return '<g class="comp-pin' + (keep ? ' keep' : '') + '">' + compPinMarkerSvg(c.id, p.id, p.x, p.y, inPrint, 2.6) + lbl + '</g>';
    }).join('');
    s += '</g>';
    s += '<g class="comp-caption">';
    s += '<rect class="c-name-bg" x="' + (def.w / 2 - (String(c.name || '').length * 7.2 + 12) / 2) + '" y="' + (def.h + 5) + '" width="' + (String(c.name || '').length * 7.2 + 12) + '" height="13" rx="2"/>';
    s += '<text class="c-name" x="' + (def.w / 2) + '" y="' + (def.h + 16) + '" text-anchor="middle">' + esc(c.name || def.name) + '</text>';
    s += '<text class="c-ref" x="' + (def.w / 2) + '" y="' + (def.h + 29) + '" text-anchor="middle">' + esc(c.ref || '') + '</text>';
    s += '</g>';
    if (!inPrint && isWireTerminalComp(c)) s += lugRotateHandleSvg(c, def);
    s += '</g>';
    return s;
  }

  var WIRE_TERMINAL_TYPES = { lug_ring: 1, lug_fork: 1, lug_pin: 1, lug_tube: 1, wire_end: 1 };
  function isWireTerminalComp(c) { return !!(c && WIRE_TERMINAL_TYPES[c.type]); }
  function wireTerminalPinId(c) {
    var def = c && LIB[c.type];
    return def && def.pins && def.pins.length ? def.pins[0].id : null;
  }
  function compLocalPoint(c, wx, wy) {
    var def = c && LIB[c.type];
    if (!def || def.face || def.panel) return null;
    var cx = def.w / 2, cy = def.h / 2, rad = -(Number(c.rot) || 0) * Math.PI / 180;
    var dx = wx - (c.x + cx), dy = wy - (c.y + cy);
    return { x: dx * Math.cos(rad) - dy * Math.sin(rad) + cx, y: dx * Math.sin(rad) + dy * Math.cos(rad) + cy };
  }
  function compRotatedBounds(def, rot) {
    var w = def.w, h = def.h, cx = w / 2, cy = h / 2, pad = 6, rad = (Number(rot) || 0) * Math.PI / 180;
    var cs = Math.cos(rad), sn = Math.sin(rad);
    var corners = [[-pad, -pad], [w + pad, -pad], [w + pad, h + pad], [-pad, h + pad]];
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    corners.forEach(function (pt) {
      var dx = pt[0] - cx, dy = pt[1] - cy;
      var rx = cx + dx * cs - dy * sn, ry = cy + dx * sn + dy * cs;
      if (rx < x0) x0 = rx; if (ry < y0) y0 = ry; if (rx > x1) x1 = rx; if (ry > y1) y1 = ry;
    });
    return { x0: x0, y0: y0, x1: x1, y1: y1 };
  }
  function lugRotateHandleSvg(c, def) {
    var bb = compRotatedBounds(def, c.rot || 0);
    var hx = Math.round((bb.x1 + 15) * 10) / 10, hy = Math.round((bb.y0 + 2) * 10) / 10;
    return '<g class="lug-rot" data-lug-rot="' + esc(c.id) + '" transform="translate(' + hx + ',' + hy + ')">' +
      '<title>Вращать наконечник: потяните за ручку (Shift — без шага), R — на 90°</title>' +
      '<circle cx="0" cy="0" r="13" fill="transparent"/>' +
      '<circle class="lug-rot-bg" cx="0" cy="0" r="7.5"/>' +
      '<path class="lug-rot-ico" d="M4.3 2.1 A5 5 0 1 0 2.7 -4.2"/><path class="lug-rot-ico" d="M5.4 -2.7 L4.6 2.1 L0.2 1.7"/>' +
      '</g>';
  }

  /* ===================== витая пара проводов ===================== */
  function twistPartner(w) {
    if (!w || !w.twistWith) return null;
    var p = wireById(w.twistWith);
    if (!p || p.id === w.id || p.twistWith !== w.id) return null;
    return p;
  }
  function isTwistPair(a, b) {
    return !!(a && b && a.id !== b.id && a.twistWith === b.id && b.twistWith === a.id);
  }
  function orderedTwistPair(w) {
    var p = twistPartner(w);
    if (!p) return null;
    return String(w.id) < String(p.id) ? { a: w, b: p } : { a: p, b: w };
  }
  function setTwistedPair(idA, idB) {
    var a = wireById(idA), b = wireById(idB);
    if (!a || !b || a.id === b.id) return false;
    var pa = twistPartner(a), pb = twistPartner(b);
    if (pa && pa.id !== b.id) delete pa.twistWith;
    if (pb && pb.id !== a.id) delete pb.twistWith;
    project.wires.forEach(function (wi) {
      if (!wi || wi.id === a.id || wi.id === b.id) return;
      if (wi.twistWith === a.id || wi.twistWith === b.id) delete wi.twistWith;
    });
    a.twistWith = b.id;
    b.twistWith = a.id;
    return true;
  }
  function clearTwistedPair(idA, idB) {
    var a = wireById(idA), b = wireById(idB);
    if (!a || !b) return false;
    var changed = false;
    if (a.twistWith === b.id) { delete a.twistWith; changed = true; }
    if (b.twistWith === a.id) { delete b.twistWith; changed = true; }
    return changed;
  }
  function polyLen(pts) {
    var l = 0;
    for (var i = 1; i < pts.length; i++) {
      var dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y;
      l += Math.sqrt(dx * dx + dy * dy);
    }
    return l;
  }
  function polyAtFrac(pts, f) {
    var seg = [], total = 0;
    for (var i = 1; i < pts.length; i++) {
      var dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y;
      var d = Math.sqrt(dx * dx + dy * dy);
      seg.push(d); total += d;
    }
    if (total <= 0.0001) return { x: pts[0].x, y: pts[0].y };
    var target = Math.max(0, Math.min(1, f)) * total, acc = 0;
    for (var j = 0; j < seg.length; j++) {
      if (acc + seg[j] >= target || j === seg.length - 1) {
        var t = seg[j] > 0 ? (target - acc) / seg[j] : 0;
        t = Math.max(0, Math.min(1, t));
        return { x: pts[j].x + (pts[j + 1].x - pts[j].x) * t, y: pts[j].y + (pts[j + 1].y - pts[j].y) * t };
      }
      acc += seg[j];
    }
    return { x: pts[pts.length - 1].x, y: pts[pts.length - 1].y };
  }
  /* v1.16.0: маркеры на концах провода — цветные «бирки» на обоих концах с отступом от края (мм по масштабу схемы) */
  function cloneWireMarkers(list) {
    if (!Array.isArray(list)) return [];
    return list.map(function (m) {
      var col = typeof m === 'string' ? m : (m && typeof m.color === 'string' ? m.color : null);
      return col ? { color: col } : null;
    }).filter(Boolean);
  }
  function wirePointAt(pts, dist) {
    if (!pts || pts.length < 2) return null;
    var seg = [], total = 0;
    for (var i = 1; i < pts.length; i++) {
      var dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y;
      var d = Math.sqrt(dx * dx + dy * dy);
      seg.push(d); total += d;
    }
    if (total <= 0.001) return null;
    dist = Math.max(0, Math.min(total, dist));
    var acc = 0;
    for (var j = 0; j < seg.length; j++) {
      if (acc + seg[j] >= dist || j === seg.length - 1) {
        var t = seg[j] > 0 ? (dist - acc) / seg[j] : 0;
        t = Math.max(0, Math.min(1, t));
        return {
          x: pts[j].x + (pts[j + 1].x - pts[j].x) * t,
          y: pts[j].y + (pts[j + 1].y - pts[j].y) * t,
          ang: Math.atan2(pts[j + 1].y - pts[j].y, pts[j + 1].x - pts[j].x) * 180 / Math.PI
        };
      }
      acc += seg[j];
    }
    return null;
  }
  function wireMarkersSvg(w, pts) {
    var list = Array.isArray(w && w.markers) ? w.markers : [];
    if (!list.length || !pts || pts.length < 2) return '';
    var sw = strokeFor(w.gauge);
    var total = polyLen(pts);
    if (total < 8) return '';
    var band = Math.max(4, Math.min(9, sw + 2.6));   /* длина маркера вдоль провода, px */
    var across = sw + 5;                             /* поперёк провода, px */
    var gapEnd = 1.6;                                /* отступ первого маркера от кончика провода, px */
    var gapBetween = 2.4;                            /* небольшой зазор между соседними маркерами, px */
    var out = '';
    list.forEach(function (m, i) {
      var col = typeof m === 'string' ? m : (m && m.color);
      if (typeof col !== 'string' || !col) return;
      /* отступы только автоматические: 1-й маркер — от края, каждый следующий — сразу за предыдущим */
      var center = band / 2 + gapEnd + i * (band + gapBetween);
      if (center + band / 2 > total - 0.5) return;
      [false, true].forEach(function (fromEnd) {
        var p = wirePointAt(pts, fromEnd ? (total - center) : center);
        if (!p) return;
        out += '<rect class="wmarker" data-wmarker="' + esc(w.id) + '" data-wmarker-idx="' + i + '" x="' + round1(-band / 2) + '" y="' + round1(-across / 2) + '" width="' + round1(band) + '" height="' + round1(across) + '" rx="1.4" fill="' + esc(col) + '" stroke="#0b1118" stroke-opacity=".7" stroke-width=".8" pointer-events="none" transform="translate(' + round1(p.x) + ' ' + round1(p.y) + ') rotate(' + round1(p.ang) + ')"/>';
      });
    });
    return out;
  }
  function polyUniformSamples(pts, n) {
    var seg = [], total = 0;
    for (var i = 1; i < pts.length; i++) {
      var dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y;
      var d = Math.sqrt(dx * dx + dy * dy);
      seg.push(d); total += d;
    }
    var out = [];
    if (total <= 0.0001 || !seg.length) {
      for (var z = 0; z <= n; z++) out.push({ x: pts[0].x, y: pts[0].y });
      return out;
    }
    var si = 0, acc = 0;
    for (var k = 0; k <= n; k++) {
      var target = total * k / n;
      while (si < seg.length - 1 && acc + seg[si] < target) { acc += seg[si]; si++; }
      var t = seg[si] > 0 ? (target - acc) / seg[si] : 0;
      t = Math.max(0, Math.min(1, t));
      out.push({ x: pts[si].x + (pts[si + 1].x - pts[si].x) * t, y: pts[si].y + (pts[si + 1].y - pts[si].y) * t });
    }
    return out;
  }
  function chaikinPoly(pts) {
    if (!pts || pts.length < 3) return (pts || []).slice();
    var out = [pts[0]];
    for (var i = 0; i < pts.length - 1; i++) {
      var p0 = pts[i], p1 = pts[i + 1];
      out.push({ x: p0.x * 0.75 + p1.x * 0.25, y: p0.y * 0.75 + p1.y * 0.25 });
      out.push({ x: p0.x * 0.25 + p1.x * 0.75, y: p0.y * 0.25 + p1.y * 0.75 });
    }
    out.push(pts[pts.length - 1]);
    return out;
  }
  function twistedPairGeometry(a, b) {
    var pa = routeEndpoints(a), pb = routeEndpoints(b);
    if (!pa || !pb || pa.length < 2 || pb.length < 2) return null;
    var rawAvg = [], nAvg = 36;
    for (var i = 0; i <= nAvg; i++) {
      var qa = polyAtFrac(pa, i / nAvg), qb = polyAtFrac(pb, i / nAvg);
      rawAvg.push({ x: (qa.x + qb.x) / 2, y: (qa.y + qb.y) / 2 });
    }
    var sm = rawAvg;
    for (var it = 0; it < 2; it++) sm = chaikinPoly(sm);
    var L = polyLen(sm);
    if (L < 6) return null;
    var swA = strokeFor(a.gauge), swB = strokeFor(b.gauge);
    var amp = Math.max(4.4, Math.min(9, (swA + swB) * 0.95 + 2.2));
    var pitch = Math.max(14, amp * 3.1);
    var turns = Math.max(2, Math.round(L / pitch));
    var nS = Math.max(24, Math.min(900, Math.round(turns * 12)));
    var samp = polyUniformSamples(sm, nS);
    var ptsA = [], ptsB = [];
    for (var k = 0; k <= nS; k++) {
      var prev = samp[k > 0 ? k - 1 : 0], next = samp[k < nS ? k + 1 : nS];
      var tx = next.x - prev.x, ty = next.y - prev.y;
      var tl = Math.sqrt(tx * tx + ty * ty) || 1;
      var nx = -ty / tl, ny = tx / tl;
      var off = amp * Math.sin(2 * Math.PI * turns * (k / nS));
      ptsA.push({ x: samp[k].x + nx * off, y: samp[k].y + ny * off });
      ptsB.push({ x: samp[k].x - nx * off, y: samp[k].y - ny * off });
    }
    function strandPath(start, strand, end) {
      var d = 'M' + round1(start.x) + ' ' + round1(start.y);
      if (Math.abs(start.x - strand[0].x) + Math.abs(start.y - strand[0].y) > 0.3) d += ' L' + round1(strand[0].x) + ' ' + round1(strand[0].y);
      for (var m = 1; m < strand.length; m++) d += ' L' + round1(strand[m].x) + ' ' + round1(strand[m].y);
      var le = strand[strand.length - 1];
      if (Math.abs(end.x - le.x) + Math.abs(end.y - le.y) > 0.3) d += ' L' + round1(end.x) + ' ' + round1(end.y);
      return d;
    }
    return {
      dA: strandPath(pa[0], ptsA, pa[pa.length - 1]),
      dB: strandPath(pb[0], ptsB, pb[pb.length - 1]),
      labelA: polyAtFrac(sm, 0.36),
      labelB: polyAtFrac(sm, 0.64)
    };
  }
  function twistedWireGeometry(w) {
    var pair = orderedTwistPair(w);
    if (!pair) return null;
    var g = twistedPairGeometry(pair.a, pair.b);
    if (!g) return null;
    return w.id === pair.a.id ? { d: g.dA, labelAt: g.labelA } : { d: g.dB, labelAt: g.labelB };
  }
  function wireDraftPath(w) {
    var bd = state.bendDraft;
    if (!bd || bd.wireId !== w.id) return null;
    var bends = wireBends(w).slice();
    var idx = Math.max(0, Math.min(bends.length, bd.idx || 0));
    bends.splice(idx, 0, { x: bd.x, y: bd.y });
    var pw = {};
    for (var k in w) if (Object.prototype.hasOwnProperty.call(w, k)) pw[k] = w[k];
    pw.bends = bends;
    delete pw.bend;
    var pts = routeEndpoints(pw);
    return pts.length ? roundedPath(pts) : null;
  }
  function wireCurrentPath(w) {
    var draftD = wireDraftPath(w);
    if (draftD) return draftD;
    var pts = routeEndpoints(w);
    if (!pts.length) return null;
    var tw = twistedWireGeometry(w);
    return tw ? tw.d : roundedPath(pts);
  }
  function refreshWireDom(w) {
    if (!w) return;
    var g = layerWires().querySelector('g[data-wire="' + w.id + '"]');
    if (!g) return;
    var d = wireCurrentPath(w);
    if (!d) return;
    var paths = g.querySelectorAll('path.hit, path.halo, path.line, path.line2');
    for (var i = 0; i < paths.length; i++) paths[i].setAttribute('d', d);
  }
  function wireSVG(w, inPrint) {
    var pts = routeEndpoints(w);
    if (!pts.length) return '';
    var draftD = !inPrint ? wireDraftPath(w) : null;
    var tw = draftD ? null : twistedWireGeometry(w);
    var d = draftD || (tw ? tw.d : roundedPath(pts));
    var sel = !inPrint && state.sel && state.sel[w.id];
    var sw = strokeFor(w.gauge);
    var fcls = !inPrint ? wireFocusClass(w, sel) : '';
    var cls = 'wire' + (sel ? ' selected' : '') + (tw ? ' twisted' : '') + (fcls ? ' ' + fcls : '');
    var wb = wireBends(w);
    var bendVis = '', bendHits = '';
    if (!inPrint && wb.length) {
      var showFocus = !!(sel || (focusCtx && focusCtx.mode && focusCtx.wireIds[w.id]));
      bendVis = '<g class="wire-bends">';
      bendHits = '<g class="wire-bend-hits">';
      for (var bi = 0; bi < wb.length; bi++) {
        var bx = round1(wb[bi].x), by = round1(wb[bi].y);
        bendVis += '<g class="wire-bend-vis' + (showFocus ? ' focus' : '') + '" data-bend-vis="' + bi + '">' +
          '<line class="wire-bend-plus" x1="' + (bx - 7) + '" y1="' + by + '" x2="' + (bx + 7) + '" y2="' + by + '"/>' +
          '<line class="wire-bend-plus" x1="' + bx + '" y1="' + (by - 7) + '" x2="' + bx + '" y2="' + (by + 7) + '"/>' +
          '</g>';
        bendHits += '<circle class="wire-bend-hit" data-wire-bend="' + w.id + '" data-bend-idx="' + bi + '" cx="' + bx + '" cy="' + by + '" r="11"/>';
      }
      bendVis += '</g>';
      bendHits += '</g>';
    }
    var s = '<g class="' + cls + '" data-wire="' + w.id + '">';
    if (bendVis) s += bendVis;
    s += '<path class="hit" d="' + d + '"/>';
    if (sel) {
      s += '<path class="halo sel-glow" d="' + d + '" stroke-width="' + (sw + 3.4) + '" style="stroke:' + w.color + ';opacity:.9"/>';
    } else {
      s += '<path class="halo" d="' + d + '" stroke-width="' + (sw + 2.4) + '"/>';
    }
    s += '<path class="line" d="' + d + '" stroke="' + w.color + '" stroke-width="' + sw + '"/>';
    if (w.color2) {
      s += '<path class="line2" d="' + d + '" stroke="' + w.color2 + '" stroke-width="' + Math.max(1.1, sw * 0.36) + '"/>';
    }
    if (!tw) {
      var wmSvg = wireMarkersSvg(w, pts);
      if (wmSvg) s += wmSvg;
    }
    if (w.label && inPrint) {
      var labelPos = (tw && tw.labelAt) ? (round1(tw.labelAt.x) + ' ' + round1(tw.labelAt.y)) : MidPt(pts);
      s += '<g transform="translate(' + labelPos + ')"><rect class="wlabel-bg" x="-11" y="-8" width="22" height="14" rx="3"/><text class="wlabel" x="0" y="1.5" text-anchor="middle">' + esc(w.label) + '</text></g>';
    }
    if (w.a && w.a.w) s += '<circle class="wire-junction" cx="' + round1(w.a.x) + '" cy="' + round1(w.a.y) + '" r="3.8" fill="' + w.color + '"/>';
    if (w.b && w.b.w) s += '<circle class="wire-junction" cx="' + round1(w.b.x) + '" cy="' + round1(w.b.y) + '" r="3.8" fill="' + w.color + '"/>';
    if (bendHits) s += bendHits;
    s += '</g>';
    return s;
  }
  function midPointObj(pts) {
    if (!pts.length) return null;
    var best = null, bl = -1;
    for (var i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1];
      var len = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      if (len > bl) { bl = len; best = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
    }
    return best || pts[Math.floor(pts.length / 2)];
  }
  function MidPt(pts) {
    var best = null, bl = -1;
    for (var i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1];
      var len = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      if (len > bl) { bl = len; best = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
    }
    if (!best) best = pts[0];
    return best.x + ' ' + best.y;
  }

  function rrPath(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    return 'M' + (x + r) + ' ' + y + 'H' + (x + w - r) + 'Q' + (x + w) + ' ' + y + ' ' + (x + w) + ' ' + (y + r) +
      'V' + (y + h - r) + 'Q' + (x + w) + ' ' + (y + h) + ' ' + (x + w - r) + ' ' + (y + h) +
      'H' + (x + r) + 'Q' + x + ' ' + (y + h) + ' ' + x + ' ' + (y + h - r) +
      'V' + (y + r) + 'Q' + x + ' ' + y + ' ' + (x + r) + ' ' + y + 'Z';
  }
  /* Вид сверху на корпус TE AMP SUPERSEAL 1.0 (2389578-1/-2) по чертежу TE C-2389578 (38.2 × 29.4 мм):
     защёлка с крыльями и верхней накладкой, плечи, воротник, корпус с окнами и рёбрами. */
  function connViewTop(x, y, w, inPrint) {
    var sc = w / 240;
    var st = inPrint ? '#1a2026' : '#93a8bd';
    var dm = inPrint ? '#5a6672' : '#5f7489';
    var bg = inPrint ? '#ffffff' : '#0d151d';
    var p = '';
    p += '<path d="' + rrPath(31, 100, 178, 88, 10) + '" fill="' + bg + '" stroke="' + st + '" stroke-width="1.5"/>';
    p += '<path d="' + rrPath(16, 26, 66, 43, 4) + '" fill="' + bg + '" stroke="' + st + '" stroke-width="1.5"/>';
    p += '<path d="' + rrPath(158, 26, 66, 43, 4) + '" fill="' + bg + '" stroke="' + st + '" stroke-width="1.5"/>';
    p += '<path d="' + rrPath(4, 6, 62, 21, 6) + '" fill="' + bg + '" stroke="' + st + '" stroke-width="1.5"/>';
    p += '<path d="' + rrPath(174, 6, 62, 21, 6) + '" fill="' + bg + '" stroke="' + st + '" stroke-width="1.5"/>';
    p += '<path d="' + rrPath(80, 13, 80, 50, 7) + '" fill="' + bg + '" stroke="' + st + '" stroke-width="1.5"/>';
    p += '<path d="' + rrPath(92, 24, 56, 32, 3) + '" fill="none" stroke="' + dm + '" stroke-width="1.2"/>';
    p += '<path d="' + rrPath(85, 27, 3, 18, 1.5) + '" fill="none" stroke="' + dm + '" stroke-width="1"/>';
    p += '<path d="' + rrPath(152, 27, 3, 18, 1.5) + '" fill="none" stroke="' + dm + '" stroke-width="1"/>';
    p += '<path d="' + rrPath(84, 6, 72, 13, 6) + '" fill="' + bg + '" stroke="' + st + '" stroke-width="1.5"/>';
    p += '<path d="' + rrPath(4, 68, 232, 38, 9) + '" fill="' + bg + '" stroke="' + st + '" stroke-width="1.5"/>';
    p += '<path d="' + rrPath(64, 61, 112, 45, 8) + '" fill="' + bg + '" stroke="' + st + '" stroke-width="1.5"/>';
    p += '<path d="' + rrPath(50, 120, 30, 13, 3) + '" fill="none" stroke="' + st + '" stroke-width="1.3"/>';
    p += '<path d="' + rrPath(160, 120, 30, 13, 3) + '" fill="none" stroke="' + st + '" stroke-width="1.3"/>';
    p += '<line x1="53" y1="123.5" x2="77" y2="123.5" stroke="' + dm + '" stroke-width="1"/>';
    p += '<line x1="163" y1="123.5" x2="187" y2="123.5" stroke="' + dm + '" stroke-width="1"/>';
    p += '<path d="' + rrPath(59, 140, 14, 48, 2) + '" fill="' + bg + '" stroke="' + st + '" stroke-width="1.3"/>';
    p += '<path d="' + rrPath(167, 140, 14, 48, 2) + '" fill="' + bg + '" stroke="' + st + '" stroke-width="1.3"/>';
    return '<g transform="translate(' + x + ',' + y + ') scale(' + sc + ')" pointer-events="none">' + p + '</g>';
  }
  function isConnNode(comp) {
    var d = comp && LIB[comp.type];
    return !!(d && d.face && !d.grid);
  }
  var CONN_ANCHOR_Y = 44;
  function hNodeAnchor(n) {
    if (!n) return { x: 0, y: 0 };
    if (n.type === 'comp' && isConnNode(n.comp)) {
      var a = hNodeRot(n.comp) * Math.PI / 180;
      var cs = Math.cos(a), sn = Math.sin(a);
      return { x: round1(n.x - CONN_ANCHOR_Y * sn), y: round1(n.y + CONN_ANCHOR_Y * cs) };
    }
    return { x: n.x, y: n.y };
  }
  function isDualTapNode(n) {
    if (!n || n.type !== 'comp' || !n.comp) return false;
    var t = n.comp.type;
    return t === 'pdm30' || t === 'fury' || !!(LIB[t] && LIB[t].aiTemplate === 'pdm');
  }
  function hNodeTaps(n) {
    if (!isDualTapNode(n)) return [hNodeAnchor(n)];
    var a = hNodeRot(n.comp) * Math.PI / 180;
    var cs = Math.cos(a), sn = Math.sin(a);
    return [-47, 47].map(function (tx) {
      return { x: round1(n.x + tx * cs - CONN_ANCHOR_Y * sn), y: round1(n.y + tx * sn + CONN_ANCHOR_Y * cs) };
    });
  }
  function hTapPoint(n, idx) {
    if (!n || !isDualTapNode(n)) return null;
    if (typeof idx !== 'number' || !isFinite(idx)) return null;
    var taps = hNodeTaps(n);
    return taps[idx] || null;
  }
  function hNearestTapIndex(n, wx, wy) {
    if (!isDualTapNode(n)) return null;
    var taps = hNodeTaps(n), best = 0, bd = Infinity;
    for (var i = 0; i < taps.length; i++) {
      var dx = taps[i].x - wx, dy = taps[i].y - wy, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  function hNodeAnchorToward(n, tx, ty) {
    if (!isDualTapNode(n)) return hNodeAnchor(n);
    var taps = hNodeTaps(n);
    var best = taps[0], bd = Infinity;
    for (var i = 0; i < taps.length; i++) {
      var dx = taps[i].x - tx, dy = taps[i].y - ty, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = taps[i]; }
    }
    return best;
  }
  function hNodeSegAnchor(n, tapIdx, tx, ty) {
    if (!n) return null;
    var tp = hTapPoint(n, tapIdx);
    if (tp) return tp;
    return hNodeAnchorToward(n, tx, ty);
  }
  function hSegTapOf(s, nodeId) {
    if (!s) return -2;
    if (s.a === nodeId) return (typeof s.ta === 'number') ? s.ta : -1;
    if (s.b === nodeId) return (typeof s.tb === 'number') ? s.tb : -1;
    return -2;
  }
  function hSegEffectiveTapOf(s, nodeId) {
    var stored = hSegTapOf(s, nodeId);
    if (stored === -2) return -2;
    var me = hNodeById(nodeId);
    if (!me || !isDualTapNode(me)) return -1;
    if (stored >= 0) return hTapPoint(me, stored) ? stored : -1;
    var otherId = s.a === nodeId ? s.b : s.a;
    var other = hNodeById(otherId);
    if (!other) return -1;
    var otherAnchor = hNodeAnchor(other);
    var oStored = hSegTapOf(s, otherId);
    if (isDualTapNode(other) && oStored >= 0) otherAnchor = hTapPoint(other, oStored) || otherAnchor;
    var taps = hNodeTaps(me), best = 0, bd = Infinity;
    for (var i = 0; i < taps.length; i++) {
      var dx = taps[i].x - otherAnchor.x, dy = taps[i].y - otherAnchor.y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  function hSegEnds(s) {
    if (!s) return null;
    var a0 = hNodeById(s.a), b0 = hNodeById(s.b);
    if (!a0 || !b0) return null;
    var a = hNodeAnchor(a0), b = hNodeAnchor(b0);
    var ta = hTapPoint(a0, s.ta);
    var tb = hTapPoint(b0, s.tb);
    if (ta) a = ta;
    if (tb) b = tb;
    if (isDualTapNode(a0) && !ta) a = hNodeAnchorToward(a0, b.x, b.y);
    if (isDualTapNode(b0) && !tb) b = hNodeAnchorToward(b0, a.x, a.y);
    if (isDualTapNode(a0) && !ta) a = hNodeAnchorToward(a0, b.x, b.y);
    return { a: a, b: b };
  }
  function tpColors(inPrint, accent) {
    return {
      st: inPrint ? '#1a2026' : '#8ea3b8',
      dm: inPrint ? '#5a6672' : '#5a6f84',
      bg: inPrint ? '#ffffff' : '#0d151d',
      bg2: inPrint ? '#f4f7fa' : '#162431',
      bg3: inPrint ? '#eef2f6' : '#1d2f40',
      ink: inPrint ? '#11161c' : '#e6eef7',
      sub: inPrint ? '#4a5560' : '#8ea0b6',
      acc: inPrint ? '#b34700' : (accent || '#ff9a4d'),
      red: inPrint ? '#8a1f1f' : '#e45a4f',
      grn: inPrint ? '#1c5c36' : '#39d98a',
      gold: inPrint ? '#6b4b12' : '#e8b24e',
      blue: inPrint ? '#1f4e7a' : '#4db6ff',
      pur: inPrint ? '#5b2b7a' : '#b48cff'
    };
  }
  function tpRect(x, y, w, h, r, fill, stroke, sw, op) {
    return '<path d="' + rrPath(x, y, w, h, r == null ? 3 : r) + '" fill="' + fill + '"' +
      (stroke ? ' stroke="' + stroke + '" stroke-width="' + (sw == null ? 1.2 : sw) + '"' : ' stroke="none"') +
      (op != null ? ' opacity="' + op + '"' : '') + '/>';
  }
  function tpCirc(cx, cy, r, fill, stroke, sw, op) {
    return '<circle cx="' + round1(cx) + '" cy="' + round1(cy) + '" r="' + round1(r) + '" fill="' + fill + '"' +
      (stroke ? ' stroke="' + stroke + '" stroke-width="' + (sw == null ? 1.2 : sw) + '"' : ' stroke="none"') +
      (op != null ? ' opacity="' + op + '"' : '') + '/>';
  }
  function tpEllipse(cx, cy, rx, ry, fill, stroke, sw, op) {
    return '<ellipse cx="' + round1(cx) + '" cy="' + round1(cy) + '" rx="' + round1(rx) + '" ry="' + round1(ry) + '" fill="' + fill + '"' +
      (stroke ? ' stroke="' + stroke + '" stroke-width="' + (sw == null ? 1.2 : sw) + '"' : ' stroke="none"') +
      (op != null ? ' opacity="' + op + '"' : '') + '/>';
  }
  function tpLine(x1, y1, x2, y2, stroke, sw, cap, op) {
    return '<line x1="' + round1(x1) + '" y1="' + round1(y1) + '" x2="' + round1(x2) + '" y2="' + round1(y2) + '" stroke="' + stroke + '" stroke-width="' + (sw == null ? 1.2 : sw) + '"' +
      (cap ? ' stroke-linecap="' + cap + '"' : '') + (op != null ? ' opacity="' + op + '"' : '') + '/>';
  }
  function tpPath(d, fill, stroke, sw, op) {
    return '<path d="' + d + '" fill="' + (fill || 'none') + '"' +
      (stroke ? ' stroke="' + stroke + '" stroke-width="' + (sw == null ? 1.2 : sw) + '"' : ' stroke="none"') +
      (op != null ? ' opacity="' + op + '"' : '') + '/>';
  }
  function tpText(x, y, txt, fill, fs, anchor, weight) {
    return '<text x="' + round1(x) + '" y="' + round1(y) + '" text-anchor="' + (anchor || 'middle') + '" fill="' + fill + '" font-size="' + fs + '" font-weight="' + (weight || '600') + '" font-family="Segoe UI,Inter,Arial,sans-serif">' + esc(txt) + '</text>';
  }
  function tpHex(cx, cy, r, fill, stroke, sw) {
    var pts = [];
    for (var i = 0; i < 6; i++) {
      var a = Math.PI / 6 + i * Math.PI / 3;
      pts.push(round1(cx + Math.cos(a) * r) + ' ' + round1(cy + Math.sin(a) * r));
    }
    return '<path d="M' + pts.join(' L') + ' Z" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + (sw == null ? 1.2 : sw) + '"/>';
  }
  function harnessTopViewSvg(comp, def, inPrint) {
    var c = tpColors(inPrint, '#ff9a4d');
    var id = def && def.id;
    var g = '';
    if (id === 'battery') {
      g += tpRect(-44, -22, 88, 44, 7, c.bg2, c.st, 1.5);
      g += tpRect(-39, -17, 78, 34, 4, 'none', c.dm, 0.8);
      g += tpCirc(-30, -10, 5.6, c.bg, c.red, 1.8);
      g += tpCirc(-30, -10, 2.2, c.red, c.red, 0.4);
      g += tpText(-30, -17, '+', c.ink, 8.5, 'middle', '700');
      g += tpCirc(30, -10, 5.6, c.bg, c.blue, 1.8);
      g += tpCirc(30, -10, 2.2, c.blue, c.blue, 0.4);
      g += tpText(30, -17, '−', c.ink, 8.5, 'middle', '700');
      for (var bi = 0; bi < 6; bi++) g += tpRect(-32 + bi * 11, 2, 8.5, 7, 2, c.bg3, c.dm, 0.7);
      g += tpText(0, 19.5, '12 V', c.sub, 7, 'middle', '700');
    } else if (id === 'ground') {
      g += tpEllipse(0, 21, 24, 5, '#000', null, 0, '.22');
      g += tpCirc(0, 0, 17, c.bg, c.st, 1.5);
      g += tpCirc(0, 0, 12, c.bg2, c.dm, 1);
      g += tpCirc(0, 0, 8, c.bg3, c.gold, 1.6);
      g += tpCirc(0, 0, 4, c.gold, c.gold, 0.5);
      g += tpLine(-2.4, -2.4, 2.4, 2.4, c.bg, 1.2, 'round');
      g += tpRect(13, -5, 15, 10, 4, c.bg2, c.st, 1.2);
      g += tpCirc(23, 0, 2.3, c.bg, c.dm, 0.9);
    } else if (id === 'fuse') {
      g += tpRect(-46, -14, 92, 28, 8, c.bg2, c.st, 1.4);
      g += tpRect(-46, -7, 10, 14, 3, c.bg3, c.dm, 1);
      g += tpRect(36, -7, 10, 14, 3, c.bg3, c.dm, 1);
      g += tpRect(-30, -10, 60, 20, 6, c.bg, c.dm, 1);
      g += tpRect(-21, -5.5, 42, 11, 4, inPrint ? '#fff7e6' : '#22180d', c.gold, 1.1);
      g += tpLine(-15, 0, 15, 0, c.gold, 2.2, 'round');
      g += tpCirc(-17, 0, 2, c.gold, c.gold, 0.3);
      g += tpCirc(17, 0, 2, c.gold, c.gold, 0.3);
    } else if (id === 'fusebox') {
      g += tpRect(-44, -25, 88, 50, 7, c.bg2, c.st, 1.5);
      g += tpRect(-38, -19, 76, 38, 4, 'none', c.dm, 0.9);
      var fcols = [c.red, c.gold, c.blue, c.grn];
      for (var fr = 0; fr < 2; fr++) for (var fj = 0; fj < 4; fj++) {
        var fx = -32 + fj * 17, fy = -13 + fr * 14;
        g += tpRect(fx, fy, 13, 10, 2.5, c.bg, c.dm, 0.8);
        g += tpRect(fx + 2, fy + 1.6, 9, 2.6, 1, fcols[(fj + fr) % 4], fcols[(fj + fr) % 4], 0.2);
        g += tpRect(fx + 2, fy + 5.5, 9, 2.6, 1, c.bg3, c.dm, 0.4);
      }
    } else if (id === 'terminal') {
      g += tpRect(-34, -13, 68, 26, 4, c.bg2, c.st, 1.4);
      g += tpRect(-34, -6, 10, 12, 2, c.bg3, c.dm, 1);
      g += tpRect(24, -6, 10, 12, 2, c.bg3, c.dm, 1);
      g += tpCirc(0, 0, 8.5, c.bg, c.st, 1.4);
      g += tpLine(-5.2, -5.2, 5.2, 5.2, c.gold, 2.2, 'round');
      g += tpLine(-4.4, 5.2, 4.4, -5.2, c.gold, 1.1, 'round', '.55');
    } else if (id === 'splice') {
      g += tpRect(-36, -11, 72, 22, 10, c.bg2, c.st, 1.4);
      g += tpRect(-26, -6, 52, 12, 6, c.bg3, c.dm, 0.9);
      g += tpLine(-48, -4, -36, -4, c.red, 3.2, 'round');
      g += tpLine(-48, 4, -36, 4, c.blue, 3.2, 'round');
      g += tpLine(36, -4, 48, -4, c.gold, 3.2, 'round');
      g += tpLine(36, 4, 48, 4, c.grn, 2.6, 'round');
      g += tpLine(-18, -9, -18, 9, c.gold, 1.2, 'round');
      g += tpLine(18, -9, 18, 9, c.gold, 1.2, 'round');
    } else if (id === 'relay' || id === 'relay5') {
      var is5 = id === 'relay5';
      var rcol = is5 ? c.grn : c.blue;
      g += tpRect(-7, -29, 14, 10, 3, c.bg3, c.dm, 1.1);
      g += tpCirc(0, -24, 2.2, c.bg, c.dm, 0.9);
      g += tpRect(-23, -22, 46, 44, 5, c.bg2, c.st, 1.5);
      g += tpRect(-18, -17, 36, 34, 3, 'none', c.dm, 0.9);
      g += tpRect(-16, -13, 32, 3, 1.5, rcol, rcol, 0.2);
      g += tpText(0, 4, 'K' + (is5 ? '5' : '4'), c.ink, 13, 'middle', '800');
      g += tpText(0, 14, is5 ? '5 PIN' : '4 PIN', c.sub, 5.2, 'middle', '700');
    } else if (id === 'switch') {
      g += tpRect(-28, -16, 56, 32, 6, c.bg2, c.st, 1.4);
      g += tpRect(-21, -10, 42, 20, 4, c.bg, c.dm, 1);
      g += '<g transform="rotate(-18)">' + tpRect(-10, -7, 20, 14, 4, c.bg3, c.st, 1.3) + tpRect(-6, -3, 12, 6, 2, c.acc, c.acc, 0.3) + '</g>';
      g += tpRect(-34, -3, 6, 6, 2, c.bg3, c.dm, 1);
      g += tpRect(28, -3, 6, 6, 2, c.bg3, c.dm, 1);
      g += tpText(-24, 20, 'I', c.sub, 7, 'middle', '700');
      g += tpText(24, 20, 'O', c.sub, 7, 'middle', '700');
    } else if (id === 'button') {
      g += tpRect(-30, -4, 9, 8, 2, c.bg3, c.dm, 1);
      g += tpRect(21, -4, 9, 8, 2, c.bg3, c.dm, 1);
      g += tpCirc(0, 0, 21, c.bg2, c.st, 1.5);
      g += tpCirc(0, 0, 16, c.bg, c.dm, 1);
      g += tpCirc(0, 0, 11, c.bg3, c.st, 1.3);
      g += tpPath('M-6 -4 A8 8 0 0 1 5 -6', 'none', c.ink, 1.4, '.5');
      g += tpCirc(-12, 14, 1.9, c.acc, c.acc, 0.3);
    } else if (id === 'ignition') {
      g += tpCirc(0, 0, 23, c.bg2, c.st, 1.5);
      g += tpCirc(0, 0, 17, c.bg3, c.dm, 1);
      g += tpCirc(0, 0, 12, c.bg, c.gold, 1.4);
      g += '<g transform="rotate(18)">' + tpRect(-4, -22, 8, 18, 2, c.gold, c.gold, 0.6) + tpCirc(0, -24, 7, c.bg2, c.gold, 1.4) + tpCirc(0, -24, 2.2, c.bg, c.dm, 0.8) + '</g>';
      g += tpText(-19, 18, '0', c.sub, 6.5, 'middle', '700');
      g += tpText(19, 18, 'II', c.sub, 6, 'middle', '700');
    } else if (id === 'ecu') {
      g += tpRect(-46, -8, 10, 16, 3, c.bg3, c.dm, 1.1);
      g += tpCirc(-41, 0, 2.2, c.bg, c.dm, 0.9);
      g += tpRect(36, -8, 10, 16, 3, c.bg3, c.dm, 1.1);
      g += tpCirc(41, 0, 2.2, c.bg, c.dm, 0.9);
      g += tpRect(-36, -24, 72, 48, 6, c.bg2, c.st, 1.5);
      g += tpRect(-31, -19, 62, 38, 4, c.bg3, c.dm, 0.9);
      g += tpRect(-25, -14, 28, 10, 2, c.bg, c.acc, 1);
      g += tpText(-11, -6.8, 'ECU', c.ink, 7.5, 'middle', '800');
      g += tpLine(-25, 2, 12, 2, c.dm, 1, 'round');
      g += tpLine(-25, 6, 6, 6, c.dm, 1, 'round');
      g += tpLine(-25, 10, -2, 10, c.dm, 1, 'round');
      g += tpRect(-24, 13, 48, 10, 3, c.bg, c.st, 1.2);
      for (var ei = 0; ei < 10; ei++) g += tpCirc(-19 + ei * 4.2, 18, 1, c.gold, c.gold, 0.2);
    } else if (id === 'lug_ring' || id === 'lug_fork' || id === 'lug_pin' || id === 'lug_tube') {
      g += tpRect(-42, -11, 19, 22, 5, c.bg3, c.st, 1.3);
      g += tpLine(-37, -4, -28, -4, c.dm, 0.8, 'round', '.7');
      g += tpLine(-37, 4, -28, 4, c.dm, 0.8, 'round', '.7');
      if (id === 'lug_ring') {
        g += tpRect(-23, -5, 11, 10, 3, c.bg2, c.st, 1.2);
        g += tpCirc(6, 0, 17, c.bg2, c.st, 1.5);
        g += tpCirc(6, 0, 9, c.bg, c.dm, 1.2);
      } else if (id === 'lug_fork') {
        g += tpPath('M-23 -14 H20 V-4 H0 V4 H20 V14 H-23 Z', c.bg2, c.st, 1.4);
        g += tpLine(-14, 0, 0, 0, c.dm, 1, 'round', '.75');
      } else if (id === 'lug_pin') {
        g += tpRect(-23, -5.5, 40, 11, 4, c.bg2, c.st, 1.3);
        g += tpLine(3, -2.5, 13, -2.5, c.dm, 0.9, 'round', '.7');
        g += tpLine(3, 2.5, 13, 2.5, c.dm, 0.9, 'round', '.7');
      } else {
        g += tpRect(-23, -9, 42, 18, 5, c.bg2, c.st, 1.3);
        g += tpRect(-15, -4.5, 27, 9, 3, c.bg, c.dm, 1);
        g += tpLine(-10, -4.5, -10, 4.5, c.dm, 0.8, 'round', '.7');
        g += tpLine(6, -4.5, 6, 4.5, c.dm, 0.8, 'round', '.7');
      }
    } else if (id === 'wire_end') {
      g += tpRect(-38, -9, 30, 18, 5, c.bg3, c.st, 1.3);
      g += tpLine(-33, -3, -15, -3, c.dm, 0.9, 'round', '.7');
      g += tpLine(-33, 3, -15, 3, c.dm, 0.9, 'round', '.7');
      g += tpLine(-8, -1, 30, -6, c.acc, 1.3, 'round');
      g += tpLine(-8, 0, 32, 0, c.acc, 1.5, 'round');
      g += tpLine(-8, 1, 30, 6, c.acc, 1.3, 'round');
      g += tpLine(-8, -3, 22, -9, c.gold, 1, 'round', '.8');
      g += tpLine(-8, 3, 22, 9, c.gold, 1, 'round', '.8');
    } else if (id === 'connector') {
      g += tpRect(-14, -30, 28, 12, 4, c.bg3, c.st, 1.2);
      g += tpLine(-8, -24, 8, -24, c.dm, 1, 'round');
      g += tpRect(-34, -20, 68, 40, 9, c.bg2, c.st, 1.5);
      g += tpRect(-28, -15, 56, 30, 6, c.bg, c.dm, 0.9);
      [[-16, -7], [0, -7], [16, -7], [-16, 7], [0, 7], [16, 7]].forEach(function (pt) {
        g += tpCirc(pt[0], pt[1], 4.6, c.bg, c.gold, 1.2);
        g += tpCirc(pt[0], pt[1], 2.3, c.bg3, c.dm, 0.6);
        g += tpCirc(pt[0], pt[1], 1, c.gold, c.gold, 0.2);
      });
      g += tpRect(-12, 15, 24, 4, 2, c.acc, c.acc, 0.2);
    } else if (id === 'canbus') {
      g += tpRect(-47, -13, 11, 22, 3, c.bg3, c.pur, 1.2);
      g += tpRect(36, -13, 11, 22, 3, c.bg3, c.pur, 1.2);
      g += tpRect(-36, -20, 72, 40, 7, c.bg2, c.st, 1.5);
      g += tpLine(-26, -7, 26, -7, c.pur, 2, 'round');
      g += tpLine(-26, 5, 26, 5, c.gold, 2, 'round');
      g += tpText(0, -0.5, 'CAN', c.ink, 8, 'middle', '800');
      g += tpCirc(-42, -7, 1.5, c.pur, c.pur, 0.2);
      g += tpCirc(-42, 5, 1.5, c.gold, c.gold, 0.2);
      g += tpCirc(42, -7, 1.5, c.pur, c.pur, 0.2);
      g += tpCirc(42, 5, 1.5, c.gold, c.gold, 0.2);
    } else if (id === 'lamp') {
      g += tpRect(-38, -5, 10, 10, 3, c.bg3, c.dm, 1);
      g += tpRect(28, -5, 10, 10, 3, c.bg3, c.dm, 1);
      g += tpEllipse(0, 0, 27, 23, c.bg2, c.st, 1.5);
      g += tpEllipse(0, 0, 20, 17, c.bg3, c.dm, 1.1);
      g += tpEllipse(0, 0, 12, 10, c.bg, c.gold, 1.1);
      g += tpEllipse(0, 0, 5, 4, c.gold, c.gold, 0.5);
      g += tpPath('M-16 -6 Q0 -18 16 -6', 'none', c.dm, 0.9);
      g += tpPath('M-16 6 Q0 18 16 6', 'none', c.dm, 0.9);
    } else if (id === 'motor') {
      g += tpRect(-33, -5, 9, 10, 3, c.bg3, c.dm, 1);
      g += tpRect(24, -5, 9, 10, 3, c.bg3, c.dm, 1);
      g += tpCirc(0, 1, 23, c.bg2, c.st, 1.5);
      g += tpCirc(0, 1, 18, 'none', c.dm, 1);
      for (var mi = 0; mi < 12; mi++) {
        var ma = mi * Math.PI / 6;
        g += tpLine(Math.cos(ma) * 16, 1 + Math.sin(ma) * 16, Math.cos(ma) * 22, 1 + Math.sin(ma) * 22, c.dm, 1.2, 'round');
      }
      g += tpRect(-10, -30, 20, 10, 3, c.bg, c.acc, 1.1);
      g += tpCirc(-4, -25, 1.4, c.acc, c.acc, 0.2);
      g += tpCirc(4, -25, 1.4, c.acc, c.acc, 0.2);
      g += tpCirc(0, 1, 7, c.bg3, c.st, 1.3);
      g += tpCirc(0, 1, 2.6, c.gold, c.gold, 0.3);
    } else if (id === 'fan') {
      g += tpRect(-33, -5, 8, 10, 2, c.bg3, c.dm, 0.9);
      g += tpRect(25, -5, 8, 10, 2, c.bg3, c.dm, 0.9);
      g += tpCirc(0, 0, 26, c.bg2, c.st, 1.5);
      g += tpCirc(0, 0, 21, 'none', c.dm, 1);
      for (var fi = 0; fi < 5; fi++) {
        g += '<g transform="rotate(' + (fi * 72) + ')">' + tpPath('M0 -3 C 8 -8 14 -18 7 -21 C 1 -23 -5 -16 -2 -6 Z', c.bg3, c.st, 1) + '</g>';
      }
      g += tpCirc(0, 0, 6, c.bg2, c.st, 1.3);
      g += tpCirc(0, 0, 2.2, c.acc, c.acc, 0.2);
    } else if (id === 'pump') {
      g += tpRect(-42, -9, 14, 8, 3, c.bg3, c.st, 1.1);
      g += tpRect(-46, -7, 5, 4, 1, c.bg, c.dm, 0.8);
      g += tpRect(28, -9, 14, 8, 3, c.bg3, c.st, 1.1);
      g += tpRect(41, -7, 5, 4, 1, c.bg, c.dm, 0.8);
      g += tpEllipse(0, 2, 30, 22, c.bg2, c.st, 1.5);
      g += tpEllipse(0, 2, 21, 15, c.bg3, c.dm, 1);
      g += tpCirc(0, 2, 10, c.bg, c.st, 1.2);
      g += tpCirc(0, 2, 4.5, c.bg3, c.dm, 1);
      g += tpRect(-8, -31, 16, 12, 3, c.bg, c.acc, 1.1);
      g += tpRect(-4, -28, 3, 6, 1, c.gold, c.gold, 0.2);
      g += tpRect(1, -28, 3, 6, 1, c.gold, c.gold, 0.2);
      g += tpText(0, 28, 'FUEL', c.sub, 5.5, 'middle', '700');
    } else if (id === 'injector') {
      g += tpRect(-38, -9, 58, 18, 8, c.bg2, c.st, 1.4);
      g += tpRect(-24, -5, 28, 10, 4, c.bg3, c.dm, 0.9);
      g += tpRect(18, -7, 14, 14, 4, c.gold, c.st, 1);
      g += tpRect(32, -4, 10, 8, 3, c.bg, c.st, 1.1);
      g += tpRect(-11, -23, 22, 14, 3, c.bg, c.acc, 1.2);
      g += tpRect(-6, -19, 3.5, 6, 1, c.gold, c.gold, 0.2);
      g += tpRect(2.5, -19, 3.5, 6, 1, c.gold, c.gold, 0.2);
      g += tpLine(0, -9, 0, 9, c.dm, 0.8, 'round');
    } else if (id === 'coil') {
      g += tpRect(-42, -10, 16, 20, 4, c.bg, c.acc, 1.2);
      g += tpRect(-37, -5, 4, 4, 1, c.gold, c.gold, 0.2);
      g += tpRect(-37, 1, 4, 4, 1, c.gold, c.gold, 0.2);
      g += tpRect(-6, -27, 16, 10, 3, c.bg3, c.dm, 1.1);
      g += tpCirc(2, -22, 2.4, c.bg, c.dm, 0.9);
      g += tpRect(-28, -16, 54, 32, 6, c.bg2, c.st, 1.5);
      g += tpRect(-22, -11, 42, 22, 4, c.bg3, c.dm, 0.9);
      g += tpText(-1, 2.5, 'COIL', c.ink, 8, 'middle', '800');
      g += tpRect(26, -8, 18, 16, 7, c.bg, c.st, 1.3);
      g += tpLine(34, -6, 34, 6, c.dm, 0.9, 'round');
      g += tpLine(39, -5, 39, 5, c.dm, 0.9, 'round');
    } else if (id === 'horn') {
      g += tpCirc(-4, 1, 20, c.bg2, c.st, 1.5);
      g += tpCirc(-4, 1, 14, 'none', c.dm, 1);
      g += tpPath('M-15 1 a11 11 0 1 1 22 0 a8 8 0 1 1 -16 0 a5 5 0 1 1 10 0', 'none', c.dm, 1.1);
      g += tpCirc(-4, 1, 3, c.acc, c.acc, 0.3);
      g += tpPath('M14 -7 L35 -14 L35 16 L14 9 Z', c.bg3, c.st, 1.3);
      g += tpPath('M35 -14 L40 -12 L40 14 L35 16', 'none', c.st, 1.1);
      g += tpRect(-14, -28, 20, 10, 3, c.bg3, c.dm, 1.1);
      g += tpCirc(-4, -23, 2.1, c.bg, c.dm, 0.9);
    } else if (id === 'sensor') {
      g += tpRect(-16, -25, 16, 10, 3, c.bg3, c.dm, 1.1);
      g += tpCirc(-8, -20, 2.4, c.bg, c.dm, 0.9);
      g += tpRect(-28, -15, 46, 30, 9, c.bg2, c.st, 1.5);
      g += tpCirc(-12, 0, 8, c.bg3, c.dm, 1.1);
      g += tpCirc(-12, 0, 3, c.gold, c.gold, 0.4);
      g += tpRect(16, -11, 16, 22, 4, c.bg, c.acc, 1.2);
      g += tpCirc(22, -5, 1.4, c.gold, c.gold, 0.2);
      g += tpCirc(22, 5, 1.4, c.gold, c.gold, 0.2);
    } else if (id === 'crank') {
      g += tpRect(-14, -24, 18, 12, 3, c.bg3, c.dm, 1.1);
      g += tpCirc(-5, -18, 2.5, c.bg, c.dm, 0.9);
      g += tpRect(-40, -11, 64, 22, 10, c.bg2, c.st, 1.5);
      g += tpRect(20, -8, 16, 16, 4, c.gold, c.st, 1.1);
      g += tpRect(-46, -13, 10, 26, 3, c.bg3, c.acc, 1.1);
      g += tpCirc(-41, -5, 1.2, c.gold, c.gold, 0.2);
      g += tpCirc(-41, 5, 1.2, c.gold, c.gold, 0.2);
    } else if (id === 'temp') {
      g += tpRect(-9, -31, 18, 18, 4, c.bg, c.acc, 1.2);
      g += tpCirc(-3.5, -22, 1.3, c.gold, c.gold, 0.2);
      g += tpCirc(3.5, -22, 1.3, c.gold, c.gold, 0.2);
      g += tpHex(0, 2, 18, c.bg2, c.gold, 1.5);
      g += tpCirc(0, 2, 10, c.bg3, c.dm, 1);
      g += tpCirc(0, 2, 4.5, c.gold, c.gold, 0.4);
    } else if (id === 'map') {
      g += tpRect(-8, -26, 14, 10, 3, c.bg3, c.dm, 1.1);
      g += tpCirc(-1, -21, 2.2, c.bg, c.dm, 0.9);
      g += tpRect(-24, -16, 42, 32, 7, c.bg2, c.st, 1.5);
      g += tpRect(-19, -11, 32, 22, 4, c.bg3, c.dm, 0.9);
      g += tpText(-3, 2.5, 'MAP', c.ink, 7.5, 'middle', '800');
      g += tpCirc(-32, 0, 7, c.bg3, c.st, 1.3);
      g += tpCirc(-32, 0, 3, c.bg, c.dm, 0.9);
      g += tpRect(18, -11, 16, 22, 4, c.bg, c.acc, 1.2);
      g += tpCirc(24, -6, 1.3, c.gold, c.gold, 0.2);
      g += tpCirc(24, 0, 1.3, c.gold, c.gold, 0.2);
      g += tpCirc(24, 6, 1.3, c.gold, c.gold, 0.2);
    } else if (id === 'lambda') {
      g += tpRect(-42, -6, 12, 12, 3, c.bg, c.acc, 1.1);
      g += tpCirc(0, 0, 23, c.bg2, c.st, 1.5);
      g += tpCirc(0, 0, 17, c.bg3, c.dm, 1);
      for (var li = 0; li < 3; li++) {
        var la = Math.PI / 2 + li * 2 * Math.PI / 3;
        g += tpCirc(Math.cos(la) * 20, Math.sin(la) * 20, 2.2, c.bg, c.dm, 0.9);
      }
      g += tpHex(0, 0, 10, c.bg, c.gold, 1.2);
      g += tpCirc(0, 0, 3, c.gold, c.gold, 0.4);
    } else if (id === 'wss') {
      g += tpRect(-18, -27, 18, 10, 3, c.bg3, c.dm, 1.1);
      g += tpCirc(-9, -22, 2.3, c.bg, c.dm, 0.9);
      g += tpCirc(-14, 2, 14, c.bg2, c.st, 1.5);
      g += tpCirc(-14, 2, 8, c.bg3, c.dm, 1);
      g += tpCirc(-14, 2, 3, c.gold, c.gold, 0.4);
      g += tpRect(-6, -9, 34, 22, 8, c.bg2, c.st, 1.5);
      g += tpRect(22, -6, 14, 16, 4, c.bg, c.acc, 1.2);
      g += tpCirc(28, -2, 1.2, c.gold, c.gold, 0.2);
      g += tpCirc(28, 5, 1.2, c.gold, c.gold, 0.2);
    } else if (id === 'resistor') {
      g += tpLine(-48, 0, -30, 0, c.st, 1.6, 'round');
      g += tpLine(30, 0, 48, 0, c.st, 1.6, 'round');
      g += tpRect(-30, -8, 60, 16, 7, c.bg2, c.st, 1.4);
      g += tpRect(-22, -8, 5, 16, 1, c.blue, c.blue, 0.2);
      g += tpRect(-14, -8, 3, 16, 1, c.dm, c.dm, 0.2);
      g += tpRect(-8, -8, 5, 16, 1, c.red, c.red, 0.2);
      g += tpRect(14, -8, 4, 16, 1, c.gold, c.gold, 0.2);
    } else if (id === 'diode') {
      g += tpLine(-46, 0, -26, 0, c.st, 1.6, 'round');
      g += tpLine(26, 0, 46, 0, c.st, 1.6, 'round');
      g += tpRect(-26, -8, 52, 16, 5, c.bg2, c.st, 1.4);
      g += tpPath('M-12 -5 L0 0 L-12 5 Z', c.acc, c.acc, 0.4);
      g += tpLine(0, -6, 0, 6, c.acc, 1.2, 'round');
      g += tpRect(10, -8, 6, 16, 1, c.gold, c.gold, 0.2);
    } else if (def && (def.grid || def.custom)) {
      var n = def.pins ? def.pins.length : 4;
      var cols = def.cols || (def.layout && def.layout.cols) || 2;
      var rows = def.rows || (def.layout && def.layout.rows) || Math.ceil(n / cols);
      cols = Math.max(1, Math.min(cols, 6));
      rows = Math.max(1, Math.min(rows, 6));
      var bw = Math.min(104, Math.max(48, cols * 13 + 28));
      var bh = Math.min(62, Math.max(34, rows * 10 + 22));
      var topY = 4 - bh / 2;
      var cc = tpColors(inPrint, '#31d0aa');
      g += tpRect(-16, topY - 11, 32, 13, 4, cc.bg3, cc.st, 1.2);
      g += tpLine(-8, topY - 4.5, 8, topY - 4.5, cc.dm, 1, 'round');
      g += tpRect(-bw / 2, topY, bw, bh, 9, cc.bg2, cc.st, 1.5);
      g += tpRect(-bw / 2 + 4, topY + 4, bw - 8, bh - 12, 6, cc.bg, cc.dm, 0.9);
      var gx = cols > 1 ? Math.min(15, (bw - 28) / (cols - 1)) : 0;
      var gy = rows > 1 ? Math.min(9.5, (bh - 24) / (rows - 1)) : 0;
      var x0 = -gx * (cols - 1) / 2, y0 = topY + bh / 2 - 2 - gy * (rows - 1) / 2;
      var cr = Math.max(1.8, Math.min(4, Math.min(gx, gy) * 0.34));
      for (var rr = 0; rr < rows; rr++) for (var cl = 0; cl < cols; cl++) {
        if (rr * cols + cl >= n) break;
        var px = x0 + cl * gx, py = y0 + rr * gy;
        g += tpCirc(px, py, cr, cc.bg, cc.gold, 1.1);
        g += tpCirc(px, py, cr * 0.55, cc.bg3, cc.dm, 0.5);
        g += tpCirc(px, py, cr * 0.26, cc.gold, cc.gold, 0.2);
      }
    } else {
      g += tpRect(-30, -18, 60, 36, 7, c.bg2, c.st, 1.5);
      g += tpRect(-24, -12, 48, 24, 4, 'none', c.dm, 0.9);
      g += tpText(0, 2, def && def.short ? String(def.short).slice(0, 4) : 'DEV', c.ink, 9, 'middle', '700');
    }
    return g;
  }
  function hButtAngle(n) {
    if (!n) return 0;
    var best = null, bestLen = 0;
    hSegments().forEach(function (s) {
      if (s.a !== n.id && s.b !== n.id) return;
      var ends = hSegEnds(s);
      if (!ends) return;
      var p = s.a === n.id ? ends.b : ends.a;
      var dx = p.x - n.x, dy = p.y - n.y, len = Math.sqrt(dx * dx + dy * dy);
      if (len > bestLen) { bestLen = len; best = Math.atan2(dy, dx) * 180 / Math.PI; }
    });
    if (best == null || !isFinite(best)) return 0;
    while (best > 90) best -= 180;
    while (best <= -90) best += 180;
    return round1(best);
  }
  /* ---------- узлы ответвления жгутов: T-образный корпус с перекрестием и плашкой ---------- */
  function hLegWidth(st) {
    if (!st) return 3.5;
    var cfg = braidCfg();
    if (cfg.show && st.count > 1) return Math.max(8, Math.min(22, 6 + Math.sqrt(st.count) * 2.6));
    return st.count ? Math.min(16, 5 + st.count * 1.1) : 3.5;
  }
  function hPointLegs(n) {
    var legs = [];
    if (!n) return legs;
    hSegments().forEach(function (s) {
      if (s.a !== n.id && s.b !== n.id) return;
      var ends = hSegEnds(s);
      if (!ends) return;
      var far = (s.a === n.id) ? ends.b : ends.a;
      var dx = far.x - n.x, dy = far.y - n.y, L = Math.sqrt(dx * dx + dy * dy);
      if (L < 0.001) return;
      legs.push({ seg: s, x: dx / L, y: dy / L, len: L });
    });
    return legs;
  }
  function hPointRaw(id) {
    var arr = (project.harness && project.harness.nodes) || [];
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
    return null;
  }
  function hBranchIndex(id) {
    var arr = (project.harness && project.harness.nodes) || [];
    var k = 0;
    for (var i = 0; i < arr.length; i++) {
      var x = arr[i];
      var lc = hPointLegs(x).length;
      if (x.id === id) return lc >= 3 ? (k + 1) : 0;
      if (lc >= 3) k++;
    }
    return 0;
  }
  function hBranchAutoLabel(n) {
    return 'BP' + (hBranchIndex(n && n.id) || 1);
  }
  function hBranchLabel(n) {
    var raw = hPointRaw(n && n.id);
    var nm = raw && raw.name ? String(raw.name).trim() : '';
    return nm || hBranchAutoLabel(n);
  }
  function hBranchHubSVG(n, legs, inPrint, sel) {
    var stats = harnessStats();
    var T = 0;
    legs.forEach(function (lg) {
      var st = stats.map[lg.seg.id];
      var w = hLegWidth(st);
      if (w > T) T = w;
    });
    /* муфта-ответвление: по толщине чуть больше жгута, чтобы жгут целиком входил внутрь */
    var ow = Math.max(1.3, Math.min(2.6, T * 0.11));
    var portW = Math.max(10, T + 2 * ow + 1.2);
    var hw = portW / 2;
    var stubLen = portW * 0.95;
    var rh = portW * 0.58;
    /* ось для перекрестия — два самых противоположных луча */
    var bi = 0, bj = 1, minDot = Infinity;
    for (var i = 0; i < legs.length; i++) {
      for (var j = i + 1; j < legs.length; j++) {
        var dt = legs[i].x * legs[j].x + legs[i].y * legs[j].y;
        if (dt < minDot) { minDot = dt; bi = i; bj = j; }
      }
    }
    var ux = legs[bi].x - legs[bj].x, uy = legs[bi].y - legs[bj].y;
    var ul = Math.sqrt(ux * ux + uy * uy);
    if (ul < 0.001) { ux = -legs[bi].y; uy = legs[bi].x; ul = Math.sqrt(ux * ux + uy * uy) || 1; }
    ux /= ul; uy /= ul;
    var px = -uy, py = ux;
    /* материал корпуса — как у оболочки жгута, а не посторонняя серая наклейка */
    var edgeCol = inPrint ? '#1a1f26' : '#55697c';
    var fillCol = inPrint ? '#f1f4f7' : '#0f1922';
    var lineCol = inPrint ? '#3c434a' : '#9db1c4';
    var out = '<g class="h-point h-point-branch' + (sel ? ' selected' : '') + '" data-hnode="' + n.id + '" transform="translate(' + n.x + ',' + n.y + ')">';
    out += '<circle class="hub-hit" r="' + round1(hw * 2.95 + ow + 6) + '"/>';
    /* корпус = округлый центр + короткие патрубки по направлениям веток.
       Жгуты входят в патрубки прямо и скрываются внутри муфты, поэтому ничего не вылезает. */
    out += '<g class="h-hub-edge">';
    out += '<circle cx="0" cy="0" r="' + round1(rh + ow) + '" fill="' + edgeCol + '"/>';
    for (var g1 = 0; g1 < legs.length; g1++) out += '<line x1="0" y1="0" x2="' + round1(legs[g1].x * stubLen) + '" y2="' + round1(legs[g1].y * stubLen) + '" stroke="' + edgeCol + '" stroke-width="' + round1(portW + 2 * ow) + '"/>';
    out += '</g><g class="h-hub-fill">';
    out += '<circle cx="0" cy="0" r="' + round1(rh) + '" fill="' + fillCol + '"/>';
    for (var g2 = 0; g2 < legs.length; g2++) out += '<line x1="0" y1="0" x2="' + round1(legs[g2].x * stubLen) + '" y2="' + round1(legs[g2].y * stubLen) + '" stroke="' + fillCol + '" stroke-width="' + round1(portW) + '"/>';
    out += '</g>';
    /* лёгкий блик вдоль патрубков — как на оплётке/термоусадке */
    if (!inPrint) {
      out += '<g class="h-hub-sheen" fill="none" stroke="#ffffff" stroke-opacity=".10" stroke-width="' + round1(Math.max(1, portW * 0.09)) + '" stroke-linecap="round">';
      for (var g5 = 0; g5 < legs.length; g5++) {
        var sx5 = -legs[g5].y, sy5 = legs[g5].x, off5 = portW * 0.2;
        out += '<line x1="' + round1(-sx5 * off5) + '" y1="' + round1(-sy5 * off5) + '" x2="' + round1(legs[g5].x * stubLen * 0.72 - sx5 * off5) + '" y2="' + round1(legs[g5].y * stubLen * 0.72 - sy5 * off5) + '"/>';
      }
      out += '</g>';
    }
    /* перекрестие в центре */
    var ha = hw * 0.72;
    var lw = Math.max(1.1, hw * 0.15);
    out += '<g class="h-hub-cross" stroke="' + lineCol + '" stroke-width="' + round1(lw) + '">';
    out += '<line x1="' + round1(-ux * ha) + '" y1="' + round1(-uy * ha) + '" x2="' + round1(ux * ha) + '" y2="' + round1(uy * ha) + '"/>';
    out += '<line x1="' + round1(-px * ha) + '" y1="' + round1(-py * ha) + '" x2="' + round1(px * ha) + '" y2="' + round1(py * ha) + '"/>';
    out += '</g>';
    /* плашка с обозначением — в свободную от веток сторону */
    var ax = 0, ay = 0;
    legs.forEach(function (lg) { ax += lg.x; ay += lg.y; });
    var al = Math.sqrt(ax * ax + ay * ay);
    var upx, upy;
    if (al > 0.05) { upx = -ax / al; upy = -ay / al; }
    else { upx = px; upy = py; if (upy > 0) { upx = -upx; upy = -upy; } }
    var label = hBranchLabel(n);
    var fs = Math.max(9, round1(portW * 0.56));
    var bw = Math.max(portW * 1.9, round1(label.length * fs * 0.62 + portW * 0.9));
    var bh = Math.max(16, round1(portW * 0.82));
    var gap = portW * 0.3;
    var dist = portW * 0.6 + gap + bh / 2;
    var bx = upx * dist, by = upy * dist;
    var bFill = inPrint ? '#f4f6f8' : '#1a242f';
    var bStroke = inPrint ? '#4a5560' : '#4e6174';
    var bTxt = inPrint ? '#11161c' : '#d3dde8';
    out += '<g class="h-hub-badge">';
    out += '<rect x="' + round1(bx - bw / 2) + '" y="' + round1(by - bh / 2) + '" width="' + round1(bw) + '" height="' + round1(bh) + '" rx="' + round1(bh * 0.28) + '" fill="' + bFill + '" stroke="' + bStroke + '" stroke-width="' + round1(Math.max(1, portW * 0.06)) + '"/>';
    out += '<text x="' + round1(bx) + '" y="' + round1(by + fs * 0.36) + '" text-anchor="middle" font-size="' + round1(fs) + '" font-weight="600" font-family="Segoe UI,Inter,system-ui,sans-serif" fill="' + bTxt + '">' + esc(label) + '</text>';
    out += '</g>';
    out += '</g>';
    return out;
  }
  /* Иллюстрация распиновки узла жгута — та же, что рисуется на схеме при «Показать распиновку» */
  function harnessPinIlloSvg(n, c, def, inPrint, topClear, nrot) {
    if (!c || !def || !c.showPin) return '';
    if (!(def.face || def.grid)) return '';
    var iw, ih, inner = '';
    if (def.grid) {
      var gm = compactGridMeta(def);
      iw = gm.w; ih = gm.h;
      inner = compactGridIllo(c, def, inPrint, gm);
    } else {
      var psz = pinIlloSize(def);
      iw = psz.w; ih = psz.h;
      inner = compactFaceIllo(c, def, inPrint, iw) + faceSideLegendSvg(c, compactFaceRightEdge(def, iw), inPrint);
    }
    var top = (topClear == null ? 66 : topClear);
    var px = Math.round(-iw / 2), py = Math.round(-ih - top);
    /* отдельная группа-сосед (не внутри .h-node): стили rect узлов жгута не искажают иллюстрацию */
    var tr = 'translate(' + n.x + ',' + n.y + ')' + (nrot ? ' rotate(' + nrot + ')' : '') + ' translate(' + px + ',' + py + ')';
    var s = '<g class="pin-illo h-pin-illo" data-pin-illo="' + esc(c.id) + '" transform="' + tr + '">';
    if (!inPrint) s += '<rect class="pin-illo-hit" x="0" y="0" width="' + iw + '" height="' + ih + '" fill="transparent" pointer-events="all"/>';
    s += inner + '</g>';
    return s;
  }
  function hNodeSVG(n, inPrint) {
    var sel = !inPrint && state.sel[n.id];
    if (n.type === 'point') {
      var legList = hPointLegs(n);
      var legsN = legList.length;
      if (legsN >= 3) return hBranchHubSVG(n, legList, inPrint, sel);
      if (n.kind === 'butt') {
        var bang = hButtAngle(n);
        var bsleeve = inPrint ? '#f1ede6' : '#1b232d';
        var bstroke = inPrint ? '#8a5a2b' : '#7d90a4';
        var bshine = inPrint ? '' : '<path class="h-butt-shine" d="M-10 -3.4 H10" fill="none" stroke="#ffffff" stroke-opacity=".2" stroke-width="1.1" stroke-linecap="round"/>';
        var s = '<g class="h-point h-point-butt' + (sel ? ' selected' : '') + '" data-hnode="' + n.id + '" transform="translate(' + n.x + ',' + n.y + ')">';
        s += '<circle class="butt-hit" r="15"/>';
        s += '<g transform="rotate(' + bang + ')">';
        s += '<rect class="h-butt-sleeve" x="-16" y="-7" width="32" height="14" rx="5" fill="' + bsleeve + '" stroke="' + bstroke + '" stroke-width="1.4"/>';
        s += bshine + '</g></g>';
        return s;
      }
      return '<g class="h-point h-point-knot' + (sel ? ' selected' : '') + '" data-hnode="' + n.id + '" transform="translate(' + n.x + ',' + n.y + ')">' +
        '<line class="k1" x1="-7.5" y1="-7.5" x2="7.5" y2="7.5"/><line class="k2" x1="7.5" y1="-7.5" x2="-7.5" y2="7.5"/><circle class="knot-hit" r="14"/></g>';
    }
    var ref = n.comp.ref || '';
    var name = n.comp.name || LIB[n.comp.type].name;
    var hdef = LIB[n.comp.type];
    var cc = n.comp;
    var nrot = hNodeRot(cc);
    var rotAttr = nrot ? ' rotate(' + nrot + ')' : '';
    /* распиновка узла выводится на канву, как во вкладке «Схема» */
    var pinIlloSvg = harnessPinIlloSvg(n, cc, hdef, inPrint, isConnNode(cc) ? 92 : 64, nrot);
    if (isConnNode(cc)) {
      var upTitle = nrot ? ' transform="rotate(' + (-nrot) + ' 0 -82)"' : '';
      var upName = nrot ? ' transform="rotate(' + (-nrot) + ' 0 -71)"' : '';
      /* компонент из 3D-модели: векторный вид сверху (контуры) */
      if (hdef.aiModel && (hdef.aiModel.vec && hdef.aiModel.vec.top || hdef.aiModel.topImg)) {
        var mt = hdef.aiModel, mVecTop = !!(mt.vec && mt.vec.top);
        var mTw = 146, mTh = Math.round(mTw * mt.topH / mt.topW);
        if (mTh > 82) { mTh = 82; mTw = Math.round(mTh * mt.topW / mt.topH); }
        var ms = '<g class="h-node h-node-conn h-node-model' + (sel ? ' selected' : '') + '" data-hnode="' + n.id + '" data-hrot="' + nrot + '" transform="translate(' + n.x + ',' + n.y + ')' + rotAttr + '">';
        ms += '<path class="h-node-hit" d="M-86 -96 H86 V50 H-86 Z"/>';
        ms += '<text class="h-conn-title" x="0" y="-82" text-anchor="middle"' + upTitle + '>' + esc(shortName(ref, 16)) + '</text>';
        ms += '<text class="h-name" x="0" y="-71" text-anchor="middle"' + upName + '>' + esc(shortName(name, 26)) + '</text>';
        if (mVecTop) {
          ms += '<g class="h-model-top" pointer-events="none" transform="translate(' + round1(-mTw / 2) + ',' + round1(22 - mTh / 2) + ')"><svg x="0" y="0" width="' + mTw + '" height="' + mTh + '" viewBox="0 0 ' + mt.topW + ' ' + mt.topH + '" preserveAspectRatio="xMidYMid meet">' + aiModelVecBody(mt, null, 'top', inPrint) + '</svg></g>';
        } else {
          ms += '<g class="h-model-top" pointer-events="none" transform="translate(' + round1(-mTw / 2) + ',' + round1(22 - mTh / 2) + ')"><image x="0" y="0" width="' + mTw + '" height="' + mTh + '" href="' + mt.topImg + '" preserveAspectRatio="xMidYMid meet"/></g>';
        }
        ms += '<path class="h-conn-stub" d="M0 10 C-9 22 -5 34 0 44"/>';
        ms += '<circle class="h-conn-dot" cx="0" cy="44" r="2.2"/>';
        ms += '</g>';
        return ms + pinIlloSvg;
      }
      if (hdef.ss34) {
        var ss = '<g class="h-node h-node-conn' + (sel ? ' selected' : '') + '" data-hnode="' + n.id + '" data-hrot="' + nrot + '" transform="translate(' + n.x + ',' + n.y + ')' + rotAttr + '">';
        ss += '<path class="h-node-hit" d="M-54 -96 H54 V50 H-54 Z"/>';
        ss += '<text class="h-conn-title" x="0" y="-82" text-anchor="middle"' + upTitle + '>' + esc(shortName(ref, 16)) + '</text>';
        ss += '<text class="h-name" x="0" y="-71" text-anchor="middle"' + upName + '>' + esc(shortName(name, 26)) + '</text>';
        ss += '<text class="h-conn-ab" x="0" y="-59" text-anchor="middle">' + (hdef.ss34 === 2 ? 'B · 2389578-2' : 'A · 2389578-1') + '</text>';
        var ssIw = 86, ssIy = -56;
        var ssFlip = 'translate(0,' + round1(2 * ssIy + ssIw * 190 / 240) + ') scale(1,-1)';
        ss += '<g transform="' + ssFlip + '">' + connViewTop(-ssIw / 2, ssIy, ssIw, inPrint) + '</g>';
        ss += '<path class="h-conn-stub" d="M0 10 C-9 22 -5 34 0 44"/>';
        ss += '<circle class="h-conn-dot" cx="0" cy="44" r="2.2"/>';
        ss += '</g>';
        return ss + pinIlloSvg;
      }
      if (hdef.series) {
        var dcs = '<g class="h-node h-node-conn' + (sel ? ' selected' : '') + '" data-hnode="' + n.id + '" data-hrot="' + nrot + '" transform="translate(' + n.x + ',' + n.y + ')' + rotAttr + '">';
        dcs += '<path class="h-node-hit" d="M-74 -68 H74 V48 H-74 Z"/>';
        dcs += '<text class="h-conn-title" x="0" y="-82" text-anchor="middle"' + upTitle + '>' + esc(shortName(ref, 16)) + '</text>';
        dcs += '<text class="h-name" x="0" y="-71" text-anchor="middle"' + upName + '>' + esc(shortName(name, 26)) + '</text>';
        dcs += deutschHarnessSvg(hdef.positions, hdef, inPrint);
        dcs += '</g>';
        return dcs + pinIlloSvg;
      }
      var iw = 86, gx1 = -90, gx2 = 4, iy = -56;
      var cs = '<g class="h-node h-node-conn' + (sel ? ' selected' : '') + '" data-hnode="' + n.id + '" data-hrot="' + nrot + '" transform="translate(' + n.x + ',' + n.y + ')' + rotAttr + '">';
      cs += '<path class="h-node-hit" d="M-102 -96 H102 V50 H-102 Z"/>';
      cs += '<text class="h-conn-title" x="0" y="-82" text-anchor="middle"' + upTitle + '>' + esc(shortName(ref, 16)) + '</text>';
      cs += '<text class="h-name" x="0" y="-71" text-anchor="middle"' + upName + '>' + esc(shortName(name, 26)) + '</text>';
      var flipT = 'translate(0,' + round1(2 * iy + iw * 190 / 240) + ') scale(1,-1)';
      cs += '<g class="h-tap" data-htap="0">';
      cs += '<text class="h-conn-ab" x="' + (gx1 + iw / 2) + '" y="-59" text-anchor="middle">A · 2389578-1</text>';
      cs += '<g transform="' + flipT + '">' + connViewTop(gx1, iy, iw, inPrint) + '</g>';
      cs += '<rect class="h-tap-hit" x="-95" y="-67" width="92" height="112" rx="8"/>';
      cs += '</g>';
      cs += '<g class="h-tap" data-htap="1">';
      cs += '<text class="h-conn-ab" x="' + (gx2 + iw / 2) + '" y="-59" text-anchor="middle">B · 2389578-2</text>';
      cs += '<g transform="' + flipT + '">' + connViewTop(gx2, iy, iw, inPrint) + '</g>';
      cs += '<rect class="h-tap-hit" x="3" y="-67" width="92" height="112" rx="8"/>';
      cs += '</g>';
      cs += '<path class="h-conn-stub" d="M-47 10 C-56 22 -52 34 -47 44"/>';
      cs += '<path class="h-conn-stub" d="M47 10 C56 22 52 34 47 44"/>';
      cs += '<circle class="h-conn-dot" cx="-47" cy="44" r="2.2"/>';
      cs += '<circle class="h-conn-dot" cx="47" cy="44" r="2.2"/>';
      cs += '</g>';
      return cs + pinIlloSvg;
    }
    var tvTitle = nrot ? ' transform="rotate(' + (-nrot) + ' 0 -54)"' : '';
    var tvName = nrot ? ' transform="rotate(' + (-nrot) + ' 0 -43)"' : '';
    var tvs = '<g class="h-node h-node-conn h-node-top' + (sel ? ' selected' : '') + '" data-hnode="' + n.id + '" data-hrot="' + nrot + '" transform="translate(' + n.x + ',' + n.y + ')' + rotAttr + '">';
    tvs += '<path class="h-node-hit" d="M-80 -66 H80 V46 H-80 Z"/>';
    tvs += '<text class="h-conn-title" x="0" y="-54" text-anchor="middle"' + tvTitle + '>' + esc(shortName(ref, 16)) + '</text>';
    tvs += '<text class="h-name" x="0" y="-43" text-anchor="middle"' + tvName + '>' + esc(shortName(name, 24)) + '</text>';
    tvs += '<g class="h-top-view" pointer-events="none">' + harnessTopViewSvg(cc, hdef, inPrint) + '</g>';
    tvs += '</g>';
    return tvs + pinIlloSvg;
  }
  function harnessKnotCurves(stats) {
    var out = { hide: {}, paths: [] };
    var cmap = stats && stats.map ? stats.map : null;
    hNodes().forEach(function (n) {
      if (n.type !== 'point') return;
      var linked = hSegments().filter(function (s) { return s.a === n.id || s.b === n.id; });
      if (linked.length < 2) return;
      var legs = [];
      linked.forEach(function (s) {
        var ends = hSegEnds(s);
        if (!ends) return;
        legs.push({ seg: s, a: s.a === n.id ? ends.b : ends.a });
      });
      if (legs.length < 2) return;
      /* ветвление (3+ лучей): жгуты идут прямо в муфту-ответвление, без веера парных кривых */
      if (legs.length >= 3) return;
      function pushPair(legA, legB) {
        var aP = legA.a, bP = legB.a;
        var v1 = { x: n.x - aP.x, y: n.y - aP.y };
        var v2 = { x: bP.x - n.x, y: bP.y - n.y };
        var l1 = Math.sqrt(v1.x * v1.x + v1.y * v1.y) || 1;
        var l2 = Math.sqrt(v2.x * v2.x + v2.y * v2.y) || 1;
        v1.x /= l1; v1.y /= l1;
        v2.x /= l2; v2.y /= l2;
        var r = Math.max(8, Math.min(48, Math.min(l1, l2) * 0.35));
        var p1 = { x: round1(n.x - v1.x * r), y: round1(n.y - v1.y * r) };
        var p2 = { x: round1(n.x + v2.x * r), y: round1(n.y + v2.y * r) };
        var c1 = cmap && cmap[legA.seg.id] ? cmap[legA.seg.id].count : (legA.seg.count || 0);
        var c2 = cmap && cmap[legB.seg.id] ? cmap[legB.seg.id].count : (legB.seg.count || 0);
        var tb1 = cmap && cmap[legA.seg.id] ? (cmap[legA.seg.id].tube || 0) : 0;
        var tb2 = cmap && cmap[legB.seg.id] ? (cmap[legB.seg.id].tube || 0) : 0;
        out.paths.push({
          a: aP, b: bP, p1: p1, p2: p2, ctrl: { x: n.x, y: n.y },
          seg1: legA.seg.id, seg2: legB.seg.id, count: Math.max(c1, c2), tube: Math.max(tb1, tb2)
        });
      }
      legs.forEach(function (lg) { out.hide[lg.seg.id] = true; });
      if (legs.length === 2) {
        pushPair(legs[0], legs[1]);
      } else {
        for (var i = 0; i < legs.length; i++) {
          for (var j = i + 1; j < legs.length; j++) pushPair(legs[i], legs[j]);
        }
      }
    });
    return out;
  }
  function knotCurveSamples(k) {
    var cfg = braidCfg();
    var pitchPx = Math.max(18, Math.min(54, cfg.pitch * 0.56));
    var step = Math.max(2.4, pitchPx / 12);
    var pts = [];
    function addLine(x1, y1, x2, y2) {
      var dx = x2 - x1, dy = y2 - y1, L = Math.sqrt(dx * dx + dy * dy);
      if (L < 0.01) return;
      var n = Math.max(1, Math.ceil(L / step));
      for (var i = 1; i <= n; i++) pts.push({ x: x1 + dx * i / n, y: y1 + dy * i / n });
    }
    pts.push({ x: k.a.x, y: k.a.y });
    addLine(k.a.x, k.a.y, k.p1.x, k.p1.y);
    var N = 36;
    for (var i = 1; i <= N; i++) {
      var t = i / N, mt = 1 - t;
      pts.push({
        x: mt * mt * k.p1.x + 2 * mt * t * k.ctrl.x + t * t * k.p2.x,
        y: mt * mt * k.p1.y + 2 * mt * t * k.ctrl.y + t * t * k.p2.y
      });
    }
    addLine(k.p2.x, k.p2.y, k.b.x, k.b.y);
    var cum = [0];
    for (var j = 1; j < pts.length; j++) {
      cum.push(cum[j - 1] + Math.sqrt(Math.pow(pts[j].x - pts[j - 1].x, 2) + Math.pow(pts[j].y - pts[j - 1].y, 2)));
    }
    return { pts: pts, cum: cum, L: cum[cum.length - 1] };
  }
  function knotStrandD(sm, amp, angle, dir, pitchPx) {
    var pts = sm.pts, cum = sm.cum, d = '';
    for (var i = 0; i < pts.length; i++) {
      var p0 = pts[Math.max(0, i - 1)], p1 = pts[Math.min(pts.length - 1, i + 1)];
      var tx = p1.x - p0.x, ty = p1.y - p0.y, tl = Math.sqrt(tx * tx + ty * ty) || 1;
      var nx = -ty / tl, ny = tx / tl;
      var off = amp * Math.sin(angle + dir * 2 * Math.PI * cum[i] / pitchPx);
      d += (d ? ' L' : 'M') + round1(pts[i].x + nx * off) + ' ' + round1(pts[i].y + ny * off);
    }
    return d;
  }
  /* Визуализация материала жгута на канве: труба с текстурой (термоусадка / гофра / «Кобра»). */
  function hMatTubeSvg(points, wid, st, sel, clipId, inPrint) {
    var n = points.length;
    if (n < 2 || !st) return '';
    var hw = wid / 2, cum = [0], i;
    for (i = 1; i < n; i++) cum.push(cum[i - 1] + Math.sqrt(Math.pow(points[i].x - points[i - 1].x, 2) + Math.pow(points[i].y - points[i - 1].y, 2)));
    var L = cum[n - 1];
    if (L < 0.5) return '';
    var tan = function (i0) {
      var p0 = points[Math.max(0, i0 - 1)], p1 = points[Math.min(n - 1, i0 + 1)];
      var dx = p1.x - p0.x, dy = p1.y - p0.y, l = Math.sqrt(dx * dx + dy * dy) || 1;
      return { x: dx / l, y: dy / l };
    };
    var nrm = function (i0) { var t = tan(i0); return { x: -t.y, y: t.x }; };
    /* контур трубы с закруглёнными торцами */
    var d = '';
    for (i = 0; i < n; i++) { var nn = nrm(i); d += (i ? ' L' : 'M') + round1(points[i].x + nn.x * hw) + ' ' + round1(points[i].y + nn.y * hw); }
    var tE = tan(n - 1), nE = nrm(n - 1);
    for (i = 1; i <= 7; i++) { var a = Math.PI * i / 8; d += ' L' + round1(points[n - 1].x + nE.x * Math.cos(a) * hw + tE.x * Math.sin(a) * hw) + ' ' + round1(points[n - 1].y + nE.y * Math.cos(a) * hw + tE.y * Math.sin(a) * hw); }
    for (i = n - 1; i >= 0; i--) { var nn2 = nrm(i); d += ' L' + round1(points[i].x - nn2.x * hw) + ' ' + round1(points[i].y - nn2.y * hw); }
    var tS = tan(0), nS = nrm(0);
    for (i = 1; i <= 7; i++) { var a2 = Math.PI * (1 - i / 8); d += ' L' + round1(points[0].x + nS.x * Math.cos(a2) * hw - tS.x * Math.sin(a2) * hw) + ' ' + round1(points[0].y + nS.y * Math.cos(a2) * hw - tS.y * Math.sin(a2) * hw); }
    d += ' Z';
    /* точка и нормаль на расстоянии s от начала */
    var ptAt = function (s) {
      if (s <= 0) { var n0 = nrm(0); return { x: points[0].x, y: points[0].y, nx: n0.x, ny: n0.y }; }
      if (s >= L) { var n1 = nrm(n - 1); return { x: points[n - 1].x, y: points[n - 1].y, nx: n1.x, ny: n1.y }; }
      var lo = 0, hi = n - 1;
      while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
      var f = (s - cum[lo]) / Math.max(1e-6, cum[hi] - cum[lo]);
      var nA = nrm(lo), nB = nrm(hi);
      return { x: points[lo].x + (points[hi].x - points[lo].x) * f, y: points[lo].y + (points[hi].y - points[lo].y) * f, nx: nA.x + (nB.x - nA.x) * f, ny: nA.y + (nB.y - nA.y) * f };
    };
    var out = '';
    /* подсветка выделения — отдельным слоем, чтобы переключать классом .selected без перерисовки */
    if (!inPrint) out += '<path class="h-mat-halo" d="' + d + '" fill="none" stroke="#ffb866" stroke-width="' + round1(wid + 5) + '" stroke-linejoin="round"/>';
    out += '<path class="h-mat-body" d="' + d + '" fill="' + st.base + '" stroke="' + (inPrint ? '#1a2026' : st.edge) + '" stroke-width="1.15" stroke-linejoin="round"/>';
    out += '<defs><clipPath id="' + clipId + '"><path d="' + d + '"/></clipPath></defs>';
    out += '<g clip-path="url(#' + clipId + ')">';
    var s0, p;
    if (st.kind === 'shrink') {
      var hl = '';
      for (i = 0; i < n; i++) { var nh = nrm(i); hl += (i ? ' L' : 'M') + round1(points[i].x - nh.x * hw * 0.38) + ' ' + round1(points[i].y - nh.y * hw * 0.38); }
      out += '<path d="' + hl + '" fill="none" stroke="' + st.hi + '" stroke-width="' + round1(Math.max(1.2, wid * 0.2)) + '" stroke-linecap="round"/>';
      if (st.glue) {
        var gl = '';
        for (i = 0; i < n; i++) gl += (i ? ' L' : 'M') + round1(points[i].x) + ' ' + round1(points[i].y);
        out += '<path d="' + gl + '" fill="none" stroke="#d99b38" stroke-width="' + round1(Math.max(1.1, wid * 0.14)) + '" opacity=".72" stroke-linecap="round"/>';
      }
    } else if (st.kind === 'corr' || st.kind === 'slit') {
      var step = Math.max(4.6, wid * 0.44);
      for (s0 = step * 0.5; s0 < L; s0 += step) {
        p = ptAt(s0);
        out += '<line x1="' + round1(p.x + p.nx * (hw - 0.6)) + '" y1="' + round1(p.y + p.ny * (hw - 0.6)) + '" x2="' + round1(p.x - p.nx * (hw - 0.6)) + '" y2="' + round1(p.y - p.ny * (hw - 0.6)) + '" stroke="' + st.rib + '" stroke-width="' + round1(Math.max(1.1, wid * 0.14)) + '"/>';
        p = ptAt(s0 + step * 0.5);
        out += '<line x1="' + round1(p.x + p.nx * (hw - 0.6)) + '" y1="' + round1(p.y + p.ny * (hw - 0.6)) + '" x2="' + round1(p.x - p.nx * (hw - 0.6)) + '" y2="' + round1(p.y - p.ny * (hw - 0.6)) + '" stroke="' + st.ridge + '" stroke-width="' + round1(Math.max(1, wid * 0.12)) + '"/>';
      }
      if (st.kind === 'slit') {
        var sl = '';
        for (i = 0; i < n; i++) sl += (i ? ' L' : 'M') + round1(points[i].x) + ' ' + round1(points[i].y);
        out += '<path d="' + sl + '" fill="none" stroke="#ffb066" stroke-width="' + round1(Math.max(1, wid * 0.12)) + '" stroke-dasharray="5 4" opacity=".6"/>';
      }
    } else if (st.kind === 'cobra') {
      var step2 = Math.max(4.4, wid * 0.46), lead = Math.max(7, wid * 1.15), bi = 0;
      for (s0 = -lead; s0 < L + step2; s0 += step2) {
        var sA = Math.max(0, Math.min(L, s0)), sB = Math.max(0, Math.min(L, s0 + lead));
        var pa = ptAt(sA), pb = ptAt(sB);
        out += '<path d="M' + round1(pa.x + pa.nx * (hw - 0.7)) + ' ' + round1(pa.y + pa.ny * (hw - 0.7)) + ' L' + round1(pb.x - pb.nx * (hw - 0.7)) + ' ' + round1(pb.y - pb.ny * (hw - 0.7)) + '" stroke="' + ((bi % 2 === 0) ? st.band : '#2a3847') + '" stroke-width="' + round1(Math.max(2.2, step2 * 0.58)) + '" stroke-linecap="butt"/>';
        bi++;
      }
    }
    out += '</g>';
    return out;
  }
  function hSegSVG(st, inPrint, braidData, knotHide) {
    if (!inPrint && state.hBendDraft && state.hBendDraft.segId === st.id) return '';
    if (!inPrint && knotHide && knotHide[st.id]) return '';
    var ends = hSegEnds(st.seg);
    if (!ends) return '';
    var a = ends.a, b = ends.b;
    var sel = !inPrint && state.sel[st.id];
    var cfg = braidCfg();
    var bd = braidData || harnessBraidData();
    var segItem = bd.segMap[st.id];
    var useBraid = !!(cfg.show && st.count > 1 && segItem && segItem.pack.entries.length > 1);
    var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    var badge = '';
    if (!useBraid) {
      var wid = st.count ? Math.min(16, 5 + st.count * 1.1) : 3.5;
      var mdef = hMatById(st.seg && st.seg.mat);
      var mst = (!cfg.show && mdef) ? hMatStyleFor(mdef) : null;
      if (mst) {
        var mclip = (inPrint ? 'hmatp-' : 'hmat-') + String(st.id).replace(/[^A-Za-z0-9_-]/g, '_');
        /* толщина жгута с материалом та же, что у жгута с плетением, — при переключении вида жгут не «прыгает» */
        var mwid = st.count ? Math.max(8, Math.min(22, 6 + Math.sqrt(st.count) * 2.6)) : 3.5;
        var ms = '<g data-hseg="' + st.id + '" class="h-mat-group' + (sel ? ' selected' : '') + '" data-hmat="' + esc(mdef.id) + '">';
        ms += hMatTubeSvg([{ x: a.x, y: a.y }, { x: b.x, y: b.y }], mwid, mst, sel, mclip, inPrint);
        ms += '<line class="h-hit" x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '"/>';
        ms += badge;
        ms += '</g>';
        return ms;
      }
      var cls = 'h-seg' + (sel ? ' selected' : '') + (st.count ? ' hot' : '');
      var dash = st.count ? '' : ' stroke-dasharray="6 6"';
      var s = '<g data-hseg="' + st.id + '">';
      s += '<line class="' + cls + '" x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '" stroke-width="' + wid + '"' + dash + '/>';
      s += '<line class="h-hit" x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '"/>';
      s += badge;
      s += '</g>';
      return s;
    }
    var dx = b.x - a.x, dy = b.y - a.y;
    var L = Math.sqrt(dx * dx + dy * dy);
    if (L < 1) return '';
    var ang = Math.atan2(dy, dx) * 180 / Math.PI;
    var widB = Math.max(8, Math.min(22, 6 + Math.sqrt(st.count) * 2.6));
    var hw = widB / 2;
    var clipId = 'hbraid-' + String(st.id).replace(/[^A-Za-z0-9_-]/g, '_');
    var out = '<g data-hseg="' + st.id + '">';
    out += '<g transform="translate(' + round1(a.x) + ',' + round1(a.y) + ') rotate(' + round1(ang) + ')">';
    out += '<defs><clipPath id="' + clipId + '"><rect x="0" y="' + (-hw) + '" width="' + round1(L) + '" height="' + widB + '" rx="' + hw + '"/></clipPath></defs>';
    out += '<rect class="h-braid-bg' + (sel ? ' selected' : '') + (st.count ? ' hot' : '') + '" x="0" y="' + (-hw) + '" width="' + round1(L) + '" height="' + widB + '" rx="' + hw + '"/>';
    out += '<g clip-path="url(#' + clipId + ')">';
    var pack = segItem.pack;
    var maxR = pack.outerR || 1;
    var ampMax = Math.max(1, hw - 1.4);
    var pitchPx = Math.max(18, Math.min(54, cfg.pitch * 0.56));
    out += '<line x1="0" y1="0" x2="' + round1(L) + '" y2="0" stroke="rgba(255,255,255,.07)" stroke-width="' + round1(widB) + '"/>';
    var ent = pack.entries.slice().sort(function (x, y) { return (x.layer - y.layer) || (x.idx - y.idx); });
    var maxD = 0; ent.forEach(function (e) { if (e.diameter > maxD) maxD = e.diameter; });
    ent.forEach(function (e) {
      var amp = e.radius > 0 ? (e.radius / maxR) * ampMax : 0;
      var dir = e.dir || 1;
      var d = '';
      var step = Math.max(2.4, pitchPx / 12);
      for (var x = 0; x <= L + 0.001; x += step) {
        var xx = Math.min(L, x);
        var yy = amp * Math.sin(e.angle + dir * 2 * Math.PI * xx / pitchPx);
        d += (d ? ' L' : 'M') + round1(xx) + ' ' + round1(yy);
      }
      var sw = 1.05 + (e.diameter / (maxD || 1)) * 0.65;
      var col = (e.w && e.w.color) || '#9fb3c8';
      if (!inPrint) out += '<path d="' + d + '" fill="none" stroke="rgba(8,12,18,.55)" stroke-width="' + round1(sw + 1.2) + '" stroke-linecap="round"/>';
      out += '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="' + round1(sw) + '" stroke-linecap="round" opacity=".96"/>';
    });
    out += '</g>';
    out += '<rect class="h-braid-outline' + (sel ? ' selected' : '') + '" x="0" y="' + (-hw) + '" width="' + round1(L) + '" height="' + widB + '" rx="' + hw + '"/>';
    out += '</g>';
    out += '<line class="h-hit" x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '"/>';
    out += badge;
    out += '</g>';
    return out;
  }
  function renderHarness() {
    var h = ensureHarness();
    if (formboardCfg().on) { renderFormboard(); return; }
    var bg = '';
    if (h.bg && h.showBg !== false) {
      bg = '<image class="bg-img" href="' + h.bg + '" x="' + h.bgX + '" y="' + h.bgY + '" width="' + h.bgW + '" height="' + h.bgH + '" opacity="' + (h.bgOpacity == null ? 0.5 : h.bgOpacity) + '" preserveAspectRatio="none"/>';
    }
    var stats = harnessStats();
    var bd = harnessBraidData();
    var knots = state.viewMode === 'harness' ? harnessKnotCurves(stats) : { hide: {}, paths: [] };
    var segs = stats.rawList.map(function (st) { return hSegSVG(st, false, bd, knots.hide); }).join('');
    var curveSvg = knots.paths.map(function (k) {
      var d = 'M' + round1(k.a.x) + ' ' + round1(k.a.y) +
        ' L' + round1(k.p1.x) + ' ' + round1(k.p1.y) +
        ' Q' + round1(k.ctrl.x) + ' ' + round1(k.ctrl.y) + ' ' + round1(k.p2.x) + ' ' + round1(k.p2.y) +
        ' L' + round1(k.b.x) + ' ' + round1(k.b.y);
      var selC = !!(state.sel[k.seg1] || state.sel[k.seg2]);
      var cfg = braidCfg();
      var item = bd.segMap[k.seg1] || bd.segMap[k.seg2];
      if (bd.segMap[k.seg2] && (!item || bd.segMap[k.seg2].pack.entries.length > item.pack.entries.length)) item = bd.segMap[k.seg2];
      var useBraid = !!(cfg.show && k.count > 1 && item && item.pack.entries.length > 1);
      if (!useBraid) {
        var wid = k.count ? Math.min(16, 5 + k.count * 1.1) : 3.5;
        var kmat = hSegmentMat(k.seg1) || hSegmentMat(k.seg2);
        var kmst = (!cfg.show && kmat) ? hMatStyleFor(kmat) : null;
        if (kmst) {
          var kclip = 'hmat-' + String(k.seg1).replace(/[^A-Za-z0-9_-]/g, '_');
          var ksm = knotCurveSamples(k);
          return '<g data-hseg="' + k.seg1 + '" class="h-mat-group' + (selC ? ' selected' : '') + '" data-hmat="' + esc(kmat.id) + '">' +
            hMatTubeSvg(ksm.pts, wid, kmst, selC, kclip, false) +
            '<path class="h-hit" d="' + d + '" fill="none"/></g>';
        }
        var cls = 'h-seg h-knot-curve' + (selC ? ' selected' : '') + (k.count ? ' hot' : '');
        var dash = k.count ? '' : ' stroke-dasharray="6 6"';
        return '<g data-hseg="' + k.seg1 + '"><path class="' + cls + '" d="' + d + '" stroke-width="' + wid + '"' + dash + '/><path class="h-hit" d="' + d + '" fill="none"/></g>';
      }
      var widB = Math.max(8, Math.min(22, 6 + Math.sqrt(k.count) * 2.6));
      var hw = widB / 2;
      var pitchPx = Math.max(18, Math.min(54, cfg.pitch * 0.56));
      var ampMax = Math.max(1, hw - 1.4);
      var pack = item.pack;
      var maxR = pack.outerR || 1;
      var sm = knotCurveSamples(k);
      var out = '<g data-hseg="' + k.seg1 + '">';
      out += '<path class="h-braid-cbg' + (selC ? ' selected' : '') + (k.count ? ' hot' : '') + '" d="' + d + '" style="stroke-width:' + round1(widB) + 'px"/>';
      out += '<path class="h-braid-cfill" d="' + d + '" style="stroke-width:' + round1(widB - 2.6) + 'px"/>';
      var ent = pack.entries.slice().sort(function (x, y) { return (x.layer - y.layer) || (x.idx - y.idx); });
      var maxD = 0; ent.forEach(function (e) { if (e.diameter > maxD) maxD = e.diameter; });
      ent.forEach(function (e) {
        var amp = e.radius > 0 ? (e.radius / maxR) * ampMax : 0;
        var dir = e.dir || 1;
        var sd = knotStrandD(sm, amp, e.angle, dir, pitchPx);
        var sw = 1.05 + (e.diameter / (maxD || 1)) * 0.65;
        var col = (e.w && e.w.color) || '#9fb3c8';
        out += '<path d="' + sd + '" fill="none" stroke="rgba(8,12,18,.55)" stroke-width="' + round1(sw + 1.2) + '" stroke-linecap="round"/>';
        out += '<path d="' + sd + '" fill="none" stroke="' + col + '" stroke-width="' + round1(sw) + '" stroke-linecap="round" opacity=".96"/>';
      });
      out += '<path class="h-hit" d="' + d + '" fill="none"/>';
      out += '</g>';
      return out;
    }).join('');
    var nodes = hNodes().map(function (n) { return hNodeSVG(n); }).join('');
    var lenLabels = stats.list.map(function (st) {
      var endsL = hSegEnds(st.seg);
      if (!endsL) return '';
      var la = endsL.a, lb = endsL.b;
      var ldx = lb.x - la.x, ldy = lb.y - la.y, lLen = Math.sqrt(ldx * ldx + ldy * ldy) || 1;
      var lt = (typeof st.seg.lblT === 'number') ? st.seg.lblT : 0.5;
      lt = Math.max(0.02, Math.min(0.98, lt));
      var lpx = la.x + ldx * lt, lpy = la.y + ldy * lt;
      var lnx = -ldy / lLen, lny = ldx / lLen;
      if (lny > 0) { lnx = -lnx; lny = -lny; }
      var lwid = st.count ? Math.min(16, 5 + st.count * 1.1) : 3.5;
      var loff = Math.max(14, lwid / 2 + 11);
      var lx = lpx + lnx * loff, ly = lpy + lny * loff;
      var lbMat = hMatById(st.mat);
      var ltext = fmtN(st.length, 2) + ' м' + (lbMat ? ' · ' + hMatShortName(lbMat) : '');
      var lbw = Math.max(32, Math.round(ltext.length * 4.6 + 12));
      var lsel = !!state.sel[st.id];
      return '<g class="h-len-label' + (lsel ? ' selected' : '') + '" data-hlen="' + st.id + '" title="Двойной клик — изменить длину жгута" transform="translate(' + round1(lx) + ',' + round1(ly) + ')">' +
        '<rect x="' + (-lbw / 2) + '" y="-8" width="' + lbw + '" height="16" rx="4" style="pointer-events:all"/>' +
        '<text x="0" y="3.5" text-anchor="middle">' + ltext + '</text></g>';
    }).join('');
    layerWires().innerHTML = bg + segs + curveSvg + lenLabels;
    layerComps().innerHTML = nodes;
    refreshTransform();
    renderOverlay();
    $('#emptyState').classList.add('hidden');
    var hp = document.getElementById('hPinout');
    if (hp && !hp.hidden && (!state.hPinoutId || !compById(state.hPinoutId))) closeHPinout();
    else if (hp && !hp.hidden && !state.hPinoutOff) positionHPinout();
    renderStatus();
  }
  /* ---------- inline-редактор длины жгута (двойной клик по подписи длины) ---------- */
  var _hLenEditInput = null;
  var _hLenLastDown = null;
  var _hLenOpenedAt = 0;
  function closeHarnessLenEditor() {
    if (_hLenEditInput && _hLenEditInput.parentNode) _hLenEditInput.parentNode.removeChild(_hLenEditInput);
    _hLenEditInput = null;
  }
  function openHarnessLenEditor(segId) {
    closeHarnessLenEditor();
    _hLenOpenedAt = Date.now();
    var hsE = harnessStats();
    var bundleE = hsE.bundleBySeg[segId];
    if (!bundleE) return;
    var curVal = bundleE.lengthManual ? bundleE.length : bundleE.lengthAuto;
    var lab = layerWires().querySelector('.h-len-label[data-hlen="' + segId + '"]');
    var lr = lab ? lab.getBoundingClientRect() : null;
    var inp = document.createElement('input');
    inp.className = 'wire-label-input';
    inp.type = 'number';
    inp.step = '0.05';
    inp.min = '0';
    inp.value = String(Math.round(curVal * 100) / 100);
    inp.title = 'Длина жгута, м. Enter — применить, Esc — отмена. Пусто — авто';
    document.body.appendChild(inp);
    _hLenEditInput = inp;
    if (lr) {
      inp.style.left = Math.round(lr.left + lr.width / 2 - 40) + 'px';
      inp.style.top = Math.round(lr.top - 2) + 'px';
      inp.style.width = '80px';
    }
    var done = false;
    function finish(apply) {
      if (done) return;
      done = true;
      var v = parseFloat(inp.value);
      if (_hLenEditInput === inp) _hLenEditInput = null;
      if (inp.parentNode) inp.parentNode.removeChild(inp);
      if (apply) {
        pushHistory();
        hApplyBundleLen(segId, isFinite(v) && v > 0 ? v : 0);
        renderAll();
      }
    }
    inp.addEventListener('keydown', function (ev) {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
    });
    inp.addEventListener('blur', function () { finish(true); });
    inp.focus();
    inp.select();
  }
  /* ---------- всплывающее окно распиновки узла жгута (ПКМ по узлу) ---------- */
  function closeHPinout() {
    var p = document.getElementById('hPinout');
    if (p) p.hidden = true;
    state.hPinoutId = null;
    state.hPinoutOff = null;
  }
  function openHPinout(id) {
    var c = compById(id); if (!c) { closeHPinout(); return; }
    var def = LIB[c.type];
    var pop = document.getElementById('hPinout');
    if (!pop) return;
    var body = '';
    var flipBtn = '';
    if (def.face && !def.grid) {
      var vs = c.viewSide === 'front' ? 'front' : 'back';
      var fs = facePanelSVG({ id: c.id, type: c.type, x: 0, y: 0, ref: c.ref || '', name: c.name || '', viewSide: vs }, false, true);
      flipBtn = '<button class="h-pinout-flip" type="button" title="Показать номера спереди / сзади (зеркально)">Номера: ' + (vs === 'front' ? 'спереди' : 'сзади') + '</button>';
      var pinoutNote = def.aiModel
        ? (vs === 'front' ? 'Вид спереди — зеркально, счёт номеров справа налево. ' : 'Вид сзади — со стороны проводов, счёт номеров слева направо. ') +
          'Векторные контуры по 3D-модели ' + esc(def.aiModel.filename || '') + '. Наведите курсор на гнездо — назначение контакта.'
        : def.deutschInfo
          ? esc(deutschSpecsText(def) + ' ' + (vs === 'front' ? 'Вид спереди — зеркально.' : 'Вид сзади — со стороны проводов, как на чертеже TE.'))
          : (vs === 'front' ? 'Вид спереди — зеркально, со стороны ответной части (пинов). ' : 'Вид сзади — со стороны проводов, как на чертеже TE. ') +
            'A — TE 2389578-1 (Coding 1) · B — TE 2389578-2 (Coding 2) · ряды 9 / 8 / 8 / 9 со сдвигом рядов 2–3 на полшага. Наведите курсор на гнездо — назначение контакта.';
      body = '<div class="h-pinout-face"><svg viewBox="0 0 ' + (def.previewW || def.w) + ' ' + (def.previewH || def.h) + '" preserveAspectRatio="xMidYMid meet">' + fs + '</svg></div>' +
        faceSideLegendHtml(c) +
        '<div class="h-pinout-note">' + pinoutNote + '</div>' +
        groupsSummaryHtml(def);
    } else {
      var rowsHtml = def.pins.map(function (p) {
        var nm = (c.pinNames && c.pinNames[p.id]) || p.name || '';
        return '<div class="row"><span class="pn">' + esc(p.label || p.id) + '</span><span class="pnm">' + esc(nm || '—') + '</span></div>';
      }).join('');
      body = '<div class="h-pinout-list">' + rowsHtml + '</div>';
    }
    pop.innerHTML =
      '<div class="h-pinout-head"><div><div class="h-pinout-title">' + esc((c.ref ? c.ref + ' · ' : '') + (c.name || def.name)) + '</div>' +
      '<div class="h-pinout-sub">Распиновка · ' + esc(def.name) + ' · ' + def.pins.length + ' конт.</div></div>' +
      flipBtn + '<button class="h-pinout-props" type="button" title="Открыть свойства узла">Свойства</button>' +
      '<button class="h-pinout-close" type="button" title="Закрыть (Esc)">×</button></div>' + body;
    pop.hidden = false;
    state.hPinoutId = id;
    positionHPinout();
  }
  function positionHPinout() {
    var pop = document.getElementById('hPinout');
    if (!pop || pop.hidden) return;
    var wrap = document.getElementById('canvasWrap');
    var id = state.hPinoutId;
    if (!id) return;
    var nodeEl = layerComps().querySelector('[data-hnode="' + id + '"]');
    var wr = wrap.getBoundingClientRect();
    var pw = pop.offsetWidth || 388, ph = pop.offsetHeight || 280;
    var nr = nodeEl ? nodeEl.getBoundingClientRect() : null;
    if (state.hPinoutOff) {
      pop.style.left = Math.round(state.hPinoutOff.x) + 'px';
      pop.style.top = Math.round(state.hPinoutOff.y) + 'px';
    } else {
      var left, top;
      if (nr) {
        left = nr.right - wr.left + 12;
        if (left + pw > wr.width - 8) left = nr.left - wr.left - pw - 12;
        top = nr.top - wr.top - 6;
      } else { left = (wr.width - pw) / 2; top = 16; }
      if (left < 8) { left = 8; if (nr) top = nr.bottom - wr.top + 10; }
      if (top + ph > wr.height - 8) top = wr.height - ph - 8;
      if (top < 8) top = 8;
      if (left + pw > wr.width - 8) left = Math.max(8, wr.width - pw - 8);
      pop.style.left = Math.round(left) + 'px';
      pop.style.top = Math.round(top) + 'px';
    }
  }
  (function () {
    var pop = document.getElementById('hPinout');
    if (!pop) return;
    pop.addEventListener('click', function (e) {
      if (!e.target.closest) return;
      if (e.target.closest('.h-pinout-props')) {
        var pc = state.hPinoutId ? compById(state.hPinoutId) : null;
        closeHPinout();
        if (pc) {
          state.sel = {};
          state.sel[pc.id] = true;
          setRightTab('props');
          document.body.classList.add('right-open');
          renderAll();
        }
        return;
      }
      if (e.target.closest('.h-pinout-close')) { closeHPinout(); return; }
      if (e.target.closest('.h-pinout-flip')) {
        var c = state.hPinoutId ? compById(state.hPinoutId) : null;
        if (c && toggleFaceSide(c.id)) { /* попап перерисован внутри toggleFaceSide */ }
      }
    });
  })();
  (function () {
    var pop = document.getElementById('hPinout');
    if (!pop) return;
    pop.addEventListener('pointerdown', function (e) {
      if (pop.hidden || !state.hPinoutId) return;
      if (e.button !== 0) return;
      if (!e.target.closest) return;
      if (e.target.closest('button')) return;
      e.preventDefault();
      var cid = state.hPinoutId;
      var c = compById(cid);
      if (!c) return;
      if (e.ctrlKey || e.metaKey) {
        var p0 = { x: pop.offsetLeft, y: pop.offsetTop };
        state.preDrag = serialize();
        state.drag = { type: 'hpinoff', start: { x: e.clientX, y: e.clientY }, orig: p0, moved: false, fromPop: true };
      } else {
        var wpt = fromEvent(e);
        var nd = hNodeById(cid);
        state.preDrag = serialize();
        state.drag = { type: 'hnode', id: cid, last: wpt, start: wpt, orig: nd ? { x: nd.x, y: nd.y } : null, moved: false, fromPop: true };
        try { boardEl.setPointerCapture(e.pointerId); } catch (err) { }
      }
      pop.setPointerCapture(e.pointerId);
    });
  })();
  document.addEventListener('pointerdown', function (e) {
    var p = document.getElementById('hPinout');
    if (!p || p.hidden) return;
    if (state.viewMode === 'harness') return;
    if (e.target && e.target.closest && e.target.closest('#hPinout')) return;
    closeHPinout();
  });
  function harnessBBox() {
    var h = ensureHarness();
    var minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    if (h.bg && h.showBg !== false) {
      minx = h.bgX; miny = h.bgY; maxx = h.bgX + h.bgW; maxy = h.bgY + h.bgH;
    }
    hNodes().forEach(function (n) {
      var corners;
      if (n.type === 'comp' && isConnNode(n.comp)) {
        corners = LIB[n.comp.type].series ? [[-80, -84], [80, -84], [80, 50], [-80, 50]] : [[-104, -98], [104, -98], [104, 56], [-104, 56]];
      } else if (n.type === 'comp') {
        corners = [[-82, -68], [82, -68], [82, 48], [-82, 48]];
      } else {
        corners = [[-12, -12], [12, -12], [12, 12], [-12, 12]];
      }
      var rad = n.type === 'comp' ? hNodeRot(n.comp) * Math.PI / 180 : 0;
      var cs = Math.cos(rad), sn = Math.sin(rad);
      /* над узлом разъёма может выводиться иллюстрация распиновки (showPin): учитываем её в габарите,
         чтобы в печати/отчёте заголовок и рамка не обрезали и не наезжали на распиновку */
      if (n.type === 'comp' && n.comp && n.comp.showPin) {
        var hd = LIB[n.comp.type] || {};
        var iwB = 0, ihB = 0;
        if (hd.face && hd.grid) { var gmB = compactGridMeta(hd); iwB = gmB.w; ihB = gmB.h; }
        else if (hd.face) { var szB = pinIlloSize(hd); iwB = szB.w; ihB = szB.h; }
        if (iwB > 0) {
          var topB = isConnNode(n.comp) ? 92 : 64;
          [[-iwB / 2, -ihB - topB], [iwB / 2, -ihB - topB], [iwB / 2, -topB], [-iwB / 2, -topB]].forEach(function (pt) {
            var rxB = pt[0] * cs - pt[1] * sn, ryB = pt[0] * sn + pt[1] * cs;
            minx = Math.min(minx, n.x + rxB); maxx = Math.max(maxx, n.x + rxB);
            miny = Math.min(miny, n.y + ryB); maxy = Math.max(maxy, n.y + ryB);
          });
        }
      }
      corners.forEach(function (pt) {
        var rx = pt[0] * cs - pt[1] * sn, ry = pt[0] * sn + pt[1] * cs;
        minx = Math.min(minx, n.x + rx); maxx = Math.max(maxx, n.x + rx);
        miny = Math.min(miny, n.y + ry); maxy = Math.max(maxy, n.y + ry);
      });
    });
    if (minx === Infinity) return null;
    return { x: minx, y: miny, w: maxx - minx, h: maxy - miny };
  }

  /* ===================== 3D view ===================== */
  var D3_YAW0 = 0.66, D3_ELEV0 = 0.56, D3_GRID = GRID;
  function d3Cfg() {
    if (!state.view3d) state.view3d = { yaw: D3_YAW0, elev: D3_ELEV0, tx: 0, ty: 0, tz: 0 };
    return state.view3d;
  }
  function d3EnsureComp(c) {
    if (!c.p3 || typeof c.p3.x !== 'number' || typeof c.p3.y !== 'number' || typeof c.p3.z !== 'number') {
      var w = compW(c), h = compH(c);
      c.p3 = { x: Math.round((c.x + w / 2) / D3_GRID) * D3_GRID, y: 0, z: Math.round((c.y + h / 2) / D3_GRID) * D3_GRID };
    }
    return c.p3;
  }
  function d3Ensure() { project.components.forEach(function (c) { d3EnsureComp(c); }); }
  function d3Size(c) {
    var def = LIB[c.type];
    if (c.type === 'pdm30') return { w: 190, h: 56, d: 130 };
    if (c.type === 'fury') return { w: 164, h: 46, d: 118 };
    if (c.type === 'te2389578_1' || c.type === 'te2389578_2') return { w: 68, h: 50, d: 58 };
    var n = def.pins ? def.pins.length : 2;
    if (def.grid) {
      var cols = Math.max(1, def.cols || 4), rows = Math.ceil(n / cols);
      return { w: clamp(44 + Math.min(cols, 8) * 11, 54, 130), h: clamp(16 + rows * 6, 20, 42), d: clamp(30 + Math.sqrt(n) * 4, 36, 64) };
    }
    if (def.face || def.panel) return { w: 150, h: 40, d: 95 };
    return { w: clamp(36 + n * 9, 44, 110), h: clamp(24 + n * 4, 28, 66), d: clamp(26 + n * 5, 30, 62) };
  }
  function d3RawBounds() {
    if (!project.components.length) return null;
    var minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    project.components.forEach(function (c) {
      var p = d3EnsureComp(c), s = d3Size(c);
      for (var ix = 0; ix < 2; ix++) for (var iy = 0; iy < 2; iy++) for (var iz = 0; iz < 2; iz++) {
        var pr = d3Proj(p.x + (ix ? s.w / 2 : -s.w / 2), p.y + (iy ? s.h : 0), p.z + (iz ? s.d / 2 : -s.d / 2));
        if (pr.x < minx) minx = pr.x; if (pr.x > maxx) maxx = pr.x;
        if (pr.y < miny) miny = pr.y; if (pr.y > maxy) maxy = pr.y;
      }
    });
    return { x: minx, y: miny, w: maxx - minx, h: maxy - miny };
  }
  function d3Recenter() {
    var v = d3Cfg();
    if (!project.components.length) { v.tx = 0; v.ty = 0; v.tz = 0; return; }
    var minx = Infinity, miny = Infinity, minz = Infinity, maxx = -Infinity, maxy = -Infinity, maxz = -Infinity;
    project.components.forEach(function (c) {
      var p = d3EnsureComp(c), s = d3Size(c);
      minx = Math.min(minx, p.x - s.w / 2); maxx = Math.max(maxx, p.x + s.w / 2);
      miny = Math.min(miny, p.y); maxy = Math.max(maxy, p.y + s.h);
      minz = Math.min(minz, p.z - s.d / 2); maxz = Math.max(maxz, p.z + s.d / 2);
    });
    v.tx = (minx + maxx) / 2; v.ty = (miny + maxy) / 2; v.tz = (minz + maxz) / 2;
    var rb = d3RawBounds();
    if (!rb) return;
    var mx = rb.x + rb.w / 2, my = rb.y + rb.h / 2;
    if (Math.abs(mx) < 0.01 && Math.abs(my) < 0.01) return;
    var cyw = Math.cos(v.yaw), syw = Math.sin(v.yaw), ce = Math.cos(v.elev), se = Math.sin(v.elev);
    v.tx += mx * cyw + my * syw * se;
    v.ty += -my * ce;
    v.tz += -mx * syw + my * cyw * se;
  }
  function d3Proj(x, y, z) {
    var v = d3Cfg();
    var cy = Math.cos(v.yaw), sy = Math.sin(v.yaw), ce = Math.cos(v.elev), se = Math.sin(v.elev);
    var dx = x - v.tx, dy = y - v.ty, dz = z - v.tz;
    var t = dx * sy + dz * cy;
    return { x: dx * cy - dz * sy, y: t * se - dy * ce, near: t * ce + dy * se };
  }
  function d3Bounds() {
    var rb = d3RawBounds();
    if (!rb) return null;
    return { x: rb.x - 14, y: rb.y - 30, w: rb.w + 28, h: rb.h + 44 };
  }
  function d3BaseColor(c) {
    var def = LIB[c.type];
    if (c.type === 'pdm30') return [42, 82, 116];
    if (c.type === 'fury') return [38, 94, 92];
    if (c.type === 'te2389578_1' || c.type === 'te2389578_2') return [64, 74, 88];
    if (def.grid) return [74, 84, 110];
    if (def.panel) return [64, 78, 96];
    return [78, 86, 98];
  }
  function d3Shade(rgb, k) {
    return 'rgb(' + Math.min(255, Math.round(rgb[0] * k)) + ',' + Math.min(255, Math.round(rgb[1] * k)) + ',' + Math.min(255, Math.round(rgb[2] * k)) + ')';
  }
  /* ---------- объёмные модели TE SUPERSEAL 1.0 (2389578-1/-2) и устройств PDM30 / Fury ---------- */
  function d3ViewVector() {
    var v = d3Cfg();
    var ce = Math.cos(v.elev), se = Math.sin(v.elev), sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
    return { x: sy * ce, y: se, z: cy * ce };
  }
  function d3NormalColor(rgb, n, sel) {
    var len = Math.sqrt(n.x * n.x + n.y * n.y + n.z * n.z) || 1;
    var nx = n.x / len, ny = n.y / len, nz = n.z / len, k;
    if (ny > 0.55) k = 1.1 + 0.38 * ny;
    else if (ny < -0.55) k = 0.38;
    else {
      k = 0.56;
      if (nx > 0.05) k += 0.36 * nx;
      if (nz > 0.05) k += 0.24 * nz;
      if (nx < -0.05) k *= 0.78;
      if (nz < -0.05) k *= 0.68;
    }
    return d3Shade(rgb, k * (sel ? 1.12 : 1));
  }
  function d3PlaneMatrix(o, u, v) {
    var p0 = d3Proj(o.x, o.y, o.z);
    var pu = d3Proj(o.x + u.x, o.y + u.y, o.z + u.z);
    var pv = d3Proj(o.x + v.x, o.y + v.y, o.z + v.z);
    function r3(vv) { return Math.round(vv * 1000) / 1000; }
    return 'matrix(' + r3(pu.x - p0.x) + ' ' + r3(pu.y - p0.y) + ' ' + r3(pv.x - p0.x) + ' ' + r3(pv.y - p0.y) + ' ' + round1(p0.x) + ' ' + round1(p0.y) + ')';
  }
  function d3ModelBuilder(sel) {
    var items = [];
    var vv = d3ViewVector();
    function visible(n) { return n.x * vv.x + n.y * vv.y + n.z * vv.z > 0.02; }
    function addFace(pts, n, rgb, opts) {
      if (!visible(n)) return;
      var proj = [], near = 0;
      for (var i = 0; i < pts.length; i++) {
        var pr = d3Proj(pts[i][0], pts[i][1], pts[i][2]);
        proj.push(round1(pr.x) + ',' + round1(pr.y));
        near += pr.near;
      }
      near /= pts.length;
      var st = (opts && opts.stroke) ? ' stroke="' + opts.stroke + '" stroke-width="' + (opts.sw || 0.8) + '" stroke-linejoin="round"' : '';
      items.push({ near: near, svg: '<polygon points="' + proj.join(' ') + '" fill="' + d3NormalColor(rgb, n, sel) + '"' + st + '/>' });
    }
    function box(cx, baseY, cz, w, h, d, rgb, opts) {
      var x0 = cx - w / 2, x1 = cx + w / 2, y0 = baseY, y1 = baseY + h, z0 = cz - d / 2, z1 = cz + d / 2;
      addFace([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], { x: 0, y: 1, z: 0 }, rgb, opts);
      addFace([[x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [x1, y0, z0]], { x: 0, y: -1, z: 0 }, rgb, opts);
      addFace([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], { x: 1, y: 0, z: 0 }, rgb, opts);
      addFace([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], { x: -1, y: 0, z: 0 }, rgb, opts);
      addFace([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], { x: 0, y: 0, z: 1 }, rgb, opts);
      addFace([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], { x: 0, y: 0, z: -1 }, rgb, opts);
    }
    function prismZ(cx, baseY, z0, z1, w, h, ch, rgb, opts) {
      ch = Math.min(ch == null ? 4 : ch, w * 0.45, h * 0.45);
      var x0 = cx - w / 2, x1 = cx + w / 2, y0 = baseY, y1 = baseY + h;
      var pts = [[x0 + ch, y0], [x1 - ch, y0], [x1, y0 + ch], [x1, y1 - ch], [x1 - ch, y1], [x0 + ch, y1], [x0, y1 - ch], [x0, y0 + ch]];
      addFace(pts.map(function (p) { return [p[0], p[1], z1]; }), { x: 0, y: 0, z: 1 }, rgb, opts);
      addFace(pts.map(function (p) { return [p[0], p[1], z0]; }), { x: 0, y: 0, z: -1 }, rgb, opts);
      for (var i = 0; i < pts.length; i++) {
        var a = pts[i], b = pts[(i + 1) % pts.length];
        var dx = b[0] - a[0], dy = b[1] - a[1];
        addFace([[a[0], a[1], z0], [a[0], a[1], z1], [b[0], b[1], z1], [b[0], b[1], z0]], { x: dy, y: -dx, z: 0 }, rgb, opts);
      }
    }
    function detail(pt, normal, bias, svg) {
      if (!visible(normal)) return;
      var pr = d3Proj(pt.x, pt.y, pt.z);
      items.push({ near: pr.near + (bias == null ? 1.5 : bias), svg: svg });
    }
    function svg() {
      items.sort(function (a, b) { return a.near - b.near; });
      return items.map(function (it) { return it.svg; }).join('');
    }
    return { box: box, prismZ: prismZ, detail: detail, svg: svg };
  }
  function d3AddSuperSealModel(mb, o) {
    var cx = o.cx, baseY = o.baseY, W = o.W, H = o.H, D = o.D, coding = o.coding === 2 ? 2 : 1;
    var zc = o.zCenter, zFront = zc + D / 2, zBack = zc - D / 2;
    var body = [64, 74, 88], boot = [36, 43, 52], rim = [88, 102, 118];
    mb.box(cx, baseY + H * 0.38, zBack + D * 0.08, W * 0.46, H * 0.32, D * 0.16, boot);
    mb.prismZ(cx, baseY + H * 0.30, zBack + D * 0.10, zc - D * 0.02, W * 0.70, H * 0.52, Math.min(W, H) * 0.10, body);
    var zMainBack = zc - D * 0.14, zFlangeBack = zFront - 2.4;
    mb.prismZ(cx, baseY + H * 0.06, zMainBack, zFlangeBack, W, H * 0.78, Math.min(W, H) * 0.11, body);
    var earW = Math.max(4, W * 0.09), earH = H * 0.26, earD = D * 0.22;
    var earZ = zFront - 2.4 - earD / 2 - D * 0.06;
    mb.box(cx - W / 2 - earW / 2 + 1.5, baseY + H * 0.38, earZ, earW, earH, earD, body);
    mb.box(cx + W / 2 + earW / 2 - 1.5, baseY + H * 0.38, earZ, earW, earH, earD, body);
    mb.prismZ(cx, baseY + H * 0.065, zFlangeBack, zFront, W * 1.015, H * 0.80, Math.min(W, H) * 0.115, rim);
    var topY = baseY + H * 0.84;
    mb.box(cx, topY - H * 0.03, zFront - D * 0.34, W * 0.34, H * 0.075, D * 0.30, body);
    mb.box(cx, topY + H * 0.035, zFront - D * 0.20, W * 0.26, H * 0.065, D * 0.12, rim);
    mb.box(cx, topY + H * 0.09, zFront - D * 0.34, W * 0.40, H * 0.055, D * 0.10, body);
    var vv = d3ViewVector();
    if (vv.z > 0.02) {
      var fw = W * 0.86, fh = H * 0.70;
      var fx0 = cx - fw / 2, fyTop = baseY + H * 0.82, zPlane = zFront + 0.35;
      var mat = d3PlaneMatrix({ x: fx0, y: fyTop, z: zPlane }, { x: 1, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
      var r = Math.max(2.2, W * 0.055);
      var g = '';
      g += '<rect x="0" y="0" width="' + round1(fw) + '" height="' + round1(fh) + '" rx="' + round1(r) + '" fill="#0a1016" stroke="#65788c" stroke-width="1.1"/>';
      g += '<rect x="' + round1(fw * 0.05) + '" y="' + round1(fh * 0.07) + '" width="' + round1(fw * 0.9) + '" height="' + round1(fh * 0.7) + '" rx="' + round1(r * 0.65) + '" fill="#121b24" stroke="#364657" stroke-width="0.7"/>';
      var rows = [9, 8, 8, 9], pitchX = (fw * 0.62) / 8, pitchY = (fh * 0.56) / 3, gy0 = fh * 0.26;
      var cavR = Math.min(pitchX * 0.40, pitchY * 0.34);
      for (var ri = 0; ri < rows.length; ri++) {
        var n = rows[ri], yy = gy0 + ri * pitchY;
        for (var ci = 0; ci < n; ci++) {
          var xx = fw / 2 + (ci - (n - 1) / 2) * pitchX;
          g += '<circle cx="' + round1(xx) + '" cy="' + round1(yy) + '" r="' + round1(cavR) + '" fill="#05090d" stroke="#71859a" stroke-width="0.65"/>';
          g += '<circle cx="' + round1(xx) + '" cy="' + round1(yy) + '" r="' + round1(cavR * 0.36) + '" fill="#d8ad58"/>';
        }
      }
      var slotY = fh * 0.84, slotH = fh * 0.085;
      if (coding === 2) {
        g += '<rect x="' + round1(fw * 0.26) + '" y="' + round1(slotY) + '" width="' + round1(fw * 0.17) + '" height="' + round1(slotH) + '" rx="1.2" fill="#05090d" stroke="#71859a" stroke-width="0.65"/>';
        g += '<rect x="' + round1(fw * 0.57) + '" y="' + round1(slotY) + '" width="' + round1(fw * 0.17) + '" height="' + round1(slotH) + '" rx="1.2" fill="#05090d" stroke="#71859a" stroke-width="0.65"/>';
      } else {
        g += '<rect x="' + round1(fw * 0.39) + '" y="' + round1(slotY) + '" width="' + round1(fw * 0.22) + '" height="' + round1(slotH) + '" rx="1.2" fill="#05090d" stroke="#71859a" stroke-width="0.65"/>';
      }
      g += '<text x="' + round1(fw * 0.11) + '" y="' + round1(fh * 0.16) + '" fill="#d6e2ef" font-size="' + round1(Math.max(3.5, H * 0.115)) + '" font-weight="700" font-family="Segoe UI,Inter,system-ui,sans-serif">' + (coding === 2 ? 'B' : 'A') + '</text>';
      mb.detail({ x: cx, y: baseY + H * 0.43, z: zPlane }, { x: 0, y: 0, z: 1 }, 1.5, '<g transform="' + mat + '">' + g + '</g>');
    }
    if (vv.y > 0.05) {
      var tMat = d3PlaneMatrix({ x: cx - W * 0.16, y: topY + 2.4, z: zFront - D * 0.30 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
      var tSize = Math.max(4, H * 0.13);
      mb.detail({ x: cx, y: topY + 2.4, z: zFront - D * 0.3 + 3 }, { x: 0, y: 1, z: 0 }, 1.2,
        '<g transform="' + tMat + '"><text x="' + round1(W * 0.05) + '" y="' + round1(tSize) + '" fill="#eaf2fa" fill-opacity=".85" font-size="' + round1(tSize) + '" font-weight="700" font-family="Segoe UI,Inter,system-ui,sans-serif">' + (coding === 2 ? 'B' : 'A') + '</text></g>');
    }
  }
  function d3ConnectorComponentSvg(c, p, s, sel) {
    var def = LIB[c.type] || {};
    var coding = def.ss34 === 2 ? 2 : (def.ss34 === 1 ? 1 : (c.type === 'te2389578_2' ? 2 : 1));
    var mb = d3ModelBuilder(sel);
    d3AddSuperSealModel(mb, { cx: p.x, baseY: p.y, zCenter: p.z, W: 62, H: 42, D: 54, coding: coding });
    return '<g class="d3-comp' + (sel ? ' d3-sel' : '') + '" data-d3comp="' + c.id + '">' + mb.svg() + '</g>';
  }
  function d3DeviceModelSvg(c, p, s, sel) {
    var mb = d3ModelBuilder(sel);
    var isPdm = c.type === 'pdm30';
    var bodyRgb = isPdm ? [46, 78, 108] : [36, 86, 84];
    mb.prismZ(p.x, p.y, p.z - s.d / 2, p.z + s.d / 2, s.w, s.h, 8, bodyRgb);
    if (d3ViewVector().y > 0.05) {
      var topY = p.y + s.h + 0.25;
      var mat = d3PlaneMatrix({ x: p.x - s.w / 2 + 10, y: topY, z: p.z - s.d / 2 + 10 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
      var iw = s.w - 20, id = s.d - 20;
      var panel = '<rect x="0" y="0" width="' + iw + '" height="' + id + '" rx="6" fill="' + d3Shade(bodyRgb, sel ? 1.34 : 1.15) + '" stroke="rgba(255,255,255,.18)" stroke-width="1"/>';
      var vents = '';
      for (var vi = 0; vi < 5; vi++) vents += '<rect x="' + (iw - 56) + '" y="' + (14 + vi * 7) + '" width="44" height="3" rx="1.5" fill="rgba(6,10,14,.55)"/>';
      mb.detail({ x: p.x, y: topY, z: p.z }, { x: 0, y: 1, z: 0 }, 0.9, '<g transform="' + mat + '">' + panel + vents + '</g>');
    }
    var zFront = p.z + s.d / 2;
    if (isPdm) {
      var W = 56, H = 37, D = 42, zc = zFront - 3 + D / 2;
      d3AddSuperSealModel(mb, { cx: p.x - 44, baseY: p.y + 7, zCenter: zc, W: W, H: H, D: D, coding: 1 });
      d3AddSuperSealModel(mb, { cx: p.x + 44, baseY: p.y + 7, zCenter: zc, W: W, H: H, D: D, coding: 2 });
    } else {
      var W2 = 50, H2 = 33, D2 = 38, zc2 = zFront - 3 + D2 / 2;
      d3AddSuperSealModel(mb, { cx: p.x - 39, baseY: p.y + 5, zCenter: zc2, W: W2, H: H2, D: D2, coding: 1 });
      d3AddSuperSealModel(mb, { cx: p.x + 39, baseY: p.y + 5, zCenter: zc2, W: W2, H: H2, D: D2, coding: 2 });
    }
    return '<g class="d3-comp' + (sel ? ' d3-sel' : '') + '" data-d3comp="' + c.id + '">' + mb.svg() + '</g>';
  }
  function d3GridSvg() {
    var v = d3Cfg();
    var minx = v.tx - 500, maxx = v.tx + 500, minz = v.tz - 500, maxz = v.tz + 500;
    project.components.forEach(function (c) {
      var p = d3EnsureComp(c), s = d3Size(c);
      minx = Math.min(minx, p.x - s.w / 2 - 200); maxx = Math.max(maxx, p.x + s.w / 2 + 200);
      minz = Math.min(minz, p.z - s.d / 2 - 200); maxz = Math.max(maxz, p.z + s.d / 2 + 200);
    });
    var range = Math.max(maxx - minx, maxz - minz);
    var steps = [100, 200, 500, 1000, 2000, 5000, 10000];
    var step = steps[steps.length - 1];
    for (var si = 0; si < steps.length; si++) if (range / steps[si] <= 26) { step = steps[si]; break; }
    var gx0 = Math.floor(minx / step) * step, gx1 = Math.ceil(maxx / step) * step;
    var gz0 = Math.floor(minz / step) * step, gz1 = Math.ceil(maxz / step) * step;
    var s = '<g class="d3-floor">';
    for (var gx = gx0; gx <= gx1; gx += step) {
      var a = d3Proj(gx, 0, gz0), b = d3Proj(gx, 0, gz1);
      s += '<line class="d3-grid' + (gx === 0 ? ' axis' : '') + '" x1="' + round1(a.x) + '" y1="' + round1(a.y) + '" x2="' + round1(b.x) + '" y2="' + round1(b.y) + '"/>';
    }
    for (var gz = gz0; gz <= gz1; gz += step) {
      var a2 = d3Proj(gx0, 0, gz), b2 = d3Proj(gx1, 0, gz);
      s += '<line class="d3-grid' + (gz === 0 ? ' axis' : '') + '" x1="' + round1(a2.x) + '" y1="' + round1(a2.y) + '" x2="' + round1(b2.x) + '" y2="' + round1(b2.y) + '"/>';
    }
    s += '</g>';
    return s;
  }
  function d3WireEnd(ep, depth) {
    if (!ep) return null;
    if (ep.c) {
      var c = compById(ep.c); if (!c) return null;
      var p = d3EnsureComp(c), s = d3Size(c);
      return { x: p.x, y: p.y + s.h, z: p.z };
    }
    if (ep.w && (depth || 0) < 6) {
      var ww = wireById(ep.w); if (!ww) return null;
      var a = d3WireEnd(ww.a, (depth || 0) + 1), b = d3WireEnd(ww.b, (depth || 0) + 1);
      if (a && b) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
    }
    return null;
  }
  function d3WiresSvg() {
    var halo = '', lines = '';
    project.wires.forEach(function (w) {
      var a = d3WireEnd(w.a, 0), b = d3WireEnd(w.b, 0);
      if (!a || !b) return;
      var pa = d3Proj(a.x, a.y, a.z), pb = d3Proj(b.x, b.y, b.z);
      var sw = 1.2 + Math.min(2.2, (w.gauge || 1.5) * 0.55);
      var xy = ' x1="' + round1(pa.x) + '" y1="' + round1(pa.y) + '" x2="' + round1(pb.x) + '" y2="' + round1(pb.y) + '"';
      halo += '<line class="d3-wire-halo"' + xy + ' stroke-width="' + round1(sw + 2.4) + '"/>';
      lines += '<line class="d3-wire"' + xy + ' stroke="' + (w.color || '#c62828') + '" stroke-width="' + round1(sw) + '"/>';
      var col = w.color || '#c62828';
      lines += '<circle class="d3-port" cx="' + round1(pa.x) + '" cy="' + round1(pa.y) + '" r="2.8" fill="' + col + '"/>';
      lines += '<circle class="d3-port" cx="' + round1(pb.x) + '" cy="' + round1(pb.y) + '" r="2.8" fill="' + col + '"/>';
    });
    return halo + lines;
  }
  function d3BoxSvg(c, p, s, sel) {
    var v = d3Cfg();
    var sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
    var x0 = p.x - s.w / 2, x1 = p.x + s.w / 2, y0 = p.y, y1 = p.y + s.h, z0 = p.z - s.d / 2, z1 = p.z + s.d / 2;
    var xs = sy > 0 ? x1 : x0, zs = cy > 0 ? z1 : z0;
    function P(q) { var pr = d3Proj(q[0], q[1], q[2]); return round1(pr.x) + ',' + round1(pr.y); }
    function poly(pts, fill) { return '<polygon points="' + pts.map(P).join(' ') + '" fill="' + fill + '"/>'; }
    var rgb = d3BaseColor(c);
    var mut = sel ? 1.18 : 1;
    var out = '<g class="d3-comp' + (sel ? ' d3-sel' : '') + '" data-d3comp="' + c.id + '">';
    out += poly([[xs, y0, z0], [xs, y0, z1], [xs, y1, z1], [xs, y1, z0]], d3Shade(rgb, 0.92 * mut));
    out += poly([[x0, y0, zs], [x1, y0, zs], [x1, y1, zs], [x0, y1, zs]], d3Shade(rgb, 0.7 * mut));
    out += poly([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], d3Shade(rgb, 1.5 * mut));
    out += '</g>';
    return out;
  }
  function d3BoxesSvg() {
    var items = project.components.map(function (c) {
      var p = d3EnsureComp(c), s = d3Size(c);
      var ctr = d3Proj(p.x, p.y + s.h / 2, p.z);
      return { c: c, p: p, s: s, near: ctr.near };
    });
    items.sort(function (a, b) { return a.near - b.near; });
    var shadows = '', boxes = '', labels = '';
    items.forEach(function (it) {
      var c = it.c, p = it.p, s = it.s, sel = !!state.sel[c.id];
      var x0 = p.x - s.w / 2, x1 = p.x + s.w / 2, z0 = p.z - s.d / 2, z1 = p.z + s.d / 2;
      var sp = [[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1]].map(function (q) {
        var pr = d3Proj(q[0], q[1], q[2]); return round1(pr.x) + ',' + round1(pr.y);
      }).join(' ');
      shadows += '<polygon class="d3-shadow" points="' + sp + '"/>';
      if (p.y > 0) {
        var b0 = d3Proj(p.x, p.y, p.z), b1 = d3Proj(p.x, 0, p.z);
        shadows += '<line class="d3-drop" x1="' + round1(b0.x) + '" y1="' + round1(b0.y) + '" x2="' + round1(b1.x) + '" y2="' + round1(b1.y) + '"/>';
      }
      boxes += (c.type === 'pdm30' || c.type === 'fury') ? d3DeviceModelSvg(c, p, s, sel)
        : ((c.type === 'te2389578_1' || c.type === 'te2389578_2') ? d3ConnectorComponentSvg(c, p, s, sel) : d3BoxSvg(c, p, s, sel));
      var ref = c.ref || '';
      var nm = shortName(c.name || LIB[c.type].name, 22);
      var labelText = ref + (nm ? ' · ' + nm : '');
      var lw = Math.max(28, labelText.length * 5.6 + 12);
      var top = d3Proj(p.x, p.y + s.h, p.z);
      var lx = top.x, ly = top.y - 9;
      labels += '<g class="d3-label' + (sel ? ' selected' : '') + '"><rect x="' + round1(lx - lw / 2) + '" y="' + round1(ly - 13) + '" width="' + round1(lw) + '" height="15" rx="4"/><text x="' + round1(lx) + '" y="' + round1(ly - 2) + '" text-anchor="middle">' + esc(labelText) + '</text></g>';
    });
    return shadows + boxes + d3WiresSvg() + labels;
  }
  function d3StatusCoords() {
    var v = d3Cfg(), el = $('#statCoords');
    if (el) el.textContent = '3D · поворот ' + Math.round(v.yaw * 180 / Math.PI) + '° · наклон ' + Math.round(v.elev * 180 / Math.PI) + '°';
  }
  function render3D() {
    d3Ensure();
    layerWires().innerHTML = d3GridSvg();
    layerComps().innerHTML = d3BoxesSvg();
    refreshTransform();
    layerOverlay().innerHTML = '';
    renderEmptyState();
    d3StatusCoords();
    renderStatus();
  }
  function d3Capture(e) { try { boardEl.setPointerCapture(e.pointerId); } catch (err) { } }
  function d3UpdateCoordInputs() {
    var keys = Object.keys(state.sel);
    if (keys.length !== 1) return;
    var c = compById(keys[0]); if (!c) return;
    var p = d3EnsureComp(c), ins = $('#inspector');
    if (!ins) return;
    var ix = ins.querySelector('[data-prop="p3x"]'), iy = ins.querySelector('[data-prop="p3y"]'), iz = ins.querySelector('[data-prop="p3z"]');
    if (ix && document.activeElement !== ix) ix.value = round1(p.x);
    if (iy && document.activeElement !== iy) iy.value = round1(p.y);
    if (iz && document.activeElement !== iz) iz.value = round1(p.z);
  }
  function nudge3D(dx, dz) {
    var comps = project.components.filter(function (c) { return state.sel[c.id]; });
    if (!comps.length) return;
    pushHistory();
    comps.forEach(function (c) { var p = d3EnsureComp(c); p.x += dx; p.z += dz; });
    render3D();
    d3UpdateCoordInputs();
  }
  function addComponent3D(type) {
    var v = d3Cfg();
    var c = addComponent(type, v.tx, v.tz);
    var k = project.components.length;
    c.p3 = {
      x: Math.round(v.tx / D3_GRID) * D3_GRID + ((k - 1) % 3 - 1) * 60,
      y: 0,
      z: Math.round(v.tz / D3_GRID) * D3_GRID + (Math.floor((k - 1) / 3) % 3) * 60
    };
    renderAll();
    return c;
  }
  function d3Down(e) {
    var boxEl = e.target.closest ? e.target.closest('[data-d3comp]') : null;
    if (boxEl && state.mouseMode === 'wire') boxEl = null; /* W: компоненты в 3D не двигаем — только обзор */
    if (boxEl) {
      var id = boxEl.getAttribute('data-d3comp');
      if (e.shiftKey) { if (state.sel[id]) delete state.sel[id]; else state.sel[id] = true; }
      else if (!state.sel[id]) { state.sel = {}; state.sel[id] = true; }
      render3D();
      renderInspector();
      var ids = Object.keys(state.sel).filter(function (k) { return !!compById(k); });
      if (!ids.length) return;
      var orig = {};
      ids.forEach(function (k) { var cc = compById(k), pp = d3EnsureComp(cc); orig[k] = { x: pp.x, y: pp.y, z: pp.z }; });
      state.preDrag = serialize();
      state.drag = { type: 'd3move', ids: ids, orig: orig, start: fromEvent(e), moved: false };
      d3Capture(e);
      return;
    }
    if (!e.shiftKey) state.sel = {};
    render3D();
    renderInspector();
    var v = d3Cfg();
    state.drag = { type: 'd3orbit', sx: e.clientX, sy: e.clientY, yaw0: v.yaw, elev0: v.elev };
    d3Capture(e);
  }
  function d3Move(e, w) {
    var d = state.drag;
    if (!d) return;
    if (d.type === 'pan') {
      state.pan.x = d.ox + (e.clientX - d.sx); state.pan.y = d.oy + (e.clientY - d.sy);
      refreshTransform();
      return;
    }
    if (d.type === 'd3orbit') {
      var v = d3Cfg();
      v.yaw = d.yaw0 - (e.clientX - d.sx) * 0.0085;
      v.elev = clamp(d.elev0 + (e.clientY - d.sy) * 0.006, 0.12, 1.46);
      render3D();
      return;
    }
    if (d.type === 'd3move') {
      var vv = d3Cfg();
      var dxs = w.x - d.start.x, dys = w.y - d.start.y;
      if (!d.moved && (Math.abs(dxs) + Math.abs(dys)) * state.zoom > 2) d.moved = true;
      if (e.shiftKey) {
        var dy = -dys / Math.cos(vv.elev);
        d.ids.forEach(function (id) {
          var c = compById(id); if (!c) return;
          var o = d.orig[id];
          c.p3.x = o.x; c.p3.z = o.z;
          c.p3.y = Math.max(0, Math.round((o.y + dy) / D3_GRID) * D3_GRID);
        });
      } else {
        var cy = Math.cos(vv.yaw), sy = Math.sin(vv.yaw), se = Math.sin(vv.elev) || 0.2;
        var b = dys / se;
        var dx = dxs * cy + b * sy, dz = -dxs * sy + b * cy;
        d.ids.forEach(function (id) {
          var c = compById(id); if (!c) return;
          var o = d.orig[id];
          c.p3.x = Math.round((o.x + dx) / D3_GRID) * D3_GRID;
          c.p3.z = Math.round((o.z + dz) / D3_GRID) * D3_GRID;
          c.p3.y = o.y;
        });
      }
      render3D();
      d3UpdateCoordInputs();
    }
  }

  function renderCanvas() {
    if (state.viewMode === 'harness') { renderHarness(); return; }
    if (state.viewMode === '3d') { render3D(); return; }
    if (state.viewMode === 'principal') { renderPrincipal(); return; }
    syncPrincipalPageMeta();
    focusCtx = computeFocusCtx();
    var wires = [], comps = [];
    for (var i = 0; i < project.wires.length; i++) wires.push(wireSVG(project.wires[i], false));
    for (var j = 0; j < project.components.length; j++) comps.push(compSVG(project.components[j], false));
    layerWires().innerHTML = wires.join('');
    layerComps().innerHTML = comps.join('');
    refreshTransform();
    renderOverlay();
    renderEmptyState();
  }
  function renderOverlay() {
    if (state.viewMode === 'principal') { renderPrincipalOverlay(); return; }
    var o = '';
    if (state.wireDraft) {
      var ca = compById(state.wireDraft.a.c);
      var aBase = pinPos(ca, state.wireDraft.a.p);
      var da = pinDir(ca, state.wireDraft.a.p);
      var hoverPos = null;
      if (state.hover) {
        var hc = compById(state.hover.c);
        hoverPos = hc ? pinPosToward(hc, state.hover.p, state.mouseWorld ? state.mouseWorld.x : null) : null;
      }
      var wtarget = (!hoverPos && state.wireTarget) ? state.wireTarget : null;
      var target = hoverPos || (wtarget ? { x: wtarget.x, y: wtarget.y } : null) || state.wireDraft.mouse || aBase;
      if (!hoverPos && !wtarget && state.wireDraft.mouse && project.snap !== false) target = { x: snap(target.x), y: snap(target.y) };
      var a = pinPosToward(ca, state.wireDraft.a.p, target.x) || aBase;
      /* v1.11.1: черновик провода при трассировке — цвета и толщины выбранного провода (а не оранжевый фиксированный) */
      var draftD = roundedPath(routeFree(a, da, target));
      var dcol = state.wireColor || '#c62828';
      var dsw = strokeFor(state.wireGauge);
      o += '<g class="rubber-wire">';
      o += '<path class="rubber" d="' + draftD + '" style="stroke:' + esc(dcol) + ';stroke-width:' + round1(dsw) + '"/>';
      if (state.wireColor2) o += '<path class="rubber rubber2" d="' + draftD + '" style="stroke:' + esc(state.wireColor2) + ';stroke-width:' + round1(Math.max(1.1, dsw * 0.36)) + '"/>';
      o += '</g>';
      o += '<circle class="snap-dot" cx="' + a.x + '" cy="' + a.y + '" r="2.4"/>';
      if (hoverPos) o += '<circle class="hover-ring" cx="' + hoverPos.x + '" cy="' + hoverPos.y + '" r="6"/>';
      else if (wtarget) o += '<circle class="hover-ring" cx="' + wtarget.x + '" cy="' + wtarget.y + '" r="6"/><circle class="snap-dot" cx="' + wtarget.x + '" cy="' + wtarget.y + '" r="2.4"/>';
    }
    if (state.bendDraft && (state.viewMode === 'schem' || state.viewMode === 'principal')) {
      var bdr = state.bendDraft, bdx = round1(bdr.x), bdy = round1(bdr.y);
      o += '<circle class="bend-draft-ring" cx="' + bdx + '" cy="' + bdy + '" r="9"/>';
      o += '<g class="wire-bend-draft-plus"><line x1="' + (bdx - 8) + '" y1="' + bdy + '" x2="' + (bdx + 8) + '" y2="' + bdy + '"/><line x1="' + bdx + '" y1="' + (bdy - 8) + '" x2="' + bdx + '" y2="' + (bdy + 8) + '"/></g>';
    }
    if (state.viewMode === 'harness' && state.hBendDraft) {
      var hbd = state.hBendDraft, hbdx = round1(hbd.x), hbdy = round1(hbd.y);
      if (hbd.a) o += '<line class="rubber" x1="' + round1(hbd.a.x) + '" y1="' + round1(hbd.a.y) + '" x2="' + hbdx + '" y2="' + hbdy + '"/>';
      if (hbd.b) o += '<line class="rubber" x1="' + hbdx + '" y1="' + hbdy + '" x2="' + round1(hbd.b.x) + '" y2="' + round1(hbd.b.y) + '"/>';
      o += '<circle class="bend-draft-ring" cx="' + hbdx + '" cy="' + hbdy + '" r="9"/>';
      o += '<g class="wire-bend-draft-plus"><line x1="' + (hbdx - 8) + '" y1="' + hbdy + '" x2="' + (hbdx + 8) + '" y2="' + hbdy + '"/><line x1="' + hbdx + '" y1="' + (hbdy - 8) + '" x2="' + hbdx + '" y2="' + (hbdy + 8) + '"/></g>';
    }
    if (state.viewMode === 'harness' && state.harnessDraft) {
      var ha0 = hNodeById(state.harnessDraft.a);
      var haBase = ha0 ? hNodeAnchor(ha0) : null;
      var hm = state.harnessMouse || haBase;
      var ha = ha0 ? hNodeSegAnchor(ha0, state.harnessDraft.aTap, hm.x, hm.y) : null;
      if (ha) {
        o += '<line class="rubber" x1="' + ha.x + '" y1="' + ha.y + '" x2="' + hm.x + '" y2="' + hm.y + '"/>';
        o += '<circle class="snap-dot" cx="' + ha.x + '" cy="' + ha.y + '" r="4"/>';
      }
    }
    if (state.drag && state.drag.type === 'marquee') {
      var m = state.drag;
      var x = Math.min(m.x0, m.x1), y = Math.min(m.y0, m.y1), w = Math.abs(m.x1 - m.x0), h = Math.abs(m.y1 - m.y0);
      o += '<rect class="marquee" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '"/>';
    }
    layerOverlay().innerHTML = o;
  }
  function refreshTransform() {
    viewport.setAttribute('transform', 'translate(' + round1(state.pan.x) + ',' + round1(state.pan.y) + ') scale(' + state.zoom + ')');
  }
  function renderEmptyState() {
    var principal = state.viewMode === 'principal';
    var empty = !principal && project.components.length === 0 && !state.blankHidden;
    $('#emptyState').classList.toggle('hidden', !empty);
    var ph = $('#principalHint');
    if (ph) ph.classList.toggle('hidden', !(principal && project.components.length === 0));
  }
  function renderStatus() {
    var rootP = canonicalProject();
    if (state.viewMode === 'principal') {
      $('#statCounts').textContent = 'Лист «' + (project.name || project.title || '') + '» · ' +
        project.components.length + ' комп. · ' + ((project.links && project.links.length) || 0) + ' связей';
    } else if (state.viewMode === 'harness') {
      var hs = harnessStats(), total = 0;
      hs.list.forEach(function (st) { total += st.length; });
      var bds = harnessBraidData();
      $('#statCounts').textContent = project.components.length + ' узлов · ' + hs.list.length + ' жгутов · ' +
        fmtN(total, 1) + ' м' + (bds.enabled && bds.routed ? ' · провода ' + fmtN(bds.totalFinalM, 1) + ' м' : '') +
        ' · ' + hs.routed + '/' + project.wires.length + ' проводов' + (formboardCfg().on ? ' · форма 1:1' : '');
    } else {
      var sum = wireSummary();
      $('#statCounts').textContent = project.components.length + ' компонентов · ' + project.wires.length + ' проводов · ' +
        fmtN(sum.meters, 1) + ' м · ' + fmtN(sum.cost, 0) + ' ₽';
    }
    $('#statZoom').textContent = Math.round(state.zoom * 100) + '%';
    $('#zoomVal').textContent = Math.round(state.zoom * 100) + '%';
    var sver = document.getElementById('statVersion');
    if (sver) sver.textContent = 'v' + APP_VERSION;
    var ind = $('#statSave');
    if (appSettings && appSettings.autosave === false) {
      ind.textContent = projectDirty ? 'Автосохранение выключено · есть изменения' : 'Автосохранение выключено';
      ind.className = 'save-ind' + (projectDirty ? '' : ' saved');
    } else if (currentProjectId && !projectDirty) { ind.textContent = 'Сохранено в проекты'; ind.className = 'save-ind saved'; }
    else if (rootHasAnyContent(rootP) || projectDirty) { ind.textContent = 'Есть несохранённые изменения'; ind.className = 'save-ind'; }
    else { ind.textContent = 'Новый проект'; ind.className = 'save-ind saved'; }
  }

  /* ===================== selection ===================== */
  function selectedExisting() {
    var out = {};
    for (var k in state.sel) if (state.sel[k]) out[k] = true;
    return out;
  }
  function setSel(keys) {
    state.sel = {};
    for (var i = 0; i < keys.length; i++) state.sel[keys[i]] = true;
  }

  /* ===================== history / persistence ===================== */
  function pushHistory() {
    state.hStack = state.hStack.slice(0, state.hIndex + 1);
    state.hStack.push(serialize());
    if (state.hStack.length > 80) state.hStack.shift();
    state.hIndex = state.hStack.length - 1;
    projectDirty = true;
    scheduleAutosave();
    updateHistoryButtons();
  }
  function serialize() { return JSON.stringify(canonicalProject()); }
  function pushHistoryAfter() {
    state.hStack = state.hStack.slice(0, state.hIndex + 1);
    state.hStack.push(serialize());
    if (state.hStack.length > 80) state.hStack.shift();
    state.hIndex = state.hStack.length - 1;
    projectDirty = true;
    scheduleAutosave();
    updateHistoryButtons();
  }
  function scheduleAutosave() {
    clearTimeout(scheduleAutosave._t);
    if (appSettings && appSettings.autosave === false) return;
    scheduleAutosave._t = setTimeout(function () {
      try { localStorage.setItem(KEY, serialize()); } catch (e) { }
      renderStatus();
    }, 500);
  }
  function restoreSnapshot(str) {
    var obj = JSON.parse(str);
    if (hostProject) {
      hostProject = obj;
      ensurePrincipal(hostProject);
      project = principalActivePage(hostProject);
      syncPrincipalPageMeta();
    } else {
      project = obj;
    }
  }
  function undo() {
    if (state.hIndex <= 0) return;
    state.hIndex--;
    restoreSnapshot(state.hStack[state.hIndex]);
    state.sel = {};
    renderAll();
    updateHistoryButtons();
  }
  function redo() {
    if (state.hIndex >= state.hStack.length - 1) return;
    state.hIndex++;
    restoreSnapshot(state.hStack[state.hIndex]);
    state.sel = {};
    renderAll();
    updateHistoryButtons();
  }
  function updateHistoryButtons() {
    $('#btnUndo').disabled = state.hIndex <= 0;
    $('#btnRedo').disabled = state.hIndex >= state.hStack.length - 1;
  }
  function recordDrag() {
    if (!state.preDrag) return;
    state.hStack = state.hStack.slice(0, state.hIndex + 1);
    if (state.hStack[state.hStack.length - 1] !== state.preDrag) state.hStack.push(state.preDrag);
    state.hStack.push(serialize());
    if (state.hStack.length > 81) state.hStack.splice(0, state.hStack.length - 81);
    state.hIndex = state.hStack.length - 1;
    state.preDrag = null;
    projectDirty = true;
    updateHistoryButtons();
    scheduleAutosave();
  }

  /* ===================== actions ===================== */
  function nextRef(type) {
    var prefix = PREFIX[type] || 'X';
    var n = 0;
    for (var i = 0; i < project.components.length; i++) {
      var r = project.components[i].ref || '';
      var m = new RegExp('^' + prefix + '(\\d+)$').exec(r);
      if (m) n = Math.max(n, parseInt(m[1], 10));
    }
    return prefix + (n + 1);
  }
  function nextWireLabel() {
    var n = 0;
    for (var i = 0; i < project.wires.length; i++) {
      var m = /^W(\d+)$/.exec(project.wires[i].label || '');
      if (m) n = Math.max(n, parseInt(m[1], 10));
    }
    return 'W' + (n + 1);
  }
  function addComponent(type, x, y) {
    var def = LIB[type];
    pushHistory();
    var c = { id: uid('c'), type: type, x: snap(x - def.w / 2), y: snap(y - def.h / 2), rot: 0, name: def.name, ref: nextRef(type), notes: '' };
    if (def.showPinDefault) c.showPin = true;
    if (def.viewSide) c.viewSide = def.viewSide;
    if (def.pinDefaults) c.pinNames = Object.assign({}, def.pinDefaults);
    project.components.push(c);
    if (state.viewMode !== 'principal') {
      ensureHarness();
      project.harness.pos[c.id] = { x: snap(c.x + compW(c) / 2), y: snap(c.y + compH(c) / 2) };
    }
    setSel([c.id]);
    renderAll();
    if (state.viewMode === 'principal') pushHistoryAfter();
    return c;
  }
  function addModule(modId) {
    var wasEmpty = project.components.length === 0;
    var mod = null;
    for (var i = 0; i < MODULES.length; i++) if (MODULES[i].id === modId) mod = MODULES[i];
    if (!mod) return;
    var bx = Infinity, by = Infinity, bx2 = -Infinity, by2 = -Infinity;
    mod.items.forEach(function (it) {
      var d = LIB[it.t];
      var x0 = it.x, y0 = it.y;
      if (x0 < bx) bx = x0; if (y0 < by) by = y0;
      if (x0 + d.w > bx2) bx2 = x0 + d.w; if (y0 + d.h > by2) by2 = y0 + d.h;
    });
    var rect = board.getBoundingClientRect();
    var wcx = (rect.width / 2 - state.pan.x) / state.zoom, wcy = (rect.height / 2 - state.pan.y) / state.zoom;
    var ax = snap(wcx - (bx2 - bx) / 2 - bx), ay = snap(wcy - (by2 - by) / 2 - by);
    pushHistory();
    var map = {}, sel = [];
    mod.items.forEach(function (it) {
      var id = uid('c');
      map[it.k] = id;
      var c = { id: id, type: it.t, x: snap(ax + it.x), y: snap(ay + it.y), rot: 0, name: it.name || LIB[it.t].name, ref: it.ref || nextRef(it.t), notes: '' };
      if (LIB[it.t].pinDefaults) c.pinNames = Object.assign({}, LIB[it.t].pinDefaults);
      project.components.push(c);
      if (state.viewMode !== 'principal') {
        ensureHarness();
        project.harness.pos[id] = { x: snap(c.x + compW(c) / 2), y: snap(c.y + compH(c) / 2) };
      }
      sel.push(id);
    });
    mod.wires.forEach(function (w) {
      var a = w.a.split('.'), b = w.b.split('.');
      var wa = map[a[0]], wb = map[b[0]];
      if (!wa || !wb || !findPin(compById(wa), a[1]) || !findPin(compById(wb), b[1])) return;
      var nw = { id: uid('w'), a: { c: wa, p: a[1] }, b: { c: wb, p: b[1] }, color: w.color, gauge: w.gauge, label: w.label || '', offset: 0, markers: cloneWireMarkers(w.markers) };
      assignAutoWireOffset(nw);
      project.wires.push(nw);
    });
    setSel(sel);
    renderAll();
    if (wasEmpty) setTimeout(fitView, 40);
  }
  function deleteSelection() {
    if (state.viewMode === 'principal') { principalDeleteSelection(); return; }
    state.bendDraft = null;
    var keys = Object.keys(state.sel); if (!keys.length) return;
    if (state.viewMode === 'harness') {
      pushHistory();
      keys.forEach(function (id) {
        if (id.indexOf('hs') === 0) {
          project.harness.segments = project.harness.segments.filter(function (s) { return s.id !== id; });
        } else if (id[0] === 'n') {
          project.harness.nodes = project.harness.nodes.filter(function (n) { return n.id !== id; });
          project.harness.segments = project.harness.segments.filter(function (s) { return s.a !== id && s.b !== id; });
        }
      });
      /* убираем осиротевшие точки излома, оставшиеся без жгутов */
      project.harness.nodes = project.harness.nodes.filter(function (n) {
        return project.harness.segments.some(function (s) { return s.a === n.id || s.b === n.id; });
      });
      state.sel = {};
      harnessAutoOrient();
      renderAll();
      return;
    }
    pushHistory();
    for (var i = 0; i < keys.length; i++) {
      if (keys[i][0] === 'w') {
        for (var j = project.wires.length - 1; j >= 0; j--) if (project.wires[j].id === keys[i]) project.wires.splice(j, 1);
      } else {
        for (var k = project.components.length - 1; k >= 0; k--) if (project.components[k].id === keys[i]) project.components.splice(k, 1);
      }
    }
    project.wires = project.wires.filter(function (w) { return !state.sel[w.a.c] && !state.sel[w.b.c]; });
    project.wires.forEach(function (wi) {
      if (!wi.twistWith) return;
      var twp = wireById(wi.twistWith);
      if (!twp || twp.twistWith !== wi.id) delete wi.twistWith;
    });
    if (state.viewMode !== 'principal' && project.harness) {
      var gone = {};
      keys.forEach(function (k) { if (k[0] === 'c') gone[k] = true; });
      project.harness.segments = project.harness.segments.filter(function (s) { return !gone[s.a] && !gone[s.b]; });
      Object.keys(gone).forEach(function (id) { delete project.harness.pos[id]; });
      harnessAutoOrient();
    }
    state.sel = {};
    renderAll();
  }
  function openCompRenameDialog(c) {
    if (!c) return;
    closeCompMenu();
    var oldOv = document.querySelector('.sw-rename-overlay'); if (oldOv) oldOv.remove();
    var ov = document.createElement('div');
    ov.className = 'sw-rename-overlay';
    var typeName = (LIB[c.type] && LIB[c.type].name) || '';
    ov.innerHTML = '<div class="sw-rename-card" role="dialog" aria-modal="true">' +
      '<div class="sw-rename-title">Переименовать компонент</div>' +
      '<div class="sw-rename-label">Позиционное обозначение</div>' +
      '<input class="input sw-rn-ref" type="text" maxlength="24" value="' + esc(c.ref || '') + '" placeholder="Например, ECU1" spellcheck="false">' +
      '<div class="sw-rename-label">Наименование</div>' +
      '<input class="input sw-rn-name" type="text" maxlength="80" value="' + esc(c.name || '') + '" placeholder="' + esc(typeName) + '">' +
      '<div class="sw-rename-actions"><button class="btn ghost" type="button" data-rn="cancel">Отмена</button><button class="btn primary" type="button" data-rn="ok">Сохранить</button></div>' +
      '</div>';
    document.body.appendChild(ov);
    var inRef = ov.querySelector('.sw-rn-ref'), inName = ov.querySelector('.sw-rn-name');
    var finished = false;
    function finish(ok) {
      if (finished) return; finished = true;
      if (ok) {
        var nr = String(inRef.value || '').trim(), nn = String(inName.value || '').trim();
        if (nr !== String(c.ref || '') || nn !== String(c.name || '')) {
          pushHistory();
          c.ref = nr; c.name = nn;
          projectDirty = true;
          renderAll(); renderStatus(); scheduleAutosave();
        }
      }
      if (ov.parentNode) ov.parentNode.removeChild(ov);
    }
    ov.addEventListener('mousedown', function (ev) { if (ev.target === ov) finish(false); });
    ov.querySelector('[data-rn="cancel"]').addEventListener('click', function () { finish(false); });
    ov.querySelector('[data-rn="ok"]').addEventListener('click', function () { finish(true); });
    ov.addEventListener('keydown', function (ev) {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
    });
    setTimeout(function () { inRef.focus(); inRef.select(); }, 40);
  }
  /* Переименование своего компонента в библиотеке (название типа, видно в палитре и на схеме) */
  function openTypeRenameDialog(id) {
    var def = LIB[id];
    if (!def || !def.custom) return;
    var oldOv = document.querySelector('.sw-rename-overlay'); if (oldOv) oldOv.remove();
    var ov = document.createElement('div');
    ov.className = 'sw-rename-overlay';
    ov.innerHTML = '<div class="sw-rename-card" role="dialog" aria-modal="true">' +
      '<div class="sw-rename-title">Переименовать компонент</div>' +
      '<div class="sw-rename-label">Название компонента в библиотеке</div>' +
      '<input class="input sw-rn-tname" type="text" maxlength="80" value="' + esc(def.name || '') + '" placeholder="Например, DT 2P или 1813039-1" spellcheck="false">' +
      '<div class="sw-rename-actions"><button class="btn ghost" type="button" data-rn="cancel">Отмена</button><button class="btn primary" type="button" data-rn="ok">Сохранить</button></div>' +
      '</div>';
    document.body.appendChild(ov);
    var inName = ov.querySelector('.sw-rn-tname');
    var finished = false;
    function finish(ok) {
      if (finished) return; finished = true;
      if (ok) {
        var nn = String(inName.value || '').trim();
        if (nn && nn !== String(def.name || '')) {
          var oldName = def.name;
          pushHistory();
          def.name = nn; def.short = nn;
          (project.components || []).forEach(function (c) {
            if (c.type === id && (!c.name || c.name === oldName)) c.name = nn;
          });
          projectDirty = true;
          saveCustomTypes(); renderPalette(); renderAll(); renderStatus(); scheduleAutosave();
          toast('Компонент переименован: «' + nn + '»', 'ok');
        }
      }
      if (ov.parentNode) ov.parentNode.removeChild(ov);
    }
    ov.addEventListener('mousedown', function (ev) { if (ev.target === ov) finish(false); });
    ov.querySelector('[data-rn="cancel"]').addEventListener('click', function () { finish(false); });
    ov.querySelector('[data-rn="ok"]').addEventListener('click', function () { finish(true); });
    ov.addEventListener('keydown', function (ev) {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
    });
    setTimeout(function () { inName.focus(); inName.select(); }, 40);
  }
  function deleteHarnessComponent(c) {
    if (!c) return;
    pushHistory();
    var cid = c.id;
    project.wires = (project.wires || []).filter(function (w) { return w.a.c !== cid && w.b.c !== cid; });
    project.components = (project.components || []).filter(function (x) { return x.id !== cid; });
    if (project.harness) {
      project.harness.segments = (project.harness.segments || []).filter(function (s) { return s.a !== cid && s.b !== cid; });
      project.harness.nodes = (project.harness.nodes || []).filter(function (n) {
        return project.harness.segments.some(function (s) { return s.a === n.id || s.b === n.id; });
      });
      if (project.harness.pos) delete project.harness.pos[cid];
      if (project.harness.rot) delete project.harness.rot[cid];
      if (project.harness.auto) delete project.harness.auto[cid];
    }
    state.sel = {};
    projectDirty = true;
    renderAll(); renderStatus(); scheduleAutosave();
    toast('Компонент удалён', 'ok');
  }
  function duplicateSelection() {
    if (state.viewMode === 'harness' || state.viewMode === 'principal') return;
    var comps = project.components.filter(function (c) { return state.sel[c.id]; });
    if (!comps.length) return;
    pushHistory();
    var map = {}, sel = [];
    comps.forEach(function (c) {
      var dupStep = project.snap !== false ? GRID * 2 : 34;
      var id = uid('c'), nc = { id: id, type: c.type, x: c.x + dupStep, y: c.y + dupStep, rot: c.rot, name: c.name, ref: c.ref, notes: c.notes, pinNames: Object.assign({}, c.pinNames || {}) };
      if (c.p3) nc.p3 = { x: c.p3.x + 60, y: c.p3.y, z: c.p3.z + 40 };
      if (c.pinPos) nc.pinPos = { x: c.pinPos.x + dupStep, y: c.pinPos.y + dupStep };
      map[c.id] = id; project.components.push(nc); sel.push(id);
    });
    project.components.filter(function (c) { return state.sel[c.id]; }).forEach(function (c) {
      project.wires.filter(function (w) { return w.a.c === c.id && w.b.c === c.id; }).forEach(function (w) {
        var nw = { id: uid('w'), a: { c: map[c.id], p: w.a.p }, b: { c: map[c.id], p: w.b.p }, color: w.color, gauge: w.gauge, label: '', offset: 0, markers: cloneWireMarkers(w.markers) };
        assignAutoWireOffset(nw);
        project.wires.push(nw);
      });
    });
    setSel(sel);
    renderAll();
  }
  function rotateSelection(dir) {
    if (state.viewMode === 'harness' || state.viewMode === 'principal') return;
    var comps = project.components.filter(function (c) { return state.sel[c.id]; });
    if (!comps.length) return;
    pushHistory();
    comps.forEach(function (c) { if (!LIB[c.type].panel) c.rot = (c.rot + dir * 90 + 360) % 360; });
    renderAll();
  }
  function moveCompXY(c, dx, dy) {
    if (!dx && !dy) return;
    c.x += dx;
    c.y += dy;
    if (c.pinPos && typeof c.pinPos.x === 'number' && typeof c.pinPos.y === 'number') {
      c.pinPos.x += dx;
      c.pinPos.y += dy;
    }
  }
  function nudge(dx, dy) {
    if (state.viewMode === 'harness') return;
    var comps = project.components.filter(function (c) { return state.sel[c.id]; });
    if (!comps.length) return;
    pushHistory();
    comps.forEach(function (c) {
      moveCompXY(c, dx, dy);
      if (state.viewMode === 'principal') principalClampBlock(c, project);
    });
    renderAll();
    if (state.viewMode === 'principal') pushHistoryAfter();
  }
  function nudgeHarness(dx, dy) {
    var keys = Object.keys(state.sel);
    if (!keys.length) return;
    pushHistory();
    keys.forEach(function (id) {
      if (id.indexOf('hs') === 0) return;
      if (id[0] === 'n') {
        for (var i = 0; i < project.harness.nodes.length; i++) {
          if (project.harness.nodes[i].id === id) {
            project.harness.nodes[i].x += dx;
            project.harness.nodes[i].y += dy;
          }
        }
      } else if (project.harness.pos[id]) {
        project.harness.pos[id].x += dx;
        project.harness.pos[id].y += dy;
      }
    });
    var affectedH = keys.filter(function (id) { return id.indexOf('hs') !== 0; });
    hSegments().forEach(function (s) {
      if (affectedH.indexOf(s.a) >= 0 && affectedH.indexOf(s.b) < 0) affectedH.push(s.b);
      else if (affectedH.indexOf(s.b) >= 0 && affectedH.indexOf(s.a) < 0) affectedH.push(s.a);
    });
    harnessAutoOrient(affectedH);
    renderAll();
  }
  function align(kind) {
    if (state.viewMode === 'harness') return;
    var comps = project.components.filter(function (c) { return state.sel[c.id]; });
    if (comps.length < 2) return;
    function dims(c) {
      var def = LIB[c.type];
      if (def.face && (def.table || def.grid)) return { w: compW(c), h: compH(c) };
      return { w: def.w || 60, h: def.h || 40 };
    }
    pushHistory();
    if (kind === 'left' || kind === 'right' || kind === 'centerH') {
      var ref = kind === 'right' ? Math.max.apply(null, comps.map(function (c) { return c.x + dims(c).w; }))
        : kind === 'centerH' ? (comps.map(function (c) { return c.x + dims(c).w / 2; }).reduce(function (a, b) { return a + b; }, 0) / comps.length)
        : Math.min.apply(null, comps.map(function (c) { return c.x; }));
      if (project.snap !== false) ref = snap(ref);
      comps.forEach(function (c) {
        var nx = ref - (kind === 'left' ? 0 : kind === 'right' ? dims(c).w : dims(c).w / 2);
        if (project.snap !== false) nx = snap(nx);
        moveCompXY(c, nx - c.x, 0);
      });
    } else {
      var refy = kind === 'bottom' ? Math.max.apply(null, comps.map(function (c) { return c.y + dims(c).h; }))
        : kind === 'middle' ? (comps.map(function (c) { return c.y + dims(c).h / 2; }).reduce(function (a, b) { return a + b; }, 0) / comps.length)
        : Math.min.apply(null, comps.map(function (c) { return c.y; }));
      if (project.snap !== false) refy = snap(refy);
      comps.forEach(function (c) {
        var ny = refy - (kind === 'top' ? 0 : kind === 'bottom' ? dims(c).h : dims(c).h / 2);
        if (project.snap !== false) ny = snap(ny);
        moveCompXY(c, 0, ny - c.y);
      });
    }
    renderAll();
  }

  /* ===================== tools / zoom ===================== */
  function setTool(t) {
    state.tool = t;
    document.querySelectorAll('.tool-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.tool === t); });
    board.classList.toggle('tool-wire', t === 'wire');
    board.classList.toggle('tool-point', t === 'point');
    board.classList.toggle('tool-pan', t === 'pan');
    $('#wireHint').hidden = t !== 'wire' && state.mouseMode !== 'wire';
    if (t === 'wire' || state.mouseMode === 'wire') updateWireHint();
    if (t !== 'wire' && state.wireDraft) state.wireDraft = null;
    if (t !== 'wire') state.harnessDraft = null;
    renderOverlay();
  }
  /* v1.10.0: два режима мыши — W (провода/подключения) и V (выбор/перемещение).
     W: работают только провода и контакты; компоненты/блоки/узлы жгута не двигаются.
     V: компоненты двигаются везде; трассировка и перепривязка к контактам выключены;
        провода можно тянуть (смещать) и делать изломы. */
  function updateMouseModeUi() {
    var wire = state.mouseMode === 'wire';
    document.body.classList.toggle('mm-wire', wire);
    document.body.classList.toggle('mm-select', !wire);
    var chip = document.getElementById('statMode');
    if (chip) {
      chip.textContent = wire ? 'W · провода' : 'V · выбор';
      chip.classList.toggle('wire', wire);
    }
    var wh = document.getElementById('wireHint');
    if (wh) {
      wh.hidden = !wire;
      if (wire) updateWireHint();
    }
  }
  function setMouseMode(m) {
    m = m === 'wire' ? 'wire' : 'select';
    if (state.mouseMode === m) { updateMouseModeUi(); return; }
    state.mouseMode = m;
    state.drag = null;
    state.lugRot = null;
    state.wireDraft = null;
    state.wireTarget = null;
    state.hover = null;
    state.harnessDraft = null;
    state.harnessClickCandidate = null;
    state.principalDraft = null;
    state.principalHoverEdge = null;
    state.principalBreakHover = null;
    state.principalLinkHover = null;
    boardEl.classList.remove('panning');
    updateMouseModeUi();
    try { renderAll(); } catch (e) { }
    try { toast(m === 'wire' ? 'Режим W — подключение проводов: компоненты не двигаются' : 'Режим V — выбор и перемещение: трассировка отключена, провода можно тянуть и изгибать', 'ok'); } catch (e) { }
  }
  function zoomBy(factor, sx, sy) {
    /* в форме жгута «показать всё» может дать < 20 % (длинный жгут на A4-панелях) — не подскакиваем при первом «+» */
    var newZoom = clamp(state.zoom * factor, state.viewMode === 'harness' && formboardCfg().on ? 0.02 : 0.2, 4);
    if (sx != null) {
      var wx = (sx - state.pan.x) / state.zoom, wy = (sy - state.pan.y) / state.zoom;
      state.pan.x = sx - wx * newZoom; state.pan.y = sy - wy * newZoom;
    }
    state.zoom = newZoom;
    refreshTransform(); renderStatus();
  }
  function fitView() {
    var is3 = state.viewMode === '3d', isP = state.viewMode === 'principal';
    if (is3) { d3Ensure(); d3Recenter(); }
    var bb = state.viewMode === 'harness' ? (formboardCfg().on ? fbBBox() : harnessBBox()) : (is3 ? d3Bounds() : (isP ? { x: 0, y: 0, w: P_SHEET_W, h: P_SHEET_H } : contentBBox()));
    var rect = board.getBoundingClientRect();
    if (!bb) { state.zoom = 1; state.pan = { x: rect.width / 2 - 200, y: rect.height / 2 - 120 }; refreshTransform(); renderStatus(); return; }
    var pad = isP ? 24 : 80;
    var fbOn = state.viewMode === 'harness' && formboardCfg().on;
    var zoom = clamp(Math.min(rect.width / (bb.w + pad), rect.height / (bb.h + pad)), fbOn ? 0.02 : 0.2, fbOn ? 4 : 1.4);
    state.zoom = zoom;
    state.pan = { x: (rect.width - bb.w * zoom) / 2 - bb.x * zoom, y: (rect.height - bb.h * zoom) / 2 - bb.y * zoom };
    refreshTransform();
    if (is3) render3D(); else renderStatus();
  }
  function contentBBox() {
    if (!project.components.length) return null;
    var minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    project.components.forEach(function (c) {
      var cw = compW(c), ch = compH(c);
      if (c.x < minx) minx = c.x; if (c.y < miny) miny = c.y;
      if (c.x + cw > maxx) maxx = c.x + cw; if (c.y + ch > maxy) maxy = c.y + ch;
      var ib = pinIlloBounds(c);
      if (ib) {
        if (ib.x < minx) minx = ib.x; if (ib.y < miny) miny = ib.y;
        if (ib.x + ib.w > maxx) maxx = ib.x + ib.w; if (ib.y + ib.h > maxy) maxy = ib.y + ib.h;
      }
    });
    return { x: minx, y: miny, w: maxx - minx, h: maxy - miny };
  }
  function centerOn(id) {
    var c = compById(id) || null;
    var rect = board.getBoundingClientRect();
    if (c) {
      if (state.viewMode === '3d') {
        var p3c = d3EnsureComp(c), s3c = d3Size(c);
        var prc = d3Proj(p3c.x, p3c.y + s3c.h / 2, p3c.z);
        state.pan = { x: rect.width / 2 - prc.x * state.zoom, y: rect.height / 2 - prc.y * state.zoom };
        refreshTransform();
        return;
      }
      var cw = state.viewMode === 'principal' ? principalCompW(c) : compW(c);
      var ch = state.viewMode === 'principal' ? principalCompH(c) : compH(c);
      state.pan = { x: rect.width / 2 - (c.x + cw / 2) * state.zoom, y: rect.height / 2 - (c.y + ch / 2) * state.zoom };
      refreshTransform();
    }
  }

  /* ===================== coordinate helpers ===================== */
  function toWorld(sx, sy) { return { x: (sx - state.pan.x) / state.zoom, y: (sy - state.pan.y) / state.zoom }; }
  function fromEvent(e) {
    var r = board.getBoundingClientRect();
    return toWorld(e.clientX - r.left, e.clientY - r.top);
  }
  function toScreen(w) { return { x: w.x * state.zoom + state.pan.x, y: w.y * state.zoom + state.pan.y }; }

  /* ===================== pointer events ===================== */
  function nearestPin(wx, wy, radius) {
    var best = null, bd = radius * radius;
    for (var i = 0; i < project.components.length; i++) {
      var c = project.components[i], def = LIB[c.type];
      for (var j = 0; j < def.pins.length; j++) {
        var p = def.pins[j];
        if (state.wireDraft && state.wireDraft.a.c === c.id && state.wireDraft.a.p === p.id) continue;
        var pos = pinPos(c, p.id);
        var dx = pos.x - wx, dy = pos.y - wy;
        var dd = dx * dx + dy * dy;
        if (isWireTerminalComp(c)) {
          var lp = compLocalPoint(c, wx, wy);
          if (lp && lp.x >= -4 && lp.x <= def.w + 4 && lp.y >= -4 && lp.y <= def.h + 4) dd = 0;
        }
        if (def.face && (def.table || def.grid)) {
          var cw = compW(c);
          var y0, y1;
          if (faceUsesGroups(def)) {
            var lr = facePinRow(c, def, p.id);
            y0 = c.y + (lr ? lr.top : FACE_TOP);
            y1 = y0 + (lr ? lr.h : FACE_ROW_H);
          } else {
            var idx = -1;
            compVisiblePins(c).forEach(function (vp, ii) { if (vp.id === p.id) idx = ii; });
            y0 = c.y + FACE_TOP + Math.max(0, idx) * pinRowStep(def);
            y1 = y0 + pinRowStep(def);
          }
          var ddx = wx < c.x ? c.x - wx : (wx > c.x + cw ? wx - (c.x + cw) : 0);
          var ddy = wy < y0 ? y0 - wy : (wy > y1 ? wy - y1 : 0);
          dd = ddx * ddx + ddy * ddy;
        }
        if (dd < bd) { bd = dd; best = { c: c.id, p: p.id, px: pos.x, py: pos.y }; }
      }
    }
    return best;
  }
  function pinAtPointer(e) {
    var els = document.elementsFromPoint ? document.elementsFromPoint(e.clientX, e.clientY) : [];
    for (var i = 0; i < els.length; i++) {
      var pe = els[i].closest ? els[i].closest('[data-pin]') : null;
      if (pe && pe.closest('g.comp')) {
        var compEl = pe.closest('g.comp');
        return { c: pe.getAttribute('data-comp') || compEl.getAttribute('data-comp'), p: pe.getAttribute('data-pin') };
      }
    }
    return null;
  }
  function wireAtPointer(e) {
    var els = document.elementsFromPoint ? document.elementsFromPoint(e.clientX, e.clientY) : [];
    for (var i = 0; i < els.length; i++) {
      var g = els[i].closest ? els[i].closest('[data-wire]') : null;
      if (g) { var ww = wireById(g.getAttribute('data-wire')); if (ww) return ww; }
    }
    return null;
  }

  var boardEl = $('#board');
  boardEl.addEventListener('selectstart', function (e) { e.preventDefault(); });
  boardEl.addEventListener('dragstart', function (e) { e.preventDefault(); });
  var touchPts = {};
  var pinch = null;
  function touchPinchInfo() {
    var ids = Object.keys(touchPts);
    if (ids.length < 2) return null;
    var a = touchPts[ids[0]], b = touchPts[ids[1]];
    var rect = boardEl.getBoundingClientRect();
    return {
      dist: Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2)),
      mid: { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top }
    };
  }
  document.addEventListener('pointerdown', function (e) {
    if (!state.bendDraft) return;
    if (e.target && e.target.closest && e.target.closest('#board')) return;
    cancelBendDraft();
  }, true);
  boardEl.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'touch') {
      touchPts[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (Object.keys(touchPts).length >= 2) {
        state.drag = null;
        pinch = touchPinchInfo();
        renderOverlay();
        e.preventDefault();
        return;
      }
    }
    if (e.button === 1 || state.tool === 'pan' || state.spaceDown) { startPan(e); return; }
    /* кнопка смены стороны обзора на иллюстрации распиновки работает во всех вкладках:
       не перехватываем указатель выделением/перетаскиванием — клик обработает общий обработчик */
    if (e.target.closest && e.target.closest('[data-flip-side]')) return;
    if (state.viewMode === '3d') { d3Down(e); return; }
    if (state.viewMode === 'harness') {
      if (formboardCfg().on) { if (e.button === 0) e.preventDefault(); return; }
      harnessDown(e); return;
    }
    if (state.viewMode === 'principal') { principalDown(e); return; }
    if ((state.viewMode === 'schem' || state.viewMode === 'principal') && state.bendDraft) {
      if (e.button === 0) {
        e.preventDefault();
        commitBendDraft(fromEvent(e));
        return;
      }
      if (e.button === 2) {
        e.preventDefault();
        state.ctxMenuSuppress = Date.now();
        cancelBendDraft();
        return;
      }
    }
    if (e.button === 2) return;
    if (e.target.closest && e.target.closest('[data-flip-side]')) return;
var pinEl = null, compEl = null, wireEl = null, t = e.target.closest('[data-pin]'), c = e.target.closest('[data-comp]'), w = e.target.closest('[data-wire]'), bendEl = e.target.closest('[data-wire-bend]');
    if (t && t.closest('g.comp')) pinEl = t;
    var mmWire = state.mouseMode === 'wire';
    /* V: клик по контакту — это обычное выделение/перетаскивание компонента, а не начало провода */
    if (!mmWire) pinEl = null;
    if (c) compEl = c;
    if (w) wireEl = w;
    if (!wireEl) state.lastWireClick = null;

    if (bendEl) {
      var bw = wireById(bendEl.getAttribute('data-wire-bend'));
      if (bw) {
        var bIdx = parseInt(bendEl.getAttribute('data-bend-idx'), 10) || 0;
        var bArr = wireBends(bw);
        var bCur = bArr[bIdx] || { x: 0, y: 0 };
        state.preDrag = serialize();
        state.drag = { type: 'bend', id: bw.id, idx: bIdx, raw: { x: bCur.x, y: bCur.y }, last: fromEvent(e), start: fromEvent(e), moved: false };
        boardEl.setPointerCapture(e.pointerId);
      }
      return;
    }

    var lugRotEl = e.target.closest ? e.target.closest('[data-lug-rot]') : null;
    if (e.button === 0 && state.wireDraft && compEl) {
      var lcompDraft = compById(compEl.dataset.comp);
      if (isWireTerminalComp(lcompDraft)) {
        var lpinDraft = wireTerminalPinId(lcompDraft);
        if (lpinDraft != null) {
          finishWire(lcompDraft.id, lpinDraft);
          try { boardEl.setPointerCapture(e.pointerId); } catch (err) { }
          return;
        }
      }
    }
    if (lugRotEl && e.button === 0 && !state.wireDraft && state.mouseMode !== 'wire') {
      startLugRotate(e, lugRotEl.getAttribute('data-lug-rot'));
      return;
    }

    if (pinEl) {
      if (state.wireDraft) finishWire(pinEl.dataset.comp, pinEl.dataset.pin);
      else startWire(pinEl.dataset.comp, pinEl.dataset.pin);
      boardEl.setPointerCapture(e.pointerId);
      return;
    }
    if (state.wireDraft) {
      var hitP = pinAtPointer(e);
      if (!hitP) {
        var wptD = fromEvent(e);
        var npD = nearestPin(wptD.x, wptD.y, 22);
        if (npD) hitP = { c: npD.c, p: npD.p };
      }
      if (hitP) { finishWire(hitP.c, hitP.p); boardEl.setPointerCapture(e.pointerId); return; }
      var tw = wireAtPointer(e);
      if (tw) { finishWireToWire(tw, fromEvent(e)); boardEl.setPointerCapture(e.pointerId); return; }
    }
    var illoEl = e.target.closest ? e.target.closest('[data-pin-illo]') : null;
    if (illoEl && !state.wireDraft && (e.ctrlKey || e.metaKey) && state.mouseMode !== 'wire') {
      var iid = illoEl.getAttribute('data-pin-illo');
      var ic = compById(iid);
      if (ic) {
        if (!state.sel[iid]) { if (!e.shiftKey) state.sel = {}; state.sel[iid] = true; renderCanvas(); }
        var ip0 = pinIlloPos(ic), w0 = fromEvent(e);
        state.preDrag = serialize();
        state.drag = { type: 'illo', id: iid, last: w0, start: w0, moved: false, orig: { x: ip0.x, y: ip0.y } };
        boardEl.setPointerCapture(e.pointerId);
        return;
      }
    }
    if (compEl && state.mouseMode === 'wire') {
      /* W: компоненты не выделяются и не двигаются — только провода и контакты */
      if (state.wireDraft) { state.wireDraft = null; state.wireTarget = null; state.hover = null; renderOverlay(); }
      return;
    }
    if (compEl) {
      var id = compEl.dataset.comp;
      if (state.wireDraft) { state.wireDraft = null; state.wireTarget = null; state.hover = null; renderOverlay(); }
      if (e.shiftKey) {
        if (state.sel[id]) { delete state.sel[id]; renderCanvas(); renderInspector(); return; }
        state.sel[id] = true;
        renderCanvas();
      } else if (!state.sel[id]) { state.sel = {}; state.sel[id] = true; renderCanvas(); }
      startCompDrag(e);
      if (state.drag && e.button === 0) {
        var lcompDrag = compById(id);
        if (isWireTerminalComp(lcompDrag)) {
          var lpinDrag = wireTerminalPinId(lcompDrag);
          if (lpinDrag != null) { state.drag.lugWire = { c: id, p: lpinDrag }; state.drag.lugMoved = false; }
        }
      }
      return;
    }
    if (wireEl) {
      var wid = wireEl.dataset.wire;
      if (e.shiftKey) {
        state.lastWireClick = null;
        if (state.sel[wid]) delete state.sel[wid]; else state.sel[wid] = true;
        renderCanvas();
        renderInspector();
        return;
      }
      var wt = fromEvent(e);
      var lc = state.lastWireClick;
      if (lc && lc.id === wid && (Date.now() - lc.t) < 500 && Math.abs(lc.cx - e.clientX) < 12 && Math.abs(lc.cy - e.clientY) < 12) {
        state.lastWireClick = null;
        var wsel = wireById(wid);
        if (wsel && startBendDraft(wsel, wt)) renderAll();
        return;
      }
      state.lastWireClick = { id: wid, t: Date.now(), cx: e.clientX, cy: e.clientY };
      if (!state.sel[wid]) { state.sel = {}; state.sel[wid] = true; renderCanvas(); }
      startWireDrag(e, wid);
      return;
    }
if (state.wireDraft) { state.wireDraft = null; renderOverlay(); return; }
    if (!e.shiftKey) state.sel = {};
    pinLock = null;
    renderCanvas();
    if (e.pointerType === 'touch') { startPan(e); return; }
    if (state.mouseMode === 'wire') return; /* W: рамка выделения — только в режиме V */
    startMarquee(e);
  });

  function startPan(e) {
    state.drag = { type: 'pan', sx: e.clientX, sy: e.clientY, ox: state.pan.x, oy: state.pan.y };
    boardEl.setPointerCapture(e.pointerId);
    boardEl.classList.add('panning');
  }
  function startCompDrag(e) {
    var comps = project.components.filter(function (c) { return state.sel[c.id]; });
    if (!comps.length) return;
    var w = fromEvent(e);
    state.preDrag = serialize();
    state.drag = { type: 'comp', comps: comps, orig: comps.map(function (c) { return { x: c.x, y: c.y }; }), last: w, start: w, moved: false };
    boardEl.setPointerCapture(e.pointerId);
  }
  function startLugRotate(e, id) {
    var c = compById(id);
    if (!c) return;
    var def = LIB[c.type];
    if (!def) return;
    var w = fromEvent(e);
    var cx = c.x + def.w / 2, cy = c.y + def.h / 2;
    state.preDrag = serialize();
    state.sel = {};
    state.sel[c.id] = true;
    state.lugRot = { id: id, cx: cx, cy: cy, startAng: Math.atan2(w.y - cy, w.x - cx), startRot: Number(c.rot) || 0 };
    state.drag = null;
    try { boardEl.setPointerCapture(e.pointerId); } catch (err) { }
    e.preventDefault();
    renderCanvas();
  }
  function startWireDrag(e, id) {
    var w = fromEvent(e);
    var ww = wireById(id);
    state.preDrag = serialize();
    state.drag = { type: 'wire', id: id, last: w, start: w, moved: false, rawOffset: ww ? (ww.offset || 0) : 0, axis: wireOffsetAxis(ww) };
    boardEl.setPointerCapture(e.pointerId);
  }
  function startMarquee(e) {
    var w = fromEvent(e);
    state.drag = { type: 'marquee', x0: w.x, y0: w.y, x1: w.x, y1: w.y, cx: e.clientX, cy: e.clientY, btn: e.button == null ? 0 : e.button };
    boardEl.setPointerCapture(e.pointerId);
  }
  function segHitsRect(ax, ay, bx, by, x0, y0, x1, y1) {
    var dx = bx - ax, dy = by - ay, t0 = 0, t1 = 1;
    function clip(p, q) {
      if (Math.abs(p) < 1e-9) return q >= 0;
      var r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
      else { if (r < t0) return false; if (r < t1) t1 = r; }
      return true;
    }
    return clip(-dx, ax - x0) && clip(dx, x1 - ax) && clip(-dy, ay - y0) && clip(dy, y1 - ay);
  }
  function polylineHitsRect(pts, x0, y0, x1, y1) {
    if (!pts || !pts.length) return false;
    if (pts.length === 1) return pts[0].x >= x0 && pts[0].x <= x1 && pts[0].y >= y0 && pts[0].y <= y1;
    for (var i = 0; i < pts.length - 1; i++) {
      if (segHitsRect(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, x0, y0, x1, y1)) return true;
    }
    return false;
  }
  function wireHitsRect(w, x0, y0, x1, y1) {
    return polylineHitsRect(routeEndpoints(w), x0, y0, x1, y1);
  }
  function compSelBox(c) {
    var def = LIB[c.type];
    var x0, y0, x1, y1;
    if (def.panel || def.face) {
      x0 = c.x; y0 = c.y; x1 = c.x + compW(c); y1 = c.y + compH(c);
    } else {
      var w = def.w || 60, h = def.h || 40, padX = 8, padY = 8;
      if (c.rot) {
        var rad = (c.rot || 0) * Math.PI / 180, cs = Math.cos(rad), sn = Math.sin(rad);
        var cx = c.x + w / 2, cy = c.y + h / 2;
        var corners = [[-padX, -padY], [w + padX, -padY], [w + padX, h + padY], [-padX, h + padY]];
        x0 = Infinity; y0 = Infinity; x1 = -Infinity; y1 = -Infinity;
        corners.forEach(function (pt) {
          var px = pt[0] - w / 2, py = pt[1] - h / 2;
          var rx = cx + px * cs - py * sn, ry = cy + px * sn + py * cs;
          if (rx < x0) x0 = rx; if (ry < y0) y0 = ry;
          if (rx > x1) x1 = rx; if (ry > y1) y1 = ry;
        });
      } else {
        x0 = c.x - padX; y0 = c.y - padY; x1 = c.x + w + padX; y1 = c.y + h + padY;
      }
      if (c.y + h + 34 > y1) y1 = c.y + h + 34;
    }
    var ib = pinIlloBounds(c);
    if (ib) {
      if (ib.x < x0) x0 = ib.x;
      if (ib.y < y0) y0 = ib.y;
      if (ib.x + ib.w > x1) x1 = ib.x + ib.w;
      if (ib.y + ib.h > y1) y1 = ib.y + ib.h;
    }
    return { x0: x0, y0: y0, x1: x1, y1: y1 };
  }
  function hNodeSelBox(n) {
    var corners;
    if (n.type === 'point') {
      var plBox = hPointLegs(n).length;
      if (plBox >= 3) corners = [[-30, -30], [30, -30], [30, 30], [-30, 30]];
      else corners = (n.kind === 'butt') ? [[-20, -18], [20, -18], [20, 12], [-20, 12]] : [[-12, -12], [12, -12], [12, 12], [-12, 12]];
    }
    else if (isConnNode(n.comp)) corners = LIB[n.comp.type].series ? [[-80, -84], [80, -84], [80, 50], [-80, 50]] : [[-104, -98], [104, -98], [104, 56], [-104, 56]];
    else corners = [[-82, -68], [82, -68], [82, 48], [-82, 48]];
    var rad = n.type === 'comp' ? hNodeRot(n.comp) * Math.PI / 180 : 0;
    var cs = Math.cos(rad), sn = Math.sin(rad);
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    corners.forEach(function (pt) {
      var X = n.x + pt[0] * cs - pt[1] * sn, Y = n.y + pt[0] * sn + pt[1] * cs;
      if (X < x0) x0 = X; if (Y < y0) y0 = Y; if (X > x1) x1 = X; if (Y > y1) y1 = Y;
    });
    return { x0: x0, y0: y0, x1: x1, y1: y1 };
  }

  /* ---------- harness interactions ---------- */
  function startHarnessDrag(e, id) {
    state.preDrag = serialize();
    var w = fromEvent(e), nd = hNodeById(id);
    state.drag = { type: 'hnode', id: id, last: w, start: w, orig: nd ? { x: nd.x, y: nd.y } : null, moved: false };
    try { boardEl.setPointerCapture(e.pointerId); } catch (err) { }
  }
  function addHarnessPoint(x, y) {
    pushHistory();
    var n = { id: uid('n'), x: snap(x), y: snap(y) };
    project.harness.nodes.push(n);
    state.sel = {};
    state.sel[n.id] = true;
    renderAll();
  }
  function addHarnessSegment(a, b, tapA, tapB) {
    if (!a || !b || a === b) return;
    var na = hNodeById(a), nb = hNodeById(b);
    var ta = (isDualTapNode(na) && typeof tapA === 'number') ? tapA : -1;
    var tb = (isDualTapNode(nb) && typeof tapB === 'number') ? tapB : -1;
    var segs = project.harness.segments;
    for (var i = 0; i < segs.length; i++) {
      var ea = hSegEffectiveTapOf(segs[i], a), eb = hSegEffectiveTapOf(segs[i], b);
      if (ea === -2 || eb === -2) continue;
      if (ea === ta && eb === tb) return;
    }
    var pre = serialize();
    var ns = { id: uid('hs'), a: a, b: b };
    if (ta >= 0) ns.ta = ta;
    if (tb >= 0) ns.tb = tb;
    segs.push(ns);
    harnessAutoOrient(null, false);
    state.preDrag = pre;
    recordDrag();
    renderAll();
  }
  function branchHarnessSegment(fromId, segId, wx, wy, fromTap) {
    var segs = project.harness.segments;
    var idx = -1, seg = null;
    for (var i = 0; i < segs.length; i++) if (segs[i].id === segId) { idx = i; seg = segs[i]; break; }
    if (!seg || !fromId) return;
    var a = hNodeById(seg.a), b = hNodeById(seg.b);
    if (!a || !b) return;
    var dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
    var t = len2 ? ((wx - a.x) * dx + (wy - a.y) * dy) / len2 : 0;
    t = clamp(t, 0.06, 0.94);
    var pre = serialize();
    var px = snap(a.x + dx * t), py = snap(a.y + dy * t);
    var butt = { id: uid('n'), x: px, y: py, kind: 'butt' };
    project.harness.nodes.push(butt);
    segs.splice(idx, 1);
    var s1 = { id: uid('hs'), a: seg.a, b: butt.id };
    if (typeof seg.ta === 'number') s1.ta = seg.ta;
    var s2 = { id: uid('hs'), a: butt.id, b: seg.b };
    if (typeof seg.tb === 'number') s2.tb = seg.tb;
    if (seg.mat) { s1.mat = seg.mat; s2.mat = seg.mat; }
    segs.push(s1);
    segs.push(s2);
    if (fromId && fromId !== butt.id && fromId !== seg.a && fromId !== seg.b) {
      var sb = { id: uid('hs'), a: fromId, b: butt.id };
      if (typeof fromTap === 'number') sb.ta = fromTap;
      segs.push(sb);
    }
    harnessAutoOrient(null, false);
    state.preDrag = pre;
    recordDrag();
    state.sel = {};
    state.sel[butt.id] = true;
    renderAll();
    toast('Сращивание жгутов добавлено', 'ok');
  }
  function harnessDown(e) {
    /* ПКМ по компоненту/жгуту только открывает контекстное меню — не начинаем тянуть жгут и не выделяем */
    if (e.button === 2) return;
    if (state.hBendDraft) {
      if (e.button === 0) {
        e.preventDefault();
        commitHBendDraft(fromEvent(e));
      } else {
        cancelHBendDraft();
      }
      return;
    }
    var lenEl = e.target.closest ? e.target.closest('[data-hlen]') : null;
    if (lenEl && e.button === 0) {
      var lid = lenEl.getAttribute('data-hlen');
      var nowL = Date.now();
      if (_hLenLastDown && _hLenLastDown.id === lid && nowL - _hLenLastDown.t < 400) {
        e.preventDefault();
        openHarnessLenEditor(lid);
        _hLenLastDown = null;
        return;
      }
      _hLenLastDown = { id: lid, t: nowL };
      state.preDrag = serialize();
      state.drag = { type: 'hlen', id: lid, moved: false };
      try { boardEl.setPointerCapture(e.pointerId); } catch (errL) { }
      return;
    }
    var nodeEl = e.target.closest('[data-hnode]');
    var tapEl = e.target.closest ? e.target.closest('[data-htap]') : null;
    var segEl = e.target.closest('[data-hseg]');
    var w = fromEvent(e);
    var nodeId = nodeEl ? nodeEl.dataset.hnode : null;
    var tapIdx = null;
    if (tapEl) {
      var ti = parseInt(tapEl.getAttribute('data-htap'), 10);
      if (isFinite(ti)) tapIdx = ti;
    }
    if (nodeId && tapIdx == null) {
      var dn = hNodeById(nodeId);
      if (dn && isDualTapNode(dn)) tapIdx = hNearestTapIndex(dn, w.x, w.y);
    }
    if (state.tool === 'point') {
      if (segEl && state.harnessDraft) { branchHarnessSegment(state.harnessDraft.a, segEl.dataset.hseg, w.x, w.y, state.harnessDraft.aTap); state.harnessDraft = null; state.harnessClickCandidate = null; renderOverlay(); return; }
      if (nodeEl) { state.harnessClickCandidate = { id: nodeId, x: w.x, y: w.y, tap: tapIdx }; startHarnessDrag(e, nodeId); return; }
      if (!nodeEl && !segEl) addHarnessPoint(w.x, w.y);
      state.harnessClickCandidate = null;
      return;
    }
    if (nodeEl) {
      var id = nodeId;
      if (!state.sel[id]) { state.sel = {}; state.sel[id] = true; renderHarness(); renderInspector(); }
      state.harnessClickCandidate = { id: id, x: w.x, y: w.y, tap: tapIdx };
      startHarnessDrag(e, id);
      return;
    }
    if (segEl && state.harnessDraft) {
      branchHarnessSegment(state.harnessDraft.a, segEl.dataset.hseg, w.x, w.y, state.harnessDraft.aTap);
      state.harnessDraft = null;
      state.harnessClickCandidate = null;
      renderOverlay();
      return;
    }
    if (segEl) {
      var hsid = segEl.getAttribute('data-hseg');
      if (!e.shiftKey) { state.sel = {}; closeHPinout(); }
      var segB = harnessStats().bundleBySeg[hsid];
      if (segB) segB.segIds.forEach(function (sid) { state.sel[sid] = true; }); else state.sel[hsid] = true;
      state.harnessClickCandidate = null;
      layerWires().querySelectorAll('[data-hseg]').forEach(function (g) {
        var isSel = !!state.sel[g.getAttribute('data-hseg')];
        /* жгут с материалом сам является группой .h-mat-group: подсветка управляется классом на ней */
        if (g.classList && g.classList.contains('h-mat-group')) g.classList.toggle('selected', isSel);
        var parts = g.querySelectorAll('.h-seg, .h-braid-bg, .h-braid-outline, .h-braid-cbg, .h-braid-cfill');
        for (var k = 0; k < parts.length; k++) parts[k].classList.toggle('selected', isSel);
      });
      renderInspector();
      return;
    }
    if (state.harnessDraft) {
      state.harnessDraft = null;
      renderOverlay();
    }
    state.harnessClickCandidate = null;
    if (!e.shiftKey) state.sel = {};
    renderHarness();
    renderInspector();
    if (e.pointerType === 'touch') { startPan(e); return; }
    if (state.mouseMode === 'wire') return;
    startMarquee(e);
  }
  function startWire(cid, pid) {
    state.wireDraft = { a: { c: cid, p: pid } };
    state.wireColor = currentWireColor();
    state.wireGauge = project.snap ? state.wireGauge : state.wireGauge;
    renderOverlay();
  }
  function finishWire(cid, pid) {
    var d = state.wireDraft;
    if (d.a.c === cid && d.a.p === pid) { state.wireDraft = null; renderOverlay(); return; }
    var ca = compById(d.a.c), cb = compById(cid);
    if (!ca || !cb) { state.wireDraft = null; return; }
    pushHistory();
    var nw = { id: uid('w'), a: { c: d.a.c, p: d.a.p }, b: { c: cid, p: pid }, color: currentWireColor(), color2: state.wireColor2, colorName: state.wireColorName, gauge: currentWireGauge(), label: nextWireLabel(), offset: 0, markers: cloneWireMarkers(state.wireMarkers) };
    assignAutoWireOffset(nw);
    project.wires.push(nw);
    autoNameWireNet(nw.id, [d.a, { c: cid, p: pid }]);
    state.wireDraft = null;
    renderCanvas();
    renderStatus();
    if (state.viewMode === 'principal') renderPrincipalPages();
    pushHistoryAfter();
  }
  function finishWireToWire(tw, wpt) {
    var d = state.wireDraft;
    if (!d) return false;
    var raw = routePoints(tw);
    var near = raw.length ? snapOnPolyline(raw, wpt) : null;
    if (!near) { state.wireDraft = null; state.wireTarget = null; renderOverlay(); return false; }
    var beforePins = wireNet([tw.id]).pins;
    pushHistory();
    var nw = {
      id: uid('w'), a: { c: d.a.c, p: d.a.p }, b: { w: tw.id, x: round1(near.pt.x), y: round1(near.pt.y) },
      color: currentWireColor(), color2: state.wireColor2, colorName: state.wireColorName,
      gauge: currentWireGauge(), label: nextWireLabel(), offset: 0, markers: cloneWireMarkers(state.wireMarkers)
    };
    assignAutoWireOffset(nw);
    project.wires.push(nw);
    autoNameWireNet(nw.id, beforePins);
    state.wireDraft = null;
    state.wireTarget = null;
    state.hover = null;
    renderCanvas();
    renderStatus();
    if (state.viewMode === 'principal') renderPrincipalPages();
    pushHistoryAfter();
    return true;
  }
  function currentWireColor() { return state.wireColor; }
  function currentWireGauge() { return state.wireGauge; }

  boardEl.addEventListener('pointermove', function (e) {
    var rect = boardEl.getBoundingClientRect();
    var sx = e.clientX - rect.left, sy = e.clientY - rect.top;
    var w = toWorld(sx, sy);
    state.mouseWorld = w;
    if (state.viewMode === '3d') d3StatusCoords();
    else $('#statCoords').textContent = 'x ' + Math.round(w.x) + ' · y ' + Math.round(w.y);

    if (e.pointerType === 'touch') {
      if (touchPts[e.pointerId]) touchPts[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (pinch) {
        var pi = touchPinchInfo();
        if (pi && pi.dist > 0 && pinch.dist > 0) {
          state.pan.x += pi.mid.x - pinch.mid.x;
          state.pan.y += pi.mid.y - pinch.mid.y;
          zoomBy(pi.dist / pinch.dist, pi.mid.x, pi.mid.y);
          pinch = pi;
        }
        return;
      }
    }

    if (state.viewMode === '3d') { d3Move(e, w); return; }

    if (state.viewMode === 'harness') {
      if (state.hBendDraft) {
        var hbx = w.x, hby = w.y;
        if (project.snap !== false) { hbx = snap(hbx); hby = snap(hby); }
        state.hBendDraft.x = round1(hbx); state.hBendDraft.y = round1(hby);
        renderOverlay();
        return;
      }
      if (!state.drag) {
        if (state.harnessDraft) { state.harnessMouse = w; renderOverlay(); }
        return;
      }
      if (state.drag.type === 'pan') {
        state.pan.x = state.drag.ox + (e.clientX - state.drag.sx);
        state.pan.y = state.drag.oy + (e.clientY - state.drag.sy);
        refreshTransform();
        return;
      }
      if (state.drag.type === 'marquee') {
        state.drag.x1 = w.x; state.drag.y1 = w.y;
        renderOverlay();
        return;
      }
      if (state.drag.type === 'hpinoff') {
        var dhO = state.drag;
        var dxO = e.clientX - dhO.start.x, dyO = e.clientY - dhO.start.y;
        if (!dhO.moved && (Math.abs(dxO) > 1 || Math.abs(dyO) > 1)) dhO.moved = true;
        var offX = dhO.orig.x + dxO, offY = dhO.orig.y + dyO;
        state.hPinoutOff = { x: offX, y: offY };
        var popP = document.getElementById('hPinout');
        if (popP) { popP.style.left = Math.round(offX) + 'px'; popP.style.top = Math.round(offY) + 'px'; }
        return;
      }
      if (state.drag.type === 'hlen') {
        var dl = state.drag;
        var allSegsL = project.harness.segments;
        for (var iL = 0; iL < allSegsL.length; iL++) {
          if (allSegsL[iL].id === dl.id) {
            var endsL2 = hSegEnds(allSegsL[iL]);
            if (endsL2) {
              var dxL2 = endsL2.b.x - endsL2.a.x, dyL2 = endsL2.b.y - endsL2.a.y;
              var l2L = dxL2 * dxL2 + dyL2 * dyL2;
              var tL = l2L ? ((w.x - endsL2.a.x) * dxL2 + (w.y - endsL2.a.y) * dyL2) / l2L : 0.5;
              tL = Math.max(0.02, Math.min(0.98, tL));
              tL = Math.round(tL * 100) / 100;
              var prevT = (typeof allSegsL[iL].lblT === 'number') ? allSegsL[iL].lblT : 0.5;
              if (Math.abs(tL - prevT) > 0.001) { dl.moved = true; allSegsL[iL].lblT = tL; }
              renderHarness();
            }
            break;
          }
        }
        return;
      }
      if (state.drag.type === 'hnode') {
        if (state.mouseMode === 'wire') return; /* W: узлы жгута не перетаскиваем — клик по узлу начинает участок */
        var dh = state.drag;
        var rawHX = w.x - dh.start.x, rawHY = w.y - dh.start.y;
        dh.last = w;
        if (!dh.moved && (Math.abs(rawHX) > 0.4 || Math.abs(rawHY) > 0.4)) dh.moved = true;
        if (!dh.moved) return;
        var nd = hNodeById(dh.id);
        if (nd && dh.orig) {
          var nxh = dh.orig.x + rawHX, nyh = dh.orig.y + rawHY;
          if (project.snap !== false) { nxh = snap(nxh); nyh = snap(nyh); }
          if (nd.type === 'comp') project.harness.pos[dh.id] = { x: nxh, y: nyh };
          else {
            for (var ni = 0; ni < project.harness.nodes.length; ni++) {
              if (project.harness.nodes[ni].id === dh.id) {
                project.harness.nodes[ni].x = nxh;
                project.harness.nodes[ni].y = nyh;
              }
            }
          }
          var affectedH = [dh.id];
          hSegments().forEach(function (s) { if (s.a === dh.id) affectedH.push(s.b); else if (s.b === dh.id) affectedH.push(s.a); });
          harnessAutoOrient(affectedH);
          renderHarness();
        }
      }
      return;
    }

    if (state.viewMode === 'principal') { principalMove(e, w); return; }

    if (state.lugRot) {
      var lr = state.lugRot;
      var lc = compById(lr.id);
      if (!lc) { state.lugRot = null; return; }
      var ang = Math.atan2(w.y - lr.cy, w.x - lr.cx);
      var deg = lr.startRot + (ang - lr.startAng) * 180 / Math.PI;
      if (!e.shiftKey && project.snap !== false) deg = Math.round(deg / 15) * 15;
      deg = ((deg % 360) + 360) % 360;
      deg = Math.round(deg * 10) / 10;
      if (lc.rot !== deg) { lc.rot = deg; renderCanvas(); }
      return;
    }

if (!state.drag) {
      if (state.bendDraft) {
        var bdx = w.x, bdy = w.y;
        if (project.snap !== false) { bdx = snap(bdx); bdy = snap(bdy); }
        state.bendDraft.x = round1(bdx); state.bendDraft.y = round1(bdy);
        refreshWireDom(wireById(state.bendDraft.wireId));
        renderOverlay();
        return;
      }
      if (state.wireDraft) {
        var hov = nearestPin(w.x, w.y, 22);
        if (!hov) { state.wireDraft.mouse = { x: w.x, y: w.y }; state.hover = null; }
        else { state.hover = hov; }
        var wtarg = null;
        if (!hov) {
          var tw2 = wireAtPointer(e);
          if (tw2) {
            var rawT = routePoints(tw2);
            var nnT = rawT.length ? snapOnPolyline(rawT, w) : null;
            if (nnT) wtarg = { id: tw2.id, x: nnT.pt.x, y: nnT.pt.y };
          }
        }
        state.wireTarget = wtarg;
        renderOverlay();
        return;
      }
      return;
    }
var d = state.drag;
    if (d.type === 'pan') {
      state.pan.x = d.ox + (e.clientX - d.sx); state.pan.y = d.oy + (e.clientY - d.sy);
      refreshTransform();
    } else if (d.type === 'bend') {
      var bw2 = wireById(d.id); if (!bw2) return;
      var dxb = w.x - d.last.x, dyb = w.y - d.last.y;
      d.last = w;
      if (Math.abs(w.x - d.start.x) > 1 || Math.abs(w.y - d.start.y) > 1) d.moved = true;
      if (!Array.isArray(bw2.bends)) {
        var lb = wireBends(bw2);
        bw2.bends = lb.map(function (b) { return { x: b.x, y: b.y }; });
        delete bw2.bend;
      }
      var bb = bw2.bends[d.idx];
      if (!bb) return;
      if (!d.raw) d.raw = { x: bb.x, y: bb.y };
      d.raw.x += dxb; d.raw.y += dyb;
      if (project.snap !== false) { bb.x = snap(d.raw.x); bb.y = snap(d.raw.y); }
      else { bb.x = round1(d.raw.x); bb.y = round1(d.raw.y); }
      layerWires().innerHTML = project.wires.map(function (wi) { return wireSVG(wi, false); }).join('');
    } else if (d.type === 'illo') {
      var icc = compById(d.id); if (!icc) return;
      d.last = w;
      if (!d.moved && (Math.abs(w.x - d.start.x) > 1 || Math.abs(w.y - d.start.y) > 1)) d.moved = true;
      var ix = d.orig.x + (w.x - d.start.x), iy = d.orig.y + (w.y - d.start.y);
      if (project.snap !== false) { ix = snap(ix); iy = snap(iy); }
      icc.pinPos = { x: round1(ix), y: round1(iy) };
      var ig = layerComps().querySelector('.pin-illo[data-pin-illo="' + d.id + '"]');
      if (ig) ig.setAttribute('transform', 'translate(' + round1(icc.pinPos.x - icc.x) + ',' + round1(icc.pinPos.y - icc.y) + ')');
    } else if (d.type === 'comp') {
      var orig0 = d.orig && d.orig[0];
      if (!orig0) return;
      var rawDx = w.x - d.start.x, rawDy = w.y - d.start.y;
      if (d.lugWire && !d.lugMoved && (Math.abs(rawDx) > 3 || Math.abs(rawDy) > 3)) d.lugMoved = true;
      var dx = rawDx, dy = rawDy;
      if (project.snap !== false) {
        dx = snap(orig0.x + rawDx) - orig0.x;
        dy = snap(orig0.y + rawDy) - orig0.y;
        d.moved = (dx !== 0 || dy !== 0);
      } else if (!d.moved && (Math.abs(rawDx) > 1 || Math.abs(rawDy) > 1)) {
        d.moved = true;
      }
      d.last = w;
      if (dx !== d.appDX || dy !== d.appDY) {
        d.appDX = dx; d.appDY = dy;
        d.comps.forEach(function (c, idx) {
          var o = d.orig[idx] || { x: c.x, y: c.y };
          moveCompXY(c, (o.x + dx) - c.x, (o.y + dy) - c.y);
        });
      }
      d.comps.forEach(function (c) {
        var g = layerComps().querySelector('g[data-comp="' + c.id + '"]');
        if (g) g.setAttribute('transform', 'translate(' + c.x + ',' + c.y + ')');
        var igc = g ? g.querySelector('.pin-illo') : null;
        if (igc && c.showPin && c.pinPos) igc.setAttribute('transform', 'translate(' + round1(c.pinPos.x - c.x) + ',' + round1(c.pinPos.y - c.y) + ')');
      });
      var touch = {};
      project.wires.forEach(function (wi) { if (d.touchmap && d.touchmap[wi.id] && !touch[wi.id]) touch[wi.id] = true; });
      for (var ti = 0; ti < project.wires.length; ti++) {
        var ww = project.wires[ti];
        if (d.comps.some(function (c) { return ww.a.c === c.id || ww.b.c === c.id; })) touch[ww.id] = true;
      }
      d.touchmap = touch;
      for (var tid in touch) {
        var twi = wireById(tid);
        if (twi && twi.twistWith && !touch[twi.twistWith]) touch[twi.twistWith] = true;
      }
      var html = []; for (var id in touch) { var ww2 = wireById(id); if (ww2) html.push(wireSVG(ww2, false)); }
      layerWires().innerHTML = html.join('') + project.wires.filter(function (wi) { return !touch[wi.id]; }).map(function (wi) { return wireSVG(wi, false); }).join('');
    } else if (d.type === 'wire') {
      var gw = wireById(d.id); if (!gw) return;
      var axis = d.axis || wireOffsetAxis(gw);
      if (axis) {
        if (d.rawOffset == null) d.rawOffset = gw.offset || 0;
        if (axis === 'x') d.rawOffset += (w.x - d.last.x);
        else d.rawOffset += (w.y - d.last.y);
        gw.offset = project.snap !== false ? snap(d.rawOffset) : round1(d.rawOffset);
      }
      d.last = w;
      layerWires().innerHTML = project.wires.map(function (wi) { return wireSVG(wi, false); }).join('');
      renderOverlay();
    } else if (d.type === 'marquee') {
      d.x1 = w.x; d.y1 = w.y;
      renderOverlay();
    }
  });

  function wireBendVisFromHit(hit) {
    var idx = hit && hit.getAttribute ? hit.getAttribute('data-bend-idx') : null;
    var g = hit && hit.closest ? hit.closest('g.wire') : null;
    if (!g || idx == null) return null;
    return g.querySelector('.wire-bend-vis[data-bend-vis="' + idx + '"]');
  }
  boardEl.addEventListener('pointerover', function (e) {
    var hit = e.target && e.target.closest ? e.target.closest('.wire-bend-hit') : null;
    if (!hit) return;
    var vis = wireBendVisFromHit(hit);
    if (vis) vis.classList.add('hot');
  });
  boardEl.addEventListener('pointerout', function (e) {
    var hit = e.target && e.target.closest ? e.target.closest('.wire-bend-hit') : null;
    if (!hit) return;
    var vis = wireBendVisFromHit(hit);
    if (vis) vis.classList.remove('hot');
  });

  window.addEventListener('pointermove', function (e) {
    if (!state.drag || !state.drag.fromPop) return;
    if (state.drag.type === 'hpinoff') {
      var hpd = state.drag;
      var hdx = e.clientX - hpd.start.x, hdy = e.clientY - hpd.start.y;
      if (!hpd.moved && (Math.abs(hdx) > 1 || Math.abs(hdy) > 1)) hpd.moved = true;
      var offX = hpd.orig.x + hdx, offY = hpd.orig.y + hdy;
      state.hPinoutOff = { x: offX, y: offY };
      var popP = document.getElementById('hPinout');
      if (popP) { popP.style.left = Math.round(offX) + 'px'; popP.style.top = Math.round(offY) + 'px'; }
      return;
    }
    if (state.drag.type === 'hnode') {
      var dhP = state.drag;
      var rectP = boardEl.getBoundingClientRect();
      var wP = toWorld(e.clientX - rectP.left, e.clientY - rectP.top);
      var rawPX = wP.x - dhP.start.x, rawPY = wP.y - dhP.start.y;
      if (!dhP.moved && (Math.abs(rawPX) > 0.4 || Math.abs(rawPY) > 0.4)) dhP.moved = true;
      if (!dhP.moved) return;
      var ndP = hNodeById(dhP.id);
      if (ndP && dhP.orig) {
        var nxhP = dhP.orig.x + rawPX, nyhP = dhP.orig.y + rawPY;
        if (project.snap !== false) { nxhP = snap(nxhP); nyhP = snap(nyhP); }
        if (ndP.type === 'comp') project.harness.pos[dhP.id] = { x: nxhP, y: nyhP };
        else {
          for (var niP = 0; niP < project.harness.nodes.length; niP++) {
            if (project.harness.nodes[niP].id === dhP.id) {
              project.harness.nodes[niP].x = nxhP;
              project.harness.nodes[niP].y = nyhP;
            }
          }
        }
        var affectedHP = [dhP.id];
        hSegments().forEach(function (s) { if (s.a === dhP.id) affectedHP.push(s.b); else if (s.b === dhP.id) affectedHP.push(s.a); });
        harnessAutoOrient(affectedHP);
        renderHarness();
      }
    }
  });

  window.addEventListener('pointerup', function (e) {
    if (e.pointerType === 'touch') {
      if (touchPts[e.pointerId]) delete touchPts[e.pointerId];
      if (Object.keys(touchPts).length < 2) pinch = null;
    }
    if (state.lugRot) {
      var lrU = state.lugRot; state.lugRot = null;
      var lcU = compById(lrU.id);
      if (lcU) {
        lcU.rot = Math.round((((Number(lcU.rot) || 0) % 360) + 360) % 360 * 10) / 10;
        if (state.preDrag && state.preDrag !== serialize()) recordDrag(); else state.preDrag = null;
        renderAll();
      }
      return;
    }
    var d = state.drag;
    if (!d) return;
    if (state.viewMode === '3d') {
      if (d.type === 'd3move' && d.moved) recordDrag();
      if (d.type === 'pan') boardEl.classList.remove('panning');
      state.drag = null;
      render3D();
      renderInspector();
      return;
    }
    if (state.viewMode === 'principal') { principalUp(e); return; }
    if (state.viewMode === 'harness') {
      var hcW = 0, hcY = 0;
      if (state.harnessClickCandidate && state.harnessClickCandidate.id) { hcW = state.harnessClickCandidate.x; hcY = state.harnessClickCandidate.y; }
      if (d.type === 'hnode') {
        if (d.moved) {
          recordDrag();
        } else if (state.mouseMode === 'wire' && state.harnessClickCandidate && state.harnessClickCandidate.id === d.id) {
          var hcId = state.harnessClickCandidate.id;
          var hcTap = (typeof state.harnessClickCandidate.tap === 'number') ? state.harnessClickCandidate.tap : null;
          if (!state.harnessDraft) {
            state.harnessDraft = { a: hcId, aTap: hcTap };
            state.harnessMouse = { x: hcW, y: hcY };
            renderOverlay();
          } else if (state.harnessDraft.a === hcId) {
            state.harnessDraft = null;
            renderOverlay();
          } else {
            addHarnessSegment(state.harnessDraft.a, hcId, state.harnessDraft.aTap, hcTap);
            state.harnessDraft = null;
            renderOverlay();
          }
        }
        state.harnessClickCandidate = null;
      }
if (d.type === 'hpinoff') {
        state.hPinoutOff = { x: state.drag.orig.x + (e.clientX - state.drag.start.x), y: state.drag.orig.y + (e.clientY - state.drag.start.y) };
        state.drag = null;
        renderOverlay();
        return;
      }
      if (d.type === 'hlen') {
        if (d.moved) { recordDrag(); state.drag = null; renderHarness(); }
        else { state.preDrag = null; state.drag = null; }
        return;
      }
      if (d.type === 'marquee') {
        var hx0 = Math.min(d.x0, d.x1), hx1 = Math.max(d.x0, d.x1), hy0 = Math.min(d.y0, d.y1), hy1 = Math.max(d.y0, d.y1);
        if (!e.shiftKey) state.sel = {};
        if (hx1 - hx0 > 4 || hy1 - hy0 > 4) {
          hNodes().forEach(function (n) {
            var nbox = hNodeSelBox(n);
            if (nbox.x0 < hx1 && nbox.x1 > hx0 && nbox.y0 < hy1 && nbox.y1 > hy0) state.sel[n.id] = true;
          });
          hSegments().forEach(function (s) {
            var ends = hSegEnds(s); if (!ends) return;
            var na = ends.a, nb = ends.b;
            if (segHitsRect(na.x, na.y, nb.x, nb.y, hx0, hy0, hx1, hy1)) state.sel[s.id] = true;
          });
        }
      }
      state.drag = null;
      if (d) { renderHarness(); renderInspector(); }
      return;
    }
    if (d.type === 'marquee') {
      var x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
      var marqueeMoved = (x1 - x0 > 4 || y1 - y0 > 4);
      if (!e.shiftKey) state.sel = {};
      if (marqueeMoved) {
        project.components.forEach(function (c) {
          var b = compSelBox(c);
          if (b.x0 < x1 && b.x1 > x0 && b.y0 < y1 && b.y1 > y0) state.sel[c.id] = true;
        });
        project.wires.forEach(function (w) {
          if (wireHitsRect(w, x0, y0, x1, y1)) state.sel[w.id] = true;
        });
      }
      state.drag = null;
      renderCanvas();
    } else if (d.type === 'illo') {
      if (d.moved) recordDrag();
      renderCanvas();
    } else if (d.type === 'comp' && d.moved) {
      recordDrag();
    } else if (d.type === 'comp' && d.lugWire && !d.lugMoved && state.mouseMode === 'wire') {
      var lwU = d.lugWire;
      state.preDrag = null;
      startWire(lwU.c, lwU.p);
    } else if (d.type === 'bend') {
      if (d.moved) recordDrag();
      renderCanvas();
    } else if (d.type === 'wire') {
      var dist = Math.abs(d.start.x - d.last.x) + Math.abs(d.start.y - d.last.y);
      if (dist >= 3) { d.moved = true; recordDrag(); }
      renderCanvas();
    } else if (d.type === 'pan') {
      boardEl.classList.remove('panning');
    }
    state.drag = null;
    renderInspector();
  });

  window.addEventListener('pointercancel', function (e) {
    if (touchPts[e.pointerId]) delete touchPts[e.pointerId];
    if (Object.keys(touchPts).length < 2) pinch = null;
    if (state.lugRot) { state.lugRot = null; state.preDrag = null; renderCanvas(); }
  });

boardEl.addEventListener('wheel', function (e) {
    e.preventDefault();
    var rect = boardEl.getBoundingClientRect();
    var sx = e.clientX - rect.left, sy = e.clientY - rect.top;
    zoomBy(e.deltaY > 0 ? 0.9 : 1.11, sx, sy);
  }, { passive: false });

  boardEl.addEventListener('dblclick', function (e) {
    if (state.viewMode === '3d') return;
    if (state.viewMode === 'schem') {
      var pnElD = e.target.closest ? e.target.closest('[data-pinname-edit]') : null;
      if (!pnElD && document.elementsFromPoint) {
        var elsD = document.elementsFromPoint(e.clientX, e.clientY);
        for (var di = 0; di < elsD.length; di++) {
          var candD = elsD[di].closest ? elsD[di].closest('[data-pinname-edit]') : null;
          if (candD) { pnElD = candD; break; }
        }
      }
      if (pnElD) { e.preventDefault(); e.stopPropagation(); openPinNameInlineEditor(pnElD); return; }
    }
    if (state.viewMode === 'harness') {
      var hlenD = e.target.closest ? e.target.closest('[data-hlen]') : null;
      if (hlenD) {
        e.preventDefault();
        if (Date.now() - (_hLenOpenedAt || 0) < 700) return;
        openHarnessLenEditor(hlenD.getAttribute('data-hlen'));
        return;
      }
      var hsegD = e.target.closest ? e.target.closest('[data-hseg]') : null;
      if (!hsegD) return;
      var hsegId = hsegD.getAttribute('data-hseg');
      var seg = null;
      for (var hi = 0; hi < project.harness.segments.length; hi++) {
        if (project.harness.segments[hi].id === hsegId) { seg = project.harness.segments[hi]; break; }
      }
      if (!seg) return;
      var rectH = boardEl.getBoundingClientRect();
      var wptH = toWorld(e.clientX - rectH.left, e.clientY - rectH.top);
      e.preventDefault();
      var hA0 = hNodeById(seg.a), hB0 = hNodeById(seg.b);
      var sA0 = hA0 && hB0 ? hNodeSegAnchor(hA0, seg.ta, hB0.x, hB0.y) : null;
      var sB0 = hA0 && hB0 ? hNodeSegAnchor(hB0, seg.tb, hA0.x, hA0.y) : null;
      state.hBendDraft = { segId: hsegId, x: round1(snap(wptH.x)), y: round1(snap(wptH.y)), a: sA0 ? { x: sA0.x, y: sA0.y } : null, b: sB0 ? { x: sB0.x, y: sB0.y } : null };
      state.harnessDraft = null;
      state.sel = {};
      renderHarness();
      renderOverlay();
      return;
    }
    if (state.viewMode === 'principal') {
      /* двойной клик по переходу — перейти на лист-адресат и подсветить парный переход */
      var pBrkDbl = e.target.closest ? e.target.closest('[data-pbrk]') : null;
      if (pBrkDbl) {
        e.preventDefault();
        principalNavigateBreak(pBrkDbl.getAttribute('data-pbrk'));
        return;
      }
      var pBendEl = e.target.closest ? e.target.closest('[data-plink-bend]') : null;
      if (pBendEl) {
        var pBLink = principalLinkById(project, pBendEl.getAttribute('data-plink-bend'));
        var pBIdx = parseInt(pBendEl.getAttribute('data-bend-idx'), 10) || 0;
        if (pBLink && Array.isArray(pBLink.bends) && pBLink.bends[pBIdx]) {
          e.preventDefault();
          pushHistory();
          pBLink.bends.splice(pBIdx, 1);
          if (!pBLink.bends.length) delete pBLink.bends;
          renderAll();
          pushHistoryAfter();
          scheduleAutosave();
          toast('Излом удалён', 'ok');
          return;
        }
      }
      var pEl = e.target.closest ? e.target.closest('[data-plink]') : null;
      if (!pEl) return;
      var pLink = principalLinkById(project, pEl.getAttribute('data-plink'));
      if (!pLink) return;
      e.preventDefault();
      var bWpt = fromEvent(e);
      startPrincipalBendDraft(pLink, bWpt);
      return;
    }
    if (Date.now() - (state.lastBendAdd || 0) < 600) return;
    var wEl = e.target.closest ? e.target.closest('[data-wire]') : null;
    if (!wEl && document.elementsFromPoint) {
      var els = document.elementsFromPoint(e.clientX, e.clientY);
      for (var i = 0; i < els.length; i++) {
        var g = els[i].closest ? els[i].closest('[data-wire]') : null;
        if (g) { wEl = g; break; }
      }
    }
    if (!wEl) return;
    e.preventDefault();
    var wid = wEl.getAttribute('data-wire');
    var w = wireById(wid);
    if (!w) return;
    var rect = boardEl.getBoundingClientRect();
    var wpt = toWorld(e.clientX - rect.left, e.clientY - rect.top);
if (startBendDraft(w, wpt)) renderAll();
  });

  function splitHarnessSegmentAt(segId, wx, wy) {
    var seg = null;
    for (var hi = 0; hi < project.harness.segments.length; hi++) {
      if (project.harness.segments[hi].id === segId) { seg = project.harness.segments[hi]; break; }
    }
    if (!seg) return false;
    var pxn = snap(wx), pyn = snap(wy);
    var knot = { id: uid('n'), x: pxn, y: pyn };
    project.harness.nodes.push(knot);
    var oldIdx = -1;
    for (var hi2 = 0; hi2 < project.harness.segments.length; hi2++) if (project.harness.segments[hi2].id === segId) { oldIdx = hi2; break; }
    if (oldIdx >= 0) project.harness.segments.splice(oldIdx, 1);
    var s1H = { id: uid('hs'), a: seg.a, b: knot.id };
    if (typeof seg.ta === 'number') s1H.ta = seg.ta;
    var s2H = { id: uid('hs'), a: knot.id, b: seg.b };
    if (typeof seg.tb === 'number') s2H.tb = seg.tb;
    /* точка излома не создаёт новый жгут: ручная длина и позиция подписи остаются у жгута */
    if (typeof seg.lenM === 'number') s1H.lenM = seg.lenM;
    if (typeof seg.lblT === 'number') { s1H.lblT = seg.lblT; s2H.lblT = seg.lblT; }
    if (seg.mat) { s1H.mat = seg.mat; s2H.mat = seg.mat; }
    project.harness.segments.push(s1H, s2H);
    harnessAutoOrient(null, false);
    state.sel = {};
    state.sel[knot.id] = true;
    state.preDrag = null;
    recordDrag();
    renderAll();
    toast('Точка излома добавлена', 'ok');
    return true;
  }
  function commitHBendDraft(pt) {
    if (!state.hBendDraft) return false;
    var segId = state.hBendDraft.segId;
    var px = pt ? pt.x : state.hBendDraft.x;
    var py = pt ? pt.y : state.hBendDraft.y;
    if (project.snap !== false) { px = snap(px); py = snap(py); }
    state.hBendDraft = null;
    pushHistory();
    return splitHarnessSegmentAt(segId, px, py);
  }
  function cancelHBendDraft() {
    if (!state.hBendDraft) return false;
    state.hBendDraft = null;
    renderOverlay();
    return true;
  }

  /* ===================== принципиальная схема: лист А4, блоки и связи ===================== */
  function principalRootForPage(page) {
    if (hostProject && hostProject.principal && Array.isArray(hostProject.principal.pages) && hostProject.principal.pages.indexOf(page) >= 0) return hostProject;
    return project;
  }
  function principalCompById(page, id) {
    if (!page || !Array.isArray(page.components)) return null;
    for (var i = 0; i < page.components.length; i++) if (page.components[i].id === id) return page.components[i];
    return null;
  }
  function principalLinkById(page, id) {
    if (!page || !Array.isArray(page.links)) return null;
    for (var i = 0; i < page.links.length; i++) if (page.links[i].id === id) return page.links[i];
    return null;
  }
  function principalCompW(c) {
    principalEnsureCompSize(c);
    return Math.max(P_BLOCK_MIN_W, c.bw);
  }
  function principalCompH(c) {
    principalEnsureCompSize(c);
    return Math.max(P_BLOCK_MIN_H, c.bh);
  }
  function principalPinoutDef(c) {
    var def = c && LIB[c.type];
    if (!def || !def.pins || !def.pins.length) return null;
    if (def.face || def.grid || def.custom) return def;
    return null;
  }
  function principalHasPinouts(page) {
    if (!page || !Array.isArray(page.components)) return false;
    for (var i = 0; i < page.components.length; i++) if (principalPinoutDef(page.components[i])) return true;
    return false;
  }
  var PRINCIPAL_LUG_TYPES = { lug_ring: 1, lug_fork: 1, lug_pin: 1, lug_tube: 1 };
  function principalIsGroundLug(c) {
    if (!c || !PRINCIPAL_LUG_TYPES[c.type]) return false;
    return /^gnd/i.test(String(c.name || '').trim()) || /^gnd/i.test(String(c.ref || '').trim());
  }
  function principalArea(page) {
    var zone = principalHasPinouts(page);
    return { x0: 40, y0: P_DRAW_TOP, x1: 1140, y1: zone ? P_PINOUT_TOP - 24 : 800 };
  }
  function principalRectOverlap(a, b, gap) {
    gap = gap || 0;
    return !(a.x + a.w + gap <= b.x || b.x + b.w + gap <= a.x || a.y + a.h + gap <= b.y || b.y + b.h + gap <= a.y);
  }
  function principalClampBlock(c, page) {
    if (!c) return;
    principalEnsureCompSize(c);
    var a = principalArea(page);
    var maxW = Math.max(P_BLOCK_MIN_W, snap(a.x1 - a.x0));
    var maxH = Math.max(P_BLOCK_MIN_H, snap(a.y1 - a.y0));
    c.bw = clamp(c.bw, P_BLOCK_MIN_W, maxW);
    c.bh = clamp(c.bh, P_BLOCK_MIN_H, maxH);
    c.x = clamp(snap(c.x), a.x0, a.x1 - c.bw);
    c.y = clamp(snap(c.y), a.y0, a.y1 - c.bh);
  }
  function principalFindSpot(page, w, h, skipId) {
    var a = principalArea(page);
    var existing = [];
    (page.components || []).forEach(function (c) {
      if (c.id === skipId) return;
      existing.push({ x: c.x, y: c.y, w: principalCompW(c), h: principalCompH(c) });
    });
    for (var y = a.y0; y <= a.y1 - h; y += 40) {
      for (var x = a.x0; x <= a.x1 - w; x += 40) {
        var r = { x: x, y: y, w: w, h: h };
        var bad = false;
        for (var i = 0; i < existing.length; i++) {
          if (principalRectOverlap(existing[i], r, 80)) { bad = true; break; }
        }
        if (!bad) return { x: x, y: y };
      }
    }
    var k = existing.length % 4;
    return { x: clamp(a.x0 + k * 40, a.x0, a.x1 - w), y: clamp(a.y0 + k * 40, a.y0, a.y1 - h) };
  }
  function principalAutoPlacePage(page) {
    if (!page) return;
    var placed = [];
    var a = principalArea(page);
    page.components.forEach(function (c) {
      principalEnsureCompSize(c);
      var w = principalCompW(c), h = principalCompH(c), spot = null;
      for (var y = a.y0; y <= a.y1 - h && !spot; y += 40) {
        for (var x = a.x0; x <= a.x1 - w; x += 40) {
          var r = { x: x, y: y, w: w, h: h };
          var bad = false;
          for (var i = 0; i < placed.length; i++) if (principalRectOverlap(placed[i], r, 80)) { bad = true; break; }
          if (!bad) { spot = r; break; }
        }
      }
      if (!spot) {
        var k = placed.length % 3;
        spot = { x: clamp(a.x0 + k * 80, a.x0, a.x1 - w), y: clamp(a.y0 + k * 60, a.y0, a.y1 - h) };
      }
      c.x = snap(spot.x); c.y = snap(spot.y);
      placed.push({ x: c.x, y: c.y, w: w, h: h });
    });
  }
  function principalPinoutParts(c) {
    var def = principalPinoutDef(c);
    if (!def) return null;
    if (def.face && def.grid) {
      var gm = compactGridMeta(def);
      return { vw: gm.w, vh: gm.h, inner: compactGridIllo(c, def, true, gm) };
    }
    if (def.face) {
      var sz = pinIlloSize(def);
      return { vw: sz.w, vh: sz.h, inner: compactFaceIllo(c, def, true, sz.w) };
    }
    return null;
  }
  function principalSheetSvg(page, forPrint) {
    var root = principalRootForPage(page) || {};
    var s = '<g class="p-sheet">';
    if (!forPrint) s += '<rect x="8" y="10" width="' + P_SHEET_W + '" height="' + P_SHEET_H + '" fill="#000" opacity=".42"/>';
    s += '<rect class="p-paper" x="0" y="0" width="' + P_SHEET_W + '" height="' + P_SHEET_H + '" fill="#ffffff" stroke="#101b26" stroke-width="2"/>';
    s += '<rect class="p-frame" x="' + P_FRAME + '" y="' + P_FRAME + '" width="' + (P_SHEET_W - 2 * P_FRAME) + '" height="' + (P_SHEET_H - 2 * P_FRAME) + '" fill="none" stroke="#263646" stroke-width="1.6"/>';
    s += '<line x1="' + P_FRAME + '" y1="' + P_HEADER_LINE + '" x2="' + (P_SHEET_W - P_FRAME) + '" y2="' + P_HEADER_LINE + '" stroke="#263646" stroke-width="1.2"/>';
    s += '<text x="28" y="39" fill="#142536" font-size="15" font-weight="700" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc('Лист «' + (page.name || '') + '» · Принципиальная схема') + '</text>';
    var meta = (root.title ? root.title + ' · ' : '') + 'A4 297×210 мм';
    s += '<text x="' + (P_SHEET_W - 28) + '" y="38" text-anchor="end" fill="#53667a" font-size="11" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(meta) + '</text>';
    return s + '</g>';
  }
  function principalPinoutZoneSvg(page, forPrint) {
    var comps = (page.components || []).filter(function (c) { return !!principalPinoutDef(c); });
    if (!comps.length) return '';
    var s = '<g class="p-pinout-zone">';
    s += '<line x1="' + P_FRAME + '" y1="' + P_PINOUT_TOP + '" x2="' + (P_SHEET_W - P_FRAME) + '" y2="' + P_PINOUT_TOP + '" stroke="#263646" stroke-width="1.4"/>';
    s += '<text x="28" y="' + (P_PINOUT_TOP + 19) + '" fill="#263646" font-size="11" font-weight="700" letter-spacing=".04em" font-family="Segoe UI,Inter,system-ui,sans-serif">РАСПИНОВКИ РАЗЪЁМОВ НА ЛИСТЕ</text>';
    var n = comps.length, x0 = 28, x1 = P_SHEET_W - 28, gap = 12;
    var cw = Math.floor((x1 - x0 - gap * (n - 1)) / n);
    cw = Math.min(430, Math.max(80, cw));
    var ch = 148, cy = P_PINOUT_TOP + 26;
    comps.forEach(function (c, i) {
      var parts = principalPinoutParts(c);
      if (!parts) return;
      var x = x0 + i * (cw + gap);
      if (x + cw > x1) return;
      var def = LIB[c.type];
      s += '<g class="p-pinout-cell" data-pinout-comp="' + c.id + '">';
      s += '<rect x="' + x + '" y="' + cy + '" width="' + cw + '" height="' + ch + '" rx="4" fill="#ffffff" stroke="#b9c6d2" stroke-width="1"/>';
      s += '<text x="' + (x + 8) + '" y="' + (cy + 16) + '" fill="#172635" font-size="11" font-weight="700" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(((c.ref || '') + ' · ' + (c.name || def.name)).trim()) + '</text>';
      s += '<svg x="' + round1(x + 8) + '" y="' + round1(cy + 22) + '" width="' + round1(cw - 16) + '" height="' + (ch - 28) + '" viewBox="0 0 ' + round1(parts.vw) + ' ' + round1(parts.vh) + '" preserveAspectRatio="xMidYMid meet">' + parts.inner + '</svg>';
      s += '</g>';
    });
    return s + '</g>';
  }
  function principalPinInfo(c, pid) {
    var nm = '';
    try { nm = pinDisplayName(c, pid) || ''; } catch (e) { nm = ''; }
    return { id: String(pid), name: nm, full: String(pid) + (nm ? ' — ' + nm : '') };
  }
  /* ===== межлистовые переходы (стрелка-кружок с буквой на границе листа) ===== */
  var P_BREAK_MARGIN = 30;
  var P_BREAK_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  function principalBreakById(page, id) {
    if (!page || !Array.isArray(page.breaks)) return null;
    for (var i = 0; i < page.breaks.length; i++) if (page.breaks[i].id === id) return page.breaks[i];
    return null;
  }
  function principalBreakByWire(page, wireId) {
    if (!page || !Array.isArray(page.breaks) || !wireId) return null;
    for (var i = 0; i < page.breaks.length; i++) if (page.breaks[i].wireId === wireId) return page.breaks[i];
    return null;
  }
  function principalBreakCodesOnPage(page) {
    var codes = {};
    (page.breaks || []).forEach(function (b) { if (b && b.code) codes[b.code] = true; });
    (page.links || []).forEach(function (l) {
      if (l && l.a && l.a.brk) { var bb = principalBreakById(page, l.a.brk); if (bb && bb.code) codes[bb.code] = true; }
      if (l && l.b && l.b.brk) { var bb2 = principalBreakById(page, l.b.brk); if (bb2 && bb2.code) codes[bb2.code] = true; }
    });
    return codes;
  }
  function principalBreakNextCode(page) {
    var used = principalBreakCodesOnPage(page);
    for (var i = 0; i < 40; i++) {
      var c = P_BREAK_LETTERS.charAt(Math.floor(Math.random() * P_BREAK_LETTERS.length));
      if (!used[c]) return c;
    }
    return 'A';
  }
  function principalSpliceById(page, id) {
    if (!page || !Array.isArray(page.splices) || !id) return null;
    for (var i = 0; i < page.splices.length; i++) if (page.splices[i] && page.splices[i].id === id) return page.splices[i];
    return null;
  }
  function principalUsedWiresAll(root) {
    var used = {};
    ((root && root.principal && root.principal.pages) || []).forEach(function (pg) {
      (pg.links || []).forEach(function (l) { if (l && l.wireId) used[l.wireId] = true; });
    });
    return used;
  }
  function principalNearestOnPolylineU(pts, p) {
    var near = nearestOnPolyline(pts, p);
    if (!near) return null;
    var total = 0, acc = 0, segLens = [];
    for (var i = 0; i < pts.length - 1; i++) {
      var l = Math.sqrt(Math.pow(pts[i + 1].x - pts[i].x, 2) + Math.pow(pts[i + 1].y - pts[i].y, 2));
      segLens.push(l); total += l;
    }
    for (var j = 0; j < near.seg; j++) acc += segLens[j];
    var a = pts[near.seg], b = pts[near.seg + 1], sl = segLens[near.seg] || 0;
    var f = sl > 0 ? ((near.pt.x - a.x) * (b.x - a.x) + (near.pt.y - a.y) * (b.y - a.y)) / (sl * sl) : 0;
    f = clamp(f, 0, 1);
    return { pt: near.pt, seg: near.seg, u: total > 0 ? clamp((acc + f * sl) / total, 0, 1) : 0 };
  }
  function principalLinkPointAtU(pts, u) {
    if (!pts || !pts.length) return null;
    if (pts.length === 1) return { x: pts[0].x, y: pts[0].y };
    var lens = [], total = 0;
    for (var i = 0; i < pts.length - 1; i++) {
      var l = Math.sqrt(Math.pow(pts[i + 1].x - pts[i].x, 2) + Math.pow(pts[i + 1].y - pts[i].y, 2));
      lens.push(l); total += l;
    }
    var target = clamp(Number(u) || 0, 0, 1) * total, acc = 0;
    for (var j = 0; j < lens.length; j++) {
      if (acc + lens[j] >= target || j === lens.length - 1) {
        var f = lens[j] > 0 ? clamp((target - acc) / lens[j], 0, 1) : 0;
        return { x: pts[j].x + (pts[j + 1].x - pts[j].x) * f, y: pts[j].y + (pts[j + 1].y - pts[j].y) * f };
      }
      acc += lens[j];
    }
    var last = pts[pts.length - 1];
    return { x: last.x, y: last.y };
  }
  function principalRefreshSplices(page) {
    if (!page || !Array.isArray(page.splices)) return;
    page.splices.forEach(function (sp) {
      if (!sp) return;
      var host = principalLinkById(page, sp.linkId);
      if (!host) return;
      var raw = principalLinkPolyline(page, host);
      if (!raw || raw.length < 2) return;
      var pt = principalLinkPointAtU(raw, sp.u);
      if (pt) { sp.x = round1(pt.x); sp.y = round1(pt.y); }
    });
  }
  function principalSpliceWireFor(page, comp, hostLink) {
    var root = principalRootForPage(page);
    if (!root || !comp || !comp.fromId) return null;
    var ida = comp.fromId;
    var used = principalUsedWiresAll(root);
    var wires = root.wires || [];
    var hostWireId = hostLink ? hostLink.wireId : null;
    var fallback = null;
    for (var i = 0; i < wires.length; i++) {
      var w = wires[i];
      if (!w || !w.id || used[w.id] || !w.a || !w.b) continue;
      var aOn = w.a.c === ida, bOn = w.b.c === ida;
      if (!aOn && !bOn) continue;
      var other = aOn ? w.b : w.a;
      if (!other || !other.w) continue;
      if (!fallback) fallback = w;
      if (hostWireId && other.w === hostWireId) return w;
    }
    return fallback;
  }
  function principalFindLinkNear(wx, wy, maxDist) {
    var best = null, bd = maxDist || 20;
    (project.links || []).forEach(function (l) {
      if (!l) return;
      var raw = principalLinkPolyline(project, l);
      if (!raw || raw.length < 2) return;
      var nu = principalNearestOnPolylineU(raw, { x: wx, y: wy });
      if (!nu) return;
      var d = Math.sqrt(Math.pow(nu.pt.x - wx, 2) + Math.pow(nu.pt.y - wy, 2));
      if (d < bd) { bd = d; best = { id: l.id, x: round1(nu.pt.x), y: round1(nu.pt.y), u: nu.u }; }
    });
    return best;
  }
  function principalRoot() { return hostProject || principalRootForPage(project) || project; }
  function principalJunctionById(jid) {
    var root = principalRoot();
    if (!root || !root.principal || !Array.isArray(root.principal.junctions)) return null;
    for (var i = 0; i < root.principal.junctions.length; i++) if (root.principal.junctions[i].id === jid) return root.principal.junctions[i];
    return null;
  }
  function principalJunctionByWire(wireId) {
    var root = principalRoot();
    if (!root || !root.principal || !Array.isArray(root.principal.junctions) || !wireId) return null;
    for (var i = 0; i < root.principal.junctions.length; i++) if (root.principal.junctions[i].wireId === wireId) return root.principal.junctions[i];
    return null;
  }
  function principalJunctionCounts(jid) {
    var j = principalJunctionById(jid);
    if (!j) return { ins: 0, outs: 0 };
    var root = principalRoot();
    var ins = 0, outs = 0;
    (root.principal.pages || []).forEach(function (pg) {
      (pg.breaks || []).forEach(function (b) {
        if (b && b.junctionId === jid) { if (b.dir === 'out') outs++; else if (b.dir === 'in') ins++; else ins++; }
      });
    });
    return { ins: ins, outs: outs };
  }
  function principalFreeJunctions() {
    var root = principalRoot();
    if (!root || !root.principal) return [];
    var out = [];
    (root.principal.junctions || []).forEach(function (j) {
      var cnt = principalJunctionCounts(j.id);
      if (cnt.outs < cnt.ins) out.push({ junct: j, free: cnt.ins - cnt.outs });
    });
    return out;
  }
  function principalJunctionUsedOnPage(jid, page) {
    if (!page) return false;
    return (page.breaks || []).some(function (b) { return b && b.junctionId === jid; });
  }
  function principalNewJunction(wireId) {
    var root = principalRoot();
    if (!root) return null;
    if (!root.principal) root.principal = { activeId: null, pages: [] };
    if (!Array.isArray(root.principal.junctions)) root.principal.junctions = [];
    var used = {};
    root.principal.junctions.forEach(function (j) { if (j && j.code) used[j.code] = true; });
    var code = null;
    for (var i = 0; i < 40; i++) {
      var c = P_BREAK_LETTERS.charAt(Math.floor(Math.random() * P_BREAK_LETTERS.length));
      if (!used[c]) { code = c; break; }
    }
    if (!code) code = 'A';
    var j = { id: uid('jn'), code: code, wireId: wireId || null };
    root.principal.junctions.push(j);
    return j;
  }
  var P_BREAK_R = 13;
  var _pBrkLastClick = null;
  function principalBreakVisual(brk) {
    if (!brk) return null;
    var y = clamp(brk.y == null ? P_DRAW_TOP + 60 : brk.y, P_DRAW_TOP, P_SHEET_H - P_FRAME - 30);
    var r = P_BREAK_R;
    var arrowLen = 14;
    var cxIn = P_FRAME + 3 + r + arrowLen;
    var cxR = P_SHEET_W - P_FRAME - 3 - r - arrowLen;
    var cx = brk.side === 'R' ? cxR : cxIn;
    return {
      cx: round1(cx), cy: round1(y),
      edgeX: brk.side === 'R' ? (P_SHEET_W - P_FRAME) : P_FRAME,
      dir: brk.side === 'R' ? 1 : -1
    };
  }
  function principalBreakPoint(brk) {
    var v = principalBreakVisual(brk);
    if (!v) return null;
    return { x: v.cx, y: v.cy, nx: -v.dir, ny: 0 };
  }
  function principalAddBreak(page, side, wy, wireId, dir, jid) {
    if (!page) return null;
    if (!Array.isArray(page.breaks)) page.breaks = [];
    var junct = jid ? principalJunctionById(jid) : (wireId ? principalJunctionByWire(wireId) : null);
    if (!junct) junct = principalNewJunction(wireId);
    if (!junct) return null;
    var existing = null;
    for (var i = 0; i < page.breaks.length; i++) {
      if (page.breaks[i].junctionId === junct.id && page.breaks[i].pageSideId === (page.id + '|' + side + '|' + (dir || 'in'))) { existing = page.breaks[i]; break; }
    }
    var usedCodes = {};
    page.breaks.forEach(function (b) { if (b && b.code) usedCodes[b.code] = true; });
    var code = junct.code;
    if (usedCodes[code] && !(existing && existing.code === code)) code = principalBreakNextCode(page);
    var brk = {
      id: existing ? existing.id : uid('bk'),
      junctionId: junct.id,
      code: code,
      side: (side === 'R' ? 'R' : 'L'),
      y: round1(wy),
      wireId: wireId || junct.wireId || null,
      dir: (dir === 'out' ? 'out' : 'in'),
      pageSideId: page.id + '|' + side + '|' + (dir || 'in')
    };
    if (existing) {
      existing.side = brk.side; existing.y = brk.y; existing.wireId = brk.wireId; existing.dir = brk.dir;
    } else {
      page.breaks.push(brk);
    }
    return brk;
  }
  function principalBreakSvg(page, brk, inPrint) {
    if (!brk) return '';
    var bpt = principalBreakPoint(brk);
    if (!bpt) return '';
    var col = '#b34700';
    var sel = !inPrint && state.sel && state.sel['bk:' + brk.id];
    var vis = principalBreakVisual(brk);
    if (!vis) return '';
    var dir = vis.dir;
    var out = brk.dir === 'out';
    var cx = vis.cx, midY = vis.cy;
    var r = P_BREAK_R;
    var startX = cx + dir * r;
    var headX = vis.edgeX - dir * 1;
    var junct = principalJunctionById(brk.junctionId);
    var cnts = brk.junctionId ? principalJunctionCounts(brk.junctionId) : { ins: 0, outs: 0 };
    var pairInfo = '';
    var targetNos = [];
    if (junct) {
      var root = principalRoot();
      var where = [];
      var prBk = root ? ensurePrincipal(root) : null;
      var pagesList = (prBk && prBk.pages) || [];
      pagesList.forEach(function (pg, pidx) {
        (pg.breaks || []).forEach(function (b) {
          if (b && b.id !== brk.id && b.junctionId === junct.id) {
            where.push((pg.name || 'лист') + (b.dir === 'out' ? ' →' : ' ←'));
            var no = pidx + 1;
            if (targetNos.indexOf(no) < 0) targetNos.push(no);
          }
        });
      });
      pairInfo = where.length ? ' · ответ: ' + where.join(', ') : '';
    }
    var s = '<g class="p-break' + (sel ? ' selected' : '') + '" data-pbrk="' + brk.id + '" data-pbrk-junction="' + esc(brk.junctionId || '') + '" data-pbrk-side="' + brk.side + '" data-pbrk-code="' + brk.code + '" data-pbrk-dir="' + (out ? 'out' : 'in') + '" data-pbrk-target="' + esc(targetNos.join(',')) + '">';
    s += '<title>' + esc('Переход «' + brk.code + '» — ' + (out ? 'выход провода' : 'вход провода') + (brk.wireId ? '' : ' (без провода)') + pairInfo) + '</title>';
    s += '<line x1="' + round1(startX) + '" y1="' + midY + '" x2="' + round1(headX) + '" y2="' + midY + '" stroke="' + col + '" stroke-width="2.2"/>';
    s += '<path d="M ' + round1(headX) + ' ' + midY + ' L ' + round1(headX - dir * 8) + ' ' + (midY - 5.5) + ' L ' + round1(headX - dir * 8) + ' ' + (midY + 5.5) + ' Z" fill="' + col + '"/>';
    s += '<circle cx="' + cx + '" cy="' + midY + '" r="' + r + '" fill="#ffffff" stroke="' + col + '" stroke-width="2.4"/>';
    s += '<text x="' + cx + '" y="' + (midY + 4.8) + '" text-anchor="middle" fill="' + col + '" font-size="12.5" font-weight="800" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(brk.code) + '</text>';
    if (targetNos.length) s += '<text class="p-break-target" x="' + cx + '" y="' + (midY - 18) + '" text-anchor="middle" fill="#8a4a00" font-size="9.5" font-weight="700" font-family="Segoe UI,Inter,system-ui,sans-serif">→ ' + esc(targetNos.join(', ')) + '</text>';
    if (out && !inPrint) s += '<text x="' + round1(cx - dir * 28) + '" y="' + (midY - 18) + '" text-anchor="middle" fill="#8a6d2f" font-size="9" font-weight="700" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(cnts.ins + '→' + cnts.outs) + '</text>';
    if (!inPrint) s += '<circle class="p-break-hit" cx="' + cx + '" cy="' + midY + '" r="23" fill="transparent"/>';
    return s + '</g>';
  }
  function principalBreaksSvg(page, inPrint) {
    if (!page || !Array.isArray(page.breaks)) return '';
    var out = '';
    page.breaks.forEach(function (b) { out += principalBreakSvg(page, b, inPrint); });
    return out;
  }
  function principalLinkEndpoint(page, ep, extraSplices) {
    if (!ep) return null;
    if (ep.free) {
      var fx = Number(ep.free.x), fy = Number(ep.free.y);
      if (!isFinite(fx) || !isFinite(fy)) return null;
      return {
        x: fx, y: fy,
        nx: (typeof ep.nx === 'number' ? ep.nx : -1),
        ny: (typeof ep.ny === 'number' ? ep.ny : 0),
        isFree: true, free: ep.free, note: ep.note || ''
      };
    }
    if (ep.brk) {
      var brk = principalBreakById(page, ep.brk);
      if (!brk) return null;
      var bpt = principalBreakPoint(brk);
      return { x: bpt.x, y: bpt.y, nx: bpt.nx, ny: bpt.ny, isBreak: true, brk: brk };
    }
    if (ep.sp) {
      var sp = principalSpliceById(page, ep.sp) || (extraSplices && extraSplices[ep.sp]);
      if (!sp) return null;
      return { x: sp.x, y: sp.y, nx: (typeof ep.nx === 'number' ? ep.nx : 0), ny: (typeof ep.ny === 'number' ? ep.ny : -1), isSplice: true, splice: sp };
    }
    var c = principalCompById(page, ep.c);
    if (!c) return null;
    return principalEdgeAnchor(c, ep.edge, ep.t);
  }
  function principalMainWiresBetween(page, cA, cB) {
    var root = principalRootForPage(page);
    var ida = cA && cA.fromId, idb = cB && cB.fromId;
    if (!root || !Array.isArray(root.wires) || !ida || !idb) return [];
    return root.wires.filter(function (w) {
      if (!w || !w.a || !w.b || !w.a.c || !w.a.p || !w.b.c || !w.b.p) return false;
      return (w.a.c === ida && w.b.c === idb) || (w.a.c === idb && w.b.c === ida);
    });
  }
  function principalLinkBinding(page, link) {
    if (!link) return null;
    var ca = link.a.c ? principalCompById(page, link.a.c) : null;
    var cb = link.b.c ? principalCompById(page, link.b.c) : null;
    var root = principalRootForPage(page);
    var wire = null;
    ((root && root.wires) || []).forEach(function (w) { if (w && w.id === link.wireId) wire = w; });
    if (!wire) return null;
    if (ca && cb) {
      var ida = ca.fromId, idb = cb.fromId;
      if (!ida || !idb) return { wire: wire, pinA: null, pinB: null };
      var pinA = null, pinB = null;
      if (wire.a && wire.b && wire.a.c === ida && wire.b.c === idb) { pinA = wire.a.p; pinB = wire.b.p; }
      else if (wire.a && wire.b && wire.a.c === idb && wire.b.c === ida) { pinA = wire.b.p; pinB = wire.a.p; }
      else return { wire: wire, pinA: null, pinB: null };
      return { wire: wire, pinA: principalPinInfo(ca, pinA), pinB: principalPinInfo(cb, pinB) };
    }
    var comp = ca || cb;
    var sideIsA = !!ca;
    if (!comp) return { wire: wire, pinA: null, pinB: null };
    var ida2 = comp.fromId;
    if (!ida2 || !wire.a || !wire.b) return { wire: wire, pinA: null, pinB: null };
    var pinSide = null;
    if (wire.a.c === ida2) pinSide = sideIsA ? wire.a.p : wire.b.p;
    else if (wire.b.c === ida2) pinSide = sideIsA ? wire.b.p : wire.a.p;
    else return { wire: wire, pinA: null, pinB: null };
    var pinInfo = principalPinInfo(comp, pinSide);
    return { wire: wire, pinA: sideIsA ? pinInfo : null, pinB: sideIsA ? null : pinInfo };
  }
  var PRINCIPAL_COLOR_CODES = {
    '#c62828': 'R', '#d32f2f': 'R', '#e53935': 'R',
    '#171717': 'B', '#1c1f24': 'B',
    '#e8b400': 'Y', '#f9a825': 'Y', '#ffb300': 'Y',
    '#2e7d32': 'G',
    '#e9e9e9': 'W', '#e6e6e6': 'W', '#ffffff': 'W',
    '#6d4c41': 'Br', '#795548': 'Br',
    '#2f6fb0': 'Sb', '#1565c0': 'L', '#3b82f6': 'L',
    '#ef6c00': 'Or',
    '#e05a8a': 'P', '#d81b60': 'P',
    '#8d8d8d': 'Gr', '#9e9e9e': 'Gr',
    '#6a1b9a': 'V',
    '#9ccc65': 'Lg'
  };
  var PRINCIPAL_COLOR_NAME_CODES = {
    'белый': 'W', 'голубой': 'Sb', 'синий': 'L', 'желтый': 'Y', 'жёлтый': 'Y',
    'зеленый': 'G', 'зелёный': 'G', 'коричневый': 'Br', 'красный': 'R',
    'оранжевый': 'Or', 'розовый': 'P', 'серый': 'Gr', 'фиолетовый': 'V',
    'черный': 'B', 'чёрный': 'B', 'салатовый': 'Lg', 'светло-зеленый': 'Lg', 'светло-зелёный': 'Lg'
  };
  function principalColorCode(color, nameHint) {
    var hex = String(color || '').trim().toLowerCase();
    if (PRINCIPAL_COLOR_CODES[hex]) return PRINCIPAL_COLOR_CODES[hex];
    var nm = String(nameHint || '').trim().toLowerCase();
    if (PRINCIPAL_COLOR_NAME_CODES[nm]) return PRINCIPAL_COLOR_NAME_CODES[nm];
    return '';
  }
  function principalWireColorCode(w) {
    if (!w) return '';
    var hint = '';
    try { hint = baseNameOf(w.color) || ''; } catch (e) { hint = ''; }
    var c1 = principalColorCode(w.color, hint);
    if (!c1 && w.colorName) {
      var parts = String(w.colorName).toLowerCase().split('-');
      c1 = principalColorCode(null, parts[0]) || '';
    }
    var c2 = '';
    if (w.color2) {
      var hint2 = '';
      try { hint2 = baseNameOf(w.color2) || ''; } catch (e) { hint2 = ''; }
      c2 = principalColorCode(w.color2, hint2);
      if (!c2 && w.colorName) {
        var p2 = String(w.colorName).toLowerCase().split('-');
        if (p2.length > 1) c2 = principalColorCode(null, p2[1]) || '';
      }
    }
    if (!c1) return '';
    return c1 + c2;
  }
  function principalColorPrefersDarkText(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return false;
    var n = parseInt(m[1], 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
    function lin(v) { return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    var lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    var cw = 1.05 / (lum + 0.05), cd = (lum + 0.05) / (0.012 + 0.05);
    return cd > cw;
  }
  function principalColorTagWidth(code) {
    return Math.max(18, String(code || '').length * 5.5 + 9);
  }
  function principalColorTagSvg(cx, cy, wire, code, uidKey, isSelected) {
    if (!wire || !code) return '';
    var col = wire.color || '#8b98a6', col2 = wire.color2 || null;
    var tw = principalColorTagWidth(code), th = 14, rx = th / 2;
    var x = round1(cx - tw / 2), y = round1(cy - th / 2);
    var txtCol = principalColorPrefersDarkText(col) ? '#10202d' : '#ffffff';
    var s = '<g class="p-color-tag' + (isSelected ? ' selected' : '') + '"><title>' + esc((wire.colorName || '') + (code ? ' (' + code + ')' : '')) + '</title>';
    if (col2) {
      var cid = 'pc-' + String(uidKey || 'tag').replace(/[^a-zA-Z0-9_-]/g, '');
      s += '<defs><clipPath id="' + cid + '"><rect x="' + x + '" y="' + y + '" width="' + round1(tw) + '" height="' + th + '" rx="' + rx + '"/></clipPath></defs>';
      s += '<rect x="' + x + '" y="' + y + '" width="' + round1(tw) + '" height="' + th + '" rx="' + rx + '" fill="' + esc(col) + '"/>';
      s += '<rect x="' + x + '" y="' + round1(y + th - 4.5) + '" width="' + round1(tw) + '" height="4.5" fill="' + esc(col2) + '" clip-path="url(#' + cid + ')"/>';
    } else {
      s += '<rect x="' + x + '" y="' + y + '" width="' + round1(tw) + '" height="' + th + '" rx="' + rx + '" fill="' + esc(col) + '"/>';
    }
    s += '<rect x="' + x + '" y="' + y + '" width="' + round1(tw) + '" height="' + th + '" rx="' + rx + '" fill="none" stroke="#1b2b3a" stroke-width="' + (isSelected ? 1.6 : 0.8) + '"/>';
    s += '<text x="' + round1(cx) + '" y="' + round1(cy + 3.1 - (col2 ? 1.3 : 0)) + '" text-anchor="middle" fill="' + txtCol + '" font-size="9" font-weight="800" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(code) + '</text></g>';
    return s;
  }
  function principalUsedWires(page, excludeLinkId) {
    var used = {};
    (page.links || []).forEach(function (l) {
      if (!l || l.id === excludeLinkId) return;
      if (l.wireId) used[l.wireId] = true;
    });
    return used;
  }
  function principalAutoWireFor(page, cA, cB, excludeLinkId) {
    var ws = principalMainWiresBetween(page, cA, cB);
    if (!ws.length) return null;
    var used = principalUsedWires(page, excludeLinkId);
    for (var i = 0; i < ws.length; i++) if (!used[ws[i].id]) return ws[i];
    return null;
  }
  function principalEdgeAnchor(c, edge, t) {
    var w = principalCompW(c), h = principalCompH(c), tt = clamp(t == null ? 0.5 : t, 0.05, 0.95);
    if (principalIsGroundLug(c)) return { x: round1(c.x + w / 2), y: c.y, nx: 0, ny: -1 };
    if (edge === 'L') return { x: c.x, y: round1(c.y + tt * h), nx: -1, ny: 0 };
    if (edge === 'R') return { x: c.x + w, y: round1(c.y + tt * h), nx: 1, ny: 0 };
    if (edge === 'T') return { x: round1(c.x + tt * w), y: c.y, nx: 0, ny: -1 };
    return { x: round1(c.x + tt * w), y: c.y + h, nx: 0, ny: 1 };
  }
  function principalEdgeAnchorLocal(w, h, edge, t) {
    var tt = clamp(t == null ? 0.5 : t, 0.05, 0.95);
    if (edge === 'L') return { x: 0, y: round1(tt * h) };
    if (edge === 'R') return { x: w, y: round1(tt * h) };
    if (edge === 'T') return { x: round1(tt * w), y: 0 };
    return { x: round1(tt * w), y: h };
  }
  function principalLinkPoints(a, b, offset, bends) {
    var stub = 30, breakStub = 54, off = Number(offset) || 0;
    var stubA = a.isBreak ? breakStub : stub;
    var stubB = b.isBreak ? breakStub : stub;
    var p1 = { x: a.x + a.nx * stubA, y: a.y + a.ny * stubA };
    var p2 = { x: b.x + b.nx * stubB, y: b.y + b.ny * stubB };
    var pts;
    if (Array.isArray(bends) && bends.length) {
      pts = [{ x: a.x, y: a.y }, p1];
      for (var bi = 0; bi < bends.length; bi++) {
        var bb = bends[bi];
        if (bb && typeof bb.x === 'number' && typeof bb.y === 'number') pts.push({ x: bb.x, y: bb.y });
      }
      pts.push(p2, { x: b.x, y: b.y });
      return simplify(pts);
    }
    pts = [{ x: a.x, y: a.y }, p1];
    var ha = Math.abs(a.nx) > 0.5, hb = Math.abs(b.nx) > 0.5;
    if (ha && hb) {
      var mx = (p1.x + p2.x) / 2 + off;
      pts.push({ x: mx, y: p1.y }, { x: mx, y: p2.y });
    } else if (!ha && !hb) {
      var my = (p1.y + p2.y) / 2 + off;
      pts.push({ x: p1.x, y: my }, { x: p2.x, y: my });
    } else if (ha) {
      var mx2 = p2.x + off;
      pts.push({ x: mx2, y: p1.y }, { x: mx2, y: p2.y });
    } else {
      var my2 = p2.y + off;
      pts.push({ x: p1.x, y: my2 }, { x: p2.x, y: my2 });
    }
    pts.push(p2, { x: b.x, y: b.y });
    return simplify(pts);
  }
  function principalLinkPolyline(page, l, extraSplices) {
    var a = principalLinkEndpoint(page, l.a, extraSplices), b = principalLinkEndpoint(page, l.b, extraSplices);
    if (!a || !b) return [];
    return principalLinkPoints(a, b, l.offset, l.bends);
  }
  function principalNearestEdgePoint(c, wx, wy) {
    var w = principalCompW(c), h = principalCompH(c);
    var x0 = c.x, y0 = c.y, x1 = x0 + w, y1 = y0 + h;
    var cy = clamp(wy, y0, y1), cx = clamp(wx, x0, x1);
    var cand = [
      { edge: 'L', t: h ? (cy - y0) / h : 0.5, dist: Math.hypot(wx - x0, wy - cy) },
      { edge: 'R', t: h ? (cy - y0) / h : 0.5, dist: Math.hypot(wx - x1, wy - cy) },
      { edge: 'T', t: w ? (cx - x0) / w : 0.5, dist: Math.hypot(wx - cx, wy - y0) },
      { edge: 'B', t: w ? (cx - x0) / w : 0.5, dist: Math.hypot(wx - cx, wy - y1) }
    ];
    cand.sort(function (p, q) { return p.dist - q.dist; });
    return cand[0];
  }
  function startPrincipalBendDraft(l, wpt) {
    if (!l) return false;
    var raw = principalLinkPolyline(project, l);
    if (!raw.length) return false;
    var near = nearestOnPolyline(raw, wpt);
    if (!near) return false;
    var bends = Array.isArray(l.bends) ? l.bends : [];
    var idx = !bends.length ? 0 : (near.seg <= 1 ? 0 : Math.min(bends.length, near.seg - 1));
    var bx = wpt.x, by = wpt.y;
    if (project.snap !== false) { bx = snap(bx); by = snap(by); }
    state.principalBendDraft = { linkId: l.id, x: round1(bx), y: round1(by), idx: idx };
    state.sel = {};
    state.sel[l.id] = true;
    state.principalDraft = null;
    state.principalHoverEdge = null;
    state.principalBreakHover = null;
    renderPrincipal();
    renderInspector();
    return true;
  }
  function commitPrincipalBendDraft() {
    var bd = state.principalBendDraft;
    if (!bd) return false;
    state.principalBendDraft = null;
    var l = principalLinkById(project, bd.linkId);
    if (!l) { renderPrincipal(); return false; }
    pushHistory();
    if (!Array.isArray(l.bends)) l.bends = [];
    var idx = Math.max(0, Math.min(l.bends.length, bd.idx || 0));
    l.bends.splice(idx, 0, { x: round1(bd.x), y: round1(bd.y) });
    state.sel = {};
    state.sel[l.id] = true;
    renderAll();
    pushHistoryAfter();
    scheduleAutosave();
    toast('Излом добавлен', 'ok');
    return true;
  }
  function cancelPrincipalBendDraft() {
    if (!state.principalBendDraft) return;
    state.principalBendDraft = null;
    renderPrincipal();
  }
  function principalPolylineMid(pts) {
    if (!pts || !pts.length) return { x: 0, y: 0 };
    var total = 0;
    for (var i = 0; i < pts.length - 1; i++) total += Math.sqrt(Math.pow(pts[i + 1].x - pts[i].x, 2) + Math.pow(pts[i + 1].y - pts[i].y, 2));
    var half = total / 2, acc = 0;
    for (var j = 0; j < pts.length - 1; j++) {
      var dx = pts[j + 1].x - pts[j].x, dy = pts[j + 1].y - pts[j].y;
      var len = Math.sqrt(dx * dx + dy * dy);
      if (acc + len >= half && len > 0) {
        var f = (half - acc) / len;
        return { x: pts[j].x + dx * f, y: pts[j].y + dy * f };
      }
      acc += len;
    }
    return pts[pts.length - 1];
  }
  function principalPinTagSvgLocal(w, h, edge, t, pinInfo, color, isSelected, laidOut, linkId, sideFlag) {
    var a = principalEdgeAnchorLocal(w, h, edge, t);
    var label = pinInfo ? pinInfo.id : '?';
    var tw = Math.max(26, label.length * 7 + 12), th = 17;
    var inset = 2;
    var tx, ty;
    if (laidOut) {
      tx = laidOut.x; ty = laidOut.y;
    } else if (edge === 'L') { tx = inset; ty = a.y - th / 2; }
    else if (edge === 'R') { tx = w - inset - tw; ty = a.y - th / 2; }
    else if (edge === 'T') { tx = a.x - tw / 2; ty = inset; }
    else { tx = a.x - tw / 2; ty = h - inset - th; }
    tx = clamp(tx, inset, Math.max(inset, w - tw - inset));
    ty = clamp(ty, inset, Math.max(inset, h - th - inset));
    var fullTitle = pinInfo ? pinInfo.full : 'Провод не найден в основной схеме';
    var tagAttrs = linkId ? ' data-ptag="' + esc(linkId) + '" data-ptag-side="' + (sideFlag || 'a') + '" data-ptag-edge="' + esc(edge) + '"' : '';
    return '<g class="p-pin-tag"' + tagAttrs + '><title>' + esc(fullTitle) + '</title>' +
      '<rect x="' + round1(tx) + '" y="' + round1(ty) + '" width="' + round1(tw) + '" height="' + th + '" rx="4" fill="#ffffff" stroke="' + esc(color) + '" stroke-width="' + (isSelected ? 2.2 : 1.3) + '"/>' +
      '<text x="' + round1(tx + tw / 2) + '" y="' + round1(ty + 12.2) + '" text-anchor="middle" fill="#16283a" font-size="10.5" font-weight="700" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(label) + '</text></g>';
  }
  function principalTagLayout(page, c, w, h) {
    var out = {};
    (page.links || []).forEach(function (l) {
      if (!l) return;
      ['a', 'b'].forEach(function (sideFlag) {
        var ep = l[sideFlag];
        if (!ep || ep.brk || ep.sp || ep.c !== c.id) return;
        var bind = principalLinkBinding(page, l);
        var info = bind ? (sideFlag === 'a' ? bind.pinA : bind.pinB) : null;
        if (!info) return;
        var edge = ep.edge || 'L';
        if (!out[edge]) out[edge] = [];
        out[edge].push({ l: l, side: sideFlag, t: clamp(ep.t == null ? 0.5 : ep.t, 0.06, 0.94), info: info, bind: bind });
      });
    });
    var res = {};
    Object.keys(out).forEach(function (edge) {
      var arr = out[edge];
      arr.sort(function (x, y) { return x.t - y.t; });
      var gap = 4, th = 17;
      var vertical = (edge === 'L' || edge === 'R');
      var avail = vertical ? (h - 2 * 2) : (w - 2 * 2);
      var n = arr.length;
      var maxStep = n > 1 ? Math.min(th + gap, (avail - th) / (n - 1)) : 0;
      maxStep = Math.max(6, maxStep);
      var placed = [];
      arr.forEach(function (it) {
        var center = vertical ? (2 + it.t * (h - 4)) : (2 + it.t * (w - 4));
        var top = center - th / 2;
        if (placed.length) {
          var prev = placed[placed.length - 1];
          var minTop = prev + th + gap;
          if (top < minTop) top = minTop;
        }
        var maxTop = avail - th;
        if (top > maxTop) top = maxTop;
        placed.push(top);
        var laid = vertical ? { x: edge === 'L' ? 2 : (w - 2 - Math.max(26, it.info.id.length * 7 + 12)), y: round1(top) } : { x: round1(top), y: edge === 'T' ? 2 : (h - 2 - th) };
        res[it.l.id + '|' + it.side] = { edge: edge, laid: laid, info: it.info, bind: it.bind, side: it.side };
      });
    });
    return res;
  }
  function principalEdgeZoneSvg(c, w, h, edge, active) {
    var hx, hy, hw, hh, lx1, ly1, lx2, ly2;
    if (edge === 'T') { hx = 0; hy = -14; hw = w; hh = 28; lx1 = 0; ly1 = 0; lx2 = w; ly2 = 0; }
    else if (edge === 'R') { hx = w - 14; hy = 0; hw = 28; hh = h; lx1 = w; ly1 = 0; lx2 = w; ly2 = h; }
    else if (edge === 'B') { hx = 0; hy = h - 14; hw = w; hh = 28; lx1 = 0; ly1 = h; lx2 = w; ly2 = h; }
    else { hx = -14; hy = 0; hw = 28; hh = h; lx1 = 0; ly1 = 0; lx2 = 0; ly2 = h; }
    return '<g class="p-edge-zone' + (active ? ' active' : '') + '" data-pedge="' + edge + '" data-pcid="' + c.id + '">' +
      '<rect class="p-edge-hit" x="' + hx + '" y="' + hy + '" width="' + hw + '" height="' + hh + '" fill="transparent"/>' +
      '<line class="p-edge-line" x1="' + lx1 + '" y1="' + ly1 + '" x2="' + lx2 + '" y2="' + ly2 + '"/></g>';
  }
  function principalResizeHandlesSvg(c, w, h) {
    var pts = [['nw', 0, 0], ['ne', w, 0], ['se', w, h], ['sw', 0, h]];
    var s = '<g class="p-handles">';
    pts.forEach(function (p) {
      s += '<rect class="p-resize-handle" data-presize="' + p[0] + '" data-pcid="' + c.id + '" x="' + (p[1] - 7) + '" y="' + (p[2] - 7) + '" width="14" height="14" rx="2.5" fill="#ffffff" stroke="#ffffff" stroke-width="1.8"/>';
    });
    return s + '</g>';
  }
  function principalFreeTitle(ep) {
    if (!ep || !ep.free) return '';
    var nt = ep.note != null ? String(ep.note).trim() : '';
    return 'вывод на лист' + (nt ? ': ' + nt : '');
  }
  function principalLinkTitle(binding, ca, cb, aBreak, bBreak, link) {
    if (!binding) return 'Связь не привязана к проводу основной схемы';
    var w = binding.wire;
    var aTxt = ca ? (ca.ref || '') + ':' + (binding.pinA ? binding.pinA.full : '?') : (aBreak ? ('Переход «' + aBreak.code + '»') : (link && link.a && link.a.sp ? 'сростка' : principalFreeTitle(link && link.a)));
    var bTxt = cb ? (cb.ref || '') + ':' + (binding.pinB ? binding.pinB.full : '?') : (bBreak ? ('Переход «' + bBreak.code + '»') : (link && link.b && link.b.sp ? 'сростка' : principalFreeTitle(link && link.b)));
    return (w.label ? w.label + ' · ' : '') + aTxt + ' → ' + bTxt +
      (w.colorName ? ' · ' + w.colorName : '') + (w.gauge ? ' · ' + gaugeLabel(w.gauge) : '');
  }
  function principalFreeNoteLines(text, maxChars) {
    var raw = String(text == null ? '' : text).replace(/\r/g, '');
    var out = [];
    raw.split('\n').forEach(function (par) {
      par = par.trim();
      if (!par) { if (out.length) out.push(''); return; }
      var words = par.split(/\s+/);
      var line = '';
      words.forEach(function (w) {
        while (w.length > maxChars) {
          if (line) { out.push(line); line = ''; }
          out.push(w.slice(0, maxChars));
          w = w.slice(maxChars);
        }
        if (!line) line = w;
        else if ((line + ' ' + w).length <= maxChars) line += ' ' + w;
        else { out.push(line); line = w; }
      });
      if (line) out.push(line);
    });
    if (!out.length) out.push('');
    return out;
  }
  function principalFreeNoteSvg(ep, pt, col, inPrint, linkId, side) {
    if (!pt) return '';
    var x = round1(pt.x), y = round1(pt.y);
    var s = '<g class="p-free' + (state.sel && state.sel[linkId] ? ' selected' : '') + '">';
    if (!inPrint) {
      s += '<circle class="p-free-dot" cx="' + x + '" cy="' + y + '" r="4.4" fill="#ffffff" stroke="' + esc(col) + '" stroke-width="2.2"/>';
      s += '<circle class="p-free-hit" data-pfree="' + esc(linkId || '') + '" data-pfree-side="' + esc(side || 'b') + '" cx="' + x + '" cy="' + y + '" r="11" fill="transparent"/>';
    } else {
      s += '<circle cx="' + x + '" cy="' + y + '" r="3.6" fill="#ffffff" stroke="' + esc(col) + '" stroke-width="1.8"/>';
    }
    var note = ep && ep.note != null ? String(ep.note).trim() : '';
    if (note) {
      var maxChars = 26;
      var lines = principalFreeNoteLines(note, maxChars);
      var lh = 13, padX = 8, padY = 5, fs = 10;
      var maxLen = 0;
      lines.forEach(function (ln) { if (ln.length > maxLen) maxLen = ln.length; });
      var bw = Math.max(46, Math.round(maxLen * 5.9 + padX * 2));
      var bh = Math.max(22, lines.length * lh + padY * 2);
      var nx = Number(ep.nx) || 0, ny = Number(ep.ny) || 0;
      var dirx = -nx, diry = -ny;
      if (Math.abs(dirx) < 0.3 && Math.abs(diry) < 0.3) { dirx = 1; diry = 0; }
      var gap = 24;
      var bx, by;
      if (Math.abs(dirx) >= Math.abs(diry)) {
        bx = dirx >= 0 ? x + gap : x - gap - bw;
        by = y - bh / 2;
      } else {
        by = diry >= 0 ? y + gap : y - gap - bh;
        bx = x - bw / 2;
      }
      var minX = P_FRAME + 4, maxX = P_SHEET_W - P_FRAME - 4 - bw;
      var minY = P_DRAW_TOP + 2, maxY = P_SHEET_H - P_FRAME - 2 - bh;
      if (bx > maxX) bx = x - gap - bw;
      if (bx < minX) bx = x + gap;
      bx = clamp(bx, minX, Math.max(minX, maxX));
      if (by > maxY) by = y - gap - bh;
      if (by < minY) by = y + gap;
      by = clamp(by, minY, Math.max(minY, maxY));
      var dl = Math.abs(x - bx), dr = Math.abs(x - (bx + bw)), dt = Math.abs(y - by), db = Math.abs(y - (by + bh));
      var ex, ey;
      if (dl <= dr && dl <= dt && dl <= db) { ex = bx; ey = clamp(y, by + 4, by + bh - 4); }
      else if (dr <= dt && dr <= db) { ex = bx + bw; ey = clamp(y, by + 4, by + bh - 4); }
      else if (dt <= db) { ex = clamp(x, bx + 4, bx + bw - 4); ey = by; }
      else { ex = clamp(x, bx + 4, bx + bw - 4); ey = by + bh; }
      var ldx = ex - x, ldy = ey - y, llen = Math.sqrt(ldx * ldx + ldy * ldy) || 1;
      var ux = ldx / llen, uy = ldy / llen;
      var lsx = x + ux * 6, lsy = y + uy * 6;
      var lex = ex - ux * 2, ley = ey - uy * 2;
      s += '<line class="p-free-leader" x1="' + round1(lsx) + '" y1="' + round1(lsy) + '" x2="' + round1(lex) + '" y2="' + round1(ley) + '" stroke="#4a5c6e" stroke-width="1.5"/>';
      var ah = 7.5, aw = 3.6;
      var px2 = -uy, py2 = ux;
      s += '<path class="p-free-arrow" d="M ' + round1(ex) + ' ' + round1(ey) +
        ' L ' + round1(ex - ux * ah + px2 * aw) + ' ' + round1(ey - uy * ah + py2 * aw) +
        ' L ' + round1(ex - ux * ah - px2 * aw) + ' ' + round1(ey - uy * ah - py2 * aw) + ' Z" fill="#4a5c6e"/>';
      s += '<g class="p-free-note">';
      s += '<rect x="' + round1(bx) + '" y="' + round1(by) + '" width="' + round1(bw) + '" height="' + round1(bh) + '" rx="4" fill="#fffdf5" stroke="#6b7c8d" stroke-width="1.2"/>';
      for (var li = 0; li < lines.length; li++) {
        s += '<text class="p-free-note-t" x="' + round1(bx + padX) + '" y="' + round1(by + padY + 10.2 + li * lh) + '" fill="#1a2a38" font-size="' + fs + '" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(lines[li]) + '</text>';
      }
      s += '</g>';
    }
    s += '</g>';
    return s;
  }
  function principalLinkSvg(page, l, inPrint) {
    var ca = l.a.c ? principalCompById(page, l.a.c) : null, cb = l.b.c ? principalCompById(page, l.b.c) : null;
    var aBreak = l.a.brk ? principalBreakById(page, l.a.brk) : null;
    var bBreak = l.b.brk ? principalBreakById(page, l.b.brk) : null;
    var aSplice = l.a.sp ? principalSpliceById(page, l.a.sp) : null;
    var bSplice = l.b.sp ? principalSpliceById(page, l.b.sp) : null;
    var aFree = !!(l.a && l.a.free), bFree = !!(l.b && l.b.free);
    if ((!ca && !aBreak && !aSplice && !aFree) || (!cb && !bBreak && !bSplice && !bFree)) return '';
    var bind = principalLinkBinding(page, l);
    var wire = bind ? bind.wire : null;
    /* настройка «Цветные провода в принципиальной схеме»: выкл — линии чёрные, буквенные цветовые бирки остаются цветными */
    var wireColored = appSettings.principalColoredWires !== false;
    var col = wire ? (wireColored ? (wire.color || '#c62828') : '#141a20') : '#8b98a6';
    var col2 = (wire && wireColored) ? wire.color2 : null;
    var a = principalLinkEndpoint(page, l.a), b = principalLinkEndpoint(page, l.b);
    if (!a || !b) return '';
    var pts = principalLinkPoints(a, b, l.offset, l.bends);
    if (!pts.length) return '';
    var d = roundedPath(pts, 10);
    var sel = !inPrint && state.sel && state.sel[l.id];
    var dragging = !inPrint && state.drag && state.drag.type === 'plink' && state.drag.id === l.id;
    var s = '<g class="p-link' + (sel ? ' selected' : '') + (dragging ? ' dragging' : '') + (bind ? '' : ' unbound') + '" data-plink="' + l.id + '">';
    s += '<title>' + esc(principalLinkTitle(bind, ca, cb, aBreak, bBreak, l)) + '</title>';
    if (!inPrint) s += '<path class="p-link-glow" d="' + d + '" stroke="' + esc(col) + '" stroke-width="11" fill="none" opacity="' + (sel ? '0.32' : '0') + '"/>';
    s += '<path class="p-link-line" d="' + d + '" stroke="' + esc(col) + '" stroke-width="3.1"/>';
    if (col2) s += '<path class="p-link-line2" d="' + d + '" stroke="' + esc(col2) + '" stroke-width="1.4" stroke-dasharray="9 6"/>';
    if (wire) {
      var code = principalWireColorCode(wire);
      if (code) {
        var twTag = principalColorTagWidth(code);
        var breakTagDist = P_BREAK_R + 6 + twTag / 2;
        var tagDistA = a.isBreak ? breakTagDist : 15.5;
        var tagDistB = b.isBreak ? breakTagDist : 15.5;
        if (!l.a.sp && !l.a.free) s += principalColorTagSvg(a.x + a.nx * tagDistA, a.y + a.ny * tagDistA, wire, code, l.id + '-a', sel);
        if (!l.b.sp && !l.b.free) s += principalColorTagSvg(b.x + b.nx * tagDistB, b.y + b.ny * tagDistB, wire, code, l.id + '-b', sel);
      }
    }
    if (!inPrint) {
      s += '<path class="p-link-hit" d="' + d + '"/>';
      if (Array.isArray(l.bends) && l.bends.length) {
        for (var bi2 = 0; bi2 < l.bends.length; bi2++) {
          var bd2 = l.bends[bi2];
          if (!bd2) continue;
          s += '<circle class="p-link-bend-dot" cx="' + round1(bd2.x) + '" cy="' + round1(bd2.y) + '" r="4.2" fill="#ffffff" stroke="' + esc(col) + '" stroke-width="1.6"/>' +
            '<circle class="p-link-bend-hit" data-plink-bend="' + esc(l.id) + '" data-bend-idx="' + bi2 + '" cx="' + round1(bd2.x) + '" cy="' + round1(bd2.y) + '" r="11" fill="transparent"/>';
        }
      }
    }
    if (aFree) s += principalFreeNoteSvg(l.a, a, col, inPrint, l.id, 'a');
    if (bFree) s += principalFreeNoteSvg(l.b, b, col, inPrint, l.id, 'b');
    return s + '</g>';
  }
  function principalSpliceSvg(page, sp, inPrint) {
    if (!sp) return '';
    var host = principalLinkById(page, sp.linkId);
    if (!host) return '';
    var hb = principalLinkBinding(page, host);
    var col = hb && hb.wire ? (appSettings.principalColoredWires === false ? '#141a20' : (hb.wire.color || '#b34700')) : '#8b98a6';
    var sel = !inPrint && state.sel && state.sel[sp.id];
    var x = round1(sp.x || 0), y = round1(sp.y || 0);
    var title = 'Сростка проводов' + (hb && hb.wire && hb.wire.label ? ' · ' + hb.wire.label : '') + (hb && hb.wire && hb.wire.colorName ? ' · ' + hb.wire.colorName : '');
    var s = '<g class="p-splice' + (sel ? ' selected' : '') + '" data-psplice="' + esc(sp.id) + '">';
    s += '<title>' + esc(title) + '</title>';
    if (!inPrint) s += '<circle cx="' + x + '" cy="' + y + '" r="12" fill="transparent"/>';
    s += '<circle class="p-splice-ring" cx="' + x + '" cy="' + y + '" r="5.6" fill="#ffffff" stroke="' + esc(col) + '" stroke-width="2.2"/>';
    s += '<circle class="p-splice-dot" cx="' + x + '" cy="' + y + '" r="2.4" fill="' + esc(col) + '"/>';
    return s + '</g>';
  }
  function principalSplicesSvg(page, inPrint) {
    if (!page || !Array.isArray(page.splices) || !page.splices.length) return '';
    var out = '';
    page.splices.forEach(function (sp) { out += principalSpliceSvg(page, sp, inPrint); });
    return out;
  }
  function principalBlockSvg(page, c, inPrint) {
    principalEnsureCompSize(c);
    var w = principalCompW(c), h = principalCompH(c);
    var def = LIB[c.type] || { name: c.type };
    var sel = !inPrint && state.sel && state.sel[c.id];
    var hoverEdge = !inPrint && state.principalHoverEdge && state.principalHoverEdge.c === c.id ? state.principalHoverEdge.edge : null;
    var ground = principalIsGroundLug(c);
    var s = '<g class="p-block' + (ground ? ' p-ground-block' : '') + (sel ? ' selected' : '') + '" data-pcomp="' + c.id + '" transform="translate(' + c.x + ',' + c.y + ')">';
    var tagSvg = '';
    if (ground) {
      if (!inPrint) s += '<rect x="0" y="0" width="' + w + '" height="' + h + '" fill="transparent"/>';
      var gx = w / 2;
      var gy1 = Math.max(22, Math.round(h * 0.36));
      var bw1 = Math.min(48, Math.max(26, w * 0.24));
      s += '<g class="p-ground-sym" fill="none" stroke="#203448" stroke-linecap="round">' +
        '<line x1="' + round1(gx) + '" y1="0" x2="' + round1(gx) + '" y2="' + round1(gy1) + '" stroke-width="2.6"/>' +
        '<line x1="' + round1(gx - bw1) + '" y1="' + round1(gy1) + '" x2="' + round1(gx + bw1) + '" y2="' + round1(gy1) + '" stroke-width="3"/>' +
        '<line x1="' + round1(gx - bw1 * 0.66) + '" y1="' + round1(gy1 + 9) + '" x2="' + round1(gx + bw1 * 0.66) + '" y2="' + round1(gy1 + 9) + '" stroke-width="3"/>' +
        '<line x1="' + round1(gx - bw1 * 0.33) + '" y1="' + round1(gy1 + 18) + '" x2="' + round1(gx + bw1 * 0.33) + '" y2="' + round1(gy1 + 18) + '" stroke-width="3"/>' +
        '</g>';
      var labelY = Math.min(h - 8, gy1 + 30);
      s += '<text class="p-ground-ref" x="' + round1(gx) + '" y="' + round1(labelY) + '" text-anchor="middle" fill="#132436" font-size="13" font-weight="700" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(c.ref || '') + '</text>';
      if (labelY + 14 <= h - 2) {
        var gMaxChars = Math.max(4, Math.floor((w - 12) / 6.2));
        s += '<text class="p-ground-name" x="' + round1(gx) + '" y="' + round1(labelY + 14) + '" text-anchor="middle" fill="#52677b" font-size="10.5" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(shortName(c.name || def.name || '', gMaxChars)) + '</text>';
      }
      if (sel) s += '<rect x="-5" y="-5" width="' + (w + 10) + '" height="' + (h + 10) + '" rx="8" fill="none" stroke="#ffffff" stroke-width="1.6" stroke-dasharray="6 4"/>';
    } else {
      /* Корпус блока: мягкая «карточка» — скруглённые углы, лёгкий градиент, акцентная точка, тонкая обводка и тень */
      var gradId = 'pbg-' + String(c.id).replace(/[^A-Za-z0-9_-]/g, '_');
      if (!inPrint) {
        s += '<defs><linearGradient id="' + gradId + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#eef4fa"/></linearGradient></defs>';
      }
      s += '<rect class="p-block-body" x="0" y="0" width="' + w + '" height="' + h + '" rx="9" fill="' + (inPrint ? '#ffffff' : 'url(#' + gradId + ')') + '" stroke="' + (sel ? '#ffffff' : (inPrint ? '#2b3d4f' : '#b3c4d4')) + '" stroke-width="' + (sel ? 2.2 : 1.5) + '"/>';
      if (!inPrint) {
        s += '<path class="p-block-gloss" d="M9 1 H' + (w - 9) + ' Q' + (w - 1) + ' 1 ' + (w - 1) + ' 9" fill="none" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.4" pointer-events="none"/>';
      }
      var refX = 27;
      s += '<circle class="p-block-accent" cx="16.5" cy="19" r="4" fill="' + (inPrint ? '#2b3d4f' : '#ff7a1a') + '"/>';
      s += '<text class="p-block-ref" x="' + refX + '" y="24.5" fill="#10263a" font-size="16.5" font-weight="700" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(c.ref || '') + '</text>';
      var maxChars = Math.max(5, Math.floor((w - refX - 12) / 6.6));
      s += '<text class="p-block-name" x="' + refX + '" y="43" fill="#556d82" font-size="11.5" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(shortName(c.name || def.name || '', maxChars)) + '</text>';
      if (h >= 78) {
        s += '<line class="p-block-rule" x1="' + refX + '" y1="53" x2="' + (w - 14) + '" y2="53" stroke="' + (inPrint ? '#c9d3dc' : '#dde7f0') + '" stroke-width="1" pointer-events="none"/>';
      }
      var tagLayout = principalTagLayout(page, c, w, h);
      (page.links || []).forEach(function (l) {
        if (!l) return;
        ['a', 'b'].forEach(function (sideFlag) {
          var ep = l[sideFlag];
          if (!ep || ep.brk || ep.sp || ep.c !== c.id) return;
          var laid = tagLayout[l.id + '|' + sideFlag];
          if (!laid) return;
          var bind = laid.bind || principalLinkBinding(page, l);
          var col = bind ? (appSettings.principalColoredWires === false ? '#141a20' : (bind.wire.color || '#c62828')) : '#8b98a6';
          tagSvg += principalPinTagSvgLocal(w, h, ep.edge, ep.t, laid.info, col, !inPrint && !!(state.sel && state.sel[l.id]), laid.laid, l.id, sideFlag);
        });
      });
    }
    if (!inPrint) {
      ['T', 'R', 'B', 'L'].forEach(function (edge) { s += principalEdgeZoneSvg(c, w, h, edge, hoverEdge === edge); });
      if (sel) s += principalResizeHandlesSvg(c, w, h);
    }
    s += tagSvg;
    return s + '</g>';
  }
  function renderPrincipal() {
    syncPrincipalPageMeta();
    var page = project;
    principalRefreshSplices(page);
    var sheet = principalSheetSvg(page, false) + principalPinoutZoneSvg(page, false);
    var links = (page.links || []).map(function (l) { return principalLinkSvg(page, l, false); }).join('');
    layerWires().innerHTML = sheet + links + principalSplicesSvg(page, false) + principalBreaksSvg(page, false);
    var blocks = (page.components || []).map(function (c) { return principalBlockSvg(page, c, false); }).join('');
    layerComps().innerHTML = blocks;
    refreshTransform();
    renderPrincipalOverlay();
    renderEmptyState();
  }
  function renderPrincipalOverlay() {
    var o = '';
    var dr = state.principalDraft;
    if (dr) {
      var ca = dr.a.brk ? null : principalCompById(project, dr.a.c);
      if (!ca && !dr.a.brk) { state.principalDraft = null; state.principalHoverEdge = null; state.principalLinkHover = null; }
      else {
        var a = dr.a.brk ? principalBreakPoint(principalBreakById(project, dr.a.brk)) : principalEdgeAnchor(ca, dr.a.edge, dr.a.t);
        if (!a) { state.principalDraft = null; state.principalHoverEdge = null; state.principalLinkHover = null; a = { x: 0, y: 0, nx: 0, ny: 0 }; }
        var hov = state.principalHoverEdge;
        var target = null, cand = null, cb = null, hoverLinkId = null, hoverLinkBind = null, hoverLinkPts = null;
        if (hov && hov.c) {
          var sameAnchor = ca && hov.c === ca.id && hov.edge === dr.a.edge && Math.abs((hov.t == null ? 0.5 : hov.t) - (dr.a.t == null ? 0.5 : dr.a.t)) < 0.1;
          if (!sameAnchor) {
            cb = principalCompById(project, hov.c);
            if (cb) {
              target = principalEdgeAnchor(cb, hov.edge, hov.t);
              cand = principalAutoWireFor(project, ca, cb);
            }
          }
        }
        var brkHover = state.principalBreakHover;
        if (!target && brkHover) {
          var hb = principalBreakById(project, brkHover);
          if (hb && hb.id !== (dr.a.brk || '')) target = principalBreakPoint(hb);
        }
        var lh = state.principalLinkHover;
        if (!target && lh && lh.id && !dr.a.brk) {
          var hl = principalLinkById(project, lh.id);
          if (hl) {
            var lx = lh.x, ly = lh.y;
            var ldx = a.x - lx, ldy = a.y - ly, ll = Math.sqrt(ldx * ldx + ldy * ldy) || 1;
            target = { x: lx, y: ly, nx: ldx / ll, ny: ldy / ll };
            hoverLinkId = hl.id;
            hoverLinkBind = principalLinkBinding(project, hl);
            if (ca) cand = principalSpliceWireFor(project, ca, hl);
            hoverLinkPts = principalLinkPolyline(project, hl);
          }
        }
        if (!target) {
          var mp = state.mouseWorld || { x: a.x, y: a.y };
          var ghost = { x: mp.x, y: mp.y, nx: 0, ny: 0 };
          if (mp.x < P_FRAME + 40) ghost = { x: P_FRAME, y: clamp(mp.y, P_DRAW_TOP, P_SHEET_H - P_FRAME - 30), nx: 1, ny: 0 };
          else if (mp.x > P_SHEET_W - P_FRAME - 40) ghost = { x: P_SHEET_W - P_FRAME, y: clamp(mp.y, P_DRAW_TOP, P_SHEET_H - P_FRAME - 30), nx: -1, ny: 0 };
          target = ghost;
        }
        var col = cand && cand.color ? cand.color : (hoverLinkBind && hoverLinkBind.wire && hoverLinkBind.wire.color ? hoverLinkBind.wire.color : '#ff8a32');
        if (hoverLinkId && hoverLinkPts && hoverLinkPts.length > 1) {
          o += '<path class="p-draft-hit" d="' + roundedPath(hoverLinkPts, 10) + '" fill="none" stroke="' + esc(col) + '" stroke-width="11" opacity=".16" stroke-linecap="round" stroke-linejoin="round"/>';
        }
        var pts = principalLinkPoints(a, target);
        o += '<path class="p-draft" d="' + roundedPath(pts, 10) + '" fill="none" stroke="' + esc(col) + '" stroke-width="2.4" stroke-dasharray="7 5" stroke-linecap="round" stroke-linejoin="round"/>';
        o += '<circle cx="' + a.x + '" cy="' + a.y + '" r="4" fill="' + esc(col) + '" stroke="#ffffff" stroke-width="1.5"/>';
        if (hov && cb) o += '<circle cx="' + round1(target.x) + '" cy="' + round1(target.y) + '" r="6" fill="none" stroke="' + esc(col) + '" stroke-width="2.2"/>';
        if (hoverLinkId) {
          o += '<circle cx="' + round1(target.x) + '" cy="' + round1(target.y) + '" r="7.5" fill="#ffffff" fill-opacity=".9" stroke="' + esc(col) + '" stroke-width="2.6"/>';
          o += '<circle cx="' + round1(target.x) + '" cy="' + round1(target.y) + '" r="3" fill="' + esc(col) + '"/>';
        }
        if (target && target.nx !== 0 && !(hov && cb) && !hoverLinkId) {
          var dir2 = target.nx > 0 ? 1 : -1;
          var ax2 = target.x + dir2 * 16, hx2 = target.x + dir2 * 30;
          o += '<line x1="' + ax2 + '" y1="' + target.y + '" x2="' + hx2 + '" y2="' + target.y + '" stroke="' + esc(col) + '" stroke-width="2"/>';
          o += '<path d="M ' + hx2 + ' ' + target.y + ' L ' + (hx2 - dir2 * 7) + ' ' + (target.y - 5) + ' L ' + (hx2 - dir2 * 7) + ' ' + (target.y + 5) + ' Z" fill="' + esc(col) + '"/>';
          o += '<circle cx="' + ax2 + '" cy="' + target.y + '" r="11" fill="#ffffff" stroke="' + esc(col) + '" stroke-width="2"/>';
          o += '<text x="' + ax2 + '" y="' + (target.y + 4.2) + '" text-anchor="middle" fill="' + esc(col) + '" font-size="11" font-weight="800" font-family="Segoe UI,Inter,system-ui,sans-serif">+</text>';
        }
        if (!target && brkHover) o += '<circle cx="' + round1(target.x) + '" cy="' + round1(target.y) + '" r="5" fill="none" stroke="' + esc(col) + '" stroke-width="2.4"/>';
      }
    }
    var pbd0 = state.principalBendDraft;
    if (pbd0) {
      var pbx = round1(pbd0.x), pby = round1(pbd0.y);
      o += '<circle class="bend-draft-ring" cx="' + pbx + '" cy="' + pby + '" r="9"/>';
      o += '<g class="wire-bend-draft-plus"><line x1="' + (pbx - 8) + '" y1="' + pby + '" x2="' + (pbx + 8) + '" y2="' + pby + '"/><line x1="' + pbx + '" y1="' + (pby - 8) + '" x2="' + pbx + '" y2="' + (pby + 8) + '"/></g>';
    }
    layerOverlay().innerHTML = o;
  }

  function principalEdgeT(c, edge, wx, wy) {
    var w = principalCompW(c), h = principalCompH(c), t = 0.5;
    if (edge === 'T' || edge === 'B') t = (wx - c.x) / w;
    else t = (wy - c.y) / h;
    t = Math.round(clamp(t, 0.06, 0.94) * 20) / 20;
    return clamp(t, 0.05, 0.95);
  }
  function principalFindEdgeNear(wx, wy, draftA) {
    var best = null, bd = 20.1, tol = 20;
    (project.components || []).forEach(function (c) {
      var w = principalCompW(c), h = principalCompH(c);
      function skipAnchor(edge, t) {
        if (!draftA || draftA.brk || draftA.c == null || draftA.c !== c.id) return false;
        if (edge !== draftA.edge) return false;
        return Math.abs(t - (draftA.t == null ? 0.5 : draftA.t)) < 0.1;
      }
      if (wx >= c.x - tol && wx <= c.x + w + tol) {
        var dt = Math.abs(wy - c.y);
        var tT = principalEdgeT(c, 'T', wx, wy);
        if (dt < bd && !skipAnchor('T', tT)) { bd = dt; best = { c: c.id, edge: 'T', t: tT }; }
        var db = Math.abs(wy - (c.y + h));
        var tB = principalEdgeT(c, 'B', wx, wy);
        if (db < bd && !skipAnchor('B', tB)) { bd = db; best = { c: c.id, edge: 'B', t: tB }; }
      }
      if (wy >= c.y - tol && wy <= c.y + h + tol) {
        var dl = Math.abs(wx - c.x);
        var tL = principalEdgeT(c, 'L', wx, wy);
        if (dl < bd && !skipAnchor('L', tL)) { bd = dl; best = { c: c.id, edge: 'L', t: tL }; }
        var dr = Math.abs(wx - (c.x + w));
        var tR = principalEdgeT(c, 'R', wx, wy);
        if (dr < bd && !skipAnchor('R', tR)) { bd = dr; best = { c: c.id, edge: 'R', t: tR }; }
      }
    });
    return best;
  }
  function startPrincipalDraft(cid, edge, p) {
    var c = principalCompById(project, cid);
    if (!c) return;
    state.principalDraft = { a: { c: cid, edge: edge, t: principalEdgeT(c, edge, p.x, p.y) } };
    state.principalHoverEdge = null;
    state.principalBreakHover = null;
    state.principalLinkHover = null;
    state.sel = {};
    renderPrincipal();
    renderInspector();
  }
  function startPrincipalDraftFromBreak(brkId, p) {
    var brk = principalBreakById(project, brkId);
    if (!brk) return;
    state.principalDraft = { a: { brk: brkId } };
    state.principalHoverEdge = null;
    state.principalBreakHover = null;
    state.principalLinkHover = null;
    state.sel = {};
    renderPrincipal();
    renderInspector();
  }
  /* Двойной клик по обозначению перехода: переход на лист-адресат и подсветка парного перехода */
  function principalNavigateBreak(brkId) {
    if (!hostProject) return;
    var brk = principalBreakById(project, brkId);
    if (!brk) return;
    var root = principalRootForPage(project) || hostProject;
    var pr = ensurePrincipal(root);
    var pages = pr.pages || [];
    var candidates = [];
    pages.forEach(function (pg) {
      if (!pg || pg === project) return;
      (pg.breaks || []).forEach(function (b) {
        if (b && b.id !== brk.id && brk.junctionId && b.junctionId === brk.junctionId) candidates.push({ pg: pg, brk: b });
      });
    });
    if (!candidates.length) {
      pages.forEach(function (pg) {
        if (!pg || pg === project) return;
        (pg.breaks || []).forEach(function (b) {
          if (b && b.id !== brk.id && b.code && brk.code && b.code === brk.code) {
            var dup = candidates.some(function (c) { return c.brk === b; });
            if (!dup) candidates.push({ pg: pg, brk: b });
          }
        });
      });
    }
    if (!candidates.length) { toast('Ответный переход для «' + (brk.code || '') + '» не найден', 'err'); return; }
    var wantOpp = brk.dir === 'out' ? 'in' : 'out';
    var pick = null;
    for (var i = 0; i < candidates.length; i++) if (candidates[i].brk.dir === wantOpp) { pick = candidates[i]; break; }
    if (!pick) pick = candidates[0];
    selectPrincipalPage(pick.pg.id);
    state.sel = {};
    state.sel['bk:' + pick.brk.id] = true;
    renderPrincipal();
    renderInspector();
  }
  function principalFindBreakNear(wx, wy, excludeId) {
    var best = null, bd = 26;
    (project.breaks || []).forEach(function (b) {
      if (excludeId && b.id === excludeId) return;
      var pt = principalBreakPoint(b);
      if (!pt) return;
      var d = Math.sqrt(Math.pow(pt.x - wx, 2) + Math.pow(pt.y - wy, 2));
      if (d < bd) { bd = d; best = b.id; }
    });
    return best;
  }
  function principalBorderSide(wx, wy) {
    var tol = 34;
    if (wx < P_FRAME + tol) return 'L';
    if (wx > P_SHEET_W - P_FRAME - tol) return 'R';
    return null;
  }
  function finishPrincipalLinkToBreak(brkId, p) {
    var dr = state.principalDraft;
    if (!dr) return;
    var brk = principalBreakById(project, brkId);
    state.principalDraft = null;
    state.principalHoverEdge = null;
    state.principalBreakHover = null;
    if (!brk) { renderPrincipal(); return; }
    var isFromBreak = !!dr.a.brk;
    var ca = isFromBreak ? null : principalCompById(project, dr.a.c);
    var cb = isFromBreak ? principalCompById(project, dr.a.c) : null;
    var fromBreak = isFromBreak ? principalBreakById(project, dr.a.brk) : brk;
    var toBreak = isFromBreak ? null : brk;
    var mainComp = ca || cb;
    if (!mainComp || !mainComp.fromId) {
      toast('Связь к переходу возможна только между компонентами основной схемы и переходом', 'err');
      renderPrincipal();
      return;
    }
    var root = principalRootForPage(project) || hostProject || {};
    var wire = null;
    var mId = mainComp.fromId;
    var wantWireId = (isFromBreak ? fromBreak.wireId : brk.wireId) || null;
    if (wantWireId) {
      (root.wires || []).forEach(function (w) { if (w && w.id === wantWireId) wire = w; });
    }
    if (!wire) {
      (root.wires || []).forEach(function (w) {
        if (w && w.a && w.b && (w.a.c === mId || w.b.c === mId) && !wire) wire = w;
      });
    }
    var wireId = wire ? wire.id : null;
    if (isFromBreak && fromBreak.wireId) wireId = fromBreak.wireId;
    pushHistory();
    var link;
    if (isFromBreak) {
      var facing = principalFacingEdge(cb, { x: fromBreak.side === 'R' ? P_SHEET_W + 100 : -100, y: 0 });
      var tb = principalEdgeT(cb, facing, p.x, p.y);
      link = { id: uid('l'), a: { brk: fromBreak.id }, b: { c: cb.id, edge: facing, t: tb }, wireId: wireId };
    } else {
      var facingA = principalFacingEdge(ca, { x: brk.side === 'R' ? P_SHEET_W + 100 : -100, y: 0 });
      var ta = principalEdgeT(ca, facingA, p.x, p.y);
      link = { id: uid('l'), a: { c: ca.id, edge: facingA, t: ta }, b: { brk: brk.id }, wireId: wireId };
    }
    project.links.push(link);
    renderAll();
    pushHistoryAfter();
    scheduleAutosave();
    var dir = brk.side === 'R' ? 'вправо' : 'влево';
    toast('Связь к переходу «' + (brk.code || '') + '» (' + dir + ') · ' + (mainComp.ref || '') + (wire && wire.label ? ' · ' + wire.label : ''), 'ok');
  }
  function principalCreateBreakAt(side, wy, wireId, dir, jid) {
    var brk = principalAddBreak(project, side, wy, wireId, dir || 'in', jid);
    if (brk) { renderAll(); scheduleAutosave(); }
    return brk;
  }
  function finishPrincipalLinkFromBreakToBlock(cid, edge, p) {
    var dr = state.principalDraft;
    if (!dr || !dr.a.brk) return;
    var fromBreak = principalBreakById(project, dr.a.brk);
    var cb = principalCompById(project, cid);
    state.principalDraft = null;
    state.principalHoverEdge = null;
    state.principalBreakHover = null;
    if (!fromBreak || !cb || !cb.fromId) {
      toast('Связь к переходу возможна только между компонентами основной схемы и переходом', 'err');
      renderPrincipal();
      return;
    }
    var root = principalRootForPage(project) || hostProject || {};
    var wire = null;
    var mId = cb.fromId;
    var wantWireId = fromBreak.wireId || null;
    if (wantWireId) {
      (root.wires || []).forEach(function (w) { if (w && w.id === wantWireId) wire = w; });
    }
    if (!wire) {
      (root.wires || []).forEach(function (w) {
        if (w && w.a && w.b && (w.a.c === mId || w.b.c === mId) && !wire) wire = w;
      });
    }
    var wireId = wire ? wire.id : null;
    if (fromBreak.wireId) wireId = fromBreak.wireId;
    pushHistory();
    var facing = principalFacingEdge(cb, { x: fromBreak.side === 'R' ? P_SHEET_W + 100 : -100, y: 0 });
    var tb = principalEdgeT(cb, facing, p.x, p.y);
    var link = { id: uid('l'), a: { brk: fromBreak.id }, b: { c: cb.id, edge: facing, t: tb }, wireId: wireId };
    project.links.push(link);
    renderAll();
    pushHistoryAfter();
    scheduleAutosave();
    toast('Связь от перехода «' + (fromBreak.code || '') + '» · ' + (cb.ref || '') + (wire && wire.label ? ' · ' + wire.label : ''), 'ok');
  }
  function finishPrincipalLink(cid, edge, p) {
    var dr = state.principalDraft;
    if (!dr) return;
    if (dr.a.brk) { finishPrincipalLinkFromBreakToBlock(cid, edge, p); return; }
    var ca = principalCompById(project, dr.a.c), cb = principalCompById(project, cid);
    state.principalDraft = null;
    state.principalHoverEdge = null;
    state.principalBreakHover = null;
    state.principalLinkHover = null;
    if (!ca || !cb) { renderPrincipal(); return; }
    var sameComp = ca.id === cb.id;
    if (sameComp && edge === dr.a.edge && Math.abs((dr.a.t == null ? 0.5 : dr.a.t) - principalEdgeT(cb, edge, p.x, p.y)) < 0.1) { renderPrincipal(); return; }
    if (!ca.fromId || !cb.fromId) {
      toast('Связь возможна только между компонентами основной схемы', 'err');
      renderPrincipal();
      return;
    }
    var all = principalMainWiresBetween(project, ca, cb);
    if (!all.length) {
      toast(sameComp ? ('В «Схеме» нет провода-перемычки между контактами ' + (ca.ref || ca.name)) : ('В «Схеме» нет провода между ' + (ca.ref || ca.name) + ' и ' + (cb.ref || cb.name)), 'err');
      renderPrincipal();
      return;
    }
    var wire = principalAutoWireFor(project, ca, cb);
    if (!wire) {
      toast('Все провода между ' + (ca.ref || '') + ' и ' + (cb.ref || '') + ' уже добавлены на лист', 'err');
      renderPrincipal();
      return;
    }
    var t = principalEdgeT(cb, edge, p.x, p.y);
    pushHistory();
    var link = { id: uid('l'), a: { c: ca.id, edge: dr.a.edge, t: dr.a.t }, b: { c: cb.id, edge: edge, t: t }, wireId: wire.id };
    project.links.push(link);
    renderAll();
    pushHistoryAfter();
    scheduleAutosave();
    var bind = principalLinkBinding(project, link);
    toast((sameComp ? 'Перемычка: ' : 'Связь: ') + (wire.label || 'провод') + ' · ' + (ca.ref || '') + ':' + (bind && bind.pinA ? bind.pinA.id : '') + ' → ' + (cb.ref || '') + ':' + (bind && bind.pinB ? bind.pinB.id : ''), 'ok');
  }
  function principalFreeWireForComp(page, comp) {
    if (!comp || !comp.fromId) return null;
    var root = principalRootForPage(page);
    if (!root || !Array.isArray(root.wires)) return null;
    var usedAll = principalUsedWiresAll(root);
    for (var i = 0; i < root.wires.length; i++) {
      var w = root.wires[i];
      if (!w || !w.a || !w.b) continue;
      if (w.a.c !== comp.fromId && w.b.c !== comp.fromId) continue;
      if (usedAll[w.id]) continue;
      return w;
    }
    return null;
  }
  function finishPrincipalLinkToFree(p) {
    var dr = state.principalDraft;
    if (!dr) return;
    if (dr.a.brk) {
      state.principalDraft = null; state.principalHoverEdge = null; state.principalBreakHover = null; state.principalLinkHover = null;
      renderPrincipal();
      return;
    }
    var ca = principalCompById(project, dr.a.c);
    state.principalDraft = null;
    state.principalHoverEdge = null;
    state.principalBreakHover = null;
    state.principalLinkHover = null;
    if (!ca) { renderPrincipal(); return; }
    if (!ca.fromId) {
      toast('Вывод провода на лист возможен только для компонентов основной схемы', 'err');
      renderPrincipal();
      return;
    }
    var wire = principalFreeWireForComp(project, ca);
    if (!wire) {
      toast('У ' + (ca.ref || ca.name || 'компонента') + ' нет свободных проводов в «Схеме» — все уже задействованы', 'err');
      renderPrincipal();
      return;
    }
    var a = principalEdgeAnchor(ca, dr.a.edge, dr.a.t);
    var wx = p.x, wy = p.y;
    if (project.snap !== false) { wx = snap(wx); wy = snap(wy); }
    wx = clamp(round1(wx), P_FRAME + 12, P_SHEET_W - P_FRAME - 12);
    wy = clamp(round1(wy), P_DRAW_TOP + 8, P_SHEET_H - P_FRAME - 12);
    var dx = a.x - wx, dy = a.y - wy;
    var nx = 0, ny = 0;
    if (Math.abs(dx) >= Math.abs(dy)) nx = dx >= 0 ? 1 : -1;
    else ny = dy >= 0 ? 1 : -1;
    pushHistory();
    var link = {
      id: uid('l'),
      a: { c: ca.id, edge: dr.a.edge, t: dr.a.t },
      b: { free: { x: wx, y: wy }, nx: nx, ny: ny, note: '' },
      wireId: wire.id
    };
    project.links.push(link);
    state.sel = {};
    state.sel[link.id] = true;
    renderAll();
    pushHistoryAfter();
    scheduleAutosave();
    toast('Провод выведен на лист: ' + (ca.ref || '') + ' · ' + (wire.label || 'провод') + '. ПКМ по проводу — примечание', 'ok');
  }
  function finishPrincipalLinkToSplice(hl, existingSpId) {
    var dr = state.principalDraft;
    if (!dr) return;
    if (dr.a.brk) {
      state.principalDraft = null; state.principalHoverEdge = null; state.principalBreakHover = null; state.principalLinkHover = null;
      toast('Сращивание проводов выполняется при маршруте от компонента', 'err');
      renderPrincipal();
      return;
    }
    var ca = principalCompById(project, dr.a.c);
    var existingSp = existingSpId ? principalSpliceById(project, existingSpId) : null;
    var host = existingSp ? principalLinkById(project, existingSp.linkId) : (hl && hl.id ? principalLinkById(project, hl.id) : null);
    state.principalDraft = null;
    state.principalHoverEdge = null;
    state.principalBreakHover = null;
    state.principalLinkHover = null;
    if (!ca || !host) { renderPrincipal(); return; }
    if (!ca.fromId) {
      toast('Сращивание возможно только для компонентов основной схемы', 'err');
      renderPrincipal();
      return;
    }
    var raw = principalLinkPolyline(project, host);
    var targetX = existingSp ? existingSp.x : hl.x, targetY = existingSp ? existingSp.y : hl.y;
    var targetU = existingSp ? (Number(existingSp.u) || 0) : 0;
    if (!existingSp) {
      if (targetX == null || targetY == null) { var mid = principalPolylineMidPoint(raw); if (mid) { targetX = mid.x; targetY = mid.y; } }
      var near = raw && raw.length > 1 && targetX != null ? principalNearestOnPolylineU(raw, { x: targetX, y: targetY }) : null;
      if (!near) { renderPrincipal(); return; }
      targetX = near.pt.x; targetY = near.pt.y; targetU = near.u;
    }
    var wire = principalSpliceWireFor(project, ca, host);
    if (!wire) {
      toast('В «Схеме» нет свободного провода-ответвления от ' + (ca.ref || ca.name) + '. Сначала проведите провод от него к другому проводу на вкладке «Схема».', 'err');
      renderPrincipal();
      return;
    }
    var a = principalEdgeAnchor(ca, dr.a.edge, dr.a.t);
    var dx = a.x - targetX, dy = a.y - targetY, len = Math.sqrt(dx * dx + dy * dy) || 1;
    pushHistory();
    if (!Array.isArray(project.splices)) project.splices = [];
    var sp = existingSp;
    if (!sp) {
      sp = { id: uid('sp'), linkId: host.id, u: Math.round(targetU * 10000) / 10000, x: round1(targetX), y: round1(targetY) };
      project.splices.push(sp);
    }
    var link = { id: uid('l'), a: { c: ca.id, edge: dr.a.edge, t: dr.a.t }, b: { sp: sp.id, nx: round1(dx / len), ny: round1(dy / len) }, wireId: wire.id };
    project.links.push(link);
    renderAll();
    pushHistoryAfter();
    scheduleAutosave();
    var hb = principalLinkBinding(project, host);
    toast((existingSp ? 'Сращивание проводов в сростку: ' : 'Сращивание проводов: ') + (wire.label || 'провод') + ' · ' + (ca.ref || '') + ' → провод ' + ((hb && hb.wire && hb.wire.label) || 'на листе'), 'ok');
  }
  function principalPolylineMidPoint(pts) {
    if (!pts || pts.length < 2) return null;
    var total = 0;
    for (var i = 0; i < pts.length - 1; i++) total += Math.sqrt(Math.pow(pts[i + 1].x - pts[i].x, 2) + Math.pow(pts[i + 1].y - pts[i].y, 2));
    if (!total) return { x: pts[0].x, y: pts[0].y };
    var half = total / 2, acc = 0;
    for (var j = 0; j < pts.length - 1; j++) {
      var seg = Math.sqrt(Math.pow(pts[j + 1].x - pts[j].x, 2) + Math.pow(pts[j + 1].y - pts[j].y, 2));
      if (acc + seg >= half) {
        var f = seg > 0 ? (half - acc) / seg : 0;
        return { x: pts[j].x + (pts[j + 1].x - pts[j].x) * f, y: pts[j].y + (pts[j + 1].y - pts[j].y) * f };
      }
      acc += seg;
    }
    var last = pts[pts.length - 1];
    return { x: last.x, y: last.y };
  }
  function principalFacingEdge(target, other) {
    var tx = target.x + principalCompW(target) / 2, ty = target.y + principalCompH(target) / 2;
    var ox = other.x + principalCompW(other) / 2, oy = other.y + principalCompH(other) / 2;
    var dx = ox - tx, dy = oy - ty;
    if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'R' : 'L';
    return dy >= 0 ? 'B' : 'T';
  }
  function principalAutoEdgePair(ca, cb) {
    var ga = principalIsGroundLug(ca), gb = principalIsGroundLug(cb);
    if (ga && gb) return { a: 'T', b: 'T' };
    if (ga) return { a: 'T', b: principalFacingEdge(cb, ca) };
    if (gb) return { a: principalFacingEdge(ca, cb), b: 'T' };
    return { a: principalFacingEdge(ca, cb), b: principalFacingEdge(cb, ca) };
  }
  function principalPickAnchorT(comp, edge, anchorUse) {
    var key = comp.id + '|' + edge;
    var used = anchorUse[key] || (anchorUse[key] = []);
    var slots = [0.5, 0.35, 0.65, 0.22, 0.78, 0.42, 0.58, 0.28, 0.72, 0.15, 0.85, 0.09, 0.91];
    for (var i = 0; i < slots.length; i++) {
      var free = true;
      for (var j = 0; j < used.length; j++) if (Math.abs(used[j] - slots[i]) < 0.075) { free = false; break; }
      if (free) { used.push(slots[i]); return slots[i]; }
    }
    var best = 0.5, bestDist = -1;
    for (var k = 1; k < 20; k++) {
      var t = k / 20, dmin = 1;
      for (var m = 0; m < used.length; m++) dmin = Math.min(dmin, Math.abs(used[m] - t));
      if (dmin > bestDist) { bestDist = dmin; best = t; }
    }
    used.push(best);
    return best;
  }
  function principalPickBreakAnchorT(comp, edge, anchorUse, page, side) {
    var key = comp.id + '|' + edge;
    var used = anchorUse[key] || (anchorUse[key] = []);
    var h = principalCompH(comp);
    var slots = [0.5, 0.35, 0.65, 0.22, 0.78, 0.42, 0.58, 0.28, 0.72, 0.15, 0.85, 0.09, 0.91];
    var borderYs = [];
    (page.breaks || []).forEach(function (b) { if (b && b.side === side) borderYs.push(b.y); });
    for (var i = 0; i < slots.length; i++) {
      var t = slots[i];
      var free = true;
      for (var j = 0; j < used.length; j++) if (Math.abs(used[j] - t) < 0.075) { free = false; break; }
      if (!free) continue;
      var y = comp.y + t * h;
      var clash = false;
      for (var k = 0; k < borderYs.length; k++) if (Math.abs(borderYs[k] - y) < 30) { clash = true; break; }
      if (clash) continue;
      used.push(t);
      return t;
    }
    var best = 0.5, bestDist = -1;
    for (var n = 1; n < 20; n++) {
      var tt = n / 20, dmin = 1;
      for (var m = 0; m < used.length; m++) dmin = Math.min(dmin, Math.abs(used[m] - tt));
      var yy = comp.y + tt * h;
      for (var q = 0; q < borderYs.length; q++) dmin = Math.min(dmin, Math.abs(borderYs[q] - yy) / Math.max(h, 1));
      if (dmin > bestDist) { bestDist = dmin; best = tt; }
    }
    used.push(best);
    return best;
  }
  function principalLinkSpliceHostId(pg, link) {
    if (!link) return null;
    var spId = (link.a && link.a.sp) || (link.b && link.b.sp);
    if (!spId) return null;
    var sp = principalSpliceById(pg, spId);
    return sp ? sp.linkId : null;
  }
  function principalPickAutoLinkOffsetFor(pg, link, others) {
    if (!link || (Array.isArray(link.bends) && link.bends.length)) return 0;
    if (!others || !others.length) return 0;
    var a = principalLinkEndpoint(pg, link.a), b = principalLinkEndpoint(pg, link.b);
    if (!a || !b) return 0;
    var cands = [0];
    for (var k = 1; k <= 16; k++) { cands.push(k * GRID); cands.push(-k * GRID); }
    var bestOff = 0, bestScore = Infinity;
    for (var ci = 0; ci < cands.length; ci++) {
      var off = cands[ci];
      var pts = principalLinkPoints(a, b, off, link.bends);
      if (!pts || pts.length < 2) continue;
      var sc = 0;
      for (var oi = 0; oi < others.length; oi++) sc += wireSegmentOverlapScore(pts, others[oi], 6);
      if (sc < bestScore) { bestScore = sc; bestOff = off; if (sc === 0) break; }
    }
    return bestOff;
  }
  function principalPlanAutoLinkOffsets(pr) {
    var plans = [];
    if (!pr || !Array.isArray(pr.pages)) return plans;
    pr.pages.forEach(function (pg) {
      var links = pg.links || [];
      if (!links.length) return;
      var pendingSplices = {};
      (pg.splices || []).forEach(function (sp) { if (sp && sp.id) pendingSplices[sp.id] = sp; });
      var simOffsets = {};
      links.forEach(function (l) {
        if (!l) return;
        if (Array.isArray(l.bends) && l.bends.length) return;
        if (Number(l.offset) || 0) return;
        var hostId = principalLinkSpliceHostId(pg, l);
        var others = [];
        links.forEach(function (ol) {
          if (!ol || ol.id === l.id) return;
          if (hostId && ol.id === hostId) return;
          var eff = simOffsets[ol.id] != null ? simOffsets[ol.id] : (Number(ol.offset) || 0);
          var tmp = eff === (Number(ol.offset) || 0) ? ol : { id: ol.id, a: ol.a, b: ol.b, offset: eff, bends: ol.bends };
          var pts = principalLinkPolyline(pg, tmp, pendingSplices);
          if (pts && pts.length > 1) others.push(pts);
        });
        if (!others.length) return;
        var off = principalPickAutoLinkOffsetFor(pg, l, others);
        if (off) { simOffsets[l.id] = off; plans.push({ page: pg, link: l, offset: off }); }
      });
    });
    return plans;
  }
  function principalAutoSeparateExistingLinks(pr) {
    var plans = principalPlanAutoLinkOffsets(pr);
    plans.forEach(function (it) { if (it && it.link) it.link.offset = it.offset; });
    return plans.length;
  }
  function principalPickLoopEdge(comp, page) {
    var a = principalArea(page);
    var w = principalCompW(comp), h = principalCompH(comp);
    var spaces = {
      R: a.x1 - (comp.x + w),
      L: comp.x - a.x0,
      B: a.y1 - (comp.y + h),
      T: comp.y - a.y0
    };
    var best = 'R', bestSpace = -Infinity;
    ['R', 'L', 'B', 'T'].forEach(function (e) {
      if (spaces[e] > bestSpace) { bestSpace = spaces[e]; best = e; }
    });
    return best;
  }
  function principalEdgeTowardPoint(comp, pt) {
    var cx = comp.x + principalCompW(comp) / 2, cy = comp.y + principalCompH(comp) / 2;
    var dx = pt.x - cx, dy = pt.y - cy;
    if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'R' : 'L';
    return dy >= 0 ? 'B' : 'T';
  }
  function principalAutoSpliceU(pg, hostLink, usedMap) {
    var key = pg.id + '|' + hostLink.id;
    var arr = usedMap[key];
    if (!arr) {
      arr = [];
      (pg.splices || []).forEach(function (sp) { if (sp && sp.linkId === hostLink.id) arr.push(Number(sp.u) || 0); });
      usedMap[key] = arr;
    }
    var slots = [0.5, 0.35, 0.65, 0.22, 0.78, 0.42, 0.58, 0.28, 0.72, 0.15, 0.85, 0.09, 0.91];
    for (var i = 0; i < slots.length; i++) {
      var u = slots[i], free = true;
      for (var j = 0; j < arr.length; j++) if (Math.abs(arr[j] - u) < 0.08) { free = false; break; }
      if (free) { arr.push(u); return u; }
    }
    for (var k = 1; k < 20; k++) {
      var t = k / 20, ok = true;
      for (var m = 0; m < arr.length; m++) if (Math.abs(arr[m] - t) < 0.04) { ok = false; break; }
      if (ok) { arr.push(t); return t; }
    }
    var fu = 0.5;
    arr.push(fu);
    return fu;
  }
  function principalAutoConnectWires() {
    if (!hostProject || state.viewMode !== 'principal') return;
    var root = hostProject || principalRootForPage(project);
    var pr = ensurePrincipal(root);
    if (!pr || !pr.pages.length) return;
    var rootWires = Array.isArray(root.wires) ? root.wires : [];
    var totalPages = pr.pages.length;
    var pagesWithComps = 0;
    pr.pages.forEach(function (pg) { if ((pg.components || []).length) pagesWithComps++; });
    if (!pagesWithComps) {
      toast('На листах нет компонентов — добавьте их из нижней панели', 'err');
      return;
    }
    var allPageComps = {};
    pr.pages.forEach(function (pg) {
      (pg.components || []).forEach(function (c) {
        if (c && c.fromId) {
          if (!allPageComps[c.fromId]) allPageComps[c.fromId] = [];
          allPageComps[c.fromId].push({ page: pg, comp: c });
        }
      });
    });
    var additions = [];
    var usedWireGlobal = {};
    var placementsByWire = {};
    (pr.pages || []).forEach(function (pg) {
      (pg.links || []).forEach(function (l) {
        if (!l || !l.wireId) return;
        usedWireGlobal[l.wireId] = true;
        if (!placementsByWire[l.wireId]) placementsByWire[l.wireId] = [];
        placementsByWire[l.wireId].push({ page: pg, link: l });
      });
    });
    var relanePlan = principalPlanAutoLinkOffsets(pr);
    var plannedOffsets = {};
    relanePlan.forEach(function (it) { if (it && it.link) plannedOffsets[it.link.id] = it.offset; });
    var pendingLinksByPage = {};
    var pendingSplicesById = {};
    function addPendingAutoLink(pg, link) {
      if (!pendingLinksByPage[pg.id]) pendingLinksByPage[pg.id] = [];
      pendingLinksByPage[pg.id].push(link);
    }
    function autoLinkForGeom(pg, ol) {
      if (!ol) return ol;
      var eff = plannedOffsets[ol.id] != null ? plannedOffsets[ol.id] : (Number(ol.offset) || 0);
      var cur = Number(ol.offset) || 0;
      if (eff === cur) return ol;
      return { id: ol.id, a: ol.a, b: ol.b, offset: eff, bends: ol.bends };
    }
    function autoOtherPolylines(pg, newLink) {
      var out = [];
      var hostIds = {};
      ['a', 'b'].forEach(function (side) {
        var ep = newLink && newLink[side];
        if (ep && ep.sp) {
          var sp = principalSpliceById(pg, ep.sp) || pendingSplicesById[ep.sp];
          if (sp && sp.linkId) hostIds[sp.linkId] = true;
        }
      });
      function consider(ol) {
        if (!ol || ol.id === newLink.id || hostIds[ol.id]) return;
        var gl = autoLinkForGeom(pg, ol);
        var pts = principalLinkPolyline(pg, gl, pendingSplicesById);
        if (pts && pts.length > 1) out.push(pts);
      }
      (pg.links || []).forEach(consider);
      (pendingLinksByPage[pg.id] || []).forEach(consider);
      return out;
    }
    function assignNewAutoLinkOffset(pg, link) {
      link.offset = principalPickAutoLinkOffsetFor(pg, link, autoOtherPolylines(pg, link));
    }
    var anchorUseByPage = {};
    var pageAnchorUse = function (pg) {
      if (!anchorUseByPage[pg.id]) {
        var au = {};
        (pg.links || []).forEach(function (l) {
          if (!l) return;
          if (l.a && l.a.c != null && l.a.edge && typeof l.a.t === 'number') (au[l.a.c + '|' + l.a.edge] || (au[l.a.c + '|' + l.a.edge] = [])).push(l.a.t);
          if (l.b && l.b.c != null && l.b.edge && typeof l.b.t === 'number') (au[l.b.c + '|' + l.b.edge] || (au[l.b.c + '|' + l.b.edge] = [])).push(l.b.t);
        });
        anchorUseByPage[pg.id] = au;
      }
      return anchorUseByPage[pg.id];
    };
    var kept = 0, skipped = 0, cross = 0, splicedCount = 0;
    var pendingBranches = [];
    rootWires.forEach(function (w) {
      if (!w || !w.id || !w.a || !w.b) return;
      if (usedWireGlobal[w.id]) { kept++; return; }
      var aTap = !!(w.a && w.a.w), bTap = !!(w.b && w.b.w);
      if (aTap || bTap) {
        if (aTap && bTap) { skipped++; return; }
        pendingBranches.push(w);
        return;
      }
      var hostsA = allPageComps[w.a.c], hostsB = allPageComps[w.b.c];
      if (!hostsA || !hostsA.length || !hostsB || !hostsB.length) { skipped++; return; }
      if (w.a.c === w.b.c) {
        var hS = hostsA[0];
        if (!hS || !hS.page || !hS.comp || principalIsGroundLug(hS.comp)) { skipped++; return; }
        var pgS = hS.page, cS = hS.comp;
        usedWireGlobal[w.id] = true;
        var auS = pageAnchorUse(pgS);
        var edgeS = principalPickLoopEdge(cS, pgS);
        var taS = principalPickAnchorT(cS, edgeS, auS);
        var tbS = principalPickAnchorT(cS, edgeS, auS);
        var selfLink = { id: uid('l'), a: { c: cS.id, edge: edgeS, t: taS }, b: { c: cS.id, edge: edgeS, t: tbS }, wireId: w.id };
        assignNewAutoLinkOffset(pgS, selfLink);
        additions.push({ page: pgS, link: selfLink });
        addPendingAutoLink(pgS, selfLink);
        if (!placementsByWire[w.id]) placementsByWire[w.id] = [];
        placementsByWire[w.id].push({ page: pgS, link: selfLink });
        return;
      }
      if (identicalComponentPage(hostsA, hostsB)) { skipped++; return; }
      usedWireGlobal[w.id] = true;
      var shared = sharedHostPair(hostsA, hostsB);
      if (shared) {
        var pg = shared.a.page;
        var ca = shared.a.comp, cb = shared.b.comp;
        if (ca.id === cb.id) { skipped++; return; }
        var anchorUse = pageAnchorUse(pg);
        var usedWirePage = {};
        (pg.links || []).forEach(function (l) { if (l && l.wireId) usedWirePage[l.wireId] = true; });
        if (usedWirePage[w.id]) { kept++; return; }
        var ep = principalAutoEdgePair(ca, cb);
        var ta = principalIsGroundLug(ca) ? 0.5 : principalPickAnchorT(ca, ep.a, anchorUse);
        var tb = principalIsGroundLug(cb) ? 0.5 : principalPickAnchorT(cb, ep.b, anchorUse);
        var linkShared = { id: uid('l'), a: { c: ca.id, edge: ep.a, t: ta }, b: { c: cb.id, edge: ep.b, t: tb }, wireId: w.id };
        assignNewAutoLinkOffset(pg, linkShared);
        additions.push({ page: pg, link: linkShared });
        addPendingAutoLink(pg, linkShared);
        if (!placementsByWire[w.id]) placementsByWire[w.id] = [];
        placementsByWire[w.id].push({ page: pg, link: linkShared });
        return;
      }
      var pair = autoCrossPagePair(w, hostsA, hostsB, totalPages, allPageComps, usedWireGlobal, pageAnchorUse);
      if (pair) {
        assignNewAutoLinkOffset(pair.pageA, pair.linkA);
        assignNewAutoLinkOffset(pair.pageB, pair.linkB);
        additions.push({ page: pair.pageA, link: pair.linkA });
        additions.push({ page: pair.pageB, link: pair.linkB });
        addPendingAutoLink(pair.pageA, pair.linkA);
        addPendingAutoLink(pair.pageB, pair.linkB);
        if (!placementsByWire[w.id]) placementsByWire[w.id] = [];
        placementsByWire[w.id].push({ page: pair.pageA, link: pair.linkA }, { page: pair.pageB, link: pair.linkB });
        cross++;
      } else skipped++;
    });
    var spliceUse = {};
    var guard = 0;
    while (pendingBranches.length && guard++ < 8) {
      var nextPending = [];
      pendingBranches.forEach(function (w) {
        var tapEp = (w.a && w.a.w) ? w.a : ((w.b && w.b.w) ? w.b : null);
        var compEp = (w.a && w.a.c) ? w.a : ((w.b && w.b.c) ? w.b : null);
        if (!tapEp || !compEp) { skipped++; return; }
        var hostWireId = tapEp.w;
        var hostPlaces = placementsByWire[hostWireId];
        if (!hostPlaces || !hostPlaces.length) { nextPending.push(w); return; }
        var chosen = null, chosenComp = null;
        for (var hi = 0; hi < hostPlaces.length; hi++) {
          var hp = hostPlaces[hi];
          var srcC = null;
          ((hp.page.components) || []).forEach(function (c) { if (!srcC && c && c.fromId === compEp.c) srcC = c; });
          if (srcC) { chosen = hp; chosenComp = srcC; break; }
        }
        if (!chosen || !chosenComp) { nextPending.push(w); return; }
        var pgB = chosen.page, hostLink = chosen.link;
        var hostPts = principalLinkPolyline(pgB, autoLinkForGeom(pgB, hostLink), pendingSplicesById);
        if (!hostPts || hostPts.length < 2) { nextPending.push(w); return; }
        var u = principalAutoSpliceU(pgB, hostLink, spliceUse);
        var pt = principalLinkPointAtU(hostPts, u);
        if (!pt) { nextPending.push(w); return; }
        var auB = pageAnchorUse(pgB);
        var edgeB = principalEdgeTowardPoint(chosenComp, pt);
        var tB = principalPickAnchorT(chosenComp, edgeB, auB);
        var anchorB = principalEdgeAnchor(chosenComp, edgeB, tB);
        var dxB = anchorB.x - pt.x, dyB = anchorB.y - pt.y, lenB = Math.sqrt(dxB * dxB + dyB * dyB) || 1;
        var spB = { id: uid('sp'), linkId: hostLink.id, u: Math.round(u * 10000) / 10000, x: round1(pt.x), y: round1(pt.y) };
        var branchLink = {
          id: uid('l'), a: { c: chosenComp.id, edge: edgeB, t: tB },
          b: { sp: spB.id, nx: Math.round(dxB / lenB * 1000) / 1000, ny: Math.round(dyB / lenB * 1000) / 1000 },
          wireId: w.id
        };
        pendingSplicesById[spB.id] = spB;
        assignNewAutoLinkOffset(pgB, branchLink);
        usedWireGlobal[w.id] = true;
        additions.push({ page: pgB, link: branchLink, splice: spB });
        addPendingAutoLink(pgB, branchLink);
        if (!placementsByWire[w.id]) placementsByWire[w.id] = [];
        placementsByWire[w.id].push({ page: pgB, link: branchLink });
        splicedCount++;
      });
      pendingBranches = nextPending;
    }
    if (pendingBranches.length) skipped += pendingBranches.length;
    if (!additions.length && !relanePlan.length) {
      if (kept > 0) toast('Все провода уже подключены: ' + kept, 'ok');
      else if (skipped > 0) toast('Нечего подключать: не хватает компонентов на листах (' + skipped + ')', 'err');
      else toast('В проекте нет проводов для автоподключения', 'err');
      return;
    }
    pushHistory();
    relanePlan.forEach(function (it) { if (it && it.link) it.link.offset = it.offset; });
    additions.forEach(function (ad) {
      if (!Array.isArray(ad.page.links)) ad.page.links = [];
      ad.page.links.push(ad.link);
      if (ad.splice) {
        if (!Array.isArray(ad.page.splices)) ad.page.splices = [];
        ad.page.splices.push(ad.splice);
      }
    });
    renderAll();
    pushHistoryAfter();
    scheduleAutosave();
    var msg = additions.length
      ? 'Автоподключение: добавлено ' + additions.length + ' ' + grpPlural(additions.length, 'связь', 'связи', 'связей')
      : 'Автоподключение: трассы разведены';
    if (relanePlan.length) msg += ' · разведено ' + relanePlan.length;
    if (splicedCount) msg += ' · сросток ' + splicedCount;
    if (cross) msg += ' · между листами ' + cross;
    if (kept) msg += ' · уже было ' + kept;
    if (skipped) msg += ' · пропущено ' + skipped;
    toast(msg, 'ok');
  }
  function identicalComponentPage(hostsA, hostsB) {
    if (hostsA.length !== hostsB.length || !hostsA.length) return false;
    for (var i = 0; i < hostsA.length; i++) if (hostsA[i].comp.id !== hostsB[i].comp.id) return false;
    return true;
  }
  function sharedHostPair(hostsA, hostsB) {
    for (var i = 0; i < hostsA.length; i++) {
      for (var j = 0; j < hostsB.length; j++) if (hostsA[i].page.id === hostsB[j].page.id) return { a: hostsA[i], b: hostsB[j] };
    }
    return null;
  }
  function autoCrossPagePair(w, hostsA, hostsB, totalPages, allPageComps, usedWireGlobal, pageAnchorUse) {
    var hA = hostsA[0], hB = hostsB[0];
    var pageA = hA.page, pageB = hB.page;
    if (!pageA || !pageB || pageA.id === pageB.id) return null;
    var ca = hA.comp, cb = hB.comp;
    var loseSide = principalFacingEdge(ca, centerOf(pageB));
    var enterSide = oppositeSide(loseSide);
    var auA = pageAnchorUse ? pageAnchorUse(pageA) : {};
    var auB = pageAnchorUse ? pageAnchorUse(pageB) : {};
    var tA = principalIsGroundLug(ca) ? 0.5 : principalPickBreakAnchorT(ca, loseSide, auA, pageA, loseSide);
    var tB = principalIsGroundLug(cb) ? 0.5 : principalPickBreakAnchorT(cb, enterSide, auB, pageB, enterSide);
    var hApx = principalCompH(ca), hBpx = principalCompH(cb);
    var yA = round1(ca.y + tA * hApx);
    var yB = round1(cb.y + tB * hBpx);
    var inBreak = principalAddBreak(pageA, loseSide, yA, w.id, 'in', null);
    if (!inBreak) return null;
    var inJ = principalJunctionById(inBreak.junctionId);
    if (!inJ) return null;
    var outBreak = principalAddBreak(pageB, enterSide, yB, w.id, 'out', inJ.id);
    if (!outBreak) return null;
    var linkA = { id: uid('l'), a: { c: ca.id, edge: loseSide, t: tA }, b: { brk: inBreak.id }, wireId: w.id };
    var linkB = { id: uid('l'), a: { brk: outBreak.id }, b: { c: cb.id, edge: enterSide, t: tB }, wireId: w.id };
    return { pageA: pageA, linkA: linkA, pageB: pageB, linkB: linkB };
  }
  function centerOf(page) {
    return { x: P_SHEET_W / 2, y: P_SHEET_H / 2 };
  }
  function oppositeSide(side) { return side === 'R' ? 'L' : 'R'; }
  function pickEdgeY(c, edge) {
    var h = principalCompH(c), w = principalCompW(c);
    if (edge === 'L' || edge === 'R') return round1(c.y + h / 2);
    return round1(c.x + w / 2);
  }
  function principalRemoveJunction(jid) {
    if (!jid) return;
    var root = principalRoot();
    var pr = root && root.principal;
    if (!pr) return;
    var breakIds = {};
    (pr.pages || []).forEach(function (pg) {
      (pg.breaks || []).forEach(function (b) { if (b && b.junctionId === jid) breakIds[b.id] = true; });
    });
    (pr.pages || []).forEach(function (pg) {
      if (Array.isArray(pg.breaks)) pg.breaks = pg.breaks.filter(function (b) { return !(b && b.junctionId === jid); });
      if (Array.isArray(pg.links)) pg.links = pg.links.filter(function (l) {
        if (!l) return false;
        if (l.a && l.a.brk && breakIds[l.a.brk]) return false;
        if (l.b && l.b.brk && breakIds[l.b.brk]) return false;
        return true;
      });
    });
    pr.junctions = (pr.junctions || []).filter(function (j) { return j && j.id !== jid; });
  }
  function principalDeleteSelection() {
    var keys = Object.keys(state.sel || {}).filter(function (k) { return !!state.sel[k]; });
    if (!keys.length) return;
    pushHistory();
    var removedCompIds = {};
    var removedLinkIds = {};
    var removedSpliceIds = {};
    var touchedBreakIds = {};
    keys.forEach(function (k) {
      if (principalLinkById(project, k)) { removedLinkIds[k] = true; return; }
      if (principalSpliceById(project, k)) { removedSpliceIds[k] = true; return; }
      if (principalCompById(project, k)) removedCompIds[k] = true;
    });
    if (Object.keys(removedCompIds).length) {
      project.components = project.components.filter(function (c) { return !removedCompIds[c.id]; });
      (project.links || []).forEach(function (l) {
        if (!l) return;
        if ((l.a && l.a.c && removedCompIds[l.a.c]) || (l.b && l.b.c && removedCompIds[l.b.c])) removedLinkIds[l.id] = true;
      });
    }
    var guard = 0, changed = true;
    while (changed && guard++ < 40) {
      changed = false;
      (project.splices || []).forEach(function (sp) {
        if (sp && !removedSpliceIds[sp.id] && removedLinkIds[sp.linkId]) { removedSpliceIds[sp.id] = true; changed = true; }
      });
      (project.links || []).forEach(function (l) {
        if (!l || removedLinkIds[l.id]) return;
        if ((l.a && l.a.sp && removedSpliceIds[l.a.sp]) || (l.b && l.b.sp && removedSpliceIds[l.b.sp])) { removedLinkIds[l.id] = true; changed = true; }
      });
    }
    (project.links || []).forEach(function (l) {
      if (!l || !removedLinkIds[l.id]) return;
      if (l.a && l.a.brk) touchedBreakIds[l.a.brk] = true;
      if (l.b && l.b.brk) touchedBreakIds[l.b.brk] = true;
    });
    project.links = (project.links || []).filter(function (l) { return l && !removedLinkIds[l.id]; });
    project.splices = (project.splices || []).filter(function (sp) { return sp && !removedSpliceIds[sp.id] && !removedLinkIds[sp.linkId]; });
    if (Object.keys(touchedBreakIds).length) {
      var jids = {};
      (project.breaks || []).forEach(function (b) { if (b && touchedBreakIds[b.id] && b.junctionId) jids[b.junctionId] = true; });
      Object.keys(jids).forEach(function (jid) { principalRemoveJunction(jid); });
      project.breaks = project.breaks.filter(function (b) { return !touchedBreakIds[b.id]; });
    }
    state.sel = {};
    state.principalDraft = null;
    state.principalHoverEdge = null;
    state.principalBreakHover = null;
    state.principalLinkHover = null;
    renderAll();
    pushHistoryAfter();
    scheduleAutosave();
  }
  function startPrincipalDrag(e, id) {
    var c = principalCompById(project, id);
    if (!c) return;
    var p = fromEvent(e);
    state.preDrag = serialize();
    state.drag = { type: 'pcomp', id: id, origX: c.x, origY: c.y, start: p, moved: false, appDX: 0, appDY: 0 };
    try { boardEl.setPointerCapture(e.pointerId); } catch (err) { }
  }
  function startPrincipalLinkDrag(e, id) {
    var l = principalLinkById(project, id);
    if (!l) return;
    var epA = (l.a && l.a.c) ? l.a : ((l.b && l.b.c) ? l.b : null);
    var ca = epA ? principalCompById(project, epA.c) : null;
    if (!ca) return;
    var a = principalEdgeAnchor(ca, epA.edge, epA.t);
    var p = fromEvent(e);
    state.preDrag = serialize();
    state.drag = {
      type: 'plink', id: id, start: p, moved: false,
      rawOffset: Number(l.offset) || 0,
      axis: Math.abs(a.nx) > 0.5 ? 'x' : 'y'
    };
    try { boardEl.setPointerCapture(e.pointerId); } catch (err) { }
  }
  function principalApplyResize(c, handle, orig, dx, dy) {
    var a = principalArea(project);
    var x0 = orig.x, y0 = orig.y, x1 = orig.x + orig.w, y1 = orig.y + orig.h;
    var nx0 = x0, ny0 = y0, nx1 = x1, ny1 = y1;
    if (handle.indexOf('w') >= 0) nx0 = clamp(snap(x0 + dx), a.x0, x1 - P_BLOCK_MIN_W);
    if (handle.indexOf('e') >= 0) nx1 = clamp(snap(x1 + dx), x0 + P_BLOCK_MIN_W, a.x1);
    if (handle.indexOf('n') >= 0) ny0 = clamp(snap(y0 + dy), a.y0, y1 - P_BLOCK_MIN_H);
    if (handle.indexOf('s') >= 0) ny1 = clamp(snap(y1 + dy), y0 + P_BLOCK_MIN_H, a.y1);
    c.x = nx0; c.y = ny0;
    c.bw = Math.max(P_BLOCK_MIN_W, nx1 - nx0);
    c.bh = Math.max(P_BLOCK_MIN_H, ny1 - ny0);
  }
  function principalDown(e) {
    if (e.button === 2) return;
    var p = fromEvent(e);
    var mmWire = state.mouseMode === 'wire';
    if (state.principalBendDraft) {
      commitPrincipalBendDraft();
      return;
    }
    var resizeEl = e.target.closest ? e.target.closest('[data-presize]') : null;
    if (resizeEl && !state.principalDraft && mmWire) return; /* W: размеры блока — только в режиме V */
    if (resizeEl && !state.principalDraft) {
      var cidR = resizeEl.getAttribute('data-pcid');
      var cR = principalCompById(project, cidR);
      if (cR) {
        state.preDrag = serialize();
        state.drag = {
          type: 'presize', id: cidR, handle: resizeEl.getAttribute('data-presize'),
          orig: { x: cR.x, y: cR.y, w: principalCompW(cR), h: principalCompH(cR) },
          start: p, moved: false
        };
        try { boardEl.setPointerCapture(e.pointerId); } catch (err) { }
      }
      return;
    }
    /* перепривязка связи к другому контакту блока (drag маркера) — только в режиме W */
    var tagEl = e.target.closest ? e.target.closest('[data-ptag]') : null;
    if (tagEl && !state.principalDraft && mmWire) {
      var tagLid = tagEl.getAttribute('data-ptag');
      var tagSide = tagEl.getAttribute('data-ptag-side') || 'a';
      var tagLink = principalLinkById(project, tagLid);
      var tagEp = tagLink && tagLink[tagSide];
      if (tagEp && !tagEp.brk && principalCompById(project, tagEp.c)) {
        state.preDrag = serialize();
        state.drag = {
          type: 'ptag', id: tagLid, side: tagSide, compId: tagEp.c, edge: tagEp.edge || 'L',
          origT: tagEp.t == null ? 0.5 : tagEp.t, start: p, moved: false
        };
        try { boardEl.setPointerCapture(e.pointerId); } catch (err) { }
        return;
      }
    }
    /* начало новой связи с края блока (трассировка) — только в режиме W */
    var edgeEl = mmWire ? (e.target.closest ? e.target.closest('[data-pedge]') : null) : null;
    var brkEl = e.target.closest ? e.target.closest('[data-pbrk]') : null;
    if (state.principalDraft) {
      if (edgeEl) finishPrincipalLink(edgeEl.getAttribute('data-pcid'), edgeEl.getAttribute('data-pedge'), p);
      else if (brkEl) finishPrincipalLinkToBreak(brkEl.getAttribute('data-pbrk'), p);
      else {
        var spDraftEl = !state.principalDraft.a.brk && e.target.closest ? e.target.closest('[data-psplice]') : null;
        if (spDraftEl) { finishPrincipalLinkToSplice(null, spDraftEl.getAttribute('data-psplice')); return; }
        var lhNow = !state.principalDraft.a.brk ? (state.principalLinkHover && state.principalLinkHover.id ? state.principalLinkHover : principalFindLinkNear(p.x, p.y)) : null;
        if (lhNow) { finishPrincipalLinkToSplice(lhNow); return; }
        var bSide = principalBorderSide(p.x, p.y);
        if (bSide) {
          var wId = null;
          var dC = null;
          if (state.principalDraft && state.principalDraft.a) {
            if (state.principalDraft.a.brk) {
              var srcBk = principalBreakById(project, state.principalDraft.a.brk);
              if (srcBk) wId = srcBk.wireId;
            } else {
              dC = principalCompById(project, state.principalDraft.a.c);
              if (dC && dC.fromId) {
                var rootW = principalRootForPage(project) || hostProject || {};
                for (var wi = 0; wi < (rootW.wires || []).length; wi++) {
                  var ww = rootW.wires[wi];
                  if (ww && ww.a && ww.b && (ww.a.c === dC.fromId || ww.b.c === dC.fromId)) { wId = ww.id; break; }
                }
              }
            }
          }
          var nb = principalCreateBreakAt(bSide, p.y, wId);
          if (nb) finishPrincipalLinkToBreak(nb.id, p);
        } else {
          var clickBlock = e.target.closest ? e.target.closest('[data-pcomp]') : null;
          var inSheetFree = p.x >= P_FRAME && p.x <= P_SHEET_W - P_FRAME && p.y >= P_DRAW_TOP && p.y <= P_SHEET_H - P_FRAME;
          if (state.principalDraft && state.principalDraft.a && state.principalDraft.a.c && !clickBlock && inSheetFree) {
            finishPrincipalLinkToFree(p);
          } else {
            state.principalDraft = null; state.principalHoverEdge = null; state.principalBreakHover = null; state.principalLinkHover = null; renderPrincipal();
          }
        }
      }
      return;
    }
    if (brkEl) {
      var brkIdD = brkEl.getAttribute('data-pbrk');
      var bkkD = principalBreakById(project, brkIdD);
      if (bkkD) {
        state.preDrag = serialize();
        state.drag = { type: 'pbreak', id: brkIdD, start: p, origY: bkkD.y, moved: false };
        try { boardEl.setPointerCapture(e.pointerId); } catch (err) { }
      }
      return;
    }
    if (edgeEl) {
      startPrincipalDraft(edgeEl.getAttribute('data-pcid'), edgeEl.getAttribute('data-pedge'), p);
      try { boardEl.setPointerCapture(e.pointerId); } catch (err) { }
      return;
    }
    var pbendEl = e.target.closest ? e.target.closest('[data-plink-bend]') : null;
    if (pbendEl) {
      var pbl = principalLinkById(project, pbendEl.getAttribute('data-plink-bend'));
      var pbIdx = parseInt(pbendEl.getAttribute('data-bend-idx'), 10) || 0;
      if (pbl && Array.isArray(pbl.bends) && pbl.bends[pbIdx]) {
        var bb0 = pbl.bends[pbIdx];
        if (!e.shiftKey) { state.sel = {}; state.sel[pbl.id] = true; }
        state.preDrag = serialize();
        state.drag = { type: 'pbend', id: pbl.id, idx: pbIdx, raw: { x: bb0.x, y: bb0.y }, start: p, last: p, moved: false };
        renderPrincipal();
        renderInspector();
        try { boardEl.setPointerCapture(e.pointerId); } catch (err) { }
      }
      return;
    }
    var spEl = e.target.closest ? e.target.closest('[data-psplice]') : null;
    if (spEl) {
      var spid = spEl.getAttribute('data-psplice');
      if (e.shiftKey) { if (state.sel[spid]) delete state.sel[spid]; else state.sel[spid] = true; }
      else { state.sel = {}; state.sel[spid] = true; }
      renderPrincipal();
      renderInspector();
      return;
    }
    var freeEl = e.target.closest ? e.target.closest('[data-pfree]') : null;
    if (freeEl) {
      var flId = freeEl.getAttribute('data-pfree');
      var flSide = freeEl.getAttribute('data-pfree-side') || 'b';
      var flLink = principalLinkById(project, flId);
      var flEp = flLink && flLink[flSide];
      if (flLink && flEp && flEp.free) {
        if (e.shiftKey) { if (state.sel[flId]) delete state.sel[flId]; else state.sel[flId] = true; renderPrincipal(); renderInspector(); return; }
        state.sel = {}; state.sel[flId] = true;
        renderPrincipal();
        renderInspector();
        state.preDrag = serialize();
        state.drag = { type: 'pfree', id: flId, side: flSide, start: p, orig: { x: Number(flEp.free.x) || 0, y: Number(flEp.free.y) || 0 }, moved: false };
        try { boardEl.setPointerCapture(e.pointerId); } catch (err) { }
        return;
      }
    }
    var linkEl = e.target.closest ? e.target.closest('[data-plink]') : null;
    if (linkEl) {
      var lid = linkEl.getAttribute('data-plink');
      if (e.shiftKey) { if (state.sel[lid]) delete state.sel[lid]; else state.sel[lid] = true; renderPrincipal(); renderInspector(); return; }
      state.sel = {}; state.sel[lid] = true;
      renderPrincipal();
      renderInspector();
      startPrincipalLinkDrag(e, lid);
      return;
    }
    var blockEl = e.target.closest ? e.target.closest('[data-pcomp]') : null;
    if (blockEl && mmWire) return; /* W: блоки не двигаем и не выделяем — только связи */
    if (blockEl) {
      var id = blockEl.getAttribute('data-pcomp');
      if (e.shiftKey) { if (state.sel[id]) delete state.sel[id]; else state.sel[id] = true; }
      else if (!state.sel[id]) { state.sel = {}; state.sel[id] = true; }
      renderPrincipal();
      renderInspector();
      startPrincipalDrag(e, id);
      return;
    }
    var idleSide = principalBorderSide(p.x, p.y);
    if (idleSide && mmWire) {
      var free = principalFreeJunctions();
      var usable = free.filter(function (f) { return !principalJunctionUsedOnPage(f.junct.id, project); });
      if (usable.length) {
        openBreakPickModal(idleSide, p.y, usable);
        return;
      }
      toast('Нет свободных проводов, подошедших к границе на других листах. Сначала подведите провод к границе листа.', 'err');
      return;
    }
    if (!e.shiftKey) state.sel = {};
    state.principalDraft = null;
    state.principalHoverEdge = null;
    state.principalBreakHover = null;
    state.principalLinkHover = null;
    renderPrincipal();
    renderInspector();
    if (e.pointerType === 'touch') startPan(e);
  }
  function principalMove(e, w) {
    var d = state.drag;
    if (d && d.type === 'pan') {
      state.pan.x = d.ox + (e.clientX - d.sx);
      state.pan.y = d.oy + (e.clientY - d.sy);
      refreshTransform();
      return;
    }
    if (d && d.type === 'pfree') {
      var fl2 = principalLinkById(project, d.id);
      if (!fl2) { state.drag = null; return; }
      var fep2 = fl2[d.side];
      if (!fep2 || !fep2.free) { state.drag = null; return; }
      var fdx = w.x - d.start.x, fdy = w.y - d.start.y;
      if (!d.moved && (Math.abs(fdx) > 0.4 || Math.abs(fdy) > 0.4)) d.moved = true;
      if (!d.moved) return;
      var nfx = d.orig.x + fdx, nfy = d.orig.y + fdy;
      if (project.snap !== false) { nfx = snap(nfx); nfy = snap(nfy); }
      nfx = clamp(round1(nfx), P_FRAME + 12, P_SHEET_W - P_FRAME - 12);
      nfy = clamp(round1(nfy), P_DRAW_TOP + 8, P_SHEET_H - P_FRAME - 12);
      if (fep2.free.x !== nfx || fep2.free.y !== nfy) {
        fep2.free.x = nfx; fep2.free.y = nfy;
        var otherEp = fl2[d.side === 'a' ? 'b' : 'a'];
        var oa = principalLinkEndpoint(project, otherEp);
        if (oa) {
          var odx = oa.x - nfx, ody = oa.y - nfy;
          if (Math.abs(odx) >= Math.abs(ody)) { fep2.nx = odx >= 0 ? 1 : -1; fep2.ny = 0; }
          else { fep2.nx = 0; fep2.ny = ody >= 0 ? 1 : -1; }
        }
        renderPrincipal();
      }
      return;
    }
    if (d && d.type === 'plink') {
      var pl = principalLinkById(project, d.id);
      if (!pl) { state.drag = null; return; }
      var pdelta = d.axis === 'x' ? (w.x - d.start.x) : (w.y - d.start.y);
      if (!d.moved && Math.abs(pdelta) > 0.4) d.moved = true;
      if (!d.moved) return;
      var rawOff = d.rawOffset + pdelta;
      var nextOff = project.snap !== false ? snap(rawOff) : round1(rawOff);
      if (Math.abs(nextOff) < 0.01) nextOff = 0;
      if (pl.offset !== nextOff) {
        pl.offset = nextOff;
        renderPrincipal();
      }
      return;
    }
    if (d && d.type === 'pcomp') {
      var c = principalCompById(project, d.id);
      if (!c) { state.drag = null; return; }
      var dx = w.x - d.start.x, dy = w.y - d.start.y;
      if (project.snap !== false) { dx = snap(d.origX + dx) - d.origX; dy = snap(d.origY + dy) - d.origY; }
      if (!d.moved && (Math.abs(dx) > 0.4 || Math.abs(dy) > 0.4)) d.moved = true;
      if (dx !== d.appDX || dy !== d.appDY) {
        d.appDX = dx; d.appDY = dy;
        c.x = d.origX + dx; c.y = d.origY + dy;
        principalClampBlock(c, project);
        renderPrincipal();
      }
      return;
    }
    if (d && d.type === 'presize') {
      var c2 = principalCompById(project, d.id);
      if (!c2) { state.drag = null; return; }
      var rdx = w.x - d.start.x, rdy = w.y - d.start.y;
      if (!d.moved && (Math.abs(rdx) > 0.3 || Math.abs(rdy) > 0.3)) d.moved = true;
      if (!d.moved) return;
      principalApplyResize(c2, d.handle, d.orig, rdx, rdy);
      renderPrincipal();
      return;
    }
    if (d && d.type === 'ptag') {
      var tl = principalLinkById(project, d.id);
      if (!tl) { state.drag = null; return; }
      var tEp = tl[d.side];
      if (!tEp || tEp.brk) { state.drag = null; return; }
      var tc2 = principalCompById(project, tEp.c);
      if (!tc2) { state.drag = null; return; }
      var ddx = w.x - d.start.x, ddy = w.y - d.start.y;
      if (!d.moved && (Math.abs(ddx) > 0.4 || Math.abs(ddy) > 0.4)) d.moved = true;
      if (!d.moved) return;
      var nearEdge = principalNearestEdgePoint(tc2, w.x, w.y);
      var newEdge = nearEdge.edge;
      var newT = Math.round(clamp(nearEdge.t, 0.06, 0.94) * 20) / 20;
      if (tEp.edge !== newEdge || tEp.t !== newT) { tEp.edge = newEdge; tEp.t = newT; renderPrincipal(); }
      return;
    }
    if (d && d.type === 'pbend') {
      var pbl2 = principalLinkById(project, d.id);
      if (!pbl2 || !Array.isArray(pbl2.bends) || !pbl2.bends[d.idx]) { state.drag = null; return; }
      var pdxb = w.x - d.start.x, pdyb = w.y - d.start.y;
      if (!d.moved && (Math.abs(pdxb) > 0.4 || Math.abs(pdyb) > 0.4)) d.moved = true;
      if (!d.moved) return;
      var bb2 = pbl2.bends[d.idx];
      var nbx = d.raw.x + pdxb, nby = d.raw.y + pdyb;
      if (project.snap !== false) { nbx = snap(nbx); nby = snap(nby); }
      nbx = round1(nbx); nby = round1(nby);
      if (bb2.x !== nbx || bb2.y !== nby) { bb2.x = nbx; bb2.y = nby; renderPrincipal(); }
      return;
    }
    if (d && d.type === 'pbreak') {
      var bk2 = principalBreakById(project, d.id);
      if (!bk2) { state.drag = null; return; }
      var bdy = w.y - d.start.y;
      if (!d.moved && Math.abs(bdy) > 0.4) d.moved = true;
      if (!d.moved) return;
      var ny = clamp(round1(d.origY + bdy), P_DRAW_TOP, P_SHEET_H - P_FRAME - 30);
      if (bk2.y !== ny) { bk2.y = ny; renderPrincipal(); }
      return;
    }
    if (state.principalDraft && !d) {
      var pDr = state.principalDraft;
      state.principalHoverEdge = principalFindEdgeNear(w.x, w.y, pDr.a);
      state.principalBreakHover = principalFindBreakNear(w.x, w.y, pDr.a.brk || null);
      state.principalLinkHover = (!state.principalHoverEdge && !state.principalBreakHover && !pDr.a.brk) ? principalFindLinkNear(w.x, w.y) : null;
      renderPrincipal();
    }
    if (!d && state.principalBendDraft) {
      var pbd = state.principalBendDraft;
      var bx = w.x, by = w.y;
      if (project.snap !== false) { bx = snap(bx); by = snap(by); }
      pbd.x = round1(bx); pbd.y = round1(by);
      renderPrincipal();
    }
  }
  function principalUp(e) {
    var d = state.drag;
    if (!d) return;
    if (d.type === 'pcomp' || d.type === 'presize' || d.type === 'plink' || d.type === 'ptag' || d.type === 'pbend' || d.type === 'pfree') {
      if (d.moved) recordDrag(); else state.preDrag = null;
      state.drag = null;
      renderPrincipal();
      renderInspector();
      return;
    }
    if (d.type === 'pbreak') {
      if (d.moved) {
        recordDrag();
        state.drag = null;
        renderPrincipal();
        renderInspector();
        return;
      }
      var bId = d.id;
      state.drag = null;
      state.preDrag = null;
      /* клик по переходу не начинает маршрут. Двойной быстрый клик — переход на лист-адресат;
         одиночный — выделить переход, повторный — снять выделение */
      var nowB = Date.now();
      if (_pBrkLastClick && _pBrkLastClick.id === bId && nowB - _pBrkLastClick.t < 420) {
        _pBrkLastClick = null;
        principalNavigateBreak(bId);
        return;
      }
      _pBrkLastClick = { id: bId, t: nowB };
      var bKey = 'bk:' + bId;
      if (state.sel && state.sel[bKey]) state.sel = {};
      else { state.sel = {}; state.sel[bKey] = true; }
      renderPrincipal();
      renderInspector();
      return;
    }
    if (d.type === 'pan') {
      boardEl.classList.remove('panning');
      state.drag = null;
    }
  }

  /* ===================== принципиальная схема: листы и компоненты ===================== */
  function renderPrincipalPages() {
    var host = $('#principalPages');
    if (!host) return;
    if (!hostProject) { host.innerHTML = ''; return; }
    var pr = ensurePrincipal(hostProject);
    var html = '';
    var pageNo = 0;
    pr.assemblies.forEach(function (asm) {
      var pagesIn = pr.pages.filter(function (p) { return p.assemblyId === asm.id; });
      var activeAsm = pr.activeAssemblyId === asm.id;
      html += '<div class="pa-group' + (activeAsm ? ' active-asm' : '') + '" data-pa-id="' + esc(asm.id) + '">';
      if (state.assemblyRenaming === asm.id) {
        html += '<div class="pa-head pa-edit">' +
          '<input class="pp-input" id="ppAsmRenameInput" data-pa-input="' + esc(asm.id) + '" value="' + esc(asm.name) + '" maxlength="60" spellcheck="false">' +
          '<button class="pp-ok" type="button" data-pa-save="' + esc(asm.id) + '">OK</button></div>';
      } else {
        html += '<div class="pa-head">' +
          '<button class="pa-head-main" type="button" data-pa-open="' + esc(asm.id) + '" title="Открыть сборку «' + esc(asm.name) + '»">' +
            '<span class="pa-name">' + esc(asm.name) + '</span><span class="pa-count">' + pagesIn.length + '</span>' +
          '</button>' +
          '<div class="pa-acts">' +
            '<button class="pp-act pa-add-page" type="button" data-pa-add-page="' + esc(asm.id) + '" title="Добавить лист в сборку">+</button>' +
            '<button class="pp-act" type="button" data-pa-rename="' + esc(asm.id) + '" title="Переименовать сборку"><svg viewBox="0 0 14 14"><path d="M9.5 2.5l2 2L5 11H3V9z"/><path d="M8 4l2 2"/></svg></button>' +
            (pr.assemblies.length > 1 ? '<button class="pp-act pp-del" type="button" data-pa-delete="' + esc(asm.id) + '" title="Удалить сборку">×</button>' : '') +
          '</div></div>';
      }
      if (!pagesIn.length) {
        html += '<div class="pa-empty">Нет листов — нажмите «+»</div>';
      } else {
        pagesIn.forEach(function (pg) {
          pageNo++;
          var active = pg.id === pr.activeId;
          var meta = pg.components.length + ' комп.' + ((pg.links && pg.links.length) ? ' · ' + pg.links.length + ' связ.' : '');
          if (state.pageRenaming === pg.id) {
            html += '<div class="pp-item active" data-pp-id="' + esc(pg.id) + '"><div class="pp-edit">' +
              '<input class="pp-input" id="ppRenameInput" data-pp-input="' + esc(pg.id) + '" value="' + esc(pg.name) + '" maxlength="60" spellcheck="false">' +
              '<button class="pp-ok" type="button" data-pp-save="' + esc(pg.id) + '">OK</button></div></div>';
          } else {
            html += '<div class="pp-item' + (active ? ' active' : '') + '" data-pp-id="' + esc(pg.id) + '">' +
              '<button class="pp-main" type="button" data-pp-open="' + esc(pg.id) + '" title="Открыть лист «' + esc(pg.name) + '»">' +
                '<span class="pp-num">' + pageNo + '</span>' +
                '<span class="pp-text"><span class="pp-name">' + esc(pg.name) + '</span><span class="pp-meta">' + esc(meta) + '</span></span>' +
              '</button>' +
              '<div class="pp-acts">' +
                '<button class="pp-act" type="button" data-pp-rename="' + esc(pg.id) + '" title="Переименовать лист"><svg viewBox="0 0 14 14"><path d="M9.5 2.5l2 2L5 11H3V9z"/><path d="M8 4l2 2"/></svg></button>' +
                (pr.pages.length > 1 ? '<button class="pp-act pp-del" type="button" data-pp-delete="' + esc(pg.id) + '" title="Удалить лист">×</button>' : '') +
              '</div></div>';
          }
        });
      }
      html += '</div>';
    });
    host.innerHTML = html;
  }
  function focusAssemblyRename() {
    var inp = document.getElementById('ppAsmRenameInput');
    if (!inp) return;
    inp.focus();
    try { inp.select(); } catch (e) { }
  }
  function commitPrincipalAssemblyRename(id) {
    if (!hostProject || state.assemblyRenaming !== id) return;
    var inp = document.getElementById('ppAsmRenameInput');
    var val = inp ? inp.value : '';
    state.assemblyRenaming = null;
    renamePrincipalAssembly(id, val);
    renderPrincipalPages();
  }
  function renamePrincipalAssembly(id, name) {
    if (!hostProject) return;
    var pr = ensurePrincipal(hostProject);
    var asm = null;
    pr.assemblies.forEach(function (a) { if (a.id === id) asm = a; });
    if (!asm) return;
    var nm = String(name == null ? '' : name).trim() || asm.name;
    if (nm === asm.name) return;
    pushHistory();
    asm.name = nm;
    renderAll();
    pushHistoryAfter();
    scheduleAutosave();
  }
  function selectPrincipalAssembly(id) {
    if (!hostProject) return;
    var pr = ensurePrincipal(hostProject);
    var asm = null;
    pr.assemblies.forEach(function (a) { if (a.id === id) asm = a; });
    if (!asm) return;
    var first = null;
    pr.pages.forEach(function (p) { if (!first && p.assemblyId === asm.id) first = p; });
    if (first && first.id !== pr.activeId) { selectPrincipalPage(first.id); return; }
    if (pr.activeAssemblyId !== asm.id) { pr.activeAssemblyId = asm.id; projectDirty = true; scheduleAutosave(); }
    renderPrincipalPages();
  }
  function deletePrincipalAssembly(id) {
    if (!hostProject) return;
    var pr = ensurePrincipal(hostProject);
    if (pr.assemblies.length <= 1) { toast('Нельзя удалить единственную сборку', 'err'); return; }
    var idx = -1;
    for (var i = 0; i < pr.assemblies.length; i++) if (pr.assemblies[i].id === id) { idx = i; break; }
    if (idx < 0) return;
    savePrincipalView();
    pushHistory();
    var target = pr.assemblies[idx === 0 ? 1 : idx - 1];
    pr.pages.forEach(function (p) { if (p.assemblyId === id) p.assemblyId = target.id; });
    pr.assemblies.splice(idx, 1);
    state.assemblyRenaming = null;
    ensurePrincipal(hostProject);
    if (project && pr.pages.indexOf(project) >= 0) pr.activeId = project.id;
    else { project = principalActivePage(hostProject); pr.activeId = project && project.id; }
    pr.activeAssemblyId = (project && project.assemblyId) || target.id;
    renderAll();
    pushHistoryAfter();
    scheduleAutosave();
    toast('Сборка удалена · листы перенесены в «' + target.name + '»', 'ok');
  }
  function focusPrincipalRename() {
    var inp = document.getElementById('ppRenameInput');
    if (!inp) return;
    inp.focus();
    try { inp.select(); } catch (e) { }
  }
  function commitPrincipalRename(id) {
    if (!hostProject || state.pageRenaming !== id) return;
    var inp = document.getElementById('ppRenameInput');
    var val = inp ? inp.value : '';
    state.pageRenaming = null;
    renamePrincipalPage(id, val);
    renderPrincipalPages();
  }
  function renamePrincipalPage(id, name) {
    if (!hostProject) return;
    var pg = principalPageById(hostProject, id);
    if (!pg) return;
    var nm = String(name == null ? '' : name).trim() || pg.name;
    if (nm === pg.name) return;
    pushHistory();
    pg.name = nm;
    pg.title = nm;
    if (project === pg) project.title = nm;
    renderAll();
    pushHistoryAfter();
    scheduleAutosave();
  }
  function afterPrincipalPageSwitch(pg) {
    state.sel = {};
    state.wireDraft = null;
    state.bendDraft = null;
    state.hover = null;
    state.principalDraft = null;
    state.principalHoverEdge = null;
    state.principalBreakHover = null;
    state.principalLinkHover = null;
    state.principalBendDraft = null;
    state.assemblyRenaming = null;
    closeHPinout();
    closeQuickAdd();
    closeBreakPick();
    setTool('select');
    renderAll();
    if (pg && pg.view && typeof pg.view.zoom === 'number' && pg.view.pan) {
      state.zoom = clamp(pg.view.zoom, 0.2, 4);
      state.pan = { x: Number(pg.view.pan.x) || 0, y: Number(pg.view.pan.y) || 0 };
      refreshTransform();
      renderStatus();
    } else {
      fitView();
    }
  }
  function addPrincipalPage(asmId) {
    if (!hostProject) return null;
    var pr = ensurePrincipal(hostProject);
    var asm = null;
    var want = asmId || pr.activeAssemblyId || (project && project.assemblyId);
    pr.assemblies.forEach(function (a) { if (a.id === want) asm = a; });
    if (!asm) asm = pr.assemblies[0];
    pushHistory();
    savePrincipalView();
    var n = pr.pages.length + 1, name = 'Лист ' + n, used = {};
    pr.pages.forEach(function (p) { used[p.name] = true; });
    while (used[name]) { n++; name = 'Лист ' + n; }
    var pg = makePrincipalPage(hostProject, name);
    pg.assemblyId = asm.id;
    pr.pages.push(pg);
    ensurePrincipal(hostProject);
    pr.activeId = pg.id;
    pr.activeAssemblyId = asm.id;
    project = pg;
    syncPrincipalPageMeta();
    state.pageRenaming = null;
    state.assemblyRenaming = null;
    afterPrincipalPageSwitch(pg);
    pushHistoryAfter();
    scheduleAutosave();
    toast('Создан лист «' + name + '» · ' + asm.name, 'ok');
    return pg;
  }
  function addPrincipalAssembly() {
    if (!hostProject) return null;
    var pr = ensurePrincipal(hostProject);
    pushHistory();
    savePrincipalView();
    var n = pr.assemblies.length + 1, name = 'Сборка ' + n, used = {};
    pr.assemblies.forEach(function (a) { used[a.name] = true; });
    while (used[name]) { n++; name = 'Сборка ' + n; }
    var asm = { id: uid('asm'), name: name };
    pr.assemblies.push(asm);
    pr.activeAssemblyId = asm.id;
    state.assemblyRenaming = null;
    state.pageRenaming = null;
    renderPrincipalPages();
    renderPrincipalTray();
    renderInspector();
    pushHistoryAfter();
    scheduleAutosave();
    toast('Создана сборка «' + name + '». Добавьте листы кнопкой «+»', 'ok');
    return asm;
  }
  function selectPrincipalPage(id) {
    if (!hostProject) return;
    var pr = ensurePrincipal(hostProject);
    var pg = principalPageById(hostProject, id);
    if (!pg) return;
    var changed = pg.id !== pr.activeId;
    if (changed) savePrincipalView();
    pr.activeId = pg.id;
    pr.activeAssemblyId = pg.assemblyId || pr.activeAssemblyId;
    if (!changed) { renderPrincipalPages(); return; }
    project = pg;
    syncPrincipalPageMeta();
    state.pageRenaming = null;
    afterPrincipalPageSwitch(pg);
    projectDirty = true;
    scheduleAutosave();
  }
  function deletePrincipalPage(id) {
    if (!hostProject) return;
    var pr = ensurePrincipal(hostProject);
    if (pr.pages.length <= 1) { toast('Нельзя удалить единственный лист', 'err'); return; }
    var idx = -1;
    for (var i = 0; i < pr.pages.length; i++) if (pr.pages[i].id === id) { idx = i; break; }
    if (idx < 0) return;
    savePrincipalView();
    pushHistory();
    var wasActive = pr.activeId === id;
    pr.pages.splice(idx, 1);
    state.pageRenaming = null;
    if (wasActive) {
      var next = pr.pages[Math.min(idx, pr.pages.length - 1)];
      pr.activeId = next.id;
      pr.activeAssemblyId = next.assemblyId || pr.activeAssemblyId;
      project = next;
      syncPrincipalPageMeta();
      afterPrincipalPageSwitch(next);
    } else {
      renderAll();
    }
    pushHistoryAfter();
    scheduleAutosave();
    toast('Лист удалён · Ctrl+Z — вернуть', 'ok');
  }
  function principalHasPinId(comp, pid) {
    if (!comp || pid == null) return false;
    var def = LIB[comp.type];
    if (!def || !Array.isArray(def.pins)) return false;
    for (var i = 0; i < def.pins.length; i++) if (String(def.pins[i].id) === String(pid)) return true;
    return false;
  }
  function principalActivePinsOfMain(root, mc) {
    var out = {};
    if (!root || !mc) return out;
    (root.wires || []).forEach(function (w) {
      if (!w) return;
      [w.a, w.b].forEach(function (ep) {
        if (ep && ep.c === mc.id && ep.p != null && principalHasPinId(mc, ep.p)) out[String(ep.p)] = true;
      });
    });
    return out;
  }
  function principalFilledPinsMap(root) {
    var filled = {};
    if (!root || !root.principal) return filled;
    var pages = root.principal.pages || [];
    pages.forEach(function (pg) {
      (pg.links || []).forEach(function (l) {
        if (!l || !l.wireId) return;
        var bind = principalLinkBinding(pg, l);
        if (!bind || !bind.wire) return;
        ['a', 'b'].forEach(function (side) {
          var ep = l[side];
          if (!ep || ep.brk || ep.sp || !ep.c) return;
          var pc = principalCompById(pg, ep.c);
          if (!pc || !pc.fromId) return;
          var pinInfo = side === 'a' ? bind.pinA : bind.pinB;
          if (!pinInfo || pinInfo.id == null) return;
          if (!filled[pc.fromId]) filled[pc.fromId] = {};
          filled[pc.fromId][String(pinInfo.id)] = true;
        });
      });
    });
    return filled;
  }
  function principalCopiesOfMain(root, srcId) {
    var out = [];
    ((root && root.principal && root.principal.pages) || []).forEach(function (pg) {
      (pg.components || []).forEach(function (c) { if (c && c.fromId === srcId) out.push({ page: pg, comp: c }); });
    });
    return out;
  }
  function renderPrincipalTray() {
    if (!hostProject) return;
    var list = $('#ptList');
    var listLeft = $('#ptListLeft');
    var root = hostProject;
    var pr = ensurePrincipal(root);
    var main = root.components || [];
    var page = project;
    /* какие провода уже размещены/протрассированы на листах (включая переходы) */
    var routedWireIds = {};
    (pr.pages || []).forEach(function (pg) {
      (pg.links || []).forEach(function (l) { if (l && l.wireId) routedWireIds[l.wireId] = true; });
    });
    var anyActive = false;
    var rows = [];
    main.forEach(function (mc) {
      var def = LIB[mc.type];
      if (!def) return;
      var compWires = (root.wires || []).filter(function (w) {
        return w && ((w.a && w.a.c === mc.id) || (w.b && w.b.c === mc.id));
      });
      if (!compWires.length) return;
      anyActive = true;
      var remaining = compWires.filter(function (w) { return !routedWireIds[w.id]; });
      /* в списке остаются только компоненты, у которых ещё есть непротрассированные провода */
      if (!remaining.length) return;
      var copies = principalCopiesOfMain(root, mc.id);
      var curCopy = null, otherCopy = null;
      copies.forEach(function (cp) {
        if (cp.page === page) curCopy = cp;
        else if (!otherCopy) otherCopy = cp;
      });
      rows.push({ mc: mc, def: def, activeCount: compWires.length, freeCount: remaining.length, curCopy: curCopy, otherCopy: otherCopy });
    });
    var countEl = $('#ptCount');
    if (countEl) countEl.textContent = String(rows.length);
    var countLeft = $('#ptCountLeft');
    if (countLeft) countLeft.textContent = String(rows.length);
    if (!rows.length) {
      var msg;
      if (!main.length) msg = 'В основной схеме пока нет компонентов. Добавьте их на вкладке «Схема» — они появятся здесь.';
      else if (!anyActive) msg = 'На основной схеме нет задействованных контактов. Подключите провода на вкладке «Схема» — компоненты появятся здесь.';
      else msg = 'Все провода размещены на листах — компонентов для добавления не осталось.';
      if (list) list.innerHTML = '<div class="pt-empty">' + esc(msg) + '</div>';
      if (listLeft) listLeft.innerHTML = '<div class="pt-empty">' + esc(msg) + '</div>';
      return;
    }
    var html = '';
    rows.forEach(function (r) {
      var mc = r.mc, def = r.def;
      var curCopy = r.curCopy, otherCopy = r.otherCopy;
      var otherNo = otherCopy ? (pr.pages.indexOf(otherCopy.page) + 1) : 0;
      var baseTitle = ((mc.ref || '') + ' ' + (mc.name || def.name)).trim();
      var title, badge, badgeTitle;
      if (curCopy) {
        title = 'Открыть: ' + baseTitle + ' — уже на этом листе';
        badge = '✓';
        badgeTitle = 'Уже на этом листе';
      } else if (otherCopy) {
        title = 'Добавить копию на текущий лист: ' + baseTitle + ' (есть на листе «' + (otherCopy.page.name || ('Лист ' + otherNo)) + '»)';
        badge = '+';
        badgeTitle = 'Добавить копию на текущий лист';
      } else {
        title = 'Добавить на текущий лист: ' + baseTitle;
        badge = '+';
        badgeTitle = 'Добавить';
      }
      html += '<div class="pt-item' + (curCopy ? ' used' : '') + '" draggable="true" tabindex="0" role="button" data-pt-comp="' + esc(mc.id) + '" data-pt-copy="' + (curCopy ? esc(curCopy.page.id) : '') + '" title="' + esc(title) + '">' +
        '<span class="pt-illo">' + paletteSVG(mc.type) + '</span>' +
        '<span class="pt-info"><span class="pt-ref">' + esc(mc.ref || def.short || def.name) + '</span>' +
        '<span class="pt-name">' + esc(mc.name || def.name) + '</span>' +
        '<span class="pt-sub">' + esc(def.name + ' · своб. ' + r.freeCount + ' из ' + r.activeCount) + '</span></span>' +
        '<span class="pt-badge' + (curCopy ? '' : ' plus') + '" title="' + esc(badgeTitle) + '">' + esc(badge) + '</span>' +
        '</div>';
    });
    if (list) list.innerHTML = html;
    if (listLeft) listLeft.innerHTML = html;
  }
  function principalCopyComp(src) {
    var def = LIB[src.type];
    var dsz = principalDefaultBlockSize(src.type);
    var nc = {
      id: uid('c'), type: src.type, x: 0, y: 0, rot: 0, bw: dsz.w, bh: dsz.h, blockV: 1,
      name: src.name || def.name, ref: src.ref || nextRef(src.type),
      notes: src.notes || '', fromId: src.id
    };
    if (src.showPin) nc.showPin = true;
    if (src.hideUnused) nc.hideUnused = true;
    if (src.showPhoto) nc.showPhoto = true;
    if (src.photo) nc.photo = src.photo;
    if (src.viewSide) nc.viewSide = src.viewSide;
    if (src.pinSides) nc.pinSides = Object.assign({}, src.pinSides);
    var pn = {};
    (def.pins || []).forEach(function (p) {
      var raw = src.pinNames && src.pinNames[p.id];
      if (raw != null && String(raw).trim() !== '') pn[p.id] = raw;
    });
    if (Object.keys(pn).length) nc.pinNames = pn;
    return nc;
  }
  function addPrincipalFromMain(srcId, wx, wy, dropped) {
    if (!hostProject || state.viewMode !== 'principal') return null;
    var root = hostProject, page = project;
    var src = null;
    for (var i = 0; i < root.components.length; i++) if (root.components[i].id === srcId) { src = root.components[i]; break; }
    if (!src) return null;
    var pr = ensurePrincipal(root);
    var existingCopies = principalCopiesOfMain(root, srcId);
    var onPage = null;
    existingCopies.forEach(function (cp) { if (!onPage && cp.page === project) onPage = cp; });
    if (onPage) {
      state.sel = {};
      state.sel[onPage.comp.id] = true;
      renderAll();
      centerOn(onPage.comp.id);
      toast((onPage.comp.ref || onPage.comp.name || 'Компонент') + ' уже на листе «' + (project.name || '') + '»', 'ok');
      return onPage.comp;
    }
    if (!LIB[src.type]) return null;
    var activeIds = Object.keys(principalActivePinsOfMain(root, src));
    if (!activeIds.length) { toast('У компонента нет задействованных контактов', 'err'); return null; }
    var filledMap = principalFilledPinsMap(root);
    var filled = filledMap[srcId] || {};
    var freeCount = activeIds.filter(function (pid) { return !filled[pid]; }).length;
    if (!freeCount) { toast('Все задействованные контакты уже размечены на листах — копия не нужна', 'err'); return null; }
    pushHistory();
    var hadPinouts = principalHasPinouts(page);
    var nc = principalCopyComp(src);
    var cw = principalCompW(nc), ch = principalCompH(nc);
    page.components.push(nc);
    if (principalHasPinouts(page) && !hadPinouts) {
      page.components.forEach(function (c) { if (c.id !== nc.id) principalClampBlock(c, page); });
    }
    if (dropped && wx != null && wy != null) {
      nc.x = snap(wx - cw / 2);
      nc.y = snap(wy - Math.min(ch / 2, 90));
      principalClampBlock(nc, page);
    } else {
      var spot = principalFindSpot(page, cw, ch, nc.id);
      nc.x = spot.x;
      nc.y = spot.y;
      principalClampBlock(nc, page);
    }
    setSel([nc.id]);
    renderAll();
    pushHistoryAfter();
    scheduleAutosave();
    toast((nc.ref ? nc.ref + ' · ' : '') + (nc.name || LIB[nc.type].name) + (existingCopies.length ? ' — копия добавлена на лист' : ' — добавлен на лист'), 'ok');
    return nc;
  }
  (function bindPrincipalUi() {
    var addBtn = $('#btnPageAdd');
    if (addBtn) addBtn.addEventListener('click', function () { addPrincipalPage(); });
    var asmAddBtn = $('#btnAssemblyAdd');
    if (asmAddBtn) asmAddBtn.addEventListener('click', addPrincipalAssembly);
    var pagesEl = $('#principalPages');
    if (pagesEl) {
      pagesEl.addEventListener('click', function (e) {
        var paOpen = e.target.closest ? e.target.closest('[data-pa-open]') : null;
        if (paOpen) { selectPrincipalAssembly(paOpen.getAttribute('data-pa-open')); return; }
        var paAdd = e.target.closest ? e.target.closest('[data-pa-add-page]') : null;
        if (paAdd) { addPrincipalPage(paAdd.getAttribute('data-pa-add-page')); return; }
        var paRen = e.target.closest ? e.target.closest('[data-pa-rename]') : null;
        if (paRen) {
          state.assemblyRenaming = paRen.getAttribute('data-pa-rename');
          state.pageRenaming = null;
          renderPrincipalPages();
          focusAssemblyRename();
          return;
        }
        var paSave = e.target.closest ? e.target.closest('[data-pa-save]') : null;
        if (paSave) { commitPrincipalAssemblyRename(paSave.getAttribute('data-pa-save')); return; }
        var paDel = e.target.closest ? e.target.closest('[data-pa-delete]') : null;
        if (paDel) { deletePrincipalAssembly(paDel.getAttribute('data-pa-delete')); return; }
        var open = e.target.closest ? e.target.closest('[data-pp-open]') : null;
        if (open) { selectPrincipalPage(open.getAttribute('data-pp-open')); return; }
        var ren = e.target.closest ? e.target.closest('[data-pp-rename]') : null;
        if (ren) {
          state.pageRenaming = ren.getAttribute('data-pp-rename');
          state.assemblyRenaming = null;
          renderPrincipalPages();
          focusPrincipalRename();
          return;
        }
        var save = e.target.closest ? e.target.closest('[data-pp-save]') : null;
        if (save) { commitPrincipalRename(save.getAttribute('data-pp-save')); return; }
        var del = e.target.closest ? e.target.closest('[data-pp-delete]') : null;
        if (del) { deletePrincipalPage(del.getAttribute('data-pp-delete')); return; }
      });
      pagesEl.addEventListener('dblclick', function (e) {
        var paOpen = e.target.closest ? e.target.closest('[data-pa-open]') : null;
        if (paOpen) {
          e.preventDefault();
          state.assemblyRenaming = paOpen.getAttribute('data-pa-open');
          state.pageRenaming = null;
          renderPrincipalPages();
          focusAssemblyRename();
          return;
        }
        var open = e.target.closest ? e.target.closest('[data-pp-open]') : null;
        if (!open) return;
        e.preventDefault();
        state.pageRenaming = open.getAttribute('data-pp-open');
        state.assemblyRenaming = null;
        renderPrincipalPages();
        focusPrincipalRename();
      });
      pagesEl.addEventListener('keydown', function (e) {
        if (e.target && e.target.id === 'ppAsmRenameInput') {
          if (e.key === 'Enter') { e.preventDefault(); commitPrincipalAssemblyRename(e.target.getAttribute('data-pa-input')); }
          else if (e.key === 'Escape') { e.preventDefault(); state.assemblyRenaming = null; renderPrincipalPages(); }
          return;
        }
        if (!e.target || e.target.id !== 'ppRenameInput') return;
        if (e.key === 'Enter') { e.preventDefault(); commitPrincipalRename(e.target.getAttribute('data-pp-input')); }
        else if (e.key === 'Escape') { e.preventDefault(); state.pageRenaming = null; renderPrincipalPages(); }
      });
      pagesEl.addEventListener('focusout', function (e) {
        if (e.target && e.target.id === 'ppAsmRenameInput') { commitPrincipalAssemblyRename(e.target.getAttribute('data-pa-input')); return; }
        if (!e.target || e.target.id !== 'ppRenameInput') return;
        commitPrincipalRename(e.target.getAttribute('data-pp-input'));
      });
    }
    function bindPrincipalDeviceList(host) {
      if (!host) return;
      host.addEventListener('click', function (e) {
        var it = e.target.closest ? e.target.closest('[data-pt-comp]') : null;
        if (!it) return;
        addPrincipalFromMain(it.getAttribute('data-pt-comp'));
      });
      host.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        var it = e.target.closest ? e.target.closest('[data-pt-comp]') : null;
        if (!it) return;
        e.preventDefault();
        addPrincipalFromMain(it.getAttribute('data-pt-comp'));
      });
      host.addEventListener('dragstart', function (e) {
        var it = e.target.closest ? e.target.closest('.pt-item') : null;
        if (!it) { e.preventDefault(); return; }
        var id = it.getAttribute('data-pt-comp');
        var mc = null;
        if (hostProject) for (var i = 0; i < hostProject.components.length; i++) if (hostProject.components[i].id === id) { mc = hostProject.components[i]; break; }
        if (!mc) { e.preventDefault(); return; }
        state.ptDrag = id;
        ghost.innerHTML = paletteSVG(mc.type);
        ghost.hidden = false;
        e.dataTransfer.setData('text/plain', id);
        e.dataTransfer.effectAllowed = 'copy';
        ghost.style.left = '0px'; ghost.style.top = '0px';
      });
      host.addEventListener('dragend', function () { state.ptDrag = null; ghost.hidden = true; });
    }
    bindPrincipalDeviceList($('#principalTray'));
    bindPrincipalDeviceList($('#ptListLeft'));
  })();

  /* ===================== жгуты: справочник материалов ===================== */
  var HARNESS_MATERIALS = [
    {
      id: 'hs-21', cat: 'shrink', name: 'Термоусадка ТУТ 2:1', sub: 'Универсальная, чёрная',
      chips: ['3–40 мм', '−40…+105 °C', 'полиолефин'],
      tags: ['термоусадка', 'тут', 'трубка', 'изоляция', '2:1', 'чёрная', 'полиолефин'],
      specs: [
        ['Диаметры до усадки', '3 / 4 / 6 / 8 / 10 / 12 / 16 / 20 / 25 / 32 / 40 мм'],
        ['Коэффициент усадки', '2:1'],
        ['Температура', '−40…+105 °C'],
        ['Материал', 'полиолефин, самозатухающий']
      ],
      use: 'Изоляция скруток и наконечников, бандажирование пучков проводов, маркировка цепей.',
      illo: { kind: 'shrink', ratio: '2:1', color: '#171b20' }
    },
    {
      id: 'hs-31-glue', cat: 'shrink', name: 'Термоусадка с клеем 3:1', sub: 'Герметизация соединений',
      chips: ['4,8–25,4 мм', 'IP67', 'клеевой слой'],
      tags: ['термоусадка', 'клеевая', '3:1', 'герметичная', 'ip67', 'клей', 'влагозащита'],
      specs: [
        ['Диаметры до усадки', '4,8 / 6,4 / 9,5 / 12,7 / 19,1 / 25,4 мм'],
        ['Коэффициент усадки', '3:1'],
        ['Температура', '−40…+110 °C'],
        ['Особенность', 'внутренний слой термоклея, герметизация IP67']
      ],
      use: 'Влагозащищённые соединения и наконечники в моторном отсеке, подкрылках и наружных зонах.',
      illo: { kind: 'shrink', ratio: '3:1', color: '#11161c', glue: true }
    },
    {
      id: 'hs-41-glue', cat: 'shrink', name: 'Термоусадка с клеем 4:1', sub: 'Большой перепад диаметров',
      chips: ['6–32 мм', 'клеевой слой', 'ремонтная'],
      tags: ['термоусадка', 'клеевая', '4:1', 'ремонтная', 'герметичная', 'переход'],
      specs: [
        ['Диаметры до усадки', '6 / 8 / 12 / 16 / 24 / 32 мм'],
        ['Коэффициент усадки', '4:1'],
        ['Температура', '−40…+110 °C'],
        ['Особенность', 'толстые стенки, клеевой слой']
      ],
      use: 'Ремонт кабелей, переходы с толстого провода на тонкий, защита разветвлений.',
      illo: { kind: 'shrink', ratio: '4:1', color: '#12171d', glue: true }
    },
    {
      id: 'corr-pvc', cat: 'corr', name: 'Гофра ПВХ', sub: 'Гофрированная трубка, серая',
      chips: ['8–50 мм', '−20…+105 °C', 'самозатухающая'],
      tags: ['гофра', 'пвх', 'трубка', 'защита', 'жгут', 'серая'],
      specs: [
        ['Диаметры', '8 / 10 / 12 / 16 / 20 / 25 / 32 / 40 / 50 мм'],
        ['Материал', 'ПВХ, самозатухающий'],
        ['Температура', '−20…+105 °C'],
        ['Стойкость', 'масла, бензин, влага']
      ],
      use: 'Защита жгутов от истирания и перетирания в салоне и моторном отсеке.',
      illo: { kind: 'corr', color: '#3c4650' }
    },
    {
      id: 'corr-pp', cat: 'corr', name: 'Гофра ПП', sub: 'Полипропилен, повышенная гибкость',
      chips: ['8–50 мм', '−40…+120 °C', 'химостойкая'],
      tags: ['гофра', 'пп', 'полипропилен', 'гибкая', 'химостойкая', 'трубка'],
      specs: [
        ['Диаметры', '8 / 10 / 12 / 16 / 20 / 25 / 32 / 40 / 50 мм'],
        ['Материал', 'полипропилен (ПП)'],
        ['Температура', '−40…+120 °C'],
        ['Стойкость', 'масла, топливо, антифриз']
      ],
      use: 'Моторный отсек и зоны с перепадами температур, где нужна гибкая защита жгута.',
      illo: { kind: 'corr', color: '#2d3945' }
    },
    {
      id: 'corr-pa', cat: 'corr', name: 'Гофра ПА', sub: 'Полиамид, повышенная прочность',
      chips: ['8–40 мм', '−40…+150 °C', 'механически прочная'],
      tags: ['гофра', 'па', 'полиамид', 'прочная', 'высокая температура', 'трубка'],
      specs: [
        ['Диаметры', '8 / 10 / 12 / 16 / 20 / 25 / 32 / 40 мм'],
        ['Материал', 'полиамид (ПА)'],
        ['Температура', '−40…+150 °C'],
        ['Особенность', 'повышенная стойкость к истиранию и нагреву']
      ],
      use: 'Горячие зоны двигателя, проходы рядом с выпускным коллектором и ГБЦ.',
      illo: { kind: 'corr', color: '#202a34' }
    },
    {
      id: 'corr-slit', cat: 'corr', name: 'Гофра с разрезом', sub: 'Для ремонта и добавления проводов',
      chips: ['10–32 мм', 'монтаж без разъёма', 'ПВХ / ПП'],
      tags: ['гофра', 'разрез', 'ремонтная', 'добавление проводов', 'монтаж'],
      specs: [
        ['Диаметры', '10 / 12 / 16 / 20 / 25 / 32 мм'],
        ['Материал', 'ПВХ или ПП'],
        ['Температура', '−20…+120 °C'],
        ['Особенность', 'продольный разрез для укладки поверх готового жгута']
      ],
      use: 'Ремонт существующих жгутов и добавление проводов без разборки разъёмов.',
      illo: { kind: 'corr', color: '#4a5560', slit: true }
    },
    {
      id: 'cobra', cat: 'wrap', name: 'Кобра', sub: 'Спиральная обмотка жгута, полиэтилен',
      chips: ['Ø 4–30 мм', '−30…+80 °C', 'съёмная'],
      tags: ['кобра', 'спиральная обмотка', 'спираль', 'обмотка', 'жгут', 'защита', 'полиэтилен', 'пвх'],
      specs: [
        ['Диаметры жгута', '4–8 / 6–12 / 8–16 / 12–24 / 16–30 мм'],
        ['Материал', 'полиэтилен (ПВХ), чёрный / прозрачный'],
        ['Температура', '−30…+80 °C'],
        ['Монтаж', 'навивка спиралью поверх жгута, снимается без разъёма']
      ],
      use: 'Быстрая защита и стяжка жгута «коброй»: спиральная лента навивается поверх пучка проводов, держит форму и защищает от истирания.',
      illo: { kind: 'cobra', color: '#2b3642' }
    },

  ];
  function hmIlloSvg(inner) {
    return '<svg viewBox="0 0 120 56" preserveAspectRatio="xMidYMid meet" aria-hidden="true">' + inner + '</svg>';
  }
  function hmIlloShrink(o) {
    var col = o.color || '#171b20';
    var s = '<rect x="16" y="19" width="88" height="18" rx="9" fill="' + col + '" stroke="#728295" stroke-width="1.4"/>';
    s += '<rect x="22" y="22" width="76" height="3" rx="1.5" fill="#ffffff" opacity=".14"/>';
    s += '<ellipse cx="18" cy="28" rx="3.5" ry="8.5" fill="#080c11" stroke="#728295"/>';
    s += '<ellipse cx="102" cy="28" rx="3.5" ry="8.5" fill="#080c11" stroke="#728295"/>';
    if (o.glue) s += '<rect x="24" y="26" width="72" height="5" rx="2.5" fill="#d99b38" opacity=".85"/>';
    if (o.bands) {
      var bx = [30, 42, 54, 66, 78];
      o.bands.forEach(function (c, i) {
        if (bx[i] == null) return;
        s += '<rect x="' + bx[i] + '" y="20" width="9" height="16" rx="2" fill="' + c + '"/>';
      });
    }
    s += '<text x="60" y="12" text-anchor="middle" fill="#a9bacb" font-size="10" font-weight="700" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(o.ratio || '2:1') + '</text>';
    return hmIlloSvg(s);
  }
  function hmIlloCorr(o) {
    var col = o.color || '#3c4650';
    var s = '<rect x="12" y="16" width="96" height="24" rx="8" fill="' + col + '" stroke="#7b8da0" stroke-width="1.4"/>';
    for (var x = 20; x <= 100; x += 8) {
      s += '<path d="M' + x + ' 17 V39" stroke="rgba(255,255,255,.16)" stroke-width="2"/>';
      s += '<path d="M' + (x + 4) + ' 17 V39" stroke="rgba(0,0,0,.25)" stroke-width="2"/>';
    }
    s += '<ellipse cx="14" cy="28" rx="3.5" ry="10" fill="#080c11" stroke="#7b8da0"/>';
    s += '<ellipse cx="106" cy="28" rx="3.5" ry="10" fill="#080c11" stroke="#7b8da0"/>';
    if (o.slit) s += '<line x1="18" y1="28" x2="102" y2="28" stroke="#ff9a4d" stroke-width="2" stroke-dasharray="6 4"/>';
    return hmIlloSvg(s);
  }
  function hmIlloCobra(o) {
    var col = o.color || '#2b3642';
    var s = '<defs><clipPath id="hm-cobra-clip"><rect x="12" y="16" width="96" height="24" rx="12"/></clipPath></defs>';
    s += '<rect x="12" y="16" width="96" height="24" rx="12" fill="' + col + '" stroke="#7f93a8" stroke-width="1.4"/>';
    s += '<g clip-path="url(#hm-cobra-clip)">';
    for (var x = 6; x < 112; x += 10) {
      s += '<path d="M' + x + ' 14 L' + (x + 12) + ' 42" stroke="#556a7f" stroke-width="6.4" stroke-linecap="round"/>';
      s += '<path d="M' + (x + 1.6) + ' 14 L' + (x + 13.6) + ' 42" stroke="#93a8bd" stroke-width="1.7" stroke-linecap="round" opacity=".75"/>';
    }
    s += '</g>';
    s += '<ellipse cx="14" cy="28" rx="3.2" ry="9.5" fill="#080c11" stroke="#7f93a8"/>';
    s += '<ellipse cx="106" cy="28" rx="3.2" ry="9.5" fill="#080c11" stroke="#7f93a8"/>';
    return hmIlloSvg(s);
  }
  function hmIllustration(it) {
    var o = it.illo || {};
    if (o.kind === 'shrink') return hmIlloShrink(o);
    if (o.kind === 'corr') return hmIlloCorr(o);
    if (o.kind === 'cobra') return hmIlloCobra(o);
    return hmIlloSvg('');
  }
  /* Уникальные логические жгуты среди выделенных участков (мультивыбор через Shift). */
  function selectedHarnessBundles() {
    var keys = Object.keys(state.sel || {});
    var out = [], seen = {};
    if (!keys.length) return out;
    var hs = harnessStats();
    keys.forEach(function (k) {
      var b = hs.bundleBySeg[k];
      if (b && !seen[b.id]) { seen[b.id] = true; out.push(b); }
    });
    return out;
  }
  function hmAssignMaterial(matId) {
    var mat = hMatById(matId);
    if (!mat) return;
    var targets = selectedHarnessBundles();
    if (!targets.length) { toast('Сначала выберите жгут на канве (вкладка «Жгуты»; несколько — Shift+клик) — затем нажмите «Назначить»'); return; }
    pushHistory();
    targets.forEach(function (b) { hApplyBundleMat(b.id, mat.id); });
    projectDirty = true; scheduleAutosave();
    renderAll();
    toast(targets.length > 1
      ? ('Материал «' + mat.name + '» назначен выбранным жгутам (' + targets.length + ')')
      : ('Материал «' + mat.name + '» назначен жгуту'), 'ok');
  }
  /* v1.17.0: «Материалы жгута» — без вкладки «Все»: три категории (Термоусадка / Гофра / Обмотка)
     показаны сворачиваемыми строками-группами (как группы в «Устройствах» / «Компонентах») */
  var HM_CATS = [
    { id: 'shrink', title: 'Термоусадка', color: '#ffb454' },
    { id: 'corr', title: 'Гофра', color: '#8ea0b6' },
    { id: 'wrap', title: 'Обмотка', color: '#7cc4ff' }
  ];
  function hmCardHtml(it) {
    var open = state.harnessMatOpen === it.id;
    var html = '<div class="hm-card' + (open ? ' open' : '') + '" data-hm-id="' + esc(it.id) + '">' +
      '<div class="hm-card-top" role="button" tabindex="0" aria-expanded="' + (open ? 'true' : 'false') + '" data-hm-head="' + esc(it.id) + '"><div class="hm-prev">' + hmIllustration(it) + '</div>' +
      '<div class="hm-main"><div class="hm-name">' + esc(it.name) + '</div><div class="hm-sub">' + esc(it.sub) + '</div>' +
      '<div class="hm-badges">' + (it.chips || []).map(function (c) { return '<span class="hm-chip">' + esc(c) + '</span>'; }).join('') + '</div></div></div>';
    if (open) {
      html += '<div class="hm-details">' +
        (it.specs || []).map(function (sp) { return '<div class="hm-kv"><span>' + esc(sp[0]) + '</span><b>' + esc(sp[1]) + '</b></div>'; }).join('') +
        '<div class="hm-use">' + esc(it.use || '') + '</div>' +
        '<button class="btn ghost wide hm-assign" type="button" data-hm-assign="' + esc(it.id) + '" title="Назначить материал выбранным на канве жгутам (несколько — Shift+клик)">Назначить выбранным жгутам</button>' +
        '</div>';
    }
    html += '</div>';
    return html;
  }
  function renderHarnessMaterials() {
    var list = $('#hmList');
    if (!list) return;
    var q = ($('#hmSearch') && $('#hmSearch').value ? $('#hmSearch').value : '').trim().toLowerCase();
    var st = list.scrollTop;
    var html = '', any = false;
    HM_CATS.forEach(function (cat) {
      var items = HARNESS_MATERIALS.filter(function (it) {
        if (it.cat !== cat.id) return false;
        if (!q) return true;
        var hay = [it.name, it.sub, it.use, it.cat].concat(it.tags || []).concat(it.chips || []).join(' ').toLowerCase();
        (it.specs || []).forEach(function (sp) { hay += (' ' + sp[0] + ' ' + sp[1]).toLowerCase(); });
        return hay.indexOf(q) >= 0;
      });
      if (!items.length) return;
      any = true;
      var ckey = 'hm:' + cat.id;
      var collapsed = !q && !!paletteCollapsed[ckey];
      html += '<div class="pal-subcat hm-subcat' + (collapsed ? ' collapsed' : '') + '" data-hm-group="' + cat.id + '">' +
        '<button type="button" class="pal-subcat-head hm-cat-head" data-hm-toggle="' + ckey + '" aria-expanded="' + (collapsed ? 'false' : 'true') + '" title="' + (collapsed ? 'Развернуть' : 'Свернуть') + '">' +
          '<span class="pal-subcat-dot" style="background:' + cat.color + '"></span>' +
          '<span class="pal-subcat-name">' + esc(cat.title) + '</span>' +
          '<span class="pal-subcat-count">' + items.length + '</span>' +
          '<span class="pal-subcat-chev"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5l3 3 3-3"/></svg></span>' +
        '</button>' +
        '<div class="pal-subcat-body hm-group-body">' + items.map(hmCardHtml).join('') + '</div>' +
      '</div>';
    });
    if (!any) {
      list.innerHTML = '<div class="pal-empty">Материалы не найдены — измените запрос.</div>';
      return;
    }
    list.innerHTML = html;
    list.scrollTop = st;
  }
  (function bindHarnessSide() {
    var tabs = $('#hmTabs');
    if (tabs) tabs.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-hm-cat]') : null;
      if (!b) return;
      state.harnessMatTab = b.getAttribute('data-hm-cat');
      tabs.querySelectorAll('.hm-tab').forEach(function (x) { x.classList.toggle('active', x === b); });
      renderHarnessMaterials();
    });
    var list = $('#hmList');
    if (list) {
      list.addEventListener('click', function (e) {
        var hmtg = e.target.closest ? e.target.closest('[data-hm-toggle]') : null;
        if (hmtg) {
          var hmtkey = hmtg.getAttribute('data-hm-toggle');
          paletteCollapsed[hmtkey] = !paletteCollapsed[hmtkey];
          savePaletteGroups();
          renderHarnessMaterials();
          return;
        }
        var asg = e.target.closest ? e.target.closest('[data-hm-assign]') : null;
        if (asg) { hmAssignMaterial(asg.getAttribute('data-hm-assign')); return; }
        /* сворачиваем/раскрываем только по шапке карточки: клики по описанию и характеристикам не должны её закрывать */
        var head = e.target.closest ? e.target.closest('.hm-card-top') : null;
        if (!head) return;
        var id = head.getAttribute('data-hm-head');
        state.harnessMatOpen = state.harnessMatOpen === id ? null : id;
        renderHarnessMaterials();
      });
      list.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        if (e.target.closest && e.target.closest('button')) return; /* Enter/Space на кнопке «Назначить» — обычный клик */
        var head = e.target.closest ? e.target.closest('.hm-card-top') : null;
        if (!head) return;
        e.preventDefault();
        var id = head.getAttribute('data-hm-head');
        state.harnessMatOpen = state.harnessMatOpen === id ? null : id;
        renderHarnessMaterials();
      });
    }
    var inp = $('#hmSearch');
    if (inp) inp.addEventListener('input', renderHarnessMaterials);
  })();

  /* ===================== palette ===================== */
  var PALETTE_GROUPS_KEY = 'sportwire.palette.groups.v1';
  var paletteCollapsed = (function () {
    try {
      var o = JSON.parse(localStorage.getItem(PALETTE_GROUPS_KEY) || '{}');
      if (o && typeof o === 'object' && !Array.isArray(o)) return o;
    } catch (e) { }
    return {};
  })();
  function savePaletteGroups() {
    try { localStorage.setItem(PALETTE_GROUPS_KEY, JSON.stringify(paletteCollapsed)); } catch (e) { }
  }
  function paletteSVG(type) {
    var def = LIB[type];
    if (def.paletteIllo) return '<svg class="conn-illo" viewBox="0 0 120 84" preserveAspectRatio="xMidYMid meet">' + def.paletteIllo() + '</svg>';
    if (def.icon) return '<svg viewBox="0 0 40 34" preserveAspectRatio="xMidYMid meet">' + def.icon() + '</svg>';
    return '<svg viewBox="0 0 ' + def.w + ' ' + def.h + '" preserveAspectRatio="xMidYMid meet">' + def.sym({ type: type, rot: 0, x: 0, y: 0 }, def) + '</svg>';
  }
  /* ---------- окно быстрого добавления с пустого места канвы ---------- */
  var QUICK_ADD_GROUPS = [
    { title: 'Наконечники', items: ['lug_ring', 'lug_fork', 'lug_pin', 'lug_tube'] },
    { title: 'Концы проводов', items: ['wire_end'] },
    { title: 'Соединения', items: ['splice', 'terminal'] }
  ];
  var quickAddPos = null;
  function renderQuickAddGrid() {
    var host = document.getElementById('qaGrid'); if (!host) return;
    var html = '';
    QUICK_ADD_GROUPS.forEach(function (grp) {
      var items = grp.items.filter(function (id) { return !!LIB[id]; });
      if (!items.length) return;
      html += '<div class="qa-group"><div class="qa-group-title">' + esc(grp.title) + '</div><div class="qa-grid">';
      items.forEach(function (id) {
        var d = LIB[id];
        var sub = (d.short && d.short !== d.name) ? d.short : ((d.pins ? d.pins.length : 1) + ' конт.');
        html += '<button type="button" class="qa-item" data-qa-type="' + id + '" title="Добавить: ' + esc(d.name) + '">' +
          '<span class="qa-illo">' + paletteSVG(id) + '</span>' +
          '<span class="qa-name">' + esc(d.name) + '</span>' +
          '<span class="qa-sub">' + esc(sub) + '</span></button>';
      });
      html += '</div></div>';
    });
    host.innerHTML = html;
  }
  function openQuickAddAt(wx, wy) {
    if (state.viewMode !== 'schem' && state.viewMode !== 'principal') return;
    var dlg = document.getElementById('quickAddModal'); if (!dlg) return;
    quickAddPos = { x: wx, y: wy };
    renderQuickAddGrid();
    var posEl = document.getElementById('qaPos');
    if (posEl) posEl.textContent = 'Точка установки: x ' + Math.round(wx) + ' · y ' + Math.round(wy);
    dlg.hidden = false;
  }
  function openQuickAddFromClient(cx, cy) {
    var rect = boardEl.getBoundingClientRect();
    var wpt = toWorld(cx - rect.left, cy - rect.top);
    openQuickAddAt(wpt.x, wpt.y);
  }
  function closeQuickAdd() {
    var dlg = document.getElementById('quickAddModal');
    if (dlg) dlg.hidden = true;
    quickAddPos = null;
  }
  (function bindQuickAdd() {
    var dlg = document.getElementById('quickAddModal'); if (!dlg) return;
    dlg.addEventListener('click', function (e) {
      if (e.target === dlg) { closeQuickAdd(); return; }
      if (e.target.closest && e.target.closest('#qaClose')) { closeQuickAdd(); return; }
      var item = e.target.closest ? e.target.closest('[data-qa-type]') : null;
      if (!item) return;
      var type = item.getAttribute('data-qa-type');
      if (!LIB[type] || !quickAddPos) return;
      var pos = { x: quickAddPos.x, y: quickAddPos.y };
      closeQuickAdd();
      addComponent(type, pos.x, pos.y);
    });
  })();
  var breakPick = { side: null, y: null, wiring: false };
  function breakWireLabel(w) {
    if (!w) return 'провод';
    return (w.label ? w.label : (w.colorName || 'провод')) + (w.gauge ? ' · ' + gaugeLabel(w.gauge) : '');
  }
  function renderBreakPickList() {
    var host = document.getElementById('bpList'); if (!host) return;
    var root = principalRoot();
    var wiresById = {};
    (root && root.wires || []).forEach(function (w) { if (w && w.id) wiresById[w.id] = w; });
    var html = '';
    breakPick.items.forEach(function (f) {
      var j = f.junct, w = wiresById[j.wireId] || null;
      var srcInfo = '';
      (root && root.principal && root.principal.pages || []).forEach(function (pg) {
        (pg.breaks || []).forEach(function (b) {
          if (b && b.id !== j.id && b.junctionId === j.id && b.dir !== 'out') {
            srcInfo = (pg.name || 'лист') + ' · ' + (b.side === 'R' ? 'правая' : 'левая') + ' граница';
          }
        });
      });
      html += '<button type="button" class="bp-item" data-bp-junction="' + esc(j.id) + '" title="Продолжить провод «' + esc(breakWireLabel(w)) + '»">' +
        '<span class="bp-code">' + esc(j.code) + '</span>' +
        '<span class="bp-main"><span class="bp-name">' + esc(breakWireLabel(w)) + '</span>' +
        '<span class="bp-sub">с ' + esc(srcInfo || 'другого листа') + (f.free > 1 ? ' · свободно ' + f.free : '') + '</span></span>' +
        '<span class="bp-arrow">→</span></button>';
    });
    host.innerHTML = html;
    var cnt = document.getElementById('bpCount');
    if (cnt) cnt.textContent = 'Доступно: ' + breakPick.items.length;
  }
  function openBreakPickModal(side, wy, items) {
    var dlg = document.getElementById('breakPickModal'); if (!dlg) return;
    breakPick = { side: side, y: wy, items: items || [], wiring: false };
    renderBreakPickList();
    dlg.hidden = false;
  }
  function closeBreakPick() {
    var dlg = document.getElementById('breakPickModal');
    if (dlg) dlg.hidden = true;
    breakPick.wiring = false;
  }
  function chooseBreakPick(jid) {
    var items = breakPick.items || [];
    var f = null;
    for (var i = 0; i < items.length; i++) if (items[i].junct.id === jid) { f = items[i]; break; }
    if (!f) return;
    var j = f.junct;
    closeBreakPick();
    var brk = principalCreateBreakAt(breakPick.side, breakPick.y, j.wireId, 'out', j.id);
    if (brk) {
      var root = principalRoot();
      var w = null;
      (root && root.wires || []).forEach(function (x) { if (x && x.id === j.wireId) w = x; });
      toast('Ответный переход «' + j.code + '» (' + (brk.side === 'R' ? 'вправо' : 'влево') + ') · ' + breakWireLabel(w), 'ok');
      startPrincipalDraftFromBreak(brk.id, { x: brk.side === 'R' ? P_SHEET_W - P_FRAME : P_FRAME, y: brk.y });
    }
  }
  (function bindBreakPick() {
    var dlg = document.getElementById('breakPickModal'); if (!dlg) return;
    dlg.addEventListener('click', function (e) {
      if (e.target === dlg) { closeBreakPick(); return; }
      if (e.target.closest && e.target.closest('#bpClose')) { closeBreakPick(); return; }
      var item = e.target.closest ? e.target.closest('[data-bp-junction]') : null;
      if (!item) return;
      chooseBreakPick(item.getAttribute('data-bp-junction'));
    });
  })();
  function pdm30DeviceSvg() {
    return '<svg class="dev-illo" viewBox="0 0 240 150" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Блок PDM30">' +
      '<defs>' +
        '<linearGradient id="devPdmFace" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#354554"/><stop offset=".55" stop-color="#202b35"/><stop offset="1" stop-color="#141c24"/></linearGradient>' +
        '<linearGradient id="devPdmTop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a9aab"/><stop offset="1" stop-color="#3f4e5e"/></linearGradient>' +
        '<linearGradient id="devPdmConn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#17212b"/><stop offset="1" stop-color="#070b10"/></linearGradient>' +
      '</defs>' +
      '<ellipse cx="120" cy="141" rx="94" ry="6" fill="#000" opacity=".38"/>' +
      '<rect x="11" y="60" width="19" height="28" rx="5" fill="#2b3743" stroke="#73879b" stroke-width="1.2"/>' +
      '<circle cx="21" cy="74" r="4.2" fill="#080d12" stroke="#73879b" stroke-width="1.2"/>' +
      '<rect x="210" y="60" width="19" height="28" rx="5" fill="#2b3743" stroke="#73879b" stroke-width="1.2"/>' +
      '<circle cx="219" cy="74" r="4.2" fill="#080d12" stroke="#73879b" stroke-width="1.2"/>' +
      '<path d="M36 14 H204 L216 28 H24 Z" fill="url(#devPdmTop)" stroke="#8ea0b3" stroke-width="1.2"/>' +
      '<path d="M48 17 V25 M60 17 V25 M72 17 V25 M84 17 V25 M96 17 V25 M108 17 V25 M120 17 V25 M132 17 V25 M144 17 V25 M156 17 V25 M168 17 V25 M180 17 V25 M192 17 V25" stroke="#243240" stroke-width="2.2" stroke-linecap="round"/>' +
      '<rect x="24" y="28" width="192" height="96" rx="10" fill="url(#devPdmFace)" stroke="#7a8ea2" stroke-width="1.4"/>' +
      '<line x1="34" y1="30" x2="206" y2="30" stroke="#b8c9d9" stroke-opacity=".35" stroke-width="1"/>' +
      '<circle cx="34" cy="38" r="1.8" fill="#0a1016" stroke="#5d6f82"/>' +
      '<circle cx="206" cy="38" r="1.8" fill="#0a1016" stroke="#5d6f82"/>' +
      '<text x="36" y="49" font-size="9.5" font-weight="700" fill="#ff8a3d" letter-spacing="1.2" font-family="Segoe UI,Inter,Arial,sans-serif">eDash</text>' +
      '<text x="35" y="77" font-size="22" font-weight="800" fill="#f2f6fb" letter-spacing=".2" font-family="Segoe UI,Inter,Arial,sans-serif">PDM30</text>' +
      '<text x="36" y="89" font-size="5.5" fill="#90a3b8" letter-spacing="1" font-family="Segoe UI,Inter,Arial,sans-serif">POWER DISTRIBUTION MODULE</text>' +
      '<circle cx="40" cy="101" r="2.4" fill="#39d98a"/>' +
      '<circle cx="49" cy="101" r="2.4" fill="#39d98a" opacity=".55"/>' +
      '<circle cx="58" cy="101" r="2.4" fill="#ff8a3d"/>' +
      '<circle cx="67" cy="101" r="2.4" fill="#3b4a59"/>' +
      '<text x="74" y="103.4" font-size="5.4" fill="#7f93a8" letter-spacing=".7" font-family="Segoe UI,Inter,Arial,sans-serif">STATUS</text>' +
      '<rect x="126" y="96" width="36" height="40" rx="5" fill="url(#devPdmConn)" stroke="#607487" stroke-width="1.2"/>' +
      '<rect x="129" y="99" width="30" height="34" rx="3" fill="none" stroke="#344352" stroke-width=".8"/>' +
      '<text x="144" y="106" text-anchor="middle" font-size="7.2" font-weight="700" fill="#cfdae6" font-family="Segoe UI,Inter,Arial,sans-serif">A</text>' +
      '<g fill="#e7b04b">' +
        '<circle cx="135" cy="111.5" r="1.25"/><circle cx="144" cy="111.5" r="1.25"/><circle cx="153" cy="111.5" r="1.25"/>' +
        '<circle cx="135" cy="116.3" r="1.25"/><circle cx="144" cy="116.3" r="1.25"/><circle cx="153" cy="116.3" r="1.25"/>' +
        '<circle cx="135" cy="121.1" r="1.25"/><circle cx="144" cy="121.1" r="1.25"/><circle cx="153" cy="121.1" r="1.25"/>' +
        '<circle cx="135" cy="125.9" r="1.25"/><circle cx="144" cy="125.9" r="1.25"/><circle cx="153" cy="125.9" r="1.25"/>' +
        '<circle cx="135" cy="130.7" r="1.25"/><circle cx="144" cy="130.7" r="1.25"/><circle cx="153" cy="130.7" r="1.25"/>' +
      '</g>' +
      '<rect x="138" y="132.5" width="12" height="3.5" rx="1.7" fill="#2a3745" stroke="#607487" stroke-width=".7"/>' +
      '<rect x="170" y="96" width="36" height="40" rx="5" fill="url(#devPdmConn)" stroke="#607487" stroke-width="1.2"/>' +
      '<rect x="173" y="99" width="30" height="34" rx="3" fill="none" stroke="#344352" stroke-width=".8"/>' +
      '<text x="188" y="106" text-anchor="middle" font-size="7.2" font-weight="700" fill="#cfdae6" font-family="Segoe UI,Inter,Arial,sans-serif">B</text>' +
      '<g fill="#e7b04b">' +
        '<circle cx="179" cy="111.5" r="1.25"/><circle cx="188" cy="111.5" r="1.25"/><circle cx="197" cy="111.5" r="1.25"/>' +
        '<circle cx="179" cy="116.3" r="1.25"/><circle cx="188" cy="116.3" r="1.25"/><circle cx="197" cy="116.3" r="1.25"/>' +
        '<circle cx="179" cy="121.1" r="1.25"/><circle cx="188" cy="121.1" r="1.25"/><circle cx="197" cy="121.1" r="1.25"/>' +
        '<circle cx="179" cy="125.9" r="1.25"/><circle cx="188" cy="125.9" r="1.25"/><circle cx="197" cy="125.9" r="1.25"/>' +
        '<circle cx="179" cy="130.7" r="1.25"/><circle cx="188" cy="130.7" r="1.25"/><circle cx="197" cy="130.7" r="1.25"/>' +
      '</g>' +
      '<rect x="182" y="132.5" width="12" height="3.5" rx="1.7" fill="#2a3745" stroke="#607487" stroke-width=".7"/>' +
      '</svg>';
  }
  function furyDeviceSvg() {
    return '<svg class="dev-illo" viewBox="0 0 240 150" preserveAspectRatio="xMidYMid meet" role="img" aria-label="ЭБУ Link G4X Fury">' +
      '<defs>' +
        '<linearGradient id="devFuryCase" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4b5968"/><stop offset=".55" stop-color="#26313d"/><stop offset="1" stop-color="#171f28"/></linearGradient>' +
        '<linearGradient id="devFuryPanel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#202b36"/><stop offset="1" stop-color="#10161d"/></linearGradient>' +
        '<linearGradient id="devFuryConn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#17212b"/><stop offset="1" stop-color="#070b10"/></linearGradient>' +
      '</defs>' +
      '<ellipse cx="120" cy="141" rx="95" ry="6" fill="#000" opacity=".38"/>' +
      '<rect x="10" y="48" width="16" height="32" rx="4" fill="#394756" stroke="#8498ab" stroke-width="1.2"/>' +
      '<circle cx="18" cy="64" r="4" fill="#080d12" stroke="#8498ab" stroke-width="1.2"/>' +
      '<rect x="214" y="48" width="16" height="32" rx="4" fill="#394756" stroke="#8498ab" stroke-width="1.2"/>' +
      '<circle cx="222" cy="64" r="4" fill="#080d12" stroke="#8498ab" stroke-width="1.2"/>' +
      '<rect x="22" y="16" width="196" height="94" rx="11" fill="url(#devFuryCase)" stroke="#8ea2b6" stroke-width="1.4"/>' +
      '<path d="M33 20 H207" stroke="#b8c9d9" stroke-opacity=".35" stroke-width="1.1"/>' +
      '<rect x="35" y="24" width="170" height="76" rx="7" fill="url(#devFuryPanel)" stroke="#3d4f61" stroke-width=".9"/>' +
      '<circle cx="42" cy="31" r="2.1" fill="#0b1118" stroke="#6c8095"/>' +
      '<circle cx="198" cy="31" r="2.1" fill="#0b1118" stroke="#6c8095"/>' +
      '<circle cx="42" cy="93" r="2.1" fill="#0b1118" stroke="#6c8095"/>' +
      '<circle cx="198" cy="93" r="2.1" fill="#0b1118" stroke="#6c8095"/>' +
      '<text x="47" y="48" font-size="16" font-weight="800" fill="#f3f7fb" letter-spacing="1.6" font-family="Segoe UI,Inter,Arial,sans-serif">LINK</text>' +
      '<text x="47" y="62" font-size="8.6" font-weight="700" fill="#2fd3bd" letter-spacing=".6" font-family="Segoe UI,Inter,Arial,sans-serif">G4X</text>' +
      '<rect x="75" y="55" width="2" height="8" fill="#3e4f61"/>' +
      '<text x="82" y="62" font-size="8.6" font-weight="700" fill="#eef4fa" letter-spacing=".8" font-family="Segoe UI,Inter,Arial,sans-serif">FURY</text>' +
      '<rect x="47" y="67" width="52" height="1.8" rx=".9" fill="#ff6a4a"/>' +
      '<text x="47" y="77" font-size="5.2" fill="#8598ac" letter-spacing=".9" font-family="Segoe UI,Inter,Arial,sans-serif">ENGINE MANAGEMENT</text>' +
      '<rect x="164" y="39" width="26" height="10" rx="2.5" fill="#090e14" stroke="#586b7e" stroke-width="1"/>' +
      '<text x="177" y="46.2" text-anchor="middle" font-size="5" fill="#9cb0c3" letter-spacing=".5" font-family="Segoe UI,Inter,Arial,sans-serif">USB</text>' +
      '<circle cx="188" cy="78" r="2.8" fill="#39d98a"/>' +
      '<text x="188" y="86" text-anchor="middle" font-size="4.8" fill="#7f93a8" font-family="Segoe UI,Inter,Arial,sans-serif">STATUS</text>' +
      '<rect x="67" y="88" width="44" height="48" rx="6" fill="url(#devFuryConn)" stroke="#5e7286" stroke-width="1.2"/>' +
      '<rect x="71" y="92" width="36" height="40" rx="4" fill="none" stroke="#334454" stroke-width=".8"/>' +
      '<text x="89" y="101" text-anchor="middle" font-size="7.4" font-weight="700" fill="#cfdbe7" font-family="Segoe UI,Inter,Arial,sans-serif">A</text>' +
      '<g fill="#cfd8e2">' +
        '<circle cx="79" cy="108" r="1.3"/><circle cx="89" cy="108" r="1.3"/><circle cx="99" cy="108" r="1.3"/>' +
        '<circle cx="79" cy="113" r="1.3"/><circle cx="89" cy="113" r="1.3"/><circle cx="99" cy="113" r="1.3"/>' +
        '<circle cx="79" cy="118" r="1.3"/><circle cx="89" cy="118" r="1.3"/><circle cx="99" cy="118" r="1.3"/>' +
        '<circle cx="79" cy="123" r="1.3"/><circle cx="89" cy="123" r="1.3"/><circle cx="99" cy="123" r="1.3"/>' +
        '<circle cx="79" cy="128" r="1.3"/><circle cx="89" cy="128" r="1.3"/><circle cx="99" cy="128" r="1.3"/>' +
      '</g>' +
      '<rect x="83" y="132.5" width="12" height="3.5" rx="1.7" fill="#263544" stroke="#5e7286" stroke-width=".7"/>' +
      '<rect x="129" y="88" width="44" height="48" rx="6" fill="url(#devFuryConn)" stroke="#5e7286" stroke-width="1.2"/>' +
      '<rect x="133" y="92" width="36" height="40" rx="4" fill="none" stroke="#334454" stroke-width=".8"/>' +
      '<text x="151" y="101" text-anchor="middle" font-size="7.4" font-weight="700" fill="#cfdbe7" font-family="Segoe UI,Inter,Arial,sans-serif">B</text>' +
      '<g fill="#cfd8e2">' +
        '<circle cx="141" cy="108" r="1.3"/><circle cx="151" cy="108" r="1.3"/><circle cx="161" cy="108" r="1.3"/>' +
        '<circle cx="141" cy="113" r="1.3"/><circle cx="151" cy="113" r="1.3"/><circle cx="161" cy="113" r="1.3"/>' +
        '<circle cx="141" cy="118" r="1.3"/><circle cx="151" cy="118" r="1.3"/><circle cx="161" cy="118" r="1.3"/>' +
        '<circle cx="141" cy="123" r="1.3"/><circle cx="151" cy="123" r="1.3"/><circle cx="161" cy="123" r="1.3"/>' +
        '<circle cx="141" cy="128" r="1.3"/><circle cx="151" cy="128" r="1.3"/><circle cx="161" cy="128" r="1.3"/>' +
      '</g>' +
      '<rect x="145" y="132.5" width="12" height="3.5" rx="1.7" fill="#263544" stroke="#5e7286" stroke-width=".7"/>' +
      '</svg>';
  }
  /* ===== свои устройства: название, назначение (бывшая «фракция»), фото, разъём из компонентов ===== */
  function deviceConnectorIds() {
    return Object.keys(LIB).filter(function (id) {
      var d = LIB[id];
      return !!(d && d.cat === 'Соединитель' && d.pins && d.pins.length);
    });
  }
  function loadCustomDevices() {
    var apply = function (raw) {
      if (!raw) return;
      try {
        JSON.parse(raw).forEach(function (d) {
          if (d && d.id && d.name && !customDevices.some(function (x) { return x.id === d.id; })) customDevices.push(d);
        });
      } catch (e) { }
    };
    try { apply(localStorage.getItem(CUSTOM_DEVICES_KEY)); } catch (e) { }
    try {
      if (typeof HOST !== 'undefined' && HOST.available) {
        HOST.call('storeLoad', { name: 'custom-devices.json' }).then(function (txt) {
          if (txt) {
            apply(txt);
            var actDev = document.querySelector('.side-tab.active[data-tab="devices"]');
            if (actDev) { try { renderDevices(); } catch (e) { } }
          }
        }).catch(function () { });
      }
    } catch (e) { }
  }
  function saveCustomDevices() {
    var raw = '';
    try { raw = JSON.stringify(customDevices); localStorage.setItem(CUSTOM_DEVICES_KEY, raw); } catch (e) { }
    try {
      if (raw && typeof HOST !== 'undefined' && HOST.available) {
        HOST.call('storeSave', { name: 'custom-devices.json', content: raw }).catch(function () { });
      }
    } catch (e) { }
  }
  var devModalPhoto = null;
  function openDeviceModal(editId) {
    var d = document.getElementById('devModal'); if (!d) return;
    var ed = editId ? customDevices.filter(function (x) { return x.id === editId; })[0] : null;
    var ids = deviceConnectorIds();
    if (!ids.length) { toast('Сначала создайте разъём в «Компонентах»', 'err'); return; }
    var ttl = document.getElementById('devModalTitle'); if (ttl) ttl.textContent = ed ? 'Изменить устройство' : 'Создать устройство';
    var nm = document.getElementById('devName'); if (nm) nm.value = ed ? ed.name : '';
    var frInput = document.getElementById('devFraction'); if (frInput) frInput.value = ed ? (ed.fraction || '') : '';
    var sel = document.getElementById('devConnector');
    if (sel) {
      sel.innerHTML = ids.map(function (id) {
        var def = LIB[id];
        return '<option value="' + esc(id) + '">' + esc(def.name) + ' · ' + def.pins.length + ' конт.</option>';
      }).join('');
      if (ed && LIB[ed.connector]) sel.value = ed.connector;
    }
    var dl = document.getElementById('devFractionList');
    var frs = {};
    customDevices.forEach(function (x) { if (x.fraction) frs[x.fraction] = 1; });
    (project.components || []).forEach(function (c) { if (c.faction) frs[c.faction] = 1; });
    var frNames = Object.keys(frs);
    if (dl) dl.innerHTML = frNames.map(function (f) { return '<option value="' + esc(f) + '"></option>'; }).join('');
    var pchips = document.getElementById('devPurposeChips');
    if (pchips) {
      pchips.innerHTML = frNames.length ? frNames.map(function (f) {
        var isAct = (ed && ed.fraction === f) || (!ed && frInput && frInput.value === f);
        return '<button type="button" class="dev-purpose-chip' + (isAct ? ' active' : '') + '" data-purpose="' + esc(f) + '" title="Подставить назначение «' + esc(f) + '»">' + esc(f) + '</button>';
      }).join('') : '<span class="dev-purpose-empty">Пока нет назначений — введите первое, и оно станет группой в «Устройствах».</span>';
    }
    devModalPhoto = ed && ed.photo ? ed.photo : null;
    var pp = document.getElementById('devPhotoPrev');
    if (pp) { pp.src = devModalPhoto || ''; pp.hidden = !devModalPhoto; }
    var pc = document.getElementById('devPhotoClear'); if (pc) pc.hidden = !devModalPhoto;
    var sv = document.getElementById('devSave'); if (sv) sv.textContent = ed ? 'Сохранить' : 'Создать';
    d._editId = editId || null;
    d.hidden = false;
    setTimeout(function () { if (nm) nm.focus(); }, 40);
  }
  function closeDeviceModal() {
    var d = document.getElementById('devModal'); if (d) d.hidden = true;
    devModalPhoto = null;
  }
  function saveDeviceFromModal() {
    var d = document.getElementById('devModal');
    var editId = d && d._editId;
    var name = String((document.getElementById('devName') || {}).value || '').trim();
    var fraction = String((document.getElementById('devFraction') || {}).value || '').trim();
    var sel = document.getElementById('devConnector');
    var conn = sel ? sel.value : '';
    if (!name) { toast('Укажите название устройства', 'err'); return; }
    if (!conn || !LIB[conn]) { toast('Выберите разъём из компонентов', 'err'); return; }
    var rec = editId ? customDevices.filter(function (x) { return x.id === editId; })[0] : null;
    if (!rec) { rec = { id: 'dev_' + Date.now().toString(36) + Math.floor(Math.random() * 900 + 100) }; customDevices.push(rec); }
    rec.name = name; rec.fraction = fraction; rec.connector = conn; rec.photo = devModalPhoto || null;
    rec.updated = new Date().toISOString();
    saveCustomDevices(); closeDeviceModal();
    renderDevices();
    toast(editId ? 'Устройство сохранено' : ('Устройство «' + name + '» создано'), 'ok');
  }
  function addCustomDevice(devId, x, y) {
    var dev = customDevices.filter(function (d) { return d.id === devId; })[0];
    if (!dev) return;
    if (!LIB[dev.connector]) { toast('Разъём устройства не найден в компонентах', 'err'); return; }
    if (state.viewMode === '3d') { addComponent3D(dev.connector); return; }
    if (x == null || y == null) {
      var rect = boardEl.getBoundingClientRect();
      var wc = toWorld(rect.width / 2, rect.height / 2);
      x = wc.x; y = wc.y;
    }
    var c = addComponent(dev.connector, x, y);
    if (!c) return;
    c.name = dev.name;
    if (dev.photo) { c.photo = dev.photo; c.showPhoto = true; }
    if (dev.fraction) c.faction = dev.fraction;
    projectDirty = true;
    renderAll(); scheduleAutosave();
    toast('Устройство «' + dev.name + '» добавлено на схему', 'ok');
  }
  function deviceCardHtml(type, title, sub) {
    var illo = type === 'pdm30' ? pdm30DeviceSvg() : type === 'fury' ? furyDeviceSvg() : paletteSVG(type);
    return '<div class="pal-item dev-item" draggable="true" data-type="' + type + '" title="Клик — добавить на канву, перетащить — на канву">' +
      '<div class="dev-illo-wrap">' + illo + '</div>' +
      '<div class="dev-meta"><div class="dev-name">' + esc(title) + '</div><div class="dev-sub">' + esc(sub) + '</div></div></div>';
  }
  /* v1.13.0: в «Устройствах» свои устройства сгруппированы по назначению — группы-«вкладки» сворачиваются
     (как разделы в «Компонентах»); иллюстрации в карточках сделаны компактными (миниатюра слева). */
  function devPurposeColor(name) {
    var str = String(name || ''), hh = 0;
    for (var i = 0; i < str.length; i++) hh = (hh * 31 + str.charCodeAt(i)) & 0xffff;
    return 'hsl(' + (hh % 360) + ', 58%, 62%)';
  }
  function deviceGroupHtml(key, title, color, cards, q) {
    var collapsed = !q && !!paletteCollapsed[key];
    return '<div class="pal-subcat dev-subcat' + (collapsed ? ' collapsed' : '') + '" data-subcat-wrap="' + esc(key) + '">' +
      '<button type="button" class="pal-subcat-head" data-subcat-toggle="' + esc(key) + '" aria-expanded="' + (collapsed ? 'false' : 'true') + '" title="' + (collapsed ? 'Развернуть' : 'Свернуть') + '">' +
        '<span class="pal-subcat-dot" style="background:' + color + '"></span>' +
        '<span class="pal-subcat-name">' + esc(title) + '</span>' +
        '<span class="pal-subcat-count">' + cards.length + '</span>' +
        '<span class="pal-subcat-chev"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5l3 3 3-3"/></svg></span>' +
      '</button>' +
      '<div class="pal-subcat-body"><div class="pal-grid dev-grid">' + cards.join('') + '</div></div>' +
    '</div>';
  }
  function deviceCustomCardHtml(d) {
    var def = LIB[d.connector];
    var cname = def ? def.name : d.connector;
    var cnt = def ? def.pins.length : 0;
    var sub = cname + ' · ' + cnt + ' конт.';
    var illo = d.photo ? '<img class="dev-photo" src="' + esc(d.photo) + '" alt="">' : paletteSVG(d.connector);
    return '<div class="pal-item dev-item dev-custom" draggable="true" data-device="' + esc(d.id) + '" data-type="' + esc(d.connector) + '" title="Клик — добавить устройство на схему (разъём: ' + esc(cname) + '), перетащить — на канву">' +
      '<div class="dev-illo-wrap">' + illo + '</div>' +
      '<div class="dev-meta"><div class="dev-name">' + esc(d.name) + '</div><div class="dev-sub">' + esc(sub) + '</div></div>' +
      '<button class="pal-edit" type="button" data-edit-device="' + esc(d.id) + '" title="Изменить устройство">✎</button>' +
      '<button class="pal-del" type="button" data-del-device="' + esc(d.id) + '" title="Удалить устройство">×</button>' +
      '</div>';
  }
  function renderDevices() {
    var el = $('#palette');
    var st = el.scrollTop;
    var q = ($('#search').value || '').trim().toLowerCase();
    var html = '<div class="pal-actions"><button class="btn ghost" id="btnNewDevice" title="Создать своё устройство: фото, назначение, название и разъём из компонентов">+ Создать устройство</button></div>';
    var anyShown = false;
    /* встроенные устройства */
    var builtinDefs = [
      { type: 'pdm30', name: 'PDM30', sub: 'Блок распределения питания · 30 выходов · 68 конт.' },
      { type: 'fury', name: 'G4X Fury', sub: 'ЭБУ управления двигателем · 68 конт.' }
    ].filter(function (b) { return !q || (b.name + ' ' + b.sub + ' ' + b.type).toLowerCase().indexOf(q) >= 0; });
    if (builtinDefs.length) {
      anyShown = true;
      html += '<div class="cat"><div class="cat-title">Устройства</div>' +
        deviceGroupHtml('dev:builtin', 'Встроенные', '#9aa4ad', builtinDefs.map(function (b) { return deviceCardHtml(b.type, b.name, b.sub); }), q) + '</div>';
    }
    /* свои устройства — по назначению; поиск идёт по названию, назначению и разъёму */
    var devList = customDevices.filter(function (d) {
      if (!q) return true;
      var def = LIB[d.connector];
      var hay = (String(d.name || '') + ' ' + String(d.fraction || '') + ' ' + (def ? def.name : '') + ' ' + String(d.connector || '')).toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    if (devList.length) {
      anyShown = true;
      var groups = {}, order = [];
      devList.forEach(function (d) {
        var fr = String(d.fraction == null ? '' : d.fraction).trim() || 'Без назначения';
        if (!groups[fr]) { groups[fr] = []; order.push(fr); }
        groups[fr].push(d);
      });
      var noIdx = order.indexOf('Без назначения');
      if (noIdx >= 0) { order.splice(noIdx, 1); order.push('Без назначения'); }
      html += '<div class="cat"><div class="cat-title">Свои устройства</div>' + order.map(function (fr) {
        var col = fr === 'Без назначения' ? '#6b7785' : devPurposeColor(fr);
        return deviceGroupHtml('dev:' + fr, fr, col, groups[fr].map(deviceCustomCardHtml), q);
      }).join('') + '</div>';
    }
    if (!anyShown && q) html = '<div class="pal-actions"><button class="btn ghost" id="btnNewDevice" title="Создать своё устройство: фото, назначение, название и разъём из компонентов">+ Создать устройство</button></div>' +
      '<div class="pal-empty">Ничего не найдено по запросу «' + esc(($('#search').value || '').trim()) + '».</div>';
    el.innerHTML = html;
    el.scrollTop = st;
  }
  (function bindDevPurposeChips() {
    document.addEventListener('click', function (e) {
      var ch = e.target && e.target.closest ? e.target.closest('#devPurposeChips [data-purpose]') : null;
      if (!ch) return;
      var inp = document.getElementById('devFraction');
      if (inp) inp.value = ch.getAttribute('data-purpose');
      var all = document.querySelectorAll('#devPurposeChips [data-purpose]');
      for (var i = 0; i < all.length; i++) all[i].classList.toggle('active', all[i] === ch);
    });
    var dmi = document.getElementById('devFraction');
    if (dmi) dmi.addEventListener('input', function () {
      var v = dmi.value;
      var all = document.querySelectorAll('#devPurposeChips [data-purpose]');
      for (var i = 0; i < all.length; i++) all[i].classList.toggle('active', all[i].getAttribute('data-purpose') === v);
    });
  })();
  function paletteItemHtml(id) {
    var d = LIB[id];
    var del = d.custom ? '<button class="pal-del" data-del-type="' + id + '" title="Удалить свой компонент">×</button>' : '';
    var ren = d.custom ? '<button class="pal-edit" type="button" data-rename-type="' + id + '" title="Переименовать компонент">✎</button>' : '';
    return '<div class="pal-item" draggable="true" data-type="' + id + '" title="Клик — добавить, перетащить — на канву">' +
      paletteSVG(id) + ren + del + '<div class="pal-name">' + esc(d.name) + '</div></div>';
  }
  function paletteSubgroupHtml(key, title, color, list, q) {
    var collapsed = !q && !!paletteCollapsed[key];
    return '<div class="pal-subcat' + (collapsed ? ' collapsed' : '') + '" data-subcat-wrap="' + esc(key) + '">' +
      '<button type="button" class="pal-subcat-head" data-subcat-toggle="' + esc(key) + '" aria-expanded="' + (collapsed ? 'false' : 'true') + '" title="' + (collapsed ? 'Развернуть' : 'Свернуть') + '">' +
        '<span class="pal-subcat-dot" style="background:' + color + '"></span>' +
        '<span class="pal-subcat-name">' + esc(title) + '</span>' +
        '<span class="pal-subcat-count">' + list.length + '</span>' +
        '<span class="pal-subcat-chev"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5l3 3 3-3"/></svg></span>' +
      '</button>' +
      '<div class="pal-subcat-body"><div class="pal-grid">' + list.map(paletteItemHtml).join('') + '</div></div>' +
    '</div>';
  }
  function renderPalette() {
    var q = ($('#search').value || '').trim().toLowerCase();
    var el = $('#palette');
    var st = el.scrollTop;
    var tabEl = document.querySelector('.side.left .side-tab.active');
    var tab = tabEl ? tabEl.dataset.tab : 'lib';
    if (tab === 'wires') { renderWireLib(); return; }
    if (tab === 'devices') { renderDevices(); return; }
    var html = '<div class="pal-actions"><button class="btn ghost" id="btnNewType">+ Свой компонент</button><button class="btn ghost" id="btnCatalog" title="Каталог разъёмов и контактов: серии, характеристики, импорт CSV/JSON">Каталог…</button></div>';
    var any = false;
    function matchItem(id) {
      return !q || (LIB[id].name + ' ' + LIB[id].short + ' ' + id + ' ' + (LIB[id].search || '')).toLowerCase().indexOf(q) >= 0;
    }
    CAT_ORDER.forEach(function (cat) {
      var all = Object.keys(LIB).filter(function (id) {
        return (LIB[id].custom || LIB[id].inPalette) && LIB[id].cat === cat;
      });
      if (!all.length) return;
      if (cat === 'Соединитель') {
        var sub = '';
        var total = 0;
        var groups = [
          { key: 'conn:DT', series: 'DT', title: 'DT', color: '#d7dde5' },
          { key: 'conn:DTM', series: 'DTM', title: 'DTM', color: '#8fe08f' },
          { key: 'conn:DTP', series: 'DTP', title: 'DTP', color: '#ffb454' },
          { key: 'conn:SS34', ss34: true, title: 'TE SUPERSEAL 1.0', color: '#ff9a4d' }
        ];
        groups.forEach(function (g) {
          var list = all.filter(function (id) {
            var d = LIB[id];
            return (g.ss34 ? !!d.ss34 : d.series === g.series) && matchItem(id);
          });
          if (!list.length) return;
          total += list.length;
          sub += paletteSubgroupHtml(g.key, g.title, g.color, list, q);
        });
        /* v1.9.0: встроенные TE / Corsa — без общего заголовка «TE / CORSA»:
           отдельные сворачиваемые группы («вкладки») по числу контактов */
        var teByPins = {};
        all.forEach(function (id) {
          var d = LIB[id];
          if (!d.builtinConn || !matchItem(id)) return;
          var n = (d.pins || []).length;
          if (!teByPins[n]) teByPins[n] = [];
          teByPins[n].push(id);
        });
        Object.keys(teByPins).map(Number).sort(function (a, b) { return a - b; }).forEach(function (n) {
          var list = teByPins[n];
          total += list.length;
          sub += paletteSubgroupHtml('conn:TE:' + n, n + ' конт.', '#7cc4ff', list, q);
        });
        var extras = all.filter(function (id) { return !LIB[id].series && !LIB[id].ss34 && !LIB[id].builtinConn && matchItem(id); });
        if (extras.length) {
          total += extras.length;
          sub += paletteSubgroupHtml('conn:OTHER', 'Свои соединители', '#ff9a4d', extras, q);
        }
        if (!total) return;
        any = true;
        html += '<div class="cat"><div class="cat-title">' + cat + '</div>' + sub + '</div>';
      } else if (cat === 'Наконечники' || cat === 'Концы проводов') {
        var listLug = all.filter(matchItem);
        if (!listLug.length) return;
        any = true;
        html += paletteSubgroupHtml('cat:' + cat, cat, cat === 'Наконечники' ? '#ffbe6b' : '#7cc4ff', listLug, q);
      } else {
        var list = all.filter(matchItem);
        if (!list.length) return;
        any = true;
        html += '<div class="cat"><div class="cat-title">' + cat + '</div><div class="pal-grid">' + list.map(paletteItemHtml).join('') + '</div></div>';
      }
    });
    if (!any) html += '<div class="pal-empty">' + (q ? 'Ничего не найдено' : 'Своих компонентов пока нет — нажмите «+ Свой компонент».') + '</div>';
    el.innerHTML = html;
    el.scrollTop = st;
  }
  function renderModules() {
    var el = $('#palette');
    var html = '';
    MODULES.forEach(function (m) {
      html += '<div class="mod-card" data-mod="' + m.id + '"><div class="mod-head"><span class="mod-name">' + esc(m.name) + '</span><span class="mod-count">' + m.items.length + ' · ' + m.wires.length + '</span></div><div class="mod-desc">' + esc(m.desc) + '</div></div>';
    });
    el.innerHTML = html || '<div class="pal-empty">Нет модулей</div>';
  }

  function renderWireLib() {
    var el = $('#palette');
    var sec = wireSection(state.wireGauge) || WIRE_SECTIONS[4];
    var base = baseNameOf(state.wireColor) || 'красный';
    var stripe = state.wireColor2 ? baseNameOf(state.wireColor2) : null;
    var name = comboName(base, stripe);
    var baseHex = WIRE_BASE[base] || state.wireColor || '#c62828';
    var stripeHex = stripe ? WIRE_BASE[stripe] : null;
    var html = '';

    html += '<div class="wire-current">';
    html += '<div class="wc-eyebrow">Текущий провод</div>';
    html += '<span class="wc-line" style="background:' + baseHex + '">' + (stripeHex ? '<i style="background:' + stripeHex + '"></i>' : '') + '</span>';
    html += '<div class="wc-title">ПВАМ · ' + gaugeLabel(sec.mm2) + ' · ' + esc(name) + '</div>';
    html += '<div class="wc-sub">Медь · ПВХ · 48 В · −40…+105 °C</div>';
    html += '</div>';

    html += '<div class="cat"><div class="cat-title">Сечение</div><div class="sec-grid">';
    WIRE_SECTIONS.forEach(function (s) {
      html += '<button class="sec-chip' + (s.mm2 === sec.mm2 ? ' active' : '') + '" data-gauge="' + s.mm2 + '">' +
        '<b>' + String(s.mm2).replace('.', ',') + '</b><span>мм²</span></button>';
    });
    html += '</div></div>';

    html += '<div class="cat"><div class="cat-title">Цвет изоляции</div><div class="color-quick">';
    WIRE_COLORS_MAIN.forEach(function (c) {
      html += '<button class="color-chip' + (c.name === base ? ' active' : '') + '" data-base="' + c.name +
        '" title="' + esc(c.name) + '" style="background:' + c.c1 + '"></button>';
    });
    html += '</div></div>';

    html += '<div class="cat"><div class="cat-title">Полоса второго цвета</div><div class="color-quick">';
    html += '<button class="color-chip none' + (!stripe ? ' active' : '') + '" data-stripe="" title="Без полосы" style="background:' + baseHex + '"></button>';
    WIRE_COLORS_MAIN.forEach(function (c) {
      html += '<button class="color-chip' + (c.name === stripe ? ' active' : '') + '" data-stripe="' + c.name +
        '" title="' + esc(c.name) + ' полоса" style="background:' + baseHex + '"><i style="background:' + c.c1 + '"></i></button>';
    });
    html += '</div><div class="pal-hint">Полоса идёт вдоль всей длины провода. Выберите «без полосы» для одноцветной изоляции.</div></div>';

    /* v1.17.0: маркеры на концах провода — цвет + порядок; отступы только автоматические */
    html += '<div class="cat"><div class="cat-title">Маркеры на концах</div><div class="wm-colors">';
    WIRE_COLORS.forEach(function (c) {
      html += '<button type="button" class="wm-color' + (c.hex === state.wireMarkerPick ? ' active' : '') + '" data-wm-color="' + esc(c.hex) + '" title="' + esc(c.name) + '" style="background:' + c.hex + '"></button>';
    });
    html += '</div>';
    html += '<button type="button" class="btn ghost wm-add wm-add-wide" id="wmAdd" title="Добавить маркер на оба конца провода (отступы расставляются автоматически)">+ Маркер</button>';
    if (state.wireMarkers.length) {
      html += '<div class="wm-list">' + state.wireMarkers.map(function (m, i) {
        return '<div class="wm-row" data-wm-row="' + i + '"><span class="wm-dot" style="background:' + esc(m.color) + '"></span>' +
          '<span class="wm-name">Маркер ' + (i + 1) + '</span>' +
          '<button type="button" class="wm-del" data-wm-del="' + i + '" title="Убрать маркер">×</button></div>';
      }).join('') + '</div>';
    }
    html += '</div>';
    el.innerHTML = html;
  }

  function setWireSpec(gauge, base, stripe) {
    if (gauge != null) state.wireGauge = gauge;
    if (base) state.wireColor = WIRE_BASE[base] || state.wireColor;
    if (stripe !== undefined) state.wireColor2 = stripe ? (WIRE_BASE[stripe] || null) : null;
    var b = baseNameOf(state.wireColor) || 'красный';
    var s = state.wireColor2 ? baseNameOf(state.wireColor2) : null;
    state.wireColorName = comboName(b, s);
    saveAppSettings();
    updateWireHint();
    var leftTab = document.querySelector('.side.left .side-tab.active');
    if (leftTab && leftTab.dataset.tab === 'wires') renderWireLib();
    syncSettingsModal();
    if (state.rightTab === 'props' && Object.keys(state.sel).length === 1) renderInspector();
  }

  function updateWireHint() {
    if (state.viewMode === 'harness') {
      $('#wireHint').innerHTML = 'Жгут: кликните по двум узлам — участок жгута · <b>Esc</b> — отмена';
      return;
    }
    var sec = wireSection(state.wireGauge);
    var price = sec ? sec.price : 0;
    $('#wireHint').innerHTML = 'Провод: <b>' + gaugeLabel(state.wireGauge) + ' · ' + esc(state.wireColorName) +
      '</b> · ' + fmtN(price, 1) + ' ₽/м — клик по первому контакту, затем по второму · <b>Esc</b> — отмена';
  }

  var paletteEl = $('#palette');
  paletteEl.addEventListener('click', function (e) {
    if (e.target.closest('#btnNewType')) { openTypeModal(); return; }
    if (e.target.closest('#btnCatalog')) { openCatalogModal(); return; }
    if (e.target.closest('#btnNewDevice')) { openDeviceModal(); return; }
    var editDevBtn = e.target.closest('[data-edit-device]');
    if (editDevBtn) { openDeviceModal(editDevBtn.getAttribute('data-edit-device')); return; }
    var delDevBtn = e.target.closest('[data-del-device]');
    if (delDevBtn) {
      var ddId = delDevBtn.getAttribute('data-del-device');
      if (!delDevBtn.dataset.armed) {
        delDevBtn.dataset.armed = '1'; delDevBtn.textContent = '!'; delDevBtn.title = 'Нажмите ещё раз, чтобы удалить устройство';
        setTimeout(function () { if (delDevBtn.isConnected) { delete delDevBtn.dataset.armed; delDevBtn.textContent = '×'; delDevBtn.title = 'Удалить устройство'; } }, 2600);
        return;
      }
      customDevices = customDevices.filter(function (d) { return d.id !== ddId; });
      saveCustomDevices(); renderDevices();
      toast('Устройство удалено', 'ok');
      return;
    }
    var devCard = e.target.closest('[data-device]');
    if (devCard) { addCustomDevice(devCard.getAttribute('data-device')); return; }
    var editTypeBtn = e.target.closest('[data-rename-type]');
    if (editTypeBtn) { openTypeRenameDialog(editTypeBtn.getAttribute('data-rename-type')); return; }
    var subToggle = e.target.closest('[data-subcat-toggle]');
    if (subToggle) {
      var skey = subToggle.getAttribute('data-subcat-toggle');
      var swrap = subToggle.closest('.pal-subcat');
      var collapse = swrap ? !swrap.classList.contains('collapsed') : !paletteCollapsed[skey];
      if (swrap) swrap.classList.toggle('collapsed', collapse);
      paletteCollapsed[skey] = collapse;
      savePaletteGroups();
      subToggle.setAttribute('aria-expanded', collapse ? 'false' : 'true');
      subToggle.title = collapse ? 'Развернуть' : 'Свернуть';
      return;
    }
    var delBtn = e.target.closest('[data-del-type]');
    if (delBtn) {
      var did = delBtn.dataset.delType;
      var d = LIB[did];
      if (!d || !d.custom) return;
      if (project.components.some(function (x) { return x.type === did; })) { toast('Компонент используется на схеме — сначала удалите его', 'err'); return; }
      if (!delBtn.dataset.armed) {
        delBtn.dataset.armed = '1';
        delBtn.textContent = '!';
        delBtn.title = 'Нажмите ещё раз, чтобы удалить';
        setTimeout(function () {
          if (delBtn.isConnected) { delete delBtn.dataset.armed; delBtn.textContent = '×'; delBtn.title = 'Удалить свой компонент'; }
        }, 2600);
        return;
      }
      delete LIB[did];
      delete PREFIX[did];
      saveCustomTypes();
      renderPalette();
      toast('Компонент удалён из библиотеки', 'ok');
      return;
    }
    var wmColorBtn = e.target.closest('[data-wm-color]');
    if (wmColorBtn) { state.wireMarkerPick = wmColorBtn.getAttribute('data-wm-color') || '#f9a825'; renderWireLib(); return; }
    var wmDelBtn = e.target.closest('[data-wm-del]');
    if (wmDelBtn) {
      var wmDi = parseInt(wmDelBtn.getAttribute('data-wm-del'), 10);
      if (wmDi >= 0 && wmDi < state.wireMarkers.length) { state.wireMarkers.splice(wmDi, 1); saveAppSettings(); renderWireLib(); }
      return;
    }
    if (e.target.closest('#wmAdd')) {
      state.wireMarkers.push({ color: state.wireMarkerPick || '#f9a825' });
      saveAppSettings(); renderWireLib();
      toast('Маркер добавлен на оба конца провода', 'ok');
      return;
    }
    var secBtn = e.target.closest('.sec-chip');
    if (secBtn) { setWireSpec(parseFloat(secBtn.dataset.gauge), null); return; }
    var colBtn = e.target.closest('.color-chip');
    if (colBtn) {
      if (colBtn.hasAttribute('data-base')) setWireSpec(null, colBtn.dataset.base, undefined);
      else setWireSpec(null, null, colBtn.dataset.stripe || '');
      return;
    }
    var item = e.target.closest('.pal-item');
    if (item && $('#search').value && document.querySelector('.side-tab[data-tab="mods"]').classList.contains('active')) return;
    if (item) {
      var type = item.dataset.type;
      if (state.viewMode === '3d') { addComponent3D(type); return; }
      var rect = boardEl.getBoundingClientRect();
      var wc = toWorld(rect.width / 2, rect.height / 2);
      addComponent(type, wc.x, wc.y);
      return;
    }
    var mod = e.target.closest('.mod-card');
    if (mod) addModule(mod.dataset.mod);
  });
  paletteEl.addEventListener('change', function (e) {
    if (e.target.id === 'wireColorSelect') setWireSpec(null, e.target.value);
  });
  // drag from palette
  var ghost = $('#ghost');
  paletteEl.addEventListener('dragstart', function (e) {
    var item = e.target.closest('.pal-item');
    if (!item) { e.preventDefault(); return; }
    var devIdStart = item.getAttribute('data-device');
    if (devIdStart) {
      var dv0 = customDevices.filter(function (d) { return d.id === devIdStart; })[0];
      if (!dv0 || !LIB[dv0.connector]) { e.preventDefault(); return; }
      state.palDragDev = devIdStart; state.palDrag = null;
      ghost.innerHTML = dv0.photo ? '<img src="' + dv0.photo + '" style="max-width:90px;max-height:70px">' : paletteSVG(dv0.connector);
      ghost.hidden = false;
      e.dataTransfer.setData('text/plain', dv0.connector);
      e.dataTransfer.effectAllowed = 'copy';
      ghost.style.left = '0px'; ghost.style.top = '0px';
      return;
    }
    state.palDragDev = null;
    state.palDrag = item.dataset.type;
    ghost.innerHTML = paletteSVG(state.palDrag);
    ghost.hidden = false;
    var d = LIB[state.palDrag];
    e.dataTransfer.setData('text/plain', state.palDrag);
    e.dataTransfer.effectAllowed = 'copy';
    ghost.style.left = '0px'; ghost.style.top = '0px';
  });
  paletteEl.addEventListener('dragend', function () { state.palDrag = null; state.palDragDev = null; ghost.hidden = true; });
  document.addEventListener('dragover', function (e) {
    if (state.palDrag || state.ptDrag) { e.preventDefault(); ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px'; }
  });
  document.addEventListener('drop', function (e) {
    if (state.ptDrag) {
      e.preventDefault();
      var pid = state.ptDrag;
      state.ptDrag = null; ghost.hidden = true;
      if (state.viewMode === 'principal') {
        var prRect = boardEl.getBoundingClientRect();
        if (e.clientX >= prRect.left && e.clientX <= prRect.right && e.clientY >= prRect.top && e.clientY <= prRect.bottom) {
          var ptw = toWorld(e.clientX - prRect.left, e.clientY - prRect.top);
          addPrincipalFromMain(pid, ptw.x, ptw.y, true);
        }
      }
      return;
    }
    if (!state.palDrag) return;
    e.preventDefault();
    if (state.viewMode === '3d') { addComponent3D(state.palDrag); state.palDrag = null; ghost.hidden = true; return; }
    var rect = boardEl.getBoundingClientRect();
    var w = toWorld(e.clientX - rect.left, e.clientY - rect.top);
    if (state.palDragDev) {
      var dropDevId = state.palDragDev; state.palDragDev = null; state.palDrag = null; ghost.hidden = true;
      addCustomDevice(dropDevId, w.x, w.y);
      return;
    }
    addComponent(state.palDrag, w.x, w.y);
    state.palDrag = null; ghost.hidden = true;
  });

  /* ===================== inspector ===================== */
  var pinLock = null;
  function pinKey(cid, pid) { return cid + ':' + pid; }
  function wiresAtPin(cid, pid) {
    return project.wires.filter(function (w) {
      return (w.a.c === cid && w.a.p === pid) || (w.b.c === cid && w.b.p === pid);
    });
  }
  function pinUsed(cid, pid) { return wiresAtPin(cid, pid).length > 0; }
  function compVisiblePins(c) {
    var def = LIB[c.type];
    if (!c.hideUnused) return def.pins.slice();
    return def.pins.filter(function (p) { return pinUsed(c.id, p.id); });
  }
  function pinRowStep(def) {
    return FACE_ROW_H;
  }
  function compH(c) {
    var def = LIB[c.type];
    if (def.face && (def.table || def.grid)) {
      if (faceUsesGroups(def)) return faceTableLayout(c, def).height;
      var n = compVisiblePins(c).length;
      return FACE_TOP + n * pinRowStep(def) + FACE_BOTTOM;
    }
    return def.h;
  }
  function pinMaxNameLen(c) {
    var def = LIB[c.type];
    var mx = 0;
    def.pins.forEach(function (p) {
      var nm = (c.pinNames && c.pinNames[p.id]) || p.name || '';
      if (nm.length > mx) mx = nm.length;
    });
    return mx;
  }
  function compW(c) {
    var def = LIB[c.type];
    var charW = 7.5;
    var cap = 380;
    var minW = 240;
    var nameLen = pinMaxNameLen(c) + (def.tableW ? 3 : 0);
    var raw = FACE_NAME_X + nameLen * charW + FACE_PAD_RIGHT + FACE_PIN_INSET;
    var w = Math.ceil(Math.max(minW, Math.min(cap, raw)) / GRID) * GRID;
    return Math.max(GRID * 4, w);
  }
  function pinAttachedLeft(c, p, cw) {
    var ws = wiresAtPin(c.id, p.id);
    for (var k = 0; k < ws.length; k++) {
      var ww = ws[k];
      var oo = (ww.a.c === c.id && ww.a.p === p.id) ? ww.b : ww.a;
      var oc = compById(oo.c);
      if (!oc) continue;
      var opBase = pinPos(oc, oo.p);
      if (opBase && opBase.x < c.x + cw / 2) return true;
    }
    return false;
  }
  function pinTermPos(c, p) {
    var def = LIB[c.type];
    var w = compW(c);
    var x = w - FACE_PIN_INSET;
    if (faceUsesGroups(def)) {
      var lr = facePinRow(c, def, p.id);
      if (lr) return { x: Math.round(x), y: Math.round(lr.top + lr.h / 2) };
    }
    var idx = -1;
    compVisiblePins(c).forEach(function (vp, i) { if (vp.id === p.id) idx = i; });
    var y = FACE_TOP + Math.max(0, idx) * pinRowStep(def) + pinRowStep(def) / 2;
    return { x: Math.round(x), y: Math.round(y) };
  }
  function pinTermPosToward(c, p, towardX) {
    var def = LIB[c.type];
    var w = compW(c);
    var y;
    if (faceUsesGroups(def)) {
      var lr = facePinRow(c, def, p.id);
      y = lr ? lr.top + lr.h / 2 : FACE_TOP + FACE_ROW_H / 2;
    } else {
      var idx = -1;
      compVisiblePins(c).forEach(function (vp, i) { if (vp.id === p.id) idx = i; });
      y = FACE_TOP + Math.max(0, idx) * pinRowStep(def) + pinRowStep(def) / 2;
    }
    var left = towardX != null && towardX < c.x + w / 2;
    var x = left ? 0 : (w - FACE_PIN_INSET);
    return { x: Math.round(x), y: Math.round(y) };
  }
  function pinPosToward(c, pid, towardX) {
    var def = LIB[c.type], p = findPin(c, pid);
    if (!p) return null;
    if (def.face && (def.table || def.grid)) {
      var t = pinTermPosToward(c, p, towardX);
      return { x: c.x + t.x, y: c.y + t.y };
    }
    return pinPos(c, pid);
  }
  function clearPinHL() {
    Array.prototype.forEach.call(document.querySelectorAll('.face-cavity.hl, .pin-row.hl, .pin-dot.hl, .wire.hl, .h-seg.hl'), function (el) {
      el.classList.remove('hl');
      if (el.classList.contains('h-seg')) { el.style.stroke = ''; el.style.strokeWidth = ''; el.style.filter = ''; }
    });
  }
  function focusPin(cid, pid, withWires) {
    clearPinHL();
    if (!cid || !pid) return;
    var key = pinKey(cid, pid);
    Array.prototype.forEach.call(document.querySelectorAll('[data-fpin="' + key + '"]'), function (el) { el.classList.add('hl'); });
    Array.prototype.forEach.call(document.querySelectorAll('.pin-row[data-pin-row="' + pid + '"]'), function (el) { el.classList.add('hl'); });
    if (!withWires) return;
    wiresAtPin(cid, pid).forEach(function (w) {
      var g = document.querySelector('g[data-wire="' + w.id + '"]');
      if (g) g.classList.add('hl');
      var other = (w.a.c === cid && w.a.p === pid) ? w.b : w.a;
      Array.prototype.forEach.call(document.querySelectorAll('g[data-comp="' + other.c + '"] .pin-dot[data-pin="' + other.p + '"]'), function (el) { el.classList.add('hl'); });
var hcW = 0, hcY = 0;
  if (state.harnessClickCandidate && state.harnessClickCandidate.id) { hcW = state.harnessClickCandidate.x; hcY = state.harnessClickCandidate.y; }
  if (state.viewMode === 'harness') {
        var p = harnessWirePath(w);
        if (!p) return;
        p.segs.forEach(function (sid) {
          var seg = document.querySelector('g[data-hseg="' + sid + '"] .h-seg');
          if (seg) { seg.classList.add('hl'); seg.style.stroke = w.color; seg.style.strokeWidth = '7'; seg.style.filter = 'drop-shadow(0 0 6px ' + w.color + ')'; }
        });
      }
    });
  }
  function selectedCompId() {
    var keys = Object.keys(state.sel);
    return keys.length === 1 ? keys[0] : null;
  }
  function applyPinLock() {
    if (!pinLock) return;
    var parts = pinLock.split(':');
    if (!state.sel[parts[0]]) { pinLock = null; return; }
    focusPin(parts[0], parts[1], true);
  }
  document.addEventListener('mouseover', function (e) {
    var f = e.target.closest ? e.target.closest('[data-fpin]') : null;
    if (f) {
      var a = f.getAttribute('data-fpin').split(':');
      focusPin(a[0], a[1], true);
      return;
    }
    var r = e.target.closest ? e.target.closest('[data-pin-row]') : null;
    if (r) {
      var cid = selectedCompId();
      if (cid) focusPin(cid, r.getAttribute('data-pin-row'), false);
    }
  });
  document.addEventListener('mouseout', function (e) {
    if (e.target.closest && e.target.closest('[data-fpin],[data-pin-row]')) {
      if (pinLock) applyPinLock(); else clearPinHL();
    }
  });
  document.addEventListener('click', function (e) {
    var r = e.target.closest ? e.target.closest('[data-pin-row]') : null;
    if (!r) return;
    var cid = selectedCompId();
    if (!cid) return;
    var key = pinKey(cid, r.getAttribute('data-pin-row'));
    pinLock = (pinLock === key) ? null : key;
    if (pinLock) focusPin(cid, r.getAttribute('data-pin-row'), true); else clearPinHL();
    showPinNote(cid, r.getAttribute('data-pin-row'));
  });
  document.addEventListener('click', function (e) {
    if (!e.target.closest) return;
    var fl = e.target.closest('[data-flip-side]');
    if (!fl) return;
    toggleFaceSide(fl.getAttribute('data-flip-side'));
  });
  function showPinNote(cid, pid) {
    var list = document.querySelector('.pin-list');
    var row = list ? list.querySelector('.pin-row[data-pin-row="' + pid + '"]') : null;
    var c = compById(cid), def = c && LIB[c.type];
    if (!def) { return; }
    var found = null;
    (def.pins || []).forEach(function (p) { if (p.id === pid) found = p; });
    if (list) {
      Array.prototype.forEach.call(list.querySelectorAll('.pin-note'), function (el) { el.remove(); });
    }
    if (!row || !(found && found.note)) { return; }
    var div = document.createElement('div');
    div.className = 'pin-note';
    var grpMeta = '';
    if (found.groupTitle) {
      var gc = found.groupColor || '#8ea0b6';
      grpMeta += '<div class="pin-note-grp" style="color:' + gc + '"><i style="background:' + gc + '"></i>Группа: ' + esc(found.groupTitle);
      if (found.outPins && found.outPins.length > 1) grpMeta += ' · пины ' + esc(found.outPins.join(' + '));
      grpMeta += '</div>';
    }
    div.innerHTML = '<div class="pin-note-title">Контакт ' + esc((found.group ? found.id : (found.label || found.id))) + ' — ' + esc(found.name || '') + '</div>' + grpMeta + esc(found.note);
    row.parentNode.insertBefore(div, row.nextSibling);
  }
function renderInspector() {
    var el = $('#inspector');
    if (state.rightTab === 'checks') { renderChecks(); return; }
    if (state.rightTab === 'spec') { renderSpec(); return; }
    if (state.rightTab === 'cutlist') { renderCutList(); return; }
    if (state.rightTab === 'build') { renderBuildChecklist(); return; }
    if (state.rightTab === 'revs') { renderRevisions(); return; }
    var count = Object.keys(state.sel).length;
    if (state.viewMode === 'harness') { renderHarnessInspector(el); return; }
    if (state.viewMode === 'principal') { renderPrincipalInspector(el); return; }
    if (count === 1) {
      var id = Object.keys(state.sel)[0];
      if (id && id[0] === 'w') renderWireInspector(el, id);
      else renderCompInspector(el, id);
    } else if (count > 1) renderMultiInspector(el);
    else renderEmptyInspector(el);
  }
  function renderEmptyInspector(el) {
    if (state.viewMode === '3d') {
      var v = d3Cfg();
      el.innerHTML =
        section('Вид 3D',
          '<div class="field"><label>Поворот камеры: ' + Math.round(v.yaw * 180 / Math.PI) + '°</label><input class="input" type="range" data-d3cam="yaw" min="-180" max="180" step="1" value="' + Math.round(v.yaw * 180 / Math.PI) + '"></div>' +
          '<div class="field"><label>Наклон: ' + Math.round(v.elev * 180 / Math.PI) + '°</label><input class="input" type="range" data-d3cam="elev" min="8" max="83" step="1" value="' + Math.round(v.elev * 180 / Math.PI) + '"></div>' +
          '<div class="row2">' + button('btn ghost', 'd3reset', 'Сбросить камеру') + button('btn ghost', 'd3from2d', 'Позиции из 2D') + '</div>') +
        section('Как пользоваться',
          '<div class="spec-empty" style="text-align:left;padding:2px 0">' +
          '• Тяните компонент — перемещение по полу.<br>• <b>Shift</b> + тяните — подъём по высоте.<br>• Тяните пустое место — вращение камеры.<br>• <b>Пробел</b> / СКМ — панорама, колесо — масштаб.<br>• Стрелки — сдвиг выбранного на ' + GRID + '.</div>');
      return;
    }
    el.innerHTML = '<div class="insp-empty">' +
      '<div class="insp-empty-ico">⌀</div>' +
      '<div class="insp-empty-title">Ничего не выбрано</div>' +
      '<div class="insp-empty-sub">Чтобы открыть свойства, нажмите ПКМ по компоненту, проводу или узлу жгута и выберите «Свойства». Клик по контакту — проложить провод.</div>' +
      '</div>';
  }
  function renderPrincipalInspector(el) {
    var keys = Object.keys(state.sel || {}).filter(function (k) { return !!state.sel[k]; });
    if (keys.length === 1) {
      var link = principalLinkById(project, keys[0]);
      if (link) { renderPrincipalLinkInspector(el, link); return; }
      var sp = principalSpliceById(project, keys[0]);
      if (sp) { renderPrincipalSpliceInspector(el, sp); return; }
      var c = principalCompById(project, keys[0]);
      if (c) { renderPrincipalBlockInspector(el, c); return; }
    }
    el.innerHTML =
      section('Лист А4', kv('Лист', esc(project.name || '')) + kv('Формат', 'A4 · 297×210 мм') + kv('Компонентов', project.components.length) + kv('Связей', (project.links && project.links.length) || 0)) +
      section('Как пользоваться', '<div class="spec-empty" style="text-align:left;padding:2px 0">' +
        '• Компоненты добавляются из списка «Компоненты основной схемы» слева на текущий лист.<br>' +
        '• Выберите блок и тяните за маркеры на краях/углах — размер изменится.<br>' +
        '• Нажмите на край блока, затем на край другого блока — связь автоматически привяжется к проводу из вкладки «Схема» и получит его цвет.<br>' +
        '• Можно завершить маршрут на другом краю того же блока — получится перемычка (если в «Схеме» есть провод между контактами этого блока).<br>' +
        '• Если при маршруте навести провод на другой провод и отпустить — провода сращиваются: в точке появится узел-сростка.<br>' +
        '• Чтобы вывести провод на лист без второго компонента, нажмите на край блока и затем на свободное место листа — появится свободный вывод. ПКМ по такому проводу — примечание к выводу; оно показывается в рамке рядом с концом провода со стрелкой от провода.<br>' +
        '• Провод можно перетаскивать мышью в сторону; двойной клик по нему выравнивает трассу обратно.<br>' +
        '• У границ компонентов цвет провода дублируется овальной меткой: R — красный, W — белый, B — чёрный, YB — жёлто-чёрный и т.д.<br>' +
        '• Круглая кнопка «К» со стрелками вверх внизу справа добавит недостающие связи между компонентами листа; уже проложенные провода останутся на месте.<br>' +
        '• Двойной клик по обозначению перехода открывает лист-адресат и подсвечивает парный переход; обычный клик снимает выделение.<br>' +
        '• Наконечник с названием на GND (например, GND или GND-кузов) показывается обозначением массы.<br>' +
        '• Колёсико — масштаб, Пробел/СКМ — панорама, Esc — отмена, Delete — удалить.</div>');
  }
  function renderPrincipalSpliceInspector(el, sp) {
    var page = project;
    var host = principalLinkById(page, sp.linkId);
    var hb = host ? principalLinkBinding(page, host) : null;
    var attached = (page.links || []).filter(function (l) { return l && (l.a.sp === sp.id || l.b.sp === sp.id); });
    var rows = kv('Тип', 'Сростка проводов') + kv('Основной провод', esc(hb && hb.wire ? (hb.wire.label || '—') : '—')) +
      kv('Ответвлений', String(attached.length));
    var list = '';
    attached.forEach(function (l) {
      var bind = principalLinkBinding(page, l);
      var ca = l.a.c ? principalCompById(page, l.a.c) : null;
      var cb = l.b.c ? principalCompById(page, l.b.c) : null;
      var col = bind ? (bind.wire.color || '#c62828') : '#8b98a6';
      var pin = bind ? (l.a.sp ? (cb ? bind.pinB : null) : (ca ? bind.pinA : null)) : null;
      var comp = l.a.sp ? cb : ca;
      list += '<div class="p-insp-link" data-pselect-link="' + l.id + '"><span class="p-dot" style="background:' + esc(col) + '"></span><span>' +
        esc((comp ? (comp.ref || comp.name || '?') : '?') + (pin ? ':' + pin.id : '') + ' → сростка') + '</span></div>';
    });
    el.innerHTML =
      section('Сростка проводов', rows + '<p style="margin:6px 0 0;font-size:10.5px;color:var(--dim)">Точка соединения на основном проводе. Чтобы добавить ещё один провод, начните маршрут от края блока и завершите его на этом узле или на основном проводе.</p>') +
      (attached.length ? section('Присоединённые провода', list) : '') +
      section('Действия', '<button class="btn danger wide" id="pInspSpliceDelete">Удалить сростку</button>');
    var dl = $('#pInspSpliceDelete');
    if (dl) dl.addEventListener('click', function () { state.sel = {}; state.sel[sp.id] = true; principalDeleteSelection(); });
    el.querySelectorAll('[data-pselect-link]').forEach(function (row) {
      row.addEventListener('click', function () {
        var lid = row.getAttribute('data-pselect-link');
        state.sel = {}; state.sel[lid] = true;
        renderAll();
      });
    });
  }
  function renderPrincipalBlockInspector(el, c) {
    var page = project, def = LIB[c.type] || { name: c.type };
    var links = (page.links || []).filter(function (l) { return l.a.c === c.id || l.b.c === c.id; });
    var root = principalRootForPage(page), src = null;
    (root.components || []).forEach(function (m) { if (m.id === c.fromId) src = m; });
    var rows = '';
    links.forEach(function (l) {
      var bind = principalLinkBinding(page, l);
      var ca = l.a.c ? principalCompById(page, l.a.c) : null, cb = l.b.c ? principalCompById(page, l.b.c) : null;
      var col = bind ? (bind.wire.color || '#c62828') : '#8b98a6';
      var myPin = bind ? (l.a.c === c.id ? bind.pinA : bind.pinB) : null;
      var otherPin = bind ? (l.a.c === c.id ? bind.pinB : bind.pinA) : null;
      var otherC = l.a.c === c.id ? cb : ca;
      var otherTxt = otherC ? ((otherC.ref || '?') + ':' + (otherPin ? otherPin.id : '?')) : ((l.a.sp || l.b.sp) ? 'сростка' : ((l.a.free || l.b.free) ? 'вывод на лист' : '?'));
      rows += '<div class="p-insp-link" data-pselect-link="' + l.id + '"><span class="p-dot" style="background:' + esc(col) + '"></span><span>' +
        esc((myPin ? myPin.id : '?') + ' ↔ ' + otherTxt) + '</span></div>';
    });
    el.innerHTML =
      section('Блок на листе', kv('Тип', esc(def.name)) +
        field('Обозначение', '<input class="input" id="pInspRef" value="' + esc(c.ref || '') + '">') +
        field('Наименование', '<input class="input" id="pInspName" value="' + esc(c.name || '') + '">') +
        '<div class="row2">' + field('Ширина, px', '<input class="input" id="pInspW" type="number" step="20" min="80" value="' + principalCompW(c) + '">') +
        field('Высота, px', '<input class="input" id="pInspH" type="number" step="20" min="60" value="' + principalCompH(c) + '">') + '</div>' +
        '<p style="margin:6px 0 0;font-size:10.5px;color:var(--dim)">Тяните блок за края и угловые маркеры, чтобы менять размер.</p>') +
      (src ? section('Связь с основной схемой', kv('Компонент', esc(((src.ref || '') + ' · ' + (src.name || '')).trim()))) : '') +
      section('Связи на листе', rows || '<div class="spec-empty">Связей пока нет. Нажмите на край блока и затем на край другого блока.</div>') +
      section('Действия', '<button class="btn danger wide" id="pInspDelete">Удалить с листа</button>');
    function commitField(fn) {
      pushHistory();
      fn();
      principalClampBlock(c, page);
      renderAll();
      pushHistoryAfter();
      scheduleAutosave();
    }
    var ir = $('#pInspRef');
    if (ir) ir.addEventListener('change', function () { var v = ir.value.trim(); commitField(function () { c.ref = v; }); });
    var iname = $('#pInspName');
    if (iname) iname.addEventListener('change', function () { var v = iname.value.trim(); commitField(function () { c.name = v || def.name; }); });
    var iw = $('#pInspW');
    if (iw) iw.addEventListener('change', function () { var v = snap(parseFloat(iw.value) || principalCompW(c)); commitField(function () { c.bw = v; }); });
    var ih = $('#pInspH');
    if (ih) ih.addEventListener('change', function () { var v = snap(parseFloat(ih.value) || principalCompH(c)); commitField(function () { c.bh = v; }); });
    var pb = $('#pInspDelete');
    if (pb) pb.addEventListener('click', function () { state.sel = {}; state.sel[c.id] = true; principalDeleteSelection(); });
    el.querySelectorAll('[data-pselect-link]').forEach(function (row) {
      row.addEventListener('click', function () {
        var lid = row.getAttribute('data-pselect-link');
        state.sel = {}; state.sel[lid] = true;
        renderAll();
      });
    });
  }
  function renderPrincipalLinkInspector(el, link) {
    var page = project;
    var ca = link.a.c ? principalCompById(page, link.a.c) : null, cb = link.b.c ? principalCompById(page, link.b.c) : null;
    var aBreak = link.a.brk ? principalBreakById(page, link.a.brk) : null;
    var bBreak = link.b.brk ? principalBreakById(page, link.b.brk) : null;
    var aSp = link.a.sp ? principalSpliceById(page, link.a.sp) : null;
    var bSp = link.b.sp ? principalSpliceById(page, link.b.sp) : null;
    var bind = principalLinkBinding(page, link);
    var compSingle = !ca && cb ? cb : (ca && !cb ? ca : null);
    var wires = [];
    if (ca && cb) wires = principalMainWiresBetween(page, ca, cb);
    else if (compSingle && compSingle.fromId) {
      var rootW = principalRootForPage(page);
      var idaW = compSingle.fromId;
      var usedAllW = principalUsedWiresAll(rootW);
      wires = ((rootW && rootW.wires) || []).filter(function (w) {
        if (!w || !w.a || !w.b) return false;
        if (w.a.c !== idaW && w.b.c !== idaW) return false;
        return w.id === link.wireId || !usedAllW[w.id];
      });
    }
    var wire = bind ? bind.wire : null;
    var aFree = !!(link.a && link.a.free), bFree = !!(link.b && link.b.free);
    var freeEp = aFree ? link.a : (bFree ? link.b : null);
    var aTxt = ca ? ((ca.ref || '') + ' · ' + (bind && bind.pinA ? bind.pinA.full : '?')) : (aBreak ? ('Переход «' + aBreak.code + '»') : (aSp ? 'Сростка проводов' : (aFree ? 'Вывод на лист' : '?')));
    var bTxt = cb ? ((cb.ref || '') + ' · ' + (bind && bind.pinB ? bind.pinB.full : '?')) : (bBreak ? ('Переход «' + bBreak.code + '»') : (bSp ? 'Сростка проводов' : (bFree ? 'Вывод на лист' : '?')));
    var rows = kv('От', esc(aTxt)) + kv('До', esc(bTxt));
    if (wire) {
      rows += kv('Провод', esc(wire.label || '—')) +
        kv('Цвет', esc(wire.colorName || wireBase(wire) || '')) +
        kv('Сечение', esc(gaugeLabel(wire.gauge)));
    } else {
      rows += '<div class="pin-note" style="margin-top:8px">Провод основной схемы не найден. Возможно, он удалён или изменён на вкладке «Схема».</div>';
    }
    var opts = '<option value="">В «Схеме» нет подходящих проводов</option>';
    if (wires.length) {
      opts = wires.map(function (w) {
        var pA = '', pB = '';
        if (ca && cb && w.a && w.b) {
          if (w.a.c === ca.fromId && w.b.c === cb.fromId) { pA = w.a.p; pB = w.b.p; }
          else if (w.a.c === cb.fromId && w.b.c === ca.fromId) { pA = w.b.p; pB = w.a.p; }
        } else if (compSingle && w.a && w.b) {
          var onA = w.a.c === compSingle.fromId;
          pA = onA ? w.a.p : (w.b.c === compSingle.fromId ? w.b.p : '');
          var otherEp = onA ? w.b : w.a;
          pB = otherEp && otherEp.w ? '↳ ответвление' : (otherEp && otherEp.p ? String(otherEp.p) : '?');
        }
        var txt = (w.label || '—') + (pA || pB ? ' · ' + pA + ' → ' + pB : '') + ' · ' + (w.colorName || wireBase(w) || '');
        return '<option value="' + esc(w.id) + '"' + (w.id === link.wireId ? ' selected' : '') + '>' + esc(txt) + '</option>';
      }).join('');
    }
    var swatch = wire ? '<div class="wc-line" style="background:' + esc(wire.color || '#c62828') + '">' +
      (wire.color2 ? '<i style="background:' + esc(wire.color2) + '"></i>' : '') + '</div>' : '';
    el.innerHTML =
      section('Связь на листе', rows) +
      section('Провод из основной схемы', swatch + '<select class="select" id="pLinkWireSel">' + opts + '</select>' +
        '<p style="margin:6px 0 0;font-size:10.5px;color:var(--dim)">Цвет и контакты берутся из выбранного провода вкладки «Схема». У границ компонентов цвет дублируется овальной меткой (R, W, B, YB…).</p>' +
        '<p style="margin:5px 0 0;font-size:10.5px;color:var(--dim)">Тяните провод мышью, чтобы сдвинуть трассу; двойной клик возвращает ровную линию.</p>') +
      (freeEp ? section('Примечание к выводу',
        '<textarea class="textarea" id="pLinkFreeNote" rows="2" maxlength="300" placeholder="Например: к датчику давления">' + esc(freeEp.note || '') + '</textarea>' +
        '<button class="btn wide" id="pLinkFreeNoteSave" style="margin-top:6px">Сохранить примечание</button>' +
        '<p style="margin:6px 0 0;font-size:10.5px;color:var(--dim)">Текст показывается в рамке рядом с концом провода; от провода к рамке идёт стрелка. Окно также открывается по ПКМ по проводу.</p>') : '') +
      section('Действия',
        ((Math.abs(Number(link.offset) || 0) > 0.01) ? '<button class="btn wide" id="pInspLinkReset" style="margin-bottom:6px">Выровнять провод</button>' : '') +
        '<button class="btn danger wide" id="pInspDeleteLink">Удалить связь</button>');
    var sel = $('#pLinkWireSel');
    if (sel) sel.addEventListener('change', function () {
      var val = sel.value;
      if (!val) return;
      var chosen = sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].textContent : val;
      pushHistory();
      link.wireId = val;
      renderAll();
      pushHistoryAfter();
      scheduleAutosave();
      toast('Связь переназначена: ' + chosen, 'ok');
    });
    var rs = $('#pInspLinkReset');
    if (rs) rs.addEventListener('click', function () {
      pushHistory();
      link.offset = 0;
      renderAll();
      pushHistoryAfter();
      scheduleAutosave();
      toast('Провод выровнен', 'ok');
    });
    var fn = $('#pLinkFreeNote'), fnSave = $('#pLinkFreeNoteSave');
    if (fnSave && fn && freeEp) fnSave.addEventListener('click', function () {
      var v = String(fn.value || '').replace(/\s+$/, '');
      if ((freeEp.note || '') === v) { toast('Примечание не изменилось', 'ok'); return; }
      pushHistory();
      freeEp.note = v;
      renderAll();
      pushHistoryAfter();
      scheduleAutosave();
      toast(v ? 'Примечание сохранено' : 'Примечание очищено', 'ok');
    });
    var dl = $('#pInspDeleteLink');
    if (dl) dl.addEventListener('click', function () { state.sel = {}; state.sel[link.id] = true; principalDeleteSelection(); });
  }
  var pNoteLinkId = null;
  function openPrincipalNoteDialog(linkId) {
    if (!hostProject || state.viewMode !== 'principal') return;
    var link = principalLinkById(project, linkId);
    if (!link) return;
    var ep = (link.a && link.a.free) ? link.a : ((link.b && link.b.free) ? link.b : null);
    if (!ep) return;
    var dlg = document.getElementById('pNoteModal');
    if (!dlg) return;
    pNoteLinkId = link.id;
    var ta = document.getElementById('pnText');
    if (ta) ta.value = ep.note || '';
    dlg.hidden = false;
    if (ta) { try { ta.focus(); } catch (e) { } }
  }
  function closePrincipalNoteDialog() {
    var dlg = document.getElementById('pNoteModal');
    if (dlg) dlg.hidden = true;
    pNoteLinkId = null;
  }
  function savePrincipalNoteDialog(clear) {
    var ta = document.getElementById('pnText');
    if (!pNoteLinkId) { closePrincipalNoteDialog(); return; }
    var link = principalLinkById(project, pNoteLinkId);
    var ep = link && ((link.a && link.a.free) ? link.a : ((link.b && link.b.free) ? link.b : null));
    if (ep) {
      var val = clear ? '' : (ta ? String(ta.value || '').replace(/\s+$/, '') : '');
      if ((ep.note || '') !== val) {
        pushHistory();
        ep.note = val;
        renderAll();
        pushHistoryAfter();
        scheduleAutosave();
        toast(val ? 'Примечание сохранено' : 'Примечание очищено', 'ok');
      }
    }
    closePrincipalNoteDialog();
  }
  (function bindPrincipalNoteModal() {
    var dlg = document.getElementById('pNoteModal');
    if (!dlg) return;
    dlg.addEventListener('click', function (e) {
      if (e.target === dlg) { closePrincipalNoteDialog(); return; }
      if (e.target.closest && e.target.closest('#pnClose')) { closePrincipalNoteDialog(); return; }
      if (e.target.closest && e.target.closest('#pnCancel')) { closePrincipalNoteDialog(); return; }
      if (e.target.closest && e.target.closest('#pnClear')) { savePrincipalNoteDialog(true); return; }
      if (e.target.closest && e.target.closest('#pnSave')) { savePrincipalNoteDialog(false); return; }
    });
  })();
  function pinRowByDef(def, pid) {
    for (var i = 0; i < def.pins.length; i++) if (def.pins[i].id === pid) return def.pins[i];
    return null;
  }
  function pinRowInspectorHtml(c, p) {
    var conns = connAt(c.id, p.id);
    var val = (c.pinNames && c.pinNames[p.id]) || '';
    var side = (c.pinSides && c.pinSides[p.id]) || 'R';
    var status = conns.length ? '<span class="ps on">● ' + conns.length + '</span>' : '<span class="ps off">○</span>';
    var pidStyle = p.color ? ' style="color:' + p.color + '"' : '';
    var pidTxt = p.group ? p.id : (p.label || p.id);
    var linkTitle = '';
    var fromKey = c.pinNameFrom && c.pinNameFrom[p.id];
    if (fromKey) {
      var fs = String(fromKey), fi = fs.lastIndexOf(':');
      var srcLabel = fi > 0 ? refOf(fs.slice(0, fi)) + ':' + fs.slice(fi + 1) : fs;
      linkTitle = ' title="Название получено от контакта ' + esc(srcLabel) + '. Измените здесь, чтобы переименовать только этот контакт."';
    } else {
      var trg = linkedPinTargets(pinKey(c.id, p.id));
      if (trg.length) {
        var trgNames = trg.map(function (t) { return refOf(t.c.id) + ':' + t.p; }).join(', ');
        linkTitle = ' title="От этого контакта названы: ' + esc(trgNames) + '. При переименовании обновятся только они."';
      }
    }
    return '<div class="pin-row" data-pin-row="' + p.id + '"><span class="pn"' + pidStyle + '>' + esc(pidTxt) + '</span>' +
      '<input class="pin-input" data-pin-name="' + p.id + '" value="' + esc(val) + '" placeholder="' + esc(p.name || 'назначение') + '"' + linkTitle + '>' +
      '<button class="pin-side" data-pin-side="' + p.id + '" title="Сторона контакта: ' + (side === 'L' ? 'слева' : 'справа') + '. Нажмите, чтобы перенести">' + side + '</button>' +
      status + '</div>';
  }
  function groupedPinListHtml(c, def) {
    var html = '';
    def.groups.forEach(function (g) {
      var pinCount = 0;
      (g.items || []).forEach(function (it) { pinCount += it.pins.length; });
      if (!pinCount) return;
      html += '<div class="pin-group-h" data-pin-group="' + g.key + '"><i style="background:' + g.color + '"></i><b>' + esc(g.title) + '</b><span>' + esc(groupCountText(g, g.kind === 'output' ? g.items.length : pinCount, pinCount)) + '</span></div>';
      (g.items || []).forEach(function (it) {
        it.pins.forEach(function (pid) {
          var p = pinRowByDef(def, pid);
          if (p) html += pinRowInspectorHtml(c, p);
        });
      });
    });
    return html;
  }
  function groupsInfoHtml(def) {
    var html = '<p style="margin:0 0 8px;font-size:11px;color:var(--dim)">Группировка по PDF: выходы разделены по номинальному току. Силовые выходы занимают несколько пинов разъёма (20А — 2 пина, 25А — 3 пина, 10А PWM — 2 пина), выходы 8А — по одному пину.</p><div class="pgrp-list">';
    def.groups.forEach(function (g) {
      var nPins = 0; (g.items || []).forEach(function (it) { nPins += it.pins.length; });
      var nOut = g.kind === 'output' ? (g.items || []).length : nPins;
      html += '<div class="pgrp-item" data-pgrp="' + g.key + '" style="--gc:' + g.color + '">';
      html += '<div class="pgrp-head"><i class="pgrp-dot"></i><b>' + esc(g.title) + '</b><span class="pgrp-cnt">' + esc(groupCountText(g, nOut, nPins)) + '</span></div>';
      if (g.kind === 'output') {
        html += '<div class="pgrp-chips">';
        (g.items || []).forEach(function (it) {
          html += '<span class="pgrp-chip"' + (it.pins.length > 1 ? ' title="Выход занимает несколько пинов"' : '') + '>#' + it.num + ' · ' + esc(it.pins.join(' + ')) + '</span>';
        });
        html += '</div>';
      } else {
        var allPins = []; (g.items || []).forEach(function (it) { allPins = allPins.concat(it.pins); });
        html += '<div class="pgrp-pins">' + esc(allPins.join(' · ')) + '</div>';
      }
      if (g.note) html += '<div class="pgrp-note">' + esc(g.note) + '</div>';
      html += '</div>';
    });
    html += '</div>';
    return html;
  }
  function groupsSummaryHtml(def) {
    if (!faceUsesGroups(def)) return '';
    var html = '<div class="h-pinout-groups">';
    def.groups.forEach(function (g) {
      var nPins = 0; (g.items || []).forEach(function (it) { nPins += it.pins.length; });
      var nOut = g.kind === 'output' ? (g.items || []).length : nPins;
      html += '<span class="hg-chip" style="--gc:' + g.color + '"><i></i>' + esc(g.title) + '<b>' + esc(groupShortCount(g, nOut, nPins)) + '</b></span>';
    });
    html += '</div>';
    return html;
  }
  function groupShortCount(g, nOut, nPins) {
    if (g.kind === 'output') return nOut + ' вых.';
    if (g.kind === 'input') return nPins + ' вх.';
    if (g.kind === 'bus') return nPins + ' конт.';
    if (g.kind === 'gnd') return nPins + ' пина';
    return nPins + ' пин';
  }
  function renderCompInspector(el, id) {
    var c = compById(id); if (!c) { renderProjectInspector(el); return; }
    var def = LIB[c.type];
    var pins = faceUsesGroups(def)
      ? groupedPinListHtml(c, def)
      : def.pins.map(function (p) { return pinRowInspectorHtml(c, p); }).join('');
    var groupsBlock = faceUsesGroups(def) ? section('Группы выходов по току', groupsInfoHtml(def)) : '';
    var connBlock = '';
    if (def.face && !def.grid) {
      var vsf = c.viewSide === 'front' ? 'front' : 'back';
      var fs = facePanelSVG({ id: c.id, type: c.type, x: 0, y: 0, ref: c.ref || '', name: c.name || '', viewSide: vsf }, false, true);
      var arrowTxt = def.aiModel
        ? (vsf === 'front' ? 'Вид спереди (зеркально) · счёт номеров справа налево' : 'Вид сзади (со стороны проводов) · счёт номеров слева направо')
        : def.deutschInfo
          ? (vsf === 'front' ? 'Вид спереди (зеркально)' : 'Вид со стороны проводов')
          : (vsf === 'front' ? 'Вид спереди (зеркально): A — TE 2389578-1, B — TE 2389578-2' : 'Вид со стороны проводов: A — TE 2389578-1, B — TE 2389578-2');
      var faceInfo = def.aiModel
        ? '<p style="margin:8px 0 6px;font-size:10.5px;color:var(--dim)">' + (vsf === 'front' ? 'Вид спереди — зеркально, со стороны пинов. Счёт номеров: справа налево.' : 'Вид сзади — со стороны проводов. Счёт номеров: слева направо.') + '</p>' +
          '<p style="margin:0 0 6px;font-size:10.5px;color:var(--dim)">Векторные контуры и распиновка из 3D-модели <b>' + esc(def.aiModel.filename || '') + '</b>. Кнопка «Развернуть пины» зеркалит распиновку и меняет направление счёта.</p>'
        : def.deutschInfo
          ? deutschInfoHtml(def, vsf)
          : '<p style="margin:8px 0 6px;font-size:10.5px;color:var(--dim)">' + (vsf === 'front' ? 'Вид спереди — зеркально, как при взгляде на разъём со стороны ответной части (пинов).' : 'Вид сзади — со стороны проводов, как на чертеже TE C-2389578.') + '</p>' +
            '<p style="margin:0 0 6px;font-size:10.5px;color:var(--dim)"><b>Разъёмы A и B — TE AMP SUPERSEAL 1.0 Plug Housing 34 pos (SINGLE)</b>: <b>A — 2389578-1</b> (Coding 1, один вырез), <b>B — 2389578-2</b> (Coding 2, два выреза). Ряды 9 / 8 / 8 / 9 со сдвигом рядов 2–3 на полшага; нумерация 1–34 построчно, на виде сзади слева направо, на виде спереди — зеркально.</p>' +
            '<p style="margin:0;font-size:10.5px;color:var(--dim)">Красный — силовые 20/25 А · жёлтый — 8 А · маджента — PWM · серый — входы · зелёный — CAN · синий — 0V.</p>';
      connBlock = section('Разъём (вид фишки)',
        '<div class="pinout-box face-box"><svg viewBox="0 0 ' + (def.previewW || def.w) + ' ' + (def.previewH || def.h) + '" width="100%" preserveAspectRatio="xMidYMid meet">' + fs + '</svg></div>' +
        '<div class="view-arrow">' +
        '<svg viewBox="0 0 120 16" width="120" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M104 3l8 5-8 5"/><path d="M112 8H8M8 8l8-5M8 8l8 5" opacity=".55"/></svg>' +
        '<span>' + arrowTxt + '</span></div>' +
        faceInfo +
        '<div class="row2" style="margin-top:8px"><button type="button" class="btn ghost" data-act="flipSide" title="Зеркально развернуть распиновку и сменить направление счёта">⇄ Развернуть пины</button></div>');
    } else if (def.custom) {
      var vs = c.viewSide || def.view || 'front';
      var pinIds = def.pins.map(function (p) { return { id: p.label || p.id }; });
      connBlock = section('Разъём',
        (def.photo ? '<img class="conn-photo" src="' + def.photo + '" alt="Фото разъёма">' : '') +
        '<div class="pinout-box">' + pinoutSVG(pinIds, def.rows, def.cols, vs, 28, 250, c.id) + '</div>' +
        '<p style="margin:8px 0 0;font-size:10.5px;color:var(--dim)">Вид «сзади» — зеркально, как при взгляде со стороны проводов.</p>');
    }
    var coordFields = '';
    if (state.viewMode === '3d') {
      var p3v = d3EnsureComp(c);
      coordFields = '<div class="row3">' + field('X', '<input class="input" data-prop="p3x" type="number" step="10" value="' + round1(p3v.x) + '">') +
        field('Y (высота)', '<input class="input" data-prop="p3y" type="number" step="10" min="0" value="' + round1(p3v.y) + '">') +
        field('Z', '<input class="input" data-prop="p3z" type="number" step="10" value="' + round1(p3v.z) + '">') + '</div>';
    } else {
      coordFields = '<div class="row2">' + field('X', '<input class="input" data-prop="x" type="number" step="10" value="' + round1(c.x) + '">') + field('Y', '<input class="input" data-prop="y" type="number" step="10" value="' + round1(c.y) + '">') + '</div>';
    }
    el.innerHTML =
      section('Компонент', '<div class="kv"><span class="k">Тип</span><span class="v">' + esc(def.name) + '</span></div>' +
        (c.faction ? '<div class="kv"><span class="k">Назначение</span><span class="v">' + esc(c.faction) + '</span></div>' : '') +
        field('Позиционное обозначение', '<input class="input" data-prop="ref" value="' + esc(c.ref || '') + '">') +
        field('Наименование', '<input class="input" data-prop="name" value="' + esc(c.name || '') + '">') +
        '<div style="margin:6px 0 2px"><button type="button" class="btn ghost" data-act="rename" title="Переименовать компонент: позиционное обозначение и наименование">✎ Переименовать…</button></div>' +
        coordFields +
        (state.viewMode === '3d' ?
          '<p style="margin:6px 0 0;font-size:10.5px;color:var(--dim)">Y — высота над полом. Тяните компонент по полу, <b>Shift</b> + тяните — подъём.</p>' :
          '<div class="field"><label>Поворот</label><div class="seg">' +
          '<button data-act="rot" data-v="-1">−90°</button><button data-act="rot" data-v="1">+90°</button><button data-act="rot" data-v="0">' + (c.rot || 0) + '°</button></div></div>') +
        field('Примечание', '<textarea class="textarea" data-prop="notes">' + esc(c.notes || '') + '</textarea>')) +
      connBlock +
      groupsBlock +
      section('Контакты', '<p style="margin:0 0 6px;font-size:11px;color:var(--dim)">' + (isWireTerminalComp(c) ? 'Клик по наконечнику на схеме запускает или завершает маршрут провода. Ручка рядом с наконечником (или ПКМ → «Повернуть») вращает его; потяните ручку мышью, Shift — без шага.' : 'Клик по контакту на схеме — нарисовать провод. Нажмите на строку контакта, чтобы увидеть его особенности.') + '</p>' + '<div class="pin-list">' + pins + '</div>') +
      section('Действия', '<div class="row3">' +
        button('btn ghost', 'duplicate', 'Дублировать') +
        button('btn ghost', 'center', 'В центр') +
        button('btn danger', 'delete', 'Удалить') + '</div>');
    applyPinLock();
  }
  function renderWireInspector(el, id) {
    var w = wireById(id); if (!w) { renderProjectInspector(el); return; }
    var sec = wireSection(w.gauge);
    var price = sec ? sec.price : 0;
    var len = wireLengthM(w);
    var cost = len * price;
    var baseN = wireBase(w), stripeN = wireStripe(w);
    var lineBg = WIRE_BASE[baseN] || w.color;
    var secOpts = WIRE_SECTIONS.map(function (s) {
      return '<option value="' + s.mm2 + '"' + (Math.abs(s.mm2 - w.gauge) < 0.0001 ? ' selected' : '') + '>' +
        gaugeLabel(s.mm2) + ' — ' + fmtN(s.price, 1) + ' ₽/м</option>';
    }).join('');
    var baseOpts = WIRE_COLORS_MAIN.map(function (c) {
      return '<option value="' + c.name + '"' + (c.name === baseN ? ' selected' : '') + '>' + esc(c.name) + '</option>';
    }).join('');
    var stripeOpts = '<option value=""' + (!stripeN ? ' selected' : '') + '>Без полосы</option>' +
      WIRE_COLORS_MAIN.map(function (c) {
        return '<option value="' + c.name + '"' + (c.name === stripeN ? ' selected' : '') + '>' + esc(c.name) + '</option>';
      }).join('');

    var twp = twistPartner(w);
    var bdW = harnessBraidData();
    var bwi = bdW.byWire[w.id];
    var braidRow = '';
    if (bwi && bwi.routed && bdW.enabled && bwi.deltaPct > 0.05) {
      var lTxt = bwi.layerMin == null ? '—' : (bwi.layerMin === bwi.layerMax ? String(bwi.layerMin) : bwi.layerMin + '–' + bwi.layerMax);
      braidRow = '<div class="kv"><span class="k">Плетение</span><span class="v">слой ' + lTxt + ' · K ' + fmtN(bwi.factor, 3) + ' (+' + fmtN(bwi.deltaPct, 1) + '%)</span></div>';
    }
    el.innerHTML =
      section('Провод', '<div class="kv"><span class="k">Номер</span><span class="v">' + esc(w.label || '—') + '</span></div>' +
        '<div class="kv"><span class="k">От</span><span class="v">' + esc(wireEndLabel(w.a)) + '</span></div>' +
        '<div class="kv"><span class="k">До</span><span class="v">' + esc(wireEndLabel(w.b)) + '</span></div>' +
        (twp ? '<div class="kv"><span class="k">Витая пара</span><span class="v">' + esc(twp.label || '—') + '</span></div>' : '') +
        '<div class="kv"><span class="k">Длина</span><span class="v">' + fmtN(len, 2) + ' м</span></div>' +
        braidRow +
        '<div class="kv"><span class="k">Стоимость</span><span class="v">' + fmtN(cost, 0) + ' ₽</span></div>') +
      section('Материал',
        '<div class="kv"><span class="k">Марка</span><span class="v">ПВАМ · медь · ПВХ</span></div>' +
        '<div class="kv"><span class="k">Цена</span><span class="v">' + fmtN(price, 1) + ' ₽/м</span></div>') +
      section('Сечение', '<select class="select" data-prop="gauge">' + secOpts + '</select>') +
      section('Цвет', '<div class="wc-line" style="background:' + lineBg + '">' + (stripeN ? '<i style="background:' + (WIRE_BASE[stripeN] || w.color2) + '"></i>' : '') + '</div>' +
        '<div class="field"><label>Изоляция</label><select class="select" data-prop="baseColor">' + baseOpts + '</select></div>' +
        '<div class="field"><label>Полоса</label><select class="select" data-prop="stripe">' + stripeOpts + '</select></div>') +
      section('Метка / номер цепи', '<input class="input" data-prop="label" value="' + esc(w.label || '') + '">') +
      section('Маркеры на концах', (function () {
        var ml = (Array.isArray(w.markers) ? w.markers : []);
        var h = '<div class="wm-insp-add">' +
          '<select class="select wm-insp-color" data-wm-insp-color title="Цвет маркера">' +
            WIRE_COLORS.map(function (c) { return '<option value="' + esc(c.hex) + '">' + esc(c.name) + '</option>'; }).join('') +
          '</select>' +
          '<button type="button" class="btn ghost wm-add" data-wm-insp-add title="Добавить маркер на оба конца провода">+ Маркер</button></div>';
        if (ml.length) {
          h += '<div class="wm-list">' + ml.map(function (m, i) {
            return '<div class="wm-row" data-wm-row="' + i + '"><span class="wm-dot" style="background:' + esc(m.color) + '"></span>' +
              '<span class="wm-name">Маркер ' + (i + 1) + '</span>' +
              '<button type="button" class="wm-del" data-wm-insp-del="' + i + '" title="Убрать маркер">×</button></div>';
          }).join('') + '</div>';
        } else {
          h += '<div class="pal-hint">Маркеров нет — добавьте цветную метку на оба конца провода.</div>';
        }
        return h + '<div class="pal-hint">Маркеры ставятся на оба конца провода; отступы — автоматически: первый от края, следующие — с небольшим зазором друг за другом.</div>';
      })()) +
      section('Действия', '<div class="row3">' +
        button('btn ghost', 'wireOffset0', 'Выровнять') +
        button('btn danger', 'delete', 'Удалить') + '</div>');
  }
  function refOf(compId) {
    var c = compById(compId);
    return c ? (c.ref || LIB[c.type].name) : '?';
  }
  function wireEndLabel(ep) {
    if (!ep) return '?';
    if (ep.c) return refOf(ep.c) + ':' + ep.p;
    if (ep.w) return '↳ ответвление';
    return '?';
  }
  function renderMultiInspector(el) {
    var count = Object.keys(state.sel).length;
    el.innerHTML =
      section('Выбрано объектов', '<div class="kv"><span class="k">Количество</span><span class="v">' + count + '</span></div>') +
      section('Выравнивание', '<div class="row3">' +
        button('btn ghost', 'align left', 'Влево') + button('btn ghost', 'align centerH', 'По центру') + button('btn ghost', 'align right', 'Вправо') +
        button('btn ghost', 'align top', 'Вверх') + button('btn ghost', 'align middle', 'По середине') + button('btn ghost', 'align bottom', 'Вниз') + '</div>') +
      section('Действия', '<div class="row3">' +
        button('btn ghost', 'duplicate', 'Дублировать') +
        button('btn ghost', 'rotcw', 'Повернуть') +
        button('btn danger', 'delete', 'Удалить') + '</div>');
  }
  function renderProjectInspector(el) {
    var sum = wireSummary();
    var rp = canonicalProject();
    el.innerHTML =
      section('Проект', '<input id="projTitle2" class="input" value="' + esc(rp.title || '') + '">' +
        '<div class="row2">' + field('Автомобиль', '<input class="input" data-prop="car" value="' + esc(rp.car || '') + '">') + field('Дата', '<input class="input" data-prop="date" value="' + esc(rp.date || '') + '">') + '</div>' +
        field('Автор / сервис', '<input class="input" data-prop="author" value="' + esc(rp.author || '') + '">') +
        field('Примечания', '<textarea class="textarea" data-prop="notes">' + esc(rp.notes || '') + '</textarea>') +
        '<div class="field"><label class="check"><input type="checkbox" data-prop="snap"' + (project.snap ? ' checked' : '') + '> Привязка к сетке ' + GRID + ' px</label></div>' +
        '<button class="btn ghost wide" data-act="snapGrid" style="margin-top:6px">Выровнять всё по сетке</button>') +
      section('Расчёт проводки',
        '<div class="row2">' + field('Масштаб, мм/px', '<input class="input" data-prop="scale" type="number" step="0.5" min="0.1" value="' + (project.scale == null ? 5 : project.scale) + '">') +
        field('Запас, %', '<input class="input" data-prop="margin" type="number" step="5" min="0" value="' + (project.margin == null ? 15 : project.margin) + '">') + '</div>' +
        '<div class="row2">' + field('Мин. заказ, м', '<input class="input" data-prop="minOrder" type="number" step="1" min="0" value="' + (project.minOrder == null ? 5 : project.minOrder) + '">') + '<div></div></div>' +
        '<div class="kv"><span class="k">Всего провода</span><span class="v">' + fmtN(sum.meters, 1) + ' м</span></div>' +
        '<div class="kv"><span class="k">Стоимость</span><span class="v">' + fmtN(sum.cost, 0) + ' ₽</span></div>') +
      section('Подсказки', '<div class="spec-empty" style="text-align:left;padding:2px 0">' +
        '<b>V</b> — выбор · <b>W</b> — провод · <b>R</b> — поворот<br><b>Del</b> — удалить · <b>Ctrl+D</b> — дублировать<br><b>Ctrl+S</b> — сохранить · <b>Ctrl+O</b> — открыть<br>Пробел / <b>H</b> — панорама · <b>0</b> — показать всё</div>');
    bindInspectorEvents();
    var t2 = $('#projTitle2');
    if (t2) t2.addEventListener('input', function () { var r = canonicalProject(); r.title = t2.value; $('#projTitle').value = t2.value; projectDirty = true; scheduleAutosave(); renderStatus(); });
  }
  function section(title, body) {
    return '<div class="insp-section"><div class="insp-title">' + title + '</div>' + body + '</div>';
  }
  function field(labelText, inputHtml) {
    return '<div class="field"><label>' + labelText + '</label>' + inputHtml + '</div>';
  }
  function button(cls, act, labelText) {
    return '<button class="' + cls + '" data-act="' + act + '">' + labelText + '</button>';
  }

  function kv(k, v) {
    return '<div class="kv"><span class="k">' + k + '</span><span class="v">' + v + '</span></div>';
  }
  function nodeLabel(id) {
    if (id && id[0] === 'n') {
      var raw = hPointRaw(id);
      if (raw) {
        if (hPointLegs(raw).length >= 3) return hBranchLabel({ id: id });
        if (raw.kind === 'butt') return 'Сросток';
      }
      return 'Ветка';
    }
    var c = compById(id);
    return c ? (c.ref || LIB[c.type].name) : '?';
  }
  function hNodeTapName(id, tapIdx) {
    if (!id || id[0] === 'n') return '';
    var n = hNodeById(id);
    if (!n || !isDualTapNode(n) || typeof tapIdx !== 'number') return '';
    return tapIdx === 0 ? ' · A' : (tapIdx === 1 ? ' · B' : '');
  }
  function bundleIndex(id) {
    return hBundleIndex(id);
  }
  function renderHarnessInspector(el) {
    var keys = Object.keys(state.sel);
    if (!keys.length) { renderHarnessSettings(el); return; }
    if (keys[0].indexOf('hs') === 0) {
      var bSel = harnessStats().bundleBySeg[keys[0]];
      if (bSel && keys.every(function (k) { return bSel.segIds.indexOf(k) >= 0; })) { renderBundleInspector(el, keys[0]); return; }
    }
    if (keys.length > 1 && keys.every(function (k) { return k.indexOf('hs') === 0; })) {
      var selBundles = selectedHarnessBundles();
      if (selBundles.length > 1) { renderMultiBundleInspector(el, selBundles); return; }
    }
    if (keys.length === 1) {
      var id = keys[0];
      if (id.indexOf('hs') === 0) { renderBundleInspector(el, id); return; }
      if (id[0] === 'n') { renderPointInspector(el, id); return; }
      if (compById(id)) { renderHarnessCompInspector(el, id); return; }
    }
    renderHarnessSettings(el);
  }
  /* Мультивыбор жгутов (Shift+клик): общий материал для всех выбранных жгутов. */
  function renderMultiBundleInspector(el, bundles) {
    var shared = null, same = true;
    bundles.forEach(function (b) {
      var m = b.mat || '';
      if (shared === null) shared = m;
      else if (shared !== m) same = false;
    });
    var totalLen = 0, totalW = 0;
    bundles.forEach(function (b) { totalLen += b.length || 0; totalW += b.count || 0; });
    var opts = '';
    if (!same) opts += '<option value="__mixed__" disabled selected>— разный материал —</option>';
    opts += '<option value=""' + (same && !shared ? ' selected' : '') + '>— без материала —</option>';
    HARNESS_MATERIALS.forEach(function (m) {
      opts += '<option value="' + esc(m.id) + '"' + (same && shared === m.id ? ' selected' : '') + '>' + esc(m.name) + '</option>';
    });
    var rows = bundles.map(function (b) {
      var mat = hMatById(b.mat);
      var ends = hBundleEnds(b);
      return '<div class="braid-wire"><div class="braid-wire-h"><span class="pn">Жгут ' + bundleIndex(b.id) + '</span><span class="braid-wire-len">' + fmtN(b.length, 2) + ' м</span></div>' +
        '<div class="braid-wire-sub">' + esc(hBundleEndLabel(b, ends.a)) + ' → ' + esc(hBundleEndLabel(b, ends.b)) + ' · материал: ' + (mat ? esc(mat.name) : '—') + '</div></div>';
    }).join('');
    el.innerHTML =
      section('Выбрано жгутов: ' + bundles.length,
        kv('Жгутов', bundles.length) +
        kv('Длина по оси', fmtN(totalLen, 2) + ' м') +
        kv('Проводов', totalW) +
        '<div class="field" style="margin-top:8px"><label>Материал для выбранных жгутов</label>' +
        '<select class="select" data-multi-bundle-mat="1">' + opts + '</select></div>' +
        '<div class="pal-hint" style="margin-top:4px">Материал назначается сразу всем выбранным жгутам (включая их изломы) и виден на канве, когда в разделе «Плетение» выключено «Показывать плетение на жгутах».</div>') +
      section('Выбранные жгуты', rows);
  }
  function braidSummaryRowsHtml(bd) {
    var pct = bd.totalAxialM > 0 ? (bd.totalBraidM / bd.totalAxialM - 1) * 100 : 0;
    return kv('Проводов в жгутах', bd.routed + ' из ' + project.wires.length) +
      kv('Слоёв (макс.)', bd.maxLayers ? String(bd.maxLayers) : '—') +
      kv('Ø пучка (макс.)', bd.maxOuterD ? fmtN(bd.maxOuterD, 1) + ' мм' : '—') +
      kv('Удлинение плетения', (bd.totalDeltaM >= 0 ? '+' : '') + fmtN(bd.totalDeltaM, 2) + ' м · ' + (pct >= 0 ? '+' : '') + fmtN(pct, 1) + ' %') +
      kv('Длина проводов', fmtN(bd.totalFinalM, 2) + ' м') +
      kv('Запас на провод', fmtN(bd.margin, 0) + ' %');
  }
  function updateBraidInspectorSummary() {
    var host = document.getElementById('braidInsSummary');
    if (host) host.innerHTML = braidSummaryRowsHtml(harnessBraidData());
  }
  function renderBundleInspector(el, id) {
    var bd = harnessBraidData();
    var bundle = bd.stats.bundleBySeg[id];
    if (!bundle) { renderHarnessSettings(el); return; }
    var pack = braidPackWires(bundle.wires, bd.pitch, bd.alternate);
    var wmap = {};
    pack.entries.forEach(function (e) { wmap[e.w.id] = e; });
    var rows = bundle.wires.map(function (w) {
      var info = bd.byWire[w.id];
      var e = wmap[w.id];
      var kEff = (e && bd.enabled) ? e.factor : 1;
      var layerTxt = e ? ('слой ' + e.layer + (e.radius > 0 ? ' · R ' + fmtN(e.radius, 1) + ' мм' : ' · центр')) : '';
      return '<div class="braid-wire"><div class="braid-wire-h"><span class="pn">' + esc(w.label || '—') + '</span><span class="ps on">' + esc(wireName(w)) + '</span><span class="braid-wire-len">' + fmtN(info ? info.finalM : wireLengthM(w), 2) + ' м</span></div>' +
        '<div class="braid-wire-sub">' + gaugeLabel(w.gauge) + (layerTxt ? ' · ' + layerTxt : '') + ' · K ' + fmtN(kEff, 3) + '</div></div>';
    }).join('') || '<div class="spec-empty">Провода не назначены</div>';
    var hasMan = !!bundle.lengthManual;
    var manLen = hasMan ? bundle.length : 0;
    var ends = hBundleEnds(bundle);
    var bendNote = bundle.segIds.length > 1 ? (' · изломов: ' + (bundle.segIds.length - 1)) : '';
    /* сечение жгута и подбор покрытия по диаметру пучка */
    var fitD = pack.outerD || 0;
    var curFit = bundle.mat ? hMatFit(bundle.mat, fitD) : null;
    var recFit = hMatFitBest(fitD);
    var fitHtml = '';
    if (fitD > 0) {
      var fillPct = bundle.area > 0 ? Math.min(99, Math.round(bundle.area / (Math.PI / 4 * fitD * fitD) * 100)) : 0;
      fitHtml += kv('Ø пучка', fmtN(fitD, 1) + ' мм') + kv('Заполнение', fillPct + ' %') + kv('Площадь жил', fmtN(bundle.area, 1) + ' мм²');
      if (bundle.mat && curFit) {
        fitHtml += '<div class="fit-line ' + (curFit.ok ? 'ok' : 'bad') + '"><b>' + esc((hMatById(bundle.mat) || {}).name || '') + '</b> — ' + esc(curFit.text) + '</div>';
      } else {
        fitHtml += '<div class="fit-line warn">Материал не назначен.' + (recFit ? ' Рекомендуется: <b>' + esc(recFit.name) + '</b> (' + esc(recFit.fit.short) + ').' : '') + '</div>';
      }
      var fitRows = '';
      hMatFitList().forEach(function (mid) {
        var m = hMatById(mid); if (!m) return;
        var f = hMatFit(mid, fitD);
        fitRows += '<div class="fit-row' + (f.ok ? '' : ' no') + (bundle.mat === mid ? ' cur' : '') + '"><span class="fit-name">' + esc(m.name) + '</span><span class="fit-size">' + esc(f.short) + '</span>' +
          '<button class="btn ghost fit-btn" type="button" data-act="fitMat" data-mat="' + esc(mid) + '" data-seg="' + esc(bundle.id) + '" title="' + esc(f.text) + '">' + (bundle.mat === mid ? '✓' : 'Назначить') + '</button></div>';
      });
      fitHtml += '<div class="fit-head">Подбор по диаметру пучка</div><div class="fit-list">' + fitRows + '</div>';
      fitHtml += '<div class="pal-hint">Типоразмер подобран по наружному диаметру упаковки жил. Термоусадка — по коэффициенту усадки: до усадки ≥ пучка, после — не больше пучка.</div>';
    } else {
      fitHtml = '<div class="spec-empty">В жгуте нет проводов — сечение не рассчитано. Проложите провода через жгут на схеме.</div>';
    }
    el.innerHTML =
      section('Жгут ' + bundleIndex(bundle.id),
        kv('От', hBundleEndLabel(bundle, ends.a)) +
        kv('До', hBundleEndLabel(bundle, ends.b)) +
        kv('Длина по оси', fmtN(bundle.length, 2) + ' м' + (hasMan ? ' · вручную' : '') + bendNote) +
        '<div class="field" style="margin-top:6px"><label>Длина жгута, м (вручную)</label>' +
        '<div class="seg"><input class="input" type="number" min="0" step="0.1" data-seg-len="' + esc(bundle.id) + '" value="' + (hasMan ? manLen : '') + '" placeholder="' + fmtN(bundle.lengthAuto != null ? bundle.lengthAuto : 0, 2) + '">' +
        (hasMan ? '<button class="btn ghost" type="button" data-act="segLenAuto" data-seg="' + esc(bundle.id) + '">Авто</button>' : '') +
        '</div></div>' +
        '<div class="pal-hint" style="margin-top:4px">Длина задаётся вручную на весь жгут (включая изломы) для расчёта проводов и спецификации; вид жгута не меняется.</div>' +
        '<div class="field" style="margin-top:8px"><label>Материал жгута</label>' +
        '<select class="select" data-seg-mat="' + esc(bundle.id) + '">' + hMatOptionsHtml(bundle.mat || '') + '</select></div>' +
        '<div class="pal-hint" style="margin-top:4px">Материал виден на канве, когда в разделе «Плетение» выключено «Показывать плетение на жгутах».</div>' +
        kv('Проводов', bundle.count) +
        kv('Слоёв', pack.layers.length ? pack.layers.length : '—') +
        kv('Ø пучка', pack.outerD ? fmtN(pack.outerD, 1) + ' мм' : '—') +
        kv('Плетение', bd.enabled ? ('шаг ' + fmtN(bd.pitch, 0) + ' мм/виток') : 'выключено') +
        kv('Сечение, мм²', fmtN(bundle.area, 1)) +
        kv('Труба', bundle.tube ? 'Ø' + bundle.tube + ' мм' : '—')) +
      section('Сечение и покрытие', fitHtml) +
      section('Провода в жгуте', rows +
        '<button class="btn ghost wide" data-act="openBraid" style="margin-top:8px">Вид расчёта плетения</button>') +
      section('Действия', '<div class="row3">' + button('btn danger', 'delete', 'Удалить') + '</div>');
  }
  function renderPointInspector(el, id) {
    var n = null;
    project.harness.nodes.forEach(function (x) { if (x.id === id) n = x; });
    if (!n) { renderHarnessSettings(el); return; }
    var count = hSegments().filter(function (s) { return s.a === id || s.b === id; }).length;
    var isBranchPt = count >= 3;
    var nameField = isBranchPt
      ? '<div class="field" style="margin-top:8px"><label>Обозначение</label><input class="input" data-point-name="' + esc(id) + '" value="' + esc(n.name || '') + '" placeholder="' + esc(hBranchAutoLabel(n)) + '" maxlength="16" spellcheck="false"></div>'
      : '';
    el.innerHTML =
      section(isBranchPt ? 'Точка ответвления' : ((n.kind === 'butt') ? 'Сращивание жгутов' : 'Точка излома'), kv('X', Math.round(n.x)) + kv('Y', Math.round(n.y)) + kv('Жгутов', count) + nameField) +
      section('Действия', '<div class="row3">' + button('btn danger', 'delete', 'Удалить') + '</div>');
  }
  function renderHarnessCompInspector(el, id) {
    var c = compById(id);
    var def = LIB[c.type];
    var p = project.harness.pos[id] || { x: 0, y: 0 };
    var count = hSegments().filter(function (s) { return s.a === id || s.b === id; }).length;
    var faceBlock = '';
    if (def.face && !def.grid) {
      var vsh = c.viewSide === 'front' ? 'front' : 'back';
      var fs = facePanelSVG({ id: c.id, type: c.type, x: 0, y: 0, ref: c.ref || '', name: c.name || '', viewSide: vsh }, false, true);
      var faceInfoH = def.aiModel
        ? '<p style="margin:8px 0 6px;font-size:10.5px;color:var(--dim)">' + (vsh === 'front' ? 'Вид спереди — зеркально, со стороны пинов. Счёт номеров: справа налево.' : 'Вид сзади — со стороны проводов. Счёт номеров: слева направо.') + ' Кнопка «Развернуть пины» меняет направление счёта.</p>'
        : def.deutschInfo
          ? deutschInfoHtml(def, vsh)
          : '<p style="margin:8px 0 6px;font-size:10.5px;color:var(--dim)">' + (vsh === 'front' ? 'Вид спереди — зеркально, как при взгляде на разъём со стороны ответной части (пинов).' : 'Вид сзади — со стороны проводов, как на чертеже TE C-2389578.') + '</p>' +
            '<p style="margin:0 0 6px;font-size:10.5px;color:var(--dim)">A — TE 2389578-1 (Coding 1), B — TE 2389578-2 (Coding 2) — AMP SUPERSEAL 1.0 Plug Housing 34 pos: ряды 9 / 8 / 8 / 9 со сдвигом, нумерация 1–34 построчно.</p>';
      faceBlock = section('Разъём',
        '<div class="pinout-box face-box"><svg viewBox="0 0 ' + (def.previewW || def.w) + ' ' + (def.previewH || def.h) + '" width="100%" preserveAspectRatio="xMidYMid meet">' + fs + '</svg></div>' +
        faceInfoH +
        '<div class="row2" style="margin-top:8px"><button type="button" class="btn ghost" data-act="flipSide" title="Зеркально развернуть распиновку и сменить направление счёта">⇄ Развернуть пины</button></div>' +
        '<p style="margin:' + (def.deutschInfo ? '8px' : '8px') + ' 0 0;font-size:10.5px;color:var(--dim)">Наведите на контакт — путь провода по жгуту подсветится его цветом.</p>');
    }
    var rot = hNodeRot(c);
    var rotCtl = '<div class="field" style="margin-top:8px"><label>Поворот устройства — шаг 45°</label><div class="seg">' +
      '<button data-act="hrot" data-v="-1" title="Повернуть на 45° против часовой">−45°</button>' +
      '<button data-act="hrot" data-v="1" title="Повернуть на 45° по часовой">+45°</button>' +
      '<button data-act="hrot" data-v="0" title="Сбросить поворот">' + rot + '°</button></div></div>' +
      '<p style="margin:6px 0 0;font-size:10.5px;color:var(--dim)">Когда жгут меняет направление, устройство поворачивается вслед за ним кратно 45°. <b>R</b> / <b>Shift+R</b> — вручную.</p>';
    el.innerHTML =
      section('Узел', kv('Позиция', esc(c.ref || '—')) + kv('Наименование', esc(c.name || LIB[c.type].name)) +
        kv('X', Math.round(p.x)) + kv('Y', Math.round(p.y)) + kv('Поворот', rot + '°') + kv('Жгутов', count) + rotCtl) +
      faceBlock +
      section('Действия', '<div class="row3">' + button('btn ghost', 'goSchem', 'На схеме') + '</div>');
    applyPinLock();
  }
  function renderHarnessSettings(el) {
    var h = ensureHarness();
    var hs = harnessStats();
    var b = braidCfg();
    var bd = harnessBraidData();
    var fbc = formboardCfg();
    var fb = formboardLayout();
    var totalLen = 0;
    hs.list.forEach(function (st) { totalLen += st.length; });
    el.innerHTML =
      section('Форма жгута 1:1',
        '<label class="chk-row"><input type="checkbox" data-fb="on"' + (fbc.on ? ' checked' : '') + '><span><b>Показывать форму жгута 1:1</b><i>реальные длины и толщина, скругления изгибов, панели A4</i></span></label>' +
        '<div class="row2">' +
          field('Лист формы', '<select class="select" data-fb="sheet">' + Object.keys(FB_SHEETS).map(function (k) { return '<option value="' + k + '"' + (fbSheet().id === k ? ' selected' : '') + '>' + esc(FB_SHEETS[k].name) + '</option>'; }).join('') + '</select>') +
          field('Радиус изгиба, мм (0 — авто)', '<input class="input" type="number" min="0" max="200" step="5" data-fb="radius" value="' + fbc.radius + '">') +
        '</div>' +
        formboardSummaryHtml(fb) +
        '<div class="row2" style="margin-top:6px">' +
          '<button class="btn primary" type="button" data-act="fbPdf">PDF 1:1…</button>' +
          '<button class="btn ghost" type="button" data-act="fbFit">Показать всё</button>' +
        '</div>') +
      section('Лист жгутов',
        kv('Узлов', project.components.length) +
        kv('Участков жгута', hs.list.length) +
        kv('Длина жгутов', fmtN(totalLen, 2) + ' м') +
        kv('Проводов в жгутах', hs.routed + ' из ' + project.wires.length)) +
      section('Концентричное плетение',
        '<label class="chk-row"><input type="checkbox" data-braid="enabled"' + (b.enabled ? ' checked' : '') + '><span><b>Пересчитывать длину проводов</b><i>по концентрическим слоям</i></span></label>' +
        '<label class="chk-row"><input type="checkbox" data-braid="show"' + (b.show ? ' checked' : '') + '><span><b>Показывать плетение на жгутах</b><i>цветные жилы; выкл. — виден материал жгутов</i></span></label>' +
        '<label class="chk-row"><input type="checkbox" data-braid="alternate"' + (b.alternate ? ' checked' : '') + '><span><b>Чередовать направление слоёв</b><i>попеременно S/Z</i></span></label>' +
        field('Шаг плетения, мм/виток', '<input class="input" type="number" min="5" max="500" step="5" data-braid="pitch" value="' + b.pitch + '">') +
        '<div id="braidInsSummary" class="braid-summary">' + braidSummaryRowsHtml(bd) + '</div>' +
        '<button class="btn primary wide" data-act="openBraid" style="margin-top:8px">Вид расчёта плетения</button>' +
        '<div class="pal-hint">Шаг — длина одного полного оборота жилы вокруг оси жгута. Наружные слои длиннее внутренних.</div>' +
        '<div class="pal-hint">Материал жгута (термоусадка, гофра, «Кобра») назначается в свойствах жгута или кнопкой «Назначить» в карточке материала и рисуется на канве, когда «Показывать плетение на жгутах» выключено.</div>') +
      section('Подложка',
        '<div class="row3">' +
        button('btn ghost', 'bgLoad', h.bg ? 'Заменить' : 'Загрузить') +
        button('btn ghost', 'bgFit', 'По размеру') +
        button('btn danger', 'bgRemove', 'Убрать') + '</div>' +
        (h.bg ? '<div class="field" style="margin-top:9px"><label>Прозрачность, %</label><input id="bgOpacity" class="input" type="range" data-prop="bgOpacity" min="10" max="90" value="' + Math.round((h.bgOpacity == null ? 0.5 : h.bgOpacity) * 100) + '"></div>' : '<div class="pal-hint">Фото или чертёж кузова, моторного отсека или пола — жгуты рисуются поверх.</div>')) +
      section('Параметры',
        '<div class="row2">' + field('Масштаб, мм/px', '<input class="input" data-prop="scale" type="number" step="0.5" min="0.1" value="' + (project.scale == null ? 5 : project.scale) + '">') +
        field('Запас, %', '<input class="input" data-prop="margin" type="number" step="5" min="0" value="' + (project.margin == null ? 15 : project.margin) + '">') + '</div>' +
        '<div class="row2">' + field('Посадка контакта, мм/конец', '<input class="input" data-prop="contactDepth" type="number" step="1" min="0" value="' + (project.contactDepth == null ? 0 : project.contactDepth) + '">') +
        field('Вход в бэкшелл, мм/конец', '<input class="input" data-prop="backshell" type="number" step="1" min="0" value="' + (project.backshell == null ? 0 : project.backshell) + '">') + '</div>' +
        '<div class="pal-hint">Добавка прибавляется к длине каждого провода за каждый конец, приходящий в контакт компонента (после запаса %). Учитывается в спецификации, нарезке и плетении.</div>') +
      section('Действия', '<div class="row3">' + button('btn ghost', 'autoLayout', 'Авторасстановка') + '</div>') +
      section('Как собрать жгут', '<div class="spec-empty" style="text-align:left;padding:2px 0">' +
        '1. Расставьте узлы на подложке.<br>2. Инструмент <b>Жгут (W)</b>: клик по узлу A, затем по узлу B.<br>3. Для <b>сращивания жгутов</b> начните жгут от узла и кликните по линии существующего жгута (или воспользуйтесь точкой P).<br>4. Провода из схемы пойдут по кратчайшему пути автоматически.<br>5. Узлы поворачиваются кратно <b>45°</b> (R / Shift+R или в свойствах). Когда жгут меняет направление, устройство разворачивается вслед за ним само.</div>');
  }

  function braidCrossSvg(item, bd) {
    var pack = item.pack, st = item.st;
    if (!pack.entries.length) return '<div class="spec-empty">В этом участке нет проводов</div>';
    var W = 300, H = 232, cx = 150, cy = 112;
    var tubeR = st.tube ? st.tube / 2 : 0;
    var rMax = Math.max(pack.outerR, tubeR, 1);
    var sc = Math.min((W - 72) / (2 * rMax), (H - 56) / (2 * rMax));
    var out = '<svg class="bm-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Сечение жгута">';
    out += '<circle cx="' + cx + '" cy="' + cy + '" r="' + round1(rMax * sc + 5) + '" fill="rgba(10,15,22,.45)" stroke="#2c3a49" stroke-width="1" stroke-dasharray="3 3"/>';
    pack.layers.forEach(function (l) {
      if (l.radius > 0) out += '<circle cx="' + cx + '" cy="' + cy + '" r="' + round1(l.radius * sc) + '" fill="none" stroke="rgba(142,160,182,.22)" stroke-width=".8"/>';
    });
    if (st.tube) out += '<circle cx="' + cx + '" cy="' + cy + '" r="' + round1(tubeR * sc) + '" fill="none" stroke="#5d7085" stroke-width="1.2"/>';
    pack.entries.forEach(function (e, idx) {
      var x = cx + Math.cos(e.angle) * e.radius * sc, y = cy + Math.sin(e.angle) * e.radius * sc;
      var rr = Math.max(2.6, (e.diameter / 2) * sc);
      var col = (e.w && e.w.color) || '#8ea0b6';
      var lab = (e.w && e.w.label) ? String(e.w.label) : String(idx + 1);
      out += '<circle cx="' + round1(x) + '" cy="' + round1(y) + '" r="' + round1(rr) + '" fill="' + col + '" stroke="#dbe4ee" stroke-width=".9" stroke-opacity=".75"><title>' + esc(lab + ' · слой ' + e.layer + ' · R ' + fmtN(e.radius, 1) + ' мм') + '</title></circle>';
      if (rr >= 8.5) out += '<text x="' + round1(x) + '" y="' + round1(y + 2.5) + '" text-anchor="middle" fill="#fff" stroke="#000" stroke-width="1.8" paint-order="stroke" font-size="7.2" font-weight="600" font-family="Segoe UI,Inter,system-ui,sans-serif">' + esc(shortName(lab, 4)) + '</text>';
    });
    out += '<text x="' + cx + '" y="' + round1(Math.min(H - 8, cy + rMax * sc + 22)) + '" text-anchor="middle" fill="#8ea0b6" font-size="8" font-family="Segoe UI,Inter,system-ui,sans-serif">Ø пучка ' + fmtN(pack.outerD, 1) + ' мм' + (st.tube ? ' · труба Ø' + st.tube + ' мм' : '') + '</text>';
    out += '</svg>';
    return out;
  }
  function braidSampleSvg(item, bd) {
    var pack = item.pack, cfg = bd.cfg;
    if (!pack.entries.length) return '';
    var W = 300, H = 150, cx = 18, cy = 70, L = 264, hw = 22;
    var maxR = pack.outerR || 1, ampMax = hw - 4, pitchPx = 44;
    var clipId = 'bmsample-' + String(item.st.id).replace(/[^A-Za-z0-9_-]/g, '_');
    var out = '<svg class="bm-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Вид жгута сбоку">';
    out += '<defs><clipPath id="' + clipId + '"><rect x="' + cx + '" y="' + (cy - hw) + '" width="' + L + '" height="' + hw * 2 + '" rx="' + hw + '"/></clipPath></defs>';
    out += '<rect x="' + cx + '" y="' + (cy - hw) + '" width="' + L + '" height="' + hw * 2 + '" rx="' + hw + '" fill="#0b1117" stroke="#4a5b6b" stroke-width="1.3"/>';
    out += '<g clip-path="url(#' + clipId + ')">';
    var ent = pack.entries.slice().sort(function (a, b) { return (a.layer - b.layer) || (a.idx - b.idx); });
    ent.forEach(function (e) {
      var amp = e.radius > 0 ? (e.radius / maxR) * ampMax : 0;
      var d = '';
      for (var x = 0; x <= L; x += 3) {
        var yy = cy + amp * Math.sin(e.angle + (e.dir || 1) * 2 * Math.PI * x / pitchPx);
        d += (d ? ' L' : 'M') + (cx + x) + ' ' + round1(yy);
      }
      var col = (e.w && e.w.color) || '#8ea0b6';
      out += '<path d="' + d + '" fill="none" stroke="rgba(8,12,18,.6)" stroke-width="2.4" stroke-linecap="round"/>';
      out += '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="1.25" stroke-linecap="round" opacity=".95"/>';
    });
    out += '</g>';
    out += '<text x="' + cx + '" y="' + (cy + hw + 22) + '" fill="#8ea0b6" font-size="8" font-family="Segoe UI,Inter,system-ui,sans-serif">Вид сбоку · шаг ' + fmtN(cfg.pitch, 0) + ' мм/виток · ' + (cfg.alternate ? 'слои S/Z' : 'одно направление') + '</text>';
    out += '</svg>';
    return out;
  }
  function braidLayersHtml(item, bd) {
    if (!item.pack.layers.length) return '';
    return '<div class="bm-layers">' + item.pack.layers.map(function (l) {
      var k = bd.enabled ? l.factor : 1;
      var dir = l.radius > 0 ? (l.dir > 0 ? 'S' : 'Z') : 'центр';
      return '<div class="bm-layer"><span>Слой ' + l.index + '</span><b>' + l.count + ' пров. · R ' + fmtN(l.radius, 1) + ' мм</b><i>K ' + fmtN(k, 3) + ' · ' + fmtN(l.angleDeg, 1) + '° · ' + dir + '</i></div>';
    }).join('') + '</div>';
  }
  function renderBraidResults() {
    var host = document.getElementById('bmResults');
    if (!host) return;
    var modal = document.getElementById('braidModal');
    if (modal && modal.hidden) return;
    var bd = harnessBraidData();
    var pct = bd.totalAxialM > 0 ? (bd.totalBraidM / bd.totalAxialM - 1) * 100 : 0;
    var h = '';
    h += '<div class="bm-stats">' +
      '<div class="bm-stat"><span>Проводов в жгутах</span><b>' + bd.routed + ' / ' + project.wires.length + '</b><i>' + bd.braidWires + ' с плетением</i></div>' +
      '<div class="bm-stat"><span>Осевая длина жгутов</span><b>' + fmtN(bd.harnessLenM, 2) + ' м</b><i>по геометрии жгута</i></div>' +
      '<div class="bm-stat"><span>Слоёв макс.</span><b>' + (bd.maxLayers || 0) + '</b><i>Ø пучка ' + (bd.maxOuterD ? fmtN(bd.maxOuterD, 1) + ' мм' : '—') + '</i></div>' +
      '<div class="bm-stat"><span>Удлинение плетения</span><b>' + (pct >= 0 ? '+' : '') + fmtN(pct, 1) + ' %</b><i>' + (bd.totalDeltaM >= 0 ? '+' : '') + fmtN(bd.totalDeltaM, 2) + ' м</i></div>' +
      '<div class="bm-stat accent"><span>Длина проводов</span><b>' + fmtN(bd.totalFinalM, 2) + ' м</b><i>с запасом ' + fmtN(bd.margin, 0) + ' %</i></div>' +
      '</div>';
    if (!bd.list.length) {
      h += '<div class="spec-empty" style="text-align:left;padding:8px 0">Жгуты ещё не созданы. Перейдите во вкладку «Жгуты», соедините узлы инструментом «Жгут (W)» и добавьте провода на схеме — расчёт появится здесь.</div>';
      host.innerHTML = h;
      return;
    }
    var selId = state.braidSeg;
    if (selId && !bd.bundleMap[selId]) {
      var byRawB = bd.list.filter(function (x) { return x.st.segIds.indexOf(selId) >= 0; })[0];
      selId = byRawB ? byRawB.st.id : null;
    }
    if (!selId || !bd.bundleMap[selId]) {
      var first = bd.list.filter(function (x) { return x.st.wires.length; })[0] || bd.list[0];
      selId = first.st.id; state.braidSeg = selId;
    }
    var cur = bd.bundleMap[selId];
    var opts = bd.list.map(function (item) {
      var eO = hBundleEnds(item.st);
      return '<option value="' + esc(item.st.id) + '"' + (item.st.id === selId ? ' selected' : '') + '>Ж' + item.index + ' · ' + esc(hBundleEndLabel(item.st, eO.a)) + ' → ' + esc(hBundleEndLabel(item.st, eO.b)) + ' · ' + item.st.count + ' пров.</option>';
    }).join('');
    var segRows = bd.list.map(function (item) {
      var st = item.st;
      var eR = hBundleEnds(st);
      var maxK = 1;
      item.pack.layers.forEach(function (l) { if (l.factor > maxK) maxK = l.factor; });
      if (!bd.enabled) maxK = 1;
      return '<tr data-bm-seg="' + esc(st.id) + '" class="' + (st.id === selId ? 'sel' : '') + '">' +
        '<td>Ж' + item.index + '</td><td>' + esc(hBundleEndLabel(st, eR.a)) + ' → ' + esc(hBundleEndLabel(st, eR.b)) + '</td>' +
        '<td class="num">' + fmtN(st.length, 2) + '</td><td class="num">' + st.count + '</td>' +
        '<td class="num">' + (item.pack.layers.length || '—') + '</td><td class="num">' + (item.pack.outerD ? fmtN(item.pack.outerD, 1) : '—') + '</td>' +
        '<td class="num">' + fmtN(maxK, 3) + '</td><td class="num">' + (st.tube ? 'Ø' + st.tube : '—') + '</td></tr>';
    }).join('');
    h += '<div class="bm-split">' +
      '<div class="bm-left"><div class="bm-sec-head"><span>Участки жгута</span><select id="bmSegSel" class="input bm-seg-sel">' + opts + '</select></div>' +
      '<div class="bm-table-wrap"><table class="bm-table"><thead><tr><th>№</th><th>Участок</th><th class="num">Ось, м</th><th class="num">Пров.</th><th class="num">Слоёв</th><th class="num">Ø пучка</th><th class="num">K макс.</th><th class="num">Труба</th></tr></thead><tbody>' + segRows + '</tbody></table></div></div>' +
      '<div class="bm-visual"><div class="bm-sec-head"><span>Визуал жгута · Ж' + cur.index + '</span><span class="bm-visual-sub">' + esc(hBundleEndLabel(cur.st, hBundleEnds(cur.st).a)) + ' → ' + esc(hBundleEndLabel(cur.st, hBundleEnds(cur.st).b)) + '</span></div>' +
      '<div class="bm-vis-row"><div class="bm-svg-box">' + braidCrossSvg(cur, bd) + '</div><div class="bm-svg-box">' + braidSampleSvg(cur, bd) + '</div></div>' +
      braidLayersHtml(cur, bd) + '</div></div>';
    var wireRows = project.wires.map(function (w) {
      var info = bd.byWire[w.id];
      var dot = '<span class="legend-dot" style="' + dotStyle(w) + '"></span>';
      if (!info || !info.routed) {
        return '<tr class="off"><td>' + dot + esc(w.label || '—') + '</td><td>' + esc(wireEndLabel(w.a)) + ' → ' + esc(wireEndLabel(w.b)) + '</td><td colspan="5" class="bm-off">вне жгутов — длина по схеме</td><td class="num">' + fmtN(wireLengthM(w), 2) + '</td></tr>';
      }
      var layerTxt = info.layerMin == null ? '—' : (info.layerMin === info.layerMax ? String(info.layerMin) : info.layerMin + '–' + info.layerMax);
      return '<tr><td>' + dot + esc(w.label || '—') + '<div class="bm-sub">' + esc(wireName(w)) + ' · ' + gaugeLabel(w.gauge) + '</div></td>' +
        '<td>' + esc(wireEndLabel(w.a)) + ' → ' + esc(wireEndLabel(w.b)) + '</td>' +
        '<td class="num">' + fmtN(info.axialM, 2) + '</td>' +
        '<td class="num">' + layerTxt + '</td>' +
        '<td class="num">' + (info.radiusMax ? fmtN(info.radiusMax, 1) : '0,0') + '</td>' +
        '<td class="num">' + fmtN(info.factor, 3) + '</td>' +
        '<td class="num">' + (info.deltaPct >= 0 ? '+' : '') + fmtN(info.deltaPct, 1) + '%</td>' +
        '<td class="num"><b>' + fmtN(info.finalM, 2) + '</b></td></tr>';
    }).join('') || '<tr><td colspan="8" class="spec-empty">Проводов нет</td></tr>';
    h += '<div class="bm-sec-head bm-wires-head"><span>Расчёт по проводам</span><span class="bm-visual-sub">L = Lос · √(1 + (2πR / ' + fmtN(bd.pitch, 0) + ')²) · (1 + ' + fmtN(bd.margin, 0) + '%)</span></div>' +
      '<div class="bm-table-wrap bm-wires-wrap"><table class="bm-table"><thead><tr><th>Провод</th><th>Цепь</th><th class="num">Ось, м</th><th class="num">Слой</th><th class="num">R, мм</th><th class="num">K</th><th class="num">Δ</th><th class="num">Длина, м</th></tr></thead><tbody>' + wireRows + '</tbody></table></div>';
    host.innerHTML = h;
  }
  function syncBraidModalControls(except) {
    var b = braidCfg();
    var m = { bmEnabled: 'enabled', bmShow: 'show', bmAlternate: 'alternate' };
    Object.keys(m).forEach(function (id) {
      var el = document.getElementById(id);
      if (el && el !== except) el.checked = !!b[m[id]];
    });
    var p = document.getElementById('bmPitch');
    if (p && p !== except) p.value = b.pitch;
  }
  function openBraidModal() {
    var dlg = document.getElementById('braidModal');
    if (!dlg) return;
    syncBraidModalControls();
    dlg.hidden = false;
    renderBraidResults();
  }
  function closeBraidModal() {
    var dlg = document.getElementById('braidModal');
    if (dlg) dlg.hidden = true;
  }
  (function bindBraidModal() {
    var dlg = document.getElementById('braidModal'); if (!dlg) return;
    function fieldName(t) {
      if (!t || !t.id) return null;
      if (t.id === 'bmEnabled') return 'enabled';
      if (t.id === 'bmShow') return 'show';
      if (t.id === 'bmAlternate') return 'alternate';
      if (t.id === 'bmPitch') return 'pitch';
      return null;
    }
    dlg.addEventListener('focusin', function (e) {
      var t = e.target;
      if (fieldName(t) && !t.dataset.session) { t.dataset.session = '1'; pushHistory(); }
    });
    dlg.addEventListener('input', function (e) {
      var t = e.target, name = fieldName(t);
      if (!name) return;
      setBraidOption(name, t.type === 'checkbox' ? t.checked : t.value);
      syncBraidModalControls(t);
    });
    dlg.addEventListener('change', function (e) {
      var t = e.target;
      if (t && t.dataset && t.dataset.session) delete t.dataset.session;
      if (t && t.id === 'bmPitch') { syncBraidInputs(); syncBraidModalControls(); }
      if (t && t.id === 'bmSegSel') { state.braidSeg = t.value; renderBraidResults(); }
    });
    dlg.addEventListener('click', function (e) {
      if (e.target === dlg || (e.target.closest && e.target.closest('#bmClose,#bmDone'))) { closeBraidModal(); return; }
      var tr = e.target.closest ? e.target.closest('[data-bm-seg]') : null;
      if (tr) { state.braidSeg = tr.getAttribute('data-bm-seg'); renderBraidResults(); }
    });
    var btn = document.getElementById('btnBraid');
    if (btn) btn.addEventListener('click', openBraidModal);
  })();

  var inspectorBound = false;
  function bindInspectorEvents() {
    if (inspectorBound) return;
    inspectorBound = true;
    var ins = $('#inspector');
    ins.addEventListener('focusin', function (e) {
      var t = e.target;
      if ((t.hasAttribute('data-prop') || t.hasAttribute('data-pin-name') || t.hasAttribute('data-braid') || t.hasAttribute('data-fb') || t.hasAttribute('data-seg-len') || t.hasAttribute('data-seg-mat') || t.hasAttribute('data-multi-bundle-mat') || t.hasAttribute('data-point-name')) && !t.dataset.session) { t.dataset.session = '1'; pushHistory(); }
    });
    ins.addEventListener('input', function (e) {
      var camAttr = e.target.getAttribute && e.target.getAttribute('data-d3cam');
      if (camAttr) {
        var cv = d3Cfg();
        if (camAttr === 'yaw') cv.yaw = (parseFloat(e.target.value) || 0) * Math.PI / 180;
        else cv.elev = clamp((parseFloat(e.target.value) || 0) * Math.PI / 180, 0.12, 1.46);
        render3D();
        var lab = e.target.previousElementSibling;
        if (lab) lab.textContent = (camAttr === 'yaw' ? 'Поворот камеры: ' : 'Наклон: ') + Math.round((camAttr === 'yaw' ? cv.yaw : cv.elev) * 180 / Math.PI) + '°';
        return;
      }
      var pn = e.target.getAttribute && e.target.getAttribute('data-pin-name');
      if (pn) {
        var keys = Object.keys(state.sel);
        var c = keys.length === 1 ? compById(keys[0]) : null;
        if (c) {
          setPinNameManual(c, pn, e.target.value);
          projectDirty = true;
          scheduleAutosave();
          renderCanvas();
          renderStatus();
        }
        return;
      }
      applyProp(e);
    });
    ins.addEventListener('change', function (e) {
      var t = e.target; if (t.dataset.session) { delete t.dataset.session; }
      applyProp(e);
      if (t.dataset && t.dataset.braid) { syncBraidInputs(); renderInspector(); }
      if (t.dataset && t.dataset.segLen) { renderInspector(); }
      if (t.dataset && t.dataset.segMat) { renderInspector(); }
    });
    ins.addEventListener('click', function (e) {
      var sideBtn = e.target.closest('[data-pin-side]');
      if (sideBtn) {
        var keys = Object.keys(state.sel);
        var cc = keys.length === 1 ? compById(keys[0]) : null;
        if (cc) {
          pushHistory();
          if (!cc.pinSides) cc.pinSides = {};
          var pid = sideBtn.dataset.pinSide;
          cc.pinSides[pid] = (cc.pinSides[pid] === 'L') ? 'R' : 'L';
          renderAll();
        }
        return;
      }
      var wmInsAdd = e.target.closest('[data-wm-insp-add]');
      if (wmInsAdd) {
        var kwW = Object.keys(state.sel); var wW = kwW.length === 1 ? wireById(kwW[0]) : null;
        if (wW) {
          var selC = ins.querySelector('[data-wm-insp-color]');
          var ccHex = selC ? selC.value : '#f9a825';
          pushHistory();
          if (!Array.isArray(wW.markers)) wW.markers = [];
          wW.markers.push({ color: ccHex });
          projectDirty = true; scheduleAutosave();
          renderCanvas(); renderInspector(); renderStatus();
        }
        return;
      }
      var wmInsDel = e.target.closest('[data-wm-insp-del]');
      if (wmInsDel) {
        var kwD = Object.keys(state.sel); var wD = kwD.length === 1 ? wireById(kwD[0]) : null;
        if (wD && Array.isArray(wD.markers)) {
          var wmDelI = parseInt(wmInsDel.getAttribute('data-wm-insp-del'), 10);
          if (wmDelI >= 0 && wmDelI < wD.markers.length) {
            pushHistory(); wD.markers.splice(wmDelI, 1); projectDirty = true; scheduleAutosave();
            renderCanvas(); renderInspector(); renderStatus();
          }
        }
        return;
      }
      var b = e.target.closest('[data-act]');
      if (!b) return;
      var act = b.dataset.act;
      if (act.indexOf('align ') === 0) align(act.slice(6));
      else if (act === 'rot') rotateSelection(parseInt(b.dataset.v, 10) || 1);
      else if (act === 'rotcw') rotateSelection(1);
      else if (act === 'duplicate') duplicateSelection();
      else if (act === 'delete') deleteSelection();
      else if (act === 'center') centerOn(Object.keys(state.sel)[0]);
      else if (act === 'rename') { var krn = Object.keys(state.sel); if (krn.length === 1) openCompRenameDialog(compById(krn[0])); }
      else if (act === 'flipSide') {
        var kb = Object.keys(state.sel);
        var cflip = kb.length === 1 ? compById(kb[0]) : null;
        if (cflip) {
          var fdef = LIB[cflip.type];
          if (fdef && fdef.face && !fdef.grid) toggleFaceSide(cflip.id);
          else if (fdef && fdef.custom) {
            cflip.viewSide = (cflip.viewSide === 'front') ? 'back' : 'front';
            renderAll();
          }
        }
      }
      else if (act === 'hshowPin') { var hp = compById(Object.keys(state.sel)[0]); if (hp) { hp.showPin = !hp.showPin; renderAll(); } }
      else if (act === 'hshowPhoto') { var hp2 = compById(Object.keys(state.sel)[0]); if (hp2) { hp2.showPhoto = !hp2.showPhoto; renderAll(); } }
      else if (act === 'hshowUnused') { var hp3 = compById(Object.keys(state.sel)[0]); if (hp3) { hp3.hideUnused = !hp3.hideUnused; renderAll(); } }
      else if (act === 'hrot') { rotateHarnessSelection(parseInt(b.dataset.v, 10) || 0); }
      else if (act === 'openBraid') { openBraidModal(); }
      else if (act === 'fbPdf') { openExportModal(); }
      else if (act === 'fbFit') { fitView(); }
      else if (act === 'clHide') { state.clHideDone = !state.clHideDone; renderBuildChecklist(); }
      else if (act === 'clReset') {
        if (project.buildCheck && Object.keys(project.buildCheck).length) {
          project.buildCheck = {}; projectDirty = true; scheduleAutosave(); renderBuildChecklist(); renderStatus(); toast('Отметки чек-листа сброшены', 'ok');
        }
      }
      else if (act === 'revCreate') {
        var nmInp = document.getElementById('revName'), ntInp = document.getElementById('revNote');
        var recRv = createRevision(nmInp ? nmInp.value : '', ntInp ? ntInp.value : '');
        if (recRv) { toast('Ревизия «' + recRv.name + '» сохранена', 'ok'); renderRevisions(); }
      }
      else if (act === 'revDiff') { state.revDiff = (state.revDiff === b.dataset.rev) ? null : b.dataset.rev; state.revDel = null; state.revRestore = null; renderRevisions(); }
      else if (act === 'revRestore') {
        if (state.revRestore === b.dataset.rev) { state.revRestore = null; restoreRevision(b.dataset.rev); }
        else { state.revRestore = b.dataset.rev; state.revDel = null; renderRevisions(); }
      }
      else if (act === 'revDelete') {
        if (state.revDel === b.dataset.rev) { deleteRevision(b.dataset.rev); state.revDel = null; state.revDiff = null; renderRevisions(); toast('Ревизия удалена', 'ok'); }
        else { state.revDel = b.dataset.rev; state.revRestore = null; renderRevisions(); }
      }
      else if (act === 'fitMat') {
        var fmId = b.dataset.mat, fmSeg = b.dataset.seg || Object.keys(state.sel)[0];
        if (fmId && fmSeg) { pushHistory(); hApplyBundleMat(fmSeg, fmId); projectDirty = true; scheduleAutosave(); renderAll(); }
      }
      else if (act === 'segLenAuto') {
        var segAutoId = b.dataset.seg || Object.keys(state.sel)[0];
        pushHistory();
        hApplyBundleLen(segAutoId, 0);
        renderAll();
      }
      else if (act === 'wireOffset0') { var w = wireById(Object.keys(state.sel)[0]); if (w) { pushHistory(); w.offset = 0; renderAll(); } }
      else if (act === 'snapGrid') { pushHistory(); var nsg = snapProjectToGrid(); project.gridV = GRID_VERSION; renderAll(); toast(nsg ? 'Построения выровнены по сетке' : 'Всё уже выровнено по сетке', 'ok'); }
      else if (act === 'bgLoad') { $('#bgInput').click(); }
      else if (act === 'bgRemove') { pushHistory(); project.harness.bg = null; renderAll(); }
      else if (act === 'bgFit') { bgFit(); }
      else if (act === 'autoLayout') { pushHistory(); project.harness.pos = {}; ensureHarness(); harnessAutoOrient(null, true); renderAll(); fitView(); }
      else if (act === 'd3reset') { var v3r = d3Cfg(); v3r.yaw = D3_YAW0; v3r.elev = D3_ELEV0; renderAll(); fitView(); }
      else if (act === 'd3from2d') { pushHistory(); project.components.forEach(function (c) { delete c.p3; }); d3Ensure(); renderAll(); fitView(); }
      else if (act === 'goSchem') {
        var keep = Object.keys(state.sel)[0];
        setViewMode('schem');
        state.sel = {};
        if (keep) state.sel[keep] = true;
        renderAll();
        if (keep) centerOn(keep);
      }
      var sw = e.target.closest('.swatch');
      if (sw) { for (var k in state.sel) { var ww = wireById(k); if (ww) { pushHistory(); ww.color = sw.dataset.color; } } renderAll(); }
    });
  }
  function applyProp(e) {
    var t = e.target;
    var clId = t.dataset && t.dataset.cl;
    if (clId) {
      if (e.type !== 'change') return;
      setChecklistItem(clId, !!t.checked);
      var insEl = $('#inspector'), clScroll = insEl.scrollTop;
      renderBuildChecklist();
      insEl.scrollTop = clScroll;
      return;
    }
    var pointNameId = t.dataset && t.dataset.pointName;
    if (pointNameId) {
      var pNodes = (project.harness && project.harness.nodes) || [];
      for (var iPN = 0; iPN < pNodes.length; iPN++) {
        if (pNodes[iPN].id === pointNameId) {
          var vPN = String(t.value || '').trim();
          if (vPN) pNodes[iPN].name = vPN; else delete pNodes[iPN].name;
          renderCanvas();
          renderStatus();
          scheduleAutosave();
          break;
        }
      }
      return;
    }
    var multiMatId = t.dataset && t.dataset.multiBundleMat;
    if (multiMatId) {
      var mvMat = String(t.value || '');
      if (mvMat === '__mixed__') return;
      var mbList = selectedHarnessBundles();
      if (!mbList.length) return;
      mbList.forEach(function (b) { hApplyBundleMat(b.id, mvMat); });
      projectDirty = true; scheduleAutosave();
      renderAll();
      return;
    }
    var segMatId = t.dataset && t.dataset.segMat;
    if (segMatId) {
      hApplyBundleMat(segMatId, t.value || '');
      projectDirty = true; scheduleAutosave();
      renderCanvas();
      renderStatus();
      return;
    }
    var segLenId = t.dataset && t.dataset.segLen;
    if (segLenId) {
      var vSL = parseFloat(t.value);
      /* ручная длина применяется ко всему жгуту целиком (включая его точки излома) */
      hApplyBundleLen(segLenId, isFinite(vSL) && vSL > 0 ? vSL : 0);
      renderCanvas();
      renderStatus();
      return;
    }
    var br = t.dataset && t.dataset.braid;
    if (br) { setBraidOption(br, t.type === 'checkbox' ? t.checked : t.value); return; }
    var fbOpt = t.dataset && t.dataset.fb;
    if (fbOpt) {
      /* радиус обновляем «мягко» при вводе, чтобы поле не теряло фокус; сводка обновится по change */
      setFormboardOption(fbOpt, t.type === 'checkbox' ? t.checked : t.value, fbOpt === 'radius' && e.type === 'input');
      return;
    }
    var p = t.dataset.prop;
    if (!p) return;
    var id;
    var keys = Object.keys(state.sel);
    var isWire = keys.length === 1 && keys[0][0] === 'w';
    if (isWire) {
      var w = wireById(keys[0]); if (!w) return;
      if (p === 'color') w.color = t.dataset.color;
      else if (p === 'gauge') { w.gauge = parseFloat(t.value); renderInspector(); }
      else if (p === 'baseColor') {
        w.color = WIRE_BASE[t.value] || w.color;
        w.colorName = comboName(t.value, wireStripe(w));
        renderInspector();
      }
      else if (p === 'stripe') {
        w.color2 = t.value ? (WIRE_BASE[t.value] || null) : null;
        w.colorName = comboName(wireBase(w), t.value || null);
        renderInspector();
      }
      else if (p === 'label') { w.label = t.value; }
      renderCanvas(); renderStatus();
    } else if (keys.length === 1) {
      var c = compById(keys[0]); if (!c) return;
      if (p === 'x' || p === 'y') {
        var nv = parseFloat(t.value) || 0;
        if (p === 'x') moveCompXY(c, nv - c.x, 0);
        else moveCompXY(c, 0, nv - c.y);
      }
      else if (p === 'p3x' || p === 'p3y' || p === 'p3z') {
        var p3v = d3EnsureComp(c), v3 = parseFloat(t.value);
        if (isNaN(v3)) v3 = 0;
        if (p === 'p3y' && v3 < 0) v3 = 0;
        p3v[p.slice(2)] = v3;
      }
      else if (p === 'rot') c.rot = (parseInt(t.value, 10) % 360 + 360) % 360;
      else c[p] = t.value;
      renderCanvas(); renderStatus();
    } else {
      var rpP = canonicalProject();
      if (p === 'car' || p === 'author' || p === 'date' || p === 'notes' || p === 'title') rpP[p] = t.value;
      else if (p === 'snap') { rpP.snap = t.checked; if (editingPrincipalPage()) project.snap = t.checked; }
      else if (p === 'scale' || p === 'margin' || p === 'minOrder' || p === 'contactDepth' || p === 'backshell') { rpP[p] = parseFloat(t.value) || 0; if (editingPrincipalPage()) syncPrincipalPageMeta(); }
      else if (p === 'bgOpacity') { ensureHarness(); project.harness.bgOpacity = (parseFloat(t.value) || 50) / 100; renderCanvas(); }
      projectDirty = true;
      scheduleAutosave();
      renderStatus();
    }
  }

  /* ===================== checks ===================== */
  function runChecks() {
    var items = [];
    var connected = {};
    var usedComp = {};
    project.wires.forEach(function (w) {
      connected[w.a.c + '.' + w.a.p] = true;
      connected[w.b.c + '.' + w.b.p] = true;
      usedComp[w.a.c] = true; usedComp[w.b.c] = true;
    });
    var unconnPins = 0, firstPin = null;
    project.components.forEach(function (c) {
      var def = LIB[c.type];
      var any = false;
      def.pins.forEach(function (p) {
        if (!connected[c.id + '.' + p.id]) { unconnPins++; if (!firstPin) firstPin = c.id; }
        else any = true;
      });
      if (!usedComp[c.id]) items.push({ lvl: 'warn', msg: '<b>' + esc(c.ref || c.name) + '</b> — компонент без проводов', tid: c.id });
    });
    if (unconnPins) items.push({ lvl: 'warn', msg: unconnPins + ' контакт(ов) не подключено', tid: firstPin });

    // nets with loads but no supply and no ground
    var nets = netGroups();
    var dangling = 0, danglingName = null;
    nets.forEach(function (group) {
      var hasLoad = false, hasPower = false, hasGround = false, loadName = null;
      group.forEach(function (k) {
        var parts = k.split('.');
        var c = compById(parts[0]); if (!c) return;
        var def = LIB[c.type];
        for (var i = 0; i < def.pins.length; i++) {
          if (def.pins[i].id !== parts[1]) continue;
          if (def.pins[i].role === 'load') { hasLoad = true; if (!loadName) loadName = c.ref || c.name; }
          if (def.pins[i].role === 'power') hasPower = true;
          if (def.pins[i].role === 'ground') hasGround = true;
        }
      });
      if (hasLoad && !hasPower && !hasGround) {
        dangling++;
        if (!danglingName) danglingName = loadName;
      }
    });
    if (dangling) items.push({ lvl: 'warn', msg: 'Цепей с исполнителем без питания и массы: <b>' + dangling + '</b>', tid: null });

    var refs = {};
    project.components.forEach(function (c) {
      if (!c.ref) return;
      refs[c.ref] = (refs[c.ref] || 0) + 1;
    });
    for (var r in refs) if (refs[r] > 1) items.push({ lvl: 'bad', msg: 'Дубликат позиции: <b>' + esc(r) + '</b> ×' + refs[r], tid: null });

    /* производственные проверки: провода ↔ контакты, жгуты, цены */
    try { productionChecks(items); } catch (e) { }
    return items;
  }
  function netGroups() {
    var parent = {};
    function find(x) { if (parent[x] === undefined) parent[x] = x; while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
    function union(a, b) { parent[find(a)] = find(b); }
    project.wires.forEach(function (w) {
      union(w.a.c + '.' + w.a.p, w.b.c + '.' + w.b.p);
    });
    var map = {};
    Object.keys(parent).forEach(function (k) {
      var root = find(k);
      (map[root] = map[root] || []).push(k);
    });
    var out = []; for (var r2 in map) out.push(map[r2]);
    return out;
  }
  function renderChecks() {
    var el = $('#inspector');
    var items = runChecks();
    if (!items.length) {
      el.innerHTML = '<div class="checks-ok"><span class="big">✓</span>Проверка пройдена<br>Подключения и цепи в порядке</div>';
      return;
    }
    var html = '<div class="insp-section"><div class="insp-title">Найдено проблем: ' + items.length + '</div>';
    items.forEach(function (it, idx) {
      html += '<div class="check-item" data-idx="' + idx + '"' + (it.tid ? ' data-id="' + it.tid + '"' : '') + '><span class="ci ' + it.lvl + '"></span><div class="ct">' + it.msg + '</div></div>';
    });
    html += '</div>';
    el.innerHTML = html;
    el.querySelectorAll('.check-item[data-id]').forEach(function (row) {
      row.addEventListener('click', function () {
        var id = row.dataset.id; if (!id) return;
        var it = items[parseInt(row.dataset.idx, 10)] || {};
        if (it.view && state.viewMode !== it.view) { try { setViewMode(it.view); } catch (e) { } }
        state.sel = {}; state.sel[id] = true;
        if (id.indexOf('hs') !== 0) centerOn(id);
        setRightTab('props');
        renderAll();
      });
    });
  }

  /* =====================================================================
     Производственный пакет: цены, спецификация (BOM), лист нарезки,
     расширенные проверки, PDF-документация, импорт списка проводов.
     ===================================================================== */

  /* ---------- цены (хранятся в проекте; окно «Цены и наценка») ---------- */
  function pricing() {
    var root = canonicalProject() || project;
    if (!root.pricing || typeof root.pricing !== 'object') root.pricing = {};
    var p = root.pricing;
    if (!p.wire || typeof p.wire !== 'object') p.wire = {};
    if (!p.mat || typeof p.mat !== 'object') p.mat = {};
    if (!p.comp || typeof p.comp !== 'object') p.comp = {};
    if (!p.contact || typeof p.contact !== 'object') p.contact = {};
    if (p.markup == null || !isFinite(Number(p.markup))) p.markup = 0;
    if (p.strip == null || !isFinite(Number(p.strip))) p.strip = 10;
    if (!p.date) p.date = WIRE_PRICE_DATE;
    return p;
  }
  /* цена провода: из проекта, иначе из встроенного прайса; используется и в wireSummary() */
  function wireUnitPrice(mm2) {
    var p = null;
    try { p = pricing(); } catch (e) { }
    var v = p && p.wire ? p.wire[String(mm2)] : null;
    if (v != null && v !== '' && isFinite(Number(v))) return Number(v);
    return wirePrice(mm2);
  }
  function matUnitPrice(matId) {
    var p = null;
    try { p = pricing(); } catch (e) { }
    var v = p && p.mat ? p.mat[matId] : null;
    return (v != null && v !== '' && isFinite(Number(v))) ? Number(v) : 0;
  }
  function compUnitPrice(type) {
    var v = pricing().comp[type];
    return (v != null && v !== '' && isFinite(Number(v))) ? Number(v) : 0;
  }
  function contactUnitPrice(type) {
    var v = pricing().contact[type];
    return (v != null && v !== '' && isFinite(Number(v))) ? Number(v) : 0;
  }
  function fmtMoney(n) { return fmtN(Number(n) || 0, 0) + ' ₽'; }
  function isConnectorDef(def) { return !!(def && (def.face || def.cat === 'Соединитель')); }

  /* ---------- BOM ---------- */
  function connectorUsedPinCount(c) {
    var def = LIB[c.type];
    if (!def) return 0;
    var used = {};
    project.wires.forEach(function (w) {
      if (w.a && w.a.c === c.id) used[w.a.p] = true;
      if (w.b && w.b.c === c.id) used[w.b.p] = true;
    });
    var n = 0;
    def.pins.forEach(function (p) { if (used[p.id]) n++; });
    return n;
  }
  function buildBom() {
    var p = pricing();
    var sum = wireSummary();
    var byType = {}, order = [];
    project.components.forEach(function (c) {
      if (!byType[c.type]) { byType[c.type] = []; order.push(c.type); }
      byType[c.type].push(c);
    });
    var items = [], compsTotal = 0, contactsTotal = 0;
    order.forEach(function (t) {
      var def = LIB[t] || { name: t, pins: [] }, list = byType[t], isConn = isConnectorDef(def);
      var refs = list.map(function (c) { return c.ref || c.name || '—'; }).join(', ');
      var unit = compUnitPrice(t), contacts = 0;
      if (isConn) list.forEach(function (c) { contacts += connectorUsedPinCount(c); });
      var cunit = isConn ? contactUnitPrice(t) : 0;
      items.push({ kind: 'comp', type: t, name: def.name || t, count: list.length, refs: refs, isConn: isConn, contacts: contacts, unit: unit, cunit: cunit, cost: list.length * unit + contacts * cunit });
      compsTotal += list.length * unit; contactsTotal += contacts * cunit;
    });
    items.sort(function (a, b) { return (b.isConn ? 1 : 0) - (a.isConn ? 1 : 0) || String(a.name).localeCompare(String(b.name)); });

    var hs = harnessStats();
    var matMap = {}, matOrder = [];
    hs.list.forEach(function (st) {
      var key = st.mat || '';
      if (!matMap[key]) { matMap[key] = { meters: 0, bundles: 0 }; matOrder.push(key); }
      matMap[key].meters += st.length || 0; matMap[key].bundles++;
    });
    var mats = matOrder.map(function (key) {
      var m = key ? hMatById(key) : null;
      var price = key ? matUnitPrice(key) : 0;
      return { id: key, name: m ? m.name : 'Без материала', meters: matMap[key].meters, bundles: matMap[key].bundles, price: price, cost: matMap[key].meters * price };
    });
    var matsTotal = 0; mats.forEach(function (m) { matsTotal += m.cost; });
    var wires = sum.groups.map(function (g) {
      return { gauge: g.gauge, colorName: g.colorName, color: g.color, color2: g.color2, count: g.count, meters: g.meters, price: g.price, cost: g.cost };
    });
    var subtotal = compsTotal + contactsTotal + sum.cost + matsTotal;
    var markupPct = Number(p.markup) || 0;
    var markup = subtotal * markupPct / 100;
    return {
      comps: items, contactsTotal: contactsTotal, compsTotal: compsTotal + contactsTotal,
      wires: wires, wiresTotal: sum.cost, wiresPurchase: sum.purchase, wiresMeters: sum.meters,
      mats: mats, matsTotal: matsTotal, bundles: hs.list.length,
      subtotal: subtotal, markupPct: markupPct, markup: markup, total: subtotal + markup,
      minOrder: project.minOrder == null ? 5 : project.minOrder
    };
  }

  /* ---------- лист нарезки ---------- */
  function buildCutList() {
    var p = pricing();
    var stripDefault = Math.max(0, Number(p.strip) || 0);
    var rows = project.wires.map(function (w, i) {
      function stripOf(ep) { return (ep && ep.c) ? stripDefault : 0; }
      return {
        n: i + 1, label: w.label || ('W' + (i + 1)), from: wireEndLabel(w.a), to: wireEndLabel(w.b),
        gauge: w.gauge, colorName: wireName(w), color: w.color, color2: w.color2 || null,
        len: wireLengthM(w), stripA: stripOf(w.a), stripB: stripOf(w.b), wireId: w.id
      };
    });
    var agg = {};
    rows.forEach(function (r) { var k = String(r.gauge); if (!agg[k]) agg[k] = { gauge: r.gauge, count: 0, meters: 0 }; agg[k].count++; agg[k].meters += r.len; });
    var gauges = Object.keys(agg).map(function (k) { return agg[k]; }).sort(function (a, b) { return a.gauge - b.gauge; });
    var totalM = 0; rows.forEach(function (r) { totalM += r.len; });
    return { rows: rows, gauges: gauges, totalM: totalM, strip: stripDefault };
  }

  /* ---------- расширенные проверки (DRC) ---------- */
  function productionChecks(items) {
    var badEnd = 0, badEndId = null, selfLoop = 0, selfLoopId = null, zeroLen = 0, zeroLenId = null;
    var badGaugeEnd = 0, badGaugeName = '', badGaugeId = null, noLabel = 0;
    project.wires.forEach(function (w) {
      function endOk(ep) {
        if (!ep) return false;
        if (ep.w) return !!wireById(ep.w);
        if (!ep.c) return false;
        var c = compById(ep.c);
        return !!(c && findPin(c, ep.p));
      }
      if (!endOk(w.a) || !endOk(w.b)) { badEnd++; if (!badEndId) badEndId = w.id; }
      if (w.a && w.b && w.a.c && w.a.c === w.b.c && w.a.p === w.b.p) { selfLoop++; if (!selfLoopId) selfLoopId = w.id; }
      if (wireLengthM(w) < 0.001) { zeroLen++; if (!zeroLenId) zeroLenId = w.id; }
      ['a', 'b'].forEach(function (side) {
        var ep = w[side]; if (!ep || !ep.c) return;
        var c = compById(ep.c); if (!c) return;
        var def = LIB[c.type]; if (!def) return;
        var gmin = def.gaugeMin != null ? def.gaugeMin : null, gmax = def.gaugeMax != null ? def.gaugeMax : null;
        if (gmin == null || gmax == null) return;
        if (w.gauge < gmin - 1e-9 || w.gauge > gmax + 1e-9) {
          badGaugeEnd++;
          if (!badGaugeId) { badGaugeId = w.id; badGaugeName = (c.ref || c.name) + ':' + ep.p + ' · ' + gaugeLabel(w.gauge) + ', допустимо ' + String(gmin).replace('.', ',') + '–' + String(gmax).replace('.', ',') + ' мм²'; }
        }
      });
      if (!w.label) noLabel++;
    });
    if (badEnd) items.push({ lvl: 'bad', msg: 'Проводов с несуществующим контактом: <b>' + badEnd + '</b>', tid: badEndId });
    if (selfLoop) items.push({ lvl: 'bad', msg: 'Провод подключён сам к себе: <b>' + selfLoop + '</b>', tid: selfLoopId });
    if (badGaugeEnd) items.push({ lvl: 'bad', msg: 'Сечение провода вне диапазона контакта разъёма: <b>' + badGaugeEnd + '</b> (напр. ' + esc(badGaugeName) + ')', tid: badGaugeId });
    if (zeroLen) items.push({ lvl: 'warn', msg: 'Проводов нулевой длины: <b>' + zeroLen + '</b>', tid: zeroLenId });
    if (noLabel) items.push({ lvl: 'warn', msg: 'Проводов без метки: <b>' + noLabel + '</b>', tid: null });

    var hs = harnessStats();
    if (hs.list.length) {
      var noWires = 0, noWiresId = null, noPrice = 0, noPriceId = null, noMat = 0, noMatId = null, withMat = 0;
      var fitBad = 0, fitBadText = '', fitBadId = null;
      var bdFit = harnessBraidData();
      hs.list.forEach(function (st) {
        if (!st.count) { noWires++; if (!noWiresId) noWiresId = st.id; }
        if (st.mat) {
          withMat++; if (!(matUnitPrice(st.mat) > 0)) { noPrice++; if (!noPriceId) noPriceId = st.id; }
          var dFit = bundlePackOuterD(st, bdFit);
          if (dFit > 0) {
            var ft = hMatFit(st.mat, dFit);
            if (!ft.ok) {
              fitBad++;
              if (!fitBadId) { fitBadId = st.id; fitBadText = ((hMatById(st.mat) || {}).name || st.mat) + ' · ' + ft.text; }
            }
          }
        }
        else { noMat++; if (!noMatId) noMatId = st.id; }
      });
      if (noWires) items.push({ lvl: 'warn', msg: 'Жгутов без проводов: <b>' + noWires + '</b>', tid: noWiresId, view: 'harness' });
      if (withMat && noMat) items.push({ lvl: 'warn', msg: 'Жгутов без материала: <b>' + noMat + '</b> (материал назначен у ' + withMat + ' — у остальных нет)', tid: noMatId, view: 'harness' });
      if (noPrice) items.push({ lvl: 'warn', msg: 'Не задана цена материала жгутов: <b>' + noPrice + '</b> — в BOM нулевая сумма', tid: noPriceId, view: 'harness' });
      if (fitBad) items.push({ lvl: 'warn', msg: 'Материал жгута не подходит по диаметру пучка: <b>' + fitBad + '</b> (напр. ' + esc(fitBadText) + ') — подберите типоразмер в свойствах жгута', tid: fitBadId, view: 'harness' });
      if (withMat && braidCfg().show) items.push({ lvl: 'warn', msg: 'Материал жгутов назначен (' + withMat + '), но включено «Показывать плетение» — на канве материал не виден', tid: null, view: 'harness' });
    }

    var noPriceW = 0;
    project.wires.forEach(function (w) { if (!(wireUnitPrice(w.gauge) > 0)) noPriceW++; });
    if (noPriceW) items.push({ lvl: 'warn', msg: 'Не задана цена провода: <b>' + noPriceW + ' пров.</b> — задайте в «Ценах»', tid: null });

    var seen = {}, noCompPrice = 0;
    project.components.forEach(function (c) {
      if (seen[c.type]) return; seen[c.type] = true;
      var def = LIB[c.type]; if (!def) return;
      if (!(compUnitPrice(c.type) > 0) && !(isConnectorDef(def) && contactUnitPrice(c.type) > 0)) noCompPrice++;
    });
    if (noCompPrice) items.push({ lvl: 'warn', msg: 'Комплектующих без цены: <b>' + noCompPrice + '</b> — итог BOM неполный', tid: null });
  }

  /* ---------- CSV-экспорт: спецификация + жгуты + нарезка ---------- */
  function csvLine(arr) { return arr.map(function (c) { return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"'; }).join(';'); }
  function exportCsv() {
    var bom = buildBom();
    var rows = [];
    rows.push(['SportWire Studio · спецификация']);
    rows.push(['Проект', String(canonicalProject().title || ''), 'Дата', String(canonicalProject().date || ''), 'Автор', String(canonicalProject().author || '')]);
    rows.push([]);
    rows.push(['№', 'Наименование', 'Кол-во', 'Ед.', 'Цена, руб', 'Сумма, руб']);
    var n = 0;
    if (bom.comps.length) {
      rows.push(['Комплектующие и контакты']);
      bom.comps.forEach(function (it) {
        n++;
        rows.push([n, it.name + ' — корпус/устройство', it.count, 'шт', it.unit ? it.unit.toFixed(2) : '', (it.count * it.unit).toFixed(2)]);
        if (it.isConn && it.contacts) {
          n++;
          rows.push([n, 'Контакты · ' + it.name + ' (по занятым пинам)', it.contacts, 'шт', it.cunit ? it.cunit.toFixed(2) : '', (it.contacts * it.cunit).toFixed(2)]);
        }
      });
    }
    if (bom.wires.length) {
      rows.push(['Провод ПВАМ (медь, ПВХ)']);
      bom.wires.forEach(function (g) {
        n++;
        rows.push([n, 'Провод ' + gaugeLabel(g.gauge) + ' · ' + g.colorName, g.meters.toFixed(2), 'м', g.price.toFixed(2), g.cost.toFixed(2)]);
      });
    }
    if (bom.mats.length) {
      rows.push(['Материалы жгутов']);
      bom.mats.forEach(function (m) { n++; rows.push([n, m.name, m.meters.toFixed(2), 'м', m.price.toFixed(2), m.cost.toFixed(2)]); });
    }
    rows.push(['', 'Итого комплектующие и контакты', '', '', '', bom.compsTotal.toFixed(2)]);
    rows.push(['', 'Итого провод (по фактическому метражу)', '', '', '', bom.wiresTotal.toFixed(2)]);
    rows.push(['', 'Итого материалы жгутов', '', '', '', bom.matsTotal.toFixed(2)]);
    rows.push(['', 'Наценка, %', bom.markupPct, '', '', bom.markup.toFixed(2)]);
    rows.push(['', 'ВСЕГО', '', '', '', bom.total.toFixed(2)]);
    rows.push(['', 'Провод с учётом мин. заказа (' + bom.minOrder + ' м на позицию)', '', '', '', bom.wiresPurchase.toFixed(2)]);

    /* жгуты */
    var hsCsv = harnessStats();
    if (hsCsv.list.length) {
      rows.push([]);
      rows.push(['Жгуты']);
      rows.push(['№', 'От', 'До', 'Длина, м', 'Проводов', 'Труба, мм', 'Материал', 'Цена материала, руб/м', 'Сумма материала, руб']);
      var matAgg = {}, matOrder = [];
      hsCsv.list.forEach(function (st, i) {
        var bm = hMatById(st.mat);
        var ends = hBundleEnds(st);
        var mp = bm ? matUnitPrice(bm.id) : 0;
        rows.push(['Ж' + (i + 1), hBundleEndLabel(st, ends.a), hBundleEndLabel(st, ends.b), (st.length || 0).toFixed(2), st.count, st.tube || '', bm ? bm.name : '', mp ? mp.toFixed(2) : '', mp ? ((st.length || 0) * mp).toFixed(2) : '']);
        var key = st.mat || '';
        if (!matAgg[key]) { matAgg[key] = { len: 0, n: 0 }; matOrder.push(key); }
        matAgg[key].len += st.length || 0; matAgg[key].n++;
      });
      var hTot = 0; hsCsv.list.forEach(function (st) { hTot += st.length || 0; });
      rows.push(['Итого жгутов', '', '', hTot.toFixed(2), '', '', '', '', '']);
      matOrder.forEach(function (key) {
        var bm = key ? hMatById(key) : null;
        rows.push([bm ? bm.name : 'Без материала', 'жгутов: ' + matAgg[key].n, '', matAgg[key].len.toFixed(2), '', '', '', '', '']);
      });
    }

    /* перечень проводов */
    rows.push([]);
    rows.push(['Перечень проводов']);
    rows.push(['№', 'Метка', 'От', 'До', 'Сечение', 'Цвет', 'Марка', 'Длина, м', 'Цена, руб/м', 'Стоимость, руб']);
    project.wires.forEach(function (w, i) {
      var len = wireLengthM(w), price = wireUnitPrice(w.gauge);
      rows.push([i + 1, w.label || '', wireEndLabel(w.a), wireEndLabel(w.b), w.gauge, wireName(w), 'ПВАМ', len.toFixed(2), price.toFixed(2), (len * price).toFixed(2)]);
    });

    /* лист нарезки */
    var cl = buildCutList();
    if (cl.rows.length) {
      rows.push([]);
      rows.push(['Лист нарезки проводов']);
      rows.push(['№', 'Метка', 'От', 'До', 'мм²', 'Цвет', 'Длина, м', 'Зачистка A, мм', 'Зачистка B, мм']);
      cl.rows.forEach(function (r) { rows.push([r.n, r.label, r.from, r.to, r.gauge, r.colorName, r.len.toFixed(2), r.stripA, r.stripB]); });
      rows.push(['', 'Итого', '', '', '', '', cl.totalM.toFixed(2), '', '']);
      cl.gauges.forEach(function (g) { rows.push(['', gaugeLabel(g.gauge), g.count + ' шт', '', '', '', g.meters.toFixed(2), '', '']); });
    }
    saveFile(projName() + '_спецификация.csv', '\uFEFF' + rows.map(csvLine).join('\r\n'), 2);
  }
  function exportCutCsv() {
    var cl = buildCutList();
    if (!cl.rows.length) { toast('Нет проводов для нарезки', 'err'); return; }
    var rows = [];
    rows.push(['SportWire Studio · лист нарезки проводов']);
    rows.push(['Проект', String(canonicalProject().title || ''), 'Дата', String(canonicalProject().date || '')]);
    rows.push([]);
    rows.push(['№', 'Метка', 'От', 'До', 'мм²', 'Цвет', 'Длина, м', 'Зачистка A, мм', 'Зачистка B, мм']);
    cl.rows.forEach(function (r) { rows.push([r.n, r.label, r.from, r.to, r.gauge, r.colorName, r.len.toFixed(2), r.stripA, r.stripB]); });
    rows.push(['', 'Итого', '', '', '', '', cl.totalM.toFixed(2), '', '']);
    cl.gauges.forEach(function (g) { rows.push(['', gaugeLabel(g.gauge), g.count + ' шт', '', '', '', g.meters.toFixed(2), '', '']); });
    saveFile(projName() + '_нарезка.csv', '\uFEFF' + rows.map(csvLine).join('\r\n'), 2);
  }

  /* ---------- вкладка «Спецификация» (BOM 2.0) ---------- */
  function renderSpec() {
    var el = $('#inspector');
    var bom = buildBom();
    var sum = wireSummary();
    var hs = harnessStats();
    var p = pricing();
    var compCount = project.components.length, wireCount = project.wires.length;

    var compRows = bom.comps.map(function (it, i) {
      var h = '<tr><td>' + (i + 1) + '</td><td><b>' + esc(it.name) + '</b><div class="spec-sub">' + esc(it.refs) + '</div></td><td class="num">' + it.count + '</td><td class="num">' + (it.unit ? fmtN(it.unit, 0) : '—') + '</td><td class="num">' + (it.unit ? fmtN(it.count * it.unit, 0) : '—') + '</td></tr>';
      if (it.isConn && it.contacts) {
        h += '<tr><td></td><td><span class="spec-sub">· контакты для ' + esc(it.name) + '</span></td><td class="num">' + it.contacts + '</td><td class="num">' + (it.cunit ? fmtN(it.cunit, 0) : '—') + '</td><td class="num">' + (it.cunit ? fmtN(it.contacts * it.cunit, 0) : '—') + '</td></tr>';
      }
      return h;
    }).join('') || '<tr><td colspan="5" class="spec-empty">Нет компонентов</td></tr>';

    var buyRows = sum.groups.map(function (g) {
      return '<tr><td>' + gaugeLabel(g.gauge) + '</td><td><span class="legend-dot" style="' + dotStyle(g) + '"></span>' + esc(g.colorName) + '</td><td>' + g.count + '</td><td class="num">' + fmtN(g.meters, 2) + '</td><td class="num">' + fmtN(g.price, 2) + '</td><td class="num">' + fmtN(g.cost, 0) + '</td></tr>';
    }).join('');

    var hTotal = 0;
    hs.list.forEach(function (st) { hTotal += st.length; });
    var bundleRows = hs.list.map(function (st, i) {
      var bm = hMatById(st.mat);
      var mp = bm ? matUnitPrice(bm.id) : 0;
      return '<tr><td>Ж' + (i + 1) + '</td><td>' + esc(hBundleEndLabel(st, hBundleEnds(st).a)) + ' → ' + esc(hBundleEndLabel(st, hBundleEnds(st).b)) + '</td><td class="num">' + fmtN(st.length, 2) + '</td><td>' + st.count + '</td><td>' + (bm ? '<b>' + esc(bm.name) + '</b>' : '—') + '</td><td class="num">' + (mp ? fmtN(st.length * mp, 0) : '—') + '</td></tr>';
    }).join('');
    var matRows = bom.mats.filter(function (m) { return m.id; }).map(function (m) {
      return '<tr><td>' + esc(m.name) + '</td><td class="num">' + fmtN(m.meters, 2) + '</td><td class="num">' + (m.price ? fmtN(m.price, 2) : '—') + '</td><td class="num">' + (m.price ? fmtN(m.cost, 0) : '—') + '</td></tr>';
    }).join('');
    var harnessSection = hs.list.length ? section('Жгуты',
      '<table class="spec-table"><tr><th>№</th><th>Участок</th><th class="num">м</th><th>Пров.</th><th>Материал</th><th class="num">₽</th></tr>' + bundleRows + '</table>' +
      '<div class="kv" style="margin-top:6px"><span class="k">Всего жгутов</span><span class="v">' + fmtN(hTotal, 2) + ' м · ' + hs.list.length + ' шт</span></div>' +
      (matRows ? '<div class="spec-head">Материалы жгутов</div><table class="spec-table"><tr><th>Материал</th><th class="num">м</th><th class="num">₽/м</th><th class="num">₽</th></tr>' + matRows + '</table>' : '')) : '';

    var wireRows = project.wires.map(function (w) {
      return '<tr><td>' + esc(w.label || '—') + '</td><td>' + esc(wireEndLabel(w.a)) + ' → ' + esc(wireEndLabel(w.b)) + '</td><td><span class="legend-dot" style="' + dotStyle(w) + '"></span>' + esc(wireName(w)) + '</td><td>' + gaugeLabel(w.gauge) + '</td><td class="num">' + fmtN(wireLengthM(w), 2) + '</td></tr>';
    }).join('') || '<tr><td colspan="5" class="spec-empty">нет проводов</td></tr>';

    var pageHtml = section('Итог по спецификации',
      '<div class="kv"><span class="k">Комплектующие и контакты</span><span class="v">' + fmtMoney(bom.compsTotal) + '</span></div>' +
      '<div class="kv"><span class="k">Провод (по метражу)</span><span class="v">' + fmtMoney(bom.wiresTotal) + '</span></div>' +
      '<div class="kv"><span class="k">Материалы жгутов</span><span class="v">' + fmtMoney(bom.matsTotal) + '</span></div>' +
      (bom.markupPct ? '<div class="kv"><span class="k">Наценка ' + fmtN(bom.markupPct, 0) + ' %</span><span class="v">' + fmtMoney(bom.markup) + '</span></div>' : '') +
      '<div class="kv spec-total"><span class="k">Итого</span><span class="v">' + fmtMoney(bom.total) + '</span></div>' +
      (bom.wiresPurchase > bom.wiresTotal + 0.5 ? '<div class="spec-note">Провод с учётом мин. заказа (' + fmtN(bom.minOrder, 0) + ' м на позицию): ' + fmtMoney(bom.wiresPurchase) + ' — итог вырастет на ' + fmtMoney(bom.wiresPurchase - bom.wiresTotal) + '</div>' : '') +
      '<div class="spec-note">Проводов: ' + wireCount + ' · ' + fmtN(bom.wiresMeters, 2) + ' м · жгутов: ' + hs.list.length + ' · компонентов: ' + compCount + '</div>') +
      section('Комплектующие (BOM)',
        '<table class="spec-table"><tr><th>№</th><th>Наименование</th><th class="num">Кол.</th><th class="num">Цена</th><th class="num">Сумма</th></tr>' + compRows + '</table>' +
        (bom.comps.length ? '<div class="spec-note">Цена корпуса — за штуку; контакты считаются по числу занятых пинов разъёма. Цены задаются в «Цены и наценка».</div>' : '')) +
      section('Закупка провода', sum.groups.length ?
        '<table class="spec-table"><tr><th>мм²</th><th>Цвет</th><th>Шт</th><th class="num">м</th><th class="num">₽/м</th><th class="num">₽</th></tr>' + buyRows + '</table>'
        : '<div class="spec-empty">Нет проводов</div>') +
      harnessSection +
      section('Перечень проводов',
        '<table class="spec-table"><tr><th>№</th><th>Цепь</th><th>Цвет</th><th>мм²</th><th class="num">м</th></tr>' + wireRows + '</table>') +
      '<div class="wire-note">ПВАМ: медь, ПВХ. Базовые цены — snabcable.ru от ' + esc(WIRE_PRICE_DATE) + ', с НДС; мин. заказ ' + (project.minOrder == null ? 5 : project.minOrder) + ' м. Текущий прайс проекта: ' + esc(p.date) + '. Длины проводов — с запасом ' + (project.margin == null ? 15 : project.margin) + ' %.</div>' +
      '<div class="prod-actions">' +
        '<button class="btn primary" id="btnPack" type="button">PDF-пакет…</button>' +
        '<button class="btn ghost" id="btnPrices" type="button">Цены и наценка</button>' +
        '<button class="btn ghost" id="btnCsv" type="button">Экспорт CSV</button>' +
      '</div>' +
      '<button class="btn ghost wide" id="btnImportW" type="button" style="margin-top:6px">Импорт проводов из CSV / Excel…</button>';
    el.innerHTML = pageHtml;
    var bc = $('#btnCsv'); if (bc) bc.addEventListener('click', exportCsv);
    var bp = $('#btnPrices'); if (bp) bp.addEventListener('click', openPriceModal);
    var bk = $('#btnPack'); if (bk) bk.addEventListener('click', openExportModal);
    var bi = $('#btnImportW'); if (bi) bi.addEventListener('click', startImportPick);
  }

  /* ---------- вкладка «Нарезка» ---------- */
  function renderCutList() {
    var el = $('#inspector');
    var cl = buildCutList();
    var margin = project.margin == null ? 15 : project.margin;
    var rows = cl.rows.map(function (r) {
      return '<tr><td>' + r.n + '</td><td><b>' + esc(r.label) + '</b></td><td>' + esc(r.from) + ' → ' + esc(r.to) + '</td><td>' + gaugeLabel(r.gauge) + '</td><td><span class="legend-dot" style="' + dotStyle(r) + '"></span>' + esc(r.colorName) + '</td><td class="num">' + fmtN(r.len, 2) + '</td><td class="num">' + (r.stripA || r.stripB ? r.stripA + ' / ' + r.stripB : '—') + '</td></tr>';
    }).join('') || '<tr><td colspan="7" class="spec-empty">Нет проводов</td></tr>';
    var gRows = cl.gauges.map(function (g) { return '<div class="kv"><span class="k">' + gaugeLabel(g.gauge) + '</span><span class="v">' + g.count + ' шт · ' + fmtN(g.meters, 2) + ' м</span></div>'; }).join('');
    el.innerHTML =
      section('Лист нарезки',
        '<div class="kv"><span class="k">Проводов</span><span class="v">' + cl.rows.length + '</span></div>' +
        '<div class="kv"><span class="k">Суммарная длина</span><span class="v">' + fmtN(cl.totalM, 2) + ' м</span></div>' +
        '<div class="kv"><span class="k">Запас на провод</span><span class="v">' + fmtN(margin, 0) + ' % (учтён в длине)</span></div>' +
        '<div class="kv"><span class="k">Зачистка</span><span class="v">' + fmtN(cl.strip, 0) + ' мм на сторону</span></div>' +
        '<div class="spec-note">Длины рассчитаны по трассе провода (или по плетению) с запасом. Зачистка — только у концов, приходящих в контакты компонентов.</div>') +
      section('Провода к нарезке',
        '<table class="spec-table"><tr><th>№</th><th>Метка</th><th>Цепь</th><th>мм²</th><th>Цвет</th><th class="num">Длина, м</th><th class="num">Зачистка A/B, мм</th></tr>' + rows + '</table>') +
      (gRows ? section('Сводка по сечениям', gRows) : '') +
      '<div class="prod-actions">' +
        '<button class="btn primary" id="btnCutPack" type="button">PDF-пакет…</button>' +
        '<button class="btn ghost" id="btnCutCsv" type="button">Экспорт CSV нарезки</button>' +
      '</div>' +
      '<div class="wire-note">Зачистку и запас можно изменить в «Цены и наценка».</div>';
    var bc = $('#btnCutCsv'); if (bc) bc.addEventListener('click', exportCutCsv);
    var bk = $('#btnCutPack'); if (bk) bk.addEventListener('click', openExportModal);
  }

  /* ---------- окно «Цены и наценка» ---------- */
  function openPriceModal() {
    var dlg = document.getElementById('priceModal');
    if (!dlg) return;
    renderPriceModal();
    dlg.hidden = false;
  }
  function closePriceModal() {
    var dlg = document.getElementById('priceModal');
    if (dlg) dlg.hidden = true;
    if (state.rightTab === 'spec') renderSpec();
    if (state.rightTab === 'cutlist') renderCutList();
    renderStatus();
  }
  function renderPriceModal() {
    var p = pricing();
    var body = document.getElementById('priceBody');
    if (!body) return;
    var used = {};
    project.components.forEach(function (c) { used[c.type] = true; });
    var typeKeys = Object.keys(used);
    var html = '';
    html += '<div class="st-section"><div class="st-section-title">Общие</div><div class="row3">' +
      '<div class="field"><label>Наценка, %</label><input class="input" type="number" min="0" step="5" data-price="markup" value="' + esc(p.markup) + '"></div>' +
      '<div class="field"><label>Зачистка, мм/сторона</label><input class="input" type="number" min="0" step="1" data-price="strip" value="' + esc(p.strip) + '"></div>' +
      '<div class="field"><label>Дата прайса</label><input class="input" data-price="date" value="' + esc(p.date) + '"></div></div></div>';
    html += '<div class="st-section"><div class="st-section-title">Провод ПВАМ · ₽/м (пусто — встроенный прайс)</div>';
    GAUGES.forEach(function (g) {
      var v = p.wire[String(g)];
      html += '<div class="pr-row"><span>' + gaugeLabel(g) + '</span><input class="input" type="number" min="0" step="0.1" data-price="wire" data-key="' + g + '" value="' + esc(v != null ? v : '') + '" placeholder="' + esc(wirePrice(g)) + '"></div>';
    });
    html += '</div>';
    html += '<div class="st-section"><div class="st-section-title">Материалы жгутов · ₽/м</div>';
    HARNESS_MATERIALS.forEach(function (m) {
      var v = p.mat[m.id];
      html += '<div class="pr-row"><span>' + esc(m.name) + '</span><input class="input" type="number" min="0" step="1" data-price="mat" data-key="' + esc(m.id) + '" value="' + esc(v != null ? v : '') + '" placeholder="0"></div>';
    });
    html += '</div>';
    if (typeKeys.length) {
      html += '<div class="st-section"><div class="st-section-title">Комплектующие · ₽/шт</div>';
      typeKeys.forEach(function (t) {
        var def = LIB[t]; if (!def) return;
        var conn = isConnectorDef(def);
        var vc = p.comp[t], vk = p.contact[t];
        html += '<div class="pr-row"><span>' + esc(def.name) + (conn ? ' <i>· корпус</i>' : '') + '</span><input class="input" type="number" min="0" step="1" data-price="comp" data-key="' + esc(t) + '" value="' + esc(vc != null ? vc : '') + '" placeholder="0"></div>';
        if (conn) html += '<div class="pr-row pr-sub"><span>· контакты (по числу занятых пинов)</span><input class="input" type="number" min="0" step="1" data-price="contact" data-key="' + esc(t) + '" value="' + esc(vk != null ? vk : '') + '" placeholder="0"></div>';
      });
      html += '</div>';
    } else {
      html += '<div class="st-section"><div class="spec-empty">В проекте нет компонентов — цены комплектующих появятся после их добавления.</div></div>';
    }
    body.innerHTML = html;
  }
  function resetPrices() {
    var root = canonicalProject();
    delete root.pricing;
    renderPriceModal();
    projectDirty = true; scheduleAutosave();
    toast('Цены сброшены к встроенному прайсу', 'ok');
  }
  (function bindPriceUi() {
    var dlg = document.getElementById('priceModal');
    if (!dlg) return;
    dlg.addEventListener('click', function (e) {
      if (e.target === dlg || (e.target.closest && e.target.closest('#priceClose,#priceDone'))) closePriceModal();
      if (e.target.closest && e.target.closest('#priceReset')) resetPrices();
    });
    var body = document.getElementById('priceBody');
    if (body) body.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || !t.dataset || !t.dataset.price) return;
      var p = pricing(), kind = t.dataset.price, k = t.dataset.key;
      var v = parseFloat(String(t.value).replace(',', '.'));
      if (kind === 'markup' || kind === 'strip') p[kind] = isFinite(v) ? Math.max(0, v) : 0;
      else if (kind === 'date') p.date = t.value || WIRE_PRICE_DATE;
      else if (kind === 'wire') { if (t.value === '') delete p.wire[k]; else p.wire[k] = isFinite(v) ? v : 0; }
      else if (kind === 'mat') { if (t.value === '') delete p.mat[k]; else p.mat[k] = isFinite(v) ? Math.max(0, v) : 0; }
      else if (kind === 'comp') { if (t.value === '') delete p.comp[k]; else p.comp[k] = isFinite(v) ? Math.max(0, v) : 0; }
      else if (kind === 'contact') { if (t.value === '') delete p.contact[k]; else p.contact[k] = isFinite(v) ? Math.max(0, v) : 0; }
      projectDirty = true; scheduleAutosave();
    });
  })();

  /* ---------- PDF-пакет: A4 альбомная, титульный блок, выбор листов ---------- */
  var PDF_W = 1188, PDF_H = 840, PDF_M = 30;
  function exportOpts() {
    var root = canonicalProject();
    if (!root.exportOpts || typeof root.exportOpts !== 'object') root.exportOpts = {};
    var o = root.exportOpts;
    if (o.current == null) o.current = false;
    if (o.harness == null) o.harness = true;
    if (o.spec == null) o.spec = true;
    if (o.cutlist == null) o.cutlist = true;
    if (o.checklist == null) o.checklist = true;
    if (o.titleBlock == null) o.titleBlock = true;
    if (o.formboard == null) o.formboard = true;
    return o;
  }
  function pdfContentBox(hasTB) {
    var top = PDF_M + 36;
    var bottom = hasTB ? (PDF_H - PDF_M - 66 - 8) : (PDF_H - PDF_M - 6);
    return { x: PDF_M, y: top, w: PDF_W - 2 * PDF_M, h: bottom - top };
  }
  function pdfNum(v) { v = Number(v) || 0; return fmtN(v, Math.abs(v - Math.round(v)) > 0.005 ? 2 : 0); }
  function pdfTitleBlock(pageNo, pageCount, o) {
    var root = canonicalProject();
    var y = PDF_H - PDF_M - 66, h = 66, x = PDF_M, w = PDF_W - PDF_M * 2;
    var c1 = x + 470, c2 = c1 + 230, c3 = c2 + 120, c4 = c3 + 130;
    var s = '<g>';
    s += '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="#ffffff" stroke="#1a1f26" stroke-width="1.4"/>';
    s += '<line x1="' + c1 + '" y1="' + y + '" x2="' + c1 + '" y2="' + (y + h) + '" stroke="#1a1f26" stroke-width="1"/>';
    s += '<line x1="' + c2 + '" y1="' + y + '" x2="' + c2 + '" y2="' + (y + h) + '" stroke="#1a1f26" stroke-width="1"/>';
    s += '<line x1="' + c3 + '" y1="' + y + '" x2="' + c3 + '" y2="' + (y + h) + '" stroke="#1a1f26" stroke-width="1"/>';
    s += '<line x1="' + c4 + '" y1="' + y + '" x2="' + c4 + '" y2="' + (y + h) + '" stroke="#1a1f26" stroke-width="1"/>';
    s += '<line x1="' + c2 + '" y1="' + (y + h / 2) + '" x2="' + (x + w) + '" y2="' + (y + h / 2) + '" stroke="#1a1f26" stroke-width=".7"/>';
    s += '<text x="' + (x + 12) + '" y="' + (y + 17) + '" font-size="7.4" fill="#5a6570">ПРОЕКТ / ИЗДЕЛИЕ</text>';
    s += '<text x="' + (x + 12) + '" y="' + (y + 34) + '" font-size="13" font-weight="700" fill="#11161c">' + esc(root.title || 'Без названия') + (root.car ? ' · ' + esc(root.car) : '') + '</text>';
    s += '<text x="' + (x + 12) + '" y="' + (y + 49) + '" font-size="8.6" fill="#2a3138">' + esc(o.pageTitle || '') + '</text>';
    var stamp = new Date().toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    s += '<text x="' + (x + 12) + '" y="' + (y + 61) + '" font-size="7.2" fill="#7b8794">SportWire Studio v' + esc(APP_VERSION) + ' · сформировано ' + esc(stamp) + '</text>';
    s += '<text x="' + (c1 + 8) + '" y="' + (y + 13) + '" font-size="7.4" fill="#5a6570">ОБОЗНАЧЕНИЕ</text>';
    s += '<text x="' + (c1 + 8) + '" y="' + (y + 36) + '" font-size="10.5" font-weight="600" fill="#11161c">' + esc(root.code || projName()) + '</text>';
    s += '<text x="' + (c2 + 8) + '" y="' + (y + 13) + '" font-size="7.4" fill="#5a6570">ЛИСТ</text>';
    s += '<text x="' + (c2 + 8) + '" y="' + (y + 36) + '" font-size="13" font-weight="700" fill="#11161c">' + pageNo + ' / ' + pageCount + '</text>';
    s += '<text x="' + (c3 + 8) + '" y="' + (y + 13) + '" font-size="7.4" fill="#5a6570">ДАТА</text>';
    s += '<text x="' + (c3 + 8) + '" y="' + (y + 36) + '" font-size="9.5" fill="#11161c">' + esc(root.date || new Date().toLocaleDateString('ru-RU')) + '</text>';
    s += '<text x="' + (c4 + 8) + '" y="' + (y + 13) + '" font-size="7.4" fill="#5a6570">АВТОР</text>';
    s += '<text x="' + (c4 + 8) + '" y="' + (y + 36) + '" font-size="9.5" fill="#11161c">' + esc(root.author || '—') + '</text>';
    s += '<text x="' + (c1 + 8) + '" y="' + (y + 50) + '" font-size="7.4" fill="#5a6570">МАСШТАБ / ЗАПАС</text>';
    s += '<text x="' + (c1 + 8) + '" y="' + (y + 62) + '" font-size="8.4" fill="#11161c">' + String(root.scale == null ? 5 : root.scale).replace('.', ',') + ' мм/px · запас ' + fmtN(root.margin == null ? 15 : root.margin, 0) + ' %</text>';
    s += '<text x="' + (c2 + 8) + '" y="' + (y + 50) + '" font-size="7.4" fill="#5a6570">СТАДИЯ</text>';
    s += '<text x="' + (c2 + 8) + '" y="' + (y + 62) + '" font-size="8.4" fill="#11161c">' + esc(root.stage || 'Рабочая документация') + '</text>';
    s += '</g>';
    return s;
  }
  function pdfPage(o) {
    var root = canonicalProject();
    var s = '<svg class="pdf-sheet" xmlns="http://www.w3.org/2000/svg" width="' + PDF_W + '" height="' + PDF_H + '" viewBox="0 0 ' + PDF_W + ' ' + PDF_H + '">';
    s += '<style>.pdf-sheet text{font-family:"Segoe UI",Inter,Arial,sans-serif}</style>';
    s += '<rect width="' + PDF_W + '" height="' + PDF_H + '" fill="#ffffff"/>';
    s += '<rect x="' + (PDF_M - 12) + '" y="' + (PDF_M - 12) + '" width="' + (PDF_W - (PDF_M - 12) * 2) + '" height="' + (PDF_H - (PDF_M - 12) * 2) + '" fill="none" stroke="#1a1f26" stroke-width="1"/>';
    s += '<text x="' + PDF_M + '" y="' + (PDF_M + 15) + '" font-size="14" font-weight="700" fill="#11161c">' + esc(root.title || 'Без названия') + (root.car ? ' · ' + esc(root.car) : '') + '</text>';
    s += '<text x="' + (PDF_W - PDF_M) + '" y="' + (PDF_M + 15) + '" text-anchor="end" font-size="10" fill="#4a5560">' + esc(o.title || '') + '</text>';
    s += '<line x1="' + PDF_M + '" y1="' + (PDF_M + 25) + '" x2="' + (PDF_W - PDF_M) + '" y2="' + (PDF_M + 25) + '" stroke="#1a1f26" stroke-width=".8"/>';
    var box = pdfContentBox(o.titleBlock !== false);
    var content = o.embed
      ? svgEmbed(o.embed, box.x, box.y, box.w, box.h)
      : o.content || '';
    s += content;
    if (o.titleBlock !== false) s += pdfTitleBlock(o.pageNo || 1, o.pageCount || 1, o);
    s += '</svg>';
    return s;
  }
  function svgEmbed(inner, x, y, w, h) {
    /* вложенный SVG сохраняет классы корня (.print-svg / .h-print): без них не применяются print-стили и фон листа становится чёрным */
    var m = /<svg([^>]*)\bviewBox="([^"]+)"([^>]*)>([\s\S]*)<\/svg>\s*$/.exec(inner || '');
    if (!m) return '';
    var attrs = (m[1] || '') + ' ' + (m[3] || '');
    var cm = /class="([^"]*)"/.exec(attrs);
    var cls = cm ? cm[1] : 'print-svg';
    return '<svg class="' + cls + '" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" viewBox="' + m[2] + '" preserveAspectRatio="xMidYMid meet">' + m[4] + '</svg>';
  }
  /* таблица для PDF: cols [{t,w,a}], rows: массив массивов строк | {group:'...'} | {total:true,cells:[...]} | {note:'...'} */
  function pdfTable(x, y, cols, rows, rowH, headH) {
    rowH = rowH || 16; headH = headH || 18;
    var tw = 0; cols.forEach(function (c) { tw += c.w; });
    var cy = y, out = '';
    out += '<rect x="' + x + '" y="' + cy + '" width="' + tw + '" height="' + headH + '" fill="#e9eef3"/>';
    var hx = x;
    cols.forEach(function (c) {
      out += '<text x="' + (c.a === 'r' ? hx + c.w - 5 : hx + 4) + '" y="' + (cy + headH - 5) + '" text-anchor="' + (c.a === 'r' ? 'end' : 'start') + '" font-size="7.6" font-weight="700" fill="#20272e">' + esc(c.t) + '</text>';
      hx += c.w;
    });
    out += '<line x1="' + x + '" y1="' + (cy + headH) + '" x2="' + (x + tw) + '" y2="' + (cy + headH) + '" stroke="#1a1f26" stroke-width=".9"/>';
    cy += headH;
    rows.forEach(function (r) {
      if (r && r.note) {
        out += '<text x="' + (x + 4) + '" y="' + (cy + rowH - 5) + '" font-size="8" fill="#5a6570">' + esc(r.note) + '</text>';
        cy += rowH; return;
      }
      var isGroup = r && r.group, isTotal = r && r.total;
      if (isTotal) out += '<rect x="' + x + '" y="' + cy + '" width="' + tw + '" height="' + rowH + '" fill="#f2f5f8"/>';
      var rx = x;
      cols.forEach(function (c, ci) {
        var txt = isGroup ? (ci === 0 ? r.group : '') : (isTotal ? (r.cells[ci] == null ? '' : String(r.cells[ci])) : (r[ci] == null ? '' : String(r[ci])));
        var weight = (isGroup || isTotal) ? '700' : '400';
        var align = (c.a === 'r' && !isGroup) ? 'end' : 'start';
        var tx = align === 'end' ? rx + c.w - 5 : rx + 4;
        out += '<text x="' + tx + '" y="' + (cy + rowH - 5) + '" text-anchor="' + align + '" font-size="' + (isGroup ? 8.8 : 8.3) + '" font-weight="' + weight + '" fill="' + (isGroup ? '#11161c' : '#232b33') + '">' + esc(txt) + '</text>';
        rx += c.w;
      });
      cy += rowH;
      if (isGroup) out += '<line x1="' + x + '" y1="' + cy + '" x2="' + (x + tw) + '" y2="' + cy + '" stroke="#7d8b99" stroke-width=".6"/>';
    });
    out += '<line x1="' + x + '" y1="' + cy + '" x2="' + (x + tw) + '" y2="' + cy + '" stroke="#1a1f26" stroke-width=".8"/>';
    return { svg: out, h: cy - y, w: tw };
  }
  function pdfPaginate(cols, rows, hasTB, title, rowH, headH) {
    rowH = rowH || 16; headH = headH || 18;
    var box = pdfContentBox(hasTB);
    var perPage = Math.max(6, Math.floor((box.h - headH - 12) / rowH));
    var pages = [];
    for (var i = 0; i < rows.length; i += perPage) {
      var chunk = rows.slice(i, i + perPage);
      var tb = pdfTable(box.x, box.y, cols, chunk, rowH, headH);
      var ttl = title + (rows.length > perPage ? ' · ' + (pages.length + 1) + ' из ' + Math.ceil(rows.length / perPage) : '');
      pages.push({ title: ttl, content: tb.svg });
    }
    return pages;
  }
  function buildSpecPdfPages(hasTB) {
    var bom = buildBom();
    var cols = [{ t: '№', w: 34, a: 'l' }, { t: 'Наименование', w: 650, a: 'l' }, { t: 'Кол-во', w: 120, a: 'r' }, { t: 'Цена, ₽', w: 140, a: 'r' }, { t: 'Сумма, ₽', w: 184, a: 'r' }];
    var rows = [], n = 0;
    if (bom.comps.length) {
      rows.push({ group: 'Комплектующие и контакты' });
      bom.comps.forEach(function (it) {
        n++;
        rows.push([String(n), it.name + ' — корпус / устройство', it.count + ' шт', it.unit ? fmtN(it.unit, 2) : '—', fmtN(it.count * it.unit, 0)]);
        if (it.isConn && it.contacts) {
          n++;
          rows.push([String(n), 'Контакты · ' + it.name + ' (по числу занятых пинов)', it.contacts + ' шт', it.cunit ? fmtN(it.cunit, 2) : '—', fmtN(it.contacts * it.cunit, 0)]);
        }
      });
    }
    if (bom.wires.length) {
      rows.push({ group: 'Провод ПВАМ (медь, ПВХ)' });
      bom.wires.forEach(function (g) {
        n++;
        rows.push([String(n), 'Провод ' + gaugeLabel(g.gauge) + ' · ' + g.colorName, fmtN(g.meters, 2) + ' м', fmtN(g.price, 2), fmtN(g.cost, 0)]);
      });
    }
    if (bom.mats.length) {
      rows.push({ group: 'Материалы жгутов' });
      bom.mats.forEach(function (m) {
        n++;
        rows.push([String(n), m.name, fmtN(m.meters, 2) + ' м', fmtN(m.price, 2), fmtN(m.cost, 0)]);
      });
    }
    rows.push({ total: true, cells: ['', 'Итого комплектующие и контакты', '', '', fmtN(bom.compsTotal, 0)] });
    rows.push({ total: true, cells: ['', 'Итого провод (по фактическому метражу)', '', '', fmtN(bom.wiresTotal, 0)] });
    rows.push({ total: true, cells: ['', 'Итого материалы жгутов', '', '', fmtN(bom.matsTotal, 0)] });
    if (bom.markupPct) rows.push({ total: true, cells: ['', 'Наценка ' + fmtN(bom.markupPct, 0) + ' %', '', '', fmtN(bom.markup, 0)] });
    rows.push({ total: true, cells: ['', 'ВСЕГО, ₽', '', '', fmtN(bom.total, 0)] });
    rows.push({ note: 'Провод с учётом мин. заказа (' + fmtN(bom.minOrder, 0) + ' м на позицию): ' + fmtN(bom.wiresPurchase, 0) + ' ₽. Длины — с запасом ' + fmtN(project.margin == null ? 15 : project.margin, 0) + ' %; прайс от ' + esc(pricing().date) + '.' });
    return pdfPaginate(cols, rows, hasTB, 'Спецификация');
  }
  function buildCutlistPdfPages(hasTB) {
    var cl = buildCutList();
    if (!cl.rows.length) return [];
    var cols = [{ t: '№', w: 34, a: 'l' }, { t: 'Метка', w: 90, a: 'l' }, { t: 'Откуда', w: 270, a: 'l' }, { t: 'Куда', w: 270, a: 'l' }, { t: 'мм²', w: 92, a: 'r' }, { t: 'Цвет', w: 172, a: 'l' }, { t: 'Длина, м', w: 100, a: 'r' }, { t: 'Зачистка, мм', w: 100, a: 'r' }];
    var rows = cl.rows.map(function (r) { return [String(r.n), r.label, r.from, r.to, String(r.gauge).replace('.', ','), r.colorName, fmtN(r.len, 2), r.stripA || r.stripB ? r.stripA + ' / ' + r.stripB : '—']; });
    rows.push({ total: true, cells: ['', 'Итого', '', '', '', '', fmtN(cl.totalM, 2), ''] });
    cl.gauges.forEach(function (g) { rows.push({ note: gaugeLabel(g.gauge) + ': ' + g.count + ' шт · ' + fmtN(g.meters, 2) + ' м' }); });
    rows.push({ note: 'Длины — с запасом ' + fmtN(project.margin == null ? 15 : project.margin, 0) + ' %; зачистка — ' + fmtN(cl.strip, 0) + ' мм на сторону (только у концов в контактах).' });
    return pdfPaginate(cols, rows, hasTB, 'Лист нарезки проводов');
  }
  function buildProductionPages(opts) {
    opts = opts || exportOpts();
    var hasTB = opts.titleBlock !== false;
    var list = [];
    var curName = state.viewMode === 'principal' ? 'Принципиальная схема' : state.viewMode === 'harness' ? 'Жгуты — раскладка' : 'Схема соединений';
    if (opts.current && hasExportContent()) list.push({ title: curName, embed: buildCurrentSVG() });
    if (opts.harness && (project.components.length || hNodes().length)) list.push({ title: 'Жгуты — раскладка и ведомость', embed: buildHarnessSVG() });
    if (opts.spec) buildSpecPdfPages(hasTB).forEach(function (p) { list.push(p); });
    if (opts.cutlist && project.wires.length) buildCutlistPdfPages(hasTB).forEach(function (p) { list.push(p); });
    if (opts.checklist && (project.wires.length || harnessStats().list.length)) buildChecklistPdfPages(hasTB).forEach(function (p) { list.push(p); });
    /* форма жгута 1:1 — отдельные листы A4 280×190 мм (1 мм = 1 мм на печати) */
    var fbOn = !!opts.formboard && formboardLayout().bundles.length > 0;
    var fbCount = fbOn ? formboardLayout().tiles.length : 0;
    var total = list.length + fbCount;
    var out = list.map(function (p, i) {
      return pdfPage({ title: p.title, pageTitle: p.title, content: p.content, embed: p.embed, pageNo: i + 1, pageCount: total, titleBlock: hasTB });
    });
    if (fbOn) buildFormboardPages(list.length, total).forEach(function (svg) { out.push(svg); });
    return out;
  }
  function exportProblem(key) {
    if (key === 'current') return !hasExportContent();
    if (key === 'harness') return !(project.components.length || hNodes().length);
    if (key === 'spec') return !(project.components.length || project.wires.length || harnessStats().list.length);
    if (key === 'cutlist') return !project.wires.length;
    if (key === 'formboard') return !harnessStats().list.length;
    if (key === 'checklist') return !(project.wires.length || harnessStats().list.length);
    return false;
  }
  function openExportModal() {
    var dlg = document.getElementById('exportModal');
    if (!dlg) return;
    renderExportModal();
    dlg.hidden = false;
  }
  function closeExportModal() {
    var dlg = document.getElementById('exportModal');
    if (dlg) dlg.hidden = true;
  }
  function renderExportModal() {
    var body = document.getElementById('exBody');
    if (!body) return;
    var o = exportOpts();
    var items = [
      { k: 'current', label: 'Текущий вид', hint: 'Как на экране: ' + (state.viewMode === 'harness' ? 'жгуты' : state.viewMode === 'principal' ? 'принципиальная схема' : 'схема соединений') + ', со всеми таблицами листа.' },
      { k: 'harness', label: 'Лист «Жгуты»', hint: 'Раскладка жгутов, ведомость жгутов и материалы.' },
      { k: 'spec', label: 'Спецификация (BOM)', hint: 'Комплектующие, контакты, провод, материалы жгутов; итоги с наценкой.' },
      { k: 'cutlist', label: 'Лист нарезки проводов', hint: 'Каждый провод: откуда, куда, сечение, цвет, длина, зачистка; сводка по сечениям.' },
      { k: 'checklist', label: 'Чек-лист сборки', hint: 'Этапы: нарезка → зачистка → обжим → вставка → сборка жгутов → прозвонка; отметки «сделано» и прогресс.' },
      { k: 'formboard', label: 'Форма жгута 1:1 (A4, по панелям)', hint: 'Настоящий масштаб 1:1: реальные длины и диаметры жгутов, скругления изгибов; по листу на панель A1, A2… с полосой подвала.' }
    ];
    var html = '<div class="ex-list">';
    items.forEach(function (it) {
      var dis = exportProblem(it.k);
      html += '<label class="ex-opt' + (dis ? ' disabled' : '') + '"><input type="checkbox" data-ex="' + it.k + '"' + (o[it.k] && !dis ? ' checked' : '') + (dis ? ' disabled' : '') + '><span><b>' + it.label + '</b><i>' + it.hint + (dis ? ' — нет данных в проекте.' : '') + '</i></span></label>';
    });
    html += '</div>';
    html += '<label class="chk-row" style="margin-top:10px"><input type="checkbox" data-ex="titleBlock"' + (o.titleBlock !== false ? ' checked' : '') + '><span><b>Титульный блок на листах</b><i>Рамка, обозначение, лист / листов, дата, автор, масштаб.</i></span></label>';
    html += '<p class="pal-hint" id="exHint" style="margin-top:10px"></p>';
    body.innerHTML = html;
    body.querySelectorAll('[data-ex]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var o2 = exportOpts(); o2[cb.getAttribute('data-ex')] = !!cb.checked;
        projectDirty = true; scheduleAutosave();
        updateExportHint();
      });
    });
    updateExportHint();
  }
  function updateExportHint() {
    var hint = document.getElementById('exHint');
    if (!hint) return;
    var n = 0;
    var fbN = 0;
    var sh = fbSheet();
    try { var pages = buildProductionPages(exportOpts()); n = pages.length; fbN = pages.filter(function (p) { return p.indexOf('class="pdf-sheet fb-sheet"') >= 0; }).length; } catch (e) { n = 0; }
    var mixedFb = fbN > 0 && fbN < n;
    var warn = (mixedFb && sh.id !== 'a4') ? ' Внимание: форма 1:1 в формате ' + sh.name + ' выводится отдельным PDF — оставьте только «Форма жгута 1:1».' : '';
    hint.textContent = n ? ('Листов в документе: ' + n + (fbN ? ' (из них форма 1:1 по панелям: ' + fbN + ')' : '') + '. Основные листы — A4 альбомная (297 × 210 мм); листы формы — ' + sh.name + ', печатать 100 % без масштабирования.' + warn) : 'Не выбрано ни одного листа — отметьте хотя бы один пункт.';
  }
  function setPrintSheet(pages) {
    var sheet = $('#printSheet');
    sheet.innerHTML = pages.map(function (p) {
      var fb = p.indexOf('class="pdf-sheet fb-sheet"') >= 0;
      return '<div class="pdf-page' + (fb ? ' fb-page' : '') + '">' + p + '</div>';
    }).join('');
  }
  /* @page под формат листа формы: A4-пакет печатается с полями 8 мм, листы формы 1:1 — без полей и в своём формате */
  function setPrintPageSize(mm) {
    var st = document.getElementById('fbPageStyle');
    if (!st) { st = document.createElement('style'); st.id = 'fbPageStyle'; document.head.appendChild(st); }
    st.textContent = mm ? ('@page{size:' + mm.w + 'mm ' + mm.h + 'mm;margin:0}') : '@page{size:A4 landscape;margin:8mm}';
  }
  function exportProductionPdf() {
    var pages;
    try { pages = buildProductionPages(exportOpts()); } catch (e) { toast('Не удалось собрать документацию: ' + e.message, 'err'); return; }
    if (!pages.length) { toast('Не выбрано ни одного листа', 'err'); return; }
    var fbCount = pages.filter(function (p) { return p.indexOf('class="pdf-sheet fb-sheet"') >= 0; }).length;
    var fbOnly = fbCount > 0 && fbCount === pages.length;
    var sh = fbSheet();
    if (fbCount && !fbOnly && sh.id !== 'a4') { toast('Форма 1:1 в формате ' + sh.name + ' выводится отдельным PDF: отметьте только «Форма жгута 1:1»', 'err'); return; }
    setPrintPageSize(fbOnly ? { w: sh.w, h: sh.h } : null);
    setPrintSheet(pages);
    closeExportModal();
    if (!HOST.available) { setTimeout(function () { window.print(); }, 250); return; }
    var payload = { name: currentExportName('.pdf') };
    if (fbOnly) { payload.pageWmm = sh.w; payload.pageHmm = sh.h; }
    HOST.call('pdf', payload).then(function (p) {
      if (p) toast('PDF: ' + basename(p) + ' · листов: ' + pages.length, 'ok');
    }).catch(function (e) { if (e.message !== 'Отменено') toast(e.message, 'err'); });
  }
  function printProduction() {
    var pages;
    try { pages = buildProductionPages(exportOpts()); } catch (e) { toast('Не удалось собрать документацию: ' + e.message, 'err'); return; }
    if (!pages.length) { toast('Не выбрано ни одного листа', 'err'); return; }
    var fbCount = pages.filter(function (p) { return p.indexOf('class="pdf-sheet fb-sheet"') >= 0; }).length;
    var fbOnly = fbCount > 0 && fbCount === pages.length;
    var sh = fbSheet();
    if (fbCount && !fbOnly && sh.id !== 'a4') { toast('Форма 1:1 в формате ' + sh.name + ' печатается отдельно: отметьте только «Форма жгута 1:1»', 'err'); return; }
    setPrintPageSize(fbOnly ? { w: sh.w, h: sh.h } : null);
    setPrintSheet(pages);
    closeExportModal();
    if (HOST.available) HOST.call('print', {}).catch(function (e) { if (e.message !== 'Отменено') toast(e.message, 'err'); });
    else setTimeout(function () { window.print(); }, 250);
  }
  (function bindExportUi() {
    var dlg = document.getElementById('exportModal');
    if (!dlg) return;
    dlg.addEventListener('click', function (e) {
      if (e.target === dlg || (e.target.closest && e.target.closest('#exClose,#exCancel'))) closeExportModal();
      if (e.target.closest && e.target.closest('#exPdf')) exportProductionPdf();
      if (e.target.closest && e.target.closest('#exPrint')) printProduction();
      if (e.target.closest && e.target.closest('#exHtml')) { closeExportModal(); exportShareHtml(); }
    });
  })();

  /* ---------- импорт списка проводов: CSV / TSV / XLSX ---------- */
  var WLIST_EN_COLORS = { red: 'красный', black: 'черный', white: 'белый', blue: 'синий', green: 'зеленый', yellow: 'желтый', brown: 'коричневый', grey: 'серый', gray: 'серый', orange: 'оранжевый', pink: 'розовый', violet: 'фиолетовый', purple: 'фиолетовый' };
  var wlistPlan = null;
  function normalizeColorName(s) {
    var t = String(s || '').replace(/ё/g, 'е').toLowerCase().trim();
    if (!t) return '';
    t = t.replace(/[\s_]+/g, '-').replace(/[–—]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    if (WLIST_EN_COLORS[t]) return WLIST_EN_COLORS[t];
    for (var i = 0; i < WIRE_COLOR_NAMES.length; i++) {
      var n = WIRE_COLOR_NAMES[i].replace(/ё/g, 'е');
      if (n === t) return WIRE_COLOR_NAMES[i];
    }
    if (t === 'серый' || t === 'серый-') return 'серый';
    return '';
  }
  function csvParseText(text) {
    text = String(text || '').replace(/^\uFEFF/, '');
    var lines = text.split(/\r?\n/), firstLine = '';
    for (var li = 0; li < lines.length; li++) { if (lines[li].trim()) { firstLine = lines[li]; break; } }
    var delim = ';';
    var cnt = { ';': (firstLine.match(/;/g) || []).length, '\t': (firstLine.match(/\t/g) || []).length, ',': (firstLine.match(/,/g) || []).length };
    if (cnt['\t'] > cnt[';'] && cnt['\t'] >= cnt[',']) delim = '\t';
    else if (cnt[','] > cnt[';'] && cnt['\t'] === 0) delim = ',';
    else if (cnt[';'] === 0 && cnt['\t'] === 0) delim = ',';
    var rows = [], row = [], cell = '', inQ = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (inQ) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; }
        else cell += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else if (ch === '\r') { /* skip */ }
      else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
  }
  function decodeWListBuffer(buf) {
    var u8 = new Uint8Array(buf);
    var txt = '';
    try { txt = new TextDecoder('utf-8', { fatal: false }).decode(u8); } catch (e) { txt = ''; }
    if (txt.indexOf('\uFFFD') >= 0) { try { txt = new TextDecoder('windows-1251').decode(u8); } catch (e2) { } }
    return txt;
  }
  /* --- минимальный читатель XLSX: ZIP central directory + DecompressionStream('deflate-raw') + regex XML --- */
  function xlU16(b, o) { return b[o] | (b[o + 1] << 8); }
  function xlU32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
  async function inflateRawBytes(u8) {
    if (typeof DecompressionStream === 'undefined') throw new Error('Этот браузер не умеет читать XLSX — сохраните лист как CSV');
    var ds = new DecompressionStream('deflate-raw');
    var stream = new Blob([u8]).stream().pipeThrough(ds);
    var ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }
  async function xlsxUnzip(buf) {
    var b = new Uint8Array(buf), n = b.length, eocd = -1;
    for (var i = n - 22; i >= Math.max(0, n - 66000); i--) { if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 0x05 && b[i + 3] === 0x06) { eocd = i; break; } }
    if (eocd < 0) throw new Error('Файл не похож на XLSX');
    var count = xlU16(b, eocd + 10), cdOff = xlU32(b, eocd + 16);
    var p = cdOff, entries = {};
    for (var k = 0; k < count; k++) {
      if (p + 46 > n || xlU32(b, p) !== 0x02014b50) break;
      var method = xlU16(b, p + 10), csize = xlU32(b, p + 20), nameLen = xlU16(b, p + 28), extraLen = xlU16(b, p + 30), commentLen = xlU16(b, p + 32), lho = xlU32(b, p + 42);
      var name = '';
      for (var q = 0; q < nameLen; q++) name += String.fromCharCode(b[p + 46 + q]);
      entries[name] = { method: method, csize: csize, lho: lho };
      p += 46 + nameLen + extraLen + commentLen;
    }
    return { bytes: b, entries: entries };
  }
  async function xlsxEntryText(zip, name) {
    var e = zip.entries[name];
    if (!e) return null;
    var b = zip.bytes, p = e.lho;
    if (xlU32(b, p) !== 0x04034b50) return null;
    var nameLen = xlU16(b, p + 26), extraLen = xlU16(b, p + 28);
    var start = p + 30 + nameLen + extraLen;
    var data = b.subarray(start, start + e.csize);
    var out = e.method === 0 ? data : await inflateRawBytes(data);
    return new TextDecoder('utf-8').decode(out);
  }
  function xmlUnesc(s) {
    return String(s).replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(+d); })
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  }
  function xlColIndex(ref) {
    var m = /^([A-Z]+)/.exec(String(ref || '').toUpperCase());
    if (!m) return 0;
    var s = m[1], n = 0;
    for (var i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
    return n - 1;
  }
  function xlTextOf(xml) {
    var ts = String(xml || '').match(/<t[^>]*>([\s\S]*?)<\/t>/g) || [];
    return xmlUnesc(ts.map(function (t) { return t.replace(/^<t[^>]*>/, '').replace(/<\/t>$/, ''); }).join(''));
  }
  async function xlsxRows(buf) {
    var zip = await xlsxUnzip(buf);
    var names = Object.keys(zip.entries), sheetName = null;
    for (var i = 0; i < names.length; i++) if (/^xl\/worksheets\/sheet1\.xml$/i.test(names[i])) sheetName = names[i];
    if (!sheetName) for (var j = 0; j < names.length; j++) if (/^xl\/worksheets\/[^/]+\.xml$/i.test(names[j])) { sheetName = names[j]; break; }
    if (!sheetName) throw new Error('В XLSX не найден лист');
    var shared = [];
    var ssXml = await xlsxEntryText(zip, 'xl/sharedStrings.xml');
    if (ssXml) {
      var sis = ssXml.match(/<si>[\s\S]*?<\/si>|<si\/>/g) || [];
      shared = sis.map(function (si) { return xlTextOf(si); });
    }
    var xml = await xlsxEntryText(zip, sheetName);
    var rows = [], rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g, rm;
    while ((rm = rowRe.exec(xml))) {
      var row = [], cy = rm[1], cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, cm;
      while ((cm = cellRe.exec(cy))) {
        var attrs = cm[1] || '', inner = cm[2] || '';
        var refM = /\br="([A-Z]+\d+)"/.exec(attrs), ci = refM ? xlColIndex(refM[1]) : row.length;
        var tm = /\bt="([^"]+)"/.exec(attrs), type = tm ? tm[1] : '';
        var v = '';
        if (type === 'inlineStr') v = xlTextOf(inner);
        else {
          var vm = /<v>([\s\S]*?)<\/v>/.exec(inner), raw = vm ? vm[1] : '';
          if (type === 's') v = shared[parseInt(raw, 10)] || '';
          else if (type === 'b') v = raw === '1' ? 'TRUE' : 'FALSE';
          else v = xmlUnesc(raw);
        }
        while (row.length < ci) row.push('');
        row[ci] = v;
      }
      if (row.length) rows.push(row);
    }
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
  }
  /* --- колонки и план импорта --- */
  function wlistColumnMap(headerRow) {
    var map = {};
    (headerRow || []).forEach(function (h, i) {
      var x = String(h || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
      if (!x) return;
      if (map.label == null && /^(метк|маркир|label|номер пров|№ пров|wire|обознач|name|имя)/.test(x)) map.label = i;
      else if (map.fromPin == null && /(пин|контакт|pin|cavity|полост).*(от|from|источ|начал|source)/.test(x)) map.fromPin = i;
      else if (map.toPin == null && /(пин|контакт|pin|cavity|полост).*(до|to|назнач|конец|dest|target|прием|приём)/.test(x)) map.toPin = i;
      else if (map.from == null && /^(от|откуда|from|источник|начало|source)/.test(x)) map.from = i;
      else if (map.to == null && /^(до|куда|to|назначение|назнач|конец|dest|target)/.test(x)) map.to = i;
      else if (map.gauge == null && /(сечен|gauge|mm2|мм2|мм²|section|awg)/.test(x)) map.gauge = i;
      else if (map.color == null && /(цвет|color|colour)/.test(x)) map.color = i;
      else if (map.length == null && /(длин|length)/.test(x)) map.length = i;
    });
    return map;
  }
  function parseEndpointLabel(s) {
    var t = String(s || '').trim();
    if (!t) return null;
    var m = /^(.*?)[:.\/]\s*([^:.\/]+)$/.exec(t);
    if (m) return { ref: m[1].trim(), pin: m[2].trim() };
    return null;
  }
  function buildImportPlan(rows) {
    rows = rows || [];
    if (!rows.length) return { error: 'Файл пуст' };
    var hi = -1, map = null, best = 0;
    for (var i = 0; i < Math.min(rows.length, 12); i++) {
      var m = wlistColumnMap(rows[i]);
      var score = (m.gauge != null ? 1 : 0) + (m.color != null ? 1 : 0) + ((m.from != null || m.fromPin != null) ? 1 : 0) + ((m.to != null || m.toPin != null) ? 1 : 0);
      if (score > best) { best = score; hi = i; map = m; }
    }
    if (!map || best < 3 || map.gauge == null || map.color == null || (map.from == null && map.fromPin == null) || (map.to == null && map.toPin == null)) {
      return { error: 'Не найдена строка заголовков. Нужны колонки: «От» (или «Откуда» + «Пин от»), «До» / «Куда», «Сечение», «Цвет». Подойдёт и CSV, выгруженный из SportWire.' };
    }
    var plan = { rows: [], good: 0, skipped: 0, reasons: [], newComps: {}, headerIndex: hi, columns: map, totalRows: 0 };
    var byRef = {};
    project.components.forEach(function (c) { var r = String(c.ref || '').trim(); if (r) byRef[r] = c; });
    for (var ri = hi + 1; ri < rows.length; ri++) {
      var row = rows[ri];
      var get = function (idx) { return idx == null ? '' : String(row[idx] == null ? '' : row[idx]).replace(/\u00a0/g, ' ').trim(); };
      var fRef, fPin, tRef, tPin;
      if (map.fromPin != null) { fRef = get(map.from); fPin = get(map.fromPin); }
      else { var pe = parseEndpointLabel(get(map.from)); if (pe) { fRef = pe.ref; fPin = pe.pin; } else { fRef = get(map.from); fPin = ''; } }
      if (map.toPin != null) { tRef = get(map.to); tPin = get(map.toPin); }
      else { var pe2 = parseEndpointLabel(get(map.to)); if (pe2) { tRef = pe2.ref; tPin = pe2.pin; } else { tRef = get(map.to); tPin = ''; } }
      if (!fRef && !tRef) continue;
      plan.totalRows++;
      var reason = '';
      if (!fRef || !tRef) reason = 'не указан один из концов провода';
      else if (!fPin || !tPin) reason = 'не указан пин (нужен формат «X1:3» или колонки «Пин от» / «Пин до»)';
      var gTxt = get(map.gauge);
      var gaugeVal = parseFloat(gTxt.replace(',', '.').replace(/[^\d.]/g, ''));
      var knownGauge = isFinite(gaugeVal) && (GAUGES.indexOf(gaugeVal) >= 0 || WIRE_SECTIONS.some(function (s) { return Math.abs(s.mm2 - gaugeVal) < 0.0001; }));
      if (!reason && !knownGauge) reason = 'сечение «' + gTxt + '» не из списка (' + GAUGES.join(', ') + ' мм²)';
      var colorTxt = normalizeColorName(get(map.color)), wc = colorTxt ? wireColorByName(colorTxt) : null;
      if (!reason && !wc) reason = 'цвет «' + get(map.color) + '» не распознан';
      if (!reason) {
        var ce = byRef[fRef];
        if (ce && !findPin(ce, fPin)) reason = 'у компонента ' + fRef + ' нет контакта ' + fPin;
      }
      if (!reason) {
        var ce2 = byRef[tRef];
        if (ce2 && !findPin(ce2, tPin)) reason = 'у компонента ' + tRef + ' нет контакта ' + tPin;
      }
      if (!reason && fRef === tRef && fPin === tPin) reason = 'оба конца в одном контакте';
      if (reason) {
        plan.skipped++; if (plan.reasons.length < 10) plan.reasons.push('строка ' + (ri + 1) + ': ' + reason);
        plan.rows.push({ rowNo: ri + 1, error: reason }); continue;
      }
      plan.rows.push({ rowNo: ri + 1, label: get(map.label), fromRef: fRef, fromPin: fPin, toRef: tRef, toPin: tPin, gauge: gaugeVal, colorName: colorTxt, color: wc.c1, color2: wc.c2 || null, ok: true });
      plan.good++;
      [[fRef, fPin], [tRef, tPin]].forEach(function (pr) {
        if (byRef[pr[0]]) return;
        if (!plan.newComps[pr[0]]) plan.newComps[pr[0]] = {};
        plan.newComps[pr[0]][pr[1]] = true;
      });
    }
    if (!plan.good && !plan.skipped) return { error: 'В файле нет строк с данными после заголовка.' };
    return plan;
  }
  function applyImportPlan(plan) {
    if (!plan || !plan.good) return;
    pushHistory();
    var created = 0;
    var newRefs = Object.keys(plan.newComps);
    var maxY = 40;
    project.components.forEach(function (c) { var y = (c.y || 0) + (compH(c) || 40); if (y > maxY) maxY = y; });
    var baseY = snap(maxY + 80), idx0 = 0;
    newRefs.forEach(function (ref) {
      var pins = Object.keys(plan.newComps[ref]);
      var nums = pins.map(function (p) { return /^\d+$/.test(p) ? parseInt(p, 10) : NaN; });
      var allNum = nums.every(function (n) { return isFinite(n); });
      var recPins;
      if (allNum) { nums.sort(function (a, b) { return a - b; }); recPins = nums.map(function (n) { return { id: String(n), name: '' }; }); }
      else recPins = pins.map(function (p) { return { id: p, name: '' }; });
      var n = recPins.length;
      var cols = Math.min(8, Math.max(1, Math.ceil(Math.sqrt(n * 1.6))));
      var rows = Math.ceil(n / cols);
      var typeId = 'imp_' + ref.toLowerCase().replace(/[^a-z0-9а-яё]+/gi, '_').replace(/^_+|_+$/g, '').slice(0, 24) + '_' + n;
      if (!LIB[typeId]) {
        var pm = /^([A-Za-zА-Яа-я]+)/.exec(ref);
        defineCustomType({ id: typeId, name: 'Импорт: ' + ref, prefix: pm ? pm[1].toUpperCase() : 'X', cat: 'Пользовательские', pins: recPins, rows: rows, cols: cols, view: 'front' });
      }
      var cx = 60 + (idx0 % 4) * 280, cy = baseY + Math.floor(idx0 / 4) * 160;
      idx0++;
      var c = { id: uid('c'), type: typeId, x: snap(cx), y: snap(cy), rot: 0, name: ref, ref: ref, notes: 'Создан при импорте списка проводов' };
      project.components.push(c);
      ensureHarness();
      project.harness.pos[c.id] = { x: snap(c.x + compW(c) / 2), y: snap(c.y + compH(c) / 2) };
      created++;
    });
    if (created) { try { saveCustomTypes(); } catch (e) { } }
    var refToComp = {};
    project.components.forEach(function (c) { var r = String(c.ref || '').trim(); if (r) refToComp[r] = c; });
    var added = 0, skipped = 0;
    plan.rows.forEach(function (r) {
      if (!r.ok) return;
      var ca = refToComp[r.fromRef], cb = refToComp[r.toRef];
      if (!ca || !cb || !findPin(ca, r.fromPin) || !findPin(cb, r.toPin)) { skipped++; return; }
      if (ca.id === cb.id && r.fromPin === r.toPin) { skipped++; return; }
      var dup = project.wires.some(function (w) {
        return (w.a.c === ca.id && w.a.p === r.fromPin && w.b.c === cb.id && w.b.p === r.toPin) ||
          (w.a.c === cb.id && w.a.p === r.toPin && w.b.c === ca.id && w.b.p === r.fromPin);
      });
      if (dup) { skipped++; return; }
      var nw = { id: uid('w'), a: { c: ca.id, p: r.fromPin }, b: { c: cb.id, p: r.toPin }, color: r.color, color2: r.color2, colorName: r.colorName, gauge: r.gauge, label: r.label || nextWireLabel(), offset: 0, markers: cloneWireMarkers(state.wireMarkers) };
      assignAutoWireOffset(nw);
      project.wires.push(nw);
      added++;
    });
    projectDirty = true; scheduleAutosave();
    state.sel = {};
    try { renderAll(); renderStatus(); } catch (e) { }
    toast('Импорт: проводов ' + added + (skipped ? ' · пропущено ' + skipped : '') + (created ? ' · создано разъёмов ' + created : ''), 'ok');
  }
  function openImportModal(plan, fileName) {
    var dlg = document.getElementById('importModal');
    if (!dlg) return;
    var body = document.getElementById('impBody');
    var ok = plan.rows.filter(function (r) { return r.ok; });
    var html = '<div class="kv"><span class="k">Файл</span><span class="v">' + esc(fileName || '') + '</span></div>' +
      '<div class="kv"><span class="k">Строк с данными</span><span class="v">' + plan.totalRows + '</span></div>' +
      '<div class="kv"><span class="k">К импорту проводов</span><span class="v">' + plan.good + '</span></div>' +
      (plan.skipped ? '<div class="kv"><span class="k">Пропущено</span><span class="v">' + plan.skipped + '</span></div>' : '') +
      '<div class="kv"><span class="k">Новых разъёмов</span><span class="v">' + Object.keys(plan.newComps).length + '</span></div>';
    if (plan.reasons.length) html += '<div class="imp-errs"><b>Причины пропуска:</b><br>' + plan.reasons.map(esc).join('<br>') + '</div>';
    if (ok.length) {
      html += '<table class="spec-table"><tr><th>№</th><th>Метка</th><th>От</th><th>До</th><th>мм²</th><th>Цвет</th></tr>';
      ok.slice(0, 12).forEach(function (r) { html += '<tr><td>' + r.rowNo + '</td><td>' + esc(r.label || '—') + '</td><td>' + esc(r.fromRef + ':' + r.fromPin) + '</td><td>' + esc(r.toRef + ':' + r.toPin) + '</td><td>' + gaugeLabel(r.gauge) + '</td><td>' + esc(r.colorName) + '</td></tr>'; });
      html += '</table>' + (ok.length > 12 ? '<div class="spec-note">…и ещё ' + (ok.length - 12) + ' строк</div>' : '');
    }
    if (Object.keys(plan.newComps).length) html += '<div class="spec-note">Недостающие разъёмы будут созданы как пользовательские компоненты с нужными контактами: ' + esc(Object.keys(plan.newComps).join(', ')) + '.</div>';
    html += '<div class="spec-note">Провода добавляются к текущему проекту; существующие провода с теми же концами пропускаются.</div>';
    body.innerHTML = html;
    var go = document.getElementById('impGo');
    if (go) { go.disabled = !plan.good; go.textContent = 'Импортировать ' + plan.good + ' пров.'; }
    var ttl = document.getElementById('impTitle');
    if (ttl) ttl.textContent = plan.good ? 'Импорт списка проводов — предпросмотр' : 'Импорт списка проводов — ничего не будет добавлено';
    wlistPlan = plan;
    dlg.hidden = false;
  }
  function closeImportModal() {
    var dlg = document.getElementById('importModal');
    if (dlg) dlg.hidden = true;
    wlistPlan = null;
  }
  function startImportPick() {
    var inp = document.getElementById('wlistInput');
    if (!inp) return;
    inp.value = '';
    inp.click();
  }
  (function bindImportUi() {
    var inp = document.getElementById('wlistInput');
    if (inp) inp.addEventListener('change', function () {
      var f = inp.files && inp.files[0];
      if (!f) return;
      var name = f.name || 'файл';
      var isXlsx = /\.xlsx$/i.test(name);
      var rd = new FileReader();
      rd.onload = function () {
        var buf = rd.result;
        var p = isXlsx ? xlsxRows(buf).then(function (rows) { return buildImportPlan(rows); }) : Promise.resolve(buildImportPlan(csvParseText(decodeWListBuffer(buf))));
        p.then(function (plan) {
          if (plan && plan.error) {
            toast(plan.error, 'err');
            openImportModal({ error: plan.error, rows: [], reasons: [plan.error], newComps: {}, good: 0, skipped: 0, totalRows: 0 }, name);
            return;
          }
          openImportModal(plan, name);
        }).catch(function (e) {
          toast('Не удалось прочитать файл: ' + (e && e.message ? e.message : e), 'err');
        });
      };
      rd.readAsArrayBuffer(f);
    });
    var dlg = document.getElementById('importModal');
    if (!dlg) return;
    dlg.addEventListener('click', function (e) {
      if (e.target === dlg || (e.target.closest && e.target.closest('#impClose,#impCancel'))) { closeImportModal(); return; }
      if (e.target.closest && e.target.closest('#impGo')) { var pl = wlistPlan; closeImportModal(); applyImportPlan(pl); }
    });
  })();

  /* =====================================================================
     Этап 2 «Форма жгута»: сечение и подбор покрытия по диаметру пучка,
     форма жгута 1:1 (formboard, панели A4), добавка на посадку контакта
     и вход в бэкшелл.
     ===================================================================== */

  /* ---------- подбор покрытия по диаметру пучка ---------- */
  var HMAT_FIT = {
    'hs-21': { kind: 'shrink', ratio: 2, sizes: [3, 4, 6, 8, 10, 12, 16, 20, 25, 32, 40] },
    'hs-31-glue': { kind: 'shrink', ratio: 3, sizes: [4.8, 6.4, 9.5, 12.7, 19.1, 25.4] },
    'hs-41-glue': { kind: 'shrink', ratio: 4, sizes: [6, 8, 12, 16, 24, 32] },
    'corr-pvc': { kind: 'tube', sizes: [8, 10, 12, 16, 20, 25, 32, 40, 50] },
    'corr-pp': { kind: 'tube', sizes: [8, 10, 12, 16, 20, 25, 32, 40, 50] },
    'corr-pa': { kind: 'tube', sizes: [8, 10, 12, 16, 20, 25, 32, 40] },
    'corr-slit': { kind: 'tube', sizes: [8, 10, 12, 16, 20, 25, 32, 40, 50] },
    'cobra': { kind: 'wrap', min: 4, max: 30 }
  };
  function hMatFitList() { return ['corr-pvc', 'corr-pp', 'corr-pa', 'corr-slit', 'cobra', 'hs-21', 'hs-31-glue', 'hs-41-glue']; }
  function hMatFit(matId, d) {
    var def = HMAT_FIT[matId];
    if (!def) return { status: 'na', ok: false, size: null, short: '—', text: 'нет данных о типоразмерах' };
    if (!(d > 0)) return { status: 'na', ok: false, size: null, short: '—', text: 'в жгуте нет проводов — диаметр не определён' };
    var i, s;
    if (def.kind === 'wrap') {
      if (d > def.max + 1e-9) return { status: 'big', ok: false, size: null, short: 'не подходит', text: 'пучок Ø' + fmtN(d, 1) + ' мм больше максимума ' + def.max + ' мм' };
      if (d < def.min - 1e-9) return { status: 'small', ok: true, size: null, short: 'свободно', text: 'пучок Ø' + fmtN(d, 1) + ' мм меньше ' + def.min + ' мм — обмотка будет свободной' };
      return { status: 'ok', ok: true, size: null, short: def.min + '–' + def.max + ' мм', text: 'подходит для пучка Ø' + fmtN(d, 1) + ' мм (' + def.min + '–' + def.max + ' мм)' };
    }
    if (def.kind === 'tube') {
      var pick = null;
      for (i = 0; i < def.sizes.length; i++) { if (def.sizes[i] >= d - 1e-9) { pick = def.sizes[i]; break; } }
      if (pick == null) return { status: 'big', ok: false, size: null, short: 'не подходит', text: 'пучок Ø' + fmtN(d, 1) + ' мм больше максимального Ø' + def.sizes[def.sizes.length - 1] + ' мм' };
      if (pick > d * 1.6 + 1) return { status: 'loose', ok: true, size: pick, short: 'Ø' + pick + ' свободно', text: 'Ø' + pick + ' мм — свободно для пучка Ø' + fmtN(d, 1) + ' мм' };
      return { status: 'ok', ok: true, size: pick, short: 'Ø' + pick + ' мм', text: 'Ø' + pick + ' мм — подходит для пучка Ø' + fmtN(d, 1) + ' мм' };
    }
    /* термоусадка: до усадки размер >= пучка, после полной усадки — не больше пучка */
    var best = null;
    for (i = 0; i < def.sizes.length; i++) {
      s = def.sizes[i];
      if (s >= d - 1e-9 && d >= s / def.ratio - 1e-9) { best = s; break; }
    }
    if (best != null) return { status: 'ok', ok: true, size: best, short: 'Ø' + String(best).replace('.', ',') + ' мм', text: 'Ø' + String(best).replace('.', ',') + ' мм — подходит для пучка Ø' + fmtN(d, 1) + ' мм (после усадки до ' + fmtN(best / def.ratio, 1) + ' мм)' };
    var smallest = def.sizes[0], largest = def.sizes[def.sizes.length - 1];
    if (d > largest + 1e-9) return { status: 'big', ok: false, size: null, short: 'не подходит', text: 'пучок Ø' + fmtN(d, 1) + ' мм больше максимального Ø' + String(largest).replace('.', ',') + ' мм' };
    var up = null;
    for (i = 0; i < def.sizes.length; i++) if (def.sizes[i] >= d - 1e-9) { up = def.sizes[i]; break; }
    if (up != null) return { status: 'loose', ok: false, size: up, short: 'не обожмёт', text: 'Ø' + String(up).replace('.', ',') + ' мм не обожмёт пучок Ø' + fmtN(d, 1) + ' мм: после усадки будет ' + fmtN(up / def.ratio, 1) + ' мм, нужен размер не больше Ø' + fmtN(d * def.ratio, 1) + ' мм' };
    return { status: 'small', ok: false, size: null, short: 'слишком тонко', text: 'пучок Ø' + fmtN(d, 1) + ' мм меньше минимального Ø' + String(smallest).replace('.', ',') + ' мм — берите меньший типоразмер или другой материал' };
  }
  function bundlePackOuterD(bundle, bd) {
    if (!bundle || !bundle.wires || !bundle.wires.length) return 0;
    var p = braidPackWires(bundle.wires, bd ? bd.pitch : 50, bd ? bd.alternate : true);
    return p.outerD || 0;
  }
  function hMatFitBest(d) {
    var order = hMatFitList();
    for (var i = 0; i < order.length; i++) {
      var f = hMatFit(order[i], d);
      if (f.ok && f.status === 'ok') return { id: order[i], name: hMatById(order[i]) ? hMatById(order[i]).name : order[i], fit: f };
    }
    return null;
  }

  /* ---------- добавка на посадку контакта / бэкшелл ---------- */
  function wireEndExtraMm() { return (Number(project.contactDepth) || 0) + (Number(project.backshell) || 0); }
  function wireEndsExtraM(w) {
    var per = wireEndExtraMm();
    if (!(per > 0) || !w) return 0;
    var n = 0;
    if (w.a && w.a.c) n++;
    if (w.b && w.b.c) n++;
    return per * n / 1000;
  }

  /* ---------- форма жгута 1:1 ---------- */
  /* листы формы 1:1: поле + нижняя полоса подвала 20 мм */
  var FB_SHEETS = { a4: { name: 'A4 · 280 × 190 мм', w: 280, h: 190, title: 20 }, a3: { name: 'A3 · 400 × 270 мм', w: 400, h: 270, title: 20 }, a2: { name: 'A2 · 560 × 380 мм', w: 560, h: 380, title: 20 } };
  /* на экране 1 мм = 3,78 px (96 dpi): при масштабе 100 % форма жгута на мониторе имеет реальный размер */
  var FB_PX = 96 / 25.4;
  function fbSheet() {
    var id = (formboardCfg().sheet || 'a4');
    var s = FB_SHEETS[id] || FB_SHEETS.a4;
    return { id: FB_SHEETS[id] ? id : 'a4', name: s.name, w: s.w, h: s.h, title: s.title, tile: s.h - s.title };
  }
  var FB_FONT = 'Segoe UI,Inter,Arial,sans-serif';
  function formboardCfg() {
    var h = ensureHarness();
    if (!h.formboard || typeof h.formboard !== 'object') h.formboard = {};
    var f = h.formboard;
    if (typeof f.on !== 'boolean') f.on = false;
    var r = parseFloat(f.radius);
    f.radius = (isFinite(r) && r >= 0) ? Math.min(200, r) : 0;
    if (!FB_SHEETS[f.sheet]) f.sheet = 'a4';
    return f;
  }
  function setFormboardOption(name, val, soft) {
    var f = formboardCfg();
    if (name === 'on') f.on = !!val;
    else if (name === 'radius') { var r = parseFloat(val); f.radius = isFinite(r) && r >= 0 ? Math.min(200, r) : 0; }
    else if (name === 'sheet') { f.sheet = FB_SHEETS[val] ? val : 'a4'; }
    projectDirty = true; scheduleAutosave();
    if (soft) { if (f.on) renderCanvas(); renderStatus(); return; }
    state.sel = {};
    renderAll();
    /* при переключении формы и обратно перекадрируем: координаты формы (мм) и канвы (px) различаются */
    if (name === 'on' || name === 'sheet') setTimeout(fitView, 40);
  }
  function fbPanelLabel(col, row) {
    var s = '', c = col;
    do { s = String.fromCharCode(65 + (c % 26)) + s; c = Math.floor(c / 26) - 1; } while (c >= 0);
    return s + (row + 1);
  }
  function fbRoundPath(pts, r) {
    if (!pts || pts.length < 2) return '';
    function f(v) { return Math.round(v * 10) / 10; }
    var d = 'M' + f(pts[0].x) + ' ' + f(pts[0].y);
    for (var i = 1; i < pts.length - 1; i++) {
      var p0 = pts[i - 1], p1 = pts[i], p2 = pts[i + 1];
      var v1x = p0.x - p1.x, v1y = p0.y - p1.y, v2x = p2.x - p1.x, v2y = p2.y - p1.y;
      var l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
      if (l1 < 1e-6 || l2 < 1e-6) { d += ' L' + f(p1.x) + ' ' + f(p1.y); continue; }
      var rr = Math.min(r, l1 / 2, l2 / 2);
      var ax = p1.x + v1x / l1 * rr, ay = p1.y + v1y / l1 * rr;
      var bx = p1.x + v2x / l2 * rr, by = p1.y + v2y / l2 * rr;
      d += ' L' + f(ax) + ' ' + f(ay) + ' Q' + f(p1.x) + ' ' + f(p1.y) + ' ' + f(bx) + ' ' + f(by);
    }
    var last = pts[pts.length - 1];
    d += ' L' + f(last.x) + ' ' + f(last.y);
    return d;
  }
  function fbMidPoint(pts) {
    var tot = 0, i;
    for (i = 0; i < pts.length - 1; i++) tot += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    var half = tot / 2, acc = 0;
    for (i = 0; i < pts.length - 1; i++) {
      var L = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
      if (acc + L >= half && L > 0) {
        var t = (half - acc) / L;
        return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * t, y: pts[i].y + (pts[i + 1].y - pts[i].y) * t, ang: Math.atan2(pts[i + 1].y - pts[i].y, pts[i + 1].x - pts[i].x) };
      }
      acc += L;
    }
    return { x: pts[0].x, y: pts[0].y, ang: 0 };
  }
  var _fbCache = { key: '', data: null };
  function fbKey() { var fc = formboardCfg(); return braidCacheKey() + '|fb|' + fc.radius + '|' + fc.sheet + '|' + (project.contactDepth || 0) + '|' + (project.backshell || 0); }
  /* Раскладка формы: каждая логическая цепочка строится от уже поставленного конца
     по направлениям из редактора, но с реальными длинами (мм). 1 единица = 1 мм. */
  function formboardLayout() {
    var key = fbKey();
    if (_fbCache.data && _fbCache.key === key) return _fbCache.data;
    var hs = harnessStats(), bd = harnessBraidData(), bcfg = braidCfg();
    var scale = project.scale == null ? 5 : project.scale;
    var out = { bundles: [], pos: {}, anchors: [], tiles: [], warnings: [], bbox: { x: 0, y: 0, w: 0, h: 0 }, cols: 1, rows: 1 };
    var items = [];
    hs.list.forEach(function (st, idx) {
      var poly = (st.poly && st.poly.length >= 2) ? st.poly.slice() : null;
      if (!poly) {
        var na = hNodeById(st.endA), nb = hNodeById(st.endB);
        poly = (na && nb) ? [{ id: st.endA, x: na.x, y: na.y }, { id: st.endB, x: nb.x, y: nb.y }] : null;
      }
      if (!poly) return;
      var pts = poly.map(function (p) { return { id: p.id, x: p.x * scale, y: p.y * scale }; });
      var realMm = Math.max(0, (st.length || 0) * 1000);
      var geo = 0, lens = [];
      for (var i = 0; i < pts.length - 1; i++) { var l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y); lens.push(l); geo += l; }
      var scaled = lens.map(function (l) { return geo > 0.01 ? realMm * (l / geo) : (lens.length ? realMm / lens.length : 0); });
      var pack = braidPackWires(st.wires, bcfg.pitch, bcfg.alternate);
      items.push({ id: st.id, idx: idx, st: st, endA: st.endA, endB: st.endB, pts: pts, scaled: scaled, realMm: realMm, outerD: pack.outerD || 0, mat: st.mat || '', label: 'Ж' + (idx + 1) });
    });
    if (!items.length) { _fbCache.key = key; _fbCache.data = out; return out; }
    var pos = {}, placed = {}, adj = {};
    items.forEach(function (it) { (adj[it.endA] = adj[it.endA] || []).push(it); (adj[it.endB] = adj[it.endB] || []).push(it); });
    var startIt = items[0], startEnd = 'A';
    for (var si = 0; si < items.length; si++) {
      var nA = hNodeById(items[si].endA), nB = hNodeById(items[si].endB);
      if (nA && nA.type === 'comp') { startIt = items[si]; startEnd = 'A'; break; }
      if (nB && nB.type === 'comp') { startIt = items[si]; startEnd = 'B'; break; }
    }
    var rootId = startEnd === 'A' ? startIt.endA : startIt.endB;
    pos[rootId] = { x: 0, y: 0 }; placed[rootId] = true;
    var queue = [rootId], chains = {}, laid = {};
    while (queue.length) {
      var nid = queue.shift();
      var list = adj[nid] || [];
      for (var k = 0; k < list.length; k++) {
        var it = list[k];
        if (laid[it.id]) continue;
        laid[it.id] = true;
        var fromA = (it.endA === nid);
        var otherId = fromA ? it.endB : it.endA;
        var pts = fromA ? it.pts : it.pts.slice().reverse();
        var lens = fromA ? it.scaled : it.scaled.slice().reverse();
        var cur = pos[nid];
        var chain = [{ id: nid, x: cur.x, y: cur.y }];
        if (pos[otherId]) {
          /* контур замкнут: изломы кладём по прямой между уже поставленными концами */
          var tgt = pos[otherId];
          var dx0 = tgt.x - cur.x, dy0 = tgt.y - cur.y, L0 = Math.hypot(dx0, dy0) || 1;
          var acc = 0;
          for (var i2 = 0; i2 < lens.length - 1; i2++) {
            acc += lens[i2];
            var frac = Math.min(1, acc / (it.realMm || L0));
            var bp = { x: cur.x + dx0 * frac, y: cur.y + dy0 * frac };
            pos[pts[i2 + 1].id] = bp;
            chain.push({ id: pts[i2 + 1].id, x: bp.x, y: bp.y });
          }
          chain.push({ id: otherId, x: tgt.x, y: tgt.y });
        } else {
          for (var i = 0; i < lens.length; i++) {
            var dx = pts[i + 1].x - pts[i].x, dy = pts[i + 1].y - pts[i].y;
            var L = Math.hypot(dx, dy);
            if (L < 1e-6) { dx = 1; dy = 0; L = 1; }
            var nx = cur.x + dx / L * lens[i], ny = cur.y + dy / L * lens[i];
            cur = { x: nx, y: ny };
            pos[pts[i + 1].id] = cur;
            chain.push({ id: pts[i + 1].id, x: nx, y: ny });
          }
          if (!placed[otherId]) { placed[otherId] = true; queue.push(otherId); }
        }
        chains[it.id] = chain;
      }
    }
    /* компоненты, не входящие в жгуты — на своих местах относительно корня */
    var rootNode = hNodeById(rootId);
    var rootOrig = rootNode ? { x: rootNode.x * scale, y: rootNode.y * scale } : { x: 0, y: 0 };
    hNodes().forEach(function (n) { if (!pos[n.id]) pos[n.id] = { x: n.x * scale - rootOrig.x, y: n.y * scale - rootOrig.y }; });

    var bbox = { x: Infinity, y: Infinity, x2: -Infinity, y2: -Infinity };
    function grow(x, y, m) { m = m || 0; if (x - m < bbox.x) bbox.x = x - m; if (y - m < bbox.y) bbox.y = y - m; if (x + m > bbox.x2) bbox.x2 = x + m; if (y + m > bbox.y2) bbox.y2 = y + m; }
    out.bundles = items.map(function (it) {
      var chain = chains[it.id] || it.pts.map(function (p) { return { id: p.id, x: pos[p.id].x, y: pos[p.id].y }; });
      chain.forEach(function (p) { grow(p.x, p.y, Math.max(2, it.outerD / 2)); });
      var m = it.mat ? hMatById(it.mat) : null;
      return { id: it.id, label: it.label, pts: chain, realMm: it.realMm, outerD: it.outerD, mat: it.mat, matName: m ? hMatShortName(m) : '', manual: !!(it.st && it.st.lengthManual) };
    });
    out.anchors = hNodes().map(function (n) {
      var p = pos[n.id]; if (!p) return null;
      var isComp = n.type === 'comp';
      if (isComp) grow(p.x, p.y, 24); else grow(p.x, p.y, 6);
      return { id: n.id, type: n.type, x: p.x, y: p.y, comp: isComp ? n.comp : null, kind: n.kind || null };
    }).filter(Boolean);

    var shiftX = 8 - bbox.x, shiftY = 8 - bbox.y;
    out.bundles.forEach(function (b) { b.pts.forEach(function (p) { p.x += shiftX; p.y += shiftY; }); });
    out.anchors.forEach(function (a) { a.x += shiftX; a.y += shiftY; });
    out.pos = {};
    out.anchors.forEach(function (a) { out.pos[a.id] = { x: a.x, y: a.y }; });
    bbox = { x: 8, y: 8, x2: bbox.x2 + shiftX, y2: bbox.y2 + shiftY };
    out.bbox = { x: bbox.x, y: bbox.y, w: bbox.x2 - bbox.x, h: bbox.y2 - bbox.y };
    var sh = fbSheet();
    var cols = Math.max(1, Math.ceil((bbox.x2 + 8) / sh.w));
    var rows = Math.max(1, Math.ceil((bbox.y2 + 8) / sh.tile));
    out.cols = cols; out.rows = rows; out.tiles = [];
    for (var rr = 0; rr < rows; rr++) for (var cc = 0; cc < cols; cc++) out.tiles.push({ col: cc, row: rr, x: cc * sh.w, y: rr * sh.tile, label: fbPanelLabel(cc, rr) });
    out.sheet = sh.id;
    _fbCache.key = key; _fbCache.data = out;
    return out;
  }
  function fbBBox() {
    var fb = formboardLayout();
    return fb.bundles.length ? { x: fb.bbox.x * FB_PX, y: fb.bbox.y * FB_PX, w: fb.bbox.w * FB_PX, h: fb.bbox.h * FB_PX } : null;
  }
  function fbContentSvg(fb) {
    var f = formboardCfg();
    var s = '';
    fb.bundles.forEach(function (b) {
      var pts = b.pts;
      var rad = f.radius > 0 ? f.radius : Math.max(6, Math.min(30, (b.outerD || 3) * 2.2));
      var w = Math.max(2.4, b.outerD || 0);
      var d = fbRoundPath(pts, rad);
      s += '<path d="' + d + '" fill="none" stroke="#27323e" stroke-width="' + Math.round(w * 10) / 10 + '" stroke-linecap="round" stroke-linejoin="round"/>';
      s += '<path d="' + d + '" fill="none" stroke="#9fb2c4" stroke-width="0.35" stroke-dasharray="2 2" opacity=".85"/>';
      var m = fbMidPoint(pts);
      var nx = -Math.sin(m.ang), ny = Math.cos(m.ang);
      if (ny > 0) { nx = -nx; ny = -ny; }
      var off = w / 2 + 4.4;
      var lx = m.x + nx * off, ly = m.y + ny * off;
      var txt = b.label + ' · ' + fmtN(b.realMm / 1000, 2) + ' м · Ø' + fmtN(b.outerD, 1) + (b.matName ? ' · ' + b.matName : '');
      s += '<text x="' + Math.round(lx * 10) / 10 + '" y="' + Math.round(ly * 10) / 10 + '" text-anchor="middle" font-size="3.6" font-family="' + FB_FONT + '" fill="#11161c" stroke="#ffffff" stroke-width="1.6" paint-order="stroke" font-weight="600">' + esc(txt) + '</text>';
    });
    fb.anchors.forEach(function (a) {
      if (a.type === 'comp') {
        var c = a.comp, w = 46, h = 28;
        s += '<g><rect x="' + (a.x - w / 2) + '" y="' + (a.y - h / 2) + '" width="' + w + '" height="' + h + '" rx="4" fill="#ffffff" stroke="#1a1f26" stroke-width="0.8"/>' +
          '<text x="' + a.x + '" y="' + (a.y - 1.5) + '" text-anchor="middle" font-size="5.4" font-weight="700" font-family="' + FB_FONT + '" fill="#11161c">' + esc(c.ref || '—') + '</text>' +
          '<text x="' + a.x + '" y="' + (a.y + 5.6) + '" text-anchor="middle" font-size="3.2" font-family="' + FB_FONT + '" fill="#4a5560">' + esc(shortName(c.name || (LIB[c.type] && LIB[c.type].name) || '', 20)) + '</text></g>';
      } else {
        var nd = hNodeById(a.id);
        var legs = nd ? hPointLegs(nd).length : 0;
        var isBranch = legs >= 3;
        s += '<circle cx="' + a.x + '" cy="' + a.y + '" r="' + (isBranch ? 4.6 : 3.4) + '" fill="#ffffff" stroke="#1a1f26" stroke-width="0.8"/>';
        if (isBranch) s += '<text x="' + (a.x + 6) + '" y="' + (a.y - 4) + '" font-size="3.6" font-weight="700" font-family="' + FB_FONT + '" fill="#11161c" stroke="#ffffff" stroke-width="1.4" paint-order="stroke">' + esc(hBranchLabel({ id: a.id })) + '</text>';
        else if (a.kind === 'butt') s += '<text x="' + (a.x + 6) + '" y="' + (a.y - 4) + '" font-size="3.2" font-family="' + FB_FONT + '" fill="#4a5560" stroke="#ffffff" stroke-width="1.2" paint-order="stroke">сросток</text>';
      }
    });
    return s;
  }
  function renderFormboard() {
    var fb = formboardLayout();
    if (!fb.bundles.length) {
      layerWires().innerHTML = '';
      layerComps().innerHTML = '<text x="0" y="0" fill="#8ea0b6" font-size="14" font-family="' + FB_FONT + '">Жгуты не созданы — включите «Жгуты», соедините узлы, затем вернитесь к форме жгута.</text>';
      layerOverlay().innerHTML = '';
      refreshTransform();
      renderStatus();
      return;
    }
    var tiles = '';
    var shC = fbSheet();
    fb.tiles.forEach(function (t) {
      tiles += '<rect x="' + t.x + '" y="' + t.y + '" width="' + shC.w + '" height="' + shC.tile + '" fill="#f8fafc" stroke="#8fa2b5" stroke-width="0.6"/>';
      tiles += '<text x="' + (t.x + 5) + '" y="' + (t.y + 9) + '" font-size="5" font-weight="700" font-family="' + FB_FONT + '" fill="#5b6b7c">' + t.label + '</text>';
      tiles += '<text x="' + (t.x + 15) + '" y="' + (t.y + 9) + '" font-size="3" font-family="' + FB_FONT + '" fill="#8a99a8">форма жгута 1:1</text>';
    });
    layerWires().innerHTML = '<g transform="scale(' + FB_PX + ')">' + tiles + fbContentSvg(fb) + '</g>';
    layerComps().innerHTML = '';
    layerOverlay().innerHTML = '';
    refreshTransform();
    renderStatus();
  }
  function buildFormboardPages(baseIdx, total) {
    var fb = formboardLayout();
    if (!fb.bundles.length) return [];
    baseIdx = baseIdx || 0; total = total || fb.tiles.length;
    var root = canonicalProject();
    var sh = fbSheet();
    var out = [];
    fb.tiles.forEach(function (t, i) {
      var clip = 'fbclip' + i;
      var s = '<svg class="pdf-sheet fb-sheet" data-sheet="' + sh.id + '" xmlns="http://www.w3.org/2000/svg" width="' + sh.w + 'mm" height="' + sh.h + 'mm" viewBox="0 0 ' + sh.w + ' ' + sh.h + '">';
      s += '<defs><clipPath id="' + clip + '"><rect x="0" y="0" width="' + sh.w + '" height="' + sh.tile + '"/></clipPath></defs>';
      s += '<rect width="' + sh.w + '" height="' + sh.h + '" fill="#ffffff"/>';
      s += '<g clip-path="url(#' + clip + ')"><g transform="translate(' + (-t.x) + ',' + (-t.y) + ')">' + fbContentSvg(fb) + '</g></g>';
      s += '<rect x="0" y="0" width="' + sh.w + '" height="' + sh.tile + '" fill="none" stroke="#1a1f26" stroke-width="0.4"/>';
      var y0 = sh.tile;
      s += '<line x1="0" y1="' + y0 + '" x2="' + sh.w + '" y2="' + y0 + '" stroke="#1a1f26" stroke-width="0.5"/>';
      s += '<text x="3" y="' + (y0 + 8) + '" font-size="4.6" font-weight="700" font-family="' + FB_FONT + '" fill="#11161c">' + esc(root.title || 'Без названия') + (root.car ? ' · ' + esc(root.car) : '') + '</text>';
      s += '<text x="3" y="' + (y0 + 14) + '" font-size="3.2" font-family="' + FB_FONT + '" fill="#4a5560">Форма жгута 1:1 · панель ' + t.label + ' · лист ' + (baseIdx + i + 1) + ' / ' + total + ' · SportWire Studio v' + esc(APP_VERSION) + '</text>';
      s += '<text x="' + (sh.w - 3) + '" y="' + (y0 + 8) + '" text-anchor="end" font-size="4.6" font-weight="700" font-family="' + FB_FONT + '" fill="#11161c">' + t.label + '</text>';
      s += '<text x="' + (sh.w - 3) + '" y="' + (y0 + 14) + '" text-anchor="end" font-size="3.2" font-family="' + FB_FONT + '" fill="#4a5560">' + esc(root.date || new Date().toLocaleDateString('ru-RU')) + (root.author ? ' · ' + esc(root.author) : '') + ' · масштаб 1:1</text>';
      s += '</svg>';
      out.push(s);
    });
    return out;
  }
  function formboardSummaryHtml(fb) {
    var f = formboardCfg();
    var sh = fbSheet();
    var tiles = fb.tiles.map(function (t) { return t.label; }).join(', ');
    return '<div class="kv"><span class="k">Панелей ' + sh.name.split(' ')[0] + ' (1:1)</span><span class="v">' + fb.tiles.length + (fb.tiles.length ? ' · ' + tiles : '') + '</span></div>' +
      '<div class="kv"><span class="k">Габарит формы</span><span class="v">' + fmtN(fb.bbox.w, 0) + ' × ' + fmtN(fb.bbox.h, 0) + ' мм</span></div>' +
      '<div class="kv"><span class="k">Радиус изгиба</span><span class="v">' + (f.radius > 0 ? fmtN(f.radius, 0) + ' мм' : 'авто (2,2 Ø)') + '</span></div>' +
      '<div class="pal-hint">Форма строится по реальным длинам жгутов (ручным или по геометрии) и диаметрам пучков; 1 мм формы = 1 мм на печати. Лист ' + sh.name + ': поле ' + sh.w + ' × ' + sh.tile + ' мм + полоса подвала. Панели стыкуются по меткам.</div>';
  }

  /* =====================================================================
     Этап 3 «Паритет по совместной работе»: ревизии-снапшоты, чек-лист сборки,
     HTML-отчёт (read-only), каталог разъёмов/контактов, MCP-инструменты.
     ===================================================================== */

  /* ---------- ревизии проекта (локальные снапшоты) ---------- */
  var REVS_KEY = 'sportwire.revisions.v1';
  var REV_MAX = 40;
  function revsProjectKey() {
    if (currentProjectId) return 'p:' + currentProjectId;
    return 't:' + ((project.title || '').trim().toLowerCase() || 'draft');
  }
  function loadAllRevisions() {
    try {
      var raw = localStorage.getItem(REVS_KEY);
      var o = raw ? JSON.parse(raw) : {};
      return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
    } catch (e) { return {}; }
  }
  function saveAllRevisions(all) {
    try { localStorage.setItem(REVS_KEY, JSON.stringify(all)); return true; } catch (e) { return false; }
  }
  function projectRevisions() {
    var all = loadAllRevisions();
    var list = all[revsProjectKey()];
    return Array.isArray(list) ? list : [];
  }
  function revStatsOf(obj) {
    obj = obj || {};
    var h = obj.harness || {};
    return {
      comps: (obj.components || []).length,
      wires: (obj.wires || []).length,
      segs: (h.segments || []).length,
      nodes: (h.nodes || []).length
    };
  }
  function createRevision(name, note) {
    var all = loadAllRevisions(), key = revsProjectKey();
    var list = Array.isArray(all[key]) ? all[key] : [];
    var data;
    try { data = serialize(); } catch (e) { data = JSON.stringify(canonicalProject()); }
    var obj;
    try { obj = JSON.parse(data); } catch (e) { obj = {}; }
    var at = new Date().toISOString();
    var defName = 'Ревизия ' + (list.length + 1) + ' · ' + new Date().toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    var rec = { id: uid('rv'), name: (String(name || '').trim() || defName), note: String(note || '').trim(), at: at, data: data, stats: revStatsOf(obj) };
    list.unshift(rec);
    if (list.length > REV_MAX) list = list.slice(0, REV_MAX);
    all[key] = list;
    if (!saveAllRevisions(all)) { toast('Не удалось сохранить ревизию: недостаточно места в хранилище', 'err'); return null; }
    return rec;
  }
  function deleteRevision(id) {
    var all = loadAllRevisions(), key = revsProjectKey();
    var list = Array.isArray(all[key]) ? all[key] : [];
    var n = list.length;
    list = list.filter(function (r) { return r.id !== id; });
    all[key] = list; saveAllRevisions(all);
    return list.length !== n;
  }
  function restoreRevision(id) {
    var rec = projectRevisions().filter(function (r) { return r.id === id; })[0];
    if (!rec) { toast('Ревизия не найдена', 'err'); return false; }
    var obj;
    try { obj = JSON.parse(rec.data); } catch (e) { toast('Ревизия повреждена', 'err'); return false; }
    try {
      createRevision('Авто перед откатом', 'Снимок состояния перед восстановлением «' + rec.name + '»');
      applyLoaded(obj, { projectId: currentProjectId });
      projectDirty = true; scheduleAutosave();
      state.revDiff = null; state.revDel = null; state.revRestore = null;
      setRightTab('revs'); openRightPanel('revs');
      renderAll(); renderStatus();
      toast('Восстановлена ревизия «' + rec.name + '»', 'ok');
      return true;
    } catch (e) { toast('Не удалось восстановить ревизию', 'err'); return false; }
  }
  function revDiffLines(a, b) {
    var out = [];
    function mapOf(arr) { var m = {}; (arr || []).forEach(function (x) { if (x && x.id) m[x.id] = x; }); return m; }
    var refs = {};
    (a.components || []).forEach(function (c) { refs[c.id] = c.ref || c.name || c.id; });
    (b.components || []).forEach(function (c) { if (!refs[c.id]) refs[c.id] = c.ref || c.name || c.id; });
    function epTxt(ep) { return ep ? ((ep.c ? (refs[ep.c] || ep.c) : (ep.w || '?')) + ':' + (ep.p || '')) : '?'; }
    function wTxt(w) { return w.label || w.id; }
    function typeName(t) { return (LIB[t] && LIB[t].name) || t; }
    var ca = mapOf(a.components), cb = mapOf(b.components);
    var i, id;
    for (id in cb) if (!ca[id]) out.push({ k: 'add', t: '+ Компонент ' + (cb[id].ref || cb[id].name) + ' (' + typeName(cb[id].type) + ')' });
    for (id in ca) if (!cb[id]) out.push({ k: 'del', t: '− Компонент ' + (ca[id].ref || ca[id].name) + ' (' + typeName(ca[id].type) + ')' });
    for (id in ca) if (cb[id] && (ca[id].ref !== cb[id].ref || ca[id].name !== cb[id].name || ca[id].type !== cb[id].type || (ca[id].rot || 0) !== (cb[id].rot || 0))) out.push({ k: 'chg', t: '~ Компонент ' + (ca[id].ref || ca[id].name) + ' изменён' });
    var wa = mapOf(a.wires), wb = mapOf(b.wires);
    function wKey(w) { return [w.label || '', epTxt(w.a), epTxt(w.b), w.gauge, w.colorName || ''].join('|'); }
    for (id in wb) if (!wa[id]) out.push({ k: 'add', t: '+ Провод ' + wTxt(wb[id]) + ': ' + epTxt(wb[id].a) + ' → ' + epTxt(wb[id].b) });
    for (id in wa) if (!wb[id]) out.push({ k: 'del', t: '− Провод ' + wTxt(wa[id]) + ': ' + epTxt(wa[id].a) + ' → ' + epTxt(wa[id].b) });
    for (id in wa) if (wb[id] && wKey(wa[id]) !== wKey(wb[id])) out.push({ k: 'chg', t: '~ Провод ' + wTxt(wb[id]) + ' изменён' });
    var sa = mapOf((a.harness || {}).segments), sb = mapOf((b.harness || {}).segments);
    for (id in sb) if (!sa[id]) out.push({ k: 'add', t: '+ Участок жгута добавлен' });
    for (id in sa) if (!sb[id]) out.push({ k: 'del', t: '− Участок жгута удалён' });
    for (id in sa) if (sb[id]) {
      if ((sa[id].lenM || 0) !== (sb[id].lenM || 0)) out.push({ k: 'chg', t: '~ Длина жгута: ' + (sa[id].lenM ? fmtN(sa[id].lenM, 2) + ' м' : 'авто') + ' → ' + (sb[id].lenM ? fmtN(sb[id].lenM, 2) + ' м' : 'авто') });
      else if ((sa[id].mat || '') !== (sb[id].mat || '')) out.push({ k: 'chg', t: '~ Материал жгута изменён' });
    }
    if (JSON.stringify(a.pricing || {}) !== JSON.stringify(b.pricing || {})) out.push({ k: 'chg', t: '~ Цены и наценка изменены' });
    if ((a.title || '') !== (b.title || '')) out.push({ k: 'chg', t: '~ Название: «' + (a.title || '') + '» → «' + (b.title || '') + '»' });
    if ((a.car || '') !== (b.car || '')) out.push({ k: 'chg', t: '~ Автомобиль: «' + (a.car || '') + '» → «' + (b.car || '') + '»' });
    if ((a.author || '') !== (b.author || '')) out.push({ k: 'chg', t: '~ Автор изменён' });
    return out;
  }
  function revDiffHtml(id) {
    var rec = projectRevisions().filter(function (r) { return r.id === id; })[0];
    if (!rec) return '';
    var a, b;
    try { a = JSON.parse(rec.data); } catch (e) { return '<div class="rev-diff empty">Ревизия повреждена</div>'; }
    try { b = JSON.parse(serialize()); } catch (e) { b = canonicalProject(); }
    var lines = revDiffLines(a, b);
    if (!lines.length) return '<div class="rev-diff empty">Изменений нет — ревизия совпадает с текущим проектом.</div>';
    var more = 0;
    if (lines.length > 40) { more = lines.length - 40; lines = lines.slice(0, 40); }
    return '<div class="rev-diff">' + lines.map(function (l) { return '<div class="' + l.k + '">' + esc(l.t) + '</div>'; }).join('') + (more ? '<div class="chg">…ещё изменений: ' + more + '</div>' : '') + '</div>';
  }
  function renderRevisions() {
    var el = $('#inspector');
    var list = projectRevisions();
    var cur = canonicalProject();
    var st = revStatsOf(cur);
    var html = '';
    html += section('Ревизии проекта',
      '<div class="rev-new">' +
        '<input class="input" id="revName" placeholder="Название ревизии (необязательно)" maxlength="80" spellcheck="false">' +
        '<input class="input" id="revNote" placeholder="Комментарий (необязательно)" maxlength="200" spellcheck="false">' +
        '<button class="btn primary wide" type="button" data-act="revCreate">+ Создать ревизию</button>' +
      '</div>' +
      '<div class="pal-hint">Снимок проекта хранится локально (до ' + REV_MAX + ' ревизий на проект) — офлайн, без сервера. Сравните с текущим состоянием или откатитесь; перед откатом автоматически создаётся снимок «Авто перед откатом».</div>') +
      section('Текущее состояние', kv('Компонентов', st.comps) + kv('Проводов', st.wires) + kv('Участков жгута', st.segs));
    if (!list.length) {
      html += '<div class="spec-empty">Ревизий пока нет. Создайте снимок кнопкой выше — например, перед крупной правкой схемы.</div>';
    } else {
      html += '<div class="rev-list">';
      list.forEach(function (r) {
        var rs = r.stats || revStatsOf({});
        var open = state.revDiff === r.id;
        html += '<div class="rev-row' + (open ? ' open' : '') + '">' +
          '<div class="rev-head"><div class="rev-title"><div class="rev-name">' + esc(r.name) + '</div>' +
          '<div class="rev-meta">' + esc(fmtProjectDate(r.at)) + ' · ' + rs.comps + ' комп. · ' + rs.wires + ' пров. · ' + rs.segs + ' уч.' + (r.note ? ' · ' + esc(r.note) : '') + '</div></div></div>' +
          '<div class="rev-actions">' +
            '<button class="btn ghost" type="button" data-act="revDiff" data-rev="' + esc(r.id) + '">' + (open ? 'Скрыть' : 'Сравнить') + '</button>' +
            '<button class="btn ghost" type="button" data-act="revRestore" data-rev="' + esc(r.id) + '">' + (state.revRestore === r.id ? 'Точно откатить?' : 'Откатить') + '</button>' +
            '<button class="btn danger" type="button" data-act="revDelete" data-rev="' + esc(r.id) + '">' + (state.revDel === r.id ? 'Удалить?' : 'Удалить') + '</button>' +
          '</div>' +
          (open ? revDiffHtml(r.id) : '') +
        '</div>';
      });
      html += '</div>';
    }
    el.innerHTML = html;
  }

  /* ---------- чек-лист сборки ---------- */
  function buildChecklist() {
    var cl = buildCutList();
    var hs = harnessStats();
    var bd = harnessBraidData();
    var stages = [];
    var perComp = {};
    project.wires.forEach(function (w) {
      ['a', 'b'].forEach(function (side) {
        var ep = w[side];
        if (ep && ep.c && compById(ep.c)) (perComp[ep.c] = perComp[ep.c] || []).push({ label: w.label || 'W', pin: ep.p });
      });
    });
    stages.push({ id: 'cut', title: 'Нарезка проводов', items: cl.rows.map(function (r) {
      return { id: 'cut:' + r.wireId, text: 'Нарезать ' + r.label + ' — ' + gaugeLabel(r.gauge) + ' ' + r.colorName + ', ' + fmtN(r.len, 2) + ' м' };
    }) });
    stages.push({ id: 'strip', title: 'Зачистка концов', items: cl.rows.filter(function (r) { return (r.stripA || 0) + (r.stripB || 0) > 0; }).map(function (r) {
      return { id: 'strip:' + r.wireId, text: 'Зачистить ' + r.label + ' — ' + fmtN(r.stripA || 0, 0) + ' / ' + fmtN(r.stripB || 0, 0) + ' мм' };
    }) });
    var crimp = [], insert = [];
    project.components.forEach(function (c) {
      var list = perComp[c.id] || [];
      if (!list.length) return;
      var nm = c.ref || c.name || c.id;
      crimp.push({ id: 'crimp:' + c.id, text: 'Обжать контакты ' + nm + ' — ' + list.length + ' шт.' });
      var pins = list.map(function (x) { return x.label + '→' + x.pin; });
      insert.push({ id: 'insert:' + c.id, text: 'Вставить в колодку ' + nm + ': ' + pins.slice(0, 8).join(', ') + (pins.length > 8 ? ' …' : '') });
    });
    stages.push({ id: 'crimp', title: 'Обжим контактов', items: crimp });
    stages.push({ id: 'insert', title: 'Вставка в колодки', items: insert });
    stages.push({ id: 'bundle', title: 'Сборка жгутов', items: hs.list.map(function (st, i) {
      var d = bundlePackOuterD(st, bd);
      return { id: 'bundle:' + st.id, text: 'Собрать и уложить жгут Ж' + (i + 1) + ' — ' + fmtN(st.length, 2) + ' м, ' + st.count + ' пров., Ø' + fmtN(d, 1) + ' мм' + (st.mat ? ', ' + hMatShortName(hMatById(st.mat)) : ', без материала') };
    }) });
    stages.push({ id: 'ring', title: 'Прозвонка', items: cl.rows.map(function (r) {
      return { id: 'ring:' + r.wireId, text: 'Прозвонить ' + r.label + ': ' + r.from + ' ↔ ' + r.to };
    }) });
    var chk = runChecks();
    stages.push({ id: 'final', title: 'Финальная проверка', items: [
      { id: 'final:drc', text: 'Разобрать замечания проверок (сейчас: ' + chk.length + ')' },
      { id: 'final:mark', text: 'Промаркировать провода и разъёмы по схеме' }
    ] });
    var bc = (project.buildCheck && typeof project.buildCheck === 'object') ? project.buildCheck : {};
    var total = 0, done = 0;
    stages.forEach(function (s) {
      s.total = s.items.length; s.done = 0;
      s.items.forEach(function (it) { it.done = !!(bc[it.id] && bc[it.id].done); if (it.done) { s.done++; done++; } total++; });
    });
    return { stages: stages, total: total, done: done, pct: total ? Math.round(done / total * 100) : 0 };
  }
  function setChecklistItem(id, done) {
    if (!id) return;
    if (!project.buildCheck || typeof project.buildCheck !== 'object') project.buildCheck = {};
    if (done) project.buildCheck[id] = { done: true, at: new Date().toISOString() };
    else delete project.buildCheck[id];
    projectDirty = true; scheduleAutosave(); renderStatus();
  }
  function renderBuildChecklist() {
    var el = $('#inspector');
    var cl = buildChecklist();
    var hideDone = !!state.clHideDone;
    var html = '';
    html += section('Чек-лист сборки',
      '<div class="cl-top">' +
        '<div class="cl-stat"><b>' + cl.done + '</b> из ' + cl.total + ' · готово ' + cl.pct + ' %</div>' +
        '<div class="cl-bar"><i style="width:' + cl.pct + '%"></i></div>' +
        '<div class="cl-actions">' +
          '<button class="btn ghost" type="button" data-act="clHide">' + (hideDone ? 'Показать все' : 'Скрыть выполненные') + '</button>' +
          '<button class="btn ghost" type="button" data-act="clReset"' + (cl.done ? '' : ' disabled') + '>Сбросить отметки</button>' +
        '</div>' +
      '</div>' +
      '<div class="pal-hint">Шаги строятся автоматически из нарезки, спецификации и жгутов. Отметки хранятся в проекте (офлайн) и сохраняются вместе с ним.</div>');
    if (!cl.total) { html += '<div class="spec-empty">Пока нечего собирать: добавьте провода и жгуты на схему.</div>'; el.innerHTML = html; return; }
    cl.stages.forEach(function (s) {
      if (!s.items.length) return;
      var items = s.items.filter(function (it) { return !hideDone || !it.done; });
      if (!items.length) return;
      html += '<div class="cl-stage"><div class="cl-stage-h"><span>' + esc(s.title) + '</span><span>' + s.done + ' / ' + s.total + '</span></div>';
      items.forEach(function (it) {
        html += '<label class="cl-item' + (it.done ? ' done' : '') + '"><input type="checkbox" data-cl="' + esc(it.id) + '"' + (it.done ? ' checked' : '') + '><span>' + esc(it.text) + '</span></label>';
      });
      html += '</div>';
    });
    if (hideDone && cl.done === cl.total) html += '<div class="spec-empty">Все пункты выполнены! Нажмите «Показать все», чтобы увидеть список целиком.</div>';
    el.innerHTML = html;
  }
  function buildChecklistPdfPages(hasTB) {
    var cl = buildChecklist();
    if (!cl.total) return [];
    var cols = [{ t: '№', w: 40, a: 'l' }, { t: 'Отметка', w: 110, a: 'l' }, { t: 'Операция', w: 978, a: 'l' }];
    var rows = [], n = 0;
    cl.stages.forEach(function (s) {
      if (!s.items.length) return;
      rows.push({ group: s.title + ' — выполнено ' + s.done + ' из ' + s.total });
      s.items.forEach(function (it) { n++; rows.push([String(n), it.done ? '✓ сделано' : '☐', it.text]); });
    });
    rows.push({ total: true, cells: ['', '', 'Итого: ' + cl.done + ' из ' + cl.total + ' (' + cl.pct + ' %)'] });
    rows.push({ note: 'Отметки на момент экспорта: ' + new Date().toLocaleString('ru-RU') + '. Чек-лист формируется автоматически из нарезки, жгутов и проверок.' });
    return pdfPaginate(cols, rows, hasTB, 'Чек-лист сборки');
  }

  /* ---------- HTML-отчёт (read-only, автономный файл для пересылки) ---------- */
  function buildShareHtml() {
    var root = canonicalProject();
    var pages = [];
    /* текущий вид = раскладка/схема; если открыты «Жгуты» — его заменит лист «Жгуты» ниже, без дубля */
    if (state.viewMode !== 'harness' && hasExportContent()) {
      try { var curSv = buildCurrentSVG(); if (curSv) pages.push(curSv); } catch (e) { }
    }
    if (project.components.length || hNodes().length) {
      try { pages.push(buildHarnessSVG()); } catch (e) { }
    }
    var tbl = buildProductionPages({ current: false, harness: false, spec: true, cutlist: true, checklist: true, formboard: false, titleBlock: true });
    tbl.forEach(function (p) { pages.push(p); });
    var hs = harnessStats(), totalLen = 0;
    hs.list.forEach(function (st) { totalLen += st.length; });
    var bom = null; try { bom = buildBom(); } catch (e) { }
    var meta = [
      ['Проект', (root.title || 'Без названия') + (root.car ? ' · ' + root.car : '')],
      ['Автор / дата', (root.author || '—') + ' · ' + (root.date || '—')],
      ['Состав', project.components.length + ' компонентов · ' + project.wires.length + ' проводов · ' + hs.list.length + ' жгутов · ' + fmtN(totalLen, 2) + ' м жгутов'],
      ['Спецификация', bom ? ('итого ' + fmtN(bom.total, 0) + ' ₽ (наценка ' + fmtN(bom.markupPct || 0, 0) + ' %)') : '—'],
      ['Проверки', runChecks().length + ' замечаний'],
      ['Сформировано', new Date().toLocaleString('ru-RU') + ' · SportWire Studio v' + APP_VERSION]
    ];
    var css = ':root{color-scheme:light}html,body{margin:0;padding:0}body{background:#e8edf2;color:#1a1f26;font-family:"Segoe UI",Inter,Arial,sans-serif}' +
      '.rwrap{max-width:1240px;margin:0 auto;padding:24px 16px 60px}' +
      '.rhead{background:#fff;border-radius:12px;padding:22px 26px;box-shadow:0 6px 24px rgba(0,0,0,.08);margin-bottom:16px}' +
      '.rhead h1{margin:0 0 6px;font-size:24px;line-height:1.2}' +
      '.rhead .rsub{color:#5a6570;font-size:13px;margin-bottom:16px}' +
      '.rmeta{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:7px 24px;font-size:13px;line-height:1.45}' +
      '.rmeta b{color:#5a6570;font-weight:600;margin-right:6px}' +
      '.rnote{margin-top:14px;padding:9px 12px;border-radius:8px;background:#fff5eb;color:#7a4a12;font-size:12px;line-height:1.5}' +
      '.rpage{background:#fff;border-radius:10px;box-shadow:0 4px 18px rgba(0,0,0,.08);margin:14px 0;padding:8px;overflow:hidden}' +
      '.rpage svg{display:block;width:100%;height:auto;margin:0 auto;max-width:100%}' +
      '.rfoot{text-align:center;color:#7b8794;font-size:12px;margin-top:18px}' +
      '@media print{body{background:#fff}.rhead{box-shadow:none;border-radius:0;padding:0 0 10px;border-bottom:1px solid #cfd7df}.rpage{box-shadow:none;border-radius:0;padding:0;margin:0;page-break-after:always;break-after:page}.rnote{display:none}.rwrap{padding:0;max-width:none}}';
    var h = '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc((root.title || 'SportWire') + ' — отчёт') + '</title><style>' + css + '</style></head><body><div class="rwrap">';
    h += '<div class="rhead"><h1>' + esc(root.title || 'Без названия') + (root.car ? ' · ' + esc(root.car) : '') + '</h1><div class="rsub">Отчёт по проекту электропроводки · только для просмотра</div><div class="rmeta">';
    meta.forEach(function (m) { h += '<div><b>' + esc(m[0]) + ':</b>' + esc(m[1]) + '</div>'; });
    h += '</div><div class="rnote">Это статичный HTML-отчёт: открывается в любом браузере без SportWire Studio и не требует сервера. Файл можно переслать, распечатать или опубликовать как страницу. Исходный проект в нём не редактируется.</div></div>';
    pages.forEach(function (p) { h += '<div class="rpage">' + p + '</div>'; });
    h += '<div class="rfoot">SportWire Studio v' + esc(APP_VERSION) + ' · ' + esc(root.title || '') + ' · сформировано ' + esc(new Date().toLocaleString('ru-RU')) + '</div>';
    h += '</div></body></html>';
    return h;
  }
  function exportShareHtml() {
    try {
      var html = buildShareHtml();
      saveFile((projName() || 'SportWire') + ' — отчёт.html', html, 2);
    } catch (e) { toast('Не удалось собрать HTML-отчёт: ' + e.message, 'err'); }
  }

  /* ---------- каталог разъёмов и контактов ---------- */
  var _catSearch = '';
  var _catCollapsed = {}; /* v1.11.0: свёрнутые серии каталога (заголовки-«вкладки» кликабельны) */
  function catalogEntries() {
    var arr = [];
    Object.keys(LIB).forEach(function (id) {
      var d = LIB[id];
      if (!d || String(d.cat) !== 'Соединитель') return;
      arr.push({
        id: id, name: d.name || id, series: d.series || (d.ss34 ? 'SUPERSEAL' : (d.builtinConn ? 'TE / Corsa' : (d.custom ? 'Свои' : 'Прочие'))),
        pins: d.pins ? d.pins.length : 0,
        gaugeMin: d.gaugeMin != null ? d.gaugeMin : null, gaugeMax: d.gaugeMax != null ? d.gaugeMax : null,
        custom: !!d.custom, used: project.components.filter(function (c) { return c.type === id; }).length
      });
    });
    arr.sort(function (a, b) { return String(a.series).localeCompare(String(b.series)) || a.name.localeCompare(b.name); });
    return arr;
  }
  function catalogBodyHtml() {
    var q = _catSearch.trim().toLowerCase();
    var list = catalogEntries().filter(function (e) {
      if (!q) return true;
      return (e.name + ' ' + e.series + ' ' + e.id).toLowerCase().indexOf(q) >= 0;
    });
    if (!list.length) return '<div class="spec-empty">Ничего не найдено по запросу «' + esc(_catSearch) + '».</div>';
    var groups = {}, order = [];
    list.forEach(function (e) { if (!groups[e.series]) { groups[e.series] = []; order.push(e.series); } groups[e.series].push(e); });
    var h = '';
    order.forEach(function (ser) {
      var collapsed = !q && !!_catCollapsed[ser];
      h += '<div class="cat-group' + (collapsed ? ' collapsed' : '') + '" data-cat-series="' + esc(ser) + '">' +
        '<button type="button" class="cat-group-h" data-cat-toggle="' + esc(ser) + '" aria-expanded="' + (collapsed ? 'false' : 'true') + '" title="' + (collapsed ? 'Развернуть' : 'Свернуть') + '">' +
          '<span class="cat-group-chev"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5l3 3 3-3"/></svg></span>' +
          '<span class="cat-group-name">' + esc(ser) + '</span>' +
          '<span class="cat-group-count">' + groups[ser].length + '</span>' +
        '</button>' +
        '<div class="cat-group-body">';
      groups[ser].forEach(function (e) {
        var gr = (e.gaugeMin != null && e.gaugeMax != null) ? (String(e.gaugeMin).replace('.', ',') + '–' + String(e.gaugeMax).replace('.', ',') + ' мм²') : '—';
        var illo = '';
        try { illo = paletteSVG(e.id); } catch (errI) { illo = ''; }
        h += '<div class="cat-row"><span class="cat-illo">' + illo + '</span><div class="cat-name">' + esc(e.name) + '<i>' + e.pins + ' конт. · ' + esc(gr) + (e.custom ? ' · свой' : '') + (e.used ? ' · на схеме: ' + e.used : '') + '</i></div>' +
          '<button class="btn ghost" type="button" data-cat-add="' + esc(e.id) + '">Добавить на схему</button></div>';
      });
      h += '</div></div>';
    });
    return h;
  }
  function renderCatalogBody() {
    var body = document.getElementById('catBody');
    if (body) body.innerHTML = catalogBodyHtml();
    var hint = document.getElementById('catHint');
    if (hint) hint.textContent = 'В каталоге: ' + catalogEntries().length + ' типов разъёмов (в т.ч. свои из импорта).';
  }
  function renderCatalogModal() { _catSearch = ''; var s = document.getElementById('catSearch'); if (s) s.value = ''; renderCatalogBody(); }
  function openCatalogModal() {
    var dlg = document.getElementById('catalogModal'); if (!dlg) return;
    renderCatalogModal(); dlg.hidden = false;
  }
  function closeCatalogModal() { var d = document.getElementById('catalogModal'); if (d) d.hidden = true; }
  function catalogFreeSpot(w, h) {
    var rect = board.getBoundingClientRect();
    var cx = (rect.width / 2 - state.pan.x) / state.zoom, cy = (rect.height / 2 - state.pan.y) / state.zoom;
    for (var ring = 0; ring < 8; ring++) {
      for (var i = 0; i < 8; i++) {
        var x = snap(cx - w / 2 + ((i % 4) - 1.5) * (w + 70) + ring * 44), y = snap(cy - h / 2 + (Math.floor(i / 4) - 0.5) * (h + 90) + ring * 34);
        var hit = project.components.some(function (c) {
          var cw = (LIB[c.type] && LIB[c.type].w) || 160, ch = (LIB[c.type] && LIB[c.type].h) || 100;
          return !(x + w < c.x - 20 || x > c.x + cw + 20 || y + h < c.y - 20 || y > c.y + ch + 20);
        });
        if (!hit) return { x: x, y: y };
      }
    }
    return { x: snap(cx - w / 2), y: snap(cy - h / 2) };
  }
  function catalogAddComponent(id) {
    var d = LIB[id]; if (!d) { toast('Тип не найден', 'err'); return null; }
    var w = d.w || 160, h = d.h || 100;
    var spot = catalogFreeSpot(w, h);
    try {
      var c = addComponent(id, spot.x + w / 2, spot.y + h / 2);
      renderCatalogBody();
      toast('Добавлен на схему: ' + (c.ref || c.name), 'ok');
      return c;
    } catch (e) { toast('Не удалось добавить компонент: ' + e.message, 'err'); return null; }
  }
  function catalogImportDefs(defs) {
    var created = 0;
    (defs || []).forEach(function (def) {
      if (!def || typeof def !== 'object') return;
      var name = String(def.name || def['название'] || '').trim();
      if (!name) return;
      var ids = [];
      var srcPins = (def.pins != null) ? def.pins : def['контакты'];
      if (Array.isArray(srcPins)) ids = srcPins.map(function (p) { return typeof p === 'string' ? p : String((p && (p.id || p.name)) || ''); }).filter(Boolean);
      else if (typeof srcPins === 'string' && /^\s*\d+\s*$/.test(srcPins)) { var nS = parseInt(srcPins, 10) || 0; for (var j = 1; j <= nS; j++) ids.push(String(j)); }
      else if (typeof srcPins === 'string') ids = srcPins.split(/[;,\s|]+/).map(function (x) { return x.trim(); }).filter(Boolean);
      else if (srcPins != null) { var n = parseInt(srcPins, 10) || 0; for (var i = 1; i <= n; i++) ids.push(String(i)); }
      if (!ids.length) return;
      var cols = parseInt(def.cols, 10) || Math.min(ids.length, 6);
      if (cols < 1) cols = 1;
      var rows = parseInt(def.rows, 10) || Math.ceil(ids.length / cols);
      if (rows < 1) rows = 1;
      var slug = name.toLowerCase().replace(/[^a-zа-я0-9]+/gi, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'conn';
      var id = 'cat_' + slug + '_' + ids.length;
      while (LIB[id]) id += '_' + Math.random().toString(36).slice(2, 5);
      var rec = { id: id, name: name, prefix: String(def.prefix || def['префикс'] || 'X'), cat: 'Соединитель', pins: ids.map(function (pid) { return { id: pid, name: '' }; }), rows: rows, cols: cols, custom: true };
      try {
        var cdef = defineCustomType(rec);
        if (cdef) {
          if (def.series != null && String(def.series).trim()) cdef.series = String(def.series).trim();
          var gmin2 = parseFloat(String(def.gaugeMin != null ? def.gaugeMin : (def['мин'] != null ? def['мин'] : def['минимальное сечение'] != null ? def['минимальное сечение'] : '')).replace(',', '.'));
          var gmax2 = parseFloat(String(def.gaugeMax != null ? def.gaugeMax : (def['макс'] != null ? def['макс'] : def['максимальное сечение'] != null ? def['максимальное сечение'] : '')).replace(',', '.'));
          if (isFinite(gmin2)) cdef.gaugeMin = gmin2;
          if (isFinite(gmax2)) cdef.gaugeMax = gmax2;
        }
        created++;
      } catch (e) { }
    });
    if (created) { try { saveCustomTypes(); } catch (e) { } }
    return created;
  }
  function catalogTemplateText() {
    return '[\n  { "name": "Разъём мой 4P", "series": "CUSTOM", "prefix": "X", "pins": 4, "rows": 1, "gaugeMin": 0.5, "gaugeMax": 2.5 },\n  { "name": "Разъём мой 6P", "prefix": "X", "pins": ["1", "2", "3", "4", "5", "6"], "gaugeMin": 0.5, "gaugeMax": 1.5 }\n]\n';
  }
  function catalogDownloadTemplate() { saveFile('sportwire-connectors-template.json', catalogTemplateText(), 2); }
  function catalogImportText(text, fileName) {
    try {
      var t = String(text || '').replace(/^\uFEFF/, '').trim();
      if (!t) throw new Error('пустой файл');
      var defs = [];
      if (t[0] === '[' || t[0] === '{') {
        var arr = JSON.parse(t);
        if (!Array.isArray(arr)) arr = arr.connectors || arr.types || [arr];
        defs = arr;
      } else {
        var rows = csvParseText(t);
        if (!rows.length) throw new Error('нет строк');
        var hdr = rows[0].map(function (x) { return String(x || '').trim().toLowerCase(); });
        function col(names) { for (var i = 0; i < hdr.length; i++) for (var j = 0; j < names.length; j++) if (hdr[i] === names[j] || hdr[i].indexOf(names[j]) >= 0) return i; return -1; }
        var ci = { name: col(['name', 'название', 'имя']), series: col(['series', 'серия']), prefix: col(['prefix', 'префикс']), pins: col(['pins', 'контакты', 'пины', 'кол-во']), gmin: col(['gaugemin', 'мин']), gmax: col(['gaugemax', 'макс']), rows: col(['rows', 'ряды']), cols: col(['cols', 'колонки']) };
        if (ci.name < 0 || ci.pins < 0) throw new Error('нужны колонки name и pins');
        for (var r = 1; r < rows.length; r++) {
          var row = rows[r]; if (!row || !row.length) continue;
          var d = { name: row[ci.name], pins: row[ci.pins], prefix: ci.prefix >= 0 ? row[ci.prefix] : 'X' };
          if (ci.gmin >= 0) d.gaugeMin = parseFloat(String(row[ci.gmin] || '').replace(',', '.'));
          if (ci.gmax >= 0) d.gaugeMax = parseFloat(String(row[ci.gmax] || '').replace(',', '.'));
          if (ci.rows >= 0) d.rows = parseInt(row[ci.rows], 10) || 1;
          if (ci.cols >= 0) d.cols = parseInt(row[ci.cols], 10) || 0;
          defs.push(d);
        }
      }
      var created = catalogImportDefs(defs);
      renderCatalogBody(); renderPalette();
      toast(created ? ('Добавлено своих разъёмов: ' + created + (fileName ? ' (' + fileName + ')' : '')) : 'Не найдено подходящих описаний разъёмов', created ? 'ok' : 'err');
      return created;
    } catch (e) { toast('Импорт каталога: ' + (e && e.message ? e.message : e), 'err'); return 0; }
  }
  (function bindCatalogUi() {
    var dlg = document.getElementById('catalogModal'); if (!dlg) return;
    var body = document.getElementById('catBody');
    if (body) body.addEventListener('click', function (e) {
      var tg = e.target.closest('[data-cat-toggle]');
      if (tg) {
        var ser = tg.getAttribute('data-cat-toggle');
        _catCollapsed[ser] = !_catCollapsed[ser];
        var grp = tg.closest('.cat-group');
        if (grp) grp.classList.toggle('collapsed', !!_catCollapsed[ser]);
        tg.setAttribute('aria-expanded', _catCollapsed[ser] ? 'false' : 'true');
        tg.title = _catCollapsed[ser] ? 'Развернуть' : 'Свернуть';
        return;
      }
      var b = e.target.closest('[data-cat-add]'); if (!b) return;
      catalogAddComponent(b.getAttribute('data-cat-add'));
    });
    var inp = document.getElementById('catSearch');
    if (inp) inp.addEventListener('input', function () { _catSearch = inp.value || ''; renderCatalogBody(); });
    var close = document.getElementById('catClose'); if (close) close.addEventListener('click', closeCatalogModal);
    var done = document.getElementById('catDone'); if (done) done.addEventListener('click', closeCatalogModal);
    var imp = document.getElementById('catImport'); if (imp) imp.addEventListener('click', function () { var f = document.getElementById('catInput'); if (f) { f.value = ''; f.click(); } });
    var tpl = document.getElementById('catTemplate'); if (tpl) tpl.addEventListener('click', catalogDownloadTemplate);
    var fi = document.getElementById('catInput');
    if (fi) fi.addEventListener('change', function () {
      var file = fi.files && fi.files[0]; if (!file) return;
      var rd = new FileReader();
      rd.onload = function () { catalogImportText(String(rd.result || ''), file.name); };
      rd.onerror = function () { toast('Не удалось прочитать файл', 'err'); };
      rd.readAsText(file, 'utf-8');
    });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) closeCatalogModal(); });
  })();

  /* ---------- MCP: инструменты поверх window.SW ---------- */
  function mcpErr(msg) { return { __error: true, error: msg }; }
  function mcpResolveEnd(s) {
    var t = String(s == null ? '' : s).trim();
    var m = /^(.*?)[:\-]([^:\-]+)$/.exec(t);
    if (!m) return null;
    var ref = m[1].trim().toUpperCase(), pin = m[2].trim();
    var c = null;
    project.components.forEach(function (x) { if (!c && String(x.ref || '').toUpperCase() === ref) c = x; });
    if (!c) return null;
    var p = findPin(c, pin);
    if (!p) return null;
    return { c: c.id, p: p.id };
  }
  function mcpCompRef(id) { var c = compById(id); return c ? (c.ref || c.name || id) : id; }
  function mcpSummary() {
    var hs = harnessStats(), totalLen = 0;
    hs.list.forEach(function (st) { totalLen += st.length; });
    var bd = harnessBraidData();
    var chk = runChecks();
    var bom = null; try { bom = buildBom(); } catch (e) { }
    return {
      title: project.title || '', car: project.car || '', author: project.author || '', date: project.date || '', version: APP_VERSION,
      components: project.components.length, wires: project.wires.length, harnessBundles: hs.list.length, harnessLengthM: Math.round(totalLen * 100) / 100,
      wireMeters: Math.round((bd.totalFinalM || 0) * 100) / 100,
      bomTotal: bom ? Math.round(bom.total * 100) / 100 : null,
      checks: chk.length
    };
  }
  function mcpCallTool(name, args) {
    args = args || {};
    var i;
    if (name === 'project_summary') return mcpSummary();
    if (name === 'list_components') {
      return project.components.map(function (c) {
        var def = LIB[c.type] || {};
        return { id: c.id, ref: c.ref || '', name: c.name || def.name || '', type: c.type, pins: (def.pins || []).length, x: Math.round(c.x), y: Math.round(c.y) };
      });
    }
    if (name === 'list_wires') {
      var cl = buildCutList();
      return cl.rows.map(function (r) { return { id: r.wireId, label: r.label, from: r.from, to: r.to, gauge: r.gauge, color: r.colorName, lengthM: Math.round(r.len * 1000) / 1000 }; });
    }
    if (name === 'list_bundles') {
      var hsB = harnessStats(), bdB = harnessBraidData();
      return hsB.list.map(function (st, idx) {
        var d = bundlePackOuterD(st, bdB);
        var m = st.mat ? hMatById(st.mat) : null;
        var fit = st.mat ? hMatFit(st.mat, d) : null;
        return { id: st.id, index: idx + 1, lengthM: Math.round(st.length * 1000) / 1000, wires: st.count, outerD: Math.round(d * 10) / 10, material: m ? m.name : null, materialFit: fit ? fit.text : null };
      });
    }
    if (name === 'run_checks') {
      return runChecks().map(function (it) { return { level: it.lvl, message: String(it.msg || '').replace(/<[^>]+>/g, '') }; });
    }
    if (name === 'get_bom') {
      var b = buildBom();
      return {
        components: b.comps.map(function (c) { return { name: c.name, count: c.count, unit: c.unit, cost: Math.round(c.cost * 100) / 100, contacts: c.contacts || 0 }; }),
        wires: b.wires.map(function (w) { return { gauge: w.gauge, color: w.colorName, meters: Math.round(w.meters * 1000) / 1000, cost: Math.round(w.cost * 100) / 100 }; }),
        materials: b.mats.map(function (m) { return { name: m.name, meters: Math.round(m.meters * 1000) / 1000, cost: Math.round(m.cost * 100) / 100 }; }),
        subtotal: Math.round(b.subtotal * 100) / 100, markupPct: b.markupPct, markup: Math.round(b.markup * 100) / 100, total: Math.round(b.total * 100) / 100
      };
    }
    if (name === 'get_cut_list') {
      var clC = buildCutList();
      return { rows: clC.rows.map(function (r) { return { wireId: r.wireId, label: r.label, from: r.from, to: r.to, gauge: r.gauge, color: r.colorName, lengthM: Math.round(r.len * 1000) / 1000, stripA: r.stripA, stripB: r.stripB }; }), totalM: Math.round(clC.totalM * 1000) / 1000 };
    }
    if (name === 'add_wire') {
      var a = mcpResolveEnd(args.from), b = mcpResolveEnd(args.to);
      if (!a) return mcpErr('Не найден контакт «' + args.from + '». Формат: X1:3 (обозначение разъёма : контакт).');
      if (!b) return mcpErr('Не найден контакт «' + args.to + '». Формат: X1:3.');
      var gauge = parseFloat(args.gauge); if (!isFinite(gauge) || gauge <= 0) gauge = 1.5;
      var colName = String(args.color || 'красный');
      var wc = wireColorByName(colName) || { c1: '#c62828', c2: null };
      pushHistory();
      var w = { id: uid('w'), a: a, b: b, color: wc.c1, color2: wc.c2 || null, colorName: colName, gauge: gauge, label: String(args.label || ('W' + (project.wires.length + 1))), offset: 0, markers: Array.isArray(args.markers) ? cloneWireMarkers(args.markers) : cloneWireMarkers(state.wireMarkers) };
      assignAutoWireOffset(w);
      project.wires.push(w);
      projectDirty = true; scheduleAutosave(); renderAll(); renderStatus();
      return { ok: true, id: w.id, label: w.label, from: args.from, to: args.to, gauge: gauge, color: colName, lengthM: Math.round(wireLengthM(w) * 1000) / 1000 };
    }
    if (name === 'update_wire') {
      var uw = wireById(args.id) || project.wires.filter(function (x) { return x.label === args.id; })[0];
      if (!uw) return mcpErr('Провод не найден: ' + args.id);
      pushHistory();
      if (args.gauge != null && isFinite(parseFloat(args.gauge))) uw.gauge = parseFloat(args.gauge);
      if (args.color != null) { var cw = wireColorByName(String(args.color)) || { c1: uw.color, c2: null }; uw.color = cw.c1; uw.color2 = cw.c2 || null; uw.colorName = String(args.color); }
      if (args.label != null) uw.label = String(args.label);
      if (Array.isArray(args.markers)) uw.markers = cloneWireMarkers(args.markers);
      projectDirty = true; scheduleAutosave(); renderAll(); renderStatus();
      return { ok: true, id: uw.id, label: uw.label, gauge: uw.gauge, color: uw.colorName };
    }
    if (name === 'delete_wire') {
      var dw = wireById(args.id) || project.wires.filter(function (x) { return x.label === args.id; })[0];
      if (!dw) return mcpErr('Провод не найден: ' + args.id);
      pushHistory();
      project.wires = project.wires.filter(function (x) { return x.id !== dw.id; });
      projectDirty = true; scheduleAutosave(); renderAll(); renderStatus();
      return { ok: true, deleted: dw.label || dw.id };
    }
    if (name === 'import_wire_list') {
      var rows = csvParseText(String(args.csv || ''));
      if (!rows.length) return mcpErr('CSV пуст или не распознан');
      var plan = buildImportPlan(rows);
      if (typeof plan === 'string') return mcpErr(plan);
      if (!plan.good && !plan.rows.some(function (r) { return r.ok; })) return { ok: false, good: 0, skipped: plan.rows.length, reasons: plan.reasons || [] };
      applyImportPlan(plan);
      return { ok: true, good: plan.good, skipped: plan.skipped || (plan.rows.length - plan.good), reasons: plan.reasons || [] };
    }
    if (name === 'create_revision') {
      var rec = createRevision(args.name, args.note);
      if (!rec) return mcpErr('Не удалось сохранить ревизию (хранилище заполнено)');
      return { ok: true, id: rec.id, name: rec.name, at: rec.at, stats: rec.stats };
    }
    if (name === 'list_revisions') {
      return projectRevisions().map(function (r) { return { id: r.id, name: r.name, at: r.at, note: r.note || '', stats: r.stats }; });
    }
    if (name === 'restore_revision') {
      var okR = restoreRevision(args.id);
      return okR ? { ok: true, restored: args.id } : mcpErr('Ревизия не найдена или повреждена: ' + args.id);
    }
    if (name === 'delete_revision') {
      var delOk = deleteRevision(args.id);
      if (currentRightTabIsRevs()) { try { renderRevisions(); } catch (e) { } }
      return delOk ? { ok: true, deleted: args.id } : mcpErr('Ревизия не найдена: ' + args.id);
    }
    if (name === 'checklist_get') {
      var clGet = buildChecklist();
      return { done: clGet.done, total: clGet.total, pct: clGet.pct, stages: clGet.stages.map(function (s) { return { id: s.id, title: s.title, done: s.done, total: s.total, items: s.items.map(function (it) { return { id: it.id, text: it.text, done: it.done }; }) }; }) };
    }
    if (name === 'checklist_toggle') {
      var known = {}, allItems = buildChecklist().stages;
      allItems.forEach(function (s) { s.items.forEach(function (it) { known[it.id] = true; }); });
      if (!known[args.id]) return mcpErr('Пункт чек-листа не найден: ' + args.id);
      setChecklistItem(args.id, args.done !== false);
      var clT = buildChecklist(); if (currentRightTabIsBuild()) renderBuildChecklist();
      return { ok: true, id: args.id, done: clT.done, total: clT.total, pct: clT.pct };
    }
    if (name === 'formboard_info') {
      var fb = formboardLayout();
      if (!fb.bundles.length) return { bundles: 0, panels: 0, note: 'Жгуты не созданы' };
      return { bundles: fb.bundles.length, panels: fb.tiles.length, sheet: fbSheet().name, sizeMm: { w: Math.round(fb.bbox.w), h: Math.round(fb.bbox.h) } };
    }
    if (name === 'set_meta') {
      if (args.title != null) { project.title = String(args.title); var ti = document.getElementById('projTitle'); if (ti) ti.value = project.title; }
      if (args.car != null) project.car = String(args.car);
      if (args.author != null) project.author = String(args.author);
      if (args.date != null) project.date = String(args.date);
      projectDirty = true; scheduleAutosave(); renderAll(); renderStatus();
      return { ok: true, title: project.title, car: project.car, author: project.author, date: project.date };
    }
    if (name === 'list_catalog') {
      return catalogEntries().map(function (e) { return { id: e.id, name: e.name, series: e.series, pins: e.pins, gaugeMin: e.gaugeMin, gaugeMax: e.gaugeMax, custom: e.custom }; });
    }
    if (name === 'add_component') {
      var tid = String(args.type || args.type_id || '');
      if (!LIB[tid]) return mcpErr('Тип не найден в каталоге: ' + tid + '. Список — list_catalog.');
      var d = LIB[tid], w = d.w || 160, h = d.h || 100;
      var spot = catalogFreeSpot(w, h);
      var comp = addComponent(tid, spot.x + w / 2, spot.y + h / 2);
      if (args.ref) comp.ref = String(args.ref);
      projectDirty = true; scheduleAutosave(); renderAll(); renderStatus();
      return { ok: true, id: comp.id, ref: comp.ref || comp.name, type: tid };
    }
    return mcpErr('Неизвестный инструмент: ' + name);
  }
  function currentRightTabIsBuild() { return state.rightTab === 'build'; }
  function currentRightTabIsRevs() { return state.rightTab === 'revs'; }
  var MCP_TOOLS = [
    { name: 'project_summary', description: 'Краткая сводка проекта: название, состав, метраж жгутов и провода, итог BOM, число замечаний.', inputSchema: { type: 'object', properties: {} } },
    { name: 'list_components', description: 'Список компонентов проекта (id, обозначение, имя, тип, число контактов).', inputSchema: { type: 'object', properties: {} } },
    { name: 'list_wires', description: 'Список проводов: метка, откуда/куда, сечение, цвет, длина с учётом запаса и добавок.', inputSchema: { type: 'object', properties: {} } },
    { name: 'list_bundles', description: 'Логические жгуты: длина, число жил, наружный диаметр пучка, материал и вердикт по его посадке.', inputSchema: { type: 'object', properties: {} } },
    { name: 'run_checks', description: 'Выполнить проверки (DRC) и вернуть список замечаний.', inputSchema: { type: 'object', properties: {} } },
    { name: 'get_bom', description: 'Спецификация (BOM): комплектующие, провод, материалы, итог с наценкой.', inputSchema: { type: 'object', properties: {} } },
    { name: 'get_cut_list', description: 'Лист нарезки: провода, длины, зачистка.', inputSchema: { type: 'object', properties: {} } },
    { name: 'add_wire', description: 'Добавить провод между контактами. Контакты в формате «X1:3».', inputSchema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, gauge: { type: 'number' }, color: { type: 'string' }, label: { type: 'string' } }, required: ['from', 'to'] } },
    { name: 'update_wire', description: 'Изменить провод по id или метке: сечение, цвет, метку.', inputSchema: { type: 'object', properties: { id: { type: 'string' }, gauge: { type: 'number' }, color: { type: 'string' }, label: { type: 'string' } }, required: ['id'] } },
    { name: 'delete_wire', description: 'Удалить провод по id или метке.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
    { name: 'import_wire_list', description: 'Импортировать список проводов из CSV (колонки: От, До, Сечение, Цвет, Метка; «От»/«До» в формате X1:3).', inputSchema: { type: 'object', properties: { csv: { type: 'string' } }, required: ['csv'] } },
    { name: 'create_revision', description: 'Создать ревизию-снапшот текущего проекта.', inputSchema: { type: 'object', properties: { name: { type: 'string' }, note: { type: 'string' } } } },
    { name: 'list_revisions', description: 'Список ревизий текущего проекта.', inputSchema: { type: 'object', properties: {} } },
    { name: 'restore_revision', description: 'Откатить проект к ревизии (перед откатом создаётся автоснимок).', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
    { name: 'delete_revision', description: 'Удалить ревизию-снапшот по id (её данные в проекте не меняются).', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
    { name: 'checklist_get', description: 'Чек-лист сборки: этапы, пункты, отметки «сделано», прогресс.', inputSchema: { type: 'object', properties: {} } },
    { name: 'checklist_toggle', description: 'Отметить пункт чек-листа выполненным или снять отметку.', inputSchema: { type: 'object', properties: { id: { type: 'string' }, done: { type: 'boolean' } }, required: ['id'] } },
    { name: 'formboard_info', description: 'Сводка формы жгута: число жгутов, панелей, формат листа, габарит.', inputSchema: { type: 'object', properties: {} } },
    { name: 'set_meta', description: 'Изменить метаданные проекта: название, автомобиль, автор, дату.', inputSchema: { type: 'object', properties: { title: { type: 'string' }, car: { type: 'string' }, author: { type: 'string' }, date: { type: 'string' } } } },
    { name: 'list_catalog', description: 'Каталог разъёмов: id, имя, серия, контакты, диапазон сечения.', inputSchema: { type: 'object', properties: {} } },
    { name: 'add_component', description: 'Добавить разъём из каталога на схему (type — id из list_catalog, ref — обозначение).', inputSchema: { type: 'object', properties: { type: { type: 'string' }, ref: { type: 'string' } }, required: ['type'] } }
  ];
  function mcpHandle(req) {
    if (Array.isArray(req)) return req.map(mcpHandle).filter(function (x) { return x !== null; });
    req = req || {};
    var id = (req.id === undefined) ? null : req.id;
    var method = String(req.method || '');
    try {
      if (method === 'initialize') {
        return { jsonrpc: '2.0', id: id, result: { protocolVersion: (req.params && req.params.protocolVersion) || '2024-11-05', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'sportwire-studio', version: String(APP_VERSION) } } };
      }
      if (method.indexOf('notifications/') === 0 || method === 'initialized') return null;
      if (method === 'ping') return { jsonrpc: '2.0', id: id, result: {} };
      if (method === 'tools/list') return { jsonrpc: '2.0', id: id, result: { tools: MCP_TOOLS.map(function (t) { return { name: t.name, description: t.description, inputSchema: t.inputSchema }; }) } };
      if (method === 'tools/call') {
        var p = req.params || {};
        var out;
        try { out = mcpCallTool(String(p.name || ''), p.arguments || {}); }
        catch (e) { return { jsonrpc: '2.0', id: id, result: { content: [{ type: 'text', text: 'Ошибка: ' + (e && e.message ? e.message : e) }], isError: true } }; }
        var isErr = !!(out && out.__error);
        if (isErr) { var em = out.error; return { jsonrpc: '2.0', id: id, result: { content: [{ type: 'text', text: String(em) }], isError: true } }; }
        return { jsonrpc: '2.0', id: id, result: { content: [{ type: 'text', text: (typeof out === 'string') ? out : JSON.stringify(out, null, 2) }], isError: false } };
      }
      if (method === 'resources/list') return { jsonrpc: '2.0', id: id, result: { resources: [] } };
      if (method === 'prompts/list') return { jsonrpc: '2.0', id: id, result: { prompts: [] } };
      return { jsonrpc: '2.0', id: id, error: { code: -32601, message: 'Method not found: ' + method } };
    } catch (e) {
      return { jsonrpc: '2.0', id: id, error: { code: -32603, message: String(e && e.message ? e.message : e) } };
    }
  }
  /* вход из хоста (MCP-мост): строка JSON-RPC -> строка ответа */
  window.__SW_MCP = function (reqText) {
    try {
      var req = (typeof reqText === 'string') ? JSON.parse(reqText) : reqText;
      var res = mcpHandle(req);
      return JSON.stringify(res === undefined ? null : res);
    } catch (e) {
      return JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32603, message: String(e && e.message ? e.message : e) } });
    }
  };

  /* ===================== tabs ===================== */
  document.querySelectorAll('.side-tab').forEach(function (tb) {
    tb.addEventListener('click', function () {
      var group = tb.parentElement;
      group.querySelectorAll('.side-tab').forEach(function (x) { x.classList.remove('active'); });
      tb.classList.add('active');
      var srchI = $('#search');
      if (tb.dataset.tab === 'mods') renderModules();
      if (tb.dataset.tab === 'wires') { srchI.value = ''; srchI.placeholder = 'Поиск компонента'; renderWireLib(); }
      if (tb.dataset.tab === 'devices') { srchI.value = ''; srchI.placeholder = 'Поиск устройства…'; renderDevices(); }
      if (tb.dataset.tab === 'lib') { srchI.value = ''; srchI.placeholder = 'Поиск компонента'; renderPalette(); }
      var sr = document.querySelector('.search-row');
      if (sr) sr.style.display = (tb.dataset.tab === 'lib' || tb.dataset.tab === 'wires' || tb.dataset.tab === 'devices') ? 'flex' : 'none';
      if (tb.closest('.side.right')) { setRightTab(tb.dataset.tab); renderInspector(); }
    });
  });
  function setRightTab(t) {
    state.rightTab = t;
    document.querySelectorAll('.side.right .side-tab').forEach(function (x) { x.classList.toggle('active', x.dataset.tab === t); });
    var _db = document.getElementById('btnDocs');
    if (_db) _db.classList.toggle('active', t === 'cutlist' || t === 'build' || t === 'revs');
  }
  function openRightPanel(tab) {
    if (tab) setRightTab(tab);
    document.body.classList.add('right-open');
    renderInspector();
  }
  function closeRightPanel() {
    if (document.body.classList.contains('right-open')) document.body.classList.remove('right-open');
    var _db = document.getElementById('btnDocs');
    if (_db) _db.classList.remove('active');
  }
  /* v1.12.0: «Нарезка», «Сборка», «Ревизии» вынесены из вкладок правой панели в кнопку «Документы»
     рядом с PNG / PDF / печатью; кнопка открывает меню, пункт меню — соответствующую правую панель. */
  function closeDocsMenu() {
    var m = document.getElementById('docsMenu'); if (m) m.hidden = true;
    var b = document.getElementById('btnDocs'); if (b) b.setAttribute('aria-expanded', 'false');
  }
  function openDocsMenu() {
    var m = document.getElementById('docsMenu'), b = document.getElementById('btnDocs');
    if (!m || !b) return;
    m.hidden = false;
    var r = b.getBoundingClientRect();
    var mw = m.offsetWidth || 220;
    var left = Math.max(8, Math.min(r.right - mw, (window.innerWidth || 1400) - mw - 8));
    m.style.left = Math.round(left) + 'px';
    m.style.top = Math.round(Math.min(r.bottom + 6, (window.innerHeight || 800) - 150)) + 'px';
    b.setAttribute('aria-expanded', 'true');
    var first = m.querySelector('.tb-menu-item');
    if (first) { try { first.focus({ preventScroll: true }); } catch (e) { } }
  }
  function toggleDocsMenu() {
    var m = document.getElementById('docsMenu');
    if (m && !m.hidden) closeDocsMenu(); else openDocsMenu();
  }
  (function bindDocsMenu() {
    var b = document.getElementById('btnDocs'), m = document.getElementById('docsMenu');
    if (b) b.addEventListener('click', function (e) { e.stopPropagation(); toggleDocsMenu(); });
    if (m) m.addEventListener('click', function (e) {
      var it = e.target.closest ? e.target.closest('[data-docs-tab]') : null;
      if (!it) return;
      var t = it.getAttribute('data-docs-tab');
      closeDocsMenu();
      if (t === 'prices') { if (typeof openPriceModal === 'function') openPriceModal(); }
      else openRightPanel(t);
    });
    document.addEventListener('click', function (e) {
      if (!m || m.hidden) return;
      if (e.target && e.target.closest && (e.target.closest('#docsMenu') || e.target.closest('#btnDocs'))) return;
      closeDocsMenu();
    });
  })();
  document.addEventListener('pointerdown', function (e) {
    if (!document.body.classList.contains('right-open')) return;
    if (e.target && e.target.closest && e.target.closest('.side.right')) return;
    closeRightPanel();
  }, true);
  $('#search').addEventListener('input', renderPalette);

  /* ===================== host bridge ===================== */
  var HOST = {
    available: !!(window.chrome && window.chrome.webview && window.chrome.webview.postMessage),
    seq: 0,
    pending: {},
    init: function () {
      if (!this.available) return;
      var self = this;
      window.chrome.webview.addEventListener('message', function (e) {
        var m = e.data;
        var cb = self.pending[m && m.id];
        if (cb) { delete self.pending[m.id]; cb(m.ok, m.data); }
      });
    },
    call: function (cmd, payload) {
      var self = this;
      return new Promise(function (res, rej) {
        if (!self.available) { rej(new Error('no_host')); return; }
        var id = ++self.seq;
        self.pending[id] = function (ok, data) { if (ok) res(data); else rej(new Error(data || 'Ошибка')); };
        window.chrome.webview.postMessage({ id: id, cmd: cmd, payload: payload || {} });
      });
    }
  };
  HOST.init();

  function downloadBlob(name, text, mime) {
    var blob = new Blob([text], { type: mime || 'application/octet-stream' });
    var a = document.createElement('a');
    a.download = name; a.href = URL.createObjectURL(blob);
    a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 3000);
  }
  function saveFile(name, text, kind) {
    if (HOST.available) {
      HOST.call('save', { name: name, content: text, kind: kind || 0 }).then(function (p) {
        if (p) toast('Сохранено: ' + basename(p), 'ok');
      }).catch(function (e) {
        if (e && e.message !== 'Отменено') toast(e.message, 'err');
      });
    } else {
      downloadBlob(name, text, 'text/plain;charset=utf-8');
    }
  }
  function basename(p) { var parts = String(p).split(/[\\/]/); return parts[parts.length - 1]; }
  function toast(msg, kind) {
    var t = document.createElement('div');
    t.className = 'toast ' + (kind || '');
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(function () { t.style.transition = 'opacity .2s'; t.style.opacity = '0'; setTimeout(function () { t.remove(); }, 200); }, 2600);
  }

  /* ===================== локальные учётные записи ===================== */
  function loadAccounts() {
    var arr = [];
    try { var raw = localStorage.getItem(ACCOUNTS_KEY); arr = raw ? JSON.parse(raw) : []; } catch (e) { arr = []; }
    if (!Array.isArray(arr)) arr = [];
    accounts = arr.filter(function (a) { return a && typeof a === 'object' && a.id && a.login && a.hash; });
    return accounts;
  }
  function saveAccounts() {
    try { localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts)); } catch (e) { }
  }
  function saveAccountSession() {
    try {
      if (currentAccount) localStorage.setItem(ACCOUNT_SESSION_KEY, JSON.stringify({ accountId: currentAccount.id, at: Date.now() }));
      else localStorage.removeItem(ACCOUNT_SESSION_KEY);
    } catch (e) { }
  }
  function loadAccountSession() {
    loadAccounts();
    currentAccount = null;
    try {
      var raw = localStorage.getItem(ACCOUNT_SESSION_KEY);
      var s = raw ? JSON.parse(raw) : null;
      if (s && s.accountId) currentAccount = accounts.filter(function (a) { return a.id === s.accountId; })[0] || null;
    } catch (e) { currentAccount = null; }
    if (!currentAccount) { try { localStorage.removeItem(ACCOUNT_SESSION_KEY); } catch (e) { } }
    updateAccountUi();
    return currentAccount;
  }
  function accountInitials(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    var s = '';
    if (parts.length >= 2) s = parts[0].charAt(0) + parts[1].charAt(0);
    else if (parts.length === 1) s = parts[0].slice(0, 2);
    return (s || '?').toUpperCase();
  }
  function accountSalt() {
    var bytes = new Uint8Array(16);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.prototype.map.call(bytes, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function fallbackPasswordHash(str) {
    var h1 = 0x811c9dc5, h2 = 0x9e3779b9, h3 = 0x85ebca6b, h4 = 0xc2b2ae35;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619);
      h2 = Math.imul(h2 ^ c, 2246822519);
      h3 = Math.imul(h3 ^ c, 3266489917);
      h4 = Math.imul(h4 ^ c, 668265263);
    }
    function hx(v) { return ('00000000' + (v >>> 0).toString(16)).slice(-8); }
    return 'f' + hx(h1) + hx(h2) + hx(h3) + hx(h4);
  }
  function hashAccountPassword(password, salt) {
    var str = 'sportwire-account:' + salt + ':' + String(password || '');
    if (window.crypto && crypto.subtle && crypto.subtle.digest && window.TextEncoder) {
      try {
        return crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)).then(function (buf) {
          return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
        }).catch(function () { return fallbackPasswordHash(str); });
      } catch (e) { }
    }
    return Promise.resolve(fallbackPasswordHash(str));
  }
  function fmtAccountDate(ts) {
    try { return new Date(ts || Date.now()).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }); }
    catch (e) { return '—'; }
  }
  function updateAccountUi() {
    var btn = document.getElementById('btnAccount');
    if (!btn) return;
    if (currentAccount) {
      btn.classList.add('logged');
      btn.innerHTML = '<span class="ac-mini-avatar">' + esc(accountInitials(currentAccount.name)) + '</span>';
      btn.title = 'Учётная запись: ' + currentAccount.name + (currentAccount.login ? ' · ' + currentAccount.login : '');
      btn.setAttribute('aria-label', btn.title);
    } else {
      btn.classList.remove('logged');
      btn.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>';
      btn.title = 'Войти или создать учётную запись';
      btn.setAttribute('aria-label', btn.title);
    }
  }
  function acMsg(id, text, kind) {
    var el = document.getElementById(id);
    if (!el) return;
    if (!text) { el.hidden = true; el.textContent = ''; el.className = 'ac-msg'; return; }
    el.hidden = false;
    el.textContent = text;
    el.className = 'ac-msg ' + (kind || '');
  }
  function setAccountTab(tab) {
    Array.prototype.forEach.call(document.querySelectorAll('.ac-tab'), function (b) {
      b.classList.toggle('active', b.dataset.acTab === tab);
    });
    var lf = document.getElementById('acLoginForm'), rf = document.getElementById('acRegForm');
    if (lf) lf.hidden = tab !== 'login';
    if (rf) rf.hidden = tab !== 'register';
    acMsg('acLoginMsg', ''); acMsg('acRegMsg', '');
    var focusEl = document.getElementById(tab === 'login' ? 'acLoginId' : 'acRegName');
    if (focusEl) setTimeout(function () { focusEl.focus(); }, 20);
  }
  function renderAccountModal() {
    var modal = document.getElementById('accountModal');
    if (!modal || modal.hidden) return;
    var guest = document.getElementById('acGuest'), prof = document.getElementById('acProfile');
    if (!guest || !prof) return;
    var title = document.getElementById('acTitle'), sub = document.getElementById('acSub');
    if (currentAccount) {
      guest.hidden = true; prof.hidden = false;
      if (title) title.textContent = 'Учётная запись';
      if (sub) sub.textContent = 'Локальная запись SportWire на этом компьютере';
      var av = document.getElementById('acAvatar'); if (av) av.textContent = accountInitials(currentAccount.name);
      var nm = document.getElementById('acName'); if (nm) nm.textContent = currentAccount.name;
      var sl = document.getElementById('acLogin');
      if (sl) sl.textContent = '@' + currentAccount.login + (currentAccount.email ? ' · ' + currentAccount.email : '');
      var pname = document.getElementById('acProfileName');
      if (pname && document.activeElement !== pname) pname.value = currentAccount.name;
      var stats = document.getElementById('acStats');
      if (stats) {
        var projCount = 0;
        try { projCount = loadProjectRecords().length; } catch (e) { projCount = 0; }
        stats.innerHTML =
          '<div class="ac-stat"><span>Проектов сохранено</span><b>' + projCount + '</b></div>' +
          '<div class="ac-stat"><span>Запись создана</span><b>' + fmtAccountDate(currentAccount.createdAt) + '</b></div>' +
          '<div class="ac-stat"><span>E-mail</span><b>' + esc(currentAccount.email || '—') + '</b></div>';
      }
      var del = document.getElementById('acDelete');
      if (del) { del.textContent = 'Удалить учётную запись'; del.classList.remove('armed'); }
      acMsg('acProfileMsg', '');
    } else {
      guest.hidden = false; prof.hidden = true;
      if (title) title.textContent = 'Учётная запись';
      if (sub) sub.textContent = 'Войдите или создайте локальную учётную запись SportWire';
    }
  }
  function openAccountModal() {
    var modal = document.getElementById('accountModal');
    if (!modal) return;
    if (!currentAccount) {
      setAccountTab('login');
      var lf = document.getElementById('acLoginForm'); if (lf) lf.reset();
      var rf = document.getElementById('acRegForm'); if (rf) rf.reset();
      acMsg('acLoginMsg', ''); acMsg('acRegMsg', '');
    }
    modal.hidden = false;
    renderAccountModal();
    if (!currentAccount) setTimeout(function () { var el = document.getElementById('acLoginId'); if (el) el.focus(); }, 30);
  }
  function closeAccountModal() {
    var modal = document.getElementById('accountModal');
    if (modal) modal.hidden = true;
  }
  function createLocalAccount(name, login, email, password) {
    var uname = String(name || '').trim();
    var ulogin = String(login || '').trim();
    var uemail = String(email || '').trim();
    if (uname.length < 2) return Promise.reject(new Error('Укажите имя — минимум 2 символа'));
    if (uname.length > 40) return Promise.reject(new Error('Имя слишком длинное — до 40 символов'));
    if (!/^[A-Za-z0-9._@-]{3,32}$/.test(ulogin)) return Promise.reject(new Error('Логин: 3–32 символа (буквы, цифры, . _ - @)'));
    if (uemail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(uemail)) return Promise.reject(new Error('Проверьте e-mail'));
    if (String(password || '').length < 6) return Promise.reject(new Error('Пароль — минимум 6 символов'));
    var lc = ulogin.toLowerCase(), ec = uemail.toLowerCase();
    if (accounts.some(function (a) {
      return String(a.login || '').toLowerCase() === lc || (ec && String(a.email || '').toLowerCase() === ec);
    })) return Promise.reject(new Error('Такой логин или e-mail уже используется'));
    var salt = accountSalt();
    return hashAccountPassword(password, salt).then(function (hash) {
      var acc = { id: uid('a'), name: uname, login: ulogin, email: uemail, salt: salt, hash: hash, createdAt: Date.now(), updatedAt: Date.now() };
      accounts.push(acc);
      saveAccounts();
      return acc;
    });
  }
  function signInAccount(identifier, password) {
    var idc = String(identifier || '').trim().toLowerCase();
    if (!idc) return Promise.reject(new Error('Укажите логин или e-mail'));
    if (!password) return Promise.reject(new Error('Введите пароль'));
    var acc = accounts.filter(function (a) {
      return String(a.login || '').toLowerCase() === idc || (a.email && String(a.email).toLowerCase() === idc);
    })[0];
    if (!acc) return Promise.reject(new Error('Неверный логин или пароль'));
    return hashAccountPassword(password, acc.salt).then(function (hash) {
      if (hash !== acc.hash) throw new Error('Неверный логин или пароль');
      return acc;
    });
  }
  function activateAccount(acc, isNew) {
    var prev = currentAccount;
    currentAccount = acc;
    saveAccountSession();
    var accRoot = canonicalProject();
    if (!String(accRoot.author || '').trim() || (prev && accRoot.author === prev.name)) {
      accRoot.author = acc.name;
      projectDirty = true;
      scheduleAutosave();
    }
    updateAccountUi();
    renderAccountModal();
    if (state.rightTab === 'props') renderInspector();
    toast(isNew ? 'Учётная запись создана' : 'Вы вошли как ' + acc.name, 'ok');
  }
  function updateAccountName(newName) {
    if (!currentAccount) return false;
    var nn = String(newName || '').trim();
    if (nn.length < 2) { acMsg('acProfileMsg', 'Имя — минимум 2 символа', 'err'); return false; }
    if (nn.length > 40) { acMsg('acProfileMsg', 'Имя слишком длинное — до 40 символов', 'err'); return false; }
    var old = currentAccount.name;
    currentAccount.name = nn;
    currentAccount.updatedAt = Date.now();
    var nameRoot = canonicalProject();
    if (!String(nameRoot.author || '').trim() || nameRoot.author === old) {
      nameRoot.author = nn;
      projectDirty = true;
      scheduleAutosave();
    }
    saveAccounts();
    updateAccountUi();
    renderAccountModal();
    if (state.rightTab === 'props') renderInspector();
    toast('Имя обновлено', 'ok');
    return true;
  }
  function logoutAccount() {
    if (!currentAccount) return;
    currentAccount = null;
    saveAccountSession();
    updateAccountUi();
    setAccountTab('login');
    renderAccountModal();
    toast('Вы вышли из учётной записи', 'ok');
  }
  function deleteCurrentAccount() {
    if (!currentAccount) return;
    var id = currentAccount.id;
    accounts = accounts.filter(function (a) { return a.id !== id; });
    saveAccounts();
    currentAccount = null;
    saveAccountSession();
    updateAccountUi();
    setAccountTab('login');
    renderAccountModal();
    toast('Учётная запись удалена', 'ok');
  }
  (function bindAccountUi() {
    var modal = document.getElementById('accountModal');
    if (!modal) return;
    var btn = document.getElementById('btnAccount');
    if (btn) btn.addEventListener('click', openAccountModal);
    modal.addEventListener('click', function (e) {
      if (e.target === modal || (e.target.closest && e.target.closest('#acClose'))) closeAccountModal();
    });
    Array.prototype.forEach.call(modal.querySelectorAll('.ac-tab'), function (b) {
      b.addEventListener('click', function () { setAccountTab(b.dataset.acTab); });
    });
    var loginForm = document.getElementById('acLoginForm');
    if (loginForm) loginForm.addEventListener('submit', function (e) {
      e.preventDefault();
      acMsg('acLoginMsg', '');
      var id = document.getElementById('acLoginId').value;
      var pw = document.getElementById('acLoginPass').value;
      var submit = loginForm.querySelector('button[type="submit"]');
      if (submit) submit.disabled = true;
      signInAccount(id, pw).then(function (acc) {
        loginForm.reset();
        activateAccount(acc, false);
      }).catch(function (err) {
        acMsg('acLoginMsg', err && err.message ? err.message : 'Не удалось войти', 'err');
      }).then(function () { if (submit) submit.disabled = false; });
    });
    var regForm = document.getElementById('acRegForm');
    if (regForm) regForm.addEventListener('submit', function (e) {
      e.preventDefault();
      acMsg('acRegMsg', '');
      var name = document.getElementById('acRegName').value;
      var login = document.getElementById('acRegLogin').value;
      var email = document.getElementById('acRegEmail').value;
      var pw = document.getElementById('acRegPass').value;
      var pw2 = document.getElementById('acRegPass2').value;
      if (pw !== pw2) { acMsg('acRegMsg', 'Пароли не совпадают', 'err'); return; }
      var submit = regForm.querySelector('button[type="submit"]');
      if (submit) submit.disabled = true;
      createLocalAccount(name, login, email, pw).then(function (acc) {
        regForm.reset();
        activateAccount(acc, true);
      }).catch(function (err) {
        acMsg('acRegMsg', err && err.message ? err.message : 'Не удалось создать учётную запись', 'err');
      }).then(function () { if (submit) submit.disabled = false; });
    });
    var saveName = document.getElementById('acSaveName');
    if (saveName) saveName.addEventListener('click', function () {
      acMsg('acProfileMsg', '');
      updateAccountName(document.getElementById('acProfileName').value);
    });
    var pname = document.getElementById('acProfileName');
    if (pname) pname.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); acMsg('acProfileMsg', ''); updateAccountName(pname.value); }
    });
    var logout = document.getElementById('acLogout');
    if (logout) logout.addEventListener('click', logoutAccount);
    var del = document.getElementById('acDelete');
    var delTimer = null;
    if (del) del.addEventListener('click', function () {
      if (del.classList.contains('armed')) {
        clearTimeout(delTimer);
        deleteCurrentAccount();
      } else {
        del.classList.add('armed');
        del.textContent = 'Нажмите ещё раз для удаления';
        delTimer = setTimeout(function () {
          del.classList.remove('armed');
          del.textContent = 'Удалить учётную запись';
        }, 3000);
      }
    });
  })();

  /* ===================== настройки приложения (окно) ===================== */
  function fillSettingsSelects() {
    var g = document.getElementById('stWireGauge');
    if (g && !g.options.length) g.innerHTML = WIRE_SECTIONS.map(function (s) {
      return '<option value="' + s.mm2 + '">' + String(s.mm2).replace('.', ',') + ' мм² · ' + fmtN(s.price, 1) + ' ₽/м</option>';
    }).join('');
    var c = document.getElementById('stWireColor');
    if (c && !c.options.length) c.innerHTML = WIRE_COLORS_MAIN.map(function (x) {
      return '<option value="' + esc(x.name) + '">' + esc(x.name) + '</option>';
    }).join('');
    var st = document.getElementById('stWireStripe');
    if (st && !st.options.length) st.innerHTML = '<option value="">Без полосы</option>' + WIRE_COLORS_MAIN.map(function (x) {
      return '<option value="' + esc(x.name) + '">' + esc(x.name) + '</option>';
    }).join('');
  }
  function syncSettingsModal() {
    fillSettingsSelects();
    var el;
    if ((el = document.getElementById('stShowGrid'))) el.checked = appSettings.showGrid !== false;
    if ((el = document.getElementById('stShowWirePaths'))) el.checked = !!state.showWirePaths;
    if ((el = document.getElementById('stPrincipalColorWires'))) el.checked = appSettings.principalColoredWires !== false;
    if ((el = document.getElementById('stAutosave'))) el.checked = appSettings.autosave !== false;
    if ((el = document.getElementById('stTheme'))) el.value = appSettings.theme === 'light' ? 'light' : 'dark';
    var b = baseNameOf(state.wireColor) || appSettings.wireColor;
    var s = state.wireColor2 ? (baseNameOf(state.wireColor2) || '') : '';
    if ((el = document.getElementById('stWireGauge'))) el.value = String(state.wireGauge);
    if ((el = document.getElementById('stWireColor'))) el.value = b;
    if ((el = document.getElementById('stWireStripe'))) el.value = s;
    var rb = document.getElementById('stReset');
    if (rb) { delete rb.dataset.armed; rb.textContent = 'Сбросить настройки'; }
    var aic = aiSettings();
    if ((el = document.getElementById('stAiKey'))) el.value = aic.key;
    if ((el = document.getElementById('stAiBase'))) el.value = aic.base;
    if ((el = document.getElementById('stAiProvider'))) el.value = aic.provider;
    if ((el = document.getElementById('stAiModel'))) el.value = aic.model;
    var aiStat = document.getElementById('stAiStatus');
    if (aiStat) { delete aiStat.dataset.msg; aiStat.textContent = ''; aiStat.style.color = ''; }
    aiUpdateFootNote();
    var sv = document.getElementById('stVersion');
    if (sv) sv.textContent = 'SportWire Studio · версия ' + APP_VERSION;
    var svb = document.getElementById('statVersion');
    if (svb) svb.textContent = 'v' + APP_VERSION;
  }
  function openSettingsModal() {
    var dlg = document.getElementById('settingsModal');
    if (!dlg) return;
    syncSettingsModal();
    dlg.hidden = false;
  }
  function closeSettingsModal() {
    var dlg = document.getElementById('settingsModal');
    if (dlg) dlg.hidden = true;
  }
  function resetAppSettings() {
    appSettings.showGrid = DEFAULT_SETTINGS.showGrid;
    appSettings.showWirePaths = DEFAULT_SETTINGS.showWirePaths;
    appSettings.principalColoredWires = DEFAULT_SETTINGS.principalColoredWires;
    appSettings.autosave = DEFAULT_SETTINGS.autosave;
    appSettings.theme = DEFAULT_SETTINGS.theme;
    appSettings.wireGauge = DEFAULT_SETTINGS.wireGauge;
    appSettings.wireColor = DEFAULT_SETTINGS.wireColor;
    appSettings.wireStripe = '';
    appSettings.ai = { key: '', base: '', provider: '', model: '' };
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(appSettings)); } catch (e) { }
    applySettingsToRuntime();
    renderAll();
    syncSettingsModal();
    toast('Настройки сброшены', 'ok');
  }
  (function bindSettingsUi() {
    var dlg = document.getElementById('settingsModal');
    if (!dlg) return;
    var btn = document.getElementById('btnSettings');
    if (btn) btn.addEventListener('click', openSettingsModal);
    var thb = document.getElementById('btnTheme');
    if (thb) thb.addEventListener('click', function () { setTheme(appSettings.theme === 'light' ? 'dark' : 'light'); });
    var ths = document.getElementById('stTheme');
    if (ths) ths.addEventListener('change', function () { setTheme(ths.value); });
    function persist() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(appSettings)); } catch (e) { } }
    dlg.addEventListener('click', function (e) {
      if (e.target === dlg || (e.target.closest && e.target.closest('#stClose,#stDone'))) closeSettingsModal();
    });
    var grid = document.getElementById('stShowGrid');
    if (grid) grid.addEventListener('change', function () {
      appSettings.showGrid = !!grid.checked;
      persist();
      applySettingsToRuntime();
    });
    var paths = document.getElementById('stShowWirePaths');
    if (paths) paths.addEventListener('change', function () {
      appSettings.showWirePaths = !!paths.checked;
      persist();
      applySettingsToRuntime();
      renderAll();
    });
    var pcol = document.getElementById('stPrincipalColorWires');
    if (pcol) pcol.addEventListener('change', function () {
      appSettings.principalColoredWires = !!pcol.checked;
      persist();
      applySettingsToRuntime();
      renderAll();
    });
    var auto = document.getElementById('stAutosave');
    if (auto) auto.addEventListener('change', function () {
      appSettings.autosave = !!auto.checked;
      persist();
      if (!appSettings.autosave) clearTimeout(scheduleAutosave._t);
      else if (projectDirty) scheduleAutosave();
      renderStatus();
    });
    var gsel = document.getElementById('stWireGauge');
    if (gsel) gsel.addEventListener('change', function () { setWireSpec(parseFloat(gsel.value), null, undefined); });
    var csel = document.getElementById('stWireColor');
    if (csel) csel.addEventListener('change', function () { setWireSpec(null, csel.value, undefined); });
    var ssel = document.getElementById('stWireStripe');
    if (ssel) ssel.addEventListener('change', function () { setWireSpec(null, null, ssel.value); });
    var reset = document.getElementById('stReset');
    if (reset) reset.addEventListener('click', function () {
      if (!reset.dataset.armed) {
        reset.dataset.armed = '1';
        reset.textContent = 'Нажмите ещё раз для сброса';
        setTimeout(function () {
          if (reset.isConnected && reset.dataset.armed) { delete reset.dataset.armed; reset.textContent = 'Сбросить настройки'; }
        }, 2600);
        return;
      }
      resetAppSettings();
    });
  })();

  /* ===================== внутренняя библиотека проектов ===================== */
  function cloneData(obj) { return JSON.parse(JSON.stringify(obj)); }
  function loadProjectRecords() {
    var raw = null;
    try { raw = localStorage.getItem(PROJECTS_KEY); } catch (e) { }
    if (!raw) return [];
    try {
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      return arr.filter(function (r) { return r && r.id && r.data && r.data.v; });
    } catch (e) { return []; }
  }
  function saveProjectRecords(arr) {
    try { localStorage.setItem(PROJECTS_KEY, JSON.stringify(arr || [])); return true; } catch (e) { return false; }
  }
  function saveCurrentProjectId(id) {
    try { if (id) localStorage.setItem(CUR_ID_KEY, id); else localStorage.removeItem(CUR_ID_KEY); } catch (e) { }
  }
  function findProjectRecord(arr, id) {
    if (!id) return null;
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
    return null;
  }
  function fmtProjectDate(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return p(d.getDate()) + '.' + p(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function uniqueProjectTitle(base, arr) {
    base = String(base || 'Проект').trim() || 'Проект';
    var used = {};
    arr.forEach(function (r) { used[String(r.title || '').trim()] = true; });
    if (!used[base]) return base;
    var n = 2;
    while (used[base + ' (' + n + ')']) n++;
    return base + ' (' + n + ')';
  }
  function buildProjectPreviewSvg(obj) {
    if (!obj || !obj.components || !obj.components.length) return '';
    var prev = project;
    try { project = obj; return buildPrintSVG(); }
    catch (e) { return ''; }
    finally { project = prev; }
  }
  function generateProjectPreview(obj, cb) {
    var svg = buildProjectPreviewSvg(obj);
    if (!svg) { cb(''); return; }
    var blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var img = new Image();
    img.onload = function () {
      try {
        var m = /viewBox="(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+)"/.exec(svg);
        var vw = m ? parseFloat(m[3]) : (img.naturalWidth || 800);
        var vh = m ? parseFloat(m[4]) : (img.naturalHeight || 500);
        var cw = 480, ch = 270;
        var cnv = document.createElement('canvas'); cnv.width = cw; cnv.height = ch;
        var ctx = cnv.getContext('2d');
        ctx.fillStyle = '#f4f7fa'; ctx.fillRect(0, 0, cw, ch);
        var sc = Math.min((cw - 18) / vw, (ch - 18) / vh);
        var dw = vw * sc, dh = vh * sc;
        ctx.drawImage(img, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
        URL.revokeObjectURL(url);
        cb(cnv.toDataURL('image/jpeg', 0.72));
      } catch (e) { URL.revokeObjectURL(url); cb(''); }
    };
    img.onerror = function () { URL.revokeObjectURL(url); cb(''); };
    img.src = url;
  }
  var PM_CAT_COLORS = {
    'Питание': '#ff8a4d', 'Коммутация': '#ffd166', 'Управление': '#4db6ff', 'Исполнители': '#b99aff',
    'Датчики': '#39d98a', 'Пассивные элементы': '#9aa4ad', 'Соединитель': '#ff9a4d', 'Пользовательские': '#31d0aa'
  };
  function pmCompBox(c) {
    var d = LIB[c.type];
    if (!d) return { w: 90, h: 44 };
    if (d.face && (d.table || d.grid)) {
      if (c && LIB[c.type]) return { w: compW(c), h: compH(c) };
      var rows = d.pins ? d.pins.length : 4;
      return { w: d.w || 160, h: FACE_TOP + rows * FACE_ROW_H + FACE_BOTTOM };
    }
    return { w: d.w || 80, h: d.h || 40 };
  }
  function pmPinPoint(c, pid) {
    var d = LIB[c.type]; if (!d) return null;
    var pin = null, idx = -1;
    for (var i = 0; i < d.pins.length; i++) if (d.pins[i].id === pid) { pin = d.pins[i]; idx = i; break; }
    if (!pin) return null;
    if (d.face && (d.table || d.grid)) {
      if (d.grid) return { x: c.x + (pin.x || 0), y: c.y + (pin.y || 0) };
      var b = pmCompBox(c);
      var lr = facePinRow(c, d, pid);
      if (lr) return { x: c.x + b.w - FACE_PIN_INSET, y: c.y + lr.top + lr.h / 2 };
      return { x: c.x + b.w - FACE_PIN_INSET, y: c.y + FACE_TOP + idx * FACE_ROW_H + FACE_ROW_H / 2 };
    }
    if (d.panel) {
      var side = (c.pinSides && c.pinSides[pin.id]) || 'R';
      return { x: c.x + (side === 'L' ? 0 : (d.w || 200)), y: c.y + 50 + idx * 15 + 7.5 };
    }
    return { x: c.x + (pin.x || 0), y: c.y + (pin.y || 0) };
  }
  function projectMiniSvg(p) {
    if (!p || !p.components || !p.components.length) return '';
    var minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    p.components.forEach(function (c) {
      var b = pmCompBox(c), d = LIB[c.type];
      minx = Math.min(minx, c.x); miny = Math.min(miny, c.y);
      if (d && d.face && c.showPin) { var ip = pinIlloPos(c); miny = Math.min(miny, ip.y); }
      maxx = Math.max(maxx, c.x + b.w); maxy = Math.max(maxy, c.y + b.h);
    });
    if (minx === Infinity) return '';
    var pad = Math.max(40, Math.round(Math.max(maxx - minx, maxy - miny) * 0.06));
    var x0 = minx - pad, y0 = miny - pad, vw = Math.max(200, maxx - minx + pad * 2), vh = Math.max(140, maxy - miny + pad * 2);
    var s = '<svg class="pm-mini" viewBox="' + round1(x0) + ' ' + round1(y0) + ' ' + round1(vw) + ' ' + round1(vh) + '" preserveAspectRatio="xMidYMid meet">';
    s += '<rect x="' + round1(x0) + '" y="' + round1(y0) + '" width="' + round1(vw) + '" height="' + round1(vh) + '" fill="#0c131b"/>';
    var fsRef = Math.max(9, Math.round(Math.min(vw, vh) * 0.032));
    var fsName = Math.max(7, Math.round(fsRef * 0.78));
    (p.wires || []).forEach(function (w) {
      if (!w.a || !w.b || !w.a.c || !w.b.c) return;
      var ca = null, cb = null;
      p.components.forEach(function (c) { if (c.id === w.a.c) ca = c; if (c.id === w.b.c) cb = c; });
      if (!ca || !cb) return;
      var a = pmPinPoint(ca, w.a.p), b = pmPinPoint(cb, w.b.p);
      if (!a || !b) return;
      s += '<line x1="' + round1(a.x) + '" y1="' + round1(a.y) + '" x2="' + round1(b.x) + '" y2="' + round1(b.y) + '" stroke="' + (w.color || '#c62828') + '" stroke-width="' + round1(Math.max(1.5, fsRef * 0.16)) + '" stroke-linecap="round" opacity=".95"/>';
    });
    p.components.forEach(function (c) {
      var d = LIB[c.type], b = pmCompBox(c);
      var col = d ? (PM_CAT_COLORS[d.cat] || '#7f93a8') : '#7f93a8';
      if (d && d.series) col = '#ff9a4d';
      s += '<rect x="' + round1(c.x) + '" y="' + round1(c.y) + '" width="' + round1(b.w) + '" height="' + round1(b.h) + '" rx="' + round1(Math.max(4, fsRef * 0.5)) + '" fill="#16222e" stroke="' + col + '" stroke-width="' + round1(Math.max(1.2, fsRef * 0.13)) + '"/>';
      s += '<text x="' + round1(c.x + 8) + '" y="' + round1(c.y + fsRef * 1.25) + '" fill="#e8eff7" font-family="Segoe UI,Inter,Arial,sans-serif" font-size="' + fsRef + '" font-weight="700">' + esc(c.ref || '') + '</text>';
      if (c.name) s += '<text x="' + round1(c.x + 8) + '" y="' + round1(c.y + fsRef * 2.3) + '" fill="#93a6ba" font-family="Segoe UI,Inter,Arial,sans-serif" font-size="' + fsName + '">' + esc(String(c.name).slice(0, 18)) + '</text>';
    });
    s += '</svg>';
    return s;
  }
  function saveProject(opts) {
    opts = opts || {};
    if (editingPrincipalPage()) savePrincipalView();
    var rootP = canonicalProject();
    var name = (rootP.title || '').trim() || 'Новый проект';
    if (rootP.title !== name) { rootP.title = name; $('#projTitle').value = name; }
    var recs = loadProjectRecords();
    var rec = findProjectRecord(recs, currentProjectId);
    var now = new Date().toISOString();
    var isNew = false;
    if (!rec) {
      isNew = true;
      rec = { id: uid('p'), created: now, preview: null };
      recs.unshift(rec);
    }
    var data = cloneData(rootP);
    rec.title = name;
    rec.car = rootP.car || '';
    rec.author = rootP.author || '';
    rec.updated = now;
    rec.data = data;
    if (!data.components || !data.components.length) rec.preview = null;
    var ok = saveProjectRecords(recs);
    if (!ok) {
      toast('Не удалось сохранить проект: недостаточно места в хранилище', 'err');
      return null;
    }
    if (isNew) { currentProjectId = rec.id; saveCurrentProjectId(rec.id); }
    projectDirty = false;
    renderStatus();
    if (data.components && data.components.length) {
      var recId = rec.id;
      generateProjectPreview(data, function (url) {
        if (!url) return;
        var arr = loadProjectRecords(), r = findProjectRecord(arr, recId);
        if (!r) return;
        r.preview = url;
        saveProjectRecords(arr);
        var pm = $('#projectsModal');
        if (pm && !pm.hidden) renderProjectsGrid();
      });
    }
    if (opts.notify !== false) toast('Проект «' + name + '» сохранён', 'ok');
    var pmEl = $('#projectsModal');
    if (pmEl && !pmEl.hidden) { renderProjectsStatus(); renderProjectsGrid(); }
    return rec;
  }
  function saveCurrentIfNeeded() {
    var rootP = canonicalProject();
    if (!projectDirty && currentProjectId) return false;
    if (!currentProjectId && !rootHasAnyContent(rootP)) return false;
    saveProject({ notify: false });
    return true;
  }
  function createNewProject(title) {
    saveCurrentIfNeeded();
    var recs = loadProjectRecords();
    var nm = uniqueProjectTitle((title || '').trim() || 'Новый проект', recs);
    hostProject = null;
    project = newProject();
    project.title = nm;
    $('#projTitle').value = nm;
    state.sel = {}; state.wireDraft = null; state.bendDraft = null; state.harnessDraft = null; state.hover = null; state.spaceDown = false;
    state.pageRenaming = null; state.ptDrag = null;
    state.viewMode = 'schem';
    document.querySelectorAll('.view-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.view === 'schem'); });
    document.body.classList.remove('mode-harness', 'mode-3d', 'mode-principal');
    closeHPinout();
    closeRightPanel();
    state.hStack = []; state.hIndex = -1;
    currentProjectId = null; saveCurrentProjectId(null);
    pushHistory();
    renderAll();
    fitView();
    saveProject({ notify: false });
    try { localStorage.setItem(KEY, serialize()); } catch (e) { }
    closeProjectsModal();
    toast('Создан проект «' + nm + '»', 'ok');
  }
  function applyLoaded(obj, opts) {
    if (!(obj && obj.v && Array.isArray(obj.components))) throw new Error('bad');
    hostProject = null;
    project = obj;
    if (!project.wires) project.wires = [];
    if (project.snap === undefined) project.snap = true;
    migrateProject();
    state.sel = {}; state.wireDraft = null; state.bendDraft = null; state.harnessDraft = null; state.hover = null;
    state.pageRenaming = null; state.ptDrag = null;
    state.viewMode = 'schem';
    document.querySelectorAll('.view-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.view === 'schem'); });
    document.body.classList.remove('mode-harness', 'mode-3d', 'mode-principal');
    closeHPinout();
    closeRightPanel();
    $('#projTitle').value = project.title || '';
    state.hStack = []; state.hIndex = -1;
    currentProjectId = (opts && opts.projectId) ? opts.projectId : null;
    saveCurrentProjectId(currentProjectId);
    pushHistory();
    projectDirty = !currentProjectId;
    try { localStorage.setItem(KEY, serialize()); } catch (e) { }
    renderAll();
    fitView();
    renderStatus();
  }
  function openProjectRecord(id) {
    var recs = loadProjectRecords(), rec = findProjectRecord(recs, id);
    if (!rec) { toast('Проект не найден', 'err'); return; }
    if (currentProjectId === id) { closeProjectsModal(); return; }
    var prevSaved = saveCurrentIfNeeded();
    var obj;
    try { obj = cloneData(rec.data); } catch (e) { toast('Не удалось открыть проект', 'err'); return; }
    try { applyLoaded(obj, { projectId: rec.id }); }
    catch (e) { toast('Не удалось открыть проект', 'err'); return; }
    closeProjectsModal();
    toast('Открыт проект «' + (project.title || rec.title || '') + '»' + (prevSaved ? ' · предыдущий сохранён' : ''), 'ok');
  }
  function importProjectText(text, name) {
    var obj;
    try { obj = JSON.parse(text); } catch (e) { toast('Не удалось открыть файл', 'err'); return; }
    if (!(obj && obj.v && Array.isArray(obj.components))) { toast('Не удалось открыть файл', 'err'); return; }
    saveCurrentIfNeeded();
    if (!obj.title || !String(obj.title).trim()) obj.title = String(name || 'Импортированный проект').replace(/\.(swproj|json)$/i, '');
    obj.title = uniqueProjectTitle(obj.title, loadProjectRecords());
    try { applyLoaded(obj); } catch (e) { toast('Не удалось открыть файл', 'err'); return; }
    saveProject({ notify: false });
    closeProjectsModal();
    toast('Импортирован проект «' + project.title + '»', 'ok');
  }
  function importProjectFile() {
    if (HOST.available) {
      HOST.call('open', {}).then(function (d) {
        if (!d || !d.content) return;
        importProjectText(d.content, basename(d.path));
      }).catch(function (e) { if (e && e.message !== 'Отменено') toast(e.message, 'err'); });
    } else {
      var inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.swproj,.json,application/json';
      inp.onchange = function () {
        var f = inp.files[0]; if (!f) return;
        var rd = new FileReader();
        rd.onload = function () { importProjectText(rd.result, f.name); };
        rd.onerror = function () { toast('Не удалось открыть файл', 'err'); };
        rd.readAsText(f);
      };
      inp.click();
    }
  }
  function exportProjectFile() {
    saveFile(projName() + '.swproj', JSON.stringify(canonicalProject(), null, 2), 0);
  }
  function duplicateProjectRecord(id) {
    var arr = loadProjectRecords(), rec = findProjectRecord(arr, id);
    if (!rec) return;
    var now = new Date().toISOString();
    var title = uniqueProjectTitle((rec.title || 'Проект') + ' (копия)', arr);
    var copy = cloneData(rec);
    copy.id = uid('p');
    copy.title = title;
    copy.created = now;
    copy.updated = now;
    if (copy.data) copy.data.title = title;
    arr.unshift(copy);
    if (saveProjectRecords(arr)) {
      renderProjectsGrid(); renderProjectsStatus();
      toast('Создана копия: «' + title + '»', 'ok');
    } else toast('Не удалось создать копию: недостаточно места', 'err');
  }
  function deleteProjectRecord(id) {
    var arr = loadProjectRecords(), rec = findProjectRecord(arr, id);
    if (!rec) return;
    arr = arr.filter(function (r) { return r.id !== id; });
    if (!saveProjectRecords(arr)) { toast('Не удалось удалить проект', 'err'); return; }
    if (currentProjectId === id) {
      currentProjectId = null;
      saveCurrentProjectId(null);
      projectDirty = true;
      renderStatus();
    }
    renderProjectsGrid(); renderProjectsStatus();
    toast('Проект «' + (rec.title || '') + '» удалён', 'ok');
  }
  var pmDeleteArmed = null;
  function renderProjectsStatus() {
    var el = $('#pmStatusLine'); if (!el) return;
    var rec = findProjectRecord(loadProjectRecords(), currentProjectId);
    var txt = 'Текущий проект: <b>' + esc(canonicalProject().title || 'Новый проект') + '</b>';
    if (currentProjectId && rec && !projectDirty) txt += ' · сохранён в проектах (' + esc(fmtProjectDate(rec.updated)) + ')';
    else if (currentProjectId && rec) txt += ' · есть несохранённые изменения';
    else txt += ' · ещё не сохранён в проекты';
    el.innerHTML = txt;
  }
  function pmEmptyPreview() {
    return '<div class="pm-thumb-empty">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M12 11v5M9.5 13.5h5"/></svg>' +
      '<span>Пустой проект<br>Откройте и добавьте компоненты</span></div>';
  }
  function renderProjectsGrid() {
    var grid = $('#pmGrid'); if (!grid) return;
    var q = ($('#pmSearch').value || '').trim().toLowerCase();
    var arr = loadProjectRecords();
    arr.sort(function (a, b) { return String(b.updated || '').localeCompare(String(a.updated || '')); });
    var filtered = arr.filter(function (r) {
      if (!q) return true;
      var d = r.data || {};
      return ((r.title || '') + ' ' + (r.car || '') + ' ' + (r.author || '') + ' ' + fmtProjectDate(r.updated) + ' ' + ((d.components || []).length + ' ' + (d.wires || []).length)).toLowerCase().indexOf(q) >= 0;
    });
    var html = '';
    filtered.forEach(function (rec) {
      var d = rec.data || {};
      var nComp = (d.components || []).length, nWire = (d.wires || []).length;
      var active = rec.id === currentProjectId;
      var prev;
      if (rec.preview) prev = '<img src="' + esc(rec.preview) + '" alt="Превью проекта">';
      else { var mini = projectMiniSvg(d); prev = mini || pmEmptyPreview(); }
      var meta = [];
      if (rec.car) meta.push(esc(rec.car));
      if (rec.author) meta.push(esc(rec.author));
      var armed = pmDeleteArmed && pmDeleteArmed.id === rec.id;
      html += '<div class="pm-item' + (active ? ' active' : '') + '" data-pm-id="' + esc(rec.id) + '">' +
        '<div class="pm-thumb">' + prev +
          '<div class="pm-badges">' + (active ? '<span class="pm-badge current">Открыт</span>' : '') +
            '<span class="pm-badge">' + nComp + ' комп. · ' + nWire + ' пров.</span></div>' +
          '<div class="pm-badge pm-binfo">изм. ' + esc(fmtProjectDate(rec.updated)) + '</div>' +
        '</div>' +
        '<div class="pm-info">' +
          '<div class="pm-title">' + esc(rec.title || d.title || 'Проект') + '</div>' +
          '<div class="pm-meta">' + (meta.length ? meta.join(' · ') : 'Автомобиль не указан') + '</div>' +
          '<div class="pm-meta"><b>' + nComp + '</b> компонентов · <b>' + nWire + '</b> проводов</div>' +
          '<div class="pm-actions">' +
            '<button class="btn primary pm-open" data-pm-open="' + esc(rec.id) + '">' + (active ? 'Открыт' : 'Открыть') + '</button>' +
            '<button class="btn ghost" data-pm-dup="' + esc(rec.id) + '" title="Создать копию проекта">Копия</button>' +
            '<button class="btn danger' + (armed ? ' pm-del-armed' : '') + '" data-pm-del="' + esc(rec.id) + '" title="' + (armed ? 'Нажмите ещё раз для удаления' : 'Удалить проект') + '">' + (armed ? 'Точно?' : 'Удалить') + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    });
    if (!filtered.length) {
      html = '<div class="pm-empty">' + (q ? 'Проекты не найдены — измените запрос поиска.' : 'Сохранённых проектов пока нет.<br>Введите название сверху и нажмите «+ Создать проект» или сохраните текущий проект.') + '</div>';
    }
    grid.innerHTML = html;
    var cnt = $('#pmCount'); if (cnt) cnt.textContent = 'Проектов: ' + arr.length + (q ? ' · найдено: ' + filtered.length : '');
  }
  function openProjectsModal(focusNew) {
    var m = $('#projectsModal'); if (!m) return;
    m.hidden = false;
    pmDeleteArmed = null;
    $('#pmSearch').value = '';
    $('#pmNewTitle').value = '';
    renderProjectsStatus();
    renderProjectsGrid();
    setTimeout(function () {
      if (focusNew) $('#pmNewTitle').focus(); else $('#pmSearch').focus();
    }, 30);
  }
  function closeProjectsModal() {
    var m = $('#projectsModal'); if (m) m.hidden = true;
    pmDeleteArmed = null;
  }
  (function bindProjectsModal() {
    var modal = $('#projectsModal'); if (!modal) return;
    $('#pmClose').addEventListener('click', closeProjectsModal);
    modal.addEventListener('click', function (e) { if (e.target === modal) closeProjectsModal(); });
    $('#pmCreate').addEventListener('click', function () { createNewProject($('#pmNewTitle').value); });
    $('#pmNewTitle').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); createNewProject($('#pmNewTitle').value); } });
    $('#pmSaveCurrent').addEventListener('click', function () { saveProject(); });
    $('#pmImport').addEventListener('click', importProjectFile);
    $('#pmExport').addEventListener('click', exportProjectFile);
    $('#pmSearch').addEventListener('input', renderProjectsGrid);
    $('#pmGrid').addEventListener('click', function (e) {
      var del = e.target.closest('[data-pm-del]');
      if (del) {
        e.stopPropagation();
        var did = del.getAttribute('data-pm-del');
        if (pmDeleteArmed && pmDeleteArmed.id === did) {
          clearTimeout(pmDeleteArmed.t);
          pmDeleteArmed = null;
          deleteProjectRecord(did);
        } else {
          if (pmDeleteArmed) clearTimeout(pmDeleteArmed.t);
          pmDeleteArmed = { id: did, t: setTimeout(function () { pmDeleteArmed = null; if (!$('#projectsModal').hidden) renderProjectsGrid(); }, 2800) };
          renderProjectsGrid();
        }
        return;
      }
      var dup = e.target.closest('[data-pm-dup]');
      if (dup) { e.stopPropagation(); duplicateProjectRecord(dup.getAttribute('data-pm-dup')); return; }
      var item = e.target.closest('.pm-item');
      if (item) openProjectRecord(item.getAttribute('data-pm-id'));
    });
  })();
  function normPinName(s) {
    return String(s == null ? '' : s).replace(/A/g, 'А').replace(/a/g, 'а').trim();
  }
  function snapProjectToGrid() {
    var changed = 0;
    function snapPt(o) {
      if (!o || typeof o.x !== 'number' || typeof o.y !== 'number') return false;
      var nx = snap(o.x), ny = snap(o.y);
      if (nx !== o.x || ny !== o.y) { o.x = nx; o.y = ny; return true; }
      return false;
    }
    (project.components || []).forEach(function (c) {
      var nx = snap(c.x), ny = snap(c.y);
      var dx = nx - c.x, dy = ny - c.y;
      if (dx || dy) { c.x = nx; c.y = ny; changed++; }
      if (c.pinPos && typeof c.pinPos.x === 'number' && typeof c.pinPos.y === 'number') {
        var px = snap(c.pinPos.x + dx), py = snap(c.pinPos.y + dy);
        if (px !== c.pinPos.x || py !== c.pinPos.y) { c.pinPos = { x: px, y: py }; changed++; }
        var defp = LIB[c.type];
        if (defp && defp.face && !defp.grid) {
          var isz = pinIlloSize(defp), cw = compW(c), ch = compH(c);
          if (px < c.x + cw && px + isz.w > c.x && py < c.y + ch && py + isz.h > c.y) {
            delete c.pinPos; changed++;
          }
        }
      }
      if (c.p3) {
        var p3x = snap(c.p3.x), p3y = Math.max(0, snap(c.p3.y)), p3z = snap(c.p3.z);
        if (p3x !== c.p3.x || p3y !== c.p3.y || p3z !== c.p3.z) { c.p3 = { x: p3x, y: p3y, z: p3z }; changed++; }
      }
    });
    (project.wires || []).forEach(function (w) {
      if (Array.isArray(w.bends)) {
        w.bends.forEach(function (b) { if (snapPt(b)) changed++; });
      }
      if (w.bend && snapPt(w.bend)) changed++;
      if (w.a && w.a.w && snapPt(w.a)) changed++;
      if (w.b && w.b.w && snapPt(w.b)) changed++;
      if (typeof w.offset === 'number') {
        var no = snap(w.offset);
        if (no !== w.offset) { w.offset = no; changed++; }
      }
    });
    if (project.harness) {
      Object.keys(project.harness.pos || {}).forEach(function (id) {
        if (snapPt(project.harness.pos[id])) changed++;
      });
      (project.harness.nodes || []).forEach(function (n) { if (snapPt(n)) changed++; });
    }
    return changed;
  }
  function migrateProject() {
    var changed = 0;
    ensurePrincipal(project);
    (project.components || []).forEach(function (c) {
      var def = LIB[c.type];
      if (!def || !def.legacyPinDefaults || !c.pinNames || !def.pinDefaults) return;
      Object.keys(def.legacyPinDefaults).forEach(function (pid) {
        var oldName = def.legacyPinDefaults[pid];
        var newName = def.pinDefaults[pid];
        if (newName == null) return;
        if (normPinName(c.pinNames[pid]) === normPinName(oldName) && c.pinNames[pid] !== newName) {
          c.pinNames[pid] = newName;
          changed++;
        }
      });
    });
    if (project.harness && Array.isArray(project.harness.segments) && project.harness.segments.length && !project.harness.rot) {
      ensureHarness();
      harnessAutoOrient(null, true);
    }
    if (Array.isArray(project.wires) && project.wires.length) changed += syncWirePinNames();
    if (project.gridV !== GRID_VERSION) {
      changed += snapProjectToGrid();
      project.gridV = GRID_VERSION;
      changed++;
    }
    changed += autoSeparateExistingWires();
    if (project.principal) changed += principalAutoSeparateExistingLinks(project.principal);
    return changed;
  }

  /* ===================== export / print ===================== */
  var PX = '.print-svg ';
  var PRINT_CSS =
    PX + '.sheet{fill:#ffffff}' +
    PX + '.s-line{stroke:#1a1f26;stroke-width:1.6;fill:none;stroke-linecap:round;stroke-linejoin:round}' +
    PX + '.s-fill{fill:#ffffff;stroke:#1a1f26;stroke-width:1.6;stroke-linejoin:round}' +
    PX + '.s-box{fill:#ffffff;stroke:#1a1f26;stroke-width:1.4}' +
    PX + '.s-accent{stroke:#b34700;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}' +
    PX + '.s-dim{stroke:#46525c;stroke-width:1.2;fill:none;stroke-linecap:round}' +
    PX + '.s-text{fill:#1a1f26;font-size:9px;font-family:Segoe UI,Inter,system-ui,sans-serif;font-weight:600}' +
    PX + '.s-text-sm{fill:#3a444d;font-size:7.5px;font-family:Segoe UI,Inter,system-ui,sans-serif}' +
    PX + '.s-hint{font-size:9px;fill:#5d6a74}' +
    PX + '.pin-dot{fill:#ffffff;stroke:#b34700;stroke-width:1.4}' +
    PX + '.pin-lbl{fill:#3a444d;font-size:7.5px;font-family:Segoe UI,Inter,system-ui,sans-serif}' +
    PX + '.panel-bg{fill:#ffffff;stroke:#1a1f26;stroke-width:1.2}' +
    PX + '.panel-sep{stroke:#b9c4cf}' +
    PX + '.panel-ref{fill:#11161c;font-size:11px;font-weight:700;font-family:Segoe UI,Inter,system-ui,sans-serif}' +
    PX + '.panel-name{fill:#4a5560;font-size:8.5px;font-family:Segoe UI,Inter,system-ui,sans-serif}' +
    PX + '.panel-num{fill:#4a5560;font-size:8px;font-family:Segoe UI,Inter,system-ui,sans-serif}' +
    PX + '.panel-pinname{fill:#1a1f26;font-size:8.5px;font-family:Segoe UI,Inter,system-ui,sans-serif}' +
    PX + '.panel-leader{stroke:#9aa5b0}' +
    PX + '.c-name{fill:#11161c;font-size:10.5px;font-family:Segoe UI,Inter,system-ui,sans-serif;font-weight:600}' +
    PX + '.c-name-bg{fill:#ffffff}' +
    PX + '.c-ref{fill:#4a5560;font-size:9px;font-family:Segoe UI,Inter,system-ui,sans-serif}' +
    PX + '.wire .hit{stroke:none;fill:none}' +
    PX + '.wire .halo{stroke:none;fill:none}' +
    PX + '.wire .line{fill:none;stroke-linecap:round;stroke-linejoin:round}' +
    PX + '.wire .line2{fill:none;stroke-linecap:butt}' +
    PX + '.wire .wlabel-bg{fill:#ffffff;stroke:#9aa5b0}' +
    PX + '.wire .wlabel{fill:#11161c;font-size:8.5px;font-family:Segoe UI,Inter,system-ui,sans-serif}';

  function buildPrintSVG() {
    var bb = contentBBox();
    if (!bb) { bb = { x: 0, y: 0, w: 600, h: 400 }; }
    var pad = 44;
    var headPad = 30;
    var x0 = Math.floor(bb.x - pad), y0 = Math.floor(bb.y - pad - headPad);
    var W = Math.max(300, Math.ceil(bb.w + pad * 2)), H = Math.max(200, Math.ceil(bb.h + pad * 2 + headPad));
    var wires = project.wires.map(function (w) { return wireSVG(w, true); }).join('');
    var comps = project.components.map(function (c) { return compSVG(c, true); }).join('');
    var printRoot = canonicalProject();
    var printTitle = (printRoot.title || '') + (editingPrincipalPage() ? ' — ' + (project.name || project.title || '') : '');
    var titleEl = '<text x="' + (bb.x + pad) + '" y="' + (y0 + 22) + '" style="font-family:Segoe UI,Inter,system-ui,sans-serif;font-size:13px;font-weight:700;fill:#1a1f26">' + esc(printTitle) + (printRoot.car ? ' — ' + esc(printRoot.car) : '') + '</text>';
    var metaEl = '<text x="' + (bb.x + bb.w + pad - 8) + '" y="' + (y0 + 22) + '" text-anchor="end" style="font-family:Segoe UI,Inter,system-ui,sans-serif;font-size:10px;fill:#4a5560">' + new Date().toLocaleDateString() + (printRoot.author ? ' · ' + esc(printRoot.author) : '') + '</text>';

    var sum = wireSummary();
    var lines = sum.groups.map(function (g) {
      return 'ПВАМ ' + gaugeLabel(g.gauge) + ' · ' + g.colorName + ' — ' + g.count + ' шт · ' + fmtN(g.meters, 1) + ' м · ' + fmtN(g.cost, 0) + ' ₽';
    });
    var extraH = lines.length ? 34 + lines.length * 13 : 0;
    var H2 = H + extraH;
    var summaryEl = '';
    if (lines.length) {
      var sy = bb.y + bb.h + 46;
      summaryEl += '<text x="' + (bb.x + pad) + '" y="' + sy + '" style="font-family:Segoe UI,Inter,system-ui,sans-serif;font-size:11px;font-weight:700;fill:#1a1f26">Материалы проводки</text>';
      lines.forEach(function (l, i) {
        summaryEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 15 + i * 13) + '" style="font-family:Segoe UI,Inter,system-ui,sans-serif;font-size:9px;fill:#2a3138">' + esc(l) + '</text>';
      });
      summaryEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 17 + lines.length * 13) + '" style="font-family:Segoe UI,Inter,system-ui,sans-serif;font-size:9.5px;font-weight:700;fill:#1a1f26">Итого: ' + fmtN(sum.meters, 1) + ' м · ' + fmtN(sum.cost, 0) + ' ₽' + (sum.purchase > sum.cost + 0.5 ? ' (с мин. заказом ' + fmtN(sum.purchase, 0) + ' ₽)' : '') + '</text>';
      summaryEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 31 + lines.length * 13) + '" style="font-family:Segoe UI,Inter,system-ui,sans-serif;font-size:8px;fill:#5a6570">ПВАМ, медь, ПВХ · цены snabcable.ru на ' + WIRE_PRICE_DATE + ' · запас ' + (project.margin == null ? 15 : project.margin) + '% · масштаб ' + (project.scale == null ? 5 : project.scale) + ' мм/px</text>';
    }

    return '<svg class="print-svg" xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H2 + '" viewBox="' + x0 + ' ' + y0 + ' ' + W + ' ' + H2 + '">' +
      '<style>' + PRINT_CSS + '</style>' +
      '<rect class="sheet" x="' + x0 + '" y="' + y0 + '" width="' + W + '" height="' + H2 + '"/>' +
      titleEl + metaEl +
      wires + comps + summaryEl +
      '</svg>';
  }
  function buildPrincipalPrintSVG() {
    var page = project;
    principalRefreshSplices(page);
    var sheet = principalSheetSvg(page, true) + principalPinoutZoneSvg(page, true);
    var links = (page.links || []).map(function (l) { return principalLinkSvg(page, l, true); }).join('');
    var blocks = (page.components || []).map(function (c) { return principalBlockSvg(page, c, true); }).join('');
    return '<svg class="print-svg a4-print" xmlns="http://www.w3.org/2000/svg" width="' + P_SHEET_W + '" height="' + P_SHEET_H + '" viewBox="0 0 ' + P_SHEET_W + ' ' + P_SHEET_H + '">' +
      '<style>' + PRINT_CSS + '.p-link-hit,.p-edge-zone,.p-handles{display:none}</style>' +
      sheet + links + principalSplicesSvg(page, true) + principalBreaksSvg(page, true) + blocks + '</svg>';
  }
  var HARNESS_PRINT_CSS =
    '.h-print .h-node rect{fill:#ffffff;stroke:#1a1f26;stroke-width:1.2}' +
    '.h-print .h-ref{fill:#11161c;font-size:11px;font-weight:700;font-family:Segoe UI,Inter,system-ui,sans-serif}' +
    '.h-print .h-name{fill:#4a5560;font-size:8.5px;font-family:Segoe UI,Inter,system-ui,sans-serif}' +
    '.h-print .h-seg{stroke:#1a1f26;stroke-linecap:round;fill:none}' +
    '.h-print .h-braid-bg{fill:#ffffff;stroke:#1a1f26;stroke-width:1.1}' +
    '.h-print .h-braid-outline{stroke:#66717c;stroke-width:.7}' +
    '.h-print .h-point circle.core{fill:#ffffff;stroke:#b34700;stroke-width:2}' +
    '.h-print .h-point circle.dot{fill:#b34700}' +
    '.h-print .h-badge rect{fill:#ffffff;stroke:#9aa5b0}' +
    '.h-print .h-badge text{fill:#11161c;font-size:8.5px;font-family:Segoe UI,Inter,system-ui,sans-serif}' +
    '.h-print .h-conn-ab{fill:#3a444d;font-size:7.4px;font-family:Segoe UI,Inter,system-ui,sans-serif}' +
    '.h-print .h-conn-title{fill:#11161c;font-size:10px;font-weight:600;font-family:Segoe UI,Inter,system-ui,sans-serif}' +
    '.h-print .h-node-hit{display:none}' +
    '.h-print .h-conn-stub{stroke:#9aa5b0;stroke-opacity:.85}' +
    '.h-print .h-conn-dot{fill:#9aa5b0}';

  function buildHarnessSVG() {
    var bb = harnessBBox();
    if (!bb) bb = { x: 0, y: 0, w: 900, h: 600 };
    var pad = 44;
    /* сверху оставляем полосу под заголовок и дату, чтобы они не наезжали на верхний узел */
    var headPad = 30;
    var x0 = Math.floor(bb.x - pad), y0 = Math.floor(bb.y - pad - headPad);
    var W = Math.max(320, Math.ceil(bb.w + pad * 2)), H = Math.max(220, Math.ceil(bb.h + pad * 2 + headPad));
    var h = ensureHarness();
    var bg = '';
    if (h.bg && h.showBg !== false) {
      bg = '<image href="' + h.bg + '" x="' + h.bgX + '" y="' + h.bgY + '" width="' + h.bgW + '" height="' + h.bgH + '" opacity="0.35" preserveAspectRatio="none"/>';
    }
    var stats = harnessStats();
    var bdPrint = harnessBraidData();
    var segs = stats.rawList.map(function (st) { return hSegSVG(st, true, bdPrint); }).join('');
    var nodes = hNodes().map(function (n) { return hNodeSVG(n, true); }).join('');
    var titleEl = '<text x="' + (bb.x + pad) + '" y="' + (y0 + 22) + '" style="font-family:Segoe UI,Inter,system-ui,sans-serif;font-size:13px;font-weight:700;fill:#1a1f26">' + esc(project.title || '') + ' — жгуты' + (project.car ? ' · ' + esc(project.car) : '') + '</text>';
    var metaEl = '<text x="' + (bb.x + bb.w + pad - 8) + '" y="' + (y0 + 22) + '" text-anchor="end" style="font-family:Segoe UI,Inter,system-ui,sans-serif;font-size:10px;fill:#4a5560">' + new Date().toLocaleDateString() + (project.author ? ' · ' + esc(project.author) : '') + '</text>';

    var rows = stats.list.map(function (st, i) {
      var endsP = hBundleEnds(st);
      var bmP = hMatById(st.mat);
      return 'Ж' + (i + 1) + ' · ' + hBundleEndLabel(st, endsP.a) + ' → ' + hBundleEndLabel(st, endsP.b) + ' — ' + fmtN(st.length, 2) + ' м · ' + st.count + ' пров. · ' + (st.tube ? 'Ø' + st.tube + ' мм' : '—') + (bmP ? ' · материал: ' + bmP.name : '');
    });
    var total = 0;
    stats.list.forEach(function (st) { total += st.length; });
    /* сводка по материалам жгутов для печати/PDF */
    var pMatAgg = {}, pMatOrder = [];
    stats.list.forEach(function (st) {
      var key = st.mat || '';
      if (pMatAgg[key] === undefined) { pMatAgg[key] = 0; pMatOrder.push(key); }
      pMatAgg[key] += st.length || 0;
    });
    var pMatNote = pMatOrder.map(function (key) { var bm = key ? hMatById(key) : null; return (bm ? bm.name : 'Без материала') + ' — ' + fmtN(pMatAgg[key], 2) + ' м'; }).join('  ·  ');
    var extraH = rows.length ? 34 + (rows.length + 2) * 13 + (pMatNote ? 13 : 0) : 0;
    var H2 = H + extraH;
    var tableEl = '';
    if (rows.length) {
      var sy = bb.y + bb.h + 46;
      tableEl += '<text x="' + (bb.x + pad) + '" y="' + sy + '" style="font-family:Segoe UI,Inter,system-ui,sans-serif;font-size:11px;font-weight:700;fill:#1a1f26">Жгуты</text>';
      rows.forEach(function (l, i) {
        tableEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 15 + i * 13) + '" style="font-family:Segoe UI,Inter,system-ui,sans-serif;font-size:9px;fill:#2a3138">' + esc(l) + '</text>';
      });
      tableEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 17 + rows.length * 13) + '" style="font-family:Segoe UI,Inter,system-ui,sans-serif;font-size:9.5px;font-weight:700;fill:#1a1f26">Итого жгутов: ' + fmtN(total, 2) + ' м · узлов ' + project.components.length + '</text>';
      tableEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 31 + rows.length * 13) + '" style="font-family:Segoe UI,Inter,system-ui,sans-serif;font-size:8px;fill:#5a6570">Масштаб ' + (project.scale == null ? 5 : project.scale) + ' мм/px · запас на провод ' + (project.margin == null ? 15 : project.margin) + '%' + (bdPrint.enabled ? ' · концентричное плетение, шаг ' + fmtN(bdPrint.pitch, 0) + ' мм/виток' : '') + '</text>';
      if (pMatNote) tableEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 44 + rows.length * 13) + '" style="font-family:Segoe UI,Inter,system-ui,sans-serif;font-size:9.5px;font-weight:600;fill:#1a1f26">Материалы жгутов: ' + esc(pMatNote) + '</text>';
    }

    return '<svg class="print-svg h-print" xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H2 + '" viewBox="' + x0 + ' ' + y0 + ' ' + W + ' ' + H2 + '">' +
      '<style>' + PRINT_CSS + HARNESS_PRINT_CSS + '</style>' +
      '<rect class="sheet" x="' + x0 + '" y="' + y0 + '" width="' + W + '" height="' + H2 + '"/>' +
      bg + segs + nodes +
      titleEl + metaEl + tableEl +
      '</svg>';
  }
  function buildCurrentSVG() {
    if (state.viewMode === 'principal') return buildPrincipalPrintSVG();
    return state.viewMode === 'harness' ? buildHarnessSVG() : buildPrintSVG();
  }
  function currentExportName(ext) {
    var base = projName();
    if (state.viewMode === 'principal' && project.name) base += ' — ' + String(project.name).replace(/[\\/:*?"<>|]+/g, '_');
    return base + (ext || '');
  }
  /* Есть ли что экспортировать: на листе жгутов достаточно жгутов/сегментов, даже если компонентов нет. */
  function hasExportContent() {
    if (state.viewMode === 'harness') return harnessStats().list.length > 0 || hSegments().length > 0;
    return project.components.length > 0 || project.wires.length > 0;
  }
  function exportPng() {
    if (!hasExportContent()) { toast('Нет данных для экспорта', 'err'); return; }
    var svg = buildCurrentSVG();
    var blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var img = new Image();
    img.onload = function () {
      var m = /viewBox="(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+)"/.exec(svg);
      var scale = 2;
      var cw = parseInt(m[3], 10) * scale, ch = parseInt(m[4], 10) * scale;
      var cnv = document.createElement('canvas'); cnv.width = cw; cnv.height = ch;
      var ctx = cnv.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cw, ch);
      ctx.drawImage(img, 0, 0, cw, ch);
      if (HOST.available) {
        HOST.call('png', { name: currentExportName('.png'), dataUrl: cnv.toDataURL('image/png') }).then(function (p) {
          if (p) toast('Экспорт: ' + basename(p), 'ok');
        }).catch(function (e) { if (e.message !== 'Отменено') toast(e.message, 'err'); });
      } else {
        var a = document.createElement('a');
        a.download = currentExportName('.png'); a.href = cnv.toDataURL('image/png'); a.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }
  function exportPdf() {
    if (!hasExportContent()) { toast('Нет данных для экспорта', 'err'); return; }
    if (!HOST.available) { printDoc(); return; }
    var sheet = $('#printSheet');
    sheet.innerHTML = buildCurrentSVG();
    HOST.call('pdf', { name: currentExportName('.pdf') }).then(function (p) {
      if (p) toast('PDF: ' + basename(p), 'ok');
    }).catch(function (e) { if (e.message !== 'Отменено') toast(e.message, 'err'); });
  }
  function printDoc() {
    if (!hasExportContent()) { toast('Нет данных для экспорта', 'err'); return; }
    var sheet = $('#printSheet');
    sheet.innerHTML = buildCurrentSVG();
    if (HOST.available) {
      HOST.call('print', {}).catch(function (e) { if (e.message !== 'Отменено') toast(e.message, 'err'); });
    } else {
      setTimeout(function () { window.print(); }, 250);
    }
  }

  /* ===================== toolbar ===================== */
  document.querySelectorAll('.tool-btn').forEach(function (b) { b.addEventListener('click', function () { setTool(b.dataset.tool); }); });
  document.querySelectorAll('.view-btn').forEach(function (b) {
    b.addEventListener('click', function () { setViewMode(b.dataset.view); });
  });
  var VIEW_ORDER = ['principal', 'schem', 'harness', '3d'];
  function updateViewIndicator(animate) {
    var sw = document.querySelector('.view-switch');
    if (!sw) return;
    var ind = sw.querySelector('.view-indicator');
    var ab = sw.querySelector('.view-btn.active');
    if (!ind || !ab) return;
    if (!animate) ind.style.transition = 'none';
    ind.style.width = ab.offsetWidth + 'px';
    ind.style.transform = 'translateX(' + ab.offsetLeft + 'px)';
    if (!animate) { void ind.offsetWidth; ind.style.transition = ''; }
  }
  function playViewTransition(dir) {
    var wrap = document.getElementById('canvasWrap');
    if (!wrap || !wrap.animate) return;
    var d = dir >= 0 ? 1 : -1;
    try {
      wrap.animate([
        { opacity: 0, transform: 'translate3d(' + (48 * d) + 'px,0,0) scale(.988)' },
        { opacity: 1, transform: 'translate3d(0,0,0) scale(1)' }
      ], { duration: 400, easing: 'cubic-bezier(.22,.85,.3,1)' });
    } catch (e1) { }
    try {
      var sweep = document.createElement('div');
      sweep.className = 'view-sweep';
      wrap.appendChild(sweep);
      var tw = wrap.clientWidth || 1200;
      var swW = Math.max(240, Math.round(tw * 0.42));
      sweep.style.width = swW + 'px';
      var fromX = d >= 0 ? -swW * 1.15 : tw + swW * 0.15;
      var toX = d >= 0 ? tw + swW * 0.15 : -swW * 1.15;
      var anim = sweep.animate([
        { transform: 'translateX(' + fromX + 'px) skewX(' + (-12 * d) + 'deg)', opacity: 0 },
        { opacity: .9, offset: .42 },
        { transform: 'translateX(' + toX + 'px) skewX(' + (-12 * d) + 'deg)', opacity: 0 }
      ], { duration: 560, easing: 'cubic-bezier(.32,.72,.2,1)' });
      anim.onfinish = anim.oncancel = function () { if (sweep.parentNode) sweep.parentNode.removeChild(sweep); };
    } catch (e2) { }
  }
  function setViewMode(m) {
    if (state.viewMode === m) return;
    var vOldIdx = VIEW_ORDER.indexOf(state.viewMode), vNewIdx = VIEW_ORDER.indexOf(m);
    var vDir = vNewIdx >= vOldIdx ? 1 : -1;
    if (state.viewMode === 'principal' && m !== 'principal') leavePrincipalContext();
    if (m === 'principal') enterPrincipalContext();
    state.viewMode = m;
    if (m === 'harness') ensureHarness();
    if (m === '3d') d3Ensure();
    document.querySelectorAll('.view-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.view === m); });
    document.body.classList.toggle('mode-harness', m === 'harness');
    document.body.classList.toggle('mode-3d', m === '3d');
    document.body.classList.toggle('mode-principal', m === 'principal');
    if (m === 'principal') {
      setLeftOpen(true);
      syncPrincipalPageMeta();
    }
    if (m === 'harness') setLeftOpen(true);
    state.sel = {};
    state.wireDraft = null;
    state.bendDraft = null;
    state.harnessDraft = null;
    state.pageRenaming = null;
    state.principalDraft = null;
    state.principalHoverEdge = null;
    state.principalBreakHover = null;
    state.principalBendDraft = null;
    closeHPinout();
    closeQuickAdd();
    closeBreakPick();
    closePrincipalNoteDialog();
    setTool('select');
    var wt = document.querySelector('.tool-btn[data-tool="wire"]');
    if (wt) wt.title = m === 'harness' ? 'Жгут (W)' : 'Провод (W)';
    renderAll();
    if (m === 'principal' && project.view && typeof project.view.zoom === 'number' && project.view.pan) {
      state.zoom = clamp(project.view.zoom, 0.2, 4);
      state.pan = { x: Number(project.view.pan.x) || 0, y: Number(project.view.pan.y) || 0 };
      refreshTransform();
      renderStatus();
    } else {
      setTimeout(fitView, 40);
    }
    updateViewIndicator(true);
    playViewTransition(vDir);
  }
  $('#btnUndo').addEventListener('click', undo);
  $('#btnRedo').addEventListener('click', redo);
  $('#btnZoomIn').addEventListener('click', function () { zoomBy(1.2); });
  $('#btnZoomOut').addEventListener('click', function () { zoomBy(0.83); });
  $('#btnFit').addEventListener('click', fitView);
  $('#zoomVal').addEventListener('click', function () { state.zoom = 1; state.pan = { x: 80, y: 80 }; refreshTransform(); renderStatus(); });
  $('#btnPaths').addEventListener('click', function () {
    state.showWirePaths = !state.showWirePaths;
    appSettings.showWirePaths = !!state.showWirePaths;
    saveAppSettings();
    $('#btnPaths').classList.toggle('active', !!state.showWirePaths);
    syncSettingsModal();
    renderAll();
  });
  $('#btnPrincipalAutoWire') && $('#btnPrincipalAutoWire').addEventListener('click', principalAutoConnectWires);
  $('#btnStarter') && $('#btnStarter').addEventListener('click', function () { addModule('power'); });
  /* v1.17.0: главное меню (кнопка-«гамбургер») + запоминание состояния левой панели */
  var LEFT_OPEN_KEY = 'sportwire.leftPanel.v1';
  function setLeftOpen(open) {
    var on = !!open;
    document.body.classList.toggle('left-open', on);
    try { localStorage.setItem(LEFT_OPEN_KEY, on ? '1' : '0'); } catch (e) { }
  }
  function restoreLeftOpen() {
    try { if (localStorage.getItem(LEFT_OPEN_KEY) === '1') document.body.classList.add('left-open'); } catch (e) { }
  }
  function closeMainMenu() {
    var m = document.getElementById('mainMenu');
    if (m) {
      m.hidden = true;
      m.querySelectorAll('.mm-sub').forEach(function (x) { x.hidden = true; });
      m.querySelectorAll('.mm-sub-parent.open').forEach(function (x) { x.classList.remove('open'); x.setAttribute('aria-expanded', 'false'); });
    }
    var b = document.getElementById('btnLeftToggle');
    if (b) b.setAttribute('aria-expanded', 'false');
  }
  function openMainMenu() {
    var m = document.getElementById('mainMenu'), b = document.getElementById('btnLeftToggle');
    if (!m || !b) return;
    m.hidden = false;
    var r = b.getBoundingClientRect();
    m.style.left = Math.round(Math.max(8, r.left)) + 'px';
    m.style.top = Math.round(r.bottom + 6) + 'px';
    b.setAttribute('aria-expanded', 'true');
    var first = m.querySelector('.mm-item');
    if (first) { try { first.focus({ preventScroll: true }); } catch (e) { } }
  }
  function toggleMainMenu() {
    var m = document.getElementById('mainMenu');
    if (m && !m.hidden) closeMainMenu(); else openMainMenu();
  }
  function runMainMenuAction(act) {
    if (act === 'new') openProjectsModal(true);
    else if (act === 'open') openProjectsModal(false);
    else if (act === 'save') saveProject();
    else if (act === 'export-png') exportPng();
    else if (act === 'export-pdf' || act === 'export-print' || act === 'print') openExportModal();
    else if (act === 'export-project') exportProjectFile();
    else if (act === 'import-project') importProjectFile();
    else if (act === 'import-wires') { var wi = document.getElementById('wlistInput'); if (wi) wi.click(); }
    else if (act === 'checks') openRightPanel('checks');
    else if (act === 'spec') openRightPanel('spec');
    else if (act === 'doc-cutlist') openRightPanel('cutlist');
    else if (act === 'doc-build') openRightPanel('build');
    else if (act === 'doc-revs') openRightPanel('revs');
    else if (act === 'doc-prices') openPriceModal();
    else if (act === 'settings') openSettingsModal();
    else if (act === 'profile') openAccountModal();
  }
  (function bindMainMenu() {
    var btn = document.getElementById('btnLeftToggle');
    var menu = document.getElementById('mainMenu');
    if (btn) btn.addEventListener('click', function (e) { e.stopPropagation(); toggleMainMenu(); });
    if (menu) menu.addEventListener('click', function (e) {
      var subT = e.target.closest ? e.target.closest('[data-mm-sub-toggle]') : null;
      if (subT) {
        var sk = subT.getAttribute('data-mm-sub-toggle');
        var box = menu.querySelector('.mm-sub[data-mm-sub="' + sk + '"]');
        if (box) { box.hidden = !box.hidden; subT.classList.toggle('open', !box.hidden); subT.setAttribute('aria-expanded', box.hidden ? 'false' : 'true'); }
        return;
      }
      var it = e.target.closest ? e.target.closest('[data-mm]') : null;
      if (!it) return;
      var act = it.getAttribute('data-mm');
      closeMainMenu();
      runMainMenuAction(act);
    });
    document.addEventListener('click', function (e) {
      if (!menu || menu.hidden) return;
      if (e.target && e.target.closest && (e.target.closest('#mainMenu') || e.target.closest('#btnLeftToggle'))) return;
      closeMainMenu();
    });
  })();
  (function bindSideDrawers() {
    var pd = document.getElementById('btnPrincipalDrawer');
    if (pd) pd.addEventListener('click', function () { setLeftOpen(!document.body.classList.contains('left-open')); });
    var sd = document.getElementById('btnSideDrawer');
    if (sd) sd.addEventListener('click', function () { setLeftOpen(!document.body.classList.contains('left-open')); });
  })();
  $('#btnBlank').addEventListener('click', function () {
    state.sel = {}; setTool('select'); state.blankHidden = true;
    setLeftOpen(true);
    renderEmptyState();
  });

  $('#bgInput').addEventListener('change', function () {    var f = this.files && this.files[0];
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      var img = new Image();
      img.onload = function () {
        var max = 1600;
        var sc = Math.min(1, max / Math.max(img.width, img.height));
        var cw = Math.max(1, Math.round(img.width * sc)), ch = Math.max(1, Math.round(img.height * sc));
        var cnv = document.createElement('canvas');
        cnv.width = cw;
        cnv.height = ch;
        cnv.getContext('2d').drawImage(img, 0, 0, cw, ch);
        pushHistory();
        var h = ensureHarness();
        h.bg = cnv.toDataURL('image/jpeg', 0.82);
        h.bgW = cw;
        h.bgH = ch;
        h.bgX = 0;
        h.bgY = 0;
        h.showBg = true;
        if (h.bgOpacity == null) h.bgOpacity = 0.5;
        renderAll();
        fitView();
      };
      img.src = rd.result;
    };
    rd.readAsDataURL(f);
    this.value = '';
  });

  $('#typeCancel').addEventListener('click', closeTypeModal);
  $('#typeCreate').addEventListener('click', createCustomType);
  $('#typeModal').addEventListener('click', function (e) {
    if (e.target.id === 'typeModal') closeTypeModal();
  });
  $('#typePhotoBtn').addEventListener('click', function () { $('#typePhoto').click(); });
  $('#typePhoto').addEventListener('change', function () {
    var f = this.files && this.files[0];
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      var img = new Image();
      img.onload = function () {
        var max = 600;
        var sc = Math.min(1, max / Math.max(img.width, img.height));
        var cw = Math.max(1, Math.round(img.width * sc)), ch = Math.max(1, Math.round(img.height * sc));
        var cnv = document.createElement('canvas');
        cnv.width = cw; cnv.height = ch;
        cnv.getContext('2d').drawImage(img, 0, 0, cw, ch);
        modalPhoto = cnv.toDataURL('image/jpeg', 0.8);
        var p = $('#typePhotoPrev'); p.src = modalPhoto; p.hidden = false;
        $('#typePhotoClear').hidden = false;
      };
      img.src = rd.result;
    };
    rd.readAsDataURL(f);
    this.value = '';
  });
  $('#typePhotoClear').addEventListener('click', function () {
    modalPhoto = null;
    var p = $('#typePhotoPrev'); p.src = ''; p.hidden = true; this.hidden = true;
  });
  /* ===== модальное окно «Создать устройство» ===== */
  (function bindDeviceModal() {
    var dlg = document.getElementById('devModal'); if (!dlg) return;
    $('#devCancel').addEventListener('click', closeDeviceModal);
    $('#devSave').addEventListener('click', saveDeviceFromModal);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) closeDeviceModal(); });
    $('#devPhotoBtn').addEventListener('click', function () { $('#devPhoto').click(); });
    $('#devPhoto').addEventListener('change', function () {
      var f = this.files && this.files[0]; if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        var img = new Image();
        img.onload = function () {
          var max = 600;
          var sc = Math.min(1, max / Math.max(img.width, img.height));
          var cw = Math.max(1, Math.round(img.width * sc)), ch = Math.max(1, Math.round(img.height * sc));
          var cnv = document.createElement('canvas'); cnv.width = cw; cnv.height = ch;
          cnv.getContext('2d').drawImage(img, 0, 0, cw, ch);
          devModalPhoto = cnv.toDataURL('image/jpeg', 0.8);
          var p = $('#devPhotoPrev'); p.src = devModalPhoto; p.hidden = false;
          $('#devPhotoClear').hidden = false;
        };
        img.src = rd.result;
      };
      rd.readAsDataURL(f); this.value = '';
    });
    $('#devPhotoClear').addEventListener('click', function () {
      devModalPhoto = null;
      var p = $('#devPhotoPrev'); p.src = ''; p.hidden = true; this.hidden = true;
    });
  })();
  $('#typeRows').addEventListener('input', updateTypePreview);
  $('#typeCols').addEventListener('input', updateTypePreview);
  $('#typePins').addEventListener('input', updateTypePreview);
  $('#typeCount').addEventListener('input', updateTypePreview);
  $('#typeNumMode').addEventListener('change', updateTypePreview);
  $('#typeFlip').addEventListener('click', function () {
    modalSide = modalSide === 'front' ? 'back' : 'front';
    this.textContent = 'Вид: ' + (modalSide === 'front' ? 'спереди' : 'сзади');
    updateTypePreview();
  });
  $('#projTitle').addEventListener('change', function () {
    var rpTitle = canonicalProject();
    rpTitle.title = $('#projTitle').value;
    projectDirty = true;
    scheduleAutosave();
    renderStatus();
  });

  var ctxComp = null;
  var ctxWireId = null;
  var ctxEmptyWorld = null;
  var ctxHarnessId = null;
  function closeCompMenu() {
    var m = document.getElementById('compMenu');
    if (m) m.hidden = true;
    ctxComp = null;
    ctxWireId = null;
    ctxEmptyWorld = null;
    ctxHarnessId = null;
  }
  function showCompMenuAt(clientX, clientY) {
    var m = document.getElementById('compMenu');
    if (!m) return;
    m.hidden = false;
    var r = m.getBoundingClientRect();
    var maxL = Math.max(8, window.innerWidth - r.width - 8);
    var maxT = Math.max(8, window.innerHeight - r.height - 8);
    m.style.left = Math.min(Math.max(8, clientX), maxL) + 'px';
    m.style.top = Math.min(Math.max(8, clientY), maxT) + 'px';
  }
  /* v1.17.0: ПКМ по жгуту — контекстное меню со свойствами и назначением материала (не окно) */
  function harnessBundleMenuHtml(segId) {
    var bd = harnessBraidData();
    var bundle = bd.stats.bundleBySeg[segId];
    if (!bundle) {
      return '<div class="ctx-title">Жгут</div>' +
        '<button data-cm-h="hbraid">Вид расчёта плетения</button>' +
        '<button data-cm-h="hdel" class="danger">Удалить</button>';
    }
    var ends = hBundleEnds(bundle);
    var pack = braidPackWires(bundle.wires, bd.pitch, bd.alternate);
    var fitD = pack.outerD || 0;
    var curMat = bundle.mat || '';
    var html = '<div class="ctx-title">Жгут ' + bundleIndex(bundle.id) + '</div>';
    html += '<div class="ctx-kv"><span>От</span><b>' + esc(hBundleEndLabel(bundle, ends.a)) + '</b></div>';
    html += '<div class="ctx-kv"><span>До</span><b>' + esc(hBundleEndLabel(bundle, ends.b)) + '</b></div>';
    html += '<div class="ctx-kv"><span>Длина</span><b>' + fmtN(bundle.length, 2) + ' м' + (bundle.lengthManual ? ' · вручную' : '') + '</b></div>';
    html += '<div class="ctx-kv"><span>Ø пучка</span><b>' + (fitD ? fmtN(fitD, 1) + ' мм' : '—') + '</b></div>';
    html += '<div class="ctx-kv"><span>Проводов</span><b>' + bundle.count + '</b></div>';
    html += '<div class="ctx-len-row"><span>Длина вручную, м</span>' +
      '<input class="input ctx-len-inp" type="number" min="0" step="0.05" data-cm-hlen="' + esc(bundle.id) + '" value="' + (bundle.lengthManual ? esc(String(Math.round(bundle.length * 100) / 100)) : '') + '" placeholder="' + fmtN(bundle.lengthAuto != null ? bundle.lengthAuto : 0, 2) + '" title="Введите длину и нажмите Enter; пусто — авто"></div>';
    html += '<div class="ctx-title">Материал жгута</div>';
    if (fitD > 0) {
      hMatFitList().forEach(function (mid) {
        var mat = hMatById(mid); if (!mat) return;
        var f = hMatFit(mid, fitD);
        var cur = curMat === mid;
        var stl = HMAT_STYLE[mid];
        html += '<button type="button" class="ctx-mat' + (cur ? ' active' : '') + (f.ok ? '' : ' no') + '" data-cm-h="hmat" data-mat="' + esc(mid) + '" title="' + esc(f.text) + '">' +
          '<i class="ctx-mat-dot" style="background:' + (stl ? stl.base : '#666') + '"></i>' +
          '<span class="ctx-mat-name">' + esc(mat.name) + '</span>' +
          '<span class="ctx-mat-fit">' + (cur ? '✓ ' : '') + esc(f.short) + '</span></button>';
      });
      if (curMat && hMatFitList().indexOf(curMat) < 0) {
        var cmat = hMatById(curMat);
        if (cmat) html += '<button type="button" class="ctx-mat active" data-cm-h="hmat" data-mat="' + esc(curMat) + '" title="Текущий материал жгута"><span class="ctx-mat-name">' + esc(cmat.name) + '</span><span class="ctx-mat-fit">✓</span></button>';
      }
      html += '<button type="button" class="ctx-mat-clear" data-cm-h="hmat" data-mat=""' + (!curMat ? ' disabled' : '') + '>— Без материала</button>';
    } else {
      html += '<div class="ctx-note">В жгуте нет проводов — диаметр пучка не определён.</div>';
      html += '<button type="button" class="ctx-mat-clear" data-cm-h="hmat" data-mat=""' + (!curMat ? ' disabled' : '') + '>— Без материала</button>';
    }
    html += '<div class="ctx-sep"></div>';
    html += '<button data-cm-h="hbraid">Вид расчёта плетения</button>';
    html += '<button data-cm-h="hdel" class="danger">Удалить</button>';
    return html;
  }
  function wireContextMenuHtml(w) {
    var selWireIds = Object.keys(state.sel).filter(function (k) { return !!wireById(k); });
    var curCol = String(w.color || '').toLowerCase();
    var curCol2 = String(w.color2 || '').toLowerCase();
    var swatches = WIRE_COLORS_MAIN.map(function (c) {
      var hex = String(c.c1 || WIRE_BASE[c.name]).toLowerCase();
      return '<button class="swatch' + (curCol === hex ? ' active' : '') + '" data-color="' + hex + '" title="' + esc(c.name) + '" style="background:' + hex + '"></button>';
    }).join('');
    var stripeSwatches = '<button class="swatch swatch-none' + (!curCol2 ? ' active' : '') + '" data-stripe-color="" title="Без полосы">—</button>' + WIRE_COLORS_MAIN.map(function (c) {
      var hex = String(c.c1 || WIRE_BASE[c.name]).toLowerCase();
      return '<button class="swatch' + (curCol2 === hex ? ' active' : '') + '" data-stripe-color="' + hex + '" title="' + esc(c.name) + '" style="background:' + hex + '"></button>';
    }).join('');
    var gaugeBtns = WIRE_SECTIONS.map(function (s) {
      var act = Math.abs(s.mm2 - (w.gauge || 0)) < 0.0001 ? ' active' : '';
      return '<button class="ctx-gauge' + act + '" data-gauge="' + s.mm2 + '" title="' + fmtN(s.price, 1) + ' ₽/м">' + String(s.mm2).replace('.', ',') + ' мм²</button>';
    }).join('');
    var pairBlock = '';
    if (selWireIds.length === 2 && Object.keys(state.sel).length === 2) {
      var tpa = wireById(selWireIds[0]), tpb = wireById(selWireIds[1]);
      if (isTwistPair(tpa, tpb)) pairBlock = '<div class="ctx-title">Витая пара</div><button data-cm-wire="untwist">Разъединить витую пару</button>';
      else pairBlock = '<div class="ctx-title">Витая пара</div><button data-cm-wire="twist">Указать как витая пара</button>';
    }
    var mks = Array.isArray(w.markers) ? w.markers : [];
    var mkPick = state.ctxMarkerPick || '#f9a825';
    var markerSwatches = WIRE_COLORS.map(function (c) {
      return '<button type="button" class="swatch' + (mkPick === c.hex ? ' active' : '') + '" data-wm-ctx-color="' + c.hex + '" title="' + esc(c.name) + '" style="background:' + c.hex + '"></button>';
    }).join('');
    var markerList = mks.length ? '<div class="ctx-marks">' + mks.map(function (m, i) {
      return '<span class="ctx-mark" title="Маркер ' + (i + 1) + '"><i style="background:' + esc(m.color) + '"></i><button type="button" data-wm-ctx-del="' + i + '" title="Убрать маркер">×</button></span>';
    }).join('') + '</div>' : '';
    return '<div class="ctx-title">Цвет провода</div><div class="ctx-swatches">' + swatches + '</div>' +
      '<div class="ctx-title">Цвет полосы</div><div class="ctx-swatches">' + stripeSwatches + '</div>' +
      '<div class="ctx-title">Сечение</div><div class="ctx-gauges">' + gaugeBtns + '</div>' +
      pairBlock +
      '<div class="ctx-title">Маркеры на концах</div><div class="ctx-swatches ctx-wm-swatches">' + markerSwatches + '</div>' +
      '<button type="button" data-cm-wire="wm-add">+ Маркер' + (mks.length ? ' (ещё один)' : '') + '</button>' + markerList +
      '<div class="ctx-title">Провод</div><button data-cm-wire="props">Свойства провода</button>';
  }
  function refreshWireCtxMenu() {
    var m = document.getElementById('compMenu');
    if (!m || m.hidden) return;
    var w = wireById(ctxWireId);
    if (!w) return;
    m.innerHTML = wireContextMenuHtml(w);
  }
  boardEl.addEventListener('contextmenu', function (e) {
    if (state.ctxMenuSuppress && Date.now() - state.ctxMenuSuppress < 700) {
      state.ctxMenuSuppress = 0;
      e.preventDefault();
      return;
    }
    if ((state.viewMode === 'schem' || state.viewMode === 'principal') && state.bendDraft) {
      e.preventDefault();
      cancelBendDraft();
      return;
    }
    if (state.viewMode === '3d') {
      e.preventDefault();
      var g3 = e.target.closest ? e.target.closest('[data-d3comp]') : null;
      if (g3) {
        state.sel = {};
        state.sel[g3.getAttribute('data-d3comp')] = true;
        render3D();
        openRightPanel('props');
      }
      return;
    }
    if (state.viewMode === 'harness') {
      if (state.hBendDraft) {
        e.preventDefault();
        cancelHBendDraft();
        return;
      }
      var hnEl = e.target.closest ? e.target.closest('[data-hnode]') : null;
      var hnId = hnEl ? hnEl.getAttribute('data-hnode') : null;
      var hsegEl = e.target.closest ? e.target.closest('[data-hseg]') : null;
      if (hnId && hnId[0] !== 'n' && compById(hnId)) {
        e.preventDefault();
        ctxComp = compById(hnId);
        ctxWireId = null;
        ctxEmptyWorld = null;
        var hPinDefM = LIB[ctxComp.type] || {};
        var hCanPin = !!(hPinDefM.face || hPinDefM.grid);
        var pinShown = !!ctxComp.showPin;
        var mHc = document.getElementById('compMenu');
        mHc.innerHTML = '<div class="ctx-title">Узел жгута</div>' +
          (hCanPin ? '<button data-cm-h="pinout" title="Показать/скрыть иллюстрацию распиновки рядом с разъёмом">' + (pinShown ? 'Скрыть распиновку' : 'Показать распиновку') + '</button>' : '') +
          '<button data-cm-h="props">Свойства</button>' +
          '<button data-cm-h="hrename">Переименовать</button>' +
          '<button data-cm-h="hdelcomp" class="danger">Удалить</button>';
        showCompMenuAt(e.clientX, e.clientY);
      } else if (hsegEl || hnId) {
        e.preventDefault();
        var hxCur = hnId || hsegEl.getAttribute('data-hseg');
        ctxComp = null;
        ctxWireId = null;
        ctxEmptyWorld = null;
        ctxHarnessId = hxCur;
        var mHs = document.getElementById('compMenu');
        mHs.innerHTML = harnessBundleMenuHtml(hxCur);
        showCompMenuAt(e.clientX, e.clientY);
      } else {
        closeHPinout();
        closeCompMenu();
      }
      return;
    }
    if (state.viewMode === 'principal') {
      e.preventDefault();
      if (state.principalDraft) {
        state.principalDraft = null;
        state.principalHoverEdge = null;
        state.principalBreakHover = null;
        renderPrincipal();
        return;
      }
      var pcl = e.target.closest ? e.target.closest('[data-plink]') : null;
      var pcmp = e.target.closest ? e.target.closest('[data-pcomp]') : null;
      if (pcl) {
        var pclId = pcl.getAttribute('data-plink');
        state.sel = {};
        state.sel[pclId] = true;
        renderPrincipal();
        openRightPanel('props');
        var pclLink = principalLinkById(project, pclId);
        var pclFree = pclLink && ((pclLink.a && pclLink.a.free) ? pclLink.a : ((pclLink.b && pclLink.b.free) ? pclLink.b : null));
        if (pclLink && pclFree) openPrincipalNoteDialog(pclLink.id);
      } else if (pcmp) {
        state.sel = {};
        state.sel[pcmp.getAttribute('data-pcomp')] = true;
        renderPrincipal();
        openRightPanel('props');
      } else closeCompMenu();
      return;
    }
    var wEl = e.target.closest('[data-wire]');
    if (wEl) {
      e.preventDefault();
      var wid = wEl.getAttribute('data-wire');
      var w = wireById(wid);
      if (!w) { closeCompMenu(); return; }
      var selWireIds = Object.keys(state.sel).filter(function (k) { return !!wireById(k); });
      if (!(state.sel[wid] && selWireIds.length >= 2)) {
        state.sel = {};
        state.sel[wid] = true;
        renderCanvas();
      }
      ctxComp = null;
      ctxEmptyWorld = null;
      ctxWireId = wid;
      var m = document.getElementById('compMenu');
      m.innerHTML = wireContextMenuHtml(w);
      showCompMenuAt(e.clientX, e.clientY);
      return;
    }
    var g = e.target.closest('[data-comp]');
    if (!g) {
      e.preventDefault();
      var rectE = boardEl.getBoundingClientRect();
      var wptE = toWorld(e.clientX - rectE.left, e.clientY - rectE.top);
      closeCompMenu();
      ctxEmptyWorld = { x: wptE.x, y: wptE.y };
      var mE = document.getElementById('compMenu');
      mE.innerHTML = '<div class="ctx-title">Схема</div>' +
        '<button data-cm-empty="customType">Создать свой компонент…</button>' +
        '<button data-cm-empty="quickAdd">Добавить наконечник / конец провода…</button>' +
        '<button data-cm-empty="fit">Показать всё</button>';
      showCompMenuAt(e.clientX, e.clientY);
      return;
    }
    e.preventDefault();
    var c = compById(g.getAttribute('data-comp'));
    if (!c) return;
    ctxComp = c;
    var def = LIB[c.type];
    var items = [];
    if (isWireTerminalComp(c)) {
      items.push(['rot90', 'Повернуть на 90°']);
      items.push(['rotm90', 'Повернуть на −90°']);
    }
    if (def.face || def.grid || def.custom) items.push(['pin', c.showPin ? 'Скрыть распиновку' : 'Показать распиновку']);
    if (def.face || def.grid || def.custom) items.push(['unused', c.hideUnused ? 'Показать не задействованные пины' : 'Скрыть не задействованные пины']);
    if (c.photo || def.photo) items.push(['photo', c.showPhoto ? 'Скрыть фото' : 'Показать фото']);
    items.push(['addphoto', 'Загрузить фото…']);
    items.push(['names', 'Названия пинов…']);
    items.push(['props', 'Свойства']);
    items.push(['rename', 'Переименовать']);
    items.push(['del', 'Удалить']);
    ctxWireId = null;
    ctxEmptyWorld = null;
    var m = document.getElementById('compMenu');
    m.innerHTML = items.map(function (it) { return '<button data-cm="' + it[0] + '"' + (it[0] === 'del' ? ' class="danger"' : '') + '>' + it[1] + '</button>'; }).join('');
    showCompMenuAt(e.clientX, e.clientY);
  });
  document.addEventListener('click', function (e) {
    var gb = e.target.closest ? e.target.closest('.ctx-gauge[data-gauge]') : null;
    if (gb) {
      var mm = parseFloat(gb.getAttribute('data-gauge'));
      var keysG = Object.keys(state.sel);
      var changedG = false;
      keysG.forEach(function (k) {
        var w = wireById(k);
        if (w) { pushHistory(); w.gauge = mm; changedG = true; }
      });
      if (changedG) renderAll();
      refreshWireCtxMenu();
      return;
    }
    var swStr = e.target.closest ? e.target.closest('.swatch[data-stripe-color]') : null;
    if (swStr) {
      var hexS = swStr.getAttribute('data-stripe-color') || null;
      var keysS = Object.keys(state.sel);
      var changedS = false;
      keysS.forEach(function (k) {
        var w = wireById(k);
        if (w) {
          pushHistory();
          w.color2 = hexS;
          w.colorName = comboName(wireBase(w), hexS ? baseNameOf(hexS) : null);
          changedS = true;
        }
      });
      if (changedS) renderAll();
      refreshWireCtxMenu();
      return;
    }
    var sw = e.target.closest ? e.target.closest('.swatch[data-color]') : null;
    if (sw) {
      var hex = sw.getAttribute('data-color');
      var keys = Object.keys(state.sel);
      var changed = false;
      keys.forEach(function (k) {
        var w = wireById(k);
        if (w) { pushHistory(); w.color = hex; w.colorName = comboName(baseNameOf(hex), wireStripe(w)); changed = true; }
      });
      if (changed) renderAll();
      refreshWireCtxMenu();
      return;
    }
    var wmCtxCol = e.target.closest ? e.target.closest('[data-wm-ctx-color]') : null;
    if (wmCtxCol) {
      state.ctxMarkerPick = wmCtxCol.getAttribute('data-wm-ctx-color') || '#f9a825';
      refreshWireCtxMenu();
      return;
    }
    var wmCtxDel = e.target.closest ? e.target.closest('[data-wm-ctx-del]') : null;
    if (wmCtxDel) {
      var wmCtxW = wireById(ctxWireId) || wireById(Object.keys(state.sel)[0]);
      if (wmCtxW && Array.isArray(wmCtxW.markers)) {
        var wmCtxI = parseInt(wmCtxDel.getAttribute('data-wm-ctx-del'), 10);
        if (wmCtxI >= 0 && wmCtxI < wmCtxW.markers.length) {
          pushHistory(); wmCtxW.markers.splice(wmCtxI, 1); projectDirty = true; scheduleAutosave();
          renderAll(); refreshWireCtxMenu();
        }
      }
      return;
    }
    var cmw = e.target.closest ? e.target.closest('[data-cm-wire]') : null;
    if (cmw) {
      var cact = cmw.getAttribute('data-cm-wire');
      if (cact === 'wm-add') {
        var wmCtxW2 = wireById(ctxWireId) || wireById(Object.keys(state.sel)[0]);
        if (wmCtxW2) {
          pushHistory();
          if (!Array.isArray(wmCtxW2.markers)) wmCtxW2.markers = [];
          wmCtxW2.markers.push({ color: state.ctxMarkerPick || '#f9a825' });
          projectDirty = true; scheduleAutosave();
          renderAll(); refreshWireCtxMenu();
        }
        return;
      }
      if (cact === 'twist' || cact === 'untwist') {
        var tkeys = Object.keys(state.sel).filter(function (k) { return !!wireById(k); });
        if (tkeys.length === 2) {
          pushHistory();
          if (cact === 'twist') setTwistedPair(tkeys[0], tkeys[1]);
          else clearTwistedPair(tkeys[0], tkeys[1]);
          renderAll();
        }
      } else if (cact === 'props') {
        var wkeys = Object.keys(state.sel).filter(function (k) { return !!wireById(k); });
        if (wkeys.length) {
          setRightTab('props');
          document.body.classList.add('right-open');
          renderAll();
        }
      }
      refreshWireCtxMenu();
      return;
    }
var cmh = e.target.closest ? e.target.closest('[data-cm-h]') : null;
    if (cmh) {
      var hact = cmh.getAttribute('data-cm-h');
      var hid = ctxHarnessId;
      if (hact === 'pinout') {
        var hc = ctxComp;
        closeCompMenu();
        if (hc) {
          /* как во вкладке «Схема»: показать/скрыть иллюстрацию распиновки рядом с компонентом на канве */
          hc.showPin = !hc.showPin;
          closeHPinout();
          renderAll();
        }
      } else if (hact === 'props') {
        var hpc = ctxComp;
        closeCompMenu();
        if (hpc) {
          state.sel = {};
          state.sel[hpc.id] = true;
          setRightTab('props');
          document.body.classList.add('right-open');
          renderAll();
        }
      } else if (hact === 'hrename') {
        var hrc = ctxComp;
        closeCompMenu();
        if (hrc) openCompRenameDialog(hrc);
      } else if (hact === 'hdelcomp') {
        var hdc = ctxComp;
        closeCompMenu();
        if (hdc) deleteHarnessComponent(hdc);
      } else if (hact === 'hprops') {
        closeCompMenu();
        if (hid) {
          state.sel = {};
          state.sel[hid] = true;
          renderHarness();
          openRightPanel('props');
        }
      } else if (hact === 'hmat') {
        if (hid) {
          var hmatId = cmh.getAttribute('data-mat') || '';
          pushHistory();
          hApplyBundleMat(hid, hmatId);
          projectDirty = true; scheduleAutosave();
          renderAll();
          var mmn = document.getElementById('compMenu');
          if (mmn && !mmn.hidden) mmn.innerHTML = harnessBundleMenuHtml(hid);
        }
        return;
      } else if (hact === 'hbraid') {
        closeCompMenu();
        openBraidModal();
      } else if (hact === 'hdel') {
        closeCompMenu();
        if (hid) {
          pushHistory();
          deleteSelection();
          renderAll();
        }
      }
      return;
    }
    var cmEmpty = e.target.closest ? e.target.closest('[data-cm-empty]') : null;
    if (cmEmpty) {
      var eact = cmEmpty.getAttribute('data-cm-empty');
      var epos = ctxEmptyWorld;
      if (eact === 'customType') { closeCompMenu(); openTypeModal(); return; }
      if (eact === 'quickAdd') { closeCompMenu(); if (epos) openQuickAddAt(epos.x, epos.y); return; }
      if (eact === 'fit') { closeCompMenu(); fitView(); return; }
      closeCompMenu();
      return;
    }
    var b = e.target.closest ? e.target.closest('[data-cm]') : null;
    if (!b) { if (!e.target.closest || !e.target.closest('#compMenu')) closeCompMenu(); return; }
    var c = ctxComp;
    if (!c) { closeCompMenu(); return; }
    var act = b.getAttribute('data-cm');
    if (act === 'pin') { c.showPin = !c.showPin; renderAll(); }
    else if (act === 'unused') { c.hideUnused = !c.hideUnused; renderAll(); }
    else if (act === 'photo') { c.showPhoto = !c.showPhoto; renderAll(); }
    else if (act === 'addphoto') { var inp = document.getElementById('compPhoto'); inp.dataset.cid = c.id; inp.click(); }
    else if (act === 'rot90' || act === 'rotm90') {
      pushHistory();
      c.rot = ((((Number(c.rot) || 0) + (act === 'rot90' ? 90 : -90)) % 360) + 360) % 360;
      state.sel = {};
      state.sel[c.id] = true;
      renderAll();
    }
    else if (act === 'names' || act === 'props') {
      state.sel = {};
      state.sel[c.id] = true;
      setRightTab('props');
      document.body.classList.add('right-open');
      renderAll();
    }
    else if (act === 'rename') { closeCompMenu(); openCompRenameDialog(c); return; }
    else if (act === 'del') {
      closeCompMenu();
      state.sel = {};
      state.sel[c.id] = true;
      deleteSelection();
      renderAll();
      renderStatus();
      scheduleAutosave();
      return;
    }
    closeCompMenu();
  });
  document.addEventListener('change', function (e) {
    var hl = e.target.closest ? e.target.closest('[data-cm-hlen]') : null;
    if (!hl) return;
    var hlSeg = hl.getAttribute('data-cm-hlen');
    var hlV = parseFloat(hl.value);
    pushHistory();
    hApplyBundleLen(hlSeg, isFinite(hlV) && hlV > 0 ? hlV : 0);
    projectDirty = true; scheduleAutosave();
    renderAll();
    var mHl = document.getElementById('compMenu');
    if (mHl && !mHl.hidden && ctxHarnessId) mHl.innerHTML = harnessBundleMenuHtml(ctxHarnessId);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target && e.target.getAttribute && e.target.getAttribute('data-cm-hlen')) {
      e.preventDefault();
      e.target.blur();
    }
  }, true);
  document.getElementById('compPhoto').addEventListener('change', function () {
    var f = this.files && this.files[0];
    var c = this.dataset.cid ? compById(this.dataset.cid) : null;
    if (!f || !c) return;
    var rd = new FileReader();
    rd.onload = function () {
      var img = new Image();
      img.onload = function () {
        var max = 600, sc = Math.min(1, max / Math.max(img.width, img.height));
        var cw = Math.max(1, Math.round(img.width * sc)), ch = Math.max(1, Math.round(img.height * sc));
        var cv = document.createElement('canvas');
        cv.width = cw; cv.height = ch;
        cv.getContext('2d').drawImage(img, 0, 0, cw, ch);
        pushHistory();
        c.photo = cv.toDataURL('image/jpeg', 0.8);
        c.showPhoto = true;
        renderAll();
      };
      img.src = rd.result;
    };
    rd.readAsDataURL(f);
    this.value = '';
  });
  /* ===================== keyboard ===================== */
  document.addEventListener('keydown', function (e) {
    var acModal = document.getElementById('accountModal');
    if (acModal && !acModal.hidden) {
      if (e.key === 'Escape') { closeAccountModal(); e.preventDefault(); }
      return;
    }
    if (!$('#projectsModal').hidden) {
      if (e.key === 'Escape') { closeProjectsModal(); e.preventDefault(); return; }
      var mmod = e.ctrlKey || e.metaKey;
      var mlet = ((e.code || '').indexOf('Key') === 0 ? (e.code || '').slice(3) : (e.key || '')).toLowerCase();
      if (mmod && mlet === 's') { saveProject(); e.preventDefault(); return; }
      return;
    }
    if (!$('#typeModal').hidden) {
      if (e.key === 'Escape') closeTypeModal();
      return;
    }
    if (!$('#devModal').hidden) {
      if (e.key === 'Escape') closeDeviceModal();
      return;
    }
    var qaModal = document.getElementById('quickAddModal');
    if (qaModal && !qaModal.hidden) {
      if (e.key === 'Escape') { closeQuickAdd(); e.preventDefault(); }
      return;
    }
    var bpModal = document.getElementById('breakPickModal');
    if (bpModal && !bpModal.hidden) {
      if (e.key === 'Escape') { closeBreakPick(); e.preventDefault(); }
      return;
    }
    var bmModal = document.getElementById('braidModal');
    if (bmModal && !bmModal.hidden) {
      if (e.key === 'Escape') { closeBraidModal(); e.preventDefault(); }
      return;
    }
    var wnEsc = document.getElementById('whatsNewModal');
    if (wnEsc && !wnEsc.hidden) {
      if (e.key === 'Escape') { closeWhatsNew(); e.preventDefault(); }
      return;
    }
    var stModal = document.getElementById('settingsModal');
    if (stModal && !stModal.hidden) {
      if (e.key === 'Escape') { closeSettingsModal(); e.preventDefault(); }
      return;
    }
    var pnModal = document.getElementById('pNoteModal');
    if (pnModal && !pnModal.hidden) {
      if (e.key === 'Escape') { closePrincipalNoteDialog(); e.preventDefault(); }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { savePrincipalNoteDialog(false); e.preventDefault(); }
      return;
    }
    var dmEsc = document.getElementById('docsMenu');
    if (dmEsc && !dmEsc.hidden && e.key === 'Escape') { closeDocsMenu(); e.preventDefault(); return; }
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      if (e.key === 'Escape') e.target.blur();
      return;
    }
    var mod = e.ctrlKey || e.metaKey;
    var code = e.code || '';
    var k = (e.key || '').toLowerCase();
    var letter = code.indexOf('Key') === 0 ? code.slice(3).toLowerCase() : k;
    if (code === 'Space') letter = ' ';
    if (!mod && !e.shiftKey && !e.altKey && letter === 'w') { setMouseMode('wire'); e.preventDefault(); return; }
    if (!mod && !e.shiftKey && !e.altKey && letter === 'v') { setMouseMode('select'); e.preventDefault(); return; }
    if (mod && letter === 'z') { if (e.shiftKey) redo(); else undo(); e.preventDefault(); return; }
    if (mod && letter === 'y') { redo(); e.preventDefault(); return; }
    if (mod && letter === 's') { saveProject(); e.preventDefault(); return; }
    if (mod && letter === 'o') { openProjectsModal(false); e.preventDefault(); return; }
    if (mod && letter === 'n') { openProjectsModal(true); e.preventDefault(); return; }
    if (mod && letter === 'p') { openExportModal(); e.preventDefault(); return; }
    if (mod && letter === 'd') { duplicateSelection(); e.preventDefault(); return; }
    if (mod && letter === 'a') { state.sel = {}; project.components.forEach(function (c) { state.sel[c.id] = true; }); renderCanvas(); renderInspector(); e.preventDefault(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { deleteSelection(); e.preventDefault(); return; }
    if (e.key === 'Escape') {
      var mmEsc = document.getElementById('mainMenu');
      if (mmEsc && !mmEsc.hidden) { closeMainMenu(); return; }
      if (state.hPinoutId) { closeHPinout(); return; }
      if (state.viewMode === 'principal' && state.principalDraft) {
        state.principalDraft = null;
        state.principalHoverEdge = null;
        state.principalBreakHover = null;
        state.principalLinkHover = null;
        renderPrincipal();
        renderInspector();
        return;
      }
      if (state.principalBendDraft) { cancelPrincipalBendDraft(); renderInspector(); return; }
      if (state.bendDraft) { cancelBendDraft(); }
      else if (state.hBendDraft) { cancelHBendDraft(); }
      else if (state.harnessDraft) { state.harnessDraft = null; renderOverlay(); }
      else if (state.wireDraft) { state.wireDraft = null; renderOverlay(); }
      else if (state.sel && Object.keys(state.sel).length) { state.sel = {}; renderCanvas(); }
      renderInspector();
      return;
    }
    if (letter === 'r' || letter === 'e') {
      if (state.viewMode === 'harness') rotateHarnessSelection(e.shiftKey ? -1 : 1);
      else rotateSelection(1);
      return;
    }
    if (e.key === 'ArrowLeft') { if (state.viewMode === 'harness') nudgeHarness(-GRID, 0); else if (state.viewMode === '3d') nudge3D(-GRID, 0); else nudge(-GRID, 0); e.preventDefault(); return; }
    if (e.key === 'ArrowRight') { if (state.viewMode === 'harness') nudgeHarness(GRID, 0); else if (state.viewMode === '3d') nudge3D(GRID, 0); else nudge(GRID, 0); e.preventDefault(); return; }
    if (e.key === 'ArrowUp') { if (state.viewMode === 'harness') nudgeHarness(0, -GRID); else if (state.viewMode === '3d') nudge3D(0, -GRID); else nudge(0, -GRID); e.preventDefault(); return; }
    if (e.key === 'ArrowDown') { if (state.viewMode === 'harness') nudgeHarness(0, GRID); else if (state.viewMode === '3d') nudge3D(0, GRID); else nudge(0, GRID); e.preventDefault(); return; }
    if (k === '=' || k === '+') { zoomBy(1.2); return; }
    if (k === '-' || k === '_') { zoomBy(0.83); return; }
    if (k === '0') { fitView(); return; }
    if (code === 'Space' || e.key === ' ') { state.spaceDown = true; e.preventDefault(); return; }
  });
  document.addEventListener('keyup', function (e) { if (e.key === ' ' || e.code === 'Space') state.spaceDown = false; });

  /* ===================== ИИ-помощник: генерация компонентов по описанию ===================== */
  var aiState = { spec: null, model: null, parsed: null, orient: { pin: 'auto', top: 'auto' }, thumbs: null, lastPrompt: '', editMode: false, pinDrag: null, busy: false, lastRaw: '' };

  /* ===================== v1.18.0: реальный ИИ (OpenAI-совместимый API) ===================== */
  var AI_PROVIDER_PRESETS = [
    { id: 'openai', title: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
    { id: 'deepseek', title: 'DeepSeek', base: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
    { id: 'openrouter', title: 'OpenRouter', base: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' },
    { id: 'groq', title: 'Groq', base: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
    { id: 'mistral', title: 'Mistral', base: 'https://api.mistral.ai/v1', model: 'mistral-small-latest' },
    { id: 'gemini', title: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.0-flash' },
    { id: 'together', title: 'Together AI', base: 'https://api.together.xyz/v1', model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo' },
    { id: 'ollama', title: 'Ollama (локально)', base: 'http://localhost:11434/v1', model: 'llama3.1' },
    { id: 'lmstudio', title: 'LM Studio (локально)', base: 'http://localhost:1234/v1', model: 'local-model' }
  ];
  function aiSettings() {
    if (!appSettings.ai || typeof appSettings.ai !== 'object') appSettings.ai = { key: '', base: '', provider: '', model: '' };
    return appSettings.ai;
  }
  function aiProviderPreset(providerId) {
    var p = String(providerId || '').trim().toLowerCase();
    if (!p) return null;
    for (var i = 0; i < AI_PROVIDER_PRESETS.length; i++) if (AI_PROVIDER_PRESETS[i].id === p) return AI_PROVIDER_PRESETS[i];
    return null;
  }
  function aiEndpointUrl(base) {
    var b = String(base || '').trim().replace(/\/+$/, '');
    if (!b) return '';
    if (/\/chat\/completions$/i.test(b)) return b;
    return b + '/chat/completions';
  }
  function aiPersist() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(appSettings)); } catch (e) { } }
  function aiStatusText(cfg) {
    if (!String(cfg.key || '').trim() && !String(cfg.base || '').trim()) return 'ИИ не настроен — укажите API-ключ и Базовый URL в «Настройках» → «ИИ-помощник (API)».';
    if (!String(cfg.key || '').trim()) return 'Не указан API-ключ — «Настройки» → «ИИ-помощник (API)».';
    if (!String(cfg.base || '').trim()) return 'Не указан Базовый URL — «Настройки» → «ИИ-помощник (API)».';
    return 'ИИ: ' + (cfg.model || 'модель по умолчанию') + ' · ' + aiEndpointUrl(cfg.base) + (cfg.provider ? (' · поставщик: ' + cfg.provider) : '');
  }
  function aiUpdateFootNote() {
    var cfg = aiSettings();
    var el = document.getElementById('aiFootNote');
    if (el) el.textContent = aiStatusText(cfg);
    var st = document.getElementById('stAiStatus');
    if (st && !st.dataset.msg) { st.textContent = aiStatusText(cfg); st.style.color = ''; }
  }
  function aiSystemPrompt() {
    var comps = 0, wires = 0, bundles = 0;
    try { comps = (project.components || []).length; wires = (project.wires || []).length; bundles = (SW.harness && SW.harness().list ? SW.harness().list.length : 0); } catch (e) { }
    return [
      'Ты — ИИ-помощник в приложении SportWire Studio (редактор автомобильных электропроводок).',
      'Когда пользователь описывает электрический разъём, модуль или устройство — верни ТОЛЬКО JSON-объект спецификации компонента, без пояснений и без markdown-разметки.',
      'Формат JSON: {"id":"латиницей","name":"Название компонента","prefix":"X","cat":"Соединитель","rows":2,"cols":4,"pins":[{"id":"1","label":"1","name":"Питание +12В","color":"#c62828","note":"","role":"power"}]}',
      'Правила: id — латиница/цифры/подчёркивания; prefix — короткий префикс обозначения на схеме (1–4 латинских символа); cat — одна из категорий: «Соединитель», «Питание», «Коммутация», «Управление», «Исполнители», «Датчики», «Пассивные элементы», «Пользовательские»; rows × cols — сетка для контактов (rows*cols >= pins.length); pins — массив контактов: id, label (короткое обозначение), name (описание/цепь), color (hex-цвет провода), note (примечание или ""), role ("power", "ground" или "signal").',
      'Если в описании указаны номера контактов и их назначения/цвета — перенеси их точно. Цвета: красный #c62828, чёрный #1c1f24, жёлтый #e8b400, зелёный #2e7d32, синий #1565c0, розовый #e05a8a, оранжевый #ef6c00, серый #8e8e8e, фиолетовый #6a1b9a, голубой #2f6fb0.',
      'Если пользователь задаёт обычный вопрос (не про создание компонента) — ответь кратко и по делу обычным текстом, без JSON.',
      'Сейчас в открытом проекте: компонентов ' + comps + ', проводов ' + wires + ', жгутов ' + bundles + '.',
      'Отвечай на языке пользователя.'
    ].join('\n');
  }
  function aiApiRequest(messages, opts) {
    var cfg = aiSettings();
    var key = String(cfg.key || '').trim();
    var base = String(cfg.base || '').trim();
    if (!key) return Promise.reject(new Error('Не указан API-ключ. Откройте «Настройки» → «ИИ-помощник (API)» и введите ключ.'));
    if (!base) return Promise.reject(new Error('Не указан Базовый URL. Откройте «Настройки» → «ИИ-помощник (API)».'));
    var url = aiEndpointUrl(base);
    if (!/^https?:\/\//i.test(url)) return Promise.reject(new Error('Базовый URL должен начинаться с http:// или https://'));
    var model = String(cfg.model || '').trim() || 'gpt-4o-mini';
    var provider = String(cfg.provider || '').trim();
    var body = { model: model, messages: messages, temperature: (opts && opts.temperature != null) ? opts.temperature : 0.2, stream: false };
    if (opts && opts.max_tokens) body.max_tokens = opts.max_tokens;
    var headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key };
    if (provider) headers['X-Provider-Id'] = provider;
    if (provider.toLowerCase() === 'openrouter') { headers['HTTP-Referer'] = 'https://sportwire.local'; headers['X-Title'] = 'SportWire Studio'; }
    var payload = JSON.stringify(body);
    function parseResp(status, text) {
      var j = null;
      try { j = JSON.parse(text); } catch (e) { }
      if (status < 200 || status >= 300) {
        var em = '';
        if (j && j.error) em = (typeof j.error === 'string') ? j.error : (j.error.message || JSON.stringify(j.error));
        if (!em) em = String(text || '').slice(0, 400);
        throw new Error('Ошибка API (' + status + '): ' + em);
      }
      if (!j) throw new Error('Ответ API — не JSON: ' + String(text || '').slice(0, 300));
      if (j.error) throw new Error('Ошибка API: ' + (j.error.message || JSON.stringify(j.error)));
      return j;
    }
    if (HOST.available && typeof HOST.call === 'function') {
      return HOST.call('httpJson', { url: url, method: 'POST', headers: headers, body: payload, timeoutMs: 120000 }).then(function (res) {
        return parseResp((res && res.status) || 0, (res && res.body) || '');
      });
    }
    return fetch(url, { method: 'POST', headers: headers, body: payload }).then(function (r) {
      return r.text().then(function (txt) { return parseResp(r.status, txt); });
    });
  }
  function aiContentFromResponse(j) {
    if (!j) return '';
    if (typeof j === 'string') return j;
    if (Array.isArray(j.choices) && j.choices.length) {
      var c = j.choices[0];
      if (c && c.message) {
        if (typeof c.message.content === 'string') return c.message.content;
        if (Array.isArray(c.message.content)) return c.message.content.map(function (x) { return x && x.text ? x.text : ''; }).join('');
      }
      if (c && typeof c.text === 'string') return c.text;
    }
    if (j.message) return typeof j.message.content === 'string' ? j.message.content : '';
    if (typeof j.output_text === 'string') return j.output_text;
    return '';
  }
  function aiNormalizeSpec(o) {
    var pal = ['#c62828', '#1c1f24', '#e8b400', '#2e7d32', '#1565c0', '#e05a8a', '#ef6c00', '#8e8e8e', '#6a1b9a', '#2f6fb0'];
    var rawPins = Array.isArray(o.pins) ? o.pins : [];
    var pins = rawPins.slice(0, 200).map(function (p, i) {
      if (typeof p === 'string') p = { name: p };
      p = p || {};
      var label = p.label != null ? String(p.label) : (p.id != null ? String(p.id) : String(i + 1));
      var col = /^#[0-9a-f]{3,6}$/i.test(String(p.color || '')) ? String(p.color) : pal[i % pal.length];
      var role = (p.role === 'power' || p.role === 'ground') ? p.role : 'signal';
      return { id: p.id != null ? String(p.id) : label, label: label, name: String(p.name || p.description || ('Контакт ' + label)), color: col, role: role, note: String(p.note || '') };
    });
    if (!pins.length) return null;
    var rows = parseInt(o.rows, 10) || 0, cols = parseInt(o.cols, 10) || 0;
    if (!rows || !cols) { cols = Math.max(1, Math.min(30, Math.ceil(Math.sqrt(pins.length)))); rows = Math.ceil(pins.length / cols); }
    var cat = String(o.cat || o.category || 'Пользовательские');
    var nm = String(o.name || 'ИИ-компонент').trim().slice(0, 80) || 'ИИ-компонент';
    var id = String(o.id || '').replace(/[^A-Za-z0-9_]/g, '');
    if (!id) id = 'custom_ai_' + Date.now().toString(36) + Math.floor(Math.random() * 1000);
    if (id.indexOf('custom_') !== 0) id = 'custom_' + id;
    var prefix = String(o.prefix || 'X').replace(/[^A-Za-zА-Яа-я0-9]/g, '').slice(0, 8) || 'X';
    return {
      template: 'generic', coding: 1, base: 'pdm30', id: id, name: nm, prefix: prefix, cat: cat,
      pins: pins, rows: Math.max(1, Math.min(20, rows)), cols: Math.max(1, Math.min(30, cols)), aiGenerated: true
    };
  }
  function aiExtractSpecFromText(text) {
    var str = String(text || '').trim();
    if (!str) return null;
    var fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(str);
    var cand = fence ? fence[1].trim() : str;
    var start = cand.indexOf('{'), end = cand.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    var o = null;
    try { o = JSON.parse(cand.slice(start, end + 1)); } catch (e) { return null; }
    if (!o || typeof o !== 'object' || !Array.isArray(o.pins) || !o.pins.length) return null;
    try { return aiNormalizeSpec(o); } catch (e) { return null; }
  }
  function aiThinkingPush() {
    var log = document.getElementById('aiChat'); if (!log) return null;
    var d = document.createElement('div'); d.className = 'ai-msg bot ai-thinking'; d.innerHTML = 'ИИ думает…';
    log.appendChild(d); log.scrollTop = log.scrollHeight; return d;
  }
  function aiSetSendBusy(busy) {
    var sb = document.getElementById('aiSend');
    if (sb) { sb.disabled = !!busy; sb.textContent = busy ? '… ИИ думает' : '✦ Сгенерировать'; }
    aiState.busy = !!busy;
  }
  (function bindAiSettingsUi() {
    var dl = document.getElementById('stAiProviderList');
    if (dl) dl.innerHTML = AI_PROVIDER_PRESETS.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.title) + '</option>'; }).join('');
    var ml = document.getElementById('stAiModelList');
    if (ml) ml.innerHTML = AI_PROVIDER_PRESETS.map(function (p) { return '<option value="' + esc(p.model) + '">' + esc(p.title) + '</option>'; }).join('');
    function bindField(id, key) {
      var el = document.getElementById(id); if (!el) return;
      el.addEventListener('input', function () {
        aiSettings()[key] = el.value.trim();
        aiPersist();
        var st = document.getElementById('stAiStatus'); if (st && st.dataset.msg) { delete st.dataset.msg; st.textContent = ''; }
        aiUpdateFootNote();
      });
    }
    bindField('stAiKey', 'key'); bindField('stAiBase', 'base'); bindField('stAiProvider', 'provider'); bindField('stAiModel', 'model');
    var prov = document.getElementById('stAiProvider');
    if (prov) prov.addEventListener('change', function () {
      var p = aiProviderPreset(prov.value);
      if (!p) return;
      var b = document.getElementById('stAiBase'), m = document.getElementById('stAiModel');
      if (b && !b.value.trim()) { b.value = p.base; aiSettings().base = p.base; }
      if (m && !m.value.trim()) { m.value = p.model; aiSettings().model = p.model; }
      aiPersist(); aiUpdateFootNote();
    });
    var fill = document.getElementById('stAiFill');
    if (fill) fill.addEventListener('click', function () {
      var p = aiProviderPreset(aiSettings().provider);
      if (!p) { toast('Неизвестный идентификатор поставщика. Используйте: ' + AI_PROVIDER_PRESETS.map(function (x) { return x.id; }).join(', '), 'err'); return; }
      var b = document.getElementById('stAiBase'), m = document.getElementById('stAiModel');
      if (b) b.value = p.base;
      if (m) m.value = p.model;
      aiSettings().base = p.base; aiSettings().model = p.model;
      aiPersist(); aiUpdateFootNote();
      toast('Подставлены URL и модель для «' + p.title + '»', 'ok');
    });
    var test = document.getElementById('stAiTest');
    if (test) test.addEventListener('click', function () {
      var st = document.getElementById('stAiStatus');
      var cfg = aiSettings();
      if (!String(cfg.key || '').trim() || !String(cfg.base || '').trim()) { if (st) { st.dataset.msg = '1'; st.style.color = 'var(--warn)'; st.textContent = 'Укажите API-ключ и Базовый URL.'; } return; }
      if (st) { st.style.color = ''; st.textContent = 'Проверяю подключение…'; delete st.dataset.msg; }
      test.disabled = true;
      aiApiRequest([{ role: 'user', content: 'Ответь одним словом: ok' }], { temperature: 0, max_tokens: 8 }).then(function (j) {
        test.disabled = false;
        var c = aiContentFromResponse(j);
        if (st) { st.dataset.msg = '1'; st.style.color = 'var(--ok)'; st.textContent = '✓ Подключение работает: ' + (c || 'ok').slice(0, 80).replace(/\s+/g, ' '); }
        toast('ИИ подключён', 'ok');
      }).catch(function (err) {
        test.disabled = false;
        if (st) { st.dataset.msg = '1'; st.style.color = 'var(--danger)'; st.textContent = '✗ ' + (err && err.message ? err.message : String(err)); }
        toast('ИИ: ошибка подключения', 'err');
      });
    });
  })();


  /* ---- 3D-модели: разбор STL / OBJ / GLB, автоопределение гнёзд и ортогональные виды ---- */
  /* ===================== STEP (ISO 10303-21): рёбра, дуги, контуры ===================== */
  /* Распиновка STEP по замкнутым контурам на ближней к камере стороне: работает и на переди, и на тыле */
  /* Запасной вариант для STEP: точные окружности, лежащие на выбранной стороне лицом к камере */
  /* Каркасный вид STEP: рёбра и дуги с глубинной градацией (без заливки граней) */

  /* Векторная иллюстрация: контуры корпуса + контуры карманов и номера контактов */
  function aiModelPinStroke(col, inPrint) {
    if (inPrint) return '#1a2026';
    var c = String(col || '#ff9a4d'), m = /^#([0-9a-f]{6})$/i.exec(c);
    if (m) {
      var n = parseInt(m[1], 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
      if (r + g + b < 150) return '#8ea3b8';
    }
    return c;
  }

  function aiModelVecBody(model, pins, kind, inPrint, interactive, flip) {
    if (!model || !model.vec || !model.vec[kind]) return '';
    var v = model.vec[kind], W = kind === 'top' ? model.topW : model.pinoutW, H = kind === 'top' ? model.topH : model.pinoutH;
    var pal = inPrint
      ? { ofill: '#ffffff', ostroke: '#1a2026', ow: 2.0, istroke: '#5f6d7b', iw: 1.25 }
      : (kind === 'pinout'
        ? { ofill: '#1c2836', ostroke: '#c9d8e9', ow: 4.0, istroke: '#8aa6c1', iw: 2.5 }
        : { ofill: '#0c131a', ostroke: '#93a8bd', ow: 2.2, istroke: '#546b81', iw: 1.45 });
    var s = '';
    var contours = '';
    (v.outer || []).forEach(function (d) { contours += '<path d="' + d + '" fill="' + pal.ofill + '" stroke="' + pal.ostroke + '" stroke-width="' + pal.ow + '" stroke-linejoin="round"/>'; });
    (v.inner || []).forEach(function (d) { contours += '<path d="' + d + '" fill="none" stroke="' + pal.istroke + '" stroke-width="' + pal.iw + '" stroke-linejoin="round"' + (kind === 'pinout' && !inPrint ? '' : ' opacity="0.9"') + '/>'; });
    /* разворот пинов: зеркалим контуры по горизонтали, номера остаются читаемыми (справа налево) */
    if (flip) s += '<g transform="translate(' + W + ',0) scale(-1,1)">' + contours + '</g>'; else s += contours;
    if (kind !== 'pinout' || !pins || !pins.length) return s;
    var mpins = model.pins || [];
    /* все контакты на распиновке — одного размера (по медиане измеренных карманов) */
    var bws = [], bhs = [];
    for (var z0 = 0; z0 < mpins.length; z0++) {
      var mz = mpins[z0];
      if (mz && mz.bwN != null) { bws.push(mz.bwN); bhs.push(mz.bhN != null ? mz.bhN : mz.bwN); }
    }
    bws.sort(function (a, b) { return a - b; }); bhs.sort(function (a, b) { return a - b; });
    var ubw = Math.max(16, (bws.length ? bws[Math.floor(bws.length / 2)] : 0.06) * W);
    var ubh = Math.max(16, (bhs.length ? bhs[Math.floor(bhs.length / 2)] : 0.09) * H);
    for (var i = 0; i < pins.length; i++) {
      var p = pins[i], mp = mpins[i]; if (!mp) continue;
      var cx = (flip ? 1 - mp.nx : mp.nx) * W, cy = mp.ny * H;
      var bw = ubw, bh = ubh;
      var rx = Math.min(bw, bh) * (Math.abs(bw - bh) < Math.min(bw, bh) * 0.25 ? 0.5 : 0.28);
      if (interactive) s += '<g data-aipin="' + i + '" class="ai-pin-g">';
      s += '<rect x="' + round1(cx - bw / 2) + '" y="' + round1(cy - bh / 2) + '" width="' + round1(bw) + '" height="' + round1(bh) + '" rx="' + round1(rx) + '" fill="' + (inPrint ? '#ffffff' : '#070d13') + '" stroke="' + esc(aiModelPinStroke(p.color, inPrint)) + '" stroke-width="' + (inPrint ? 1.8 : 2.6) + '"/>';
      var lab = p.label != null ? String(p.label) : String(p.id);
      var fs = Math.min(34, Math.min(bw, bh) * 0.56);
      if (lab.length > 2) fs *= 0.78;
      fs = Math.max(9, fs);
      s += '<text x="' + round1(cx) + '" y="' + round1(cy + fs * 0.35) + '" text-anchor="middle" fill="' + (inPrint ? '#1a2026' : '#eef5fb') + '" font-size="' + round1(fs) + '" font-weight="700" font-family="Segoe UI,Inter,system-ui,sans-serif" pointer-events="none">' + esc(lab) + '</text>';
      if (interactive) s += '</g>';
    }
    return s;
  }
  function aiModelSizeText(model) {
    if (!model) return '';
    if (model.format === 'STEP') return (model.edges || 0) + ' рёбер';
    return (model.tris || 0) + ' треуг.';
  }
  function aiModelPinoutBody(model, pins) {
    var W = model.pinoutW, H = model.pinoutH;
    var s = '<image x="0" y="0" width="' + W + '" height="' + H + '" href="' + model.pinoutImg + '" preserveAspectRatio="none"/>';
    var pts = model.pins || [], labels = pins || [];
    if (!pts.length) return s;
    var baseFs = Math.max(16, Math.round(W * 0.036)), baseR = baseFs * 0.92;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i], maxR = baseR;
      for (var j = 0; j < pts.length; j++) {
        if (i === j) continue;
        var dd = Math.sqrt(Math.pow((pts[j].nx - p.nx) * W, 2) + Math.pow((pts[j].ny - p.ny) * H, 2));
        if (dd < maxR * 1.9) maxR = Math.min(maxR, dd * 0.46);
      }
      var r = Math.max(7, Math.min(maxR, (p.rad || baseR) * 0.92));
      var fs = Math.max(9, Math.round(r * 1.12));
      var x = p.nx * W, y = p.ny * H;
      var lab = labels[i] ? (labels[i].label != null ? labels[i].label : labels[i].id) : String(i + 1);
      s += '<circle cx="' + round1(x) + '" cy="' + round1(y) + '" r="' + round1(r) + '" fill="#c95d0e" stroke="#fff3e4" stroke-width="' + Math.max(1.5, r * 0.11) + '"/>';
      s += '<text x="' + round1(x) + '" y="' + round1(y + fs * 0.36) + '" text-anchor="middle" fill="#ffffff" font-size="' + fs + '" font-weight="800" font-family="Segoe UI,Inter,system-ui,sans-serif" pointer-events="none">' + esc(String(lab)) + '</text>';
    }
    return s;
  }
  function aiModelTopBody(model) {
    return '<image x="0" y="0" width="' + model.topW + '" height="' + model.topH + '" href="' + model.topImg + '" preserveAspectRatio="none"/>';
  }
  function aiSpecToRec(spec) {
    return {
      id: spec.id, name: spec.name, prefix: spec.prefix, cat: spec.cat,
      aiTemplate: (spec.template === 'ss34' || spec.template === 'pdm' || spec.template === 'model') ? spec.template : null,
      coding: spec.template === 'ss34' ? spec.coding : null,
      baseTemplate: spec.template === 'pdm' ? spec.base : null,
      aiModel: spec.model ? (function () {
        var m = {}, k;
        for (k in spec.model) if (Object.prototype.hasOwnProperty.call(spec.model, k) && k !== 'thumbs' && k !== 'viewScores') m[k] = spec.model[k];
        return m;
      })() : null,
      pins: spec.pins.map(function (p) {
        return { id: p.id, name: p.name || '', label: p.label != null ? p.label : p.id, color: p.color || '#9aa4ad', note: p.note || '',
          x: p.x, y: p.y, dir: p.dir || null, role: p.role || 'signal' };
      }),
      rows: spec.rows, cols: spec.cols, view: 'front', flip: !!spec.flip
    };
  }
  function aiPinoutPreviewSvg(spec, interactive) {
    if (spec.template === 'model' && spec.model) {
      var mm = spec.model;
      if (mm.vec && mm.vec.pinout) return '<svg class="ai-svg" viewBox="0 0 ' + mm.pinoutW + ' ' + mm.pinoutH + '" preserveAspectRatio="xMidYMid meet">' + aiModelVecBody(mm, spec.pins, 'pinout', false, !!interactive, !!spec.flip) + '</svg>';
      if (mm.pinoutImg) return '<svg class="ai-svg" viewBox="0 0 ' + mm.pinoutW + ' ' + mm.pinoutH + '" preserveAspectRatio="xMidYMid meet">' + aiModelPinoutBody(mm, spec.pins) + '</svg>';
    }
    if (spec.template === 'ss34' || spec.template === 'pdm') {
      var def = aiTemplateDefFromRec(aiSpecToRec(spec));
      var c = { id: 'aiPrev', type: def.id, viewSide: 'back', pinNames: {} };
      var inner = spec.template === 'ss34' ? superSealSingleFaceIllo(c, def, false) : faceIllo(c, def, false);
      return '<svg class="ai-svg" viewBox="0 0 472 238" preserveAspectRatio="xMidYMid meet">' + inner + '</svg>';
    }
    return '<div class="ai-svg">' + pinoutSVG(spec.pins.map(function (p) { return { id: p.label != null ? p.label : p.id }; }), spec.rows, spec.cols, 'back', 34, 100000, null) + '</div>';
  }
  function aiTopViewPreviewSvg(spec) {
    if (spec.template === 'model' && spec.model) {
      var mm = spec.model;
      if (mm.vec && mm.vec.top) return '<svg class="ai-svg ai-svg-top" viewBox="0 0 ' + mm.topW + ' ' + mm.topH + '" preserveAspectRatio="xMidYMid meet">' + aiModelVecBody(mm, null, 'top', false) + '</svg>';
      if (mm.topImg) return '<svg class="ai-svg ai-svg-top" viewBox="0 0 ' + mm.topW + ' ' + mm.topH + '" preserveAspectRatio="xMidYMid meet">' + aiModelTopBody(mm) + '</svg>';
    }
    if (spec.template === 'ss34') {
      return '<svg class="ai-svg ai-svg-top" viewBox="0 0 240 195" preserveAspectRatio="xMidYMid meet">' + connViewTop(0, 0, 240, false) + '</svg>';
    }
    if (spec.template === 'pdm') {
      return '<svg class="ai-svg ai-svg-top" viewBox="0 0 500 198" preserveAspectRatio="xMidYMid meet">' + connViewTop(0, 0, 240, false) + connViewTop(260, 0, 240, false) +
        '<text x="120" y="190" text-anchor="middle" fill="#8ea0b6" font-size="12" font-family="Segoe UI,Inter,system-ui,sans-serif">A · 2389578-1</text>' +
        '<text x="380" y="190" text-anchor="middle" fill="#8ea0b6" font-size="12" font-family="Segoe UI,Inter,system-ui,sans-serif">B · 2389578-2</text></svg>';
    }
    var rec = aiSpecToRec(spec);
    var pseudo = { custom: true, aiTemplate: null, pins: rec.pins.map(function (p) { return { id: p.id }; }), cols: spec.cols, rows: spec.rows };
    return '<svg class="ai-svg ai-svg-top" viewBox="-90 -80 180 160" preserveAspectRatio="xMidYMid meet">' + harnessTopViewSvg({}, pseudo, false) + '</svg>';
  }
  function aiHexColor(c) {
    var s = String(c || '');
    var m6 = /^#([0-9a-f]{6})$/i.exec(s); if (m6) return '#' + m6[1];
    var m3 = /^#([0-9a-f]{3})$/i.exec(s); if (m3) return '#' + m3[1][0] + m3[1][0] + m3[1][1] + m3[1][1] + m3[1][2] + m3[1][2];
    return '#9aa4ad';
  }
  function aiInferGrid(spec) {
    var ps = spec.pins || [], n = ps.length;
    if (!n) return { rows: 1, cols: 1 };
    var has = ps.every(function (p) { return p && typeof p.nx === 'number' && typeof p.ny === 'number'; });
    if (!has) return { rows: Math.max(1, Math.min(20, spec.rows || 1)), cols: Math.max(1, Math.min(20, spec.cols || Math.max(1, n))) };
    var ys = ps.map(function (p) { return p.ny; }).sort(function (a, b) { return a - b; });
    var tol = 0.06, buckets = [];
    ys.forEach(function (y) { if (!buckets.length || y - buckets[buckets.length - 1] > tol) buckets.push(y); });
    var counts = buckets.map(function () { return 0; });
    ps.forEach(function (p) {
      var bi = 0;
      for (var k = 0; k < buckets.length; k++) if (Math.abs(p.ny - buckets[k]) < Math.abs(p.ny - buckets[bi])) bi = k;
      counts[bi]++;
    });
    var cols = Math.max.apply(null, counts);
    return { rows: Math.max(1, Math.min(20, buckets.length)), cols: Math.max(1, Math.min(20, cols)) };
  }
  function aiRenderPreview(spec) {
    var host = document.getElementById('aiPreview'); if (!host) return;
    var isModel = spec.template === 'model' && !!spec.model;
    var canEdit = isModel && !!(spec.model.vec && spec.model.vec.pinout);
    var editing = canEdit && !!aiState.editMode;
    var typeTitle = isModel ? ('3D-модель: ' + spec.model.filename + ' · ' + spec.model.format + ' · ' + aiModelSizeText(spec.model) + ' · векторные контуры') :
      spec.template === 'ss34' ? ('По образцу TE 2389578-' + (spec.coding === 2 ? '2' : '1')) :
      spec.template === 'pdm' ? ('По образцу ' + (spec.base === 'fury' ? 'Link G4X Fury' : 'PDM30')) : (spec.aiGenerated ? 'Спецификация ИИ' : 'Универсальная компоновка');
    var autoUsed = isModel && !spec.edited && spec.model.autoPins && spec.pins.length === spec.model.pinCount;
    var badge = isModel ? (spec.edited ? ('✎ поправлено · ' + spec.pins.length + ' конт.') : (autoUsed ? ('3D · гнёзд: ' + spec.model.pinCount) : ('3D · контактов: ' + spec.pins.length))) :
      spec.template === 'pdm' ? '2 × TE 2389578' : spec.template === 'ss34' ? 'TE 2389578' : 'Свой компонент';
    var modelNote = '';
    if (isModel) {
      if (spec.edited) {
        modelNote = '<div class="ai-pv-model-note">Включены ручные поправки пользователя: контактов — <b>' + spec.pins.length + '</b>. Распиновка исправлена, контуры корпуса — из 3D-модели.</div>';
      } else {
        modelNote = '<div class="ai-pv-model-note' + (autoUsed ? '' : ' warn') + '">' +
          (autoUsed
            ? ('ИИ-анализ 3D-модели: на выбранной стороне автоматически найдено гнёзд — <b>' + spec.model.pinCount + '</b>. Распиновка и вид сверху для жгутов построены по геометрии модели в виде векторных контуров.')
            : (spec.model.autoPins
              ? ('Найдено гнёзд: ' + spec.model.pinCount + ', но в описании указано контактов: <b>' + spec.pins.length + '</b> — использую число из описания и нумерую контакты по сетке. Виды построены по 3D-модели.')
              : ('На выбранной стороне гнёзда не распознаны — контакты (' + spec.pins.length + ') пронумерованы по сетке. Виды построены по 3D-модели; если число неверное, укажите его в описании (например, «24 контакта»).'))) +
          '</div>';
      }
    }
    var gridInfo = editing ? aiInferGrid(spec) : null;
    var editPanel = '';
    if (editing) {
      editPanel = '<div class="ai-edit-panel">' +
        '<label>Контактов<input id="aiEditCount" type="number" min="1" max="120" value="' + spec.pins.length + '"></label>' +
        '<label>Рядов<input id="aiEditRows" type="number" min="1" max="20" value="' + gridInfo.rows + '"></label>' +
        '<label>Колонок<input id="aiEditCols" type="number" min="1" max="20" value="' + gridInfo.cols + '"></label>' +
        '<button type="button" class="btn ghost" data-ai-action="applygrid">Разложить по сетке</button>' +
        '<button type="button" class="btn ghost" data-ai-action="addpin">+ Контакт</button>' +
        '<button type="button" class="btn ghost" data-ai-action="resetc">Сбросить</button>' +
        '<button type="button" class="btn primary" data-ai-action="editdone">Готово</button>' +
        '<div class="ai-edit-hint">Перетаскивайте номера на распиновке на нужные гнёзда. Подписи, цвета и описания редактируются в таблице. «Разложить по сетке» меняет число контактов и раскладывает их ровной сеткой.</div></div>';
    }
    var pinoutSvg = '', topSvg = '';
    try { pinoutSvg = aiPinoutPreviewSvg(spec, editing); } catch (e1) { pinoutSvg = '<div class="spec-empty">Не удалось построить иллюстрацию</div>'; }
    try { topSvg = aiTopViewPreviewSvg(spec); } catch (e2) { topSvg = '<div class="spec-empty">Не удалось построить вид сверху</div>'; }
    var rowsHtml = spec.pins.map(function (p, i) {
      var label = p.label != null ? String(p.label) : String(p.id);
      if (editing) {
        return '<tr>' +
          '<td class="ai-pin-id"><input class="ai-edit-pin-label" data-ai-edit="label" data-ai-idx="' + i + '" value="' + esc(label) + '" title="Обозначение контакта"></td>' +
          '<td><input type="color" class="ai-edit-color" data-ai-edit="color" data-ai-idx="' + i + '" value="' + aiHexColor(p.color) + '" title="Цвет провода"></td>' +
          '<td><input class="ai-edit-pin-name" data-ai-edit="name" data-ai-idx="' + i + '" value="' + esc(p.name || '') + '" placeholder="Описание / цепь"></td>' +
          '<td class="ai-pin-idx">' + (i + 1) + ' <button type="button" class="ai-pin-row-del" data-ai-action="delpin" data-ai-idx="' + i + '" title="Удалить контакт">×</button></td></tr>';
      }
      var idExtra = String(p.id) !== label ? ' <span class="ai-pin-idx">(' + esc(p.id) + ')</span>' : '';
      return '<tr><td class="ai-pin-id">' + esc(label) + idExtra + '</td>' +
        '<td><span class="ai-pin-dot" style="background:' + esc(p.color || '#9aa4ad') + '"></span></td>' +
        '<td class="ai-pin-name">' + esc(p.name || '—') + '</td><td class="ai-pin-idx">' + (i + 1) + '</td></tr>';
    }).join('');
    var headActions = '<div class="ai-pv-head-actions">' +
      (canEdit ? '<button type="button" class="btn ghost ai-flip-toggle' + (spec.flip ? ' active' : '') + '" data-ai-action="flippins" title="Зеркально развернуть распиновку: счёт номеров справа налево">' + (spec.flip ? '⇄ Счёт: справа налево' : '⇄ Развернуть пины') + '</button>' : '') +
      (canEdit ? '<button type="button" class="btn ghost ai-edit-toggle' + (editing ? ' active' : '') + '" data-ai-action="edittoggle" title="Ручные поправки распиновки">' + (editing ? '✓ Поправки' : '✎ Поправки') + '</button>' : '') +
      '<span class="ai-pv-badge' + (isModel ? ' ai-pv-badge-model' : '') + '">' + esc(badge) + '</span></div>';
    host.innerHTML = '<div class="ai-pv-head"><div><div class="ai-pv-name">' + esc(spec.name) + '</div>' +
      '<div class="ai-pv-sub">Префикс: <b>' + esc(spec.prefix) + '</b> · Категория: ' + esc(spec.cat) + ' · ' + esc(typeTitle) + '</div>' + modelNote + '</div>' + headActions + '</div>' +
      editPanel +
      '<div class="ai-pv-list">' +
      '<div class="ai-pv-card ai-pinout-card' + (editing ? ' editing' : '') + '"><div class="ai-pv-card-title"><span>' + (isModel ? (editing ? 'Распиновка · режим поправок: перетащите номера' : 'Иллюстрация распиновки по 3D-модели') : 'Иллюстрация распиновки') + '</span><i>' + (isModel ? 'векторные контуры + гнёзда' : 'как на схеме и в «Жгутах»') + '</i></div>' + pinoutSvg + '</div>' +
      '<div class="ai-pv-card"><div class="ai-pv-card-title"><span>Вид сверху для «Жгутов»' + (isModel ? ' · векторные контуры' : '') + '</span><i>обозначение узла в жгуте</i></div>' + topSvg + '</div>' +
      '<div class="ai-pv-card" style="padding:0;overflow:hidden"><div class="ai-pv-card-title" style="padding:8px 10px 2px;margin:0"><span>Обозначения и описания контактов</span><i>' + spec.pins.length + ' конт.</i></div>' +
      '<div class="ai-pins-wrap" style="border:0;border-top:1px solid var(--line);border-radius:0;max-height:170px"><table class="ai-pins-table"><thead><tr><th>№ конт.</th><th>Цвет</th><th>Описание / цепь</th><th>#</th></tr></thead><tbody>' + rowsHtml + '</tbody></table></div></div>' +
      '</div>';
    var b1 = document.getElementById('aiAddOnly'), b2 = document.getElementById('aiAddPlace');
    if (b1) b1.disabled = false;
    if (b2) b2.disabled = false;
  }
  function aiApplyGridCorrection() {
    var spec = aiState.spec; if (!spec || !spec.model) return;
    var n = parseInt((document.getElementById('aiEditCount') || {}).value, 10) || spec.pins.length;
    var rows = parseInt((document.getElementById('aiEditRows') || {}).value, 10) || 1;
    var cols = parseInt((document.getElementById('aiEditCols') || {}).value, 10) || 1;
    n = Math.max(1, Math.min(120, n)); rows = Math.max(1, Math.min(20, rows)); cols = Math.max(1, Math.min(20, cols));
    var old = spec.pins || [], pal = ['#c62828', '#1c1f24', '#e8b400', '#2e7d32', '#1565c0', '#e05a8a', '#ef6c00', '#8e8e8e', '#6a1b9a', '#2f6fb0'];
    var rowCounts = []; for (var r = 0; r < rows; r++) rowCounts.push(0);
    for (var i = 0; i < n; i++) rowCounts[Math.min(rows - 1, Math.floor(i / cols))]++;
    var arr = [], geom = [], inRow = 0, lastRow = 0;
    for (i = 0; i < n; i++) {
      var row = Math.min(rows - 1, Math.floor(i / cols));
      if (row !== lastRow) { lastRow = row; inRow = 0; }
      var off = (cols - rowCounts[row]) / 2;
      var nx = 0.08 + (off + inRow + 0.5) * (0.84 / cols), ny = 0.1 + (row + 0.5) * (0.8 / rows);
      inRow++;
      var p = old[i];
      if (!p) { var lab = String(i + 1); p = { id: lab, label: lab, name: 'Контакт ' + lab, color: pal[i % pal.length], role: 'signal', note: '' }; }
      p.nx = nx; p.ny = ny; p.x = Math.round(70 + nx * 332); p.y = Math.round(46 + ny * 150);
      p.bwN = Math.max(0.018, 0.62 / cols); p.bhN = Math.max(0.018, 0.52 / rows);
      arr.push(p); geom.push({ nx: nx, ny: ny, bwN: p.bwN, bhN: p.bhN, radN: Math.min(p.bwN, p.bhN) / 2 });
    }
    spec.pins = arr; spec.rows = rows; spec.cols = cols; spec.model.pins = geom; spec.edited = true; aiState.editMode = true;
    aiRenderPreview(spec);
    aiChatPush('bot', 'Поправка: контактов — <b>' + n + '</b>, сетка ' + rows + '×' + cols + '. Номера расставлены по сетке; при необходимости перетащите их по гнёздам.');
  }
  function aiAddPinCorrection() {
    var spec = aiState.spec; if (!spec || !spec.model) return;
    var n = spec.pins.length, pal = ['#c62828', '#1c1f24', '#e8b400', '#2e7d32', '#1565c0', '#e05a8a', '#ef6c00', '#8e8e8e', '#6a1b9a', '#2f6fb0'];
    var next = n + 1;
    if (n) { var nums = spec.pins.map(function (p) { return parseInt(p.label, 10); }).filter(function (x) { return isFinite(x); }); if (nums.length) next = Math.max.apply(null, nums) + 1; }
    var lab = String(next), last = spec.pins[n - 1] || null;
    var bw = last && last.bwN ? last.bwN : 0.06, bh = last && last.bhN ? last.bhN : 0.09;
    var p = { id: lab, label: lab, name: 'Контакт ' + lab, color: pal[n % pal.length], role: 'signal', note: '', nx: 0.5, ny: 0.5, bwN: bw, bhN: bh, radN: Math.min(bw, bh) / 2 };
    p.x = Math.round(70 + 0.5 * 332); p.y = Math.round(46 + 0.5 * 150);
    spec.pins.push(p);
    spec.model.pins = spec.model.pins || []; spec.model.pins.push({ nx: 0.5, ny: 0.5, bwN: bw, bhN: bh, radN: Math.min(bw, bh) / 2 });
    spec.edited = true; aiState.editMode = true; aiRenderPreview(spec);
  }
  function aiDeletePinCorrection(idx) {
    var spec = aiState.spec; if (!spec || !spec.pins || !spec.pins[idx]) return;
    spec.pins.splice(idx, 1);
    if (spec.model && spec.model.pins) spec.model.pins.splice(idx, 1);
    spec.edited = true; aiState.editMode = true; aiRenderPreview(spec);
  }
  function aiResetCorrections() {
    aiState.editMode = false;
    if (aiState.spec) aiRenderPreview(aiState.spec);
  }
  function aiChatPush(who, html) {
    var log = document.getElementById('aiChat'); if (!log) return;
    var d = document.createElement('div');
    d.className = 'ai-msg ' + who; d.innerHTML = html;
    log.appendChild(d); log.scrollTop = log.scrollHeight;
  }
  function aiEnsureGreeting() {
    var log = document.getElementById('aiChat'); if (!log || log.childNodes.length) return;
    var cfg = aiSettings();
    var ok = !!(String(cfg.key || '').trim() && String(cfg.base || '').trim());
    aiChatPush('bot', '<b>Здравствуйте! Я — ИИ-помощник SportWire (реальный ИИ через API).</b>\nОпишите компонент — я верну его спецификацию: например, «Создай разъём XT60 на 2 контакта: 1 — плюс (красный), 2 — минус (чёрный)» или «Создай модуль PDM на 68 контактов: …».\n' + (ok ? ('Настроено: <b>' + esc(cfg.model || 'модель по умолчанию') + '</b> · ' + esc(aiEndpointUrl(cfg.base)) + '.') : '⚠ <b>ИИ не настроен:</b> откройте «Настройки» → «ИИ-помощник — реальный ИИ (OpenAI-совместимый API)» и укажите Ключ API и Базовый URL.'));
  }
  function aiResetModelUi() {
    aiState.model = null; aiState.parsed = null; aiState.thumbs = null; aiState.orient = { pin: 'auto', top: 'auto' }; aiState.lastPrompt = ''; aiState.editMode = false; aiState.pinDrag = null;
    var fi = document.getElementById('aiModelFile'); if (fi) fi.value = '';
    var info = document.getElementById('aiModelInfo');
    if (info) { info.className = 'ai-model-info'; info.textContent = 'STL · OBJ · GLB · STEP — или перетащите файл сюда: помощник построит векторные контуры разъёма'; }
    var oh = document.getElementById('aiOrient'); if (oh) oh.hidden = true;
    var pv = document.getElementById('aiPinViews'), tv = document.getElementById('aiTopViews');
    if (pv) pv.innerHTML = ''; if (tv) tv.innerHTML = '';
  }
  function aiHandleSend() {
    var inp = document.getElementById('aiPrompt'); if (!inp) return;
    var txt = inp.value.trim(); if (!txt) return;
    if (aiState.busy) return;
    aiState.lastPrompt = txt; aiState.editMode = false; aiState.pinDrag = null;
    aiChatPush('user', esc(txt));
    inp.value = '';
    var cfg = aiSettings();
    if (!String(cfg.key || '').trim() || !String(cfg.base || '').trim()) {
      aiChatPush('bot', '⚠ <b>ИИ ещё не настроен.</b> Откройте <b>«Настройки» → «ИИ-помощник — реальный ИИ (OpenAI-совместимый API)»</b> и укажите <b>Ключ API</b> и <b>Базовый URL</b> (идентификатор поставщика и модель — по желанию). <button type="button" class="btn ghost ai-open-settings" data-ai-action="opensettings">Открыть настройки</button>');
      return;
    }
    aiSetSendBusy(true);
    var thinking = aiThinkingPush();
    var msgs = [{ role: 'system', content: aiSystemPrompt() }, { role: 'user', content: txt }];
    aiApiRequest(msgs, { temperature: 0.2 }).then(function (j) {
      if (thinking && thinking.parentNode) thinking.parentNode.removeChild(thinking);
      aiSetSendBusy(false);
      var content = aiContentFromResponse(j);
      aiState.lastRaw = content;
      var spec = aiExtractSpecFromText(content);
      if (spec) {
        aiState.spec = spec;
        aiRenderPreview(spec);
        aiChatPush('bot', 'Готово! ИИ вернул компонент <b>' + esc(spec.name) + '</b> — ' + spec.pins.length + ' конт., сетка ' + spec.rows + '×' + spec.cols + '.<br>Проверьте предпросмотр справа: распиновка, вид сверху и таблица контактов. Нажмите «В библиотеку» или «Добавить и разместить».');
      } else if (content) {
        aiChatPush('bot', esc(content).replace(/\n/g, '<br>'));
      } else {
        aiChatPush('bot', '⚠ ИИ вернул пустой ответ. Проверьте модель и настройки подключения.');
      }
    }).catch(function (err) {
      if (thinking && thinking.parentNode) thinking.parentNode.removeChild(thinking);
      aiSetSendBusy(false);
      aiChatPush('bot', '⚠ <b>Ошибка запроса к ИИ:</b> ' + esc(err && err.message ? err.message : String(err)) + '<br><span class="ai-err-hint">Проверьте Ключ API, Базовый URL, идентификатор поставщика и модель в «Настройках» → «ИИ-помощник (API)».</span>');
    });
  }
  function aiCommitSpec(spec, place) {
    if (!spec) return;
    var rec = aiSpecToRec(spec);
    defineCustomType(rec);
    saveCustomTypes();
    renderPalette();
    projectDirty = true; scheduleAutosave();
    if (place) {
      if (state.viewMode !== 'schem') setViewMode('schem');
      var wpt = toWorld(Math.max(120, (boardEl.clientWidth || 900) / 2), Math.max(120, (boardEl.clientHeight || 600) / 2));
      addComponent(spec.id, wpt.x, wpt.y);
      toast('Компонент «' + spec.name + '» добавлен в библиотеку и размещён на схеме', 'ok');
    } else {
      toast('Компонент «' + spec.name + '» добавлен в библиотеку', 'ok');
    }
    aiState.editMode = false; aiState.pinDrag = null;
    aiResetModelUi();
    closeAiModal();
  }
  function openAiModal() {
    var d = document.getElementById('aiModal'); if (!d) return;
    aiUpdateFootNote();
    aiEnsureGreeting();
    d.hidden = false;
    setTimeout(function () { var i = document.getElementById('aiPrompt'); if (i) i.focus(); }, 60);
  }
  function closeAiModal() { var d = document.getElementById('aiModal'); if (d) d.hidden = true; }
  (function bindAiUi() {
    var dlg = document.getElementById('aiModal'); if (!dlg) return;
    var btn = document.getElementById('btnAi'); if (btn) btn.addEventListener('click', openAiModal);
    var closeBtn = document.getElementById('aiClose'); if (closeBtn) closeBtn.addEventListener('click', closeAiModal);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) closeAiModal(); });
    dlg.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); closeAiModal(); } });
    var aiChatEl = document.getElementById('aiChat');
    if (aiChatEl) aiChatEl.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-ai-action="opensettings"]') : null;
      if (b) { closeAiModal(); openSettingsModal(); }
    });
    var send = document.getElementById('aiSend'); if (send) send.addEventListener('click', aiHandleSend);
    var clear = document.getElementById('aiClear');
    if (clear) clear.addEventListener('click', function () {
      aiState.spec = null;
      aiResetModelUi();
      var log = document.getElementById('aiChat'); if (log) log.innerHTML = '';
      var p = document.getElementById('aiPrompt'); if (p) p.value = '';
      var pv = document.getElementById('aiPreview'); if (pv) pv.innerHTML = '<div class="ai-preview-empty"><span>✦</span>Опишите компонент слева и нажмите «Сгенерировать» — здесь появится предпросмотр: обозначения контактов, иллюстрация распиновки и вид сверху для жгутов.</div>';
      var b1 = document.getElementById('aiAddOnly'), b2 = document.getElementById('aiAddPlace'); if (b1) b1.disabled = true; if (b2) b2.disabled = true;
      aiEnsureGreeting();
    });
    var addOnly = document.getElementById('aiAddOnly'); if (addOnly) addOnly.addEventListener('click', function () { if (aiState.spec) aiCommitSpec(aiState.spec, false); });
    var addPlace = document.getElementById('aiAddPlace'); if (addPlace) addPlace.addEventListener('click', function () { if (aiState.spec) aiCommitSpec(aiState.spec, true); });
    var promptEl = document.getElementById('aiPrompt');
    if (promptEl) promptEl.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); aiHandleSend(); } });
    dlg.querySelectorAll('[data-ai-prompt]').forEach(function (b) {
      b.addEventListener('click', function () { var p = document.getElementById('aiPrompt'); if (p) p.value = b.getAttribute('data-ai-prompt'); aiHandleSend(); });
    });
    /* предпросмотр: поправки — перетаскивание номеров, правка таблицы, кнопки */
    var pvHost = document.getElementById('aiPreview');
    if (pvHost) {
      pvHost.addEventListener('pointerdown', function (e) {
        if (!aiState.editMode || !aiState.spec || !aiState.spec.model) return;
        var g = e.target.closest ? e.target.closest('[data-aipin]') : null; if (!g) return;
        var idx = parseInt(g.getAttribute('data-aipin'), 10), spec = aiState.spec;
        if (!spec.pins[idx] || !spec.model.pins || !spec.model.pins[idx]) return;
        var svg = g.closest ? g.closest('svg.ai-svg') : null; if (!svg) return;
        e.preventDefault();
        var dragSx = spec.flip ? 1 - spec.model.pins[idx].nx : spec.model.pins[idx].nx;
        aiState.pinDrag = { idx: idx, svg: svg, g: g, startX: e.clientX, startY: e.clientY, origSx: dragSx, origSy: spec.model.pins[idx].ny, moved: false, pointerId: e.pointerId };
        try { pvHost.setPointerCapture(e.pointerId); } catch (err) { }
      });
      pvHost.addEventListener('pointermove', function (e) {
        var dr = aiState.pinDrag; if (!dr) return;
        var spec = aiState.spec, model = spec && spec.model; if (!model || !spec.pins[dr.idx]) return;
        var ctm = dr.svg.getScreenCTM && dr.svg.getScreenCTM(); if (!ctm) return;
        var pt = dr.svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
        var loc = pt.matrixTransform(ctm.inverse());
        var sx = Math.max(0.03, Math.min(0.97, loc.x / model.pinoutW)), sy = Math.max(0.03, Math.min(0.97, loc.y / model.pinoutH));
        if (!dr.moved && (Math.abs(e.clientX - dr.startX) + Math.abs(e.clientY - dr.startY) < 3)) return;
        dr.moved = true;
        var nx = spec.flip ? 1 - sx : sx, ny = sy;
        model.pins[dr.idx].nx = nx; model.pins[dr.idx].ny = ny;
        spec.pins[dr.idx].nx = nx; spec.pins[dr.idx].ny = ny;
        spec.pins[dr.idx].x = Math.round(70 + nx * 332); spec.pins[dr.idx].y = Math.round(46 + ny * 150);
        dr.g.setAttribute('transform', 'translate(' + round1((sx - dr.origSx) * model.pinoutW) + ',' + round1((sy - dr.origSy) * model.pinoutH) + ')');
      });
      var endPinDrag = function () {
        var dr = aiState.pinDrag; if (!dr) return;
        aiState.pinDrag = null;
        try { pvHost.releasePointerCapture(dr.pointerId); } catch (err) { }
        if (dr.moved && aiState.spec) {
          aiState.spec.edited = true;
          aiRenderPreview(aiState.spec);
          aiChatPush('bot', 'Позиция контакта «' + esc(String((aiState.spec.pins[dr.idx] || {}).label || (dr.idx + 1))) + '» исправлена вручную.');
        }
      };
      pvHost.addEventListener('pointerup', endPinDrag);
      pvHost.addEventListener('pointercancel', endPinDrag);
      pvHost.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('[data-ai-action]') : null; if (!btn) return;
        var act = btn.getAttribute('data-ai-action');
        if (act === 'flippins') { if (aiState.spec) { aiState.spec.flip = !aiState.spec.flip; aiRenderPreview(aiState.spec); } return; }
        if (act === 'edittoggle') { aiState.editMode = !aiState.editMode; aiRenderPreview(aiState.spec); return; }
        if (act === 'editdone') { aiState.editMode = false; aiRenderPreview(aiState.spec); return; }
        if (act === 'resetc') { aiResetCorrections(); return; }
        if (act === 'addpin') { aiAddPinCorrection(); return; }
        if (act === 'delpin') { aiDeletePinCorrection(parseInt(btn.getAttribute('data-ai-idx'), 10)); return; }
        if (act === 'applygrid') { aiApplyGridCorrection(); return; }
      });
      pvHost.addEventListener('change', function (e) {
        var el = e.target; if (!el || !el.getAttribute) return;
        var fld = el.getAttribute('data-ai-edit'); if (!fld) return;
        var idx = parseInt(el.getAttribute('data-ai-idx'), 10), spec = aiState.spec;
        if (!spec || !spec.pins[idx]) return;
        if (fld === 'label') { var v = String(el.value || '').trim(); if (v) spec.pins[idx].label = v; }
        else if (fld === 'name') { spec.pins[idx].name = String(el.value || ''); }
        else if (fld === 'color') { spec.pins[idx].color = el.value || '#9aa4ad'; }
        spec.edited = true;
        aiRenderPreview(spec);
      });
    }
  })();

  /* История версий для окна «Что нового» — сгенерировано из CHANGELOG.md (v1.17.0) */
  var APP_CHANGELOG_MD = "# История изменений SportWire Studio\n\nНомер версии в приложении (`APP_VERSION` в `app/js/app.js`) всегда совпадает с тегом релиза на GitHub (`vX.Y.Z`).\nРабочая версия меняется по команде владельца проекта; публикация — отдельной командой.\n\n## [1.18.1] — 2026-12-25\n\n**Исправлено подключение ИИ-помощника к API по HTTPS.**\n\n- **Ошибка «Не удалось создать защищенный канал SSL/TLS»** — HTTP-мост хоста (`httpJson`) теперь явно включает TLS 1.2 (и TLS 1.1) в `ServicePointManager.SecurityProtocol`: .NET Framework по умолчанию предлагал TLS 1.0, который современные API (OpenAI, DeepSeek, OpenRouter и др.) отклоняют. Также отключён заголовок `Expect: 100-continue`.\n- При ошибке TLS/сертификата в чате ИИ теперь выводится понятная подсказка (проверить системную дату/время, прокси/VPN, корректность Базового URL и https).\n- Тесты: 336 браузерных + 38 Node (без изменений); дополнительно проверено живое HTTPS-подключение к `https://api.deepseek.com/v1` через собранный exe — TLS-рукопожатие проходит, на тестовый ключ возвращается ожидаемый ответ 401.\n\n## [1.18.0] — 2026-12-25\n\n**ИИ-помощник теперь настоящий: подключение к OpenAI-совместимому API. Старый офлайн-генератор и импорт 3D-моделей удалены.**\n\n- **Реальный ИИ вместо локального генератора** — «ИИ-помощник» отправляет описание компонента в выбранную нейросеть (`{Базовый URL}/chat/completions`, формат OpenAI: `Authorization: Bearer <ключ>`, заголовок `X-Provider-Id`) и разбирает JSON-ответ в спецификацию компонента: название, префикс, категория, контакты (описания, цвета, роли), сетка рядов/колонок. Предпросмотр распиновки, вида сверху и таблицы контактов строится как раньше; «В библиотеку» / «Добавить и разместить» добавляют компонент. На обычный вопрос ИИ отвечает текстом в чате; ошибки API показываются понятным сообщением с подсказкой.\n- **Настройки ИИ** — в «Настройках» новая секция «ИИ-помощник — реальный ИИ (OpenAI-совместимый API)»: **Ключ API**, **Базовый URL**, **Идентификатор поставщика**, **Модель**; пресеты поставщиков (openai, deepseek, openrouter, groq, mistral, gemini, together, ollama, lmstudio) подставляют URL и модель; кнопки «Подставить URL и модель» и «Проверить подключение». Значения сохраняются локально (`sportwire.settings.v1`); ключ никуда не отправляется, кроме указанного URL. В окне ИИ показывается текущий статус («ИИ: модель · URL»).\n- **Удалено** — локальный офлайн-генератор «ИИ-помощник» (шаблоны PDM/Link/TE и разбор описания по словам), загрузка 3D-моделей (STL/OBJ/GLB/STEP) в окне помощника, выбор ориентации и ручные поправки распиновки по 3D-модели. Встроенные векторные контуры разъёмов (26 встроенных типов) сохранены.\n- **HTTP-мост хоста** — новый метод `httpJson` в Windows-приложении выполняет POST-запросы к API из C# (в обход CORS WebView2) с тайм-аутом 120 с; в веб-версии используется `fetch`.\n- Тесты: **336** браузерных + 38 Node (+16 проверок: окно ИИ без офлайн-генератора/3D, поля настроек ИИ и пресеты поставщиков, сохранение, «Проверить подключение», запрос `{URL}/chat/completions` с `Authorization: Bearer` и `X-Provider-Id`, разбор JSON-ответа и предпросмотр, добавление компонента в библиотеку, текстовый ответ, ошибка API 401, подсказка без ключа).\n\n## [1.17.0] — 2026-12-23\n\n**Крупное обновление интерфейса: главное меню, сворачиваемая левая панель, переименование контактов на канве, маркеры в ПКМ-меню, «Что нового» и другое (8 пунктов).**\n\n- **Переименование контакта на канве** — двойной клик по названию контакта в таблице компонента превращает подпись в поле ввода на месте (без окон и диалогов): Enter или клик мимо — сохранить, Esc — отменить, пусто — имя по умолчанию из библиотеки. Работает для панельных компонентов и face-карточек; имя меняется у экземпляра компонента и сразу обновляется на канве, в распиновке, подсказках, нарезке и отчётах.\n- **Маркеры в ПКМ-меню провода** — в контекстном меню провода появился раздел «Маркеры на концах»: палитра из 12 цветов, кнопка «+ Маркер» и список маркеров провода с «×». Ручные поля отступа убраны везде (меню, «Свойства», вкладка «Провода»): отступы считаются автоматически — первый маркер с небольшим отступом от края, каждый следующий сразу за предыдущим с небольшим зазором; маркеры не накладываются.\n- **Вкладка «Провода»** — убраны ценник «… ₽/м» в шапке «Текущего провода», цены на плашках сечений, текст-подсказка про маркеры и нижний текст про ПВАМ/цены. В меню «Документация» добавлен пункт «Цены», открывающий окно «Цены и наценка».\n- **«Компоненты»** — разделы «Наконечники» и «Концы проводов» стали сворачиваемыми группами (заголовок с шевроном и счётчиком; состояние запоминается, при поиске раскрыты).\n- **«Жгуты» → «Материалы жгута»** — вкладка «Все» убрана; категории «Термоусадка», «Гофра», «Обмотка» показаны сворачиваемыми строками-группами; поиск идёт по всем категориям.\n- **ПКМ по жгуту в «Жгутах»** — контекстное меню (не окно) сразу показывает свойства жгута (От, До, Длина, Ø пучка, Проводов), поле ручной длины, список материалов с отметкой текущего (клик назначает материал), «— Без материала», «Вид расчёта плетения» и «Удалить».\n- **Левая панель и главное меню** — в «Схеме», «Жгутах» и «3D» левая панель скрывается кнопкой-«язычком» (как в «Принципиальной схеме»), состояние запоминается. Кнопка с тремя полосками открывает главное меню: **Проект** (Создание, Открытие, Сохранение проекта), **Обмен** (Экспорт: PNG, PDF, Печать, файл проекта .swproj; Импорт: файл проекта, список проводов), **Отчёты** (Проверки, Спецификация, Документация: Нарезка/Сборка/Ревизии/Цены, Печать), **Приложение** (Настройки, Профиль) — с иконками, горячими клавишами, разделителями и отступами. Переехавшие в меню кнопки из шапки убраны; остались виды, ИИ-помощник, «Плетение», отмена/повтор, тема и зум.\n- **«Что нового»** — двойной клик по строке версии в окне «Настройки» открывает окно «Что нового»: подробное описание текущей версии и полная история версий из CHANGELOG.md (вшита в приложение); окно прокручивается, закрывается по Esc, крестику, клику мимо и кнопке «Закрыть».\n- Тесты: **320** браузерных + 38 Node. Добавлены проверки всех 8 пунктов (переименование контакта, авто-отступы и ПКМ-маркеры, «Цены» и отсутствие цен/текстов, сворачиваемые «Наконечники»/«Концы проводов», категории материалов жгута, ПКМ-меню жгута с назначением материала и длиной, язычок левой панели, главное меню и удалённые кнопки шапки, «Что нового» с историей версий); старые проверки обновлены под новое меню.\n\n## [1.16.0] — 2026-12-23\n\n**Маркеры на концах проводов — цветные «бирки» с отступом от края, на обоих концах, можно несколько.**\n\n- Во вкладке **«Провода»** появился блок **«Маркеры на концах»**: палитра из 12 цветов, поле **«Отступ от края»** (мм) и кнопка **«+ Маркер»**. Маркер рисуется на **обоих концах** провода (с обеих сторон) цветной поперечной меткой; отступ считается от кончика провода в миллиметрах по масштабу схемы (по умолчанию 5 мм/px → 20 мм = 4 px), маркер не наезжает на самый кончик.\n- Можно добавить **несколько маркеров** — с разными цветами и отступами (например, 20 и 45 мм). В списке под палитрой у каждого маркера — цветная точка, редактируемое поле отступа и «×» для удаления. Набор текущего провода сохраняется в настройках (`sportwire.settings.v1` → `wireMarkers`) и применяется к новым проводам (рисование, ответвление, авто-проводка, импорт, MCP `add_wire`).\n- У **выбранного провода** маркеры редактируются в «Свойствах» → секция **«Маркеры на концах»**: добавить (цвет + отступ), изменить отступ, удалить. Маркеры видны в «Схеме» и в печати/PDF; в «Жгутах», 3D и «Принципиальной схеме» не показываются.\n- MCP: `add_wire` принимает `markers: [{color, offset}]` (по умолчанию — текущий набор), `update_wire` — `markers`.\n- Тесты: +14 проверок (блок в «Проводах»; добавление 1-го и 2-го маркеров; список и сохранение в localStorage; маркеры на нарисованном проводе; 4 метки на 2 концах; цвета 2+2; отступы 20 мм → 4 px и 45 мм → 9 px; секция в «Свойствах»; добавление/удаление маркера у существующего провода; правка отступа в списке; удаление из списка) — всего **282** браузерных + 38 Node.\n\n## [1.15.0] — 2026-12-23\n\n**Выделение компонента на принципиальной схеме — белое вместо оранжевого.**\n\n- При клике по компоненту (блоку) на листе **«Принципиальной схемы»** его рамка, пунктирная рамка блока-«земли» и 4 маркера изменения размера теперь **белые** (`#ffffff`) вместо оранжевых (`#ff7a1a`). Выделение остаётся заметным за счёт тени; постоянная акцентная точка в углу блока не менялась.\n- Выделение в «Схеме», «Жгутах» и 3D-виде не менялось (белое в тёмной теме, тёмное в светлой).\n- Тесты: +4 проверки (компонент добавлен на лист принципиальной схемы; клик выделяет его белой рамкой `rgb(255, 255, 255)`; 4 белых маркера размера; в выделенном блоке нет `#ff7a1a`/`rgb(255,122,26)`, кроме постоянной акцентной точки) — всего **268** браузерных + 38 Node.\n\n## [1.14.0] — 2026-12-23\n\n**Поиск во вкладке «Устройства» — по названию, назначению и разъёму.**\n\n- Во вкладке **«Устройства»** снова показана строка поиска (подсказка «Поиск устройства…»): она фильтрует встроенные устройства (PDM30, G4X Fury) и свои — по названию, назначению и разъёму/типу разъёма. Например, «мотор» находит все устройства назначения «Мотор», «pdm» — PDM30, «gt150» — устройства с разъёмом GT150.35-3S-6.\n- Группы назначений с найденными устройствами остаются; при поиске даже свёрнутые группы раскрываются автоматически, а при отсутствии совпадений показывается «Ничего не найдено по запросу …». Очистка поиска возвращает все группы. При переходе на «Компоненты» подсказка снова «Поиск компонента».\n- Тесты: +7 проверок поиска (видимость строки и подсказка; фильтр по назначению «мотор»; по встроенному «pdm»; «Ничего не найдено»; возврат всех групп после очистки; авто-раскрытие свёрнутой группы при поиске; сброс подсказки на «Компонентах») — всего **264** браузерных + 38 Node. В `tests/run-production-e2e.ps1` виртуальный бюджет увеличен с 20 до 45 с — прогон подрос.\n\n## [1.13.0] — 2026-12-23\n\n**Свои устройства: «Фракция» → «Назначение», группы-«вкладки» по назначению, компактные иллюстрации.**\n\n- Понятие «Фракция» заменено на **«Назначение»** во всех местах: поле в окне «Создать / Изменить устройство», подзаголовок окна, свойства компонента, подсказки. Внутреннее поле данных (`fraction`) сохранено — старые устройства и проекты открываются без изменений.\n- В окне создания/изменения устройства поле **«Назначение»** дополнено **чипами существующих назначений** (из своих устройств и компонентов на схеме): клик подставляет значение. Можно ввести новое назначение — после сохранения оно становится группой в «Устройствах». Список назначений также доступен в выпадающем `datalist` поля.\n- Во вкладке **«Устройства»** свои устройства сгруппированы **по назначению** — сворачиваемые группы-«вкладки» с шевроном и счётчиком (как разделы в «Компонентах»): клик скрывает/раскрывает строки, состояние запоминается; встроенные PDM30 / G4X Fury — в группе «Встроенные».\n- **Иллюстрации устройств компактнее**: карточка — горизонтальная строка, миниатюра 56×44 слева (фото — `contain`, SVG — вписаны), название и разъём справа. Названия переносятся, а не обрезаются.\n- Тесты: +9 проверок и обновлены старые (термин «Назначение» в свойствах, группа «Мотор» у устройства; в «Устройствах» нет «Фракции»; группы с шевроном/счётчиком; сворачивание и разворачивание; миниатюра ≤ 60×50; модалка — «Назначение», чипы, подстановка, новое назначение «Питание» становится группой) — всего **257** браузерных + 38 Node, все pass.\n\n## [1.12.0] — 2026-12-23\n\n**«Нарезка», «Сборка» и «Ревизии» вынесены из вкладок правой панели в кнопку «Документы» рядом с PNG / PDF / печатью.**\n\n- В правой панели остались вкладки **«Свойства», «Проверки», «Спецификация»**.\n- Справа вверху, рядом с кнопками **PNG**, **PDF** и **печатью**, добавлена кнопка **«Документы ▾»**: открывает меню с пунктами **«Нарезка»** (лист нарезки проводов), **«Сборка»** (чек-лист сборки) и **«Ревизии»** (снимки и откат проекта). Пункт открывает соответствующую правую панель — как раньше вкладка; кнопка подсвечивается, пока открыт один из этих разделов.\n- Меню позиционируется под кнопкой (не обрезается верхней панелью), закрывается по Esc и клику мимо. Прямые кнопки «Проверки» и «Спецификация» в верхней панели работают как раньше и снимают подсветку «Документов».\n- Тесты: +9 проверок (в правой панели только props/checks/spec; кнопка «Документы» в группе PNG/PDF/печать; скрытое меню и его 3 пункта; открытие меню; «Нарезка», «Сборка», «Ревизии» через меню; возврат на «Свойства»; закрытие по Esc) — всего **248** браузерных + 38 Node, все pass.\n\n## [1.11.1] — 2026-12-23\n\n**Исправлено: черновик провода при трассировке теперь показывается выбранным цветом, сечением и полосой.**\n\n- Раньше «резиновая» линия, которая тянется от контакта при трассировке, всегда была оранжевой (`#ff7a1a`) и фиксированной толщины 2 px. Из-за этого казалось, что новый провод каждый раз «другого цвета», а сечение не меняется — хотя после завершения провод получал выбранные цвет и сечение.\n- Теперь черновик рисуется цветом «Текущего провода» (`state.wireColor`), толщиной по выбранному сечению (`strokeFor`: 0,5 → 1,6 … 2,5 → 2,9 … 25 → 7 px) и с полосой второго цвета (`color2`), оставаясь пунктирным. В светлой теме — двойная инверсия, как у настоящих проводов. На принципиальной схеме черновик связи и раньше окрашивался по цвету провода-кандидата.\n- Тесты: +3 проверки (цвет/толщина черновика, полоса у черновика, итоговый провод после завершения) — всего **239** браузерных + 38 Node, все pass.\n\n## [1.11.0] — 2026-12-23\n\n**Каталог: серии сворачиваются и разворачиваются, у каждого разъёма — мини-иллюстрация.**\n\n- Заголовки серий в каталоге («DT», «DTM», «DTP», «SUPERSEAL», «TE / Corsa» и др.) стали кнопками-«вкладками» с шевроном и счётчиком: клик сворачивает/разворачивает список разъёмов серии (`aria-expanded`, подсказка «Свернуть / Развернуть», стрелка поворачивается). Свёрнутость запоминается на сеанс; при поиске группы автоматически раскрываются.\n- В каждой строке каталога слева — маленькая иллюстрация разъёма (78×56, скруглённая рамка): те же изображения, что в палитре — цветные 3D-превью для TE / Corsa (25 из 26) и векторные виды для DT/DTM/DTP/SUPERSEAL/PDM/Fury и своих разъёмов; у 1813039-1 — векторный вид сверху. Колонка названия/характеристик и кнопка «Добавить на схему» сохранены.\n- Тесты: +7 проверок (серии — кнопки с шевроном и счётчиком, иллюстрация у каждой строки, 3D-превью DL040-20S / вектор 1813039-1, сворачивание и разворачивание TE / Corsa, поиск) — всего **236** браузерных + 38 Node, все pass.\n\n## [1.10.0] — 2026-12-23\n\n**Два режима мыши: W — подключение проводов, V — выбор и перемещение.**\n\n- **W (провода)** — работают только провода и контакты. Клик по контакту начинает провод, клик по второму контакту завершает; клик по проводу выделяет/сдвигает, двойной клик — излом, ручки изломов тянутся. На принципиальной схеме: создание связей от края блока к краю другого блока/перехода, перепривязка связи маркером-«пином» вдоль края, сдвиг связей и изломы. На жгутах: клик по узлу → клик по второму узлу/участку добавляет участок жгута (ветвление). **Компоненты, блоки и узлы жгута в W не двигаются**; в 3D W отключает перетаскивание компонентов (остаётся обзор).\n- **V (выбор)** — компоненты, блоки принципиальной схемы и узлы жгута выделяются и перетаскиваются во всех вкладках; провода/связи можно сдвигать, делать изломы и тянуть свободный конец. **Трассировка отключена**: клик по контакту не начинает провод; **перепривязка к контактам недоступна** (клик по маркеру связи идёт как выделение/перетаскивание блока). Маркеры привязки связи на листе в V не тянутся.\n- Переключение — клавишами **W** / **V** (по коду клавиши, работает в русской раскладке: Ц / М) или кликом по индикатору в статус-баре (`V · выбор` / `W · провода`). В режиме W видна подсказка проводов, курсор на канве — перекрестие. Смена режима отменяет незавершённые черновики (провод/связь/жгут).\n- Тесты: +9 проверок (режим по умолчанию, горячие клавиши и индикатор, W: компонент не двигается + провод создаётся кликами по контактам, V: компонент двигается, клик по контакту не начинает провод, сдвиг провода, излом двойным кликом) — всего **229** браузерных + 38 Node, все pass. Дополнительно проверено сценариями: принципиальная схема (движение блока, создание связи, перепривязка, излом) и жгуты (перетаскивание узла, создание участка).\n\n## [1.9.0] — 2026-12-23\n\n**Распиновка крупнее и непрозрачная, выделение — белое/чёрное, палитра TE / Corsa — по числу контактов.**\n\n- **Распиновка** (векторные контуры из 3D-модели):\n  - у всех 26 встроенных разъёмов появилась непрозрачная заливка силуэта (`vec.pinout.outer` — замкнутый контур по силуэту модели); раньше заливки не было почти ни у кого, и распиновка «просвечивала» фоном;\n  - контуры толще: внешний `4.0` (было `2.2`), внутренние `2.5` (было `1.45`, без полупрозрачности), контакты `2.6` (было `2.0`);\n  - в «Свойствах» блок распиновки растянут на всю ширину панели (+~9 %), на канве иллюстрация распиновки увеличена (0.55 → 0.68) и больше не залезает под карточку разъёма (исправлена обрезка высоты у высоких разъёмов вроде DL040-20S).\n- **Выделение и подсветка** (выбранные компоненты, провода, контакты, элементы жгута, 3D-объекты; наведение на контакт/провод): вместо оранжевого — **белое** в тёмной теме; в светлой теме автоматически инвертируется в **чёрное**. На листе принципиальной схемы (белая бумага) выделение тёмное в обеих темах. Оранжевый акцент интерфейса (вкладки, кнопки) сохранён.\n- **Палитра «Компоненты»**: общий заголовок «TE / CORSA» убран; встроенные разъёмы разложены по сворачиваемым группам-«вкладкам» по числу контактов: **2 конт.** (9), **3 конт.** (2), **4 конт.** (3), **5 конт.** (2), **6 конт.** (4), **16 конт.** (1), **20 конт.** (1), **31 конт.** (1), **34 конт.** (1), **35 конт.** (2) — всего 26. В каталоге серия «TE / Corsa» сохранена.\n- Тесты: +8 проверок (силуэты `outer` у 26, заливка/толщина/ширина распиновки, белое выделение и инверсия в светлой теме, 10 групп по числу контактов) — всего **220** браузерных + 38 Node, все pass.\n\n## [1.8.0] — 2026-12-23\n\n**3D-превью разъёмов TE / CORSA в палитре раскрашены по фото.**\n\n- Раньше рендеры были однотонными серыми; теперь у 25 разъёмов цвета, как на фото Corsa: корпус, лицевая вставка и уплотнитель. Например: TRAPEZ-5S-B — чёрный корпус и синяя вставка; MT-2S-3 / MT-2S-4 / MT-6S-3 — серый корпус, светлая вставка, оранжево-красный уплотнитель; K250-6S — светло-зелёный; SS15-4S — красная вставка и жёлтый уплотнитель; ESJ-2S — жёлтая вставка; GT150.35-3S-6 — белая вставка и фиолетовый уплотнитель; KOM1.1A-2S-1 — чёрный корпус и оранжевый уплотнитель; MP150P-3S — чёрный корпус и фиолетовый уплотнитель; DL040-20S — серый корпус и белая вставка; GET.64-6S-B — оливково-серый; TE.IR.MICRO-1A — серо-фиолетовый; MLC — белые/светло-серые; и т. д.\n- Раскраска — по геометрии: зоны определяются глубиной вдоль оси разъёма и радиусом от центра (вставка / уплотнитель / корпус), цвета взяты с фото Corsa (в STEP-моделях цвета почти белые/служебные и для этого не годятся). Светотень и блики сохранены; PNG 300×210 с прозрачным фоном — как и раньше.\n- Обновлены `isoImg` в `BUILTIN_CONNECTOR_RECORDS` (`app/js/lib.js`) и PNG в `connector-3d-previews\\`. В светлой теме цветные превью инвертируются обратно и выглядят корректно.\n- 1813039-1 без 3D-модели — остаётся векторный вид сверху (без изменений).\n- Тесты: +4 проверки насыщенности превью (K250-6S и SS15-4S — цветные, DL040-20S — серый, isoImg у всех 25) — всего **212** браузерных + 38 Node, все pass.\n\n## [1.7.0] — 2026-12-23\n\n**Светлая и тёмная темы интерфейса.**\n\n- В верхней панели — кнопка переключения темы (☀ / ☾); в «Настройки приложения» → «Оформление» → «Тема интерфейса» (Тёмная / Светлая). Выбор сохраняется в `localStorage` (`sportwire.settings.v1`, поле `theme`) и восстанавливается при запуске без «мигания» тёмной темы (ранний inline-скрипт в `<head>`); «Сбросить настройки» возвращает тёмную тему.\n- `SW.setTheme('light' | 'dark')` — программное переключение темы (для тестов и автоматизации).\n- Светлая тема: палитра инвертируется CSS-фильтром `invert(1) hue-rotate(180deg)` на `body`, поэтому перекрашивается весь интерфейс — панели, модальные окна, SVG-канва, 3D-вид, меню, тосты, поля. Фото, значки и 3D-превью (`img`, `svg image`) инвертируются обратно и остаются в оригинальных цветах. Переменные темы заданы «до-фильтровыми» значениями, чтобы после инверсии получилась задуманная светлая палитра (фон `#f4f6f9`, панели `#fff`, текст `#1a2430`).\n- На «Схеме» сохранены настоящие цвета проводов (слой проводов инвертируется дважды), в «Принципиальной схеме» — белый лист А4 (двойная инверсия доски). Печать, PDF и экспорт PNG идут без фильтра.\n- Тесты: +9 проверок темы — всего **208** браузерных + 38 Node, все pass.\n\n## [1.6.1] — 2026-12-23\n\nИсправлена ориентация 3D-превью в палитре TE / CORSA (вид с лицевой стороны вместо тыльной).\n\n- **TRAPEZ-5S-B, KOM1.1A-2S-1, MT-2S-3, MT-2S-4, DL040-20S, TS090-2S-6** — камера развёрнута на 180° вокруг вертикальной оси: теперь показывается передняя (распиновочная) часть разъёма, а не тыльная (со стороны ввода проводов).\n- **GT150.35-3S-6** — превью повёрнуто на 180° в плоскости кадра (было вверх ногами).\n- **MT-6S-3** — в присланном списке не было, но на превью также была тыльная сторона (видны круглые гнёзда под уплотнители вместо 6 квадратных гнёзд, как на фото) — тоже развёрнут на переднюю.\n- Векторные распиновки и вид сверху (`vec.pinout`, `vec.top`), а также остальные 17 3D-превью не менялись. Обновлены `isoImg` в `BUILTIN_CONNECTOR_RECORDS` и PNG в `connector-3d-previews\\`.\n- Версия поднята до 1.6.1. Тесты без изменений: **199** браузерных + 38 Node, все pass.\n\n## [1.6.0] — 2026-12-23\n\n**В палитре «TE / CORSA» вместо вида сверху — 3D-модель разъёма под углом.**\n\n- У 25 из 26 встроенных разъёмов TE / Corsa плитка в группе «TE / CORSA» (вкладка «Компоненты») теперь показывает объёмный рендер 3D-модели под углом (распиновочная сторона + глубина корпуса) вместо плоского векторного «вида сверху». Рендеры — PNG 300×210 (data-URI, поле `isoImg` в записях `BUILTIN_CONNECTOR_RECORDS`, `app/js/lib.js`); `aiModelDefFromRec` отдаёт их в `def.paletteIllo`.\n- Векторные «распиновка» и «вид сверху» (`vec.pinout`, `vec.top`) сохранены без изменений — они по-прежнему используются в свойствах, жгутах, печати и на схеме.\n- 3D-модели: 11 STEP, уже лежавших в «Скачанные фишки» + 12 STEP `c-*-3d.stp`, скачанных с Corsa (GET.64-6S-B, BD-16S, MQS-6S-A, MLC025/040III-31S/-34S/-35S-A/-35S-B, SS15-4S, TE.IR.MICRO-1A, ESJ-2S, JPTA-2S, TE187-2S) + 2 TE IGS (282762-1, 2050052-2; сохранены как STEP `.stp`). Модели лежат в `E:\\Работа с 3D\\3D Procject\\Разъемы для Sprtwier\\Скачанные фишки`.\n- Ориентация камеры для каждого разъёма подобрана автоматически: проекция HLR сверяется с его распиновкой (совпадение силуэта и внутренних кромок), поэтому 3D-вид развёрнут так же, как распиновка (1.5.1).\n- Исключение: **1813039-1** — 3D-модель для него найти не удалось (TE CAD отдаёт 403; в папке модели не было), его плитка остаётся векторным «видом сверху».\n- Тесты: +7 проверок — всего **199** браузерных + 38 Node, все pass.\n\n## [1.5.1] — 2026-12-22\n\nИсправлена ориентация новых разъёмов: **DL040-20S** и **GT150.35-3S-6** были перевёрнуты на 180° и в распиновке, и в виде сверху.\n\n- **DL040-20S** (item 856, `6189-0714.stp`): распиновка и вид сверху пересобраны из STEP в правильной ориентации; контакт 1 — в левом верхнем гнезде, 20 — в правом нижнем; нумерация по строкам сверху вниз, слева направо (1–4, 5–8, … 17–20). Размеры те же: pinout 900×913, top 240×181, 152/169 контуров.\n- **GT150.35-3S-6** (item 1128, `15397149_3D_STP.stp`): тоже перевёрнут по STEP; контакт 1 — сверху по центру, 2 и 3 — ниже (2 слева, 3 справа); pinout 900×1172, top 240×398.\n- Обновлены и файлы в папке «Скачанные фишки»: `DXF\\6189-0714.dxf`, `DXF\\15397149_3D_STP.dxf` и `DWG\\*.dwg` (r2010) перегенерированы из STEP с той же ориентацией, что и вид в приложении.\n- Встроенные данные (`BUILTIN_CONNECTOR_RECORDS` в `app/js/lib.js`) обновлены; версия поднята до 1.5.1. Тесты: +5 проверок ориентации — всего **192** браузерных + 38 Node, все pass.\n\n## [1.5.0] — 2026-12-22\n\nИтоговый релиз линейки 1.4–1.5. **Библиотека точных разъёмов TE / Corsa — штатная часть приложения**: 26 разъёмов с векторными контурами «распиновка» и «вид сверху» вшиты в код, а не хранятся в пользовательской библиотеке.\n\n### Встроенная библиотека разъёмов (26 + «Дополнительный PDM»)\n- **Данные в коде**: `BUILTIN_CONNECTOR_RECORDS` в `app/js/lib.js`; регистрация — `registerBuiltinConnectors()` в `app/js/app.js` при старте, до загрузки пользовательской библиотеки. Разъёмы доступны на любом ПК, в веб-версии и в новом профиле без `custom-types.json`.\n  - TE: `282762-1`, `1813039-1`, `2050052-2`.\n  - Corsa/TE: `GET.64-6S-B`, `BD-16S`, `MQS-6S-A`, `SS15-4S`, `ESJ-2S`, `JPTA-2S`, `TE187-2S`, `TE.IR.MICRO-1A`, `MLC025/040III-31S`, `-34S`, `-35S-A`, `-35S-B`.\n  - Corsa: `MT-2S-4`, `MP150P-3S`, `MT-6S-3`, `MT-2S-3`, `TS090-2S-6`, `TRAPEZ-5S-B`, `GT150-2S-2`, `K250-6S`, `KOM1.1A-2S-1`, `GT150.35-3S-6` (item 1128, 3 конт., STEP 15397149), `DL040-20S` (item 856, 20 конт., STEP 6189-0714).\n  - «Дополнительный PDM» (68 конт., раздел «Управление») — тоже встроен.\n- **Палитра**: группа **«TE / CORSA»** (26) в разделе «Соединитель»; у встроенных разъёмов нет кнопок ✎ и ×. Пользовательские разъёмы по-прежнему живут в «Свои соединители» и в `custom-types.json`.\n- **Каталог и MCP**: серия «TE / Corsa», `custom: false`; id (`custom_*`) сохранены — старые проекты открываются без изменений. В `custom-types.json` встроенные разъёмы не пишутся.\n- **Контуры**: только видимые кромки (HLR из STEP → DXF, мм 1:1); у каждого разъёма отдельные «распиновка — лицевая сторона» и «вид сверху — для жгутов»; контакты расставлены по гнёздам, нумерация — по корпусу/чертежу (GT150.35 — 1–3, DL040 — 20 гнёзд с нумерацией сверху вниз, слева направо).\n\n### Переименование и свои устройства (из 1.4.0)\n- **Переименовать компонент** — кнопка «✎ Переименовать…» в свойствах: обозначение (ref) и наименование (name), без влияния на другие экземпляры.\n- **Переименовать свой тип** — ✎ на плитке в «Свои соединители»: название типа в палитре/каталоге и у экземпляров.\n- **Свои устройства** — вкладка «Устройства» → «+ Создать устройство»: название, фракция, фото, разъём; карточки в «Своих устройствах», редактирование/удаление, хранение в `custom-devices.json`. Клик или перетаскивание добавляет компонент с именем, фото и фракцией.\n\n### Прочее\n- 1.4.1 — промежуточный релиз с тем же составом встроенной библиотеки; 1.5.0 закрепляет её как штатную часть приложения.\n- **Тесты**: 187 браузерных проверок + 38 Node-тестов материалов жгутов — все pass.\n\n## [1.4.1] — 2026-12-22\n\nТочные разъёмы TE / Corsa стали **встроенной частью приложения**, а не пользовательской библиотекой.\n\n- **26 разъёмов TE / Corsa в коде**: данные (`BUILTIN_CONNECTOR_RECORDS` в `app/js/lib.js`) регистрируются при старте (`registerBuiltinConnectors()` в `app/js/app.js`) до загрузки пользовательской библиотеки, поэтому доступны на любом ПК, в веб-версии и в новом профиле без `custom-types.json`.\n  - TE: `282762-1`, `1813039-1`, `2050052-2`.\n  - Corsa/TE: `GET.64-6S-B`, `BD-16S`, `MQS-6S-A`, `SS15-4S`, `ESJ-2S`, `JPTA-2S`, `TE187-2S`, `TE.IR.MICRO-1A`, `MLC025/040III-31S`, `-34S`, `-35S-A`, `-35S-B`.\n  - Corsa: `MT-2S-4`, `MP150P-3S`, `MT-6S-3`, `MT-2S-3`, `TS090-2S-6`, `TRAPEZ-5S-B`, `GT150-2S-2`, `K250-6S`, `KOM1.1A-2S-1`.\n  - Новые в 1.4.1: `GT150.35-3S-6` (item 1128, 3 конт., STEP 15397149) и `DL040-20S` (item 856, 20 конт., STEP 6189-0714) — контуры из DXF (HLR, только видимые кромки), нумерация по корпусу/чертежу.\n  - Вместе с ними встроен и «Дополнительный PDM» (68 конт., управление) — он больше не считается пользовательским.\n- **Палитра**: новая группа **«TE / CORSA»** (26 разъёмов) в разделе «Соединитель»; свои (пользовательские) разъёмы по-прежнему попадают в «Свои соединители». У встроенных разъёмов нет кнопок ✎ и × — их нельзя переименовать или удалить как пользовательские; id (`custom_*`) сохранены, поэтому старые проекты открываются без изменений.\n- **Каталог**: встроенные разъёмы показываются с серией «TE / Corsa» и признаком `custom: false`; MCP-инструмент `list_catalog` возвращает их так же.\n- **Хранилище**: встроенные разъёмы не записываются в `custom-types.json`; файл теперь пуст (`[]`) — данные приходят из кода. Резервная копия прежнего файла лежит в рабочей папке (`backup-before-builtin-connectors/custom-types.json.bak`). Свои устройства (`custom-devices.json`) остались пользовательскими.\n- **Тесты**: +6 браузерных проверок (26 встроенных, отсутствие `custom`, группа «TE / CORSA», отсутствие ✎/×, добавление на схему, отсутствие записи в localStorage) — всего **187**; Node-тесты 38.\n\n## [1.4.0] — 2026-12-22\n\nРедактирование и свои устройства: переименование компонентов, собственные устройства (фото, фракция, разъём), библиотека точных разъёмов.\n\n### Переименование\n- **Компонент на схеме**: кнопка «✎ Переименовать…» в свойствах выбранного компонента открывает диалог «Переименовать компонент» — позиционное обозначение (ref) и наименование (name). Меняются только у выбранного экземпляра, остальные компоненты того же типа не затрагиваются; изменение отменяется через историю (Ctrl+Z).\n- **Свой тип в библиотеке**: у плиток в разделе «Свои соединители» появился значок ✎ — диалог «Переименовать компонент» меняет название типа в палитре/каталоге и у экземпляров, у которых имя пустое или совпадало со старым; сохраняется в `custom-types.json`.\n\n### Свои устройства\n- Вкладка **«Устройства»** → кнопка **«+ Создать устройство»**: название, **фракция** (свободный текст с подсказками из уже введённых), **фото** (прикрепляется и показывается миниатюрой) и **разъём из компонентов** (список всех разъёмов библиотеки).\n- Созданное устройство появляется в разделе **«Свои устройства»** карточкой: фото/иллюстрация, название, подпись «Фракция: … · <разъём> · N конт.», кнопки ✎ (изменить) и × (удалить, с подтверждением вторым нажатием).\n- Клик по карточке или перетаскивание на канву добавляет компонент выбранного разъёма с именем устройства, фото (`showPhoto`) и фракцией (`faction`); в свойствах показываются «Фракция» и фото, доступно «Переименовать…».\n- Свои устройства хранятся в `localStorage` и в файле `custom-devices.json` (`%LOCALAPPDATA%\\SportWire\\store`) — переживают перезапуск и доступны как обычные компоненты (провода, жгуты, BOM, MCP).\n- Демо-устройства на вкладке (PDM30, G4X Fury) остались на месте; список разъёмов для устройства — все «Соединители» библиотеки, включая свои.\n\n### Библиотека точных разъёмов\n- В хранилище пользовательских типов (`custom-types.json`) — **24 разъёма** с векторными контурами, снятыми с оригинальных чертежей/моделей, вместо прежних макетов:\n  - TE: `282762-1`, `1813039-1`, `2050052-2`;\n  - Corsa/TE (DXF CVM): `GET.64-6S-B`, `BD-16S`, `MQS-6S-A`, `SS15-4S`, `ESJ-2S`, `JPTA-2S`, `TE187-2S`, `TE.IR.MICRO-1A`, `MLC025/040III-31S`, `-34S`, `-35S-A`, `-35S-B`;\n  - Corsa/STEP (HLR-проекция): `MT-2S-4`, `MP150P-3S`, `MT-6S-3`, `MT-2S-3`, `TS090-2S-6`, `TRAPEZ-5S-B`, `GT150-2S-2`, `K250-6S`, `KOM1.1A-2S-1`.\n- У каждого разъёма — отдельные векторные **«распиновка» (лицевая сторона)** и **«вид сверху» (для жгутов)**; только видимые кромки (без скрытых линий). Контакты расставлены по фактическим гнёздам, подписи — по номерам на корпусе либо по порядку «сверху вниз, слева направо»; для MP150P-3S — A/B/C.\n- Удалены 13 приблизительных макетов, для которых нет точного контура (BAK-6S, RFW-3S-3, HX090-3S-5, SSD-3S-1, TS090-3S-3, SB50-RED, 58W-2S-3, H4-3S-1, FEP28-6S, 090II-4S-1, 250.ARM-4S, 090II-2S-1, 58M-2S-2).\n- Известное ограничение: у `TE187-2S` «вид сверху» пока остаётся старой заглушкой (DXF 176146-2 недоступен в веб-архиве).\n\n### Тесты\n- Браузерные проверки: +13 (переименование типа и компонента, создание/сохранение/добавление устройства, фракция и фото в свойствах) — всего **181**; Node-тесты материалов жгутов — 38 (без изменений).\n\n## [1.3.0] — 2026-12-21\n\nРелиз включает три этапа развития: производственный пакет, форму жгута 1:1 и совместную работу (ревизии, чек-лист сборки, HTML-отчёт, каталог разъёмов, MCP-сервер).\n\n### Производственный пакет\n- **Спецификация (BOM 2.0)**: комплектующие (корпус/устройство) и контакты разъёмов по числу занятых пинов; провод ПВАМ по метражу с закупкой и мин. заказом; материалы жгутов по метражу; наценка; итог. Окно **«Цены и наценка»**: цены провода, материалов, комплектующих и контактов, зачистка, дата прайса, наценка — хранятся в проекте.\n- **Вкладка «Нарезка»**: каждый провод — метка, откуда → куда, сечение, цвет, длина (с запасом), зачистка с двух сторон; сводка по сечениям; экспорт CSV нарезки.\n- **PDF-пакет / печать**: окно выбора листов (текущий вид, лист «Жгуты», спецификация, нарезка), титульный блок (проект, обозначение, лист / листов, дата, автор, масштаб/запас, стадия), A4 альбомная; длинные таблицы разбиваются на страницы; настройки сохраняются в проекте.\n- **Расширенные проверки (DRC)**: сечение провода вне диапазона контакта (DEUTSCH DT 0,5–2,5 / DTM 0,5–1,0 / DTP 2,0–6,0 мм²), провод с несуществующим контактом или сам на себя, нулевая длина, жгут без проводов / без материала, не задана цена провода, материала или комплектующих, материал назначен при включённом плетении. Клик по пункту переводит на нужный вид и выбирает объект.\n- **Импорт списка проводов** из CSV/TSV/XLSX: «От» + «До» (`X1:3` или отдельные колонки «Пин от»/«Пин до»), «Сечение», «Цвет», «Метка»; предпросмотр, создание недостающих разъёмов, пропуск дублей и ошибок с причинами.\n- **CSV-экспорт** расширен: комплектующие, провод, материалы, жгуты, перечень проводов, лист нарезки.\n- **Тесты**: `tests/production.e2e.html` + `tests/run-production-e2e.ps1` (браузерные проверки в headless Edge); сценарии вынесены в `tests/production.e2e.js`, страница собирается `tests/build-e2e.py`.\n\n### Форма жгута (этап 2)\n- **Форма жгута 1:1**: режим «Показывать форму жгута 1:1» в свойствах жгута. Каждая логическая цепочка строится с реальной длиной (ручной или по геометрии) и реальным наружным диаметром пучка; изгибы скругляются (радиус — авто 2,2 Ø или заданный, мм); узлы — габариты разъёмов и метки BP/сросток; подписи «Ж1 · длина · Ø · материал». Форма раскладывается по панелям A4 280×190 мм (поле 280×170 + подвал 20 мм) с метками A1, B1…; формат листа выбирается — A4, A3 (400×270), A2 (560×380).\n- **Печать/PDF 1:1**: отдельные листы `fb-sheet` в PDF-пакете — 1 мм формы = 1 мм на печати (PDF-хост получает размер страницы в мм, поля 0; печать — 100 % без масштабирования). Лист формы добавляется после спецификации и нарезки с сквозной нумерацией; в подвале — проект, панель, лист / листов, дата, автор, «масштаб 1:1». Для A3/A2 форма выводится отдельным PDF; в окне «PDF / печать» показывается количество листов формы.\n- **Сечение и подбор покрытия**: по числу и сечению проводов считается наружный диаметр упаковки жил (концентрическая укладка), заполнение и площадь; в свойствах жгута — раздел «Сечение и покрытие»: оценка назначенного материала и список всех покрытий с подходящим типоразмером и кнопкой «Назначить». Гофра ПВХ/ПП/ПА/с разрезом — по внутреннему Ø (8–50 / 8–40 / 8–50), термоусадка 2:1, 3:1, 4:1 — по коэффициенту усадки (до усадки ≥ пучка, после — не больше пучка), «Кобра» — 4–30 мм. В DRC добавлено предупреждение «Материал жгута не подходит по диаметру пучка».\n- **Длины с учётом посадки контакта и бэкшелла**: поля «Посадка контакта, мм/конец» и «Вход в бэкшелл, мм/конец»; добавка прибавляется к длине каждого провода за каждый конец, приходящий в контакт компонента (после запаса %), учитывается в спецификации, нарезке, CSV, BOM и расчёте плетения.\n- **Тесты**: +43 браузерные проверки этапа 2 (подбор типоразмеров, диаметр пучка, добавки к длине, раскладка формы, панели, PDF-листы, форматы A4/A3/A2, инспектор, DRC) — всего 93 проверки; Node-тесты 38.\n\n### Совместная работа и сборка (этап 3)\n- **Ревизии-снапшоты**: вкладка «Ревизии» — именованный снимок проекта (до 40 на проект, в localStorage офлайн), список с датой/составом, сравнение с текущим состоянием (добавленные, удалённые, изменённые компоненты, провода, участки/длины/материалы жгутов, цены, название, автомобиль, автор), откат с подтверждением и автоснимком «Авто перед откатом», удаление с подтверждением.\n- **Чек-лист сборки**: вкладка «Сборка» — 7 этапов (Нарезка проводов, Зачистка концов, Обжим контактов, Вставка в колодки, Сборка жгутов, Прозвонка, Финальная проверка); пункты строятся автоматически из нарезки (метка, сечение, цвет, длина, зачистка), занятых контактов разъёмов, жгутов (длина, число жил, Ø, материал) и проверок; отметки «сделано» хранятся в проекте (`project.buildCheck`), прогресс в числе и %, «Скрыть выполненные», «Сбросить отметки», отдельный лист PDF «Чек-лист сборки» (включён в общий PDF-пакет).\n- **HTML-отчёт для пересылки**: кнопка «HTML-отчёт» в окне «PDF / печать» — автономный статичный HTML (текущая раскладка или схема, лист «Жгуты», спецификация, нарезка, чек-лист), с шапкой (проект, автор, дата, состав, итог BOM, число замечаний) и пометкой «только для просмотра»; открывается в любом браузере, печатается, не требует сервера; лист «Жгуты» не дублируется при экспорте из режима жгутов.\n- **Каталог разъёмов и контактов**: окно «Каталог…» в палитре — встроенные серии DT, DTM, DTP, TE SuperSeal, PDM, Fury и свои разъёмы: число контактов, допустимый диапазон сечения, поиск, «Добавить на схему» (автоподбор свободного места); импорт своих разъёмов из JSON или CSV (колонки name, prefix, pins, series, gaugeMin, gaugeMax, rows, cols), шаблон JSON; характеристики сохраняются в своей библиотеке и участвуют в DRC.\n- **MCP-сервер** `tools/sportwire-mcp.js` (stdio JSON-RPC 2.0, без зависимостей): файловый мост C#-хоста (%LOCALAPPDATA%\\SportWire\\mcp) → `window.__SW_MCP` → `window.SW`; 21 инструмент: project_summary, list_components, list_wires, list_bundles, run_checks, get_bom, get_cut_list, add_wire, update_wire, delete_wire, import_wire_list, create_revision, list_revisions, restore_revision, delete_revision, checklist_get, checklist_toggle, formboard_info, set_meta, list_catalog, add_component. CLI `--status/--list/--call`, инструкция — `MCP.md`.\n- **Прочее**: заголовок и дата на печатных листах «Жгуты» и «Схема» вынесены в отдельную полосу над раскладкой (не наезжают на верхний узел), габарит листа жгутов учитывает иллюстрацию распиновки `showPin`.\n- **Тесты**: +75 браузерных проверок этапа 3 (ревизии: создание/сравнение/откат/удаление, чек-лист и PDF, HTML-отчёт, каталог и импорт, MCP: initialize/list/call и все инструменты) — всего 168; Node-тесты 38; MCP-мост проверен на живом exe через stdio JSON-RPC.\n\n## [1.2.0] — 2026-12-21\n\nПервый релиз с отображением версии в приложении (тег `v1.2.0`). Включает всё, что готовилось под 1.1.0 (отдельный релиз 1.1.0 не публиковался), плюс исправления P1/P2 и инфраструктуру:\n\n- **Материалы жгутов в спецификации, CSV и печати**: колонка «Материал», сводка «Материалы жгутов» по метрам, материал в строках ведомости печати.\n- **Канва**: метка материала у подписи длины жгута (`11,41 м · Кобра`); толщина жгута с материалом совпадает с толщиной плетения; материалы печатаются независимо от тумблера «Показывать плетение».\n- **Доступность**: шапка карточки материала — отдельная кнопка (`role=button`), клики по описанию её не сворачивают; «Назначить выбранным жгутам» работает с клавиатуры (Enter/Space).\n- **Экспорт**: PNG/PDF/печать на листе жгутов не требуют компонентов; `clipPath` печати с префиксом `hmatp-` (нет дублей id с живой канвой).\n- **Инфраструктура**: `sync.ps1`, `backup.ps1`, `tests/harness-materials.test.js` (38 тестов), GitHub Actions `release.yml` (сборка exe по тегу и прикрепление к релизу), этот CHANGELOG.\n\n### Добавлено\n- **Импорт STEP** (`.stp` / `.step`): разбор рёбер, дуг и замкнутых контуров; распиновка определяется и спереди, и с тыла (для C-316372-6 — по 24 контакта).\n- **Векторные контуры разъёма** в распиновке и виде сверху (SVG-пути вместо растровых изображений 3D‑модели); контуры контактов одного размера; вид сверху — наружный силуэт и видимые элементы верхней стороны.\n- **Ручные поправки**: число контактов, сетка «ряды × колонки», перетаскивание номеров по гнёздам, добавление/удаление контакта, правка обозначений, цветов, описаний; сброс поправок.\n- **Разворот пинов**: кнопка «⇄ Развернуть пины» — зеркалит распиновку и переключает счёт номеров «слева направо» ↔ «справа налево» (в предпросмотре ИИ, в свойствах компонента, в «Жгутах»).\n- **Жгуты — материалы**: добавлена спиральная обмотка **«Кобра»**; материалы назначаются одному или нескольким выбранным жгутам (Shift+клик) — в свойствах и кнопкой в карточке материала; при выключенном «Показывать плетение на жгутах» материал рисуется на канве (термоусадка, гофра, «Кобра»); метка материала у подписи длины жгута; материал учитывается в спецификации, CSV и отчёте печати.\n- **Версия в приложении**: статус-бар (`v1.2.0`), окно «Настройки», заголовок окна, свойства exe (`FileVersion 1.2.0.0`/`ProductVersion 1.2.0`), `window.SW.version`.\n- Инфраструктура: `sync.ps1` (синхронизация веб‑версии), `backup.ps1` (резервная копия по версиям), `tests/harness-materials.test.js`, GitHub Actions (сборка exe по тегу `v*`).\n\n### Изменено\n- В материалах жгутов удалены **клеммы** (все наконечники и гильзы) и **цветная термоусадка**; вкладки материалов: «Все / Термоусадка / Гофра / Обмотка».\n- Толщина жгута с материалом совпадает с толщиной плетения; клик по описанию карточки материала больше не сворачивает её; кнопка «Назначить выбранным жгутам» работает с клавиатуры.\n- Экспорт PNG/PDF/печать на листе жгутов не требуют наличия компонентов.\n\n### Исправлено\n- Распиновка STEP: парные контуры карманов объединяются в один контакт; отсеиваются технологические контуры (защёлки, крепёж).\n- Вид сверху STEP: силуэт строится объединением проекций петель; скрытые линии не рисуются.\n- Дублирование `id` clipPath между живой канвой и печатью (префикс `hmatp-`).\n- Клавиатурная активация кнопки «Назначить выбранным жгутам» (Enter/Space перехватывались карточкой).\n\n## [1.0.0] — 2026-12-18 (опубликован на GitHub)\n\n- Первый публичный релиз: схема соединений, жгуты, принципиальная схема, 3D‑вид, ИИ‑помощник (PDM30 / Link Fury / TE 2389578‑1/‑2), импорт STL/OBJ/GLB, выбор ориентации модели.\n- Веб‑версия на GitHub Pages (`docs/` и корень репозитория), `SportWire.exe` в Releases.\n";

  /* ===================== v1.17.0: окно «Что нового» (двойной клик по версии в «Настройках») ===================== */
  function mdInlineHtml(str) {
    return esc(String(str || ''))
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  }
  function renderChangelogHtml(md) {
    var lines = String(md || '').split(/\r?\n/);
    var html = '', inList = false, secCount = 0;
    function closeList() { if (inList) { html += '</ul>'; inList = false; } }
    lines.forEach(function (ln) {
      var m = /^##\s+\[?v?([\d.]+)\]?\s*(?:—|–|-)\s*(.*)$/.exec(ln);
      if (m) {
        closeList();
        if (secCount > 0) html += '</div>';
        secCount++;
        html += '<div class="wn-sec' + (secCount === 1 ? ' wn-cur' : '') + '"><div class="wn-sec-head"><span class="wn-sec-ver">v' + esc(m[1]) + '</span>' + (secCount === 1 ? '<span class="wn-badge">текущая версия</span>' : '') + '<span class="wn-sec-date">' + esc(m[2]) + '</span></div>';
        return;
      }
      if (!secCount) return;
      if (/^#\s+/.test(ln)) return;
      var bm = /^\s*[-*]\s+(.*)$/.exec(ln);
      if (bm) { if (!inList) { html += '<ul class="wn-list">'; inList = true; } html += '<li>' + mdInlineHtml(bm[1]) + '</li>'; return; }
      if (!ln.trim()) { closeList(); return; }
      closeList();
      html += '<p class="wn-p">' + mdInlineHtml(ln.trim()) + '</p>';
    });
    closeList();
    if (secCount > 0) html += '</div>';
    return html;
  }
  function openWhatsNew() {
    var dlg = document.getElementById('whatsNewModal');
    if (!dlg) return;
    var body = document.getElementById('wnBody');
    if (body && !body.dataset.ready) {
      body.innerHTML = renderChangelogHtml(typeof APP_CHANGELOG_MD === 'string' ? APP_CHANGELOG_MD : '');
      body.dataset.ready = '1';
    }
    var ver = document.getElementById('wnVer');
    if (ver) ver.textContent = 'SportWire Studio · версия ' + APP_VERSION;
    dlg.hidden = false;
    if (body) body.scrollTop = 0;
  }
  function closeWhatsNew() {
    var d = document.getElementById('whatsNewModal');
    if (d) d.hidden = true;
  }
  (function bindWhatsNew() {
    var sv = document.getElementById('stVersion');
    if (sv) {
      sv.addEventListener('dblclick', function (e) { e.preventDefault(); openWhatsNew(); });
      sv.title = 'Двойной клик — что нового и история версий';
    }
    var dlg = document.getElementById('whatsNewModal');
    if (dlg) dlg.addEventListener('click', function (e) {
      if (e.target === dlg || (e.target.closest && e.target.closest('#wnClose,#wnDone'))) closeWhatsNew();
    });
  })();

  /* ===================== init ===================== */
  window.SW = {
    version: APP_VERSION,
    get project() { return project; },
    state: state,
    addComponent: addComponent,
    addModule: addModule,
    render: renderAll,
    fit: fitView,
    checks: runChecks,
    svg: function () { return buildCurrentSVG(); },
    principalSvg: buildPrincipalPrintSVG,
    harnessSvg: buildHarnessSVG,
    harness: harnessStats,
    account: function () { return currentAccount; },
    settings: function () { return appSettings; },
    setTheme: setTheme,
    mouseMode: function (m) { if (m === 'wire' || m === 'select') setMouseMode(m); return state.mouseMode; },
    /* производственный пакет (для тестов и внешних инструментов) */
    bom: buildBom,
    cutList: buildCutList,
    pricing: pricing,
    exportPages: function (o) { return buildProductionPages(o || exportOpts()); },
    exportOpts: exportOpts,
    importPlan: buildImportPlan,
    applyImport: applyImportPlan,
    csvParse: csvParseText,
    xlsxRows: xlsxRows,
    wireUnitPrice: wireUnitPrice,
    exportCsv: exportCsv,
    exportCutCsv: exportCutCsv,
    buildSpecPdfPages: buildSpecPdfPages,
    buildCutlistPdfPages: buildCutlistPdfPages,
    /* этап 2: форма жгута */
    formboard: formboardLayout,
    formboardCfg: formboardCfg,
    fbPages: buildFormboardPages,
    fbBBox: fbBBox,
    hMatFit: hMatFit,
    hMatFitBest: hMatFitBest,
    bundlePackOuterD: bundlePackOuterD,
    wireEndsExtraM: wireEndsExtraM,
    /* этап 3: ревизии, чек-лист, HTML-отчёт, каталог, MCP */
    createRevision: createRevision,
    projectRevisions: projectRevisions,
    restoreRevision: restoreRevision,
    deleteRevision: deleteRevision,
    revisionsKey: revsProjectKey,
    checklist: buildChecklist,
    setChecklistItem: setChecklistItem,
    shareHtml: buildShareHtml,
    catalog: catalogEntries,
    catalogAdd: catalogAddComponent,
    catalogImport: catalogImportText,
    mcp: { handle: mcpHandle, tools: MCP_TOOLS, call: mcpCallTool }
  };
  function renderAll() {
    if (state.viewMode === 'principal') {
      renderPrincipalPages();
      renderPrincipalTray();
    }
    if (state.viewMode === 'harness') renderHarnessMaterials();
    renderPalette();
    renderCanvas();
    renderInspector();
    renderStatus();
    updateHistoryButtons();
  }
  function init() {
    hostProject = null;
    restoreLeftOpen();
    bindInspectorEvents();
    registerBuiltinConnectors();
    loadCustomTypes();
    loadCustomDevices();
    loadAccountSession();
    var saved = null;
    try { saved = localStorage.getItem(KEY); } catch (e) { }
    try { var cid0 = localStorage.getItem(CUR_ID_KEY); if (cid0) currentProjectId = cid0; } catch (e) { }
    if (currentProjectId && !findProjectRecord(loadProjectRecords(), currentProjectId)) currentProjectId = null;
    if (saved) {
      try {
        var p = JSON.parse(saved);
        if (p && p.v && Array.isArray(p.components)) { project = p; $('#projTitle').value = project.title || ''; }
      } catch (e) { }
    }
    migrateProject();
    if (currentAccount && !String(project.author || '').trim()) project.author = currentAccount.name;
    applySettingsToRuntime();
    state.hStack = []; state.hIndex = -1;
    pushHistory();
    projectDirty = false;
    renderAll();
    fitView();
    renderStatus();
    updateMouseModeUi();
    var modeChip0 = document.getElementById('statMode');
    if (modeChip0) modeChip0.addEventListener('click', function () { setMouseMode(state.mouseMode === 'wire' ? 'select' : 'wire'); });
    window.addEventListener('resize', function () { renderStatus(); updateViewIndicator(false); });
    requestAnimationFrame(function () { updateViewIndicator(false); });
  }
  init();
})();
