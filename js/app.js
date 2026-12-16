/* SportWire Studio — редактор схем электропроводок */

(function () {
  'use strict';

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
    drag: null,
    hover: null,
    snapshotMode: true,
    rightTab: 'props',
    ptDrag: null,
    pageRenaming: null,
    principalDraft: null,
    principalHoverEdge: null,
    principalBreakHover: null,
    principalBendDraft: null,
    harnessClickCandidate: null,
    harnessMatTab: 'all',
    harnessMatOpen: null
  };

  /* ===================== настройки приложения ===================== */
  var SETTINGS_KEY = 'sportwire.settings.v1';
  var DEFAULT_SETTINGS = { showGrid: true, showWirePaths: false, autosave: true, wireGauge: 1.5, wireColor: 'красный', wireStripe: '' };
  function loadAppSettings() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null'); } catch (e) { raw = null; }
    var o = (raw && typeof raw === 'object') ? raw : {};
    var out = {
      showGrid: o.showGrid !== false,
      showWirePaths: o.showWirePaths === true,
      autosave: o.autosave !== false,
      wireGauge: DEFAULT_SETTINGS.wireGauge,
      wireColor: DEFAULT_SETTINGS.wireColor,
      wireStripe: ''
    };
    var g = Number(o.wireGauge);
    if (isFinite(g) && typeof wireSection === 'function' && wireSection(g)) out.wireGauge = g;
    if (typeof WIRE_BASE !== 'undefined') {
      if (o.wireColor && WIRE_BASE[o.wireColor]) out.wireColor = o.wireColor;
      if (o.wireStripe && WIRE_BASE[o.wireStripe]) out.wireStripe = o.wireStripe;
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
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(appSettings)); } catch (e) { }
  }
  function applySettingsToRuntime() {
    state.showWirePaths = !!appSettings.showWirePaths;
    state.wireGauge = appSettings.wireGauge;
    if (typeof WIRE_BASE !== 'undefined' && WIRE_BASE[appSettings.wireColor]) state.wireColor = WIRE_BASE[appSettings.wireColor];
    state.wireColor2 = (appSettings.wireStripe && typeof WIRE_BASE !== 'undefined' && WIRE_BASE[appSettings.wireStripe]) ? WIRE_BASE[appSettings.wireStripe] : null;
    var bn = (typeof baseNameOf === 'function' && baseNameOf(state.wireColor)) || appSettings.wireColor;
    var sn = state.wireColor2 ? ((typeof baseNameOf === 'function' && baseNameOf(state.wireColor2)) || null) : null;
    state.wireColorName = (typeof comboName === 'function') ? comboName(bn, sn) : bn;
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
      p.links = p.links.filter(function (l) {
        if (!(l && l.id && l.a && l.b)) return false;
        var okA = l.a.brk ? !!brkIds[l.a.brk] : (!!l.a.edge && ids[l.a.c]);
        var okB = l.b.brk ? !!brkIds[l.b.brk] : (!!l.b.edge && ids[l.b.c]);
        if (!okA || !okB) return false;
        if (l.a.brk && l.b.brk) return false;
        return true;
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
  function routePoints(w) {
    var aBase = wireEndPosBase(w.a), bBase = wireEndPosBase(w.b);
    if (!aBase || !bBase) return [];
    var ca = w.a.c ? compById(w.a.c) : null, cb = w.b.c ? compById(w.b.c) : null;
    var pa = ca ? (pinPosToward(ca, w.a.p, bBase.x) || aBase) : aBase;
    var pb = cb ? (pinPosToward(cb, w.b.p, aBase.x) || bBase) : bBase;
    var baseDa = ca ? pinDir(ca, w.a.p) : { x: 1, y: 0 };
    var baseDb = cb ? pinDir(cb, w.b.p) : { x: 1, y: 0 };
    var bends = wireBends(w);
    var stub = ROUTE_STUB, off = w.offset || 0;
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
      pts.push(a2, { x: b2.x, y: a2.y }, b2, { x: pb.x, y: pb.y });
    } else {
      pts.push(a2, { x: a2.x, y: b2.y }, b2, { x: pb.x, y: pb.y });
    }
    return pts;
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
    var hp = editingPrincipalPage() ? null : harnessWirePath(w);
    if (hp) {
      var bd = harnessBraidData();
      var bi = bd.byWire[w.id];
      if (bi && bi.routed) return bi.finalM;
      return hp.len * scale / 1000 * (1 + margin / 100);
    }
    var pts = routeEndpoints(w), px = 0;
    for (var i = 0; i < pts.length - 1; i++) {
      px += Math.sqrt(Math.pow(pts[i + 1].x - pts[i].x, 2) + Math.pow(pts[i + 1].y - pts[i].y, 2));
    }
    return px * scale / 1000 * (1 + margin / 100);
  }
  function wireSummary() {
    var map = {}, order = [];
    project.wires.forEach(function (w) {
      var name = wireName(w);
      var key = w.gauge + '|' + name;
      if (!map[key]) {
        map[key] = { gauge: w.gauge, colorName: name, color: w.color, color2: w.color2 || null, count: 0, meters: 0, price: wirePrice(w.gauge) };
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
  function hGraph() {
    var g = {};
    hNodes().forEach(function (n) { g[n.id] = []; });
    hSegments().forEach(function (s) {
      var a = hNodeById(s.a), b = hNodeById(s.b);
      if (!a || !b) return;
      var len = Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2));
      g[s.a].push({ to: s.b, len: len, seg: s.id });
      g[s.b].push({ to: s.a, len: len, seg: s.id });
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
  function harnessStats() {
    var segs = hSegments(), map = {}, routed = 0;
    var plan = project.scale == null ? 5 : project.scale;
    segs.forEach(function (s) {
      var se = hSegEnds(s);
      if (!se) return;
      var a = se.a, b = se.b;
      map[s.id] = { id: s.id, seg: s, wires: [], count: 0, area: 0, tube: 0, length: Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2)) * plan / 1000 };
    });
    project.wires.forEach(function (w) {
      var p = hPath(w.a.c, w.b.c);
      if (!p) return;
      routed++;
      p.segs.forEach(function (id) { if (map[id]) map[id].wires.push(w); });
    });
    var list = segs.map(function (s) { return map[s.id]; });
    list.forEach(function (st) {
      st.count = st.wires.length;
      var area = 0;
      st.wires.forEach(function (w) {
        var d = wireOuterMm(w);
        area += Math.PI * Math.pow(d / 2, 2);
      });
      st.area = area;
      st.tube = area > 0 ? tubeFor(area) : 0;
    });
    return { map: map, list: list, routed: routed };
  }
  function harnessWirePath(w) { return hPath(w.a.c, w.b.c); }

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
    (project.components || []).forEach(function (c) {
      var p = h.pos && h.pos[c.id] || { x: 0, y: 0 };
      parts.push(c.id + '@' + p.x + ',' + p.y);
    });
    (h.nodes || []).forEach(function (n) { parts.push(n.id + '@' + n.x + ',' + n.y); });
    (h.segments || []).forEach(function (s) { parts.push(s.id + ':' + s.a + '>' + s.b); });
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
    var segMap = {}, list = [], maxLayers = 0, maxOuterD = 0, segWithWires = 0, harnessLenM = 0;
    var rawLen = {};
    hSegments().forEach(function (s) {
      var na = hNodeById(s.a), nb = hNodeById(s.b);
      rawLen[s.id] = na && nb ? Math.sqrt(Math.pow(na.x - nb.x, 2) + Math.pow(na.y - nb.y, 2)) : 0;
    });
    stats.list.forEach(function (st, idx) {
      harnessLenM += st.length;
      var pack = braidPackWires(st.wires, cfg.pitch, cfg.alternate);
      var wmap = {};
      pack.entries.forEach(function (e) { wmap[e.w.id] = e; });
      var item = { index: idx + 1, st: st, pack: pack, wireMap: wmap };
      segMap[st.id] = item;
      list.push(item);
      if (st.wires.length) {
        segWithWires++;
        if (pack.layers.length > maxLayers) maxLayers = pack.layers.length;
        if (pack.outerD > maxOuterD) maxOuterD = pack.outerD;
      }
    });
    var byWire = {}, routed = 0, totalAxialM = 0, totalBraidM = 0, totalFinalM = 0, totalDeltaM = 0, braidWires = 0;
    project.wires.forEach(function (w) {
      var hp = hPath(w.a.c, w.b.c);
      var info = { w: w, routed: false, axialM: 0, factor: 1, braidM: 0, finalM: 0, deltaM: 0, deltaPct: 0, layerMin: null, layerMax: null, radiusMax: 0, Kmin: 1, Kmax: 1, segs: [] };
      if (hp) {
        routed++;
        var axialPx = 0, weighted = 0, minL = null, maxL = null, maxR = 0, minK = Infinity, maxK = 0;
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
          info.segs.push({ id: sid, layer: e ? e.layer : null, radius: e ? e.radius : 0, factor: kf, axialM: raw * scale / 1000 });
        });
        info.axialM = hp.len * scale / 1000;
        info.factor = axialPx > 0 ? weighted / axialPx : 1;
        info.braidM = info.axialM * info.factor;
        info.finalM = info.braidM * (1 + margin / 100);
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
      stats: stats, segMap: segMap, list: list, byWire: byWire, routed: routed, maxLayers: maxLayers,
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
      s += '<text x="' + x + '" y="' + (y + cell * 0.1) + '" text-anchor="middle" fill="#e6eef7" font-family="Corbel,Segoe UI,sans-serif" font-size="' + Math.round(cell * 0.3) + '">' + esc(pins[i].id) + '</text>';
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
  function defineCustomType(rec) {
    var lay = gridLayout(rec.pins.length, rec.rows, rec.cols);
    var pins = rec.pins.map(function (p, i) {
      var r = Math.floor(i / lay.cols), c = i % lay.cols;
      var x = lay.hx + lay.pad + c * lay.cw + lay.cw / 2;
      var y = lay.hy + lay.pad + r * lay.ch + lay.ch / 2;
      var dir = c < lay.cols / 2 ? { x: -1, y: 0 } : { x: 1, y: 0 };
      return { id: p.id, x: x, y: y, dir: dir, label: p.id, name: p.name || '', role: 'signal',
        tx: lay.w - 6, ty: 27.5 + i * 10.6 };
    });
    var def = {
      id: rec.id, name: rec.name, short: rec.name, cat: rec.cat || 'Пользовательские', prefix: rec.prefix || 'X',
      w: lay.w, h: lay.h, panel: true, custom: true, face: true, grid: true, layout: lay,
      rows: lay.rows, cols: lay.cols, pins: pins,
      photo: rec.photo || null, view: rec.view || 'front',
      sym: function () { return ''; },
      pinDefaults: pins.reduce(function (o, p) { if (p.name) o[p.id] = p.name; return o; }, {})
    };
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
  function loadCustomTypes() {
    var raw = null;
    try { raw = localStorage.getItem(CUSTOM_KEY); } catch (e) { }
    if (!raw) return;
    try {
      JSON.parse(raw).forEach(function (rec) {
        if (rec && rec.id && rec.pins && rec.pins.length) defineCustomType(rec);
      });
    } catch (e) { }
  }
  function saveCustomTypes() {
    var arr = [];
    Object.keys(LIB).forEach(function (id) {
      var d = LIB[id];
      if (d.custom) arr.push({ id: d.id, name: d.name, prefix: d.prefix, cat: d.cat, pins: d.pins.map(function (p) { return { id: p.id, name: p.name || '' }; }), photo: d.photo || null, rows: d.rows, cols: d.cols, view: d.view });
    });
    try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(arr)); } catch (e) { }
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
      g += '<circle class="face-cavity" data-fpin="' + c.id + ':' + p.id + '" cx="' + px + '" cy="' + p.y + '" r="7" fill="#0b1118" stroke="' + (p.color || '#5a6673') + '" stroke-width="2.2"><title>' + esc(p.id + (nm ? ' — ' + nm : '')) + '</title></circle>';
      g += '<text x="' + px + '" y="' + (p.y + 2.2) + '" text-anchor="middle" fill="' + ink + '" font-size="6.4" font-family="Corbel,Segoe UI,sans-serif" pointer-events="none">' + esc(p.label) + '</text>';
    });
    g += '<text x="236" y="231" text-anchor="middle" fill="' + ink + '" font-size="9.5" font-weight="600" font-family="Corbel,Segoe UI,sans-serif">' + (coding === 2 ? 'B · TE 2389578-2' : 'A · TE 2389578-1') + '</text>';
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
    g += '<text x="120" y="231" text-anchor="middle" fill="' + ink + '" font-size="9.5" font-weight="600" font-family="Corbel,Segoe UI,sans-serif">A · TE 2389578-1</text>';
    g += superSealHousingSvg(351, 2, inPrint);
    g += '<text x="351" y="231" text-anchor="middle" fill="' + ink + '" font-size="9.5" font-weight="600" font-family="Corbel,Segoe UI,sans-serif">B · TE 2389578-2</text>';
    def.pins.forEach(function (p) {
      var cx = p.id.charAt(0) === 'A' ? 120 : 351;
      var px = front ? 2 * cx - p.x : p.x;
      var nm = (c.pinNames && c.pinNames[p.id]) || p.name || '';
      g += '<circle class="face-cavity" data-fpin="' + c.id + ':' + p.id + '" cx="' + px + '" cy="' + p.y + '" r="7" fill="#0b1118" stroke="' + (p.color || '#5a6673') + '" stroke-width="2.2"><title>' + esc(p.id + (nm ? ' — ' + nm : '')) + '</title></circle>';
      g += '<text x="' + px + '" y="' + (p.y + 2.2) + '" text-anchor="middle" fill="' + ink + '" font-size="6.4" font-family="Corbel,Segoe UI,sans-serif" pointer-events="none">' + esc(p.label) + '</text>';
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
      '<text x="' + round1(x) + '" y="' + round1(y + r * 0.43) + '" text-anchor="middle" fill="' + col + '" font-size="' + round1(r * 1.28) + '" font-weight="700" font-family="Corbel,Segoe UI,sans-serif">E</text></g>';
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
        brand += '<text x="' + r1(m.cx + 1.5) + '" y="' + r1(midY + fs * 0.35) + '" text-anchor="middle" fill="' + brandCol + '" font-size="' + r1(fs) + '" font-weight="700" letter-spacing=".3" font-family="Corbel,Segoe UI,Arial,sans-serif">DEUTSCH</text>';
        if (m.gromW >= 44) brand += deutschEMarkSvg(m.cx - tw / 2 - 3.6, midY, Math.max(2.0, fs * 0.62), brandCol, inPrint);
      }
    } else if (m.n === 3 && m.shape === 'tri') {
      var c1 = m.cells['1'], c3 = m.cells['3'];
      var ey = (c1 && c3) ? (c1.y + c1.y + c3.y) / 3 : m.bodyY + m.bodyH / 2;
      brand += deutschEMarkSvg(m.cx, ey, Math.max(2.6, m.r * 0.52), brandCol, inPrint);
    } else if (m.n === 2) {
      var cy2 = m.cells['1'] ? m.cells['1'].y : m.bodyY + m.bodyH / 2;
      var fs2 = Math.min(3.2, Math.max(2.4, m.gromH * 0.13));
      brand += '<text x="' + r1(m.gromX + 3.4) + '" y="' + r1(cy2) + '" transform="rotate(-90 ' + r1(m.gromX + 3.4) + ' ' + r1(cy2) + ')" text-anchor="middle" fill="' + brandCol + '" font-size="' + r1(fs2) + '" font-weight="700" letter-spacing=".25" font-family="Corbel,Segoe UI,Arial,sans-serif">DEUTSCH</text>';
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
        brand += '<text x="' + r1(m.cx) + '" y="' + r1(tyV) + '" transform="rotate(-90 ' + r1(m.cx) + ' ' + r1(tyV) + ')" text-anchor="middle" fill="' + brandCol + '" font-size="' + r1(fsV) + '" font-weight="700" letter-spacing=".2" font-family="Corbel,Segoe UI,Arial,sans-serif">DEUTSCH</text>';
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
      var fs = idLen > 1 ? Math.max(3.8, Math.min(4.8, m.r * 1.15)) : Math.max(5.0, Math.min(6.8, m.r * 1.3));
      var ty = y + fs * 0.35;
      g += '<circle cx="' + r1(x) + '" cy="' + r1(y) + '" r="' + r1(m.r + 0.9) + '" fill="none" stroke="' + gromStroke + '" stroke-width=".7" opacity=".8" pointer-events="none"/>';
      g += '<circle class="face-cavity" data-fpin="' + c.id + ':' + p.id + '" cx="' + r1(x) + '" cy="' + r1(y) + '" r="' + r1(m.r) + '" fill="' + holeFill + '" stroke="' + holeStroke + '" stroke-width="1.35"><title>' + esc(p.id + (nm ? ' — ' + nm : '')) + '</title></circle>';
      if (front && !inPrint) {
        g += '<circle cx="' + r1(x) + '" cy="' + r1(y) + '" r="' + r1(m.r * 0.58) + '" fill="none" stroke="' + holeStroke + '" stroke-width=".55" opacity=".7" pointer-events="none"/>';
        g += '<rect x="' + r1(x - Math.max(0.9, m.r * 0.16)) + '" y="' + r1(y - m.r * 0.36) + '" width="' + r1(Math.max(1.8, m.r * 0.32)) + '" height="' + r1(m.r * 0.72) + '" rx=".5" fill="#d9b36b" opacity=".5" pointer-events="none"/>';
      } else if (!inPrint) {
        g += '<circle cx="' + r1(x) + '" cy="' + r1(y) + '" r="' + r1(Math.max(1, m.r - 1.35)) + '" fill="none" stroke="' + gromStroke + '" stroke-width=".45" opacity=".55" pointer-events="none"/>';
      }
      g += '<text x="' + r1(x) + '" y="' + r1(ty) + '" text-anchor="middle" fill="' + ink + '" font-size="' + r1(fs) + '" font-weight="700" font-family="Corbel,Segoe UI,sans-serif" pointer-events="none">' + esc(p.id) + '</text>';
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
    g += '<text x="236" y="220" text-anchor="middle" fill="' + ink + '" font-size="11" font-weight="600" font-family="Corbel,Segoe UI,sans-serif">' + esc(h.partLine || '') + '</text>';
    g += '<text x="236" y="234" text-anchor="middle" fill="' + dim + '" font-size="8.4" font-family="Corbel,Segoe UI,sans-serif">' + esc(h.contactLine || '') + '</text>';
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
      g += '<text x="0" y="0" transform="translate(0,' + round1(dtY) + ') rotate(-90)" text-anchor="middle" fill="' + c.dm + '" font-size="5.4" font-weight="600" letter-spacing=".4" font-family="Corbel,Segoe UI,Arial,sans-serif" opacity=".9">' + esc(series + ' ' + n + 'P') + '</text>';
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
      s += '<text x="' + (w + 3) + '" y="' + textY + '" fill="#ffd166" font-size="7" font-family="Corbel,Segoe UI,sans-serif">' + esc(txt) + '</text>';
      s += '<line x1="' + (w + 8) + '" y1="' + lineY + '" x2="' + (w + 1) + '" y2="' + lineY + '" stroke="#ffd166" stroke-width="1"/>';
      s += '<line x1="' + (w + 1) + '" y1="' + lineY + '" x2="' + (w + 5) + '" y2="' + (lineY - 3) + '" stroke="#ffd166" stroke-width="1"/>';
      s += '<line x1="' + (w + 1) + '" y1="' + lineY + '" x2="' + (w + 5) + '" y2="' + (lineY + 3) + '" stroke="#ffd166" stroke-width="1"/>';
    } else {
      var dw = txt.length * 4.2 + 6;
      s += '<text x="' + (-dw + 3) + '" y="' + textY + '" fill="#ffd166" font-size="7" font-family="Corbel,Segoe UI,sans-serif">' + esc(txt) + '</text>';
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
  var PIN_ILLO_SC = 0.55;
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
      g += '<text x="' + round1(cx) + '" y="11.6" text-anchor="middle" fill="' + ink + '" font-size="7.4" font-weight="700" font-family="Corbel,Segoe UI,sans-serif">' + pre + '</text>';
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
      g += '<text x="' + round1(px) + '" y="' + round1(ty) + '" text-anchor="middle" fill="' + ink + '" font-size="' + fs + '" font-weight="600" font-family="Corbel,Segoe UI,sans-serif" pointer-events="none">' + esc(lab) + '</text>';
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
      var fs = idLen > 2 ? 5.2 : idLen > 1 ? 5.9 : 6.8;
      var ty = py + (idLen > 1 ? 2.0 : 2.3);
      g += '<circle class="face-cavity" data-fpin="' + c.id + ':' + p.id + '" cx="' + round1(px) + '" cy="' + round1(py) + '" r="' + r + '" fill="' + (inPrint ? '#ffffff' : '#0b1118') + '" stroke="' + (inPrint ? '#1a2026' : '#ff9a4d') + '" stroke-width="1.5"><title>' + esc(p.id + (p.name ? ' — ' + p.name : '')) + '</title></circle>';
      g += '<text x="' + round1(px) + '" y="' + round1(ty) + '" text-anchor="middle" fill="' + ink + '" font-size="' + fs + '" font-weight="600" font-family="Corbel,Segoe UI,sans-serif" pointer-events="none">' + esc(lab) + '</text>';
    });
    g += '</g>';
    return g;
  }
  function pinIlloSize(def) {
    if (def && def.series) {
      var dm = compactDeutschMeta(def);
      return { w: Math.max(dm.totalW, 184), h: dm.totalH };
    }
    if (def && (def.id === 'pdm30' || def.id === 'fury')) {
      var pm = compactPdmMeta();
      return { w: pm.w, h: pm.h };
    }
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
    if (def.series) {
      var dm = compactDeutschMeta(def);
      var off = Math.round((iw - dm.totalW) / 2);
      return '<g transform="translate(' + off + ',0)">' + compactDeutschIllo(c, def, inPrint, dm) + '</g>';
    }
    if (def.id === 'pdm30' || def.id === 'fury') {
      return compactPdmIllo(c, def, inPrint, compactPdmMeta());
    }
    return '<g transform="scale(' + PIN_ILLO_SC + ')">' + faceIllo(c, def, inPrint) + '</g>';
  }
  function gridIllo(c, def, inPrint) {
    var lay = def.layout;
    var ink = inPrint ? '#1a2026' : '#dbe4ee';
    var line = inPrint ? '#6f7c89' : '#48545f';
    var g = '<g>';
    g += '<rect x="' + lay.hx + '" y="' + lay.hy + '" width="' + lay.hw + '" height="' + lay.hh + '" rx="14" fill="none" stroke="' + line + '" stroke-width="1.6"/>';
    def.pins.forEach(function (p) {
      g += '<circle class="face-cavity" data-fpin="' + c.id + ':' + p.id + '" cx="' + p.x + '" cy="' + p.y + '" r="7.4" fill="#0b1118" stroke="#ff9a4d" stroke-width="2"/>';
      g += '<text x="' + p.x + '" y="' + (p.y + 2.4) + '" text-anchor="middle" fill="' + ink + '" font-size="7" font-family="Corbel,Segoe UI,sans-serif">' + esc(p.label) + '</text>';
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
    s += '<text x="' + FACE_HEADER_X + '" y="26" fill="' + col.ink + '" font-size="16" font-weight="600" font-family="Corbel,Segoe UI,sans-serif">' + esc(nm) + '</text>';
    if (ref) s += '<text x="' + (w - FACE_PAD_RIGHT) + '" y="25" text-anchor="end" fill="' + col.sub + '" font-size="12" font-weight="500" font-family="Corbel,Segoe UI,sans-serif">' + esc(ref) + '</text>';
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
      hRow += '<text x="' + FACE_NUM_X + '" y="' + ry + '" fill="' + col.num + '" font-weight="500" font-size="15" font-family="Corbel,Segoe UI,sans-serif">' + esc(p.id) + '</text>';
      hRow += '<text x="' + FACE_NAME_X + '" y="' + ry + '" fill="' + col.name + '" font-size="15" font-family="Corbel,Segoe UI,sans-serif">' + esc(nm) + '</text>';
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
        rowHtml += '<text x="' + FACE_NUM_X + '" y="' + gy + '" fill="' + (inPrint ? '#1a2026' : g.color) + '" font-size="10" font-weight="700" letter-spacing="0.4" font-family="Corbel,Segoe UI,sans-serif">' + esc(String(g.title).toUpperCase()) + '</text>';
        rowHtml += '<text x="' + (w - FACE_PAD_RIGHT) + '" y="' + gy + '" text-anchor="end" fill="' + col.muted + '" font-size="10" font-family="Corbel,Segoe UI,sans-serif">' + esc(groupCountText(g, r.nOut, r.nPins)) + '</text>';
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
          rowHtml += '<text x="' + FACE_NAME_X + '" y="' + baseY + '" fill="' + col.name + '" font-size="15" font-family="Corbel,Segoe UI,sans-serif">' + esc(mname) + '</text>';
          rowHtml += '<text x="' + round1(FACE_NAME_X + mname.length * 7.8 + 5) + '" y="' + baseY + '" fill="' + col.muted + '" font-size="11" font-family="Corbel,Segoe UI,sans-serif">×' + r.span + '</text>';
        }
      } else {
        rowHtml += '<text x="' + FACE_NAME_X + '" y="' + baseY + '" fill="' + col.name + '" font-size="15" font-family="Corbel,Segoe UI,sans-serif">' + esc(nm) + '</text>';
      }
      rowHtml += '<text x="' + FACE_NUM_X + '" y="' + baseY + '" fill="' + col.num + '" font-weight="500" font-size="15" font-family="Corbel,Segoe UI,sans-serif">' + esc(p.id) + '</text>';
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
    if (noTable) return faceIllo(c, def, inPrint);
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
      hRow += '<text x="' + FACE_NUM_X + '" y="' + ry + '" fill="' + col.num + '" font-weight="500" font-size="15" font-family="Corbel,Segoe UI,sans-serif">' + esc(p.id) + '</text>';
      hRow += '<text x="' + FACE_NAME_X + '" y="' + ry + '" fill="' + col.name + '" font-size="15" font-family="Corbel,Segoe UI,sans-serif">' + esc(nm) + '</text>';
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
      s += '<text class="panel-pinname" x="34" y="' + (y + 3) + '">' + esc(shortName(name, 19) || '—') + '</text>';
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
    s += '</g>';
    return s;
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
    return t === 'pdm30' || t === 'fury';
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
    return '<text x="' + round1(x) + '" y="' + round1(y) + '" text-anchor="' + (anchor || 'middle') + '" fill="' + fill + '" font-size="' + fs + '" font-weight="' + (weight || '600') + '" font-family="Corbel,Segoe UI,Arial,sans-serif">' + esc(txt) + '</text>';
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
  function hNodeSVG(n, inPrint) {
    var sel = !inPrint && state.sel[n.id];
    if (n.type === 'point') {
      if (n.kind === 'butt') {
        var bang = hButtAngle(n);
        var bglow = inPrint ? '' : '<ellipse class="h-butt-glow" cx="0" cy="0" rx="21" ry="11" fill="#ff7a1a" fill-opacity=".16"/>';
        var bsleeve = inPrint ? '#fff1df' : '#2b1a0b';
        var bstroke = inPrint ? '#b34700' : '#ffb14a';
        var bcrimp = inPrint ? '#ffc247' : '#ffd166';
        var bcrimpStroke = inPrint ? '#8a5a1f' : '#7a4b12';
        var bband = inPrint ? '#ff9a4d' : '#ff8a34';
        var bshine = inPrint ? '' : '<path class="h-butt-shine" d="M-9 -3.6 H9" fill="none" stroke="#ffffff" stroke-opacity=".32" stroke-width="1" stroke-linecap="round"/>';
        var btextFill = inPrint ? '#7a3b00' : '#ffd88f';
        var s = '<g class="h-point h-point-butt' + (sel ? ' selected' : '') + '" data-hnode="' + n.id + '" transform="translate(' + n.x + ',' + n.y + ')">';
        s += '<g transform="rotate(' + bang + ')">' + bglow;
        s += '<rect class="h-butt-sleeve" x="-16" y="-7" width="32" height="14" rx="7" fill="' + bsleeve + '" stroke="' + bstroke + '" stroke-width="1.6"/>';
        s += '<rect class="h-butt-band" x="-4.5" y="-7" width="3" height="14" fill="' + bband + '" fill-opacity=".92"/>';
        s += '<rect class="h-butt-band" x="1.5" y="-7" width="3" height="14" fill="' + bband + '" fill-opacity=".92"/>';
        s += '<rect class="h-butt-crimp" x="-13" y="-4.2" width="5" height="8.4" rx="1.8" fill="' + bcrimp + '" stroke="' + bcrimpStroke + '" stroke-width=".8"/>';
        s += '<rect class="h-butt-crimp" x="8" y="-4.2" width="5" height="8.4" rx="1.8" fill="' + bcrimp + '" stroke="' + bcrimpStroke + '" stroke-width=".8"/>';
        s += bshine + '</g>';
        s += '<text class="h-butt" x="0" y="-13.6" text-anchor="middle" fill="' + btextFill + '">Бут</text></g>';
        return s;
      }
      return '<g class="h-point' + (sel ? ' selected' : '') + '" data-hnode="' + n.id + '" transform="translate(' + n.x + ',' + n.y + ')">' +
        '<circle class="core" r="10"/><circle class="dot" r="3.5"/></g>';
    }
    var ref = n.comp.ref || '';
    var name = n.comp.name || LIB[n.comp.type].name;
    var hdef = LIB[n.comp.type];
    var cc = n.comp;
    var nrot = hNodeRot(cc);
    var rotAttr = nrot ? ' rotate(' + nrot + ')' : '';
    if (isConnNode(cc)) {
      var upTitle = nrot ? ' transform="rotate(' + (-nrot) + ' 0 -82)"' : '';
      var upName = nrot ? ' transform="rotate(' + (-nrot) + ' 0 -71)"' : '';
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
        return ss;
      }
      if (hdef.series) {
        var dcs = '<g class="h-node h-node-conn' + (sel ? ' selected' : '') + '" data-hnode="' + n.id + '" data-hrot="' + nrot + '" transform="translate(' + n.x + ',' + n.y + ')' + rotAttr + '">';
        dcs += '<path class="h-node-hit" d="M-74 -68 H74 V48 H-74 Z"/>';
        dcs += '<text class="h-conn-title" x="0" y="-82" text-anchor="middle"' + upTitle + '>' + esc(shortName(ref, 16)) + '</text>';
        dcs += '<text class="h-name" x="0" y="-71" text-anchor="middle"' + upName + '>' + esc(shortName(name, 26)) + '</text>';
        dcs += deutschHarnessSvg(hdef.positions, hdef, inPrint);
        dcs += '</g>';
        return dcs;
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
      return cs;
    }
    var tvTitle = nrot ? ' transform="rotate(' + (-nrot) + ' 0 -54)"' : '';
    var tvName = nrot ? ' transform="rotate(' + (-nrot) + ' 0 -43)"' : '';
    var tvs = '<g class="h-node h-node-conn h-node-top' + (sel ? ' selected' : '') + '" data-hnode="' + n.id + '" data-hrot="' + nrot + '" transform="translate(' + n.x + ',' + n.y + ')' + rotAttr + '">';
    tvs += '<path class="h-node-hit" d="M-80 -66 H80 V46 H-80 Z"/>';
    tvs += '<text class="h-conn-title" x="0" y="-54" text-anchor="middle"' + tvTitle + '>' + esc(shortName(ref, 16)) + '</text>';
    tvs += '<text class="h-name" x="0" y="-43" text-anchor="middle"' + tvName + '>' + esc(shortName(name, 24)) + '</text>';
    tvs += '<g class="h-top-view" pointer-events="none">' + harnessTopViewSvg(cc, hdef, inPrint) + '</g>';
    tvs += '</g>';
    return tvs;
  }
  function hSegSVG(st, inPrint, braidData) {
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
    if (st.count) {
      var label = st.count + ' · Ø' + st.tube;
      var bw = Math.max(46, Math.round(label.length * 4.8 + 12));
      badge = '<g class="h-badge" transform="translate(' + round1(mx) + ',' + round1(my) + ')"><rect x="' + (-bw / 2) + '" y="-8" width="' + bw + '" height="15" rx="4"/><text x="0" y="3" text-anchor="middle">' + label + '</text></g>';
    }
    if (!useBraid) {
      var wid = st.count ? Math.min(16, 5 + st.count * 1.1) : 3.5;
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
    var bg = '';
    if (h.bg && h.showBg !== false) {
      bg = '<image class="bg-img" href="' + h.bg + '" x="' + h.bgX + '" y="' + h.bgY + '" width="' + h.bgW + '" height="' + h.bgH + '" opacity="' + (h.bgOpacity == null ? 0.5 : h.bgOpacity) + '" preserveAspectRatio="none"/>';
    }
    var stats = harnessStats();
    var bd = harnessBraidData();
    var segs = stats.list.map(function (st) { return hSegSVG(st, false, bd); }).join('');
    var nodes = hNodes().map(function (n) { return hNodeSVG(n); }).join('');
    layerWires().innerHTML = bg + segs;
    layerComps().innerHTML = nodes;
    refreshTransform();
    renderOverlay();
    $('#emptyState').classList.add('hidden');
    var hp = document.getElementById('hPinout');
    if (hp && !hp.hidden && (!state.hPinoutId || !compById(state.hPinoutId))) closeHPinout();
    renderStatus();
  }
  /* ---------- всплывающее окно распиновки узла жгута (ПКМ по узлу) ---------- */
  function closeHPinout() {
    var p = document.getElementById('hPinout');
    if (p) p.hidden = true;
    state.hPinoutId = null;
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
      var pinoutNote = def.deutschInfo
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
    var wrap = document.getElementById('canvasWrap');
    var nodeEl = layerComps().querySelector('[data-hnode="' + id + '"]');
    var wr = wrap.getBoundingClientRect();
    var pw = pop.offsetWidth || 388, ph = pop.offsetHeight || 280;
    var nr = nodeEl ? nodeEl.getBoundingClientRect() : null;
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
  document.addEventListener('pointerdown', function (e) {
    var p = document.getElementById('hPinout');
    if (!p || p.hidden) return;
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
      g += '<text x="' + round1(fw * 0.11) + '" y="' + round1(fh * 0.16) + '" fill="#d6e2ef" font-size="' + round1(Math.max(3.5, H * 0.115)) + '" font-weight="700" font-family="Corbel,Segoe UI,sans-serif">' + (coding === 2 ? 'B' : 'A') + '</text>';
      mb.detail({ x: cx, y: baseY + H * 0.43, z: zPlane }, { x: 0, y: 0, z: 1 }, 1.5, '<g transform="' + mat + '">' + g + '</g>');
    }
    if (vv.y > 0.05) {
      var tMat = d3PlaneMatrix({ x: cx - W * 0.16, y: topY + 2.4, z: zFront - D * 0.30 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
      var tSize = Math.max(4, H * 0.13);
      mb.detail({ x: cx, y: topY + 2.4, z: zFront - D * 0.3 + 3 }, { x: 0, y: 1, z: 0 }, 1.2,
        '<g transform="' + tMat + '"><text x="' + round1(W * 0.05) + '" y="' + round1(tSize) + '" fill="#eaf2fa" fill-opacity=".85" font-size="' + round1(tSize) + '" font-weight="700" font-family="Corbel,Segoe UI,sans-serif">' + (coding === 2 ? 'B' : 'A') + '</text></g>');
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
      o += '<path class="rubber" d="' + roundedPath(routeFree(a, da, target)) + '"/>';
      o += '<circle class="snap-dot" cx="' + a.x + '" cy="' + a.y + '" r="2.4"/>';
      if (hoverPos) o += '<circle class="hover-ring" cx="' + hoverPos.x + '" cy="' + hoverPos.y + '" r="6"/>';
      else if (wtarget) o += '<circle class="hover-ring" cx="' + wtarget.x + '" cy="' + wtarget.y + '" r="6"/><circle class="snap-dot" cx="' + wtarget.x + '" cy="' + wtarget.y + '" r="2.4"/>';
    }
    if (state.bendDraft && (state.viewMode === 'schem' || state.viewMode === 'principal')) {
      var bdr = state.bendDraft, bdx = round1(bdr.x), bdy = round1(bdr.y);
      o += '<circle class="bend-draft-ring" cx="' + bdx + '" cy="' + bdy + '" r="9"/>';
      o += '<g class="wire-bend-draft-plus"><line x1="' + (bdx - 8) + '" y1="' + bdy + '" x2="' + (bdx + 8) + '" y2="' + bdy + '"/><line x1="' + bdx + '" y1="' + (bdy - 8) + '" x2="' + bdx + '" y2="' + (bdy + 8) + '"/></g>';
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
        ' · ' + hs.routed + '/' + project.wires.length + ' проводов';
    } else {
      var sum = wireSummary();
      $('#statCounts').textContent = project.components.length + ' компонентов · ' + project.wires.length + ' проводов · ' +
        fmtN(sum.meters, 1) + ' м · ' + fmtN(sum.cost, 0) + ' ₽';
    }
    $('#statZoom').textContent = Math.round(state.zoom * 100) + '%';
    $('#zoomVal').textContent = Math.round(state.zoom * 100) + '%';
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
      project.wires.push({ id: uid('w'), a: { c: wa, p: a[1] }, b: { c: wb, p: b[1] }, color: w.color, gauge: w.gauge, label: w.label || '', offset: 0 });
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
        project.wires.push({ id: uid('w'), a: { c: map[c.id], p: w.a.p }, b: { c: map[c.id], p: w.b.p }, color: w.color, gauge: w.gauge, label: '', offset: 0 });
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
    $('#wireHint').hidden = t !== 'wire';
    if (t === 'wire') updateWireHint();
    if (t !== 'wire' && state.wireDraft) state.wireDraft = null;
    if (t !== 'wire') state.harnessDraft = null;
    renderOverlay();
  }
  function zoomBy(factor, sx, sy) {
    var newZoom = clamp(state.zoom * factor, 0.2, 4);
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
    var bb = state.viewMode === 'harness' ? harnessBBox() : (is3 ? d3Bounds() : (isP ? { x: 0, y: 0, w: P_SHEET_W, h: P_SHEET_H } : contentBBox()));
    var rect = board.getBoundingClientRect();
    if (!bb) { state.zoom = 1; state.pan = { x: rect.width / 2 - 200, y: rect.height / 2 - 120 }; refreshTransform(); renderStatus(); return; }
    var pad = isP ? 24 : 80;
    var zoom = clamp(Math.min(rect.width / (bb.w + pad), rect.height / (bb.h + pad)), 0.2, 1.4);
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
    if (state.viewMode === '3d') { d3Down(e); return; }
    if (state.viewMode === 'harness') { harnessDown(e); return; }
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
    if (e.target.closest && e.target.closest('[data-flip-side]')) return;
var pinEl = null, compEl = null, wireEl = null, t = e.target.closest('[data-pin]'), c = e.target.closest('[data-comp]'), w = e.target.closest('[data-wire]'), bendEl = e.target.closest('[data-wire-bend]');
    if (t && t.closest('g.comp')) pinEl = t;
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

    if (pinEl) {
      if (state.wireDraft) finishWire(pinEl.dataset.comp, pinEl.dataset.pin);
      else startWire(pinEl.dataset.comp, pinEl.dataset.pin);
      boardEl.setPointerCapture(e.pointerId);
      return;
    }
    if (state.wireDraft) {
      var hitP = pinAtPointer(e);
      if (hitP) { finishWire(hitP.c, hitP.p); boardEl.setPointerCapture(e.pointerId); return; }
      var tw = wireAtPointer(e);
      if (tw) { finishWireToWire(tw, fromEvent(e)); boardEl.setPointerCapture(e.pointerId); return; }
    }
    var illoEl = e.target.closest ? e.target.closest('[data-pin-illo]') : null;
    if (illoEl && !state.wireDraft && (e.ctrlKey || e.metaKey)) {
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
    if (compEl) {
      var id = compEl.dataset.comp;
      if (!state.sel[id]) { if (!e.shiftKey) state.sel = {}; state.sel[id] = true; renderCanvas(); }
      startCompDrag(e);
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
    if (n.type === 'point') corners = (n.kind === 'butt') ? [[-20, -18], [20, -18], [20, 12], [-20, 12]] : [[-12, -12], [12, -12], [12, 12], [-12, 12]];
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
    closeHPinout();
    state.preDrag = serialize();
    var w = fromEvent(e), nd = hNodeById(id);
    state.drag = { type: 'hnode', id: id, last: w, start: w, orig: nd ? { x: nd.x, y: nd.y } : null, moved: false };
    boardEl.setPointerCapture(e.pointerId);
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
    toast('Жгут врезан: добавлено ответвление (Бут)', 'ok');
  }
  function harnessDown(e) {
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
    if (state.harnessDraft) {
      state.harnessDraft = null;
      renderOverlay();
    }
    state.harnessClickCandidate = null;
    if (!e.shiftKey) state.sel = {};
    renderHarness();
    renderInspector();
    if (e.pointerType === 'touch') { startPan(e); return; }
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
    var nw = { id: uid('w'), a: { c: d.a.c, p: d.a.p }, b: { c: cid, p: pid }, color: currentWireColor(), color2: state.wireColor2, colorName: state.wireColorName, gauge: currentWireGauge(), label: nextWireLabel(), offset: 0 };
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
      gauge: currentWireGauge(), label: nextWireLabel(), offset: 0
    };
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
      if (!state.drag) {
        if (state.tool === 'wire' && state.harnessDraft) { state.harnessMouse = w; renderOverlay(); }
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
      if (state.drag.type === 'hnode') {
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

  window.addEventListener('pointerup', function (e) {
    if (e.pointerType === 'touch') {
      if (touchPts[e.pointerId]) delete touchPts[e.pointerId];
      if (Object.keys(touchPts).length < 2) pinch = null;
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
        } else if (state.harnessClickCandidate && state.harnessClickCandidate.id === d.id) {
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
            state.harnessDraft = { a: hcId, aTap: hcTap };
            renderOverlay();
          }
        }
        state.harnessClickCandidate = null;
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
      renderHarness();
      renderInspector();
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
  });

boardEl.addEventListener('wheel', function (e) {
    e.preventDefault();
    var rect = boardEl.getBoundingClientRect();
    var sx = e.clientX - rect.left, sy = e.clientY - rect.top;
    zoomBy(e.deltaY > 0 ? 0.9 : 1.11, sx, sy);
  }, { passive: false });

  boardEl.addEventListener('dblclick', function (e) {
    if (state.viewMode === 'harness' || state.viewMode === '3d') return;
    if (state.viewMode === 'principal') {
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
    s += '<text x="28" y="39" fill="#142536" font-size="15" font-weight="700" font-family="Corbel,Segoe UI,sans-serif">' + esc('Лист «' + (page.name || '') + '» · Принципиальная схема') + '</text>';
    var meta = (root.title ? root.title + ' · ' : '') + 'A4 297×210 мм';
    s += '<text x="' + (P_SHEET_W - 28) + '" y="38" text-anchor="end" fill="#53667a" font-size="11" font-family="Corbel,Segoe UI,sans-serif">' + esc(meta) + '</text>';
    return s + '</g>';
  }
  function principalPinoutZoneSvg(page, forPrint) {
    var comps = (page.components || []).filter(function (c) { return !!principalPinoutDef(c); });
    if (!comps.length) return '';
    var s = '<g class="p-pinout-zone">';
    s += '<line x1="' + P_FRAME + '" y1="' + P_PINOUT_TOP + '" x2="' + (P_SHEET_W - P_FRAME) + '" y2="' + P_PINOUT_TOP + '" stroke="#263646" stroke-width="1.4"/>';
    s += '<text x="28" y="' + (P_PINOUT_TOP + 19) + '" fill="#263646" font-size="11" font-weight="700" letter-spacing=".04em" font-family="Corbel,Segoe UI,sans-serif">РАСПИНОВКИ РАЗЪЁМОВ НА ЛИСТЕ</text>';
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
      s += '<text x="' + (x + 8) + '" y="' + (cy + 16) + '" fill="#172635" font-size="11" font-weight="700" font-family="Corbel,Segoe UI,sans-serif">' + esc(((c.ref || '') + ' · ' + (c.name || def.name)).trim()) + '</text>';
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
    s += '<text x="' + cx + '" y="' + (midY + 4.8) + '" text-anchor="middle" fill="' + col + '" font-size="12.5" font-weight="800" font-family="Corbel,Segoe UI,sans-serif">' + esc(brk.code) + '</text>';
    if (targetNos.length) s += '<text class="p-break-target" x="' + cx + '" y="' + (midY - 18) + '" text-anchor="middle" fill="#8a4a00" font-size="9.5" font-weight="700" font-family="Corbel,Segoe UI,sans-serif">→ ' + esc(targetNos.join(', ')) + '</text>';
    if (out && !inPrint) s += '<text x="' + round1(cx - dir * 28) + '" y="' + (midY - 18) + '" text-anchor="middle" fill="#8a6d2f" font-size="9" font-weight="700" font-family="Corbel,Segoe UI,sans-serif">' + esc(cnts.ins + '→' + cnts.outs) + '</text>';
    return s + '</g>';
  }
  function principalBreaksSvg(page, inPrint) {
    if (!page || !Array.isArray(page.breaks)) return '';
    var out = '';
    page.breaks.forEach(function (b) { out += principalBreakSvg(page, b, inPrint); });
    return out;
  }
  function principalLinkEndpoint(page, ep) {
    if (!ep) return null;
    if (ep.brk) {
      var brk = principalBreakById(page, ep.brk);
      if (!brk) return null;
      var bpt = principalBreakPoint(brk);
      return { x: bpt.x, y: bpt.y, nx: bpt.nx, ny: bpt.ny, isBreak: true, brk: brk };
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
    var ca = principalCompById(page, link.a.c), cb = principalCompById(page, link.b.c);
    var aBrk = link.a.brk ? principalBreakById(page, link.a.brk) : null;
    var bBrk = link.b.brk ? principalBreakById(page, link.b.brk) : null;
    var hasCompA = !!ca, hasCompB = !!cb;
    var root = principalRootForPage(page);
    var wire = null;
    (root.wires || []).forEach(function (w) { if (w && w.id === link.wireId) wire = w; });
    if (!wire) return null;
    if (!hasCompA || !hasCompB) {
      var pinSide = null;
      var comp = hasCompA ? ca : cb;
      var sideIsA = hasCompA;
      var ida = comp ? comp.fromId : null;
      if (!ida || !wire.a || !wire.b) return null;
      if (wire.a.c === ida) pinSide = sideIsA ? wire.a.p : wire.b.p;
      else if (wire.b.c === ida) pinSide = sideIsA ? wire.b.p : wire.a.p;
      else return null;
      var pinInfo = sideIsA ? principalPinInfo(ca, pinSide) : principalPinInfo(cb, pinSide);
      return { wire: wire, pinA: hasCompA ? pinInfo : null, pinB: hasCompB ? pinInfo : null };
    }
    var ida = ca.fromId, idb = cb.fromId;
    if (!ida || !idb) return null;
    var pinA = null, pinB = null;
    if (wire.a && wire.b && wire.a.c === ida && wire.b.c === idb) { pinA = wire.a.p; pinB = wire.b.p; }
    else if (wire.a && wire.b && wire.a.c === idb && wire.b.c === ida) { pinA = wire.b.p; pinB = wire.a.p; }
    else return null;
    return { wire: wire, pinA: principalPinInfo(ca, pinA), pinB: principalPinInfo(cb, pinB) };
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
    s += '<text x="' + round1(cx) + '" y="' + round1(cy + 3.1 - (col2 ? 1.3 : 0)) + '" text-anchor="middle" fill="' + txtCol + '" font-size="9" font-weight="800" font-family="Corbel,Segoe UI,sans-serif">' + esc(code) + '</text></g>';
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
  function principalLinkPolyline(page, l) {
    var a = principalLinkEndpoint(page, l.a), b = principalLinkEndpoint(page, l.b);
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
      '<text x="' + round1(tx + tw / 2) + '" y="' + round1(ty + 12.2) + '" text-anchor="middle" fill="#16283a" font-size="10.5" font-weight="700" font-family="Corbel,Segoe UI,sans-serif">' + esc(label) + '</text></g>';
  }
  function principalTagLayout(page, c, w, h) {
    var out = {};
    (page.links || []).forEach(function (l) {
      var sideFlag = l.a.c === c.id ? 'a' : (l.b.c === c.id ? 'b' : null);
      if (!sideFlag) return;
      var ep = l[sideFlag];
      if (!ep || ep.brk) return;
      var bind = principalLinkBinding(page, l);
      var info = bind ? (sideFlag === 'a' ? bind.pinA : bind.pinB) : null;
      if (!info) return;
      var edge = ep.edge || 'L';
      if (!out[edge]) out[edge] = [];
      out[edge].push({ l: l, t: clamp(ep.t == null ? 0.5 : ep.t, 0.06, 0.94), info: info, bind: bind });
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
        res[it.l.id] = { edge: edge, laid: laid, info: it.info, bind: it.bind };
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
      s += '<rect class="p-resize-handle" data-presize="' + p[0] + '" data-pcid="' + c.id + '" x="' + (p[1] - 7) + '" y="' + (p[2] - 7) + '" width="14" height="14" rx="2.5" fill="#ffffff" stroke="#ff7a1a" stroke-width="1.8"/>';
    });
    return s + '</g>';
  }
  function principalLinkTitle(binding, ca, cb, aBreak, bBreak) {
    if (!binding) return 'Связь не привязана к проводу основной схемы';
    var w = binding.wire;
    var aTxt = ca ? (ca.ref || '') + ':' + binding.pinA.full : (aBreak ? ('Переход «' + aBreak.code + '»') : '');
    var bTxt = cb ? (cb.ref || '') + ':' + binding.pinB.full : (bBreak ? ('Переход «' + bBreak.code + '»') : '');
    return (w.label ? w.label + ' · ' : '') + aTxt + ' → ' + bTxt +
      (w.colorName ? ' · ' + w.colorName : '') + (w.gauge ? ' · ' + gaugeLabel(w.gauge) : '');
  }
  function principalLinkSvg(page, l, inPrint) {
    var ca = principalCompById(page, l.a.c), cb = principalCompById(page, l.b.c);
    var aBreak = l.a.brk ? principalBreakById(page, l.a.brk) : null;
    var bBreak = l.b.brk ? principalBreakById(page, l.b.brk) : null;
    if ((!ca && !aBreak) || (!cb && !bBreak)) return '';
    var bind = principalLinkBinding(page, l);
    var wire = bind ? bind.wire : null;
    var col = wire ? (wire.color || '#c62828') : '#8b98a6';
    var col2 = wire ? wire.color2 : null;
    var a = principalLinkEndpoint(page, l.a), b = principalLinkEndpoint(page, l.b);
    if (!a || !b) return '';
    var pts = principalLinkPoints(a, b, l.offset, l.bends);
    if (!pts.length) return '';
    var d = roundedPath(pts, 10);
    var sel = !inPrint && state.sel && state.sel[l.id];
    var dragging = !inPrint && state.drag && state.drag.type === 'plink' && state.drag.id === l.id;
    var s = '<g class="p-link' + (sel ? ' selected' : '') + (dragging ? ' dragging' : '') + (bind ? '' : ' unbound') + '" data-plink="' + l.id + '">';
    s += '<title>' + esc(principalLinkTitle(bind, ca, cb, aBreak, bBreak)) + '</title>';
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
        s += principalColorTagSvg(a.x + a.nx * tagDistA, a.y + a.ny * tagDistA, wire, code, l.id + '-a', sel);
        s += principalColorTagSvg(b.x + b.nx * tagDistB, b.y + b.ny * tagDistB, wire, code, l.id + '-b', sel);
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
    return s + '</g>';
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
      s += '<text class="p-ground-ref" x="' + round1(gx) + '" y="' + round1(labelY) + '" text-anchor="middle" fill="#132436" font-size="13" font-weight="700" font-family="Corbel,Segoe UI,sans-serif">' + esc(c.ref || '') + '</text>';
      if (labelY + 14 <= h - 2) {
        var gMaxChars = Math.max(4, Math.floor((w - 12) / 6.2));
        s += '<text class="p-ground-name" x="' + round1(gx) + '" y="' + round1(labelY + 14) + '" text-anchor="middle" fill="#52677b" font-size="10.5" font-family="Corbel,Segoe UI,sans-serif">' + esc(shortName(c.name || def.name || '', gMaxChars)) + '</text>';
      }
      if (sel) s += '<rect x="-5" y="-5" width="' + (w + 10) + '" height="' + (h + 10) + '" rx="8" fill="none" stroke="#ff7a1a" stroke-width="1.6" stroke-dasharray="6 4"/>';
    } else {
      s += '<rect class="p-block-body" x="0" y="0" width="' + w + '" height="' + h + '" rx="3" fill="#ffffff" stroke="' + (sel ? '#ff7a1a' : '#263646') + '" stroke-width="' + (sel ? 2.2 : 1.6) + '"/>';
      s += '<text class="p-block-ref" x="12" y="24" fill="#132436" font-size="16" font-weight="700" font-family="Corbel,Segoe UI,sans-serif">' + esc(c.ref || '') + '</text>';
      var maxChars = Math.max(5, Math.floor((w - 24) / 6.6));
      s += '<text class="p-block-name" x="12" y="43" fill="#52677b" font-size="11.5" font-family="Corbel,Segoe UI,sans-serif">' + esc(shortName(c.name || def.name || '', maxChars)) + '</text>';
      var tagLayout = principalTagLayout(page, c, w, h);
      (page.links || []).forEach(function (l) {
        var sideFlag = l.a.c === c.id ? 'a' : (l.b.c === c.id ? 'b' : null);
        if (!sideFlag) return;
        var ep = l[sideFlag];
        if (ep.brk) return;
        var bind = principalLinkBinding(page, l);
        var info = bind ? (sideFlag === 'a' ? bind.pinA : bind.pinB) : null;
        var col = bind ? (bind.wire.color || '#c62828') : '#8b98a6';
        var laid = tagLayout[l.id];
        var laidObj = laid ? laid.laid : null;
        tagSvg += principalPinTagSvgLocal(w, h, ep.edge, ep.t, info, col, !inPrint && !!(state.sel && state.sel[l.id]), laidObj, l.id, sideFlag);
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
    var sheet = principalSheetSvg(page, false) + principalPinoutZoneSvg(page, false);
    var links = (page.links || []).map(function (l) { return principalLinkSvg(page, l, false); }).join('');
    layerWires().innerHTML = sheet + links + principalBreaksSvg(page, false);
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
      if (!ca && !dr.a.brk) { state.principalDraft = null; state.principalHoverEdge = null; }
      else {
        var a = dr.a.brk ? principalBreakPoint(principalBreakById(project, dr.a.brk)) : principalEdgeAnchor(ca, dr.a.edge, dr.a.t);
        if (!a) { state.principalDraft = null; state.principalHoverEdge = null; a = { x: 0, y: 0, nx: 0, ny: 0 }; }
        var hov = state.principalHoverEdge;
        var target = null, cand = null, cb = null;
        if (hov && hov.c && hov.c !== (dr.a.c || '')) {
          cb = principalCompById(project, hov.c);
          if (cb) {
            target = principalEdgeAnchor(cb, hov.edge, hov.t);
            cand = principalAutoWireFor(project, ca, cb);
          }
        }
        var brkHover = state.principalBreakHover;
        if (!target && brkHover) {
          var hb = principalBreakById(project, brkHover);
          if (hb && hb.id !== (dr.a.brk || '')) target = principalBreakPoint(hb);
        }
        if (!target) {
          var mp = state.mouseWorld || { x: a.x, y: a.y };
          var ghost = { x: mp.x, y: mp.y, nx: 0, ny: 0 };
          if (mp.x < P_FRAME + 40) ghost = { x: P_FRAME, y: clamp(mp.y, P_DRAW_TOP, P_SHEET_H - P_FRAME - 30), nx: 1, ny: 0 };
          else if (mp.x > P_SHEET_W - P_FRAME - 40) ghost = { x: P_SHEET_W - P_FRAME, y: clamp(mp.y, P_DRAW_TOP, P_SHEET_H - P_FRAME - 30), nx: -1, ny: 0 };
          target = ghost;
        }
        var pts = principalLinkPoints(a, target);
        var col = cand && cand.color ? cand.color : '#ff8a32';
        o += '<path class="p-draft" d="' + roundedPath(pts, 10) + '" fill="none" stroke="' + esc(col) + '" stroke-width="2.4" stroke-dasharray="7 5" stroke-linecap="round" stroke-linejoin="round"/>';
        o += '<circle cx="' + a.x + '" cy="' + a.y + '" r="4" fill="' + esc(col) + '" stroke="#ffffff" stroke-width="1.5"/>';
        if (hov && cb) o += '<circle cx="' + round1(target.x) + '" cy="' + round1(target.y) + '" r="6" fill="none" stroke="' + esc(col) + '" stroke-width="2.2"/>';
        if (target && target.nx !== 0 && !(hov && cb)) {
          var dir2 = target.nx > 0 ? 1 : -1;
          var ax2 = target.x + dir2 * 16, hx2 = target.x + dir2 * 30;
          o += '<line x1="' + ax2 + '" y1="' + target.y + '" x2="' + hx2 + '" y2="' + target.y + '" stroke="' + esc(col) + '" stroke-width="2"/>';
          o += '<path d="M ' + hx2 + ' ' + target.y + ' L ' + (hx2 - dir2 * 7) + ' ' + (target.y - 5) + ' L ' + (hx2 - dir2 * 7) + ' ' + (target.y + 5) + ' Z" fill="' + esc(col) + '"/>';
          o += '<circle cx="' + ax2 + '" cy="' + target.y + '" r="11" fill="#ffffff" stroke="' + esc(col) + '" stroke-width="2"/>';
          o += '<text x="' + ax2 + '" y="' + (target.y + 4.2) + '" text-anchor="middle" fill="' + esc(col) + '" font-size="11" font-weight="800" font-family="Corbel,Segoe UI,sans-serif">+</text>';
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
  function principalFindEdgeNear(wx, wy, excludeCid) {
    var best = null, bd = 20.1, tol = 20;
    (project.components || []).forEach(function (c) {
      if (c.id === excludeCid) return;
      var w = principalCompW(c), h = principalCompH(c);
      if (wx >= c.x - tol && wx <= c.x + w + tol) {
        var dt = Math.abs(wy - c.y);
        if (dt < bd) { bd = dt; best = { c: c.id, edge: 'T', t: principalEdgeT(c, 'T', wx, wy) }; }
        var db = Math.abs(wy - (c.y + h));
        if (db < bd) { bd = db; best = { c: c.id, edge: 'B', t: principalEdgeT(c, 'B', wx, wy) }; }
      }
      if (wy >= c.y - tol && wy <= c.y + h + tol) {
        var dl = Math.abs(wx - c.x);
        if (dl < bd) { bd = dl; best = { c: c.id, edge: 'L', t: principalEdgeT(c, 'L', wx, wy) }; }
        var dr = Math.abs(wx - (c.x + w));
        if (dr < bd) { bd = dr; best = { c: c.id, edge: 'R', t: principalEdgeT(c, 'R', wx, wy) }; }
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
    state.sel = {};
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
    if (!ca || !cb || ca.id === cb.id) { renderPrincipal(); return; }
    if (!ca.fromId || !cb.fromId) {
      toast('Связь возможна только между компонентами основной схемы', 'err');
      renderPrincipal();
      return;
    }
    var all = principalMainWiresBetween(project, ca, cb);
    if (!all.length) {
      toast('В «Схеме» нет провода между ' + (ca.ref || ca.name) + ' и ' + (cb.ref || cb.name), 'err');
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
    toast('Связь: ' + (wire.label || 'провод') + ' · ' + (ca.ref || '') + ':' + (bind ? bind.pinA.id : '') + ' → ' + (cb.ref || '') + ':' + (bind ? bind.pinB.id : ''), 'ok');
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
    (pr.pages || []).forEach(function (pg) {
      (pg.links || []).forEach(function (l) { if (l && l.wireId) usedWireGlobal[l.wireId] = true; });
    });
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
    var kept = 0, skipped = 0, cross = 0;
    rootWires.forEach(function (w) {
      if (!w || !w.id || !w.a || !w.b) return;
      if (usedWireGlobal[w.id]) { kept++; return; }
      var hostsA = allPageComps[w.a.c], hostsB = allPageComps[w.b.c];
      if (!hostsA || !hostsA.length || !hostsB || !hostsB.length) { skipped++; return; }
      if (w.a.c === w.b.c) { skipped++; return; }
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
        additions.push({ page: pg, link: { id: uid('l'), a: { c: ca.id, edge: ep.a, t: ta }, b: { c: cb.id, edge: ep.b, t: tb }, wireId: w.id } });
        return;
      }
      var pair = autoCrossPagePair(w, hostsA, hostsB, totalPages, allPageComps, usedWireGlobal, pageAnchorUse);
      if (pair) {
        additions.push({ page: pair.pageA, link: pair.linkA });
        additions.push({ page: pair.pageB, link: pair.linkB });
        cross++;
      } else skipped++;
    });
    if (!additions.length) {
      if (kept > 0) toast('Все провода уже подключены: ' + kept, 'ok');
      else if (skipped > 0) toast('Нечего подключать: не хватает компонентов на листах (' + skipped + ')', 'err');
      else toast('В проекте нет проводов для автоподключения', 'err');
      return;
    }
    pushHistory();
    additions.forEach(function (ad) { if (!Array.isArray(ad.page.links)) ad.page.links = []; ad.page.links.push(ad.link); });
    renderAll();
    pushHistoryAfter();
    scheduleAutosave();
    var msg = 'Автоподключение: добавлено ' + additions.length + ' ' + grpPlural(additions.length, 'связь', 'связи', 'связей');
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
    var removed = {};
    var touchedBreakIds = {};
    keys.forEach(function (k) {
      if (principalLinkById(project, k)) {
        var theLink = principalLinkById(project, k);
        if (theLink && theLink.a && theLink.a.brk) touchedBreakIds[theLink.a.brk] = true;
        if (theLink && theLink.b && theLink.b.brk) touchedBreakIds[theLink.b.brk] = true;
        project.links = project.links.filter(function (l) { return l.id !== k; });
        return;
      }
      if (principalCompById(project, k)) removed[k] = true;
    });
    if (Object.keys(removed).length) {
      project.components = project.components.filter(function (c) { return !removed[c.id]; });
      var goneLinks = [];
      project.links.forEach(function (l) { if (l && (removed[l.a.c] || removed[l.b.c])) goneLinks.push(l); });
      goneLinks.forEach(function (l) {
        if (l.a && l.a.brk) touchedBreakIds[l.a.brk] = true;
        if (l.b && l.b.brk) touchedBreakIds[l.b.brk] = true;
      });
      project.links = project.links.filter(function (l) { return !removed[l.a.c] && !removed[l.b.c]; });
    }
    if (Object.keys(touchedBreakIds).length) {
      var jids = {};
      (project.breaks || []).forEach(function (b) { if (b && touchedBreakIds[b.id] && b.junctionId) jids[b.junctionId] = true; });
      Object.keys(jids).forEach(function (jid) { principalRemoveJunction(jid); });
      project.breaks = project.breaks.filter(function (b) { return !touchedBreakIds[b.id]; });
    }
    state.sel = {};
    state.principalDraft = null;
    state.principalHoverEdge = null;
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
    var ca = principalCompById(project, l.a.c);
    if (!ca) return;
    var a = principalEdgeAnchor(ca, l.a.edge, l.a.t);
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
    if (state.principalBendDraft) {
      commitPrincipalBendDraft();
      return;
    }
    var resizeEl = e.target.closest ? e.target.closest('[data-presize]') : null;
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
    var tagEl = e.target.closest ? e.target.closest('[data-ptag]') : null;
    if (tagEl && !state.principalDraft) {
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
    var edgeEl = e.target.closest ? e.target.closest('[data-pedge]') : null;
    var brkEl = e.target.closest ? e.target.closest('[data-pbrk]') : null;
    if (state.principalDraft) {
      if (edgeEl) finishPrincipalLink(edgeEl.getAttribute('data-pcid'), edgeEl.getAttribute('data-pedge'), p);
      else if (brkEl) finishPrincipalLinkToBreak(brkEl.getAttribute('data-pbrk'), p);
      else {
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
        } else { state.principalDraft = null; state.principalHoverEdge = null; state.principalBreakHover = null; renderPrincipal(); }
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
    if (idleSide) {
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
      var exCid = state.principalDraft.a.c != null ? state.principalDraft.a.c : null;
      state.principalHoverEdge = principalFindEdgeNear(w.x, w.y, exCid);
      state.principalBreakHover = principalFindBreakNear(w.x, w.y, state.principalDraft.a.brk || null);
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
    if (d.type === 'pcomp' || d.type === 'presize' || d.type === 'plink' || d.type === 'ptag' || d.type === 'pbend') {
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
      startPrincipalDraftFromBreak(bId, e ? fromEvent(e) : { x: 0, y: 0 });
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
        var wire = bind.wire;
        ['a', 'b'].forEach(function (side) {
          var ep = l[side];
          if (!ep || ep.brk || !ep.c) return;
          var pc = principalCompById(pg, ep.c);
          if (!pc || !pc.fromId) return;
          var pin = null;
          if (wire.a && wire.b) {
            if (wire.a.c === pc.fromId) pin = wire.a.p;
            else if (wire.b.c === pc.fromId) pin = wire.b.p;
          }
          if (pin == null) return;
          if (!filled[pc.fromId]) filled[pc.fromId] = {};
          filled[pc.fromId][String(pin)] = true;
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
    var list = $('#ptList');
    if (!list || !hostProject) return;
    var root = hostProject;
    var pr = ensurePrincipal(root);
    var main = root.components || [];
    var page = project;
    var filledMap = principalFilledPinsMap(root);
    var anyActive = false;
    var rows = [];
    main.forEach(function (mc) {
      var def = LIB[mc.type];
      if (!def) return;
      var active = principalActivePinsOfMain(root, mc);
      var activeIds = Object.keys(active);
      if (!activeIds.length) return;
      anyActive = true;
      var filled = filledMap[mc.id] || {};
      var free = activeIds.filter(function (pid) { return !filled[pid]; });
      if (!free.length) return;
      var copies = principalCopiesOfMain(root, mc.id);
      var curCopy = null, otherCopy = null;
      copies.forEach(function (cp) {
        if (cp.page === page) curCopy = cp;
        else if (!otherCopy) otherCopy = cp;
      });
      rows.push({ mc: mc, def: def, activeCount: activeIds.length, freeCount: free.length, curCopy: curCopy, otherCopy: otherCopy });
    });
    var countEl = $('#ptCount');
    if (countEl) countEl.textContent = String(rows.length);
    if (!rows.length) {
      var msg;
      if (!main.length) msg = 'В основной схеме пока нет компонентов. Добавьте их на вкладке «Схема» — они появятся здесь.';
      else if (!anyActive) msg = 'На основной схеме нет задействованных контактов. Подключите провода на вкладке «Схема» — компоненты появятся здесь.';
      else msg = 'Все задействованные контакты размещены на листах — свободных компонентов нет.';
      list.innerHTML = '<div class="pt-empty">' + esc(msg) + '</div>';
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
    list.innerHTML = html;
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
    var tray = $('#principalTray');
    if (tray) {
      tray.addEventListener('click', function (e) {
        var it = e.target.closest ? e.target.closest('[data-pt-comp]') : null;
        if (!it) return;
        addPrincipalFromMain(it.getAttribute('data-pt-comp'));
      });
      tray.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        var it = e.target.closest ? e.target.closest('[data-pt-comp]') : null;
        if (!it) return;
        e.preventDefault();
        addPrincipalFromMain(it.getAttribute('data-pt-comp'));
      });
      tray.addEventListener('dragstart', function (e) {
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
      tray.addEventListener('dragend', function () { state.ptDrag = null; ghost.hidden = true; });
    }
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
      id: 'hs-21-color', cat: 'shrink', name: 'Термоусадка цветная 2:1', sub: 'Для маркировки цепей',
      chips: ['3–25 мм', '6 цветов', 'маркировка'],
      tags: ['термоусадка', 'цветная', 'маркировка', 'красная', 'синяя', 'жёлто-зелёная', '2:1'],
      specs: [
        ['Диаметры до усадки', '3 / 4 / 6 / 8 / 10 / 12 / 16 / 20 / 25 мм'],
        ['Цвета', 'чёрная, красная, синяя, жёлтая, зелёная, жёлто-зелёная'],
        ['Температура', '−40…+105 °C'],
        ['Материал', 'полиолефин, самозатухающий']
      ],
      use: 'Цветовая маркировка цепей питания, массы и сигнальных проводов.',
      illo: { kind: 'shrink', ratio: '2:1', color: '#1b1c1f', bands: ['#c62828', '#1e88e5', '#2e9e5b', '#f2c94c'] }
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
      id: 'crimp-ring-ins', cat: 'crimp', name: 'Наконечник кольцевой НКИ', sub: 'Изолированный, ПВХ',
      chips: ['0,5–6 мм²', 'M3–M10', 'DIN 46237'],
      tags: ['клемма', 'наконечник', 'кольцевой', 'нки', 'изолированный', 'обжим', 'din 46237'],
      specs: [
        ['Сечение провода', '0,5–1,5 / 1,5–2,5 / 2,5–4 / 4–6 мм²'],
        ['Резьба', 'M3 / M4 / M5 / M6 / M8 / M10'],
        ['Материал', 'медь лужёная, изоляция ПВХ'],
        ['Стандарт', 'DIN 46237']
      ],
      use: 'Подключение проводов к болтовым клеммам, массе, реле и блокам предохранителей.',
      illo: { kind: 'ring', insColor: '#1f5fa8' }
    },
    {
      id: 'crimp-fork-ins', cat: 'crimp', name: 'Наконечник вилочный НВИ', sub: 'Изолированный, ПВХ',
      chips: ['0,5–6 мм²', 'M3–M8', 'вилочный'],
      tags: ['клемма', 'наконечник', 'вилочный', 'нви', 'изолированный', 'обжим'],
      specs: [
        ['Сечение провода', '0,5–1,5 / 1,5–2,5 / 2,5–4 / 4–6 мм²'],
        ['Резьба', 'M3 / M4 / M5 / M6 / M8'],
        ['Материал', 'медь лужёная, изоляция ПВХ'],
        ['Форма', 'вилочный, открытый зев']
      ],
      use: 'Винтовые соединения реле, щитков и клеммников — удобно устанавливать без полного откручивания винта.',
      illo: { kind: 'fork', insColor: '#c62828' }
    },
    {
      id: 'crimp-pin-ins', cat: 'crimp', name: 'Наконечник штыревой НШИ', sub: 'Изолированный, штырь',
      chips: ['0,5–6 мм²', '1,9 / 2,8 мм', 'ПВХ'],
      tags: ['клемма', 'наконечник', 'штыревой', 'нши', 'штифт', 'изолированный', 'обжим'],
      specs: [
        ['Сечение провода', '0,5–1,5 / 1,5–2,5 / 2,5–4 / 4–6 мм²'],
        ['Штырь', '1,9 мм или 2,8 мм'],
        ['Материал', 'медь лужёная, изоляция ПВХ'],
        ['Форма', 'штырь с фиксацией в клеммнике']
      ],
      use: 'Клеммники, колодки реле и разъёмные соединения, где нужен быстрый монтаж штыря.',
      illo: { kind: 'pin', insColor: '#2e7d32' }
    },
    {
      id: 'crimp-ferrule', cat: 'crimp', name: 'Наконечник трубчатый НТ', sub: 'Втулочный наконечник (феррула)',
      chips: ['0,5–16 мм²', 'DIN 46228', 'под винт / клемму'],
      tags: ['клемма', 'наконечник', 'трубчатый', 'втулка', 'феррула', 'нт', 'обжим', 'din 46228'],
      specs: [
        ['Сечение провода', '0,5 / 0,75 / 1 / 1,5 / 2,5 / 4 / 6 / 10 / 16 мм²'],
        ['Материал', 'медь лужёная'],
        ['Форма', 'втулка с упорным буртиком'],
        ['Стандарт', 'DIN 46228']
      ],
      use: 'Подготовка многожильного провода под винтовые и пружинные клеммы, исключает распушение жилы.',
      illo: { kind: 'ferrule' }
    },
    {
      id: 'crimp-ring-bare', cat: 'crimp', name: 'Наконечник кольцевой НК', sub: 'Неизолированный, медь лужёная',
      chips: ['1,5–25 мм²', 'M4–M12', 'без изоляции'],
      tags: ['клемма', 'наконечник', 'кольцевой', 'нк', 'неизолированный', 'медь', 'обжим'],
      specs: [
        ['Сечение провода', '1,5–2,5 / 2,5–4 / 4–6 / 6–10 / 10–16 / 16–25 мм²'],
        ['Резьба', 'M4 / M5 / M6 / M8 / M10 / M12'],
        ['Материал', 'медь лужёная'],
        ['Особенность', 'после обжима требуется изоляция термоусадкой']
      ],
      use: 'Силовые цепи, стартер, генератор, масса — с последующей изоляцией термоусадкой.',
      illo: { kind: 'ring', insColor: '#b87333', bare: true }
    },
    {
      id: 'crimp-ring-heat', cat: 'crimp', name: 'Наконечник кольцевой с термоусадкой', sub: 'Герметичный, клеевой слой',
      chips: ['0,5–6 мм²', 'M4–M8', 'IP67'],
      tags: ['клемма', 'наконечник', 'кольцевой', 'термоусадка', 'герметичный', 'ip67', 'клеевой', 'обжим'],
      specs: [
        ['Сечение провода', '0,5–1,5 / 1,5–2,5 / 2,5–4 / 4–6 мм²'],
        ['Резьба', 'M4 / M5 / M6 / M8'],
        ['Материал', 'медь лужёная, клеевая термоусадка'],
        ['Защита', 'IP67 после термоусадки']
      ],
      use: 'Ответственные соединения в моторном отсеке, подкрылках и зонах повышенной влажности.',
      illo: { kind: 'ring', insColor: '#1c2229', heat: true }
    },
    {
      id: 'crimp-female-63', cat: 'crimp', name: 'Клемма «мама» 6,3 мм', sub: 'Плоская, изолированная',
      chips: ['0,5–4 мм²', '6,3×0,8 мм', 'ПВХ'],
      tags: ['клемма', 'мама', 'гнездо', 'плоская', '6.3', '6,3', 'изолированная', 'обжим'],
      specs: [
        ['Сечение провода', '0,5–1,5 / 1,5–2,5 мм²; отдельные серии до 4 мм²'],
        ['Размер', '6,3×0,8 мм'],
        ['Материал', 'латунь лужёная, изоляция ПВХ'],
        ['Тип', 'гнездо (мама)']
      ],
      use: 'Подключение к реле, переключателям, лампам и клеммам типа «папа» 6,3 мм.',
      illo: { kind: 'female', insColor: '#1f5fa8' }
    },
    {
      id: 'crimp-male-63', cat: 'crimp', name: 'Клемма «папа» 6,3 мм', sub: 'Плоская, изолированная',
      chips: ['0,5–4 мм²', '6,3×0,8 мм', 'ПВХ'],
      tags: ['клемма', 'папа', 'штырь', 'плоская', '6.3', '6,3', 'изолированная', 'обжим'],
      specs: [
        ['Сечение провода', '0,5–1,5 / 1,5–2,5 мм²; отдельные серии до 4 мм²'],
        ['Размер', '6,3×0,8 мм'],
        ['Материал', 'латунь лужёная, изоляция ПВХ'],
        ['Тип', 'штырь (папа)']
      ],
      use: 'Ответная часть для клемм «мама» 6,3 мм в реле, колодках и выключателях.',
      illo: { kind: 'male', insColor: '#c62828' }
    },
    {
      id: 'crimp-butt', cat: 'crimp', name: 'Гильза соединительная ГСИ', sub: 'Батт-коннектор, изолированная',
      chips: ['0,5–6 мм²', 'сквозная', 'ПВХ'],
      tags: ['клемма', 'гильза', 'соединительная', 'батт', 'гси', 'обжим', 'скрутка', 'соединение'],
      specs: [
        ['Сечение провода', '0,5–1,5 / 1,5–2,5 / 2,5–4 / 4–6 мм²'],
        ['Материал', 'медь лужёная, изоляция ПВХ'],
        ['Цвет изоляции', 'по сечению: белая, красная, синяя, жёлтая'],
        ['Монтаж', 'двойной обжим с двух сторон']
      ],
      use: 'Соединение двух проводов без пайки; после обжима изоляция закрывает место стыка.',
      illo: { kind: 'butt', insColor: '#1f5fa8' }
    }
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
    s += '<text x="60" y="12" text-anchor="middle" fill="#a9bacb" font-size="10" font-weight="700" font-family="Corbel,Segoe UI,sans-serif">' + esc(o.ratio || '2:1') + '</text>';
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
  function hmIlloTerminal(kind, o) {
    o = o || {};
    var ins = o.insColor || '#1f5fa8', metal = '#cfd8e2', dark = '#0b1117', wire = '#b87333';
    var s = '';
    if (kind === 'ring' || kind === 'fork' || kind === 'pin') {
      s += '<path d="M4 28 H28" stroke="' + wire + '" stroke-width="5" stroke-linecap="round"/>';
      s += '<rect x="14" y="19" width="34" height="18" rx="5" fill="' + ins + '" stroke="rgba(255,255,255,.22)" stroke-width="1.2"/>';
      if (o.heat) s += '<rect x="20" y="21" width="28" height="14" rx="5" fill="none" stroke="#ff9a4d" stroke-width="1" stroke-dasharray="3 2"/>';
      s += '<rect x="46" y="21" width="18" height="14" rx="3" fill="' + metal + '" stroke="#6d7c8b"/>';
      s += '<line x1="51" y1="21" x2="51" y2="35" stroke="#6d7c8b"/><line x1="57" y1="21" x2="57" y2="35" stroke="#6d7c8b"/>';
      if (kind === 'ring') {
        s += '<circle cx="88" cy="28" r="16" fill="none" stroke="' + metal + '" stroke-width="7"/>';
        s += '<circle cx="88" cy="28" r="16" fill="none" stroke="#6d7c8b" stroke-width="1"/>';
      } else if (kind === 'fork') {
        s += '<path d="M62 21 H100 M62 35 H100" stroke="' + metal + '" stroke-width="6" stroke-linecap="round"/>';
        s += '<path d="M82 21 Q66 28 82 35" fill="none" stroke="' + metal + '" stroke-width="6"/>';
      } else {
        s += '<rect x="62" y="23" width="44" height="10" rx="5" fill="' + metal + '" stroke="#6d7c8b"/>';
      }
    } else if (kind === 'ferrule') {
      s += '<path d="M4 28 H26" stroke="' + wire + '" stroke-width="6" stroke-linecap="round"/>';
      s += '<rect x="24" y="17" width="74" height="22" rx="3" fill="' + metal + '" stroke="#6d7c8b"/>';
      s += '<rect x="24" y="17" width="60" height="22" rx="3" fill="#ffffff" opacity=".12"/>';
      s += '<line x1="32" y1="17" x2="32" y2="39" stroke="#7d8b99"/><line x1="88" y1="17" x2="88" y2="39" stroke="#7d8b99"/>';
    } else if (kind === 'female' || kind === 'male') {
      s += '<path d="M4 28 H24" stroke="' + wire + '" stroke-width="5" stroke-linecap="round"/>';
      s += '<rect x="12" y="18" width="38" height="20" rx="6" fill="' + ins + '" stroke="rgba(255,255,255,.22)"/>';
      if (kind === 'female') {
        s += '<rect x="48" y="17" width="54" height="22" rx="5" fill="' + metal + '" stroke="#6d7c8b"/>';
        s += '<rect x="56" y="23" width="28" height="10" rx="2" fill="' + dark + '"/>';
        s += '<rect x="84" y="20" width="18" height="16" rx="3" fill="#ffffff" opacity=".2"/>';
        s += '<path d="M98 17 L108 20 V36 L98 39" fill="none" stroke="#6d7c8b" stroke-width="2"/>';
      } else {
        s += '<rect x="48" y="21" width="24" height="14" rx="3" fill="' + metal + '" stroke="#6d7c8b"/>';
        s += '<rect x="70" y="23" width="38" height="10" rx="4" fill="' + metal + '" stroke="#6d7c8b"/>';
        s += '<circle cx="96" cy="28" r="3" fill="' + dark + '"/>';
      }
    } else if (kind === 'butt') {
      s += '<path d="M4 28 H30 M90 28 H116" stroke="' + wire + '" stroke-width="6" stroke-linecap="round"/>';
      s += '<rect x="24" y="16" width="72" height="24" rx="12" fill="' + ins + '" stroke="rgba(255,255,255,.25)" stroke-width="1.3"/>';
      s += '<rect x="40" y="21" width="40" height="14" rx="4" fill="' + metal + '" opacity=".5"/>';
      s += '<rect x="58" y="16" width="4" height="24" fill="' + dark + '" opacity=".45"/>';
      s += '<line x1="47" y1="16" x2="47" y2="40" stroke="#6d7c8b"/><line x1="73" y1="16" x2="73" y2="40" stroke="#6d7c8b"/>';
    }
    return hmIlloSvg(s);
  }
  function hmIllustration(it) {
    var o = it.illo || {};
    if (o.kind === 'shrink') return hmIlloShrink(o);
    if (o.kind === 'corr') return hmIlloCorr(o);
    return hmIlloTerminal(o.kind || 'ring', o);
  }
  function renderHarnessMaterials() {
    var list = $('#hmList');
    if (!list) return;
    var q = ($('#hmSearch') && $('#hmSearch').value ? $('#hmSearch').value : '').trim().toLowerCase();
    var cat = state.harnessMatTab || 'all';
    var st = list.scrollTop;
    var items = HARNESS_MATERIALS.filter(function (it) {
      if (cat !== 'all' && it.cat !== cat) return false;
      if (!q) return true;
      var hay = [it.name, it.sub, it.use, it.cat].concat(it.tags || []).concat(it.chips || []).join(' ').toLowerCase();
      (it.specs || []).forEach(function (sp) { hay += (' ' + sp[0] + ' ' + sp[1]).toLowerCase(); });
      return hay.indexOf(q) >= 0;
    });
    if (!items.length) {
      list.innerHTML = '<div class="pal-empty">Материалы не найдены — измените запрос или категорию.</div>';
      return;
    }
    var html = '';
    items.forEach(function (it) {
      var open = state.harnessMatOpen === it.id;
      html += '<div class="hm-card' + (open ? ' open' : '') + '" role="button" tabindex="0" aria-expanded="' + (open ? 'true' : 'false') + '" data-hm-id="' + esc(it.id) + '">' +
        '<div class="hm-card-top"><div class="hm-prev">' + hmIllustration(it) + '</div>' +
        '<div class="hm-main"><div class="hm-name">' + esc(it.name) + '</div><div class="hm-sub">' + esc(it.sub) + '</div>' +
        '<div class="hm-badges">' + (it.chips || []).map(function (c) { return '<span class="hm-chip">' + esc(c) + '</span>'; }).join('') + '</div></div></div>';
      if (open) {
        html += '<div class="hm-details">' +
          (it.specs || []).map(function (sp) { return '<div class="hm-kv"><span>' + esc(sp[0]) + '</span><b>' + esc(sp[1]) + '</b></div>'; }).join('') +
          '<div class="hm-use">' + esc(it.use || '') + '</div></div>';
      }
      html += '</div>';
    });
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
        var card = e.target.closest ? e.target.closest('.hm-card') : null;
        if (!card) return;
        var id = card.getAttribute('data-hm-id');
        state.harnessMatOpen = state.harnessMatOpen === id ? null : id;
        renderHarnessMaterials();
      });
      list.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        var card = e.target.closest ? e.target.closest('.hm-card') : null;
        if (!card) return;
        e.preventDefault();
        var id = card.getAttribute('data-hm-id');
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
      '<text x="36" y="49" font-size="9.5" font-weight="700" fill="#ff8a3d" letter-spacing="1.2" font-family="Corbel,Segoe UI,Arial,sans-serif">eDash</text>' +
      '<text x="35" y="77" font-size="22" font-weight="800" fill="#f2f6fb" letter-spacing=".2" font-family="Corbel,Segoe UI,Arial,sans-serif">PDM30</text>' +
      '<text x="36" y="89" font-size="5.5" fill="#90a3b8" letter-spacing="1" font-family="Corbel,Segoe UI,Arial,sans-serif">POWER DISTRIBUTION MODULE</text>' +
      '<circle cx="40" cy="101" r="2.4" fill="#39d98a"/>' +
      '<circle cx="49" cy="101" r="2.4" fill="#39d98a" opacity=".55"/>' +
      '<circle cx="58" cy="101" r="2.4" fill="#ff8a3d"/>' +
      '<circle cx="67" cy="101" r="2.4" fill="#3b4a59"/>' +
      '<text x="74" y="103.4" font-size="5.4" fill="#7f93a8" letter-spacing=".7" font-family="Corbel,Segoe UI,Arial,sans-serif">STATUS</text>' +
      '<rect x="126" y="96" width="36" height="40" rx="5" fill="url(#devPdmConn)" stroke="#607487" stroke-width="1.2"/>' +
      '<rect x="129" y="99" width="30" height="34" rx="3" fill="none" stroke="#344352" stroke-width=".8"/>' +
      '<text x="144" y="106" text-anchor="middle" font-size="7.2" font-weight="700" fill="#cfdae6" font-family="Corbel,Segoe UI,Arial,sans-serif">A</text>' +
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
      '<text x="188" y="106" text-anchor="middle" font-size="7.2" font-weight="700" fill="#cfdae6" font-family="Corbel,Segoe UI,Arial,sans-serif">B</text>' +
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
      '<text x="47" y="48" font-size="16" font-weight="800" fill="#f3f7fb" letter-spacing="1.6" font-family="Corbel,Segoe UI,Arial,sans-serif">LINK</text>' +
      '<text x="47" y="62" font-size="8.6" font-weight="700" fill="#2fd3bd" letter-spacing=".6" font-family="Corbel,Segoe UI,Arial,sans-serif">G4X</text>' +
      '<rect x="75" y="55" width="2" height="8" fill="#3e4f61"/>' +
      '<text x="82" y="62" font-size="8.6" font-weight="700" fill="#eef4fa" letter-spacing=".8" font-family="Corbel,Segoe UI,Arial,sans-serif">FURY</text>' +
      '<rect x="47" y="67" width="52" height="1.8" rx=".9" fill="#ff6a4a"/>' +
      '<text x="47" y="77" font-size="5.2" fill="#8598ac" letter-spacing=".9" font-family="Corbel,Segoe UI,Arial,sans-serif">ENGINE MANAGEMENT</text>' +
      '<rect x="164" y="39" width="26" height="10" rx="2.5" fill="#090e14" stroke="#586b7e" stroke-width="1"/>' +
      '<text x="177" y="46.2" text-anchor="middle" font-size="5" fill="#9cb0c3" letter-spacing=".5" font-family="Corbel,Segoe UI,Arial,sans-serif">USB</text>' +
      '<circle cx="188" cy="78" r="2.8" fill="#39d98a"/>' +
      '<text x="188" y="86" text-anchor="middle" font-size="4.8" fill="#7f93a8" font-family="Corbel,Segoe UI,Arial,sans-serif">STATUS</text>' +
      '<rect x="67" y="88" width="44" height="48" rx="6" fill="url(#devFuryConn)" stroke="#5e7286" stroke-width="1.2"/>' +
      '<rect x="71" y="92" width="36" height="40" rx="4" fill="none" stroke="#334454" stroke-width=".8"/>' +
      '<text x="89" y="101" text-anchor="middle" font-size="7.4" font-weight="700" fill="#cfdbe7" font-family="Corbel,Segoe UI,Arial,sans-serif">A</text>' +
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
      '<text x="151" y="101" text-anchor="middle" font-size="7.4" font-weight="700" fill="#cfdbe7" font-family="Corbel,Segoe UI,Arial,sans-serif">B</text>' +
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
  function deviceCardHtml(type, title, sub) {
    var illo = type === 'pdm30' ? pdm30DeviceSvg() : type === 'fury' ? furyDeviceSvg() : paletteSVG(type);
    return '<div class="pal-item dev-item" draggable="true" data-type="' + type + '" title="Клик — добавить на канву, перетащить — на канву">' +
      '<div class="dev-illo-wrap">' + illo + '</div>' +
      '<div class="dev-meta"><div class="dev-name">' + esc(title) + '</div><div class="dev-sub">' + esc(sub) + '</div></div></div>';
  }
  function renderDevices() {
    var el = $('#palette');
    var html = '<div class="cat"><div class="cat-title">Устройства</div><div class="pal-grid dev-grid">';
    html += deviceCardHtml('pdm30', 'PDM30', 'Блок распределения питания · 30 выходов · 68 конт.');
    html += deviceCardHtml('fury', 'G4X Fury', 'ЭБУ управления двигателем · 68 конт.');
    html += '</div></div>';
    el.innerHTML = html;
  }
  function paletteItemHtml(id) {
    var d = LIB[id];
    var del = d.custom ? '<button class="pal-del" data-del-type="' + id + '" title="Удалить свой компонент">×</button>' : '';
    return '<div class="pal-item" draggable="true" data-type="' + id + '" title="Клик — добавить, перетащить — на канву">' +
      paletteSVG(id) + del + '<div class="pal-name">' + esc(d.name) + '</div></div>';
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
    var html = '<button class="btn ghost wide" id="btnNewType" style="margin:2px 2px 8px">+ Свой компонент</button>';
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
        var extras = all.filter(function (id) { return !LIB[id].series && !LIB[id].ss34 && matchItem(id); });
        if (extras.length) {
          total += extras.length;
          sub += paletteSubgroupHtml('conn:OTHER', 'Свои соединители', '#ff9a4d', extras, q);
        }
        if (!total) return;
        any = true;
        html += '<div class="cat"><div class="cat-title">' + cat + '</div>' + sub + '</div>';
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
    html += '<div class="wc-eyebrow">Текущий провод<span class="wc-price">' + fmtN(sec.price, 1) + ' ₽/м</span></div>';
    html += '<span class="wc-line" style="background:' + baseHex + '">' + (stripeHex ? '<i style="background:' + stripeHex + '"></i>' : '') + '</span>';
    html += '<div class="wc-title">ПВАМ · ' + gaugeLabel(sec.mm2) + ' · ' + esc(name) + '</div>';
    html += '<div class="wc-sub">Медь · ПВХ · 48 В · −40…+105 °C</div>';
    html += '</div>';

    html += '<div class="cat"><div class="cat-title">Сечение</div><div class="sec-grid">';
    WIRE_SECTIONS.forEach(function (s) {
      html += '<button class="sec-chip' + (s.mm2 === sec.mm2 ? ' active' : '') + '" data-gauge="' + s.mm2 + '">' +
        '<b>' + String(s.mm2).replace('.', ',') + '</b><span>мм²</span><em>' + fmtN(s.price, 1) + ' ₽</em></button>';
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

    html += '<div class="wire-note">Провод ПВАМ, ТУ 16.К19-12-2003: медная жила 5 класса, изоляция ПВХ, 48 В, −40…+105 °C.<br>Цены — прайс snabcable.ru от 13.12.2026, с НДС; минимальный заказ 5 м.</div>';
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
    state.palDrag = item.dataset.type;
    ghost.innerHTML = paletteSVG(state.palDrag);
    ghost.hidden = false;
    var d = LIB[state.palDrag];
    e.dataTransfer.setData('text/plain', state.palDrag);
    e.dataTransfer.effectAllowed = 'copy';
    ghost.style.left = '0px'; ghost.style.top = '0px';
  });
  paletteEl.addEventListener('dragend', function () { state.palDrag = null; ghost.hidden = true; });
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
      var c = principalCompById(project, keys[0]);
      if (c) { renderPrincipalBlockInspector(el, c); return; }
    }
    el.innerHTML =
      section('Лист А4', kv('Лист', esc(project.name || '')) + kv('Формат', 'A4 · 297×210 мм') + kv('Компонентов', project.components.length) + kv('Связей', (project.links && project.links.length) || 0)) +
      section('Как пользоваться', '<div class="spec-empty" style="text-align:left;padding:2px 0">' +
        '• Компоненты добавляются из нижней панели на текущий лист.<br>' +
        '• Выберите блок и тяните за маркеры на краях/углах — размер изменится.<br>' +
        '• Нажмите на край блока, затем на край другого блока — связь автоматически привяжется к проводу из вкладки «Схема» и получит его цвет.<br>' +
        '• Провод можно перетаскивать мышью в сторону; двойной клик по нему выравнивает трассу обратно.<br>' +
        '• У границ компонентов цвет провода дублируется овальной меткой: R — красный, W — белый, B — чёрный, YB — жёлто-чёрный и т.д.<br>' +
        '• Кнопка «Автоподключение проводов» внизу справа добавит недостающие связи между компонентами листа; уже проложенные провода останутся на месте.<br>' +
        '• Наконечник с названием на GND (например, GND или GND-кузов) показывается обозначением массы.<br>' +
        '• Колёсико — масштаб, Пробел/СКМ — панорама, Esc — отмена, Delete — удалить.</div>');
  }
  function renderPrincipalBlockInspector(el, c) {
    var page = project, def = LIB[c.type] || { name: c.type };
    var links = (page.links || []).filter(function (l) { return l.a.c === c.id || l.b.c === c.id; });
    var root = principalRootForPage(page), src = null;
    (root.components || []).forEach(function (m) { if (m.id === c.fromId) src = m; });
    var rows = '';
    links.forEach(function (l) {
      var bind = principalLinkBinding(page, l);
      var ca = principalCompById(page, l.a.c), cb = principalCompById(page, l.b.c);
      var col = bind ? (bind.wire.color || '#c62828') : '#8b98a6';
      var otherC = l.a.c === c.id ? cb : ca;
      var myPin = bind ? (l.a.c === c.id ? bind.pinA : bind.pinB) : null;
      var otherPin = bind ? (l.a.c === c.id ? bind.pinB : bind.pinA) : null;
      rows += '<div class="p-insp-link" data-pselect-link="' + l.id + '"><span class="p-dot" style="background:' + esc(col) + '"></span><span>' +
        esc((myPin ? myPin.id : '?') + ' ↔ ' + ((otherC && otherC.ref) || '?') + ':' + (otherPin ? otherPin.id : '?')) + '</span></div>';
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
    var ca = principalCompById(page, link.a.c), cb = principalCompById(page, link.b.c);
    var aBreak = link.a.brk ? principalBreakById(page, link.a.brk) : null;
    var bBreak = link.b.brk ? principalBreakById(page, link.b.brk) : null;
    var bind = principalLinkBinding(page, link);
    var wires = (ca && cb) ? principalMainWiresBetween(page, ca, cb) : [];
    var wire = bind ? bind.wire : null;
    var aTxt = ca ? ((ca.ref || '') + ' · ' + (bind && bind.pinA ? bind.pinA.full : '?')) : (aBreak ? ('Переход «' + aBreak.code + '»') : '?');
    var bTxt = cb ? ((cb.ref || '') + ' · ' + (bind && bind.pinB ? bind.pinB.full : '?')) : (bBreak ? ('Переход «' + bBreak.code + '»') : '?');
    var rows = kv('От', esc(aTxt)) + kv('До', esc(bTxt));
    if (wire) {
      rows += kv('Провод', esc(wire.label || '—')) +
        kv('Цвет', esc(wire.colorName || wireBase(wire) || '')) +
        kv('Сечение', esc(gaugeLabel(wire.gauge)));
    } else {
      rows += '<div class="pin-note" style="margin-top:8px">Провод основной схемы не найден. Возможно, он удалён или изменён на вкладке «Схема».</div>';
    }
    var opts = '<option value="">В «Схеме» нет проводов между компонентами</option>';
    if (wires.length) {
      opts = wires.map(function (w) {
        var pA = '', pB = '';
        if (ca && cb && w.a && w.b) {
          if (w.a.c === ca.fromId && w.b.c === cb.fromId) { pA = w.a.p; pB = w.b.p; }
          else if (w.a.c === cb.fromId && w.b.c === ca.fromId) { pA = w.b.p; pB = w.a.p; }
        }
        var txt = (w.label || '—') + ' · ' + pA + ' → ' + pB + ' · ' + (w.colorName || wireBase(w) || '');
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
    var dl = $('#pInspDeleteLink');
    if (dl) dl.addEventListener('click', function () { state.sel = {}; state.sel[link.id] = true; principalDeleteSelection(); });
  }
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
      var arrowTxt = def.deutschInfo
        ? (vsf === 'front' ? 'Вид спереди (зеркально)' : 'Вид со стороны проводов')
        : (vsf === 'front' ? 'Вид спереди (зеркально): A — TE 2389578-1, B — TE 2389578-2' : 'Вид со стороны проводов: A — TE 2389578-1, B — TE 2389578-2');
      var faceInfo = def.deutschInfo
        ? deutschInfoHtml(def, vsf)
        : '<p style="margin:8px 0 6px;font-size:10.5px;color:var(--dim)">' + (vsf === 'front' ? 'Вид спереди — зеркально, как при взгляде на разъём со стороны ответной части (пинов).' : 'Вид сзади — со стороны проводов, как на чертеже TE C-2389578.') + '</p>' +
          '<p style="margin:0 0 6px;font-size:10.5px;color:var(--dim)"><b>Разъёмы A и B — TE AMP SUPERSEAL 1.0 Plug Housing 34 pos (SINGLE)</b>: <b>A — 2389578-1</b> (Coding 1, один вырез), <b>B — 2389578-2</b> (Coding 2, два выреза). Ряды 9 / 8 / 8 / 9 со сдвигом рядов 2–3 на полшага; нумерация 1–34 построчно, на виде сзади слева направо, на виде спереди — зеркально.</p>' +
          '<p style="margin:0;font-size:10.5px;color:var(--dim)">Красный — силовые 20/25 А · жёлтый — 8 А · маджента — PWM · серый — входы · зелёный — CAN · синий — 0V.</p>';
      connBlock = section('Разъём (вид фишки)',
        '<div class="pinout-box face-box"><svg viewBox="0 0 ' + (def.previewW || def.w) + ' ' + (def.previewH || def.h) + '" width="100%" preserveAspectRatio="xMidYMid meet">' + fs + '</svg></div>' +
        '<div class="view-arrow">' +
        '<svg viewBox="0 0 120 16" width="120" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M104 3l8 5-8 5"/><path d="M112 8H8M8 8l8-5M8 8l8 5" opacity=".55"/></svg>' +
        '<span>' + arrowTxt + '</span></div>' +
        faceInfo);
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
        field('Позиционное обозначение', '<input class="input" data-prop="ref" value="' + esc(c.ref || '') + '">') +
        field('Наименование', '<input class="input" data-prop="name" value="' + esc(c.name || '') + '">') +
        coordFields +
        (state.viewMode === '3d' ?
          '<p style="margin:6px 0 0;font-size:10.5px;color:var(--dim)">Y — высота над полом. Тяните компонент по полу, <b>Shift</b> + тяните — подъём.</p>' :
          '<div class="field"><label>Поворот</label><div class="seg">' +
          '<button data-act="rot" data-v="-1">−90°</button><button data-act="rot" data-v="1">+90°</button><button data-act="rot" data-v="0">' + (c.rot || 0) + '°</button></div></div>') +
        field('Примечание', '<textarea class="textarea" data-prop="notes">' + esc(c.notes || '') + '</textarea>')) +
      connBlock +
      groupsBlock +
      section('Контакты', '<p style="margin:0 0 6px;font-size:11px;color:var(--dim)">Клик по контакту на схеме — нарисовать провод. Нажмите на строку контакта, чтобы увидеть его особенности.</p>' + '<div class="pin-list">' + pins + '</div>') +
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
    if (id && id[0] === 'n') return 'Ветка';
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
    var segs = hSegments();
    for (var i = 0; i < segs.length; i++) if (segs[i].id === id) return i + 1;
    return 0;
  }
  function renderHarnessInspector(el) {
    var keys = Object.keys(state.sel);
    if (keys.length === 1) {
      var id = keys[0];
      if (id.indexOf('hs') === 0) { renderBundleInspector(el, id); return; }
      if (id[0] === 'n') { renderPointInspector(el, id); return; }
      if (compById(id)) { renderHarnessCompInspector(el, id); return; }
    }
    renderHarnessSettings(el);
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
    var st = bd.stats.map[id];
    if (!st) { renderHarnessSettings(el); return; }
    var item = bd.segMap[id];
    var rows = st.wires.map(function (w) {
      var info = bd.byWire[w.id];
      var e = item ? item.wireMap[w.id] : null;
      var kEff = (e && bd.enabled) ? e.factor : 1;
      var layerTxt = e ? ('слой ' + e.layer + (e.radius > 0 ? ' · R ' + fmtN(e.radius, 1) + ' мм' : ' · центр')) : '';
      return '<div class="braid-wire"><div class="braid-wire-h"><span class="pn">' + esc(w.label || '—') + '</span><span class="ps on">' + esc(wireName(w)) + '</span><span class="braid-wire-len">' + fmtN(info ? info.finalM : wireLengthM(w), 2) + ' м</span></div>' +
        '<div class="braid-wire-sub">' + gaugeLabel(w.gauge) + (layerTxt ? ' · ' + layerTxt : '') + ' · K ' + fmtN(kEff, 3) + '</div></div>';
    }).join('') || '<div class="spec-empty">Провода не назначены</div>';
    el.innerHTML =
      section('Жгут ' + bundleIndex(id),
        kv('От', nodeLabel(st.seg.a) + hNodeTapName(st.seg.a, hSegEffectiveTapOf(st.seg, st.seg.a))) +
        kv('До', nodeLabel(st.seg.b) + hNodeTapName(st.seg.b, hSegEffectiveTapOf(st.seg, st.seg.b))) +
        kv('Длина по оси', fmtN(st.length, 2) + ' м') +
        kv('Проводов', st.count) +
        kv('Слоёв', item && item.pack.layers.length ? item.pack.layers.length : '—') +
        kv('Ø пучка', item && item.pack.outerD ? fmtN(item.pack.outerD, 1) + ' мм' : '—') +
        kv('Плетение', bd.enabled ? ('шаг ' + fmtN(bd.pitch, 0) + ' мм/виток') : 'выключено') +
        kv('Сечение, мм²', fmtN(st.area, 1)) +
        kv('Труба', st.tube ? 'Ø' + st.tube + ' мм' : '—')) +
      section('Провода в жгуте', rows +
        '<button class="btn ghost wide" data-act="openBraid" style="margin-top:8px">Вид расчёта плетения</button>') +
      section('Действия', '<div class="row3">' + button('btn danger', 'delete', 'Удалить') + '</div>');
  }
  function renderPointInspector(el, id) {
    var n = null;
    project.harness.nodes.forEach(function (x) { if (x.id === id) n = x; });
    if (!n) { renderHarnessSettings(el); return; }
    var count = hSegments().filter(function (s) { return s.a === id || s.b === id; }).length;
    el.innerHTML =
      section('Точка ветвления', kv('X', Math.round(n.x)) + kv('Y', Math.round(n.y)) + kv('Жгутов', count)) +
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
      var faceInfoH = def.deutschInfo
        ? deutschInfoHtml(def, vsh)
        : '<p style="margin:8px 0 6px;font-size:10.5px;color:var(--dim)">' + (vsh === 'front' ? 'Вид спереди — зеркально, как при взгляде на разъём со стороны ответной части (пинов).' : 'Вид сзади — со стороны проводов, как на чертеже TE C-2389578.') + '</p>' +
          '<p style="margin:0 0 6px;font-size:10.5px;color:var(--dim)">A — TE 2389578-1 (Coding 1), B — TE 2389578-2 (Coding 2) — AMP SUPERSEAL 1.0 Plug Housing 34 pos: ряды 9 / 8 / 8 / 9 со сдвигом, нумерация 1–34 построчно.</p>';
      faceBlock = section('Разъём',
        '<div class="pinout-box face-box"><svg viewBox="0 0 ' + (def.previewW || def.w) + ' ' + (def.previewH || def.h) + '" width="100%" preserveAspectRatio="xMidYMid meet">' + fs + '</svg></div>' +
        faceInfoH +
        '<p style="margin:' + (def.deutschInfo ? '8px' : '0') + ' 0 0;font-size:10.5px;color:var(--dim)">Наведите на контакт — путь провода по жгуту подсветится его цветом.</p>');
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
    var totalLen = 0;
    hs.list.forEach(function (st) { totalLen += st.length; });
    el.innerHTML =
      section('Лист жгутов',
        kv('Узлов', project.components.length) +
        kv('Участков жгута', hs.list.length) +
        kv('Длина жгутов', fmtN(totalLen, 2) + ' м') +
        kv('Проводов в жгутах', hs.routed + ' из ' + project.wires.length)) +
      section('Концентричное плетение',
        '<label class="chk-row"><input type="checkbox" data-braid="enabled"' + (b.enabled ? ' checked' : '') + '><span><b>Пересчитывать длину проводов</b><i>по концентрическим слоям</i></span></label>' +
        '<label class="chk-row"><input type="checkbox" data-braid="show"' + (b.show ? ' checked' : '') + '><span><b>Показывать плетение на жгутах</b><i>цветные жилы на канве</i></span></label>' +
        '<label class="chk-row"><input type="checkbox" data-braid="alternate"' + (b.alternate ? ' checked' : '') + '><span><b>Чередовать направление слоёв</b><i>попеременно S/Z</i></span></label>' +
        field('Шаг плетения, мм/виток', '<input class="input" type="number" min="5" max="500" step="5" data-braid="pitch" value="' + b.pitch + '">') +
        '<div id="braidInsSummary" class="braid-summary">' + braidSummaryRowsHtml(bd) + '</div>' +
        '<button class="btn primary wide" data-act="openBraid" style="margin-top:8px">Вид расчёта плетения</button>' +
        '<div class="pal-hint">Шаг — длина одного полного оборота жилы вокруг оси жгута. Наружные слои длиннее внутренних.</div>') +
      section('Подложка',
        '<div class="row3">' +
        button('btn ghost', 'bgLoad', h.bg ? 'Заменить' : 'Загрузить') +
        button('btn ghost', 'bgFit', 'По размеру') +
        button('btn danger', 'bgRemove', 'Убрать') + '</div>' +
        (h.bg ? '<div class="field" style="margin-top:9px"><label>Прозрачность, %</label><input id="bgOpacity" class="input" type="range" data-prop="bgOpacity" min="10" max="90" value="' + Math.round((h.bgOpacity == null ? 0.5 : h.bgOpacity) * 100) + '"></div>' : '<div class="pal-hint">Фото или чертёж кузова, моторного отсека или пола — жгуты рисуются поверх.</div>')) +
      section('Параметры',
        '<div class="row2">' + field('Масштаб, мм/px', '<input class="input" data-prop="scale" type="number" step="0.5" min="0.1" value="' + (project.scale == null ? 5 : project.scale) + '">') +
        field('Запас, %', '<input class="input" data-prop="margin" type="number" step="5" min="0" value="' + (project.margin == null ? 15 : project.margin) + '">') + '</div>') +
      section('Действия', '<div class="row3">' + button('btn ghost', 'autoLayout', 'Авторасстановка') + '</div>') +
      section('Как собрать жгут', '<div class="spec-empty" style="text-align:left;padding:2px 0">' +
        '1. Расставьте узлы на подложке.<br>2. Инструмент <b>Жгут (W)</b>: клик по узлу A, затем по узлу B.<br>3. Для ветвления добавьте <b>точку (P)</b> и соедините её с узлами.<br>4. Провода из схемы пойдут по кратчайшему пути автоматически.<br>5. Узлы поворачиваются кратно <b>45°</b> (R / Shift+R или в свойствах). Когда жгут меняет направление, устройство разворачивается вслед за ним само.</div>');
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
      if (rr >= 8.5) out += '<text x="' + round1(x) + '" y="' + round1(y + 2.5) + '" text-anchor="middle" fill="#fff" stroke="#000" stroke-width="1.8" paint-order="stroke" font-size="7.2" font-weight="600" font-family="Corbel,Segoe UI,sans-serif">' + esc(shortName(lab, 4)) + '</text>';
    });
    out += '<text x="' + cx + '" y="' + round1(Math.min(H - 8, cy + rMax * sc + 22)) + '" text-anchor="middle" fill="#8ea0b6" font-size="8" font-family="Corbel,Segoe UI,sans-serif">Ø пучка ' + fmtN(pack.outerD, 1) + ' мм' + (st.tube ? ' · труба Ø' + st.tube + ' мм' : '') + '</text>';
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
    out += '<text x="' + cx + '" y="' + (cy + hw + 22) + '" fill="#8ea0b6" font-size="8" font-family="Corbel,Segoe UI,sans-serif">Вид сбоку · шаг ' + fmtN(cfg.pitch, 0) + ' мм/виток · ' + (cfg.alternate ? 'слои S/Z' : 'одно направление') + '</text>';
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
    if (!selId || !bd.segMap[selId]) {
      var first = bd.list.filter(function (x) { return x.st.wires.length; })[0] || bd.list[0];
      selId = first.st.id; state.braidSeg = selId;
    }
    var cur = bd.segMap[selId];
    var opts = bd.list.map(function (item) {
      return '<option value="' + esc(item.st.id) + '"' + (item.st.id === selId ? ' selected' : '') + '>Ж' + item.index + ' · ' + esc(nodeLabel(item.st.seg.a)) + ' → ' + esc(nodeLabel(item.st.seg.b)) + ' · ' + item.st.count + ' пров.</option>';
    }).join('');
    var segRows = bd.list.map(function (item) {
      var st = item.st;
      var maxK = 1;
      item.pack.layers.forEach(function (l) { if (l.factor > maxK) maxK = l.factor; });
      if (!bd.enabled) maxK = 1;
      return '<tr data-bm-seg="' + esc(st.id) + '" class="' + (st.id === selId ? 'sel' : '') + '">' +
        '<td>Ж' + item.index + '</td><td>' + esc(nodeLabel(st.seg.a)) + ' → ' + esc(nodeLabel(st.seg.b)) + '</td>' +
        '<td class="num">' + fmtN(st.length, 2) + '</td><td class="num">' + st.count + '</td>' +
        '<td class="num">' + (item.pack.layers.length || '—') + '</td><td class="num">' + (item.pack.outerD ? fmtN(item.pack.outerD, 1) : '—') + '</td>' +
        '<td class="num">' + fmtN(maxK, 3) + '</td><td class="num">' + (st.tube ? 'Ø' + st.tube : '—') + '</td></tr>';
    }).join('');
    h += '<div class="bm-split">' +
      '<div class="bm-left"><div class="bm-sec-head"><span>Участки жгута</span><select id="bmSegSel" class="input bm-seg-sel">' + opts + '</select></div>' +
      '<div class="bm-table-wrap"><table class="bm-table"><thead><tr><th>№</th><th>Участок</th><th class="num">Ось, м</th><th class="num">Пров.</th><th class="num">Слоёв</th><th class="num">Ø пучка</th><th class="num">K макс.</th><th class="num">Труба</th></tr></thead><tbody>' + segRows + '</tbody></table></div></div>' +
      '<div class="bm-visual"><div class="bm-sec-head"><span>Визуал жгута · Ж' + cur.index + '</span><span class="bm-visual-sub">' + esc(nodeLabel(cur.st.seg.a)) + ' → ' + esc(nodeLabel(cur.st.seg.b)) + '</span></div>' +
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
      if ((t.hasAttribute('data-prop') || t.hasAttribute('data-pin-name') || t.hasAttribute('data-braid')) && !t.dataset.session) { t.dataset.session = '1'; pushHistory(); }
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
      var b = e.target.closest('[data-act]');
      if (!b) return;
      var act = b.dataset.act;
      if (act.indexOf('align ') === 0) align(act.slice(6));
      else if (act === 'rot') rotateSelection(parseInt(b.dataset.v, 10) || 1);
      else if (act === 'rotcw') rotateSelection(1);
      else if (act === 'duplicate') duplicateSelection();
      else if (act === 'delete') deleteSelection();
      else if (act === 'center') centerOn(Object.keys(state.sel)[0]);
      else if (act === 'flipSide') {
        var kb = Object.keys(state.sel);
        var cflip = kb.length === 1 ? compById(kb[0]) : null;
        if (cflip && LIB[cflip.type].custom) {
          var curv = cflip.viewSide || LIB[cflip.type].view || 'front';
          cflip.viewSide = curv === 'front' ? 'back' : 'front';
          renderAll();
        } else if (cflip && LIB[cflip.type].face && !LIB[cflip.type].grid) {
          toggleFaceSide(cflip.id);
        }
      }
      else if (act === 'hshowPin') { var hp = compById(Object.keys(state.sel)[0]); if (hp) { hp.showPin = !hp.showPin; renderAll(); } }
      else if (act === 'hshowPhoto') { var hp2 = compById(Object.keys(state.sel)[0]); if (hp2) { hp2.showPhoto = !hp2.showPhoto; renderAll(); } }
      else if (act === 'hshowUnused') { var hp3 = compById(Object.keys(state.sel)[0]); if (hp3) { hp3.hideUnused = !hp3.hideUnused; renderAll(); } }
      else if (act === 'hrot') { rotateHarnessSelection(parseInt(b.dataset.v, 10) || 0); }
      else if (act === 'openBraid') { openBraidModal(); }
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
    var br = t.dataset && t.dataset.braid;
    if (br) { setBraidOption(br, t.type === 'checkbox' ? t.checked : t.value); return; }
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
      else if (p === 'scale' || p === 'margin' || p === 'minOrder') { rpP[p] = parseFloat(t.value) || 0; if (editingPrincipalPage()) syncPrincipalPageMeta(); }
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
    items.forEach(function (it) {
      html += '<div class="check-item" data-id="' + (it.tid || '') + '"><span class="ci ' + it.lvl + '"></span><div class="ct">' + it.msg + '</div></div>';
    });
    html += '</div>';
    el.innerHTML = html;
    el.querySelectorAll('.check-item[data-id]').forEach(function (row) {
      row.addEventListener('click', function () {
        var id = row.dataset.id; if (!id) return;
        state.sel = {}; state.sel[id] = true;
        centerOn(id);
        setRightTab('props');
        renderAll();
      });
    });
  }

  /* ===================== spec ===================== */
  function renderSpec() {
    var el = $('#inspector');
    var compCount = project.components.length, wireCount = project.wires.length;
    var sum = wireSummary();
    var byType = {};
    project.components.forEach(function (c) {
      (byType[c.type] = byType[c.type] || []).push(c);
    });
    var compRows = Object.keys(byType).map(function (t) {
      var list = byType[t];
      return '<tr><td>' + esc(LIB[t].name) + '</td><td>' + list.length + '</td><td>' + esc(list.map(function (c) { return c.ref; }).join(', ')) + '</td></tr>';
    }).join('');
    var buyRows = sum.groups.map(function (g) {
      return '<tr><td>' + gaugeLabel(g.gauge) + '</td><td><span class="legend-dot" style="' + dotStyle(g) + '"></span>' + esc(g.colorName) + '</td><td>' + g.count + '</td><td class="num">' + fmtN(g.meters, 2) + '</td><td class="num">' + fmtN(g.price, 1) + '</td><td class="num">' + fmtN(g.cost, 0) + '</td></tr>';
    }).join('');
    var wireRows = project.wires.map(function (w) {
      return '<tr><td>' + esc(w.label || '—') + '</td><td>' + esc(wireEndLabel(w.a)) + ' → ' + esc(wireEndLabel(w.b)) + '</td><td><span class="legend-dot" style="' + dotStyle(w) + '"></span>' + esc(wireName(w)) + '</td><td>' + gaugeLabel(w.gauge) + '</td><td class="num">' + fmtN(wireLengthM(w), 2) + '</td></tr>';
    }).join('') || '<tr><td colspan="5" class="spec-empty">нет проводов</td></tr>';

    var hs = harnessStats();
    var hTotal = 0;
    hs.list.forEach(function (st) { hTotal += st.length; });
    var bundleRows = hs.list.map(function (st, i) {
      return '<tr><td>Ж' + (i + 1) + '</td><td>' + esc(nodeLabel(st.seg.a)) + ' → ' + esc(nodeLabel(st.seg.b)) + '</td><td class="num">' + fmtN(st.length, 2) + '</td><td>' + st.count + '</td><td>' + (st.tube ? 'Ø' + st.tube : '—') + '</td></tr>';
    }).join('');
    var harnessSection = hs.list.length ? section('Жгуты',
      '<table class="spec-table"><tr><th>№</th><th>Участок</th><th class="num">м</th><th>Пров.</th><th>Труба</th></tr>' + bundleRows + '</table>' +
      '<div class="kv" style="margin-top:6px"><span class="k">Всего жгутов</span><span class="v">' + fmtN(hTotal, 2) + ' м</span></div>') : '';

    el.innerHTML =
      section('Сводка',
        '<div class="kv"><span class="k">Компонентов</span><span class="v">' + compCount + '</span></div>' +
        '<div class="kv"><span class="k">Проводов</span><span class="v">' + wireCount + '</span></div>' +
        '<div class="kv"><span class="k">Длина</span><span class="v">' + fmtN(sum.meters, 2) + ' м</span></div>' +
        '<div class="kv"><span class="k">Материал</span><span class="v">' + fmtN(sum.cost, 0) + ' ₽</span></div>' +
        '<div class="kv"><span class="k">С мин. заказом</span><span class="v">' + fmtN(sum.purchase, 0) + ' ₽</span></div>') +
      section('Закупка провода', sum.groups.length ?
        '<table class="spec-table"><tr><th>мм²</th><th>Цвет</th><th>Шт</th><th class="num">м</th><th class="num">₽/м</th><th class="num">₽</th></tr>' + buyRows + '</table>'
        : '<div class="spec-empty">Нет проводов</div>') +
      harnessSection +
      section('Компоненты', compCount ?
        '<table class="spec-table"><tr><th>Наименование</th><th>Кол-во</th><th>Позиции</th></tr>' + compRows + '</table>'
        : '<div class="spec-empty">Пусто</div>') +
      section('Перечень проводов',
        '<table class="spec-table"><tr><th>№</th><th>Цепь</th><th>Цвет</th><th>мм²</th><th class="num">м</th></tr>' + wireRows + '</table>') +
      '<div class="wire-note">ПВАМ: медь, ПВХ. Цены snabcable.ru от ' + WIRE_PRICE_DATE + ', с НДС; мин. заказ ' + (project.minOrder == null ? 5 : project.minOrder) + ' м.</div>' +
      '<button class="btn ghost wide" id="btnCsv" style="margin-top:10px">Экспорт CSV</button>';
    var bc = $('#btnCsv');
    if (bc) bc.addEventListener('click', exportCsv);
  }
  function exportCsv() {
    var rows = [];
    var sum = wireSummary();
    rows.push(['№', 'От', 'До', 'Сечение', 'Цвет', 'Марка', 'Длина, м', 'Цена, руб/м', 'Стоимость, руб']);
    project.wires.forEach(function (w) {
      var len = wireLengthM(w), price = wirePrice(w.gauge);
      rows.push([w.label || '', wireEndLabel(w.a), wireEndLabel(w.b), w.gauge, wireName(w), 'ПВАМ', len.toFixed(2), price.toFixed(2), (len * price).toFixed(2)]);
    });
    rows.push([]);
    rows.push(['Итого', '', '', '', '', '', sum.meters.toFixed(2), '', sum.cost.toFixed(2)]);
    rows.push(['С учётом мин. заказа', '', '', '', '', '', '', '', sum.purchase.toFixed(2)]);
    var csv = rows.map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(';'); }).join('\r\n');
    saveFile(projName() + '_спецификация.csv', '\uFEFF' + csv, 2);
  }

  /* ===================== tabs ===================== */
  document.querySelectorAll('.side-tab').forEach(function (tb) {
    tb.addEventListener('click', function () {
      var group = tb.parentElement;
      group.querySelectorAll('.side-tab').forEach(function (x) { x.classList.remove('active'); });
      tb.classList.add('active');
      if (tb.dataset.tab === 'mods') renderModules();
      if (tb.dataset.tab === 'wires') renderWireLib();
      if (tb.dataset.tab === 'devices') renderDevices();
      if (tb.dataset.tab === 'lib') { $('#search').value = ''; renderPalette(); }
      var sr = document.querySelector('.search-row');
      if (sr) sr.style.display = (tb.dataset.tab === 'lib' || tb.dataset.tab === 'wires') ? 'flex' : 'none';
      if (tb.closest('.side.right')) { state.rightTab = tb.dataset.tab; renderInspector(); }
    });
  });
  function setRightTab(t) {
    state.rightTab = t;
    document.querySelectorAll('.side.right .side-tab').forEach(function (x) { x.classList.toggle('active', x.dataset.tab === t); });
  }
  function openRightPanel(tab) {
    if (tab) setRightTab(tab);
    document.body.classList.add('right-open');
    renderInspector();
  }
  function closeRightPanel() {
    if (document.body.classList.contains('right-open')) document.body.classList.remove('right-open');
  }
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
    if ((el = document.getElementById('stAutosave'))) el.checked = appSettings.autosave !== false;
    var b = baseNameOf(state.wireColor) || appSettings.wireColor;
    var s = state.wireColor2 ? (baseNameOf(state.wireColor2) || '') : '';
    if ((el = document.getElementById('stWireGauge'))) el.value = String(state.wireGauge);
    if ((el = document.getElementById('stWireColor'))) el.value = b;
    if ((el = document.getElementById('stWireStripe'))) el.value = s;
    var rb = document.getElementById('stReset');
    if (rb) { delete rb.dataset.armed; rb.textContent = 'Сбросить настройки'; }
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
    appSettings.autosave = DEFAULT_SETTINGS.autosave;
    appSettings.wireGauge = DEFAULT_SETTINGS.wireGauge;
    appSettings.wireColor = DEFAULT_SETTINGS.wireColor;
    appSettings.wireStripe = '';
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
      s += '<text x="' + round1(c.x + 8) + '" y="' + round1(c.y + fsRef * 1.25) + '" fill="#e8eff7" font-family="Corbel,Segoe UI,Arial,sans-serif" font-size="' + fsRef + '" font-weight="700">' + esc(c.ref || '') + '</text>';
      if (c.name) s += '<text x="' + round1(c.x + 8) + '" y="' + round1(c.y + fsRef * 2.3) + '" fill="#93a6ba" font-family="Corbel,Segoe UI,Arial,sans-serif" font-size="' + fsName + '">' + esc(String(c.name).slice(0, 18)) + '</text>';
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
    PX + '.s-text{fill:#1a1f26;font-size:9px;font-family:Corbel,Segoe UI,sans-serif;font-weight:600}' +
    PX + '.s-text-sm{fill:#3a444d;font-size:7.5px;font-family:Corbel,Segoe UI,sans-serif}' +
    PX + '.s-hint{font-size:9px;fill:#5d6a74}' +
    PX + '.pin-dot{fill:#ffffff;stroke:#b34700;stroke-width:1.4}' +
    PX + '.pin-lbl{fill:#3a444d;font-size:7.5px;font-family:Corbel,Segoe UI,sans-serif}' +
    PX + '.panel-bg{fill:#ffffff;stroke:#1a1f26;stroke-width:1.2}' +
    PX + '.panel-sep{stroke:#b9c4cf}' +
    PX + '.panel-ref{fill:#11161c;font-size:11px;font-weight:700;font-family:Corbel,Segoe UI,sans-serif}' +
    PX + '.panel-name{fill:#4a5560;font-size:8.5px;font-family:Corbel,Segoe UI,sans-serif}' +
    PX + '.panel-num{fill:#4a5560;font-size:8px;font-family:Corbel,Segoe UI,sans-serif}' +
    PX + '.panel-pinname{fill:#1a1f26;font-size:8.5px;font-family:Corbel,Segoe UI,sans-serif}' +
    PX + '.panel-leader{stroke:#9aa5b0}' +
    PX + '.c-name{fill:#11161c;font-size:10.5px;font-family:Corbel,Segoe UI,sans-serif;font-weight:600}' +
    PX + '.c-name-bg{fill:#ffffff}' +
    PX + '.c-ref{fill:#4a5560;font-size:9px;font-family:Corbel,Segoe UI,sans-serif}' +
    PX + '.wire .hit{stroke:none;fill:none}' +
    PX + '.wire .halo{stroke:none;fill:none}' +
    PX + '.wire .line{fill:none;stroke-linecap:round;stroke-linejoin:round}' +
    PX + '.wire .line2{fill:none;stroke-linecap:butt}' +
    PX + '.wire .wlabel-bg{fill:#ffffff;stroke:#9aa5b0}' +
    PX + '.wire .wlabel{fill:#11161c;font-size:8.5px;font-family:Corbel,Segoe UI,sans-serif}';

  function buildPrintSVG() {
    var bb = contentBBox();
    if (!bb) { bb = { x: 0, y: 0, w: 600, h: 400 }; }
    var pad = 44;
    var x0 = Math.floor(bb.x - pad), y0 = Math.floor(bb.y - pad);
    var W = Math.max(300, Math.ceil(bb.w + pad * 2)), H = Math.max(200, Math.ceil(bb.h + pad * 2));
    var wires = project.wires.map(function (w) { return wireSVG(w, true); }).join('');
    var comps = project.components.map(function (c) { return compSVG(c, true); }).join('');
    var printRoot = canonicalProject();
    var printTitle = (printRoot.title || '') + (editingPrincipalPage() ? ' — ' + (project.name || project.title || '') : '');
    var titleEl = '<text x="' + (bb.x + pad) + '" y="' + (bb.y - 18) + '" style="font-family:Corbel,Segoe UI,sans-serif;font-size:13px;font-weight:700;fill:#1a1f26">' + esc(printTitle) + (printRoot.car ? ' — ' + esc(printRoot.car) : '') + '</text>';
    var metaEl = '<text x="' + (bb.x + bb.w + pad - 8) + '" y="' + (bb.y - 18) + '" text-anchor="end" style="font-family:Corbel,Segoe UI,sans-serif;font-size:10px;fill:#4a5560">' + new Date().toLocaleDateString() + (printRoot.author ? ' · ' + esc(printRoot.author) : '') + '</text>';

    var sum = wireSummary();
    var lines = sum.groups.map(function (g) {
      return 'ПВАМ ' + gaugeLabel(g.gauge) + ' · ' + g.colorName + ' — ' + g.count + ' шт · ' + fmtN(g.meters, 1) + ' м · ' + fmtN(g.cost, 0) + ' ₽';
    });
    var extraH = lines.length ? 34 + lines.length * 13 : 0;
    var H2 = H + extraH;
    var summaryEl = '';
    if (lines.length) {
      var sy = bb.y + bb.h + 46;
      summaryEl += '<text x="' + (bb.x + pad) + '" y="' + sy + '" style="font-family:Corbel,Segoe UI,sans-serif;font-size:11px;font-weight:700;fill:#1a1f26">Материалы проводки</text>';
      lines.forEach(function (l, i) {
        summaryEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 15 + i * 13) + '" style="font-family:Corbel,Segoe UI,sans-serif;font-size:9px;fill:#2a3138">' + esc(l) + '</text>';
      });
      summaryEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 17 + lines.length * 13) + '" style="font-family:Corbel,Segoe UI,sans-serif;font-size:9.5px;font-weight:700;fill:#1a1f26">Итого: ' + fmtN(sum.meters, 1) + ' м · ' + fmtN(sum.cost, 0) + ' ₽' + (sum.purchase > sum.cost + 0.5 ? ' (с мин. заказом ' + fmtN(sum.purchase, 0) + ' ₽)' : '') + '</text>';
      summaryEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 31 + lines.length * 13) + '" style="font-family:Corbel,Segoe UI,sans-serif;font-size:8px;fill:#5a6570">ПВАМ, медь, ПВХ · цены snabcable.ru на ' + WIRE_PRICE_DATE + ' · запас ' + (project.margin == null ? 15 : project.margin) + '% · масштаб ' + (project.scale == null ? 5 : project.scale) + ' мм/px</text>';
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
    var sheet = principalSheetSvg(page, true) + principalPinoutZoneSvg(page, true);
    var links = (page.links || []).map(function (l) { return principalLinkSvg(page, l, true); }).join('');
    var blocks = (page.components || []).map(function (c) { return principalBlockSvg(page, c, true); }).join('');
    return '<svg class="print-svg a4-print" xmlns="http://www.w3.org/2000/svg" width="' + P_SHEET_W + '" height="' + P_SHEET_H + '" viewBox="0 0 ' + P_SHEET_W + ' ' + P_SHEET_H + '">' +
      '<style>' + PRINT_CSS + '.p-link-hit,.p-edge-zone,.p-handles{display:none}</style>' +
      sheet + links + principalBreaksSvg(page, true) + blocks + '</svg>';
  }
  var HARNESS_PRINT_CSS =
    '.h-print .h-node rect{fill:#ffffff;stroke:#1a1f26;stroke-width:1.2}' +
    '.h-print .h-ref{fill:#11161c;font-size:11px;font-weight:700;font-family:Corbel,Segoe UI,sans-serif}' +
    '.h-print .h-name{fill:#4a5560;font-size:8.5px;font-family:Corbel,Segoe UI,sans-serif}' +
    '.h-print .h-seg{stroke:#1a1f26;stroke-linecap:round;fill:none}' +
    '.h-print .h-braid-bg{fill:#ffffff;stroke:#1a1f26;stroke-width:1.1}' +
    '.h-print .h-braid-outline{stroke:#66717c;stroke-width:.7}' +
    '.h-print .h-point circle.core{fill:#ffffff;stroke:#b34700;stroke-width:2}' +
    '.h-print .h-point circle.dot{fill:#b34700}' +
    '.h-print .h-badge rect{fill:#ffffff;stroke:#9aa5b0}' +
    '.h-print .h-badge text{fill:#11161c;font-size:8.5px;font-family:Corbel,Segoe UI,sans-serif}' +
    '.h-print .h-conn-ab{fill:#3a444d;font-size:7.4px;font-family:Corbel,Segoe UI,sans-serif}' +
    '.h-print .h-conn-title{fill:#11161c;font-size:10px;font-weight:600;font-family:Corbel,Segoe UI,sans-serif}' +
    '.h-print .h-node-hit{display:none}' +
    '.h-print .h-conn-stub{stroke:#9aa5b0;stroke-opacity:.85}' +
    '.h-print .h-conn-dot{fill:#9aa5b0}';

  function buildHarnessSVG() {
    var bb = harnessBBox();
    if (!bb) bb = { x: 0, y: 0, w: 900, h: 600 };
    var pad = 44;
    var x0 = Math.floor(bb.x - pad), y0 = Math.floor(bb.y - pad);
    var W = Math.max(320, Math.ceil(bb.w + pad * 2)), H = Math.max(220, Math.ceil(bb.h + pad * 2));
    var h = ensureHarness();
    var bg = '';
    if (h.bg && h.showBg !== false) {
      bg = '<image href="' + h.bg + '" x="' + h.bgX + '" y="' + h.bgY + '" width="' + h.bgW + '" height="' + h.bgH + '" opacity="0.35" preserveAspectRatio="none"/>';
    }
    var stats = harnessStats();
    var bdPrint = harnessBraidData();
    var segs = stats.list.map(function (st) { return hSegSVG(st, true, bdPrint); }).join('');
    var nodes = hNodes().map(function (n) { return hNodeSVG(n, true); }).join('');
    var titleEl = '<text x="' + (bb.x + pad) + '" y="' + (bb.y - 18) + '" style="font-family:Corbel,Segoe UI,sans-serif;font-size:13px;font-weight:700;fill:#1a1f26">' + esc(project.title || '') + ' — жгуты' + (project.car ? ' · ' + esc(project.car) : '') + '</text>';
    var metaEl = '<text x="' + (bb.x + bb.w + pad - 8) + '" y="' + (bb.y - 18) + '" text-anchor="end" style="font-family:Corbel,Segoe UI,sans-serif;font-size:10px;fill:#4a5560">' + new Date().toLocaleDateString() + (project.author ? ' · ' + esc(project.author) : '') + '</text>';

    var rows = stats.list.map(function (st, i) {
      return 'Ж' + (i + 1) + ' · ' + nodeLabel(st.seg.a) + hNodeTapName(st.seg.a, hSegEffectiveTapOf(st.seg, st.seg.a)) + ' → ' + nodeLabel(st.seg.b) + hNodeTapName(st.seg.b, hSegEffectiveTapOf(st.seg, st.seg.b)) + ' — ' + fmtN(st.length, 2) + ' м · ' + st.count + ' пров. · ' + (st.tube ? 'Ø' + st.tube + ' мм' : '—');
    });
    var total = 0;
    stats.list.forEach(function (st) { total += st.length; });
    var extraH = rows.length ? 34 + (rows.length + 2) * 13 : 0;
    var H2 = H + extraH;
    var tableEl = '';
    if (rows.length) {
      var sy = bb.y + bb.h + 46;
      tableEl += '<text x="' + (bb.x + pad) + '" y="' + sy + '" style="font-family:Corbel,Segoe UI,sans-serif;font-size:11px;font-weight:700;fill:#1a1f26">Жгуты</text>';
      rows.forEach(function (l, i) {
        tableEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 15 + i * 13) + '" style="font-family:Corbel,Segoe UI,sans-serif;font-size:9px;fill:#2a3138">' + esc(l) + '</text>';
      });
      tableEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 17 + rows.length * 13) + '" style="font-family:Corbel,Segoe UI,sans-serif;font-size:9.5px;font-weight:700;fill:#1a1f26">Итого жгутов: ' + fmtN(total, 2) + ' м · узлов ' + project.components.length + '</text>';
      tableEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 31 + rows.length * 13) + '" style="font-family:Corbel,Segoe UI,sans-serif;font-size:8px;fill:#5a6570">Масштаб ' + (project.scale == null ? 5 : project.scale) + ' мм/px · запас на провод ' + (project.margin == null ? 15 : project.margin) + '%' + (bdPrint.enabled ? ' · концентричное плетение, шаг ' + fmtN(bdPrint.pitch, 0) + ' мм/виток' : '') + '</text>';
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
  function exportPng() {
    if (!project.components.length) { toast('Схема пуста', 'err'); return; }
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
    if (!project.components.length) { toast('Схема пуста', 'err'); return; }
    if (!HOST.available) { printDoc(); return; }
    var sheet = $('#printSheet');
    sheet.innerHTML = buildCurrentSVG();
    HOST.call('pdf', { name: currentExportName('.pdf') }).then(function (p) {
      if (p) toast('PDF: ' + basename(p), 'ok');
    }).catch(function (e) { if (e.message !== 'Отменено') toast(e.message, 'err'); });
  }
  function printDoc() {
    if (!project.components.length) { toast('Схема пуста', 'err'); return; }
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
  function setViewMode(m) {
    if (state.viewMode === m) return;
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
      document.body.classList.add('left-open');
      syncPrincipalPageMeta();
    }
    if (m === 'harness') document.body.classList.add('left-open');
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
  }
  $('#btnNew').addEventListener('click', function () { openProjectsModal(true); });
  $('#btnOpen').addEventListener('click', function () { openProjectsModal(false); });
  $('#btnSave').addEventListener('click', function () { saveProject(); });
  $('#btnUndo').addEventListener('click', undo);
  $('#btnRedo').addEventListener('click', redo);
  $('#btnZoomIn').addEventListener('click', function () { zoomBy(1.2); });
  $('#btnZoomOut').addEventListener('click', function () { zoomBy(0.83); });
  $('#btnFit').addEventListener('click', fitView);
  $('#zoomVal').addEventListener('click', function () { state.zoom = 1; state.pan = { x: 80, y: 80 }; refreshTransform(); renderStatus(); });
  $('#btnPng').addEventListener('click', exportPng);
  $('#btnPdf').addEventListener('click', exportPdf);
  $('#btnPrint').addEventListener('click', printDoc);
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
  $('#btnLeftToggle').addEventListener('click', function () { document.body.classList.toggle('left-open'); });
  $('#btnChecksTop').addEventListener('click', function () {
    openRightPanel('checks');
  });
  $('#btnSpecTop').addEventListener('click', function () {
    openRightPanel('spec');
  });
  $('#btnBlank').addEventListener('click', function () {
    state.sel = {}; setTool('select'); state.blankHidden = true;
    document.body.classList.add('left-open');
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
  function closeCompMenu() {
    var m = document.getElementById('compMenu');
    if (m) m.hidden = true;
    ctxComp = null;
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
      var hnEl = e.target.closest ? e.target.closest('[data-hnode]') : null;
      var hnId = hnEl ? hnEl.getAttribute('data-hnode') : null;
      var hsegEl = e.target.closest ? e.target.closest('[data-hseg]') : null;
      if (hnId && hnId[0] !== 'n' && compById(hnId)) {
        e.preventDefault();
        openHPinout(hnId);
      } else if (hsegEl || hnId) {
        e.preventDefault();
        closeHPinout();
        state.sel = {};
        if (hsegEl) state.sel[hsegEl.getAttribute('data-hseg')] = true;
        else state.sel[hnId] = true;
        renderHarness();
        openRightPanel('props');
      } else {
        closeHPinout();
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
        state.sel = {};
        state.sel[pcl.getAttribute('data-plink')] = true;
        renderPrincipal();
        openRightPanel('props');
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
        selWireIds = [wid];
      }
      var swatches = WIRE_COLORS_MAIN.map(function (c) {
        var hex = c.c1 || WIRE_BASE[c.name];
        return '<button class="swatch" data-color="' + hex + '" title="' + esc(c.name) + '" style="background:' + hex + '"></button>';
      }).join('');
      var stripeSwatches = '<button class="swatch swatch-none" data-stripe-color="" title="Без полосы">—</button>' + WIRE_COLORS_MAIN.map(function (c) {
        var hex = c.c1 || WIRE_BASE[c.name];
        return '<button class="swatch" data-stripe-color="' + hex + '" title="' + esc(c.name) + '" style="background:' + hex + '"></button>';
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
      var m = document.getElementById('compMenu');
      m.innerHTML = '<div class="ctx-title">Цвет провода</div><div class="ctx-swatches">' + swatches + '</div>' +
        '<div class="ctx-title">Цвет полосы</div><div class="ctx-swatches">' + stripeSwatches + '</div>' +
        '<div class="ctx-title">Сечение</div><div class="ctx-gauges">' + gaugeBtns + '</div>' +
        pairBlock +
        '<div class="ctx-title">Провод</div><button data-cm-wire="props">Свойства провода</button>';
      m.style.left = e.clientX + 'px';
      m.style.top = e.clientY + 'px';
      m.hidden = false;
      return;
    }
    var g = e.target.closest('[data-comp]');
    if (!g) {
      closeCompMenu();
      if (state.viewMode === 'schem' || state.viewMode === 'principal') { e.preventDefault(); openQuickAddFromClient(e.clientX, e.clientY); }
      return;
    }
    e.preventDefault();
    var c = compById(g.getAttribute('data-comp'));
    if (!c) return;
    ctxComp = c;
    var def = LIB[c.type];
    var items = [];
    if (def.face || def.grid || def.custom) items.push(['pin', c.showPin ? 'Скрыть распиновку' : 'Показать распиновку']);
    if (def.face || def.grid || def.custom) items.push(['unused', c.hideUnused ? 'Показать не задействованные пины' : 'Скрыть не задействованные пины']);
    if (c.photo || def.photo) items.push(['photo', c.showPhoto ? 'Скрыть фото' : 'Показать фото']);
    items.push(['addphoto', 'Загрузить фото…']);
    items.push(['names', 'Названия пинов…']);
    items.push(['props', 'Свойства']);
    var m = document.getElementById('compMenu');
    m.innerHTML = items.map(function (it) { return '<button data-cm="' + it[0] + '">' + it[1] + '</button>'; }).join('');
    m.style.left = e.clientX + 'px';
    m.style.top = e.clientY + 'px';
    m.hidden = false;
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
      closeCompMenu();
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
      closeCompMenu();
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
      closeCompMenu();
      return;
    }
    var cmw = e.target.closest ? e.target.closest('[data-cm-wire]') : null;
    if (cmw) {
      var cact = cmw.getAttribute('data-cm-wire');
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
    else if (act === 'names' || act === 'props') {
      state.sel = {};
      state.sel[c.id] = true;
      setRightTab('props');
      document.body.classList.add('right-open');
      renderAll();
    }
    closeCompMenu();
  });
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
    var stModal = document.getElementById('settingsModal');
    if (stModal && !stModal.hidden) {
      if (e.key === 'Escape') { closeSettingsModal(); e.preventDefault(); }
      return;
    }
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
    if (mod && letter === 'z') { if (e.shiftKey) redo(); else undo(); e.preventDefault(); return; }
    if (mod && letter === 'y') { redo(); e.preventDefault(); return; }
    if (mod && letter === 's') { saveProject(); e.preventDefault(); return; }
    if (mod && letter === 'o') { openProjectsModal(false); e.preventDefault(); return; }
    if (mod && letter === 'n') { $('#btnNew').click(); e.preventDefault(); return; }
    if (mod && letter === 'p') { printDoc(); e.preventDefault(); return; }
    if (mod && letter === 'd') { duplicateSelection(); e.preventDefault(); return; }
    if (mod && letter === 'a') { state.sel = {}; project.components.forEach(function (c) { state.sel[c.id] = true; }); renderCanvas(); renderInspector(); e.preventDefault(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { deleteSelection(); e.preventDefault(); return; }
    if (e.key === 'Escape') {
      if (state.hPinoutId) { closeHPinout(); return; }
      if (state.viewMode === 'principal' && state.principalDraft) {
        state.principalDraft = null;
        state.principalHoverEdge = null;
        state.principalBreakHover = null;
        renderPrincipal();
        renderInspector();
        return;
      }
      if (state.principalBendDraft) { cancelPrincipalBendDraft(); renderInspector(); return; }
      if (state.bendDraft) { cancelBendDraft(); }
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

  /* ===================== init ===================== */
  window.SW = {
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
    settings: function () { return appSettings; }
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
    bindInspectorEvents();
    loadCustomTypes();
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
    window.addEventListener('resize', function () { renderStatus(); });
  }
  init();
})();
