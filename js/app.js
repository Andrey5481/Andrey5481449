/* SportWire Studio — редактор схем электропроводок */

(function () {
  'use strict';

  var SVGNS = 'http://www.w3.org/2000/svg';
  var KEY = 'sportwire.autosave.v1';
  var PROJECTS_KEY = 'sportwire.projects.v1';
  var CUR_ID_KEY = 'sportwire.currentProjectId.v1';
  var GRID = 10;

  function $(s) { return document.querySelector(s); }
  function esc(t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function snap(v) { return Math.round(v / GRID) * GRID; }
  function uid(p) { var r = Math.random().toString(36).slice(2, 8); return (p || 'c') + r + (Date.now() % 10000).toString(36); }
  function round1(n) { return Math.round(n * 10) / 10; }

  /* ===================== state ===================== */
  var project = newProject();
  var currentProjectId = null;
  var projectDirty = false;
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
    wireColor: '#c62828',
    wireColor2: null,
    wireColorName: 'красный',
    wireGauge: 1.5,
    drag: null,
    hover: null,
    snapshotMode: true,
    rightTab: 'props'
  };

  function newProject() {
    return {
      v: 1,
      title: 'Новый проект',
      car: '',
      author: '',
      date: new Date().toISOString().slice(0, 10),
      notes: '',
      snap: true,
      scale: 5,
      margin: 15,
      minOrder: 5,
      harness: { bg: null, bgX: 0, bgY: 0, bgW: 1200, bgH: 800, bgOpacity: 0.5, showBg: true, nodes: [], segments: [], pos: {} },
      components: [],
      wires: [],
      view: null
    };
  }
  function projName() {
    var t = (project.title || 'schema').trim();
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
    var stub = 22, off = w.offset || 0;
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
      pts.push(a2, { x: midX, y: a2.y }, { x: midX, y: b2.y }, b2, { x: pb.x, y: pb.y });
    } else if (!hA && !hB) {
      var midY = (a2.y + b2.y) / 2 + off;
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
  function addWireBendAt(w, wpt) {
    var raw = routePoints(w);
    if (!raw.length) return false;
    var near = nearestOnPolyline(raw, wpt);
    if (!near) return false;
    var bends = wireBends(w);
    var idx;
    if (!bends.length) idx = 0;
    else idx = near.seg <= 1 ? 0 : Math.min(bends.length, near.seg - 1);
    pushHistory();
    if (!Array.isArray(w.bends)) { w.bends = []; if (bends.length) w.bends.push({ x: bends[0].x, y: bends[0].y }); delete w.bend; }
    w.bends.splice(idx, 0, { x: Math.round(near.pt.x * 10) / 10, y: Math.round(near.pt.y * 10) / 10 });
    state.lastBendAdd = Date.now();
    return true;
  }
  function routeFree(a, da, cursor) {
    var stub = 26;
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
    var hp = harnessWirePath(w);
    if (hp) return hp.len * scale / 1000 * (1 + margin / 100);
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
      var cols = 4, x0 = 120, y0 = 140, dx = 250, dy = 170;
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
        if (n.id === id) return { id: id, type: 'point', x: n.x, y: n.y };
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
    project.harness.nodes.forEach(function (n) { out.push({ id: n.id, type: 'point', x: n.x, y: n.y }); });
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
      var a = hNodeAnchor(hNodeById(s.a)), b = hNodeAnchor(hNodeById(s.b));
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
        var sec = wireSection(w.gauge);
        var d = sec ? sec.d : 2;
        area += Math.PI * Math.pow(d / 2, 2);
      });
      st.area = area;
      st.tube = area > 0 ? tubeFor(area) : 0;
    });
    return { map: map, list: list, routed: routed };
  }
  function harnessWirePath(w) { return hPath(w.a.c, w.b.c); }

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
      s += '<text x="' + x + '" y="' + (y + cell * 0.1) + '" text-anchor="middle" fill="#e6eef7" font-family="Segoe UI,sans-serif" font-size="' + Math.round(cell * 0.3) + '">' + esc(pins[i].id) + '</text>';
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
    var h = 30 + n * 16 + 8;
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
    s += '<rect x="' + (cx - 77) + '" y="67" width="154" height="109" rx="14" fill="' + (inPrint ? 'none' : 'rgba(9,14,20,.55)') + '" stroke="' + line + '" stroke-width="1.4"/>';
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
  function faceIllo(c, def, inPrint) {
    if (def.series) return deutschFaceIllo(c, def, inPrint);
    var ink = inPrint ? '#1a2026' : '#dbe4ee';
    var front = c.viewSide === 'front';
    var g = '<g>';
    g += superSealHousingSvg(120, 1, inPrint);
    g += '<text x="120" y="231" text-anchor="middle" fill="' + ink + '" font-size="9.5" font-weight="600" font-family="Segoe UI,sans-serif">A · TE 2389578-1</text>';
    g += superSealHousingSvg(351, 2, inPrint);
    g += '<text x="351" y="231" text-anchor="middle" fill="' + ink + '" font-size="9.5" font-weight="600" font-family="Segoe UI,sans-serif">B · TE 2389578-2</text>';
    def.pins.forEach(function (p) {
      var cx = p.id.charAt(0) === 'A' ? 120 : 351;
      var px = front ? 2 * cx - p.x : p.x;
      var nm = (c.pinNames && c.pinNames[p.id]) || p.name || '';
      g += '<circle class="face-cavity" data-fpin="' + c.id + ':' + p.id + '" cx="' + px + '" cy="' + p.y + '" r="7" fill="#0b1118" stroke="' + (p.color || '#5a6673') + '" stroke-width="2.2"><title>' + esc(p.id + (nm ? ' — ' + nm : '')) + '</title></circle>';
      g += '<text x="' + px + '" y="' + (p.y + 2.2) + '" text-anchor="middle" fill="' + ink + '" font-size="6.4" font-family="Segoe UI,sans-serif" pointer-events="none">' + esc(p.label) + '</text>';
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
  /* Иллюстрация корпуса DEUTSCH DT / DTM / DTP в поле 472×238 (как у PDM30). */
  function deutschFaceIllo(c, def, inPrint) {
    var h = def.housing || {};
    var ink = inPrint ? '#1a2026' : '#dbe4ee';
    var line = inPrint ? '#6f7c89' : '#48545f';
    var dim = inPrint ? '#4a5560' : '#8ea0b6';
    var fill = inPrint ? 'none' : 'rgba(10,15,22,.45)';
    var front = c.viewSide === 'front';
    var cx = h.cx || 236, top = h.top || 60, bw = h.bodyW || 110, bh = h.bodyH || 100;
    var rx = h.rx || 18, lw = h.latchW || 50, cr = h.cavR || 7;
    var accent = h.accent || '#d7dde5';
    var g = '<g>';
    g += '<rect x="' + (cx - lw / 2) + '" y="' + (top - 22) + '" width="' + lw + '" height="22" rx="6" fill="' + fill + '" stroke="' + line + '" stroke-width="1.5"/>';
    g += '<rect x="' + (cx - 12) + '" y="' + (top - 30) + '" width="24" height="10" rx="3" fill="none" stroke="' + line + '" stroke-width="1.4"/>';
    g += '<line x1="' + (cx - 9) + '" y1="' + (top - 14) + '" x2="' + (cx + 9) + '" y2="' + (top - 14) + '" stroke="' + dim + '" stroke-width="1.2"/>';
    g += '<rect x="' + (cx - bw / 2 - 6) + '" y="' + round1(top + bh * 0.34) + '" width="6" height="22" rx="2" fill="none" stroke="' + line + '" stroke-width="1.3"/>';
    g += '<rect x="' + (cx + bw / 2) + '" y="' + round1(top + bh * 0.34) + '" width="6" height="22" rx="2" fill="none" stroke="' + line + '" stroke-width="1.3"/>';
    g += '<rect x="' + (cx - bw / 2) + '" y="' + top + '" width="' + bw + '" height="' + bh + '" rx="' + rx + '" fill="' + fill + '" stroke="' + line + '" stroke-width="1.7"/>';
    g += '<rect x="' + (cx - bw / 2 + 8) + '" y="' + (top + 8) + '" width="' + (bw - 16) + '" height="' + (bh - 16) + '" rx="' + Math.max(8, rx - 7) + '" fill="none" stroke="' + dim + '" stroke-width="1"/>';
    g += '<text x="' + cx + '" y="' + (top + 18) + '" text-anchor="middle" fill="' + dim + '" font-size="8" font-weight="600" letter-spacing="1.1" font-family="Segoe UI,sans-serif">DEUTSCH ' + esc(def.series) + '</text>';
    g += '<rect x="' + (cx - 8) + '" y="' + (top + bh - 15) + '" width="16" height="5" rx="2" fill="none" stroke="' + dim + '" stroke-width="1"/>';
    def.pins.forEach(function (p) {
      var px = front ? 2 * cx - p.x : p.x;
      var nm = (c.pinNames && c.pinNames[p.id]) || p.name || '';
      g += '<circle class="face-cavity" data-fpin="' + c.id + ':' + p.id + '" cx="' + px + '" cy="' + p.y + '" r="' + cr + '" fill="' + (inPrint ? '#ffffff' : '#0b1118') + '" stroke="' + (inPrint ? '#1a2026' : accent) + '" stroke-width="2.1"><title>' + esc(p.id + (nm ? ' — ' + nm : '')) + '</title></circle>';
      g += '<text x="' + px + '" y="' + (p.y + 2.4) + '" text-anchor="middle" fill="' + ink + '" font-size="' + (cr > 7.8 ? '7.4' : '6.6') + '" font-weight="600" font-family="Segoe UI,sans-serif" pointer-events="none">' + esc(p.id) + '</text>';
    });
    var bottom = top + bh;
    g += '<text x="' + cx + '" y="' + Math.min(228, bottom + 13) + '" text-anchor="middle" fill="' + ink + '" font-size="9" font-weight="600" font-family="Segoe UI,sans-serif">' + esc(h.partLine || '') + '</text>';
    if (bottom + 24 <= 236) {
      g += '<text x="' + cx + '" y="' + (bottom + 24) + '" text-anchor="middle" fill="' + dim + '" font-size="8" font-family="Segoe UI,sans-serif">' + esc(h.contactLine || '') + '</text>';
    }
    g += '</g>';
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
      g += '<text x="0" y="0" transform="translate(0,' + round1(dtY) + ') rotate(-90)" text-anchor="middle" fill="' + c.dm + '" font-size="5.4" font-weight="600" letter-spacing=".4" font-family="Segoe UI,Arial,sans-serif" opacity=".9">' + esc(series + ' ' + n + 'P') + '</text>';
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
  function faceSideLegendSvg(c, x, y, w, inPrint) {
    var t = faceSideTexts(c);
    var ink = inPrint ? '#1a2026' : '#c9d6e4';
    var dim = inPrint ? '#4a5560' : '#8ea0b6';
    var acc = inPrint ? '#1a2026' : '#ff9a4d';
    var h = PIN_ILLO_LEGEND_H, ax = x + 6, ay = y + 11, aw = 13;
    var s = '<g class="pin-illo-legend' + (inPrint ? '' : ' clickable') + '"' + (inPrint ? '' : ' data-flip-side="' + c.id + '" role="button"') + '>';
    if (!inPrint) s += '<title>Нажмите, чтобы сменить вид: со стороны проводов / со стороны пинов</title>';
    if (!inPrint) s += '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="transparent" pointer-events="all"/>';
    if (t.front) {
      s += '<line x1="' + (ax + aw) + '" y1="' + ay + '" x2="' + ax + '" y2="' + ay + '" stroke="' + acc + '" stroke-width="1.4" stroke-linecap="round"/>';
      s += '<path d="M' + (ax + 3) + ' ' + (ay - 3) + ' L' + ax + ' ' + ay + ' L' + (ax + 3) + ' ' + (ay + 3) + '" fill="none" stroke="' + acc + '" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>';
    } else {
      s += '<line x1="' + ax + '" y1="' + ay + '" x2="' + (ax + aw) + '" y2="' + ay + '" stroke="' + acc + '" stroke-width="1.4" stroke-linecap="round"/>';
      s += '<path d="M' + (ax + aw - 3) + ' ' + (ay - 3) + ' L' + (ax + aw) + ' ' + ay + ' L' + (ax + aw - 3) + ' ' + (ay + 3) + '" fill="none" stroke="' + acc + '" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>';
    }
    s += '<text x="' + (x + 23) + '" y="' + (y + 9.4) + '" fill="' + ink + '" font-size="7.4" font-weight="600" font-family="Segoe UI,sans-serif">' + esc(t.title) + '</text>';
    s += '<text x="' + (x + 23) + '" y="' + (y + 18.2) + '" fill="' + dim + '" font-size="6.7" font-family="Segoe UI,sans-serif">' + esc(t.sub) + '</text>';
    s += '</g>';
    return s;
  }
  var PIN_ILLO_SC = 0.55;
  var PIN_ILLO_LEGEND_H = 22;
  var PIN_ILLO_TOP_OFF = 4 + PIN_ILLO_LEGEND_H + 6;
  function compactPdmMeta() {
    return { w: 200, h: 64, blockW: 96, gap: 8, r: 4.5, pitchX: 10.6, pitchY: 11.8, row0: 21.2, rows: [9, 8, 8, 9] };
  }
  function compactDeutschMeta(def) {
    var series = def.series || 'DT';
    var n = (def.positions != null ? def.positions : def.pins.length);
    var st = (typeof DEUTSCH_SERIES !== 'undefined' && DEUTSCH_SERIES[series]) || null;
    var r = series === 'DTM' ? 4.4 : series === 'DTP' ? 5.4 : 4.9;
    var px = series === 'DTM' ? 13.4 : series === 'DTP' ? 18.0 : 14.8;
    var py = series === 'DTM' ? 11.8 : series === 'DTP' ? 15.2 : 12.8;
    var m = (typeof deutschRows === 'function') ? deutschRows(n) : Math.max(1, Math.ceil(n / 2));
    var padSide = 5.0, padY = 5.5;
    var bw = px + 2 * r + 2 * padSide;
    if (n <= 3) bw = Math.max(bw, series === 'DTP' ? 44 : 38);
    bw = Math.round(bw * 10) / 10;
    var bh = Math.round((padY * 2 + (m - 1) * py + 2 * r) * 10) / 10;
    var ear = 3, outer = 4, bodyX = outer + ear, bodyY = 13;
    var totalW = Math.ceil(bodyX + bw + ear + outer);
    var totalH = Math.ceil(bodyY + bh);
    var latchW = Math.min(28, Math.max(18, Math.round(bw * 0.64)));
    var cx = bodyX + bw / 2, cells = {}, y0 = bodyY + padY + r;
    if (n === 2) {
      cells['1'] = { x: cx - px / 2, y: y0 };
      cells['2'] = { x: cx + px / 2, y: y0 };
    } else if (n === 3) {
      cells['1'] = { x: cx - px / 2, y: y0 };
      cells['2'] = { x: cx + px / 2, y: y0 };
      cells['3'] = { x: cx, y: y0 + py };
    } else {
      for (var j = 0; j < m; j++) {
        var yy = y0 + j * py;
        cells[String(j + 1)] = { x: cx - px / 2, y: yy };
        cells[String(n - j)] = { x: cx + px / 2, y: yy };
      }
    }
    return {
      series: series, n: n, r: r, px: px, py: py, bodyX: bodyX, bodyY: bodyY, bodyW: bw, bodyH: bh,
      ear: ear, outer: outer, latchW: latchW, cx: cx, cells: cells, totalW: totalW, totalH: totalH,
      accent: (st && st.accent) || '#d7dde5'
    };
  }
  function compactDeutschIllo(c, def, inPrint, meta) {
    var ink = inPrint ? '#1a2026' : '#dbe4ee';
    var line = inPrint ? '#6f7c89' : '#48545f';
    var dim = inPrint ? '#4a5560' : '#8ea0b6';
    var fill = inPrint ? 'none' : 'rgba(10,15,22,.45)';
    var front = c.viewSide === 'front';
    var m = meta, cx = m.cx, bx = m.bodyX, by = m.bodyY, bw = m.bodyW, bh = m.bodyH;
    var g = '<g>';
    g += '<rect x="' + round1(cx - 5.5) + '" y="0" width="11" height="4.6" rx="1.5" fill="none" stroke="' + line + '" stroke-width="1.3"/>';
    g += '<rect x="' + round1(cx - m.latchW / 2) + '" y="4" width="' + m.latchW + '" height="9" rx="3" fill="' + fill + '" stroke="' + line + '" stroke-width="1.4"/>';
    g += '<line x1="' + round1(cx - 4) + '" y1="8.6" x2="' + round1(cx + 4) + '" y2="8.6" stroke="' + dim + '" stroke-width="1"/>';
    var ey = round1(by + bh * 0.32);
    g += '<rect x="' + round1(bx - m.ear) + '" y="' + ey + '" width="' + m.ear + '" height="7" rx="1.2" fill="none" stroke="' + line + '" stroke-width="1.2"/>';
    g += '<rect x="' + round1(bx + bw) + '" y="' + ey + '" width="' + m.ear + '" height="7" rx="1.2" fill="none" stroke="' + line + '" stroke-width="1.2"/>';
    g += '<rect x="' + bx + '" y="' + by + '" width="' + bw + '" height="' + bh + '" rx="' + (m.series === 'DTM' ? 8 : 9) + '" fill="' + fill + '" stroke="' + line + '" stroke-width="1.6"/>';
    g += '<line x1="' + round1(cx - 5) + '" y1="' + round1(by + bh - 3.6) + '" x2="' + round1(cx + 5) + '" y2="' + round1(by + bh - 3.6) + '" stroke="' + dim + '" stroke-width="1.2" stroke-linecap="round"/>';
    def.pins.forEach(function (p) {
      var cell = m.cells[String(p.id)];
      if (!cell) return;
      var px = front ? 2 * cx - cell.x : cell.x;
      var nm = pinDisplayName(c, p.id);
      var idLen = String(p.id).length;
      var fs = idLen > 1 ? (m.r >= 5.2 ? 6.1 : 5.8) : 7.0;
      var ty = cell.y + (idLen > 1 ? 2.0 : 2.3);
      g += '<circle class="face-cavity" data-fpin="' + c.id + ':' + p.id + '" cx="' + round1(px) + '" cy="' + round1(cell.y) + '" r="' + m.r + '" fill="' + (inPrint ? '#ffffff' : '#0b1118') + '" stroke="' + (inPrint ? '#1a2026' : m.accent) + '" stroke-width="1.6"><title>' + esc(p.id + (nm ? ' — ' + nm : '')) + '</title></circle>';
      g += '<text x="' + round1(px) + '" y="' + round1(ty) + '" text-anchor="middle" fill="' + ink + '" font-size="' + fs + '" font-weight="600" font-family="Segoe UI,sans-serif" pointer-events="none">' + esc(p.id) + '</text>';
    });
    g += '</g>';
    return g;
  }
  function compactPdmIllo(c, def, inPrint, meta) {
    var ink = inPrint ? '#1a2026' : '#dbe4ee';
    var line = inPrint ? '#6f7c89' : '#48545f';
    var fill = inPrint ? 'none' : 'rgba(10,15,22,.35)';
    var front = c.viewSide === 'front';
    var g = '<g>';
    ['A', 'B'].forEach(function (pre, bi) {
      var x0 = bi * (meta.blockW + meta.gap), cx = x0 + meta.blockW / 2;
      g += '<rect x="' + round1(x0 + 0.7) + '" y="0.7" width="' + (meta.blockW - 1.4) + '" height="' + (meta.h - 1.4) + '" rx="9" fill="' + fill + '" stroke="' + line + '" stroke-width="1.4"/>';
      g += '<text x="' + round1(cx) + '" y="11.6" text-anchor="middle" fill="' + ink + '" font-size="7.4" font-weight="700" font-family="Segoe UI,sans-serif">' + pre + '</text>';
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
      g += '<text x="' + round1(px) + '" y="' + round1(ty) + '" text-anchor="middle" fill="' + ink + '" font-size="' + fs + '" font-weight="600" font-family="Segoe UI,sans-serif" pointer-events="none">' + esc(lab) + '</text>';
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
    g += '<rect x="' + bx + '" y="' + by + '" width="' + round1(meta.bw) + '" height="' + round1(meta.bh) + '" rx="' + (meta.rows > 1 ? 9 : 10) + '" fill="' + (inPrint ? 'none' : 'rgba(10,15,22,.35)') + '" stroke="' + line + '" stroke-width="1.5"/>';
    def.pins.forEach(function (p, i) {
      var rr = Math.floor(i / meta.cols), cc = i % meta.cols, r = meta.r;
      var px = bx + meta.pad + r + cc * meta.step;
      var py = by + meta.pad + r + rr * meta.step;
      var lab = p.label || p.id;
      var idLen = String(lab).length;
      var fs = idLen > 2 ? 5.2 : idLen > 1 ? 5.9 : 6.8;
      var ty = py + (idLen > 1 ? 2.0 : 2.3);
      g += '<circle class="face-cavity" data-fpin="' + c.id + ':' + p.id + '" cx="' + round1(px) + '" cy="' + round1(py) + '" r="' + r + '" fill="' + (inPrint ? '#ffffff' : '#0b1118') + '" stroke="' + (inPrint ? '#1a2026' : '#ff9a4d') + '" stroke-width="1.5"><title>' + esc(p.id + (p.name ? ' — ' + p.name : '')) + '</title></circle>';
      g += '<text x="' + round1(px) + '" y="' + round1(ty) + '" text-anchor="middle" fill="' + ink + '" font-size="' + fs + '" font-weight="600" font-family="Segoe UI,sans-serif" pointer-events="none">' + esc(lab) + '</text>';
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
    return { x: c.x + Math.round((cw - sz.w) / 2), y: c.y - sz.h - PIN_ILLO_TOP_OFF };
  }
  function pinIlloBounds(c) {
    if (!c.showPin) return null;
    var def = LIB[c.type];
    if (!(def && def.face && !def.grid)) return null;
    var sz = pinIlloSize(def), p = pinIlloPos(c);
    return { x: p.x, y: p.y, w: sz.w, h: sz.h + 4 + PIN_ILLO_LEGEND_H };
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
      g += '<text x="' + p.x + '" y="' + (p.y + 2.4) + '" text-anchor="middle" fill="' + ink + '" font-size="7" font-family="Segoe UI,sans-serif">' + esc(p.label) + '</text>';
    });
    g += '</g>';
    return g;
  }
function gridPanelSVG(c, inPrint, noTable) {
    var def = LIB[c.type];
    var w = compW(c), h = compH(c);
    var ink = inPrint ? '#1a2026' : '#dbe4ee';
    var line = inPrint ? '#6f7c89' : '#48545f';
    var bg = inPrint ? 'none' : 'rgba(13,20,27,.35)';
    if (noTable) return gridIllo(c, def, inPrint);
    var sel = !inPrint && state.sel && state.sel[c.id];
    var s = '<g class="comp panel face-card' + (sel ? ' selected' : '') + '" data-comp="' + c.id + '" transform="translate(' + c.x + ',' + c.y + ')">';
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
      s += '<rect x="0" y="' + py + '" width="200" height="' + ph + '" fill="none" stroke="' + line + '" stroke-width="1"/>';
    }
    s += '<rect x="0" y="0" width="' + w + '" height="' + h + '" rx="0" fill="none" stroke="none"/>';
    s += '<rect x="0" y="0" width="' + w + '" height="24" rx="0" fill="' + (inPrint ? 'none' : 'rgba(255,255,255,.08)') + '" stroke="' + line + '" stroke-width="1"/>';
    s += '<line x1="0" y1="24" x2="' + w + '" y2="24" stroke="' + line + '" stroke-width="1.4"/>';
    s += '<line x1="34" y1="24" x2="34" y2="' + h + '" stroke="' + line + '" stroke-width="1.3"/>';
    s += '<text x="10" y="17" fill="' + ink + '" font-size="11" font-weight="600" font-family="Segoe UI,sans-serif">' + esc(c.ref || '') + '</text>';
    s += '<text x="44" y="17" fill="' + ink + '" font-size="9.5" font-family="Segoe UI,sans-serif">' + esc(shortName(c.name || def.name, 34)) + '</text>';
compVisiblePins(c).forEach(function (p, i) {
      var ry = 30 + i * pinRowStep(def);
      var t = pinTermPos(c, p);
      var nm = (c.pinNames && c.pinNames[p.id]) || p.name || '—';
      var dstTxt = '';
      if (state.showWirePaths) {
        var ws0 = wiresAtPin(c.id, p.id);
        if (ws0.length) {
          var o = (ws0[0].a.c === c.id && ws0[0].a.p === p.id) ? ws0[0].b : ws0[0].a;
          dstTxt = refOf(o.c) + ':' + o.p;
        }
      }
      s += '<rect x="1" y="' + (ry - 9) + '" width="' + (w - 4) + '" height="' + pinRowStep(def) + '" rx="3" fill="' + (inPrint ? 'none' : 'rgba(255,255,255,.045)') + '" stroke="' + line + '" stroke-width="0.8"/>';
      s += '<text x="8" y="' + ry + '" fill="#ff9a4d" font-weight="600" font-size="9" font-family="Segoe UI,sans-serif">' + esc(p.id) + '</text>';
      s += '<text x="40" y="' + ry + '" fill="' + ink + '" font-size="9" font-family="Segoe UI,sans-serif">' + esc(nm) + '</text>';
      if (dstTxt) {
        var dw = dstTxt.length * 4.2 + 6;
        s += '<text x="' + (-dw + 3) + '" y="' + (ry - 1) + '" fill="#ffd166" font-size="7" font-family="Segoe UI,sans-serif">' + esc(dstTxt) + '</text>';
        s += '<line x1="-8" y1="' + (ry - 3) + '" x2="-1" y2="' + (ry - 3) + '" stroke="#ffd166" stroke-width="1"/>';
        s += '<line x1="-1" y1="' + (ry - 3) + '" x2="-5" y2="' + (ry - 6) + '" stroke="#ffd166" stroke-width="1"/>';
        s += '<line x1="-1" y1="' + (ry - 3) + '" x2="-5" y2="' + (ry) + '" stroke="#ffd166" stroke-width="1"/>';
      }
      s += '<circle class="pin-dot" data-pin="' + p.id + '" data-fpin="' + c.id + ':' + p.id + '" data-comp="' + c.id + '" cx="' + t.x + '" cy="' + (ry - 3) + '" r="3.6"/>';
      if (!inPrint) {
        if (pinAttachedLeft(c, p, w)) s += '<circle class="pin-dot" data-pin="' + p.id + '" data-fpin="' + c.id + ':' + p.id + '" data-comp="' + c.id + '" cx="2" cy="' + (ry - 3) + '" r="3.6"/>';
        s += '<rect class="pin-hit" data-pin="' + p.id + '" data-fpin="' + c.id + ':' + p.id + '" data-comp="' + c.id + '" x="2" y="' + (ry - 8) + '" width="' + (w - 4) + '" height="' + pinRowStep(def) + '" fill="transparent"/>';
        s += '<circle class="pin-hit" data-pin="' + p.id + '" data-fpin="' + c.id + ':' + p.id + '" data-comp="' + c.id + '" cx="' + t.x + '" cy="' + (ry - 3) + '" r="8"/>';
      }
    });
    if (sel) s += '<rect class="face-sel-frame" x="-4" y="-4" width="' + (w + 8) + '" height="' + (h + 8) + '" rx="6" fill="none" stroke="#ff7a1a" stroke-width="1.6" stroke-dasharray="5 4" pointer-events="none"/>';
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
  var FACE_TOP = 24, FACE_ROW_H = 15, FACE_GRP_H = 17;
  function faceTableLayout(c, def) {
    var vis = compVisiblePins(c);
    var rows = [], y = FACE_TOP;
    if (!faceUsesGroups(def)) {
      vis.forEach(function (p) { rows.push({ type: 'pin', p: p, top: y, h: FACE_ROW_H, span: 1, merged: false }); y += FACE_ROW_H; });
      return { rows: rows, height: y + 8, bottom: y, grouped: false };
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
    return { rows: rows, height: y + 8, bottom: y, grouped: true };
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
    var s = '';
    var rowBg = inPrint ? 'none' : 'rgba(255,255,255,.045)';
    lay.rows.forEach(function (r) {
      if (r.type === 'group') {
        var g = r.group;
        s += '<rect x="1" y="' + r.top + '" width="' + (w - 4) + '" height="' + (r.h - 2) + '" rx="2.5" fill="' + (inPrint ? '#eef1f4' : 'rgba(8,12,18,.75)') + '" stroke="' + (inPrint ? '#9aa5b0' : 'rgba(255,255,255,.12)') + '" stroke-width="0.8"/>';
        s += '<rect x="2.5" y="' + (r.top + 2) + '" width="3" height="' + (r.h - 6) + '" rx="1.5" fill="' + g.color + '"/>';
        s += '<text x="10" y="' + (r.top + 11.4) + '" fill="' + (inPrint ? '#1a2026' : g.color) + '" font-size="7.6" font-weight="700" letter-spacing="0.2" font-family="Segoe UI,sans-serif">' + esc(String(g.title).toUpperCase()) + '</text>';
        s += '<text x="' + (w - 7) + '" y="' + (r.top + 11.4) + '" text-anchor="end" fill="' + (inPrint ? '#4a5560' : '#8ea0b6') + '" font-size="7" font-family="Segoe UI,sans-serif">' + esc(groupCountText(g, r.nOut, r.nPins)) + '</text>';
        if (r.pinBottom > r.pinTop) s += '<line x1="38" y1="' + r.pinTop + '" x2="38" y2="' + r.pinBottom + '" stroke="' + line + '" stroke-width="1.2"/>';
        return;
      }
      var p = r.p, t = pinTermPos(c, p), cy = t.y;
      var nm = (c.pinNames && c.pinNames[p.id]) || p.name || '—';
      var baseY = round1(r.top + 10.6);
      if (r.merged) {
        if (r.first) {
          var blockH = r.span * FACE_ROW_H;
          s += '<rect x="1" y="' + r.top + '" width="' + (w - 4) + '" height="' + blockH + '" rx="2.5" fill="' + rowBg + '" stroke="' + line + '" stroke-width="0.8"/>';
          for (var k = 1; k < r.span; k++) {
            s += '<line x1="1" y1="' + (r.top + k * FACE_ROW_H) + '" x2="38" y2="' + (r.top + k * FACE_ROW_H) + '" stroke="' + line + '" stroke-width="0.8" stroke-opacity="0.7"/>';
          }
          var fp = r.item.pins[0];
          var mname = (c.pinNames && c.pinNames[fp.id]) || fp.name || nm;
          var mbase = round1(r.top + blockH / 2 + 3.2);
          s += '<text x="44" y="' + mbase + '" fill="' + ink + '" font-size="9" font-family="Segoe UI,sans-serif">' + esc(mname) + '</text>';
          s += '<text x="' + round1(44 + mname.length * 4.7 + 3) + '" y="' + mbase + '" fill="' + (inPrint ? '#55606c' : '#8ea0b6') + '" font-size="7" font-family="Segoe UI,sans-serif">×' + r.span + '</text>';
        }
      } else {
        s += '<rect x="1" y="' + r.top + '" width="' + (w - 4) + '" height="' + r.h + '" rx="2.5" fill="' + rowBg + '" stroke="' + line + '" stroke-width="0.8"/>';
        s += '<text x="44" y="' + baseY + '" fill="' + ink + '" font-size="9" font-family="Segoe UI,sans-serif">' + esc(nm) + '</text>';
      }
      s += '<text x="8" y="' + baseY + '" fill="' + (inPrint ? '#33404c' : (p.color || '#c9d6e4')) + '" font-weight="600" font-size="9" font-family="Segoe UI,sans-serif">' + esc(p.id) + '</text>';
      var dstTxt = '';
      if (state.showWirePaths) {
        var ws0 = wiresAtPin(c.id, p.id);
        if (ws0.length) {
          var o = (ws0[0].a.c === c.id && ws0[0].a.p === p.id) ? ws0[0].b : ws0[0].a;
          dstTxt = refOf(o.c) + ':' + o.p;
        }
      }
      if (dstTxt) {
        var dw = dstTxt.length * 4.2 + 6;
        s += '<text x="' + (-dw + 3) + '" y="' + (cy + 2.4) + '" fill="#ffd166" font-size="7" font-family="Segoe UI,sans-serif">' + esc(dstTxt) + '</text>';
        s += '<line x1="-8" y1="' + cy + '" x2="-1" y2="' + cy + '" stroke="#ffd166" stroke-width="1"/>';
        s += '<line x1="-1" y1="' + cy + '" x2="-5" y2="' + (cy - 3) + '" stroke="#ffd166" stroke-width="1"/>';
        s += '<line x1="-1" y1="' + cy + '" x2="-5" y2="' + (cy + 3) + '" stroke="#ffd166" stroke-width="1"/>';
      }
      s += '<circle class="pin-dot" data-pin="' + p.id + '" data-fpin="' + c.id + ':' + p.id + '" data-comp="' + c.id + '" cx="' + t.x + '" cy="' + cy + '" r="3.6"/>';
      if (!inPrint) {
        if (pinAttachedLeft(c, p, w)) s += '<circle class="pin-dot" data-pin="' + p.id + '" data-fpin="' + c.id + ':' + p.id + '" data-comp="' + c.id + '" cx="2" cy="' + cy + '" r="3.6"/>';
        s += '<rect class="pin-hit" data-pin="' + p.id + '" data-fpin="' + c.id + ':' + p.id + '" data-comp="' + c.id + '" x="2" y="' + r.top + '" width="' + (w - 4) + '" height="' + r.h + '" fill="transparent"/>';
        s += '<circle class="pin-hit" data-pin="' + p.id + '" data-fpin="' + c.id + ':' + p.id + '" data-comp="' + c.id + '" cx="' + t.x + '" cy="' + cy + '" r="8"/>';
      }
    });
    return s;
  }
function facePanelSVG(c, inPrint, noTable) {
    var def = LIB[c.type];
    if (def.grid) return gridPanelSVG(c, inPrint, noTable);
    var ink = inPrint ? '#1a2026' : '#dbe4ee';
    var line = inPrint ? '#6f7c89' : '#48545f';
    var bg = inPrint ? 'none' : 'rgba(13,20,27,.35)';
    var w = compW(c), h = compH(c);
    if (noTable) return faceIllo(c, def, inPrint);
    var sel = !inPrint && state.sel && state.sel[c.id];
    var s = '<g class="comp panel face-card' + (sel ? ' selected' : '') + '" data-comp="' + c.id + '" transform="translate(' + c.x + ',' + c.y + ')">';
    var top = 0;
    if (c.showPin) {
      var sz = pinIlloSize(def), iw = sz.w, ih = sz.h;
      var ip = pinIlloPos(c);
      s += '<g class="pin-illo" data-pin-illo="' + c.id + '" transform="translate(' + round1(ip.x - c.x) + ',' + round1(ip.y - c.y) + ')">';
      if (!inPrint) s += '<rect class="pin-illo-hit" x="0" y="0" width="' + iw + '" height="' + ih + '" fill="transparent" pointer-events="all"/>';
      s += compactFaceIllo(c, def, inPrint, iw);
      s += faceSideLegendSvg(c, 0, ih + 4, iw, inPrint);
      s += '</g>';
      top = -(ih + PIN_ILLO_TOP_OFF);
    }
    var photo = c.photo || def.photo;
    if (c.showPhoto && photo) {
      var ph = 110, py = top - ph - 8;
      s += '<image href="' + photo + '" x="0" y="' + py + '" width="200" height="' + ph + '" preserveAspectRatio="xMidYMid meet"/>';
      s += '<rect x="0" y="' + py + '" width="200" height="' + ph + '" fill="none" stroke="' + line + '" stroke-width="1"/>';
    }
    s += '<rect x="0" y="0" width="' + w + '" height="' + h + '" rx="0" fill="none" stroke="none"/>';
    s += '<rect x="0" y="0" width="' + w + '" height="24" rx="0" fill="' + (inPrint ? 'none' : 'rgba(255,255,255,.08)') + '" stroke="' + line + '" stroke-width="1"/>';
    s += '<line x1="0" y1="24" x2="' + w + '" y2="24" stroke="' + line + '" stroke-width="1.4"/>';
    s += '<text x="10" y="17" fill="' + ink + '" font-size="11" font-weight="600" font-family="Segoe UI,sans-serif">' + esc(c.ref || '') + '</text>';
    s += '<text x="44" y="17" fill="' + ink + '" font-size="9.5" font-family="Segoe UI,sans-serif">' + esc(shortName(c.name || def.name, 34)) + '</text>';
    if (faceUsesGroups(def)) {
      s += groupedTableBody(c, def, w, inPrint, ink, line);
      if (sel) s += '<rect class="face-sel-frame" x="-4" y="-4" width="' + (w + 8) + '" height="' + (h + 8) + '" rx="6" fill="none" stroke="#ff7a1a" stroke-width="1.6" stroke-dasharray="5 4" pointer-events="none"/>';
      s += '</g>';
      return s;
    }
    var visRowsEnd = 30 + compVisiblePins(c).length * pinRowStep(def) - 9;
    if (visRowsEnd > 24 && visRowsEnd < h) {
      s += '<line x1="38" y1="24" x2="38" y2="' + visRowsEnd + '" stroke="' + line + '" stroke-width="1.3"/>';
    } else {
      s += '<line x1="38" y1="24" x2="38" y2="' + h + '" stroke="' + line + '" stroke-width="1.3"/>';
    }
compVisiblePins(c).forEach(function (p, i) {
      var ry = 30 + i * pinRowStep(def);
      var t = pinTermPos(c, p);
      var nm = (c.pinNames && c.pinNames[p.id]) || p.name || '—';
      var dstTxt = '';
      if (state.showWirePaths) {
        var ws0 = wiresAtPin(c.id, p.id);
        if (ws0.length) {
          var o = (ws0[0].a.c === c.id && ws0[0].a.p === p.id) ? ws0[0].b : ws0[0].a;
          dstTxt = refOf(o.c) + ':' + o.p;
        }
      }
      s += '<rect x="1" y="' + (ry - 8) + '" width="' + (w - 4) + '" height="' + pinRowStep(def) + '" rx="2.5" fill="' + (inPrint ? 'none' : 'rgba(255,255,255,.045)') + '" stroke="' + line + '" stroke-width="0.8"/>';
      s += '<text x="8" y="' + ry + '" fill="' + (inPrint ? '#6f7c89' : p.color) + '" font-weight="600" font-size="9" font-family="Segoe UI,sans-serif">' + esc(p.id) + '</text>';
      s += '<text x="44" y="' + ry + '" fill="' + ink + '" font-size="9" font-family="Segoe UI,sans-serif">' + esc(nm) + '</text>';
      if (dstTxt) {
        var dw = dstTxt.length * 4.2 + 6;
        s += '<text x="' + (-dw + 3) + '" y="' + (ry - 1) + '" fill="#ffd166" font-size="7" font-family="Segoe UI,sans-serif">' + esc(dstTxt) + '</text>';
        s += '<line x1="-8" y1="' + (ry - 3) + '" x2="-1" y2="' + (ry - 3) + '" stroke="#ffd166" stroke-width="1"/>';
        s += '<line x1="-1" y1="' + (ry - 3) + '" x2="-5" y2="' + (ry - 6) + '" stroke="#ffd166" stroke-width="1"/>';
        s += '<line x1="-1" y1="' + (ry - 3) + '" x2="-5" y2="' + (ry) + '" stroke="#ffd166" stroke-width="1"/>';
      }
      s += '<circle class="pin-dot" data-pin="' + p.id + '" data-fpin="' + c.id + ':' + p.id + '" data-comp="' + c.id + '" cx="' + t.x + '" cy="' + (ry - 3) + '" r="3.6"/>';
      if (!inPrint) {
        if (pinAttachedLeft(c, p, w)) s += '<circle class="pin-dot" data-pin="' + p.id + '" data-fpin="' + c.id + ':' + p.id + '" data-comp="' + c.id + '" cx="2" cy="' + (ry - 3) + '" r="3.6"/>';
        s += '<rect class="pin-hit" data-pin="' + p.id + '" data-fpin="' + c.id + ':' + p.id + '" data-comp="' + c.id + '" x="2" y="' + (ry - 8) + '" width="' + (w - 4) + '" height="' + pinRowStep(def) + '" fill="transparent"/>';
        s += '<circle class="pin-hit" data-pin="' + p.id + '" data-fpin="' + c.id + ':' + p.id + '" data-comp="' + c.id + '" cx="' + t.x + '" cy="' + (ry - 3) + '" r="8"/>';
      }
    });
    if (sel) s += '<rect class="face-sel-frame" x="-4" y="-4" width="' + (w + 8) + '" height="' + (h + 8) + '" rx="6" fill="none" stroke="#ff7a1a" stroke-width="1.6" stroke-dasharray="5 4" pointer-events="none"/>';
    s += '</g>';
    return s;
  }
  function panelSVG(c, inPrint) {
    var def = LIB[c.type];
    if (def.face) return facePanelSVG(c, inPrint);
    var w = def.w, h = def.h;
    var sel = !inPrint && state.sel && state.sel[c.id];
    var s = '<g class="comp panel' + (sel ? ' selected' : '') + '" data-comp="' + c.id + '" transform="translate(' + c.x + ',' + c.y + ')">';
    s += '<rect class="panel-bg" x="0" y="0" width="' + w + '" height="' + h + '" rx="9"/>';
    s += '<line class="panel-sep" x1="0" y1="' + PANEL_HEADER + '" x2="' + w + '" y2="' + PANEL_HEADER + '"/>';
    if (def.icon) s += '<svg x="8" y="7" width="40" height="34" viewBox="0 0 40 34">' + def.icon() + '</svg>';
    s += '<text class="panel-ref" x="56" y="21">' + esc(c.ref || '') + '</text>';
    s += '<text class="panel-name" x="56" y="35">' + esc(shortName(c.name || def.name, 24)) + '</text>';
    def.pins.forEach(function (p, i) {
      var y = panelPinY(i);
      var side = (c.pinSides && c.pinSides[p.id]) || 'R';
      var px = side === 'L' ? 0 : w;
      var name = (c.pinNames && c.pinNames[p.id]) || p.name || '';
      s += '<text class="panel-num" x="' + (side === 'L' ? 13 : 10) + '" y="' + (y + 3) + '">' + esc(p.label || p.id) + '</text>';
      s += '<text class="panel-pinname" x="34" y="' + (y + 3) + '">' + esc(shortName(name, 19) || '—') + '</text>';
      if (side === 'R') s += '<line class="panel-leader" x1="150" y1="' + (y + 0.5) + '" x2="' + (w - 8) + '" y2="' + (y + 0.5) + '"/>';
      s += '<circle class="pin-dot" data-pin="' + p.id + '" data-comp="' + c.id + '" cx="' + px + '" cy="' + y + '" r="' + (inPrint ? 2.6 : 3.6) + '"/>';
      s += '<circle class="pin-hit" data-pin="' + p.id + '" data-comp="' + c.id + '" cx="' + px + '" cy="' + y + '" r="8"/>';
    });
    if (!inPrint) s += '';
    s += '</g>';
    return s;
  }
  function compSVG(c, inPrint) {
    var def = LIB[c.type];
    if (def.panel) return panelSVG(c, inPrint);
    var pads = -7, padb = (def.h || 0) + (inPrint ? 10 : 20);
    var sel = !inPrint && state.sel && state.sel[c.id];
    var s = '<g class="comp' + (sel ? ' selected' : '') + '" data-comp="' + c.id + '" transform="translate(' + c.x + ',' + c.y + ')">';
    s += '<g transform="rotate(' + (c.rot || 0) + ' ' + (def.w / 2) + ' ' + (def.h / 2) + ')">';
    s += '<rect class="sel-frame" x="-8" y="-8" width="' + ((def.w || 0) + 16) + '" height="' + ((def.h || 0) + 16) + '" rx="8"/>';
    s += def.sym(c, def);
    s += def.pins.map(function (p) {
      var pos = pinPos(c, p.id);
      var d = pinDir(c, p.id);
      var lx = p.x - d.x * 9, ly = p.y - d.y * 9 + 3;
      var lbl = p.label ? '<text class="pin-lbl" x="' + lx + '" y="' + ly + '" text-anchor="middle">' + p.label + '</text>' : '';
      return '<circle class="pin-dot" data-pin="' + p.id + '" cx="' + p.x + '" cy="' + p.y + '" r="' + (inPrint ? 2.6 : 3.6) + '" data-comp="' + c.id + '"/><circle class="pin-hit" data-pin="' + p.id + '" data-comp="' + c.id + '" cx="' + p.x + '" cy="' + p.y + '" r="8"/>' + lbl;
    }).join('');
    s += '</g>';
    if (false) {
      s += '';
    }
    s += '<rect class="c-name-bg" x="' + (def.w / 2 - (String(c.name || '').length * 7.2 + 12) / 2) + '" y="' + (def.h + 5) + '" width="' + (String(c.name || '').length * 7.2 + 12) + '" height="13" rx="2"/>';
    s += '<text class="c-name" x="' + (def.w / 2) + '" y="' + (def.h + 16) + '" text-anchor="middle">' + esc(c.name || def.name) + '</text>';
    s += '<text class="c-ref" x="' + (def.w / 2) + '" y="' + (def.h + 29) + '" text-anchor="middle">' + esc(c.ref || '') + '</text>';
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
  function wireSVG(w, inPrint) {
    var pts = routeEndpoints(w);
    if (!pts.length) return '';
    var tw = twistedWireGeometry(w);
    var d = tw ? tw.d : roundedPath(pts);
    var sel = !inPrint && state.sel[w.id];
    var sw = strokeFor(w.gauge);
    var cls = 'wire' + (sel ? ' selected' : '') + (tw ? ' twisted' : '');
    var s = '<g class="' + cls + '" data-wire="' + w.id + '">';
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
    if (w.label) {
      var labelPos = (tw && tw.labelAt) ? (round1(tw.labelAt.x) + ' ' + round1(tw.labelAt.y)) : MidPt(pts);
      s += '<g transform="translate(' + labelPos + ')"><rect class="wlabel-bg" x="-11" y="-8" width="22" height="14" rx="3"/><text class="wlabel" x="0" y="1.5" text-anchor="middle">' + esc(w.label) + '</text></g>';
    }
    if (w.a && w.a.w) s += '<circle class="wire-junction" cx="' + round1(w.a.x) + '" cy="' + round1(w.a.y) + '" r="3.8" fill="' + w.color + '"/>';
    if (w.b && w.b.w) s += '<circle class="wire-junction" cx="' + round1(w.b.x) + '" cy="' + round1(w.b.y) + '" r="3.8" fill="' + w.color + '"/>';
    if (sel) {
      var wb = wireBends(w);
      for (var bi = 0; bi < wb.length; bi++) {
        s += '<circle class="wire-bend" data-wire-bend="' + w.id + '" data-bend-idx="' + bi + '" cx="' + round1(wb[bi].x) + '" cy="' + round1(wb[bi].y) + '" r="4.2"/>';
      }
    }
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
    return '<text x="' + round1(x) + '" y="' + round1(y) + '" text-anchor="' + (anchor || 'middle') + '" fill="' + fill + '" font-size="' + fs + '" font-weight="' + (weight || '600') + '" font-family="Segoe UI,Arial,sans-serif">' + esc(txt) + '</text>';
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
  function hNodeSVG(n, inPrint) {
    var sel = !inPrint && state.sel[n.id];
    if (n.type === 'point') {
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
      cs += '<text class="h-conn-ab" x="' + (gx1 + iw / 2) + '" y="-59" text-anchor="middle">A · 2389578-1</text>';
      cs += '<text class="h-conn-ab" x="' + (gx2 + iw / 2) + '" y="-59" text-anchor="middle">B · 2389578-2</text>';
      cs += connViewTop(gx1, iy, iw, inPrint);
      cs += connViewTop(gx2, iy, iw, inPrint);
      cs += '<path class="h-conn-stub" d="M-47 16 C-47 33 -26 44 0 44"/>';
      cs += '<path class="h-conn-stub" d="M47 16 C47 33 26 44 0 44"/>';
      cs += '<circle class="h-conn-dot" cx="0" cy="44" r="2.2"/>';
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
  function hSegSVG(st, inPrint) {
    var a0 = hNodeById(st.seg.a), b0 = hNodeById(st.seg.b);
    if (!a0 || !b0) return '';
    var a = hNodeAnchor(a0), b = hNodeAnchor(b0);
    var sel = !inPrint && state.sel[st.id];
    var wid = st.count ? Math.min(16, 5 + st.count * 1.1) : 3.5;
    var cls = 'h-seg' + (sel ? ' selected' : '') + (st.count ? ' hot' : '');
    var dash = st.count ? '' : ' stroke-dasharray="6 6"';
    var s = '<g data-hseg="' + st.id + '">';
    s += '<line class="' + cls + '" x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '" stroke-width="' + wid + '"' + dash + '/>';
    s += '<line class="h-hit" x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '"/>';
    if (st.count) {
      var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      var label = st.count + ' · Ø' + st.tube;
      s += '<g class="h-badge" transform="translate(' + mx + ',' + my + ')"><rect x="-23" y="-8" width="46" height="15" rx="4"/><text x="0" y="3" text-anchor="middle">' + label + '</text></g>';
    }
    s += '</g>';
    return s;
  }
  function renderHarness() {
    var h = ensureHarness();
    var bg = '';
    if (h.bg && h.showBg !== false) {
      bg = '<image class="bg-img" href="' + h.bg + '" x="' + h.bgX + '" y="' + h.bgY + '" width="' + h.bgW + '" height="' + h.bgH + '" opacity="' + (h.bgOpacity == null ? 0.5 : h.bgOpacity) + '" preserveAspectRatio="none"/>';
    }
    var stats = harnessStats();
    var segs = stats.list.map(function (st) { return hSegSVG(st); }).join('');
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
  var D3_YAW0 = 0.66, D3_ELEV0 = 0.56, D3_GRID = 10;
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
    if (def.grid) return [74, 84, 110];
    if (def.panel) return [64, 78, 96];
    return [78, 86, 98];
  }
  function d3Shade(rgb, k) {
    return 'rgb(' + Math.min(255, Math.round(rgb[0] * k)) + ',' + Math.min(255, Math.round(rgb[1] * k)) + ',' + Math.min(255, Math.round(rgb[2] * k)) + ')';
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
      boxes += d3BoxSvg(c, p, s, sel);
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
      var a = pinPosToward(ca, state.wireDraft.a.p, target.x) || aBase;
      o += '<path class="rubber" d="' + roundedPath(routeFree(a, da, target)) + '"/>';
      o += '<circle class="snap-dot" cx="' + a.x + '" cy="' + a.y + '" r="2.4"/>';
      if (hoverPos) o += '<circle class="hover-ring" cx="' + hoverPos.x + '" cy="' + hoverPos.y + '" r="6"/>';
      else if (wtarget) o += '<circle class="hover-ring" cx="' + wtarget.x + '" cy="' + wtarget.y + '" r="6"/><circle class="snap-dot" cx="' + wtarget.x + '" cy="' + wtarget.y + '" r="2.4"/>';
    }
    if (state.viewMode === 'harness' && state.harnessDraft) {
      var ha0 = hNodeById(state.harnessDraft.a);
      var ha = ha0 ? hNodeAnchor(ha0) : null;
      var hm = state.harnessMouse || ha;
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
    var empty = project.components.length === 0 && !state.blankHidden;
    $('#emptyState').classList.toggle('hidden', !empty);
  }
  function renderStatus() {
    if (state.viewMode === 'harness') {
      var hs = harnessStats(), total = 0;
      hs.list.forEach(function (st) { total += st.length; });
      $('#statCounts').textContent = project.components.length + ' узлов · ' + hs.list.length + ' жгутов · ' +
        fmtN(total, 1) + ' м · ' + hs.routed + '/' + project.wires.length + ' проводов';
    } else {
      var sum = wireSummary();
      $('#statCounts').textContent = project.components.length + ' компонентов · ' + project.wires.length + ' проводов · ' +
        fmtN(sum.meters, 1) + ' м · ' + fmtN(sum.cost, 0) + ' ₽';
    }
    $('#statZoom').textContent = Math.round(state.zoom * 100) + '%';
    $('#zoomVal').textContent = Math.round(state.zoom * 100) + '%';
    var ind = $('#statSave');
    if (currentProjectId && !projectDirty) { ind.textContent = 'Сохранено в проекты'; ind.className = 'save-ind saved'; }
    else if (project.components.length || project.wires.length || projectDirty) { ind.textContent = 'Есть несохранённые изменения'; ind.className = 'save-ind'; }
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
  function serialize() { return JSON.stringify(project); }
  function scheduleAutosave() {
    clearTimeout(scheduleAutosave._t);
    scheduleAutosave._t = setTimeout(function () {
      try { localStorage.setItem(KEY, serialize()); } catch (e) { }
      renderStatus();
    }, 500);
  }
  function undo() {
    if (state.hIndex <= 0) return;
    state.hIndex--;
    project = JSON.parse(state.hStack[state.hIndex]);
    state.sel = {};
    renderAll();
    updateHistoryButtons();
  }
  function redo() {
    if (state.hIndex >= state.hStack.length - 1) return;
    state.hIndex++;
    project = JSON.parse(state.hStack[state.hIndex]);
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
    ensureHarness();
    project.harness.pos[c.id] = { x: x, y: y };
    setSel([c.id]);
    renderAll();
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
      ensureHarness();
      project.harness.pos[id] = { x: c.x + LIB[it.t].w / 2, y: c.y + LIB[it.t].h / 2 };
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
    if (project.harness) {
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
    if (state.viewMode === 'harness') return;
    var comps = project.components.filter(function (c) { return state.sel[c.id]; });
    if (!comps.length) return;
    pushHistory();
    var map = {}, sel = [];
    comps.forEach(function (c) {
      var id = uid('c'), nc = { id: id, type: c.type, x: c.x + 34, y: c.y + 34, rot: c.rot, name: c.name, ref: c.ref, notes: c.notes, pinNames: Object.assign({}, c.pinNames || {}) };
      if (c.p3) nc.p3 = { x: c.p3.x + 60, y: c.p3.y, z: c.p3.z + 40 };
      if (c.pinPos) nc.pinPos = { x: c.pinPos.x + 34, y: c.pinPos.y + 34 };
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
    if (state.viewMode === 'harness') return;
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
    comps.forEach(function (c) { moveCompXY(c, dx, dy); });
    renderAll();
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
    pushHistory();
    if (kind === 'left' || kind === 'right' || kind === 'centerH') {
      var ref = kind === 'right' ? Math.max.apply(null, comps.map(function (c) { return c.x + LIB[c.type].w; }))
        : kind === 'centerH' ? (comps.map(function (c) { return c.x + LIB[c.type].w / 2; }).reduce(function (a, b) { return a + b; }, 0) / comps.length)
        : Math.min.apply(null, comps.map(function (c) { return c.x; }));
      comps.forEach(function (c) {
        var nx = ref - (kind === 'left' ? 0 : kind === 'right' ? LIB[c.type].w : LIB[c.type].w / 2);
        moveCompXY(c, nx - c.x, 0);
      });
    } else {
      var refy = kind === 'bottom' ? Math.max.apply(null, comps.map(function (c) { return c.y + LIB[c.type].h; }))
        : kind === 'middle' ? (comps.map(function (c) { return c.y + LIB[c.type].h / 2; }).reduce(function (a, b) { return a + b; }, 0) / comps.length)
        : Math.min.apply(null, comps.map(function (c) { return c.y; }));
      comps.forEach(function (c) {
        var ny = refy - (kind === 'top' ? 0 : kind === 'bottom' ? LIB[c.type].h : LIB[c.type].h / 2);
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
    var is3 = state.viewMode === '3d';
    if (is3) { d3Ensure(); d3Recenter(); }
    var bb = state.viewMode === 'harness' ? harnessBBox() : (is3 ? d3Bounds() : contentBBox());
    var rect = board.getBoundingClientRect();
    if (!bb) { state.zoom = 1; state.pan = { x: rect.width / 2 - 200, y: rect.height / 2 - 120 }; refreshTransform(); renderStatus(); return; }
    var zoom = clamp(Math.min(rect.width / (bb.w + 80), rect.height / (bb.h + 80)), 0.2, 1.4);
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
      var cw = compW(c), ch = compH(c);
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
            y0 = c.y + (lr ? lr.top : 24);
            y1 = y0 + (lr ? lr.h : FACE_ROW_H);
          } else {
            var idx = -1;
            compVisiblePins(c).forEach(function (vp, ii) { if (vp.id === p.id) idx = ii; });
            y0 = c.y + 30 + Math.max(0, idx) * pinRowStep(def) - 8;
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
    if (illoEl && !state.wireDraft) {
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
        if (wsel) {
          state.sel = {}; state.sel[wid] = true;
          addWireBendAt(wsel, wt);
          renderAll();
        }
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
    state.drag = { type: 'comp', comps: comps, last: w, start: w, moved: false };
    boardEl.setPointerCapture(e.pointerId);
  }
  function startWireDrag(e, id) {
    var w = fromEvent(e);
    state.preDrag = serialize();
    state.drag = { type: 'wire', id: id, last: w, start: w, moved: false };
    boardEl.setPointerCapture(e.pointerId);
  }
  function startMarquee(e) {
    var w = fromEvent(e);
    state.drag = { type: 'marquee', x0: w.x, y0: w.y, x1: w.x, y1: w.y };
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
    if (n.type === 'point') corners = [[-12, -12], [12, -12], [12, 12], [-12, 12]];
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
    state.drag = { type: 'hnode', id: id, last: fromEvent(e), moved: false };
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
  function addHarnessSegment(a, b) {
    if (!a || !b || a === b) return;
    var segs = project.harness.segments;
    for (var i = 0; i < segs.length; i++) {
      if ((segs[i].a === a && segs[i].b === b) || (segs[i].a === b && segs[i].b === a)) return;
    }
    var pre = serialize();
    segs.push({ id: uid('hs'), a: a, b: b });
    harnessAutoOrient(null, false);
    state.preDrag = pre;
    recordDrag();
    renderAll();
  }
  function harnessDown(e) {
    var nodeEl = e.target.closest('[data-hnode]');
    var segEl = e.target.closest('[data-hseg]');
    var w = fromEvent(e);
    if (state.tool === 'point') {
      if (!nodeEl && !segEl) addHarnessPoint(w.x, w.y);
      return;
    }
    if (state.tool === 'wire') {
      if (nodeEl) {
        var id = nodeEl.dataset.hnode;
        if (!state.harnessDraft) {
          state.harnessDraft = { a: id };
          state.harnessMouse = w;
          renderOverlay();
        } else if (state.harnessDraft.a === id) {
          state.harnessDraft = null;
          renderOverlay();
        } else {
          addHarnessSegment(state.harnessDraft.a, id);
          state.harnessDraft = { a: id };
          state.harnessMouse = w;
          renderOverlay();
        }
      } else {
        state.harnessDraft = null;
        renderOverlay();
      }
      return;
    }
    if (nodeEl) {
      var nid = nodeEl.dataset.hnode;
      if (!state.sel[nid]) { state.sel = {}; state.sel[nid] = true; renderHarness(); renderInspector(); }
      startHarnessDrag(e, nid);
      return;
    }
    if (segEl) {
      state.sel = {};
      state.sel[segEl.dataset.hseg] = true;
      renderHarness();
      renderInspector();
      return;
    }
    if (!e.shiftKey) state.sel = {};
    state.harnessDraft = null;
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
  }
  function finishWireToWire(tw, wpt) {
    var d = state.wireDraft;
    if (!d) return false;
    var raw = routePoints(tw);
    var near = raw.length ? nearestOnPolyline(raw, wpt) : null;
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
        var dxh = w.x - dh.last.x, dyh = w.y - dh.last.y;
        dh.last = w;
        if (Math.abs(dxh) + Math.abs(dyh) > 0.4) dh.moved = true;
        var nd = hNodeById(dh.id);
        if (nd) {
          if (nd.type === 'comp') project.harness.pos[dh.id] = { x: nd.x + dxh, y: nd.y + dyh };
          else {
            for (var ni = 0; ni < project.harness.nodes.length; ni++) {
              if (project.harness.nodes[ni].id === dh.id) {
                project.harness.nodes[ni].x += dxh;
                project.harness.nodes[ni].y += dyh;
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

if (!state.drag) {
      if (state.wireDraft) {
        var hov = nearestPin(w.x, w.y, 22);
        if (!hov) { state.wireDraft.mouse = { x: w.x, y: w.y }; state.hover = null; }
        else { state.hover = hov; }
        var wtarg = null;
        if (!hov) {
          var tw2 = wireAtPointer(e);
          if (tw2) {
            var rawT = routePoints(tw2);
            var nnT = rawT.length ? nearestOnPolyline(rawT, w) : null;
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
      bb.x = snap(d.raw.x); bb.y = snap(d.raw.y);
      layerWires().innerHTML = project.wires.map(function (wi) { return wireSVG(wi, false); }).join('');
    } else if (d.type === 'illo') {
      var icc = compById(d.id); if (!icc) return;
      d.last = w;
      if (!d.moved && (Math.abs(w.x - d.start.x) > 1 || Math.abs(w.y - d.start.y) > 1)) d.moved = true;
      icc.pinPos = { x: round1(d.orig.x + (w.x - d.start.x)), y: round1(d.orig.y + (w.y - d.start.y)) };
      var ig = layerComps().querySelector('.pin-illo[data-pin-illo="' + d.id + '"]');
      if (ig) ig.setAttribute('transform', 'translate(' + round1(icc.pinPos.x - icc.x) + ',' + round1(icc.pinPos.y - icc.y) + ')');
    } else if (d.type === 'comp') {
      var dx = w.x - d.last.x, dy = w.y - d.last.y;
      d.last = w;
      if (!d.moved && (Math.abs(w.x - d.start.x) > 1 || Math.abs(w.y - d.start.y) > 1)) d.moved = true;
      d.comps.forEach(function (c) {
        moveCompXY(c, dx, dy);
      });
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
      var wp = routeEndpoints(gw) || [];
      if (wp.length > 2) {
        var a = wp[1], b = wp[wp.length - 2];
        var horiz = !(Math.abs(a.y - b.y) < 0.5);
        if (horiz) gw.offset = (gw.offset || 0) + (w.x - d.last.x);
        else gw.offset = (gw.offset || 0) + (w.y - d.last.y);
        d.last = w;
      }
      var g2 = layerWires().querySelector('g[data-wire="' + d.id + '"]');
      layerWires().innerHTML = project.wires.map(function (wi) { return wireSVG(wi, false); }).join('');
      renderOverlay();
    } else if (d.type === 'marquee') {
      d.x1 = w.x; d.y1 = w.y;
      renderOverlay();
    }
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
    if (state.viewMode === 'harness') {
      if (d.type === 'hnode' && d.moved) recordDrag();
      if (d.type === 'marquee') {
        var hx0 = Math.min(d.x0, d.x1), hx1 = Math.max(d.x0, d.x1), hy0 = Math.min(d.y0, d.y1), hy1 = Math.max(d.y0, d.y1);
        if (!e.shiftKey) state.sel = {};
        if (hx1 - hx0 > 4 || hy1 - hy0 > 4) {
          hNodes().forEach(function (n) {
            var nbox = hNodeSelBox(n);
            if (nbox.x0 < hx1 && nbox.x1 > hx0 && nbox.y0 < hy1 && nbox.y1 > hy0) state.sel[n.id] = true;
          });
          hSegments().forEach(function (s) {
            var na = hNodeAnchor(hNodeById(s.a)), nb = hNodeAnchor(hNodeById(s.b));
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
      if (!e.shiftKey) state.sel = {};
      if (x1 - x0 > 4 || y1 - y0 > 4) {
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
    state.sel = {}; state.sel[wid] = true;
    var rect = boardEl.getBoundingClientRect();
    var wpt = toWorld(e.clientX - rect.left, e.clientY - rect.top);
    if (addWireBendAt(w, wpt)) renderAll();
  });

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
      '<text x="36" y="49" font-size="9.5" font-weight="700" fill="#ff8a3d" letter-spacing="1.2" font-family="Segoe UI,Arial,sans-serif">eDash</text>' +
      '<text x="35" y="77" font-size="22" font-weight="800" fill="#f2f6fb" letter-spacing=".2" font-family="Segoe UI,Arial,sans-serif">PDM30</text>' +
      '<text x="36" y="89" font-size="5.5" fill="#90a3b8" letter-spacing="1" font-family="Segoe UI,Arial,sans-serif">POWER DISTRIBUTION MODULE</text>' +
      '<circle cx="40" cy="101" r="2.4" fill="#39d98a"/>' +
      '<circle cx="49" cy="101" r="2.4" fill="#39d98a" opacity=".55"/>' +
      '<circle cx="58" cy="101" r="2.4" fill="#ff8a3d"/>' +
      '<circle cx="67" cy="101" r="2.4" fill="#3b4a59"/>' +
      '<text x="74" y="103.4" font-size="5.4" fill="#7f93a8" letter-spacing=".7" font-family="Segoe UI,Arial,sans-serif">STATUS</text>' +
      '<rect x="126" y="96" width="36" height="40" rx="5" fill="url(#devPdmConn)" stroke="#607487" stroke-width="1.2"/>' +
      '<rect x="129" y="99" width="30" height="34" rx="3" fill="none" stroke="#344352" stroke-width=".8"/>' +
      '<text x="144" y="106" text-anchor="middle" font-size="7.2" font-weight="700" fill="#cfdae6" font-family="Segoe UI,Arial,sans-serif">A</text>' +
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
      '<text x="188" y="106" text-anchor="middle" font-size="7.2" font-weight="700" fill="#cfdae6" font-family="Segoe UI,Arial,sans-serif">B</text>' +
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
      '<text x="47" y="48" font-size="16" font-weight="800" fill="#f3f7fb" letter-spacing="1.6" font-family="Segoe UI,Arial,sans-serif">LINK</text>' +
      '<text x="47" y="62" font-size="8.6" font-weight="700" fill="#2fd3bd" letter-spacing=".6" font-family="Segoe UI,Arial,sans-serif">G4X</text>' +
      '<rect x="75" y="55" width="2" height="8" fill="#3e4f61"/>' +
      '<text x="82" y="62" font-size="8.6" font-weight="700" fill="#eef4fa" letter-spacing=".8" font-family="Segoe UI,Arial,sans-serif">FURY</text>' +
      '<rect x="47" y="67" width="52" height="1.8" rx=".9" fill="#ff6a4a"/>' +
      '<text x="47" y="77" font-size="5.2" fill="#8598ac" letter-spacing=".9" font-family="Segoe UI,Arial,sans-serif">ENGINE MANAGEMENT</text>' +
      '<rect x="164" y="39" width="26" height="10" rx="2.5" fill="#090e14" stroke="#586b7e" stroke-width="1"/>' +
      '<text x="177" y="46.2" text-anchor="middle" font-size="5" fill="#9cb0c3" letter-spacing=".5" font-family="Segoe UI,Arial,sans-serif">USB</text>' +
      '<circle cx="188" cy="78" r="2.8" fill="#39d98a"/>' +
      '<text x="188" y="86" text-anchor="middle" font-size="4.8" fill="#7f93a8" font-family="Segoe UI,Arial,sans-serif">STATUS</text>' +
      '<rect x="67" y="88" width="44" height="48" rx="6" fill="url(#devFuryConn)" stroke="#5e7286" stroke-width="1.2"/>' +
      '<rect x="71" y="92" width="36" height="40" rx="4" fill="none" stroke="#334454" stroke-width=".8"/>' +
      '<text x="89" y="101" text-anchor="middle" font-size="7.4" font-weight="700" fill="#cfdbe7" font-family="Segoe UI,Arial,sans-serif">A</text>' +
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
      '<text x="151" y="101" text-anchor="middle" font-size="7.4" font-weight="700" fill="#cfdbe7" font-family="Segoe UI,Arial,sans-serif">B</text>' +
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
          { key: 'conn:DTP', series: 'DTP', title: 'DTP', color: '#ffb454' }
        ];
        groups.forEach(function (g) {
          var list = all.filter(function (id) { return LIB[id].series === g.series && matchItem(id); });
          if (!list.length) return;
          total += list.length;
          sub += paletteSubgroupHtml(g.key, g.title, g.color, list, q);
        });
        var extras = all.filter(function (id) { return !LIB[id].series && matchItem(id); });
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
    updateWireHint();
    renderWireLib();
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
    if (state.palDrag) { e.preventDefault(); ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px'; }
  });
  document.addEventListener('drop', function (e) {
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
    return def.grid ? 16 : 15;
  }
  function compH(c) {
    var def = LIB[c.type];
    if (def.face && (def.table || def.grid)) {
      if (faceUsesGroups(def)) return Math.max(def.h, faceTableLayout(c, def).height);
      var n = compVisiblePins(c).length;
      return Math.max(def.h, 30 + n * pinRowStep(def) + 8);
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
    var charW = def.grid ? 4.7 : 4.3;
    var cap = def.grid ? 190 : 250;
    var minW = def.grid ? 128 : (def.tableW || 150);
    var nameLen = pinMaxNameLen(c) + (def.tableW ? 3 : 0);
    return Math.max(minW, Math.min(cap, Math.round(42 + nameLen * charW + 22)));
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
    var x = w - 8;
    if (faceUsesGroups(def)) {
      var lr = facePinRow(c, def, p.id);
      if (lr) return { x: Math.round(x), y: Math.round(lr.top + lr.h / 2) };
    }
    var idx = -1;
    compVisiblePins(c).forEach(function (vp, i) { if (vp.id === p.id) idx = i; });
    var y = 30 + Math.max(0, idx) * pinRowStep(def) - 2;
    return { x: Math.round(x), y: Math.round(y) };
  }
  function pinTermPosToward(c, p, towardX) {
    var def = LIB[c.type];
    var w = compW(c);
    var y;
    if (faceUsesGroups(def)) {
      var lr = facePinRow(c, def, p.id);
      y = lr ? lr.top + lr.h / 2 : 30;
    } else {
      var idx = -1;
      compVisiblePins(c).forEach(function (vp, i) { if (vp.id === p.id) idx = i; });
      y = 30 + Math.max(0, idx) * pinRowStep(def) - 2;
    }
    var left = towardX != null && towardX < c.x + w / 2;
    var x = left ? 2 : (w - 8);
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
          '• Тяните компонент — перемещение по полу.<br>• <b>Shift</b> + тяните — подъём по высоте.<br>• Тяните пустое место — вращение камеры.<br>• <b>Пробел</b> / СКМ — панорама, колесо — масштаб.<br>• Стрелки — сдвиг выбранного на 10.</div>');
      return;
    }
    el.innerHTML = '<div class="insp-empty">' +
      '<div class="insp-empty-ico">⌀</div>' +
      '<div class="insp-empty-title">Ничего не выбрано</div>' +
      '<div class="insp-empty-sub">Чтобы открыть свойства, нажмите ПКМ по компоненту, проводу или узлу жгута и выберите «Свойства». Клик по контакту — проложить провод.</div>' +
      '</div>';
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
        faceSideLegendHtml(c) +
        '<div class="view-arrow">' +
        '<svg viewBox="0 0 120 16" width="120" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M104 3l8 5-8 5"/><path d="M112 8H8M8 8l8-5M8 8l8 5" opacity=".55"/></svg>' +
        '<span>' + arrowTxt + '</span></div>' +
        '<button class="btn ghost wide" data-act="flipSide">Номера: ' + (vsf === 'front' ? 'спереди' : 'сзади') + '</button>' +
        faceInfo);
    } else if (def.custom) {
      var vs = c.viewSide || def.view || 'front';
      var pinIds = def.pins.map(function (p) { return { id: p.label || p.id }; });
      connBlock = section('Разъём',
        (def.photo ? '<img class="conn-photo" src="' + def.photo + '" alt="Фото разъёма">' : '') +
        '<div class="pinout-box">' + pinoutSVG(pinIds, def.rows, def.cols, vs, 28, 250, c.id) + '</div>' +
        '<button class="btn ghost wide" data-act="flipSide">Номера: ' + (vs === 'front' ? 'спереди' : 'сзади') + '</button>' +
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
    el.innerHTML =
      section('Провод', '<div class="kv"><span class="k">Номер</span><span class="v">' + esc(w.label || '—') + '</span></div>' +
        '<div class="kv"><span class="k">От</span><span class="v">' + esc(wireEndLabel(w.a)) + '</span></div>' +
        '<div class="kv"><span class="k">До</span><span class="v">' + esc(wireEndLabel(w.b)) + '</span></div>' +
        (twp ? '<div class="kv"><span class="k">Витая пара</span><span class="v">' + esc(twp.label || '—') + '</span></div>' : '') +
        '<div class="kv"><span class="k">Длина</span><span class="v">' + fmtN(len, 2) + ' м</span></div>' +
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
    el.innerHTML =
      section('Проект', '<input id="projTitle2" class="input" value="' + esc(project.title) + '">' +
        '<div class="row2">' + field('Автомобиль', '<input class="input" data-prop="car" value="' + esc(project.car || '') + '">') + field('Дата', '<input class="input" data-prop="date" value="' + esc(project.date || '') + '">') + '</div>' +
        field('Автор / сервис', '<input class="input" data-prop="author" value="' + esc(project.author || '') + '">') +
        field('Примечания', '<textarea class="textarea" data-prop="notes">' + esc(project.notes || '') + '</textarea>') +
        '<div class="field"><label class="check"><input type="checkbox" data-prop="snap"' + (project.snap ? ' checked' : '') + '> Привязка к сетке 10 px</label></div>') +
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
    if (t2) t2.addEventListener('input', function () { project.title = t2.value; $('#projTitle').value = t2.value; projectDirty = true; scheduleAutosave(); renderStatus(); });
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
  function renderBundleInspector(el, id) {
    var st = harnessStats().map[id];
    if (!st) { renderHarnessSettings(el); return; }
    var rows = st.wires.map(function (w) {
      return '<div class="pin-row"><span class="pn">' + esc(w.label || '—') + ' · ' + gaugeLabel(w.gauge) + '</span><span class="ps on">' + esc(wireName(w)) + '</span></div>';
    }).join('') || '<div class="spec-empty">Провода не назначены</div>';
    el.innerHTML =
      section('Жгут ' + bundleIndex(id),
        kv('От', nodeLabel(st.seg.a)) +
        kv('До', nodeLabel(st.seg.b)) +
        kv('Длина', fmtN(st.length, 2) + ' м') +
        kv('Проводов', st.count) +
        kv('Сечение, мм²', fmtN(st.area, 1)) +
        kv('Труба', st.tube ? 'Ø' + st.tube + ' мм' : '—')) +
      section('Провода в жгуте', rows) +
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
        faceSideLegendHtml(c) +
        '<button class="btn ghost wide" data-act="flipSide">Номера: ' + (vsh === 'front' ? 'спереди' : 'сзади') + '</button>' +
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
    var totalLen = 0;
    hs.list.forEach(function (st) { totalLen += st.length; });
    el.innerHTML =
      section('Лист жгутов',
        kv('Узлов', project.components.length) +
        kv('Участков жгута', hs.list.length) +
        kv('Длина жгутов', fmtN(totalLen, 2) + ' м') +
        kv('Проводов в жгутах', hs.routed + ' из ' + project.wires.length)) +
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

  var inspectorBound = false;
  function bindInspectorEvents() {
    if (inspectorBound) return;
    inspectorBound = true;
    var ins = $('#inspector');
    ins.addEventListener('focusin', function (e) {
      var t = e.target;
      if ((t.hasAttribute('data-prop') || t.hasAttribute('data-pin-name')) && !t.dataset.session) { t.dataset.session = '1'; pushHistory(); }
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
      else if (act === 'wireOffset0') { var w = wireById(Object.keys(state.sel)[0]); if (w) { pushHistory(); w.offset = 0; renderAll(); } }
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
    var t = e.target, p = t.dataset.prop;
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
      if (p === 'car' || p === 'author' || p === 'date' || p === 'notes' || p === 'title') project[p] = t.value;
      else if (p === 'snap') project.snap = t.checked;
      else if (p === 'scale' || p === 'margin' || p === 'minOrder') project[p] = parseFloat(t.value) || 0;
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
      if (d.grid) return { w: d.w || 140, h: d.h || 90 };
      var rows = d.pins ? d.pins.length : 4;
      return { w: d.w || 150, h: Math.max(d.h || 0, 30 + rows * 15 + 8) };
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
      return { x: c.x + b.w - 8, y: c.y + 30 + idx * 15 - 2 };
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
      s += '<text x="' + round1(c.x + 8) + '" y="' + round1(c.y + fsRef * 1.25) + '" fill="#e8eff7" font-family="Segoe UI,Arial,sans-serif" font-size="' + fsRef + '" font-weight="700">' + esc(c.ref || '') + '</text>';
      if (c.name) s += '<text x="' + round1(c.x + 8) + '" y="' + round1(c.y + fsRef * 2.3) + '" fill="#93a6ba" font-family="Segoe UI,Arial,sans-serif" font-size="' + fsName + '">' + esc(String(c.name).slice(0, 18)) + '</text>';
    });
    s += '</svg>';
    return s;
  }
  function saveProject(opts) {
    opts = opts || {};
    var name = (project.title || '').trim() || 'Новый проект';
    if (project.title !== name) { project.title = name; $('#projTitle').value = name; }
    var recs = loadProjectRecords();
    var rec = findProjectRecord(recs, currentProjectId);
    var now = new Date().toISOString();
    var isNew = false;
    if (!rec) {
      isNew = true;
      rec = { id: uid('p'), created: now, preview: null };
      recs.unshift(rec);
    }
    var data = cloneData(project);
    rec.title = name;
    rec.car = project.car || '';
    rec.author = project.author || '';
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
    if (!projectDirty && currentProjectId) return false;
    if (!currentProjectId && !project.components.length && !project.wires.length) return false;
    saveProject({ notify: false });
    return true;
  }
  function createNewProject(title) {
    saveCurrentIfNeeded();
    var recs = loadProjectRecords();
    var nm = uniqueProjectTitle((title || '').trim() || 'Новый проект', recs);
    project = newProject();
    project.title = nm;
    $('#projTitle').value = nm;
    state.sel = {}; state.wireDraft = null; state.harnessDraft = null; state.hover = null; state.spaceDown = false;
    state.viewMode = 'schem';
    document.querySelectorAll('.view-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.view === 'schem'); });
    document.body.classList.remove('mode-harness', 'mode-3d');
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
    project = obj;
    if (!project.wires) project.wires = [];
    if (project.snap === undefined) project.snap = true;
    migrateProject();
    state.sel = {}; state.wireDraft = null; state.harnessDraft = null; state.hover = null;
    state.viewMode = 'schem';
    document.querySelectorAll('.view-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.view === 'schem'); });
    document.body.classList.remove('mode-harness', 'mode-3d');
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
    saveFile(projName() + '.swproj', JSON.stringify(project, null, 2), 0);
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
    var txt = 'Текущий проект: <b>' + esc(project.title || 'Новый проект') + '</b>';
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
  function migrateProject() {
    var changed = 0;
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
    PX + '.s-text{fill:#1a1f26;font-size:9px;font-family:Segoe UI,sans-serif;font-weight:600}' +
    PX + '.s-text-sm{fill:#3a444d;font-size:7.5px;font-family:Segoe UI,sans-serif}' +
    PX + '.s-hint{font-size:9px;fill:#5d6a74}' +
    PX + '.pin-dot{fill:#ffffff;stroke:#b34700;stroke-width:1.4}' +
    PX + '.pin-lbl{fill:#3a444d;font-size:7.5px;font-family:Segoe UI,sans-serif}' +
    PX + '.panel-bg{fill:#ffffff;stroke:#1a1f26;stroke-width:1.2}' +
    PX + '.panel-sep{stroke:#b9c4cf}' +
    PX + '.panel-ref{fill:#11161c;font-size:11px;font-weight:700;font-family:Segoe UI,sans-serif}' +
    PX + '.panel-name{fill:#4a5560;font-size:8.5px;font-family:Segoe UI,sans-serif}' +
    PX + '.panel-num{fill:#4a5560;font-size:8px;font-family:Segoe UI,sans-serif}' +
    PX + '.panel-pinname{fill:#1a1f26;font-size:8.5px;font-family:Segoe UI,sans-serif}' +
    PX + '.panel-leader{stroke:#9aa5b0}' +
    PX + '.c-name{fill:#11161c;font-size:10.5px;font-family:Segoe UI,sans-serif;font-weight:600}' +
    PX + '.c-name-bg{fill:#ffffff}' +
    PX + '.c-ref{fill:#4a5560;font-size:9px;font-family:Segoe UI,sans-serif}' +
    PX + '.wire .hit{stroke:none;fill:none}' +
    PX + '.wire .halo{stroke:none;fill:none}' +
    PX + '.wire .line{fill:none;stroke-linecap:round;stroke-linejoin:round}' +
    PX + '.wire .line2{fill:none;stroke-linecap:butt}' +
    PX + '.wire .wlabel-bg{fill:#ffffff;stroke:#9aa5b0}' +
    PX + '.wire .wlabel{fill:#11161c;font-size:8.5px;font-family:Segoe UI,sans-serif}';

  function buildPrintSVG() {
    var bb = contentBBox();
    if (!bb) { bb = { x: 0, y: 0, w: 600, h: 400 }; }
    var pad = 44;
    var x0 = Math.floor(bb.x - pad), y0 = Math.floor(bb.y - pad);
    var W = Math.max(300, Math.ceil(bb.w + pad * 2)), H = Math.max(200, Math.ceil(bb.h + pad * 2));
    var wires = project.wires.map(function (w) { return wireSVG(w, true); }).join('');
    var comps = project.components.map(function (c) { return compSVG(c, true); }).join('');
    var titleEl = '<text x="' + (bb.x + pad) + '" y="' + (bb.y - 18) + '" style="font-family:Segoe UI,sans-serif;font-size:13px;font-weight:700;fill:#1a1f26">' + esc(project.title || '') + (project.car ? ' — ' + esc(project.car) : '') + '</text>';
    var metaEl = '<text x="' + (bb.x + bb.w + pad - 8) + '" y="' + (bb.y - 18) + '" text-anchor="end" style="font-family:Segoe UI,sans-serif;font-size:10px;fill:#4a5560">' + new Date().toLocaleDateString() + (project.author ? ' · ' + esc(project.author) : '') + '</text>';

    var sum = wireSummary();
    var lines = sum.groups.map(function (g) {
      return 'ПВАМ ' + gaugeLabel(g.gauge) + ' · ' + g.colorName + ' — ' + g.count + ' шт · ' + fmtN(g.meters, 1) + ' м · ' + fmtN(g.cost, 0) + ' ₽';
    });
    var extraH = lines.length ? 34 + lines.length * 13 : 0;
    var H2 = H + extraH;
    var summaryEl = '';
    if (lines.length) {
      var sy = bb.y + bb.h + 46;
      summaryEl += '<text x="' + (bb.x + pad) + '" y="' + sy + '" style="font-family:Segoe UI,sans-serif;font-size:11px;font-weight:700;fill:#1a1f26">Материалы проводки</text>';
      lines.forEach(function (l, i) {
        summaryEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 15 + i * 13) + '" style="font-family:Segoe UI,sans-serif;font-size:9px;fill:#2a3138">' + esc(l) + '</text>';
      });
      summaryEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 17 + lines.length * 13) + '" style="font-family:Segoe UI,sans-serif;font-size:9.5px;font-weight:700;fill:#1a1f26">Итого: ' + fmtN(sum.meters, 1) + ' м · ' + fmtN(sum.cost, 0) + ' ₽' + (sum.purchase > sum.cost + 0.5 ? ' (с мин. заказом ' + fmtN(sum.purchase, 0) + ' ₽)' : '') + '</text>';
      summaryEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 31 + lines.length * 13) + '" style="font-family:Segoe UI,sans-serif;font-size:8px;fill:#5a6570">ПВАМ, медь, ПВХ · цены snabcable.ru на ' + WIRE_PRICE_DATE + ' · запас ' + (project.margin == null ? 15 : project.margin) + '% · масштаб ' + (project.scale == null ? 5 : project.scale) + ' мм/px</text>';
    }

    return '<svg class="print-svg" xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H2 + '" viewBox="' + x0 + ' ' + y0 + ' ' + W + ' ' + H2 + '">' +
      '<style>' + PRINT_CSS + '</style>' +
      '<rect class="sheet" x="' + x0 + '" y="' + y0 + '" width="' + W + '" height="' + H2 + '"/>' +
      titleEl + metaEl +
      wires + comps + summaryEl +
      '</svg>';
  }
  var HARNESS_PRINT_CSS =
    '.h-print .h-node rect{fill:#ffffff;stroke:#1a1f26;stroke-width:1.2}' +
    '.h-print .h-ref{fill:#11161c;font-size:11px;font-weight:700;font-family:Segoe UI,sans-serif}' +
    '.h-print .h-name{fill:#4a5560;font-size:8.5px;font-family:Segoe UI,sans-serif}' +
    '.h-print .h-seg{stroke:#1a1f26;stroke-linecap:round;fill:none}' +
    '.h-print .h-point circle.core{fill:#ffffff;stroke:#b34700;stroke-width:2}' +
    '.h-print .h-point circle.dot{fill:#b34700}' +
    '.h-print .h-badge rect{fill:#ffffff;stroke:#9aa5b0}' +
    '.h-print .h-badge text{fill:#11161c;font-size:8.5px;font-family:Segoe UI,sans-serif}' +
    '.h-print .h-conn-ab{fill:#3a444d;font-size:7.4px;font-family:Segoe UI,sans-serif}' +
    '.h-print .h-conn-title{fill:#11161c;font-size:10px;font-weight:600;font-family:Segoe UI,sans-serif}' +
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
    var segs = stats.list.map(function (st) { return hSegSVG(st, true); }).join('');
    var nodes = hNodes().map(function (n) { return hNodeSVG(n, true); }).join('');
    var titleEl = '<text x="' + (bb.x + pad) + '" y="' + (bb.y - 18) + '" style="font-family:Segoe UI,sans-serif;font-size:13px;font-weight:700;fill:#1a1f26">' + esc(project.title || '') + ' — жгуты' + (project.car ? ' · ' + esc(project.car) : '') + '</text>';
    var metaEl = '<text x="' + (bb.x + bb.w + pad - 8) + '" y="' + (bb.y - 18) + '" text-anchor="end" style="font-family:Segoe UI,sans-serif;font-size:10px;fill:#4a5560">' + new Date().toLocaleDateString() + (project.author ? ' · ' + esc(project.author) : '') + '</text>';

    var rows = stats.list.map(function (st, i) {
      return 'Ж' + (i + 1) + ' · ' + nodeLabel(st.seg.a) + ' → ' + nodeLabel(st.seg.b) + ' — ' + fmtN(st.length, 2) + ' м · ' + st.count + ' пров. · ' + (st.tube ? 'Ø' + st.tube + ' мм' : '—');
    });
    var total = 0;
    stats.list.forEach(function (st) { total += st.length; });
    var extraH = rows.length ? 34 + (rows.length + 2) * 13 : 0;
    var H2 = H + extraH;
    var tableEl = '';
    if (rows.length) {
      var sy = bb.y + bb.h + 46;
      tableEl += '<text x="' + (bb.x + pad) + '" y="' + sy + '" style="font-family:Segoe UI,sans-serif;font-size:11px;font-weight:700;fill:#1a1f26">Жгуты</text>';
      rows.forEach(function (l, i) {
        tableEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 15 + i * 13) + '" style="font-family:Segoe UI,sans-serif;font-size:9px;fill:#2a3138">' + esc(l) + '</text>';
      });
      tableEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 17 + rows.length * 13) + '" style="font-family:Segoe UI,sans-serif;font-size:9.5px;font-weight:700;fill:#1a1f26">Итого жгутов: ' + fmtN(total, 2) + ' м · узлов ' + project.components.length + '</text>';
      tableEl += '<text x="' + (bb.x + pad) + '" y="' + (sy + 31 + rows.length * 13) + '" style="font-family:Segoe UI,sans-serif;font-size:8px;fill:#5a6570">Масштаб ' + (project.scale == null ? 5 : project.scale) + ' мм/px · запас на провод ' + (project.margin == null ? 15 : project.margin) + '%</text>';
    }

    return '<svg class="print-svg h-print" xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H2 + '" viewBox="' + x0 + ' ' + y0 + ' ' + W + ' ' + H2 + '">' +
      '<style>' + PRINT_CSS + HARNESS_PRINT_CSS + '</style>' +
      '<rect class="sheet" x="' + x0 + '" y="' + y0 + '" width="' + W + '" height="' + H2 + '"/>' +
      bg + segs + nodes +
      titleEl + metaEl + tableEl +
      '</svg>';
  }
  function buildCurrentSVG() {
    return state.viewMode === 'harness' ? buildHarnessSVG() : buildPrintSVG();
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
        HOST.call('png', { name: projName() + '.png', dataUrl: cnv.toDataURL('image/png') }).then(function (p) {
          if (p) toast('Экспорт: ' + basename(p), 'ok');
        }).catch(function (e) { if (e.message !== 'Отменено') toast(e.message, 'err'); });
      } else {
        var a = document.createElement('a');
        a.download = projName() + '.png'; a.href = cnv.toDataURL('image/png'); a.click();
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
    HOST.call('pdf', { name: projName() + '.pdf' }).then(function (p) {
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
    state.viewMode = m;
    if (m === 'harness') ensureHarness();
    if (m === '3d') d3Ensure();
    document.querySelectorAll('.view-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.view === m); });
    document.body.classList.toggle('mode-harness', m === 'harness');
    document.body.classList.toggle('mode-3d', m === '3d');
    state.sel = {};
    state.wireDraft = null;
    state.harnessDraft = null;
    closeHPinout();
    setTool('select');
    var wt = document.querySelector('.tool-btn[data-tool="wire"]');
    if (wt) wt.title = m === 'harness' ? 'Жгут (W)' : 'Провод (W)';
    renderAll();
    setTimeout(fitView, 40);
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
    $('#btnPaths').classList.toggle('active', !!state.showWirePaths);
    renderAll();
  });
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
    project.title = $('#projTitle').value;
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
    if (!g) { closeCompMenu(); return; }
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
      if (state.harnessDraft) { state.harnessDraft = null; renderOverlay(); }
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
    svg: buildPrintSVG,
    harnessSvg: buildHarnessSVG,
    harness: harnessStats
  };
  function renderAll() {
    renderPalette();
    renderCanvas();
    renderInspector();
    renderStatus();
    updateHistoryButtons();
  }
  function init() {
    bindInspectorEvents();
    loadCustomTypes();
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
