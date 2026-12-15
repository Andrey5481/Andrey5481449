/* SportWire Studio — редактор схем электропроводок */

(function () {
  'use strict';

  var SVGNS = 'http://www.w3.org/2000/svg';
  var KEY = 'sportwire.autosave.v1';
  var GRID = 10;

  function $(s) { return document.querySelector(s); }
  function esc(t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function snap(v) { return Math.round(v / GRID) * GRID; }
  function uid(p) { var r = Math.random().toString(36).slice(2, 8); return (p || 'c') + r + (Date.now() % 10000).toString(36); }
  function round1(n) { return Math.round(n * 10) / 10; }

  /* ===================== state ===================== */
  var project = newProject();
  var state = {
    tool: 'select',
    viewMode: 'schem',
    zoom: 1,
    pan: { x: 80, y: 80 },
    sel: {},
    hStack: [],
    hIndex: -1,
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
    if (!h.nodes) h.nodes = [];
    if (!h.segments) h.segments = [];
    var missing = [];
    project.components.forEach(function (c) { if (!h.pos[c.id]) missing.push(c); });
    if (missing.length) {
      var cols = 4, x0 = 120, y0 = 120, dx = 220, dy = 120;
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
      var a = hNodeById(s.a), b = hNodeById(s.b);
      map[s.id] = { id: s.id, seg: s, wires: [], count: 0, area: 0, tube: 0, length: a && b ? Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2)) * plan / 1000 : 0 };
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
  function faceIllo(c, def, inPrint) {
    var ink = inPrint ? '#1a2026' : '#dbe4ee';
    var line = inPrint ? '#6f7c89' : '#48545f';
    var g = '<g>';
    [['A', 24], ['B', 272]].forEach(function (f) {
      var fx = f[1];
      g += '<rect x="' + fx + '" y="58" width="224" height="232" rx="20" fill="none" stroke="' + line + '" stroke-width="1.6"/>';
      g += '<rect x="' + (fx + 92) + '" y="52" width="40" height="12" rx="4" fill="none" stroke="' + line + '" stroke-width="1.6"/>';
      g += '<text x="' + (fx + 112) + '" y="284" text-anchor="middle" fill="' + ink + '" font-size="12" font-weight="600" font-family="Segoe UI,sans-serif">' + f[0] + '</text>';
    });
    def.pins.forEach(function (p) {
      g += '<circle class="face-cavity" data-fpin="' + c.id + ':' + p.id + '" cx="' + p.x + '" cy="' + p.y + '" r="7.4" fill="#0b1118" stroke="' + (p.color || '#5a6673') + '" stroke-width="2.2"/>';
      g += '<text x="' + p.x + '" y="' + (p.y + 2.4) + '" text-anchor="middle" fill="' + ink + '" font-size="6.8" font-family="Segoe UI,sans-serif">' + esc(p.label) + '</text>';
    });
    g += '</g>';
    return g;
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
    var def = LIB[c.type], lay = def.layout;
    var w = compW(c), h = compH(c);
    var ink = inPrint ? '#1a2026' : '#dbe4ee';
    var line = inPrint ? '#6f7c89' : '#48545f';
    var bg = inPrint ? 'none' : 'rgba(13,20,27,.35)';
    if (noTable) return gridIllo(c, def, inPrint);
var s = '<g class="comp panel face-card' + '" data-comp="' + c.id + '" transform="translate(' + c.x + ',' + c.y + ')">';
    var top = 0;
    if (c.showPin) {
      var sc = 0.7, iw = Math.round(lay.hw * sc), ih = Math.round(lay.hh * sc);
      s += '<g transform="translate(0,' + (-ih - 8) + ')">';
      s += '<rect x="0" y="0" width="' + iw + '" height="' + ih + '" rx="5" fill="' + (inPrint ? 'none' : 'rgba(255,255,255,.02)') + '" stroke="' + line + '" stroke-width="1"/>';
      s += '<g transform="translate(' + (-lay.hx * sc) + ',' + (-lay.hy * sc) + ') scale(' + sc + ')">' + gridIllo(c, def, inPrint) + '</g>';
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
    if (!inPrint) s += '';
    s += '</g>';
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
    var s = '<g class="comp panel face-card' + '" data-comp="' + c.id + '" transform="translate(' + c.x + ',' + c.y + ')">';
    var top = 0;
    if (c.showPin) {
      var sc = 0.55, iw = Math.round(472 * sc), ih = Math.round(238 * sc);
      s += '<g transform="translate(0,' + (-ih - 8) + ')">';
      s += '<rect x="0" y="0" width="' + iw + '" height="' + ih + '" rx="5" fill="' + (inPrint ? 'none' : 'rgba(255,255,255,.02)') + '" stroke="' + line + '" stroke-width="1"/>';
      s += '<g transform="translate(' + (-24 * sc) + ',' + (-52 * sc) + ') scale(' + sc + ')">' + faceIllo(c, def, inPrint) + '</g>';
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
    var visRowsEnd = 30 + compVisiblePins(c).length * pinRowStep(def) - 9;
    if (visRowsEnd > 24 && visRowsEnd < h) {
      s += '<line x1="38" y1="24" x2="38" y2="' + visRowsEnd + '" stroke="' + line + '" stroke-width="1.3"/>';
    } else {
      s += '<line x1="38" y1="24" x2="38" y2="' + h + '" stroke="' + line + '" stroke-width="1.3"/>';
    }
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
    if (!inPrint) s += '';
    s += '</g>';
    return s;
  }
  function panelSVG(c, inPrint) {
    var def = LIB[c.type];
    if (def.face) return facePanelSVG(c, inPrint);
    var w = def.w, h = def.h;
    var s = '<g class="comp panel" data-comp="' + c.id + '" transform="translate(' + c.x + ',' + c.y + ')">';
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
    var s = '<g class="comp" data-comp="' + c.id + '" transform="translate(' + c.x + ',' + c.y + ')">';
    s += '<g transform="rotate(' + (c.rot || 0) + ' ' + (def.w / 2) + ' ' + (def.h / 2) + ')">';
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

  function wireSVG(w, inPrint) {
    var pts = routeEndpoints(w);
    if (!pts.length) return '';
    var d = roundedPath(pts);
    var sel = !inPrint && state.sel[w.id];
    var sw = strokeFor(w.gauge);
    var cls = 'wire' + (sel ? ' selected' : '');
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
      s += '<g transform="translate(' + MidPt(pts) + ')"><rect class="wlabel-bg" x="-11" y="-8" width="22" height="14" rx="3"/><text class="wlabel" x="0" y="1.5" text-anchor="middle">' + esc(w.label) + '</text></g>';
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
    var pic = '';
    var hasPic = hdef.face || hdef.photo;
    var upH = 0;
    if (cc.showPhoto && (cc.photo || hdef.photo)) {
      var phUrl = cc.photo || hdef.photo;
      pic += '<image href="' + phUrl + '" x="-65" y="-92" width="130" height="80" preserveAspectRatio="xMidYMid meet"/>';
      upH = 88;
    }
    if (cc.showPin && (hdef.face || hdef.grid)) {
      var ih = '<svg x="-30" y="' + (-(upH + 34)) + '" width="60" height="56" viewBox="0 0 40 34">' + hdef.icon() + '</svg>';
      pic += ih;
      upH += 42;
    } else if (hdef.face) {
      pic = '<svg x="-66" y="-13" width="30" height="26" viewBox="0 0 40 34">' + hdef.icon() + '</svg>' + pic;
    } else if (hdef.photo) {
      pic = '<image href="' + (cc.photo || hdef.photo) + '" x="-66" y="-13" width="30" height="26" preserveAspectRatio="xMidYMid slice"/>' + pic;
    }
    if (name.length > (hasPic ? 14 : 20)) name = name.slice(0, hasPic ? 13 : 19) + '…';
    var w = 140, hgt = 46;
    var tx = hasPic ? 10 : 0;
    return '<g class="h-node' + (sel ? ' selected' : '') + '" data-hnode="' + n.id + '" transform="translate(' + n.x + ',' + n.y + ')">' +
      '<rect x="' + (-w / 2) + '" y="' + (-hgt / 2) + '" width="' + w + '" height="' + hgt + '" rx="8"/>' +
      pic +
      '<text class="h-ref" x="' + tx + '" y="-3" text-anchor="middle">' + esc(ref) + '</text>' +
      '<text class="h-name" x="' + tx + '" y="12" text-anchor="middle">' + esc(name) + '</text></g>';
  }
  function hSegSVG(st, inPrint) {
    var a = hNodeById(st.seg.a), b = hNodeById(st.seg.b);
    if (!a || !b) return '';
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
    renderStatus();
  }
  function harnessBBox() {
    var h = ensureHarness();
    var minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    if (h.bg && h.showBg !== false) {
      minx = h.bgX; miny = h.bgY; maxx = h.bgX + h.bgW; maxy = h.bgY + h.bgH;
    }
    hNodes().forEach(function (n) {
      minx = Math.min(minx, n.x - 80); maxx = Math.max(maxx, n.x + 80);
      miny = Math.min(miny, n.y - 34); maxy = Math.max(maxy, n.y + 34);
    });
    if (minx === Infinity) return null;
    return { x: minx, y: miny, w: maxx - minx, h: maxy - miny };
  }

  function renderCanvas() {
    if (state.viewMode === 'harness') { renderHarness(); return; }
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
      var ha = hNodeById(state.harnessDraft.a);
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
    var ind = $('#statSave'); ind.textContent = 'Сохранено локально'; ind.className = 'save-ind saved';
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
    if (keys.length) { setRightTab('props'); document.body.classList.add('right-open'); }
  }

  /* ===================== history / persistence ===================== */
  function pushHistory() {
    state.hStack = state.hStack.slice(0, state.hIndex + 1);
    state.hStack.push(serialize());
    if (state.hStack.length > 80) state.hStack.shift();
    state.hIndex = state.hStack.length - 1;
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
    state.hStack.push(state.preDrag);
    state.hStack.push(serialize());
    if (state.hStack.length > 81) state.hStack.splice(0, state.hStack.length - 81);
    state.hIndex = state.hStack.length - 1;
    state.preDrag = null;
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
    if (project.harness) {
      var gone = {};
      keys.forEach(function (k) { if (k[0] === 'c') gone[k] = true; });
      project.harness.segments = project.harness.segments.filter(function (s) { return !gone[s.a] && !gone[s.b]; });
      Object.keys(gone).forEach(function (id) { delete project.harness.pos[id]; });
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
  function nudge(dx, dy) {
    if (state.viewMode === 'harness') return;
    var comps = project.components.filter(function (c) { return state.sel[c.id]; });
    if (!comps.length) return;
    pushHistory();
    comps.forEach(function (c) { c.x += dx; c.y += dy; });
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
      comps.forEach(function (c) { c.x = ref - (kind === 'left' ? 0 : kind === 'right' ? LIB[c.type].w : LIB[c.type].w / 2); });
    } else {
      var refy = kind === 'bottom' ? Math.max.apply(null, comps.map(function (c) { return c.y + LIB[c.type].h; }))
        : kind === 'middle' ? (comps.map(function (c) { return c.y + LIB[c.type].h / 2; }).reduce(function (a, b) { return a + b; }, 0) / comps.length)
        : Math.min.apply(null, comps.map(function (c) { return c.y; }));
      comps.forEach(function (c) { c.y = refy - (kind === 'top' ? 0 : kind === 'bottom' ? LIB[c.type].h : LIB[c.type].h / 2); });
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
    var bb = state.viewMode === 'harness' ? harnessBBox() : contentBBox();
    var rect = board.getBoundingClientRect();
    if (!bb) { state.zoom = 1; state.pan = { x: rect.width / 2 - 200, y: rect.height / 2 - 120 }; refreshTransform(); renderStatus(); return; }
    var zoom = clamp(Math.min(rect.width / (bb.w + 80), rect.height / (bb.h + 80)), 0.2, 1.4);
    state.zoom = zoom;
    state.pan = { x: (rect.width - bb.w * zoom) / 2 - bb.x * zoom, y: (rect.height - bb.h * zoom) / 2 - bb.y * zoom };
    refreshTransform(); renderStatus();
  }
  function contentBBox() {
    if (!project.components.length) return null;
    var minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    project.components.forEach(function (c) {
      var cw = compW(c), ch = compH(c);
      if (c.x < minx) minx = c.x; if (c.y < miny) miny = c.y;
      if (c.x + cw > maxx) maxx = c.x + cw; if (c.y + ch > maxy) maxy = c.y + ch;
    });
    return { x: minx, y: miny, w: maxx - minx, h: maxy - miny };
  }
  function centerOn(id) {
    var c = compById(id) || null;
    var rect = board.getBoundingClientRect();
    if (c) {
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
          var idx = -1;
          compVisiblePins(c).forEach(function (vp, ii) { if (vp.id === p.id) idx = ii; });
          var y0 = c.y + 30 + Math.max(0, idx) * pinRowStep(def) - 8;
          var y1 = y0 + pinRowStep(def);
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
    if (state.viewMode === 'harness') { harnessDown(e); return; }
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
    if (compEl) {
      var id = compEl.dataset.comp;
      if (!state.sel[id]) { if (!e.shiftKey) state.sel = {}; state.sel[id] = true; renderCanvas(); }
      setRightTab('props');
      document.body.classList.add('right-open');
      startCompDrag(e);
      return;
    }
    if (wireEl) {
      var wid = wireEl.dataset.wire;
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
      setRightTab('props');
      document.body.classList.add('right-open');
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

  /* ---------- harness interactions ---------- */
  function startHarnessDrag(e, id) {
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
    pushHistory();
    segs.push({ id: uid('hs'), a: a, b: b });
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
    state.sel = {};
    state.harnessDraft = null;
    renderHarness();
    renderInspector();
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
    project.wires.push({ id: uid('w'), a: { c: d.a.c, p: d.a.p }, b: { c: cid, p: pid }, color: currentWireColor(), color2: state.wireColor2, colorName: state.wireColorName, gauge: currentWireGauge(), label: nextWireLabel(), offset: 0 });
    state.wireDraft = null;
    renderCanvas();
  }
  function finishWireToWire(tw, wpt) {
    var d = state.wireDraft;
    if (!d) return false;
    var raw = routePoints(tw);
    var near = raw.length ? nearestOnPolyline(raw, wpt) : null;
    if (!near) { state.wireDraft = null; state.wireTarget = null; renderOverlay(); return false; }
    pushHistory();
    project.wires.push({
      id: uid('w'), a: { c: d.a.c, p: d.a.p }, b: { w: tw.id, x: round1(near.pt.x), y: round1(near.pt.y) },
      color: currentWireColor(), color2: state.wireColor2, colorName: state.wireColorName,
      gauge: currentWireGauge(), label: nextWireLabel(), offset: 0
    });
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
    $('#statCoords').textContent = 'x ' + Math.round(w.x) + ' · y ' + Math.round(w.y);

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
    } else if (d.type === 'comp') {
      var dx = w.x - d.last.x, dy = w.y - d.last.y;
      d.last = w;
      if (!d.moved && (Math.abs(w.x - d.start.x) > 1 || Math.abs(w.y - d.start.y) > 1)) d.moved = true;
d.comps.forEach(function (c) {
        c.x = c.x + dx;
        c.y = c.y + dy;
      });
      d.comps.forEach(function (c) {
        var g = layerComps().querySelector('g[data-comp="' + c.id + '"]');
        if (g) g.setAttribute('transform', 'translate(' + c.x + ',' + c.y + ')');
      });
      var touch = {};
      project.wires.forEach(function (wi) { if (d.touchmap && d.touchmap[wi.id] && !touch[wi.id]) touch[wi.id] = true; });
      for (var ti = 0; ti < project.wires.length; ti++) {
        var ww = project.wires[ti];
        if (d.comps.some(function (c) { return ww.a.c === c.id || ww.b.c === c.id; })) touch[ww.id] = true;
      }
      d.touchmap = touch;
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
    if (state.viewMode === 'harness') {
      if (d.type === 'hnode' && d.moved) recordDrag();
      state.drag = null;
      renderHarness();
      renderInspector();
      return;
    }
    if (d.type === 'marquee') {
      var x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
      state.sel = {};
      if (x1 - x0 > 4 || y1 - y0 > 4) {
        project.components.forEach(function (c) {
          if (c.x < x1 && c.x + compW(c) > x0 && c.y < y1 && c.y + compH(c) > y0) state.sel[c.id] = true;
        });
      }
      if (e.shiftKey) {
        // merge not implemented; keep
      }
      if (Object.keys(state.sel).length) { setRightTab('props'); document.body.classList.add('right-open'); }
      else document.body.classList.remove('right-open');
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
    if (state.viewMode === 'harness') return;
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
  function paletteSVG(type) {
    var def = LIB[type];
    if (def.icon) return '<svg viewBox="0 0 40 34" preserveAspectRatio="xMidYMid meet">' + def.icon() + '</svg>';
    return '<svg viewBox="0 0 ' + def.w + ' ' + def.h + '" preserveAspectRatio="xMidYMid meet">' + def.sym({ type: type, rot: 0, x: 0, y: 0 }, def) + '</svg>';
  }
function renderDevices() {
    var el = $('#palette');
    var html = '<div class="cat"><div class="cat-title">Устройства</div><div class="pal-grid">';
    html += '<div class="pal-item" draggable="true" data-type="pdm30" title="Клик — добавить на канву">' + paletteSVG('pdm30') + '<div class="pal-name">PDM30</div></div>';
    html += '<div class="pal-item" draggable="true" data-type="fury" title="Клик — добавить на канву">' + paletteSVG('fury') + '<div class="pal-name">G4X Fury</div></div>';
    html += '</div></div>';
    el.innerHTML = html;
  }
  function renderPalette() {
    var q = ($('#search').value || '').trim().toLowerCase();
    var el = $('#palette');
    var tabEl = document.querySelector('.side.left .side-tab.active');
    var tab = tabEl ? tabEl.dataset.tab : 'lib';
    if (tab === 'wires') { renderWireLib(); return; }
    if (tab === 'devices') { renderDevices(); return; }
    var html = '<button class="btn ghost wide" id="btnNewType" style="margin:2px 2px 8px">+ Свой компонент</button>';
    var any = false;
    CAT_ORDER.forEach(function (cat) {
      var list = Object.keys(LIB).filter(function (id) {
        return LIB[id].custom && LIB[id].cat === cat && (!q || (LIB[id].name + ' ' + LIB[id].short + ' ' + id).toLowerCase().indexOf(q) >= 0);
      });
      if (!list.length) return;
      any = true;
      html += '<div class="cat"><div class="cat-title">' + cat + '</div><div class="pal-grid">';
      list.forEach(function (id) {
        var del = LIB[id].custom ? '<button class="pal-del" data-del-type="' + id + '" title="Удалить свой компонент">×</button>' : '';
        html += '<div class="pal-item" draggable="true" data-type="' + id + '" title="Клик — добавить, перетащить — на канву">' +
          paletteSVG(id) + del + '<div class="pal-name">' + esc(LIB[id].name) + '</div></div>';
      });
      html += '</div></div>';
    });
    if (!any) html += '<div class="pal-empty">' + (q ? 'Ничего не найдено' : 'Своих компонентов пока нет — нажмите «+ Свой компонент».') + '</div>';
    el.innerHTML = html;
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
    var minW = def.grid ? 128 : 150;
    return Math.max(minW, Math.min(cap, Math.round(42 + pinMaxNameLen(c) * charW + 22)));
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
    var idx = -1;
    compVisiblePins(c).forEach(function (vp, i) { if (vp.id === p.id) idx = i; });
    var y = 30 + Math.max(0, idx) * pinRowStep(def) - 2;
    return { x: Math.round(x), y: Math.round(y) };
  }
  function pinTermPosToward(c, p, towardX) {
    var def = LIB[c.type];
    var w = compW(c);
    var idx = -1;
    compVisiblePins(c).forEach(function (vp, i) { if (vp.id === p.id) idx = i; });
    var y = 30 + Math.max(0, idx) * pinRowStep(def) - 2;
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
    div.innerHTML = '<div class="pin-note-title">Контакт ' + esc((found.label || found.id)) + ' — ' + esc(found.name || '') + '</div>' + esc(found.note);
    row.parentNode.insertBefore(div, row.nextSibling);
  }
function renderInspector() {
    var el = $('#inspector');
    if (state.rightTab === 'checks') { renderChecks(); return; }
    if (state.rightTab === 'spec') { renderSpec(); return; }
    var count = Object.keys(state.sel).length;
    if (count > 0) document.body.classList.add('right-open'); else document.body.classList.remove('right-open');
    if (state.viewMode === 'harness') { renderHarnessInspector(el); return; }
    if (count === 1) {
      var id = Object.keys(state.sel)[0];
      if (id && id[0] === 'w') renderWireInspector(el, id);
      else renderCompInspector(el, id);
    } else if (count > 1) renderMultiInspector(el);
    else renderEmptyInspector(el);
  }
  function renderEmptyInspector(el) {
    el.innerHTML = '<div class="insp-empty">' +
      '<div class="insp-empty-ico">⌀</div>' +
      '<div class="insp-empty-title">Ничего не выбрано</div>' +
      '<div class="insp-empty-sub">Кликните по компоненту на канве, чтобы увидеть и изменить его свойства. Клик по контакту — проложить провод.</div>' +
      '</div>';
  }
  function renderCompInspector(el, id) {
    var c = compById(id); if (!c) { renderProjectInspector(el); return; }
    var def = LIB[c.type];
    var pins = def.pins.map(function (p) {
      var conns = connAt(c.id, p.id);
      var val = (c.pinNames && c.pinNames[p.id]) || '';
      var side = (c.pinSides && c.pinSides[p.id]) || 'R';
      var status = conns.length ? '<span class="ps on">● ' + conns.length + '</span>' : '<span class="ps off">○</span>';
      return '<div class="pin-row" data-pin-row="' + p.id + '"><span class="pn">' + esc(p.label || p.id) + '</span>' +
        '<input class="pin-input" data-pin-name="' + p.id + '" value="' + esc(val) + '" placeholder="' + esc(p.name || 'назначение') + '">' +
        '<button class="pin-side" data-pin-side="' + p.id + '" title="Сторона контакта: ' + (side === 'L' ? 'слева' : 'справа') + '. Нажмите, чтобы перенести">' + side + '</button>' +
        status + '</div>';
    }).join('');
    var connBlock = '';
    if (def.face && !def.grid) {
      var fs = facePanelSVG({ id: c.id, type: c.type, x: 0, y: 0, ref: c.ref || '', name: c.name || '' }, true, true);
      connBlock = section('Разъём (вид фишки)',
        '<div class="pinout-box face-box"><svg viewBox="0 0 ' + (def.previewW || def.w) + ' ' + (def.previewH || def.h) + '" width="100%" preserveAspectRatio="xMidYMid meet">' + fs + '</svg></div>' +
        '<div class="view-arrow">' +
        '<svg viewBox="0 0 120 16" width="120" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M104 3l8 5-8 5"/><path d="M112 8H8M8 8l8-5M8 8l8 5" opacity=".55"/></svg>' +
        '<span>Вид со стороны проводов (разъём A · B)</span></div>' +
        '<p style="margin:0;font-size:10.5px;color:var(--dim)">Красный — силовые 20/25 А · жёлтый — 8 А · маджента — PWM · серый — входы · зелёный — CAN · синий — 0V.</p>');
    } else if (def.custom) {
      var vs = c.viewSide || def.view || 'front';
      var pinIds = def.pins.map(function (p) { return { id: p.label || p.id }; });
      connBlock = section('Разъём',
        (def.photo ? '<img class="conn-photo" src="' + def.photo + '" alt="Фото разъёма">' : '') +
        '<div class="pinout-box">' + pinoutSVG(pinIds, def.rows, def.cols, vs, 28, 250, c.id) + '</div>' +
        '<button class="btn ghost wide" data-act="flipSide">Номера: ' + (vs === 'front' ? 'спереди' : 'сзади') + '</button>' +
        '<p style="margin:8px 0 0;font-size:10.5px;color:var(--dim)">Вид «сзади» — зеркально, как при взгляде со стороны проводов.</p>');
    }
    el.innerHTML =
      section('Компонент', '<div class="kv"><span class="k">Тип</span><span class="v">' + esc(def.name) + '</span></div>' +
        field('Позиционное обозначение', '<input class="input" data-prop="ref" value="' + esc(c.ref || '') + '">') +
        field('Наименование', '<input class="input" data-prop="name" value="' + esc(c.name || '') + '">') +
        '<div class="row2">' + field('X', '<input class="input" data-prop="x" type="number" step="10" value="' + round1(c.x) + '">') + field('Y', '<input class="input" data-prop="y" type="number" step="10" value="' + round1(c.y) + '">') + '</div>' +
        '<div class="field"><label>Поворот</label><div class="seg">' +
        '<button data-act="rot" data-v="-1">−90°</button><button data-act="rot" data-v="1">+90°</button><button data-act="rot" data-v="0">' + (c.rot || 0) + '°</button></div></div>' +
        field('Примечание', '<textarea class="textarea" data-prop="notes">' + esc(c.notes || '') + '</textarea>')) +
      connBlock +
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

    el.innerHTML =
      section('Провод', '<div class="kv"><span class="k">Номер</span><span class="v">' + esc(w.label || '—') + '</span></div>' +
        '<div class="kv"><span class="k">От</span><span class="v">' + esc(wireEndLabel(w.a)) + '</span></div>' +
        '<div class="kv"><span class="k">До</span><span class="v">' + esc(wireEndLabel(w.b)) + '</span></div>' +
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
    if (t2) t2.addEventListener('input', function () { project.title = t2.value; $('#projTitle').value = t2.value; });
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
      var fs = facePanelSVG({ id: c.id, type: c.type, x: 0, y: 0, ref: c.ref || '', name: c.name || '' }, true, true);
      faceBlock = section('Разъём',
        '<div class="pinout-box face-box"><svg viewBox="0 0 ' + (def.previewW || def.w) + ' ' + (def.previewH || def.h) + '" width="100%" preserveAspectRatio="xMidYMid meet">' + fs + '</svg></div>' +
        '<p style="margin:0;font-size:10.5px;color:var(--dim)">Наведите на контакт — путь провода по жгуту подсветится его цветом.</p>');
    }
    var extra = '';
    if (def.face || def.grid || def.custom) {
      var toggles = [];
      toggles.push(button('btn ghost', 'hshowPin', c.showPin ? 'Скрыть распиновку' : 'Показать распиновку'));
      toggles.push(button('btn ghost', 'hshowUnused', c.hideUnused ? 'Показать все пины' : 'Скрыть пустые пины'));
      if (c.photo || def.photo) toggles.push(button('btn ghost', 'hshowPhoto', c.showPhoto ? 'Скрыть фото' : 'Показать фото'));
      extra = section('Вид', '<div class="row2">' + toggles[0] + toggles[1] + '</div>' + (toggles[2] ? '<div style="margin-top:6px">' + toggles[2] + '</div>' : ''));
    }
    el.innerHTML =
      section('Узел', kv('Позиция', esc(c.ref || '—')) + kv('Наименование', esc(c.name || LIB[c.type].name)) +
        kv('X', Math.round(p.x)) + kv('Y', Math.round(p.y)) + kv('Жгутов', count)) +
      faceBlock +
      extra +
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
        '1. Расставьте узлы на подложке.<br>2. Инструмент <b>Жгут (W)</b>: клик по узлу A, затем по узлу B.<br>3. Для ветвления добавьте <b>точку (P)</b> и соедините её с узлами.<br>4. Провода из схемы пойдут по кратчайшему пути автоматически.</div>');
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
      var pn = e.target.getAttribute && e.target.getAttribute('data-pin-name');
      if (pn) {
        var keys = Object.keys(state.sel);
        var c = keys.length === 1 ? compById(keys[0]) : null;
        if (c) {
          if (!c.pinNames) c.pinNames = {};
          c.pinNames[pn] = e.target.value;
          renderCanvas();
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
        }
      }
      else if (act === 'hshowPin') { var hp = compById(Object.keys(state.sel)[0]); if (hp) { hp.showPin = !hp.showPin; renderAll(); } }
      else if (act === 'hshowPhoto') { var hp2 = compById(Object.keys(state.sel)[0]); if (hp2) { hp2.showPhoto = !hp2.showPhoto; renderAll(); } }
      else if (act === 'hshowUnused') { var hp3 = compById(Object.keys(state.sel)[0]); if (hp3) { hp3.hideUnused = !hp3.hideUnused; renderAll(); } }
      else if (act === 'wireOffset0') { var w = wireById(Object.keys(state.sel)[0]); if (w) { pushHistory(); w.offset = 0; renderAll(); } }
      else if (act === 'bgLoad') { $('#bgInput').click(); }
      else if (act === 'bgRemove') { pushHistory(); project.harness.bg = null; renderAll(); }
      else if (act === 'bgFit') { bgFit(); }
      else if (act === 'autoLayout') { pushHistory(); project.harness.pos = {}; ensureHarness(); renderAll(); fitView(); }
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
      if (p === 'x' || p === 'y') c[p] = parseFloat(t.value) || 0;
      else if (p === 'rot') c.rot = (parseInt(t.value, 10) % 360 + 360) % 360;
      else c[p] = t.value;
      renderCanvas(); renderStatus();
    } else {
      if (p === 'car' || p === 'author' || p === 'date' || p === 'notes' || p === 'title') project[p] = t.value;
      else if (p === 'snap') project.snap = t.checked;
      else if (p === 'scale' || p === 'margin' || p === 'minOrder') project[p] = parseFloat(t.value) || 0;
      else if (p === 'bgOpacity') { ensureHarness(); project.harness.bgOpacity = (parseFloat(t.value) || 50) / 100; renderCanvas(); }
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

  function saveProject() {
    saveFile(projName() + '.swproj', JSON.stringify(project, null, 2), 0);
  }
  function openProject() {
    if (HOST.available) {
      HOST.call('open', {}).then(function (d) {
        if (!d || !d.content) return;
        try { applyLoaded(JSON.parse(d.content)); toast('Открыт: ' + basename(d.path), 'ok'); }
        catch (ex) { toast('Не удалось открыть файл', 'err'); }
      }).catch(function (e) { if (e.message !== 'Отменено') toast(e.message, 'err'); });
    } else {
      var inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.swproj,.json,application/json';
      inp.onchange = function () {
        var f = inp.files[0]; if (!f) return;
        var rd = new FileReader();
        rd.onload = function () { try { applyLoaded(JSON.parse(rd.result)); toast('Открыт: ' + f.name, 'ok'); } catch (ex) { toast('Не удалось открыть', 'err'); } };
        rd.readAsText(f);
      };
      inp.click();
    }
  }
  function applyLoaded(obj) {
    if (obj && obj.v && Array.isArray(obj.components)) {
      project = obj;
      if (!project.wires) project.wires = [];
      if (project.snap === undefined) project.snap = true;
    } else throw new Error('bad');
    state.sel = {};
    $('#projTitle').value = project.title || '';
    pushHistory();
    renderAll();
    fitView();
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
    '.h-print .h-badge text{fill:#11161c;font-size:8.5px;font-family:Segoe UI,sans-serif}';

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
    document.querySelectorAll('.view-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.view === m); });
    document.body.classList.toggle('mode-harness', m === 'harness');
    state.sel = {};
    state.wireDraft = null;
    state.harnessDraft = null;
    setTool('select');
    var wt = document.querySelector('.tool-btn[data-tool="wire"]');
    if (wt) wt.title = m === 'harness' ? 'Жгут (W)' : 'Провод (W)';
    renderAll();
    setTimeout(fitView, 40);
  }
  $('#btnNew').addEventListener('click', function () {
    project = newProject();
    project.title = 'Новый проект';
    $('#projTitle').value = project.title;
    state.sel = {}; state.wireDraft = null;
    pushHistory();
    renderAll(); fitView();
  });
  $('#btnOpen').addEventListener('click', openProject);
  $('#btnSave').addEventListener('click', saveProject);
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
    document.body.classList.add('right-open');
    setRightTab('checks'); renderInspector();
  });
  $('#btnSpecTop').addEventListener('click', function () {
    document.body.classList.add('right-open');
    setRightTab('spec'); renderInspector();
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
  $('#projTitle').addEventListener('change', function () { project.title = $('#projTitle').value; });

  var ctxComp = null;
  function closeCompMenu() {
    var m = document.getElementById('compMenu');
    if (m) m.hidden = true;
    ctxComp = null;
  }
  boardEl.addEventListener('contextmenu', function (e) {
    if (state.viewMode === 'harness') return;
    var wEl = e.target.closest('[data-wire]');
    if (wEl) {
      e.preventDefault();
      var wid = wEl.getAttribute('data-wire');
      var w = wireById(wid);
      if (!w) { closeCompMenu(); return; }
      state.sel = {};
      state.sel[wid] = true;
      renderCanvas();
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
      var m = document.getElementById('compMenu');
      m.innerHTML = '<div class="ctx-title">Цвет провода</div><div class="ctx-swatches">' + swatches + '</div>' +
        '<div class="ctx-title">Цвет полосы</div><div class="ctx-swatches">' + stripeSwatches + '</div>' +
        '<div class="ctx-title">Сечение</div><div class="ctx-gauges">' + gaugeBtns + '</div>';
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
      state.rightTab = 'props';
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
    if (mod && letter === 'o') { openProject(); e.preventDefault(); return; }
    if (mod && letter === 'n') { $('#btnNew').click(); e.preventDefault(); return; }
    if (mod && letter === 'p') { printDoc(); e.preventDefault(); return; }
    if (mod && letter === 'd') { duplicateSelection(); e.preventDefault(); return; }
    if (mod && letter === 'a') { state.sel = {}; project.components.forEach(function (c) { state.sel[c.id] = true; }); renderCanvas(); renderInspector(); e.preventDefault(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { deleteSelection(); e.preventDefault(); return; }
    if (e.key === 'Escape') {
      if (state.harnessDraft) { state.harnessDraft = null; renderOverlay(); }
      else if (state.wireDraft) { state.wireDraft = null; renderOverlay(); }
      else if (state.sel && Object.keys(state.sel).length) { state.sel = {}; renderCanvas(); }
      renderInspector();
      return;
    }
    if (letter === 'r' || letter === 'e') { rotateSelection(1); return; }
    if (e.key === 'ArrowLeft') { if (state.viewMode === 'harness') nudgeHarness(-GRID, 0); else nudge(-GRID, 0); e.preventDefault(); return; }
    if (e.key === 'ArrowRight') { if (state.viewMode === 'harness') nudgeHarness(GRID, 0); else nudge(GRID, 0); e.preventDefault(); return; }
    if (e.key === 'ArrowUp') { if (state.viewMode === 'harness') nudgeHarness(0, -GRID); else nudge(0, -GRID); e.preventDefault(); return; }
    if (e.key === 'ArrowDown') { if (state.viewMode === 'harness') nudgeHarness(0, GRID); else nudge(0, GRID); e.preventDefault(); return; }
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
    if (saved) {
      try {
        var p = JSON.parse(saved);
        if (p && p.v && Array.isArray(p.components)) { project = p; $('#projTitle').value = project.title || ''; }
      } catch (e) { }
    }
    pushHistory();
    renderAll();
    fitView();
    window.addEventListener('resize', function () { renderStatus(); });
  }
  init();
})();
