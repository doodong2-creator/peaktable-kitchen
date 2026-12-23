/* 피크테이블 주방·홀 통합 도면
 * 외부 라이브러리 없음. 2D 평면 에디터(Canvas) + 자체 3D 투영 엔진(Canvas 2D) + 실시간 견적.
 * 자유 다각형 벽(vertices) · 벽 꺾기 · 선으로 새로 그리기 · 출입문/배식구(경첩·안밖 열림) ·
 * 가스·물·전기 포인트(ptk.utilities) · 후드/전력(kW) 체크 · 매장별 저장함 · PNG 리포트.
 */
(function () {
  'use strict';

  var DATA = window.PTK_DATA;
  var CATALOG = DATA.CATALOG;
  var CATS = DATA.CATS;
  var PRESETS = DATA.PRESETS;

  var byId = {};
  CATALOG.forEach(function (c) { byId[c.id] = c; });
  var CAT_LABEL = {};
  CATS.forEach(function (c) { CAT_LABEL[c.id] = c.label; });

  var GRID = 50;            // 통로 계산 격자 (mm)
  var AISLE_MIN = 750;      // 주방 통로 최소 폭 (mm)
  var HALL_AISLE_MIN = 800; // 홀 서빙 통로 최소 폭 (mm)
  var COL_GAP_MIN = 600;    // 기둥·죽는 공간 ↔ 기물 최소 이격 (mm)
  var SNAP_MM = 100;        // 스냅 간격 (mm)

  // ------------------------------------------------------------------
  // 유틸
  // ------------------------------------------------------------------
  function $(id) { return document.getElementById(id); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function fmtNum(n) { return Math.round(n).toLocaleString('ko-KR'); }
  function fmtWon(n) { return fmtNum(n) + '원'; }
  function fmtMm(v) { return Math.round(v).toLocaleString('ko-KR') + 'mm'; }
  function fmtArea(mm2) { return (mm2 / 1000000).toFixed(1) + '㎡ (' + (mm2 / 1000000 / 3.3058).toFixed(1) + '평)'; }
  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function hexToRgb(hex) {
    var h = String(hex || '').trim();
    if (h.charAt(0) !== '#') return [128, 128, 128];
    if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
    var n = parseInt(h.slice(1), 16);
    if (isNaN(n)) return [128, 128, 128];
    if (h.length === 7) return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    // rgb(...) 문자열 등은 그대로 쓰기 어렵기 때문에 브라우저 파서로 해석
    return [128, 128, 128];
  }
  function rgba(hex, a) {
    var c = hexToRgb(hex);
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
  }
  function shade(hex, amt) {
    var c = hexToRgb(hex);
    var t = amt > 0 ? 255 : 0;
    var p = Math.abs(amt);
    var f = function (v) { return Math.round(v + (t - v) * p); };
    return 'rgb(' + f(c[0]) + ',' + f(c[1]) + ',' + f(c[2]) + ')';
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    var rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.arcTo(x + w, y, x + w, y + rr, rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
    ctx.lineTo(x + rr, y + h);
    ctx.arcTo(x, y + h, x, y + h - rr, rr);
    ctx.lineTo(x, y + rr);
    ctx.arcTo(x, y, x + rr, y, rr);
    ctx.closePath();
  }

  // ------------------------------------------------------------------
  // 저장 (localStorage — 값/키 분리, 사용자 변경 시에만 기록)
  //   ptk.room · ptk.items.index · ptk.item.<id> · ptk.snap
  //   ptk.custom.index · ptk.custom.<id>  (제작 설비 카탈로그)
  // ------------------------------------------------------------------
  var memStore = {};
  var store = {
    get: function (k) {
      try { return window.localStorage.getItem(k); } catch (e) { return Object.prototype.hasOwnProperty.call(memStore, k) ? memStore[k] : null; }
    },
    set: function (k, v) {
      try { window.localStorage.setItem(k, v); } catch (e) { memStore[k] = v; }
    },
    remove: function (k) {
      try { window.localStorage.removeItem(k); } catch (e) { delete memStore[k]; }
    }
  };
  var K_ROOM = 'ptk.room';
  var K_INDEX = 'ptk.items.index';
  var K_ITEM = 'ptk.item.';
  var K_SNAP = 'ptk.snap';
  var K_CUSTOM_INDEX = 'ptk.custom.index';
  var K_CUSTOM = 'ptk.custom.';
  var K_UTIL = 'ptk.utilities';
  var K_FREEANGLE = 'ptk.freeangle';
  var K_SAVED_INDEX = 'ptk.saved.index';
  var K_SAVED = 'ptk.saved.';
  var storedIds = [];

  // ------------------------------------------------------------------
  // 가스·물·전기 포인트 종류
  // ------------------------------------------------------------------
  var UTIL_TYPES = [
    { id: 'gas_city', kind: 'gas', kindLabel: '가스', sub: '도시가스', label: '가스 도시가스', short: '도시가스', glyph: 'G', color: '#C2410C' },
    { id: 'gas_lpg', kind: 'gas', kindLabel: '가스', sub: 'LPG', label: '가스 LPG', short: 'LPG', glyph: 'G', color: '#C2410C' },
    { id: 'water_in', kind: 'water', kindLabel: '급수·배수', sub: '급수', label: '급수', short: '급수', glyph: 'W', color: '#1D4ED8' },
    { id: 'water_out', kind: 'water', kindLabel: '급수·배수', sub: '배수', label: '배수(하수구)', short: '배수', glyph: 'W', color: '#1D4ED8' },
    { id: 'elec_single', kind: 'electric', kindLabel: '전기', sub: '단상', label: '전기 단상', short: '단상', glyph: 'E', color: '#A16207' },
    { id: 'elec_three', kind: 'electric', kindLabel: '전기', sub: '삼상', label: '전기 삼상', short: '삼상', glyph: 'E', color: '#A16207' }
  ];
  function utilTypeOf(id) {
    for (var i = 0; i < UTIL_TYPES.length; i++) if (UTIL_TYPES[i].id === id) return UTIL_TYPES[i];
    return UTIL_TYPES[0];
  }

  // 기본 전력 한도 (kW) — 초과 시 승압 확인 배지
  var KW_LIMIT = 5;

  // ------------------------------------------------------------------
  // 제작 설비 카탈로그 (사용자 정의)
  // ------------------------------------------------------------------
  var customOrder = [];
  var customMap = {};
  function loadCustomCatalog() {
    customOrder = []; customMap = {};
    var idx = null;
    try { idx = JSON.parse(store.get(K_CUSTOM_INDEX) || 'null'); } catch (e) { idx = null; }
    if (!idx || Object.prototype.toString.call(idx) !== '[object Array]') return;
    idx.forEach(function (id) {
      try {
        var d = JSON.parse(store.get(K_CUSTOM + id) || 'null');
        if (d && d.id && d.name) { d.custom = true; customMap[id] = d; customOrder.push(id); }
      } catch (e2) { }
    });
  }
  function customDefs() {
    var out = [];
    customOrder.forEach(function (id) { if (customMap[id]) out.push(customMap[id]); });
    return out;
  }
  function saveCustomDef(def) {
    def.custom = true;
    customMap[def.id] = def;
    if (customOrder.indexOf(def.id) < 0) customOrder.push(def.id);
    store.set(K_CUSTOM + def.id, JSON.stringify(def));
    store.set(K_CUSTOM_INDEX, JSON.stringify(customOrder));
  }
  function allCatalog() { return CATALOG.concat(customDefs()); }
  function defOf(t) { return customMap[t] || byId[t] || null; }

  // ------------------------------------------------------------------
  // 상태
  // ------------------------------------------------------------------
  var S = {
    room: null,
    items: [],
    sel: null,
    snap: true,
    view: '2d',
    zoneView: 'all',   // all | kitchen | hall
    q: '',
    cat: 'all',
    analysis: null,
    cf: { zone: 'kitchen', cat: 'heat' },  // 제작 설비 폼 상태
    mode: 'place',        // place | wall | util
    freeAngle: false,     // 벽 꼭짓점 자유 각도 (100mm 스냅 해제)
    wallSel: null,        // { kind: 'vertex', index } | { kind: 'opening', id }
    drawWall: null,       // { pts: [{x,y}], hover: {x,y}|null }
    utilities: [],        // [{ id, type, x, y }] — ptk.utilities
    utilSel: null,
    utilType: 'gas_city',
    activeSaveId: null,
    activeSaveName: null,
    shelfEditId: null
  };

  // 저장함(매장별 도면 A/B안): ptk.saved.index + ptk.saved.<id>
  var savedOrder = [];
  var savedMap = {};
  function loadSavedPlans() {
    savedOrder = []; savedMap = {};
    var idx = null;
    try { idx = JSON.parse(store.get(K_SAVED_INDEX) || 'null'); } catch (e) { idx = null; }
    if (!idx || Object.prototype.toString.call(idx) !== '[object Array]') return;
    idx.forEach(function (id) {
      try {
        var rec = JSON.parse(store.get(K_SAVED + id) || 'null');
        if (rec && rec.id && rec.name && rec.room) { savedMap[id] = rec; savedOrder.push(id); }
      } catch (e2) { }
    });
  }
  function loadUtilities() {
    S.utilities = [];
    var raw = null;
    try { raw = JSON.parse(store.get(K_UTIL) || '[]'); } catch (e) { raw = []; }
    if (Object.prototype.toString.call(raw) !== '[object Array]') raw = [];
    raw.forEach(function (u) {
      if (!u) return;
      var x = Number(u.x), y = Number(u.y);
      if (!isFinite(x) || !isFinite(y)) return;
      S.utilities.push({ id: u.id || newId('u'), type: utilTypeOf(u.type).id, x: x, y: y });
    });
  }
  function saveUtilities() { store.set(K_UTIL, JSON.stringify(S.utilities)); }
  var idSeq = 1;
  function newId(prefix) {
    idSeq += 1;
    return (prefix || 'k') + Date.now().toString(36) + idSeq.toString(36) + Math.floor(Math.random() * 1296).toString(36);
  }
  function findItem(id) {
    for (var i = 0; i < S.items.length; i++) if (S.items[i].id === id) return S.items[i];
    return null;
  }

  /* 배치된 기물의 실제 제원 (카탈로그 기본값 + 기물별 인라인 수정값) */
  function infoOf(it) {
    var c = defOf(it.t);
    if (!c) return null;
    var renamed = (typeof it.name === 'string' && it.name !== '') ? it.name : null;
    return {
      c: c,
      name: renamed || c.name,
      short: renamed || c.short || c.name,
      cat: c.cat,
      zone: c.zone || 'kitchen',
      seats: (typeof it.seats === 'number') ? it.seats : (c.seats || 0),
      w: (typeof it.w === 'number') ? it.w : c.w,
      d: (typeof it.d === 'number') ? it.d : c.d,
      h: (typeof it.h === 'number') ? it.h : c.h,
      newPrice: (typeof it.newPrice === 'number') ? it.newPrice : (c.newPrice || 0),
      usedPrice: (typeof it.usedPrice === 'number') ? it.usedPrice : (c.usedPrice || 0),
      power: c.power || '',
      custom: !!c.custom,
      edited: (typeof it.w === 'number' || typeof it.d === 'number' || typeof it.h === 'number' || typeof it.newPrice === 'number' || typeof it.usedPrice === 'number' || !!renamed || typeof it.seats === 'number')
    };
  }
  function foot(it) {
    var inf = infoOf(it);
    if (!inf) return { w: 500, h: 500, hh: 800 };
    return (it.rot % 180 === 0) ? { w: inf.w, h: inf.d, hh: inf.h } : { w: inf.d, h: inf.w, hh: inf.h };
  }
  function rectOf(it) {
    var f = foot(it);
    return { x: it.x, y: it.y, w: f.w, h: f.h };
  }
  function makeItem(t, x, y, rot, cond) {
    return { id: newId(), t: t, x: x, y: y, rot: rot || 0, cond: cond === 'used' ? 'used' : 'new' };
  }
  function normalizeItem(it, id) {
    var out = { id: it.id || id, t: it.t, x: Number(it.x) || 0, y: Number(it.y) || 0, rot: ((Number(it.rot) || 0) % 360 + 360) % 360, cond: it.cond === 'used' ? 'used' : 'new' };
    ['w', 'd', 'h', 'seats', 'newPrice', 'usedPrice'].forEach(function (k) { if (typeof it[k] === 'number' && isFinite(it[k])) out[k] = it[k]; });
    if (typeof it.name === 'string' && it.name) out.name = it.name;
    return out;
  }

  // ------------------------------------------------------------------
  // 공간 모델 · 비정형 바닥 폴리곤
  // ------------------------------------------------------------------
  function num(v, d) { var n = Number(v); return isFinite(n) ? n : d; }

  // ---- 폴리곤 유틸 (화면 좌표계: x 오른쪽, y 아래, 시계방향 = signed area > 0) ----
  function polySignedArea(p) {
    var s = 0;
    for (var i = 0; i < p.length; i++) {
      var a = p[i], b = p[(i + 1) % p.length];
      s += a[0] * b[1] - b[0] * a[1];
    }
    return s / 2;
  }
  function ensureCW(p) {
    if (polySignedArea(p) < 0) p.reverse();
    return p;
  }
  function polyCentroid(p) {
    var a = 0, cx = 0, cy = 0;
    for (var i = 0; i < p.length; i++) {
      var q = p[i], r = p[(i + 1) % p.length];
      var cr = q[0] * r[1] - r[0] * q[1];
      a += cr; cx += (q[0] + r[0]) * cr; cy += (q[1] + r[1]) * cr;
    }
    if (Math.abs(a) < 1e-9) {
      var sx = 0, sy = 0;
      p.forEach(function (pt) { sx += pt[0]; sy += pt[1]; });
      return [sx / p.length, sy / p.length];
    }
    return [cx / (3 * a), cy / (3 * a)];
  }
  function edgeLenOf(poly, i) {
    var a = poly[i], b = poly[(i + 1) % poly.length];
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  function edgePoint(poly, i, t) {
    var a = poly[i], b = poly[(i + 1) % poly.length];
    var len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    var tt = clamp(t, 0, len);
    return [a[0] + (b[0] - a[0]) * tt / len, a[1] + (b[1] - a[1]) * tt / len];
  }
  /* 개구부(문·배식구)의 변 위 기하 정보. nx,ny = 실내 쪽 법선 (시계방향 폴리곤 기준) */
  function openingGeom(poly, o) {
    var n = poly.length, i = ((o.edge % n) + n) % n;
    var a = poly[i], b = poly[(i + 1) % n];
    var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    var ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    var width = Math.min(o.width, len);
    var half = width / 2;
    var c = clamp(o.c, half, Math.max(half, len - half));
    var t0 = c - half, t1 = c + half;
    var p0 = [a[0] + ux * t0, a[1] + uy * t0];
    var p1 = [a[0] + ux * t1, a[1] + uy * t1];
    var mid = [a[0] + ux * c, a[1] + uy * c];
    return {
      edge: i, a: a, b: b, len: len, ux: ux, uy: uy, nx: nx, ny: ny,
      c: c, width: width, t0: t0, t1: t1, p0: p0, p1: p1, mid: mid,
      hingeAtStart: o.hinge !== 'right'
    };
  }
  function wallNameOf(room, a, b) {
    var eps = 0.6;
    if (Math.abs(a[1] - b[1]) < eps) {
      if (Math.abs(a[1]) < eps) return 'top';
      if (Math.abs(a[1] - room.h) < eps) return 'bottom';
    }
    if (Math.abs(a[0] - b[0]) < eps) {
      if (Math.abs(a[0]) < eps) return 'left';
      if (Math.abs(a[0] - room.w) < eps) return 'right';
    }
    return null;
  }

  /* 기존 4변 프리셋·ㄱ/ㄴ/ㄷ자 컷아웃 → 폴리곤 (자유 다각형 없을 때 사용) */
  function rectCutPoly(W, H, c) {
    if (!c || c.kind === 'none') return [[0, 0], [W, 0], [W, H], [0, H]];
    if (c.kind === 'corner') {
      var cw = clamp(c.w, 0, W), ch = clamp(c.h, 0, H);
      if (c.corner === 'tl') return [[cw, 0], [W, 0], [W, H], [0, H], [0, ch], [cw, ch]];
      if (c.corner === 'tr') return [[0, 0], [W - cw, 0], [W - cw, ch], [W, ch], [W, H], [0, H]];
      if (c.corner === 'bl') return [[0, 0], [W, 0], [W, H], [cw, H], [cw, H - ch], [0, H - ch]];
      return [[0, 0], [W, 0], [W, H - ch], [W - cw, H - ch], [W - cw, H], [0, H]];
    }
    var d = c.depth;
    if (c.edge === 'top') {
      var a1 = clamp(c.a, 0, W), b1 = clamp(c.b, a1, W);
      return [[0, 0], [a1, 0], [a1, d], [b1, d], [b1, 0], [W, 0], [W, H], [0, H]];
    }
    if (c.edge === 'bottom') {
      var a2 = clamp(c.a, 0, W), b2 = clamp(c.b, a2, W);
      return [[0, 0], [W, 0], [W, H], [b2, H], [b2, H - d], [a2, H - d], [a2, H], [0, H]];
    }
    if (c.edge === 'left') {
      var a3 = clamp(c.a, 0, H), b3 = clamp(c.b, a3, H);
      return [[0, 0], [W, 0], [W, H], [0, H], [0, b3], [d, b3], [d, a3], [0, a3]];
    }
    var a4 = clamp(c.a, 0, H), b4 = clamp(c.b, a4, H);
    return [[0, 0], [W, 0], [W, b4], [W - d, b4], [W - d, a4], [W, a4], [W, H], [0, H]];
  }

  function normalizeRoom(r) {
    var W = clamp(Math.round(num(r.w, 4800) / 100) * 100, 1500, 12000);
    var H = clamp(Math.round(num(r.h, 3400) / 100) * 100, 1500, 12000);
    var room = {
      v: 2, w: W, h: H, vertices: null, free: false, openings: [],
      divider: null, cut: { kind: 'none' }, preset: r.preset || null
    };
    if (r.divider && (r.divider.axis === 'x' || r.divider.axis === 'y')) {
      var ax = r.divider.axis;
      var defSide = ax === 'x' ? 'left' : 'top';
      var side = (ax === 'x') ? (r.divider.side === 'right' ? 'right' : 'left') : (r.divider.side === 'bottom' ? 'bottom' : 'top');
      room.divider = { axis: ax, at: num(r.divider.at, 3000), a: num(r.divider.a, 1500), b: num(r.divider.b, 3000), side: side || defSide };
    }
    var c = r.cut;
    if (c && c.kind === 'corner') room.cut = { kind: 'corner', corner: (c.corner === 'tl' || c.corner === 'tr' || c.corner === 'bl') ? c.corner : 'br', w: num(c.w, 1000), h: num(c.h, 1000) };
    else if (c && c.kind === 'notch') room.cut = { kind: 'notch', edge: (c.edge === 'bottom' || c.edge === 'left' || c.edge === 'right') ? c.edge : 'top', a: num(c.a, 1000), b: num(c.b, 2500), depth: num(c.depth, 1000) };
    sanitizeCut(room);

    // 내부 바닥: 저장된 vertices(자유 다각형) 우선, 없으면 w·h·cut 에서 vertices 생성 (기존 데이터 100% 호환)
    var verts = null;
    if (Object.prototype.toString.call(r.vertices) === '[object Array]' && r.vertices.length >= 3) {
      var arr = [];
      r.vertices.forEach(function (p) {
        if (!p) return;
        var px = Number(p.x), py = Number(p.y);
        if (isFinite(px) && isFinite(py)) arr.push([px, py]);
      });
      if (arr.length >= 3 && Math.abs(polySignedArea(arr)) > 1) {
        ensureCW(arr);
        var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        arr.forEach(function (p) { minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]); maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]); });
        var shiftX = Math.min(0, minX), shiftY = Math.min(0, minY);
        if (shiftX < 0 || shiftY < 0) {
          arr = arr.map(function (p) { return [p[0] - shiftX, p[1] - shiftY]; });
          maxX -= shiftX; maxY -= shiftY;
        }
        if (maxX > room.w) room.w = clamp(Math.ceil(maxX / 100) * 100, 1500, 12000);
        if (maxY > room.h) room.h = clamp(Math.ceil(maxY / 100) * 100, 1500, 12000);
        verts = arr.map(function (p) { return { x: clamp(p[0], 0, room.w), y: clamp(p[1], 0, room.h) }; });
      }
    }
    if (verts) {
      room.vertices = verts;
      room.free = r.free !== false;
      if (room.free) room.cut = { kind: 'none' };
    } else {
      room.vertices = ensureCW(rectCutPoly(room.w, room.h, room.cut)).map(function (p) { return { x: p[0], y: p[1] }; });
      room.free = false;
    }

    // 개구부(출입문·배식구)
    if (Object.prototype.toString.call(r.openings) === '[object Array]') {
      r.openings.forEach(function (o) {
        if (!o) return;
        var kind = o.kind === 'pass' ? 'pass' : 'door';
        room.openings.push({
          id: o.id || newId(kind === 'pass' ? 'p' : 'd'),
          kind: kind,
          edge: Math.round(num(o.edge, 0)),
          c: num(o.c, 0),
          width: clamp(Math.round(num(o.width, kind === 'pass' ? 1300 : 900)), 100, 4000),
          hinge: o.hinge === 'right' ? 'right' : 'left',
          swing: o.swing === 'out' ? 'out' : 'in'
        });
      });
    } else {
      // 구버전 구조(door{wall,a,b} / pass{wall,a,b}) → 폴리곤 변 위의 개구부로 변환
      if (r.door && r.door.wall) {
        var dop = legacyWallToOpening(room, r.door.wall, num(r.door.a, 0), num(r.door.b, 900), 'door');
        if (dop) room.openings.push(dop);
      }
      if (r.pass && r.pass.wall && r.pass.wall !== 'none') {
        var pop = legacyWallToOpening(room, r.pass.wall, num(r.pass.a, 800), num(r.pass.b, 2100), 'pass');
        if (pop) room.openings.push(pop);
      }
    }
    clampOpenings(room);
    return room;
  }

  /* 구형 wall(상/하/좌/우) + a~b 좌표 → 폴리곤 변 위의 개구부 */
  function legacyWallToOpening(room, wall, a, b, kind) {
    var poly = room.vertices.map(function (p) { return [p.x, p.y]; });
    var W = room.w, H = room.h;
    var isH = (wall === 'top' || wall === 'bottom');
    var lineY = wall === 'top' ? 0 : H, lineX = wall === 'left' ? 0 : W;
    var lo = Math.min(a, b), hi = Math.max(a, b);
    var width = Math.max(100, hi - lo);
    var bestI = -1, bestOv = -1, bestTa = 0, bestTb = 0;
    for (var i = 0; i < poly.length; i++) {
      var p = poly[i], q = poly[(i + 1) % poly.length];
      var onLine = isH
        ? (Math.abs(p[1] - lineY) < 0.6 && Math.abs(q[1] - lineY) < 0.6)
        : (Math.abs(p[0] - lineX) < 0.6 && Math.abs(q[0] - lineX) < 0.6);
      if (!onLine) continue;
      var dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy) || 1;
      var ux = dx / len, uy = dy / len;
      var ta, tb;
      if (isH) { ta = (lo - p[0]) * ux + (lineY - p[1]) * uy; tb = (hi - p[0]) * ux + (lineY - p[1]) * uy; }
      else { ta = (lineX - p[0]) * ux + (lo - p[1]) * uy; tb = (lineX - p[0]) * ux + (hi - p[1]) * uy; }
      var tmin = Math.min(ta, tb), tmax = Math.max(ta, tb);
      var ov = Math.min(tmax, len) - Math.max(tmin, 0);
      if (ov > bestOv) { bestOv = ov; bestI = i; bestTa = ta; bestTb = tb; }
    }
    if (bestI < 0) {
      // 같은 방향의 변 중 가장 긴 변에 배치
      var longest = -1, li = -1;
      for (var j = 0; j < poly.length; j++) {
        var p2 = poly[j], q2 = poly[(j + 1) % poly.length];
        var l2 = Math.hypot(q2[0] - p2[0], q2[1] - p2[1]);
        var par = isH ? Math.abs(q2[1] - p2[1]) < 0.6 : Math.abs(q2[0] - p2[0]) < 0.6;
        if (par && l2 > longest) { longest = l2; li = j; }
      }
      if (li < 0) return null;
      bestI = li;
      bestTa = longest / 2 - width / 2; bestTb = longest / 2 + width / 2;
    }
    var t0 = Math.max(0, Math.min(bestTa, bestTb)), t1 = Math.max(0, Math.max(bestTa, bestTb));
    var c = (t0 + t1) / 2;
    var w2 = Math.max(100, t1 - t0);
    var hinge = bestTa <= bestTb ? 'left' : 'right'; // a 쪽 문틀에 경첩 (기존 도면과 동일한 위치)
    return { id: newId(kind === 'pass' ? 'p' : 'd'), kind: kind, edge: bestI, c: c, width: w2, hinge: hinge, swing: 'in' };
  }

  function sanitizeCut(room) {
    var c = room.cut; if (!c || c.kind === 'none') return;
    var W = room.w, H = room.h;
    if (c.kind === 'corner') {
      c.w = clamp(Math.round(c.w / 50) * 50, 100, Math.max(100, W - 800));
      c.h = clamp(Math.round(c.h / 50) * 50, 100, Math.max(100, H - 800));
    } else if (c.kind === 'notch') {
      var isH = (c.edge === 'top' || c.edge === 'bottom');
      var L = isH ? W : H, P = isH ? H : W;
      c.depth = clamp(Math.round(c.depth / 50) * 50, 100, Math.max(100, P - 800));
      c.a = clamp(Math.round(c.a / 50) * 50, 0, L - 200);
      c.b = clamp(Math.round(c.b / 50) * 50, c.a + 100, L);
    }
  }

  function clampOpenings(room) {
    var poly = room.vertices.map(function (p) { return [p.x, p.y]; });
    if (poly.length < 3) return;
    room.openings = (room.openings || []).filter(function (o) {
      return o && o.edge >= 0 && o.edge < poly.length;
    });
    room.openings.forEach(function (o) {
      var len = edgeLenOf(poly, o.edge);
      o.width = clamp(Math.round(num(o.width, 900)), 100, Math.max(100, Math.min(4000, Math.floor(len))));
      var half = o.width / 2;
      o.c = Math.round(clamp(num(o.c, len / 2), half, Math.max(half, len - half)));
      o.kind = o.kind === 'pass' ? 'pass' : 'door';
      o.hinge = o.hinge === 'right' ? 'right' : 'left';
      o.swing = o.swing === 'out' ? 'out' : 'in';
    });
    if (room.divider) {
      var dv = room.divider, DL = dv.axis === 'x' ? room.h : room.w;
      dv.at = clamp(Math.round(dv.at / 50) * 50, 800, (dv.axis === 'x' ? room.w : room.h) - 800);
      dv.a = clamp(Math.round(dv.a / 50) * 50, 0, DL - 600);
      dv.b = clamp(Math.round(dv.b / 50) * 50, dv.a + 500, DL);
    }
  }

  /* 외곽 폴리곤 (화면 좌표 기준 시계방향) — vertices 기반 */
  function floorPoly(room) {
    if (room.vertices && room.vertices.length >= 3) {
      return room.vertices.map(function (p) { return [p.x, p.y]; });
    }
    return ensureCW(rectCutPoly(room.w, room.h, room.cut));
  }

  /* 폴리곤 모양이 바뀐 뒤(컷 변경·방 크기 변경·꼭짓점 삭제) 개구부를 가장 가까운 변으로 재매핑 */
  function remapOpenings(room, oldPoly) {
    if (!oldPoly || !room.openings.length) { clampOpenings(room); return; }
    var newPoly = room.vertices.map(function (p) { return [p.x, p.y]; });
    room.openings.forEach(function (o) {
      if (o.edge >= oldPoly.length) return;
      var g = openingGeom(oldPoly, o);
      var mid = g.mid;
      var bestI = 0, bestD = Infinity, bestT = 0, bestIn = false;
      for (var i = 0; i < newPoly.length; i++) {
        var a = newPoly[i], b = newPoly[(i + 1) % newPoly.length];
        var dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
        var t = ((mid[0] - a[0]) * dx + (mid[1] - a[1]) * dy) / l;
        var tc = clamp(t, 0, l);
        var px = a[0] + dx * tc / l, py = a[1] + dy * tc / l;
        var d = Math.hypot(mid[0] - px, mid[1] - py);
        var inside = t >= -0.5 && t <= l + 0.5;
        if (d < bestD - 0.01 || (Math.abs(d - bestD) <= 0.01 && inside && !bestIn)) {
          bestD = d; bestI = i; bestT = tc; bestIn = inside;
        }
      }
      o.edge = bestI;
      o.c = bestT;
    });
    clampOpenings(room);
  }

  function polyArea(p) {
    var s = 0;
    for (var i = 0; i < p.length; i++) { var q = p[(i + 1) % p.length]; s += p[i][0] * q[1] - q[0] * p[i][1]; }
    return Math.abs(s) / 2;
  }
  function pointInPoly(x, y, p) {
    var inside = false;
    for (var i = 0, j = p.length - 1; i < p.length; j = i++) {
      var xi = p[i][0], yi = p[i][1], xj = p[j][0], yj = p[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }

  function subtractInterval(u0, u1, ca, cb) {
    // [u0,u1] 에서 [ca,cb] 구간을 뺀 나머지 구간들
    var out = [];
    if (cb <= u0 || ca >= u1) { out.push([u0, u1]); return out; }
    if (ca > u0) out.push([u0, Math.min(ca, u1)]);
    if (cb < u1) out.push([Math.max(cb, u0), u1]);
    return out;
  }

  /* 경계 세그먼트 (폴리곤 모서리). cutMode: false=전체 벽, 'door'=출입문 구간 비움(통로), 'all'=문+배식구 비움(그리기). nx,ny = 실내 쪽 법선 */
  function boundarySegs(room, poly, cutMode) {
    var segs = [], ops = room.openings || [];
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length];
      var dx = b[0] - a[0], dy = b[1] - a[1];
      var len = Math.hypot(dx, dy);
      if (len < 0.01) continue;
      var nx = -dy / len, ny = dx / len;
      var wall = wallNameOf(room, a, b);
      var pieces = [[0, len]];
      if (cutMode) {
        ops.forEach(function (o) {
          if (o.edge !== i) return;
          if (cutMode === 'door' && o.kind !== 'door') return;
          var t0 = clamp(o.c - o.width / 2, 0, len), t1 = clamp(o.c + o.width / 2, 0, len);
          if (t1 - t0 < 1) return;
          var next = [];
          pieces.forEach(function (pc) {
            subtractInterval(pc[0], pc[1], t0, t1).forEach(function (iv) { next.push(iv); });
          });
          pieces = next;
        });
      }
      pieces.forEach(function (pc) {
        if (pc[1] - pc[0] < 0.5) return;
        segs.push({
          x1: a[0] + dx * pc[0] / len, y1: a[1] + dy * pc[0] / len,
          x2: a[0] + dx * pc[1] / len, y2: a[1] + dy * pc[1] / len,
          nx: nx, ny: ny, wall: wall, edge: i, fullLen: len, t0: pc[0], t1: pc[1]
        });
      });
    }
    return segs;
  }

  /* 가벽/배식구(주방 출입구) 세그먼트 */
  function dividerSegs(room) {
    var d = room.divider; if (!d) return [];
    var W = room.w, H = room.h, segs = [];
    if (d.axis === 'x') {
      var at = clamp(d.at, 0, W), a = clamp(d.a, 0, H), b = clamp(d.b, a, H);
      if (a > 0.5) segs.push({ x1: at, y1: 0, x2: at, y2: a });
      if (b < H - 0.5) segs.push({ x1: at, y1: b, x2: at, y2: H });
    } else {
      var aty = clamp(d.at, 0, H), ax = clamp(d.a, 0, W), bx = clamp(d.b, ax, W);
      if (ax > 0.5) segs.push({ x1: 0, y1: aty, x2: ax, y2: aty });
      if (bx < W - 0.5) segs.push({ x1: bx, y1: aty, x2: W, y2: aty });
    }
    return segs;
  }

  /* 주방/홀 구역 상자 */
  function zoneBoxes(room) {
    var W = room.w, H = room.h, d = room.divider;
    if (!d) return { kitchen: { x: 0, y: 0, w: W, h: H }, hall: null };
    if (d.axis === 'x') {
      var at = clamp(d.at, 0, W);
      if (d.side === 'right') return { kitchen: { x: at, y: 0, w: W - at, h: H }, hall: { x: 0, y: 0, w: at, h: H } };
      return { kitchen: { x: 0, y: 0, w: at, h: H }, hall: { x: at, y: 0, w: W - at, h: H } };
    }
    var aty = clamp(d.at, 0, H);
    if (d.side === 'bottom') return { kitchen: { x: 0, y: aty, w: W, h: H - aty }, hall: { x: 0, y: 0, w: W, h: aty } };
    return { kitchen: { x: 0, y: 0, w: W, h: aty }, hall: { x: 0, y: aty, w: W, h: H - aty } };
  }
  function viewBox(room, zone) {
    var zb = zoneBoxes(room);
    if (zone === 'hall' && zb.hall) return zb.hall;
    if (zone === 'kitchen' && room.divider) return zb.kitchen;
    return { x: 0, y: 0, w: room.w, h: room.h };
  }

  /* 폴리곤 안에서 axis 좌표 at 선분이 닿는 구간 (다른 축 기준) */
  function floorSpansAt(poly, axis, at) {
    var vals = [];
    poly.forEach(function (p) { vals.push(axis === 'x' ? p[1] : p[0]); });
    vals.sort(function (a, b) { return a - b; });
    var spans = [], cur = null;
    for (var i = 0; i < vals.length - 1; i++) {
      var v0 = vals[i], v1 = vals[i + 1];
      if (v1 - v0 < 0.01) continue;
      var mid = (v0 + v1) / 2;
      var inside = axis === 'x' ? pointInPoly(at + 0.05, mid, poly) : pointInPoly(mid, at + 0.05, poly);
      if (inside) {
        if (cur && Math.abs(cur[1] - v0) < 0.01) cur[1] = v1;
        else { cur = [v0, v1]; spans.push(cur); }
      } else cur = null;
    }
    return spans;
  }

  // ------------------------------------------------------------------
  // 상태 로드 / 저장
  // ------------------------------------------------------------------
  function loadState() {
    var room = null, index = null;
    try { room = JSON.parse(store.get(K_ROOM) || 'null'); } catch (e) { room = null; }
    try { index = JSON.parse(store.get(K_INDEX) || 'null'); } catch (e) { index = null; }
    var valid = room && room.v === 2 && index && Object.prototype.toString.call(index) === '[object Array]' && typeof room.w === 'number';
    if (valid) {
      S.room = normalizeRoom(room);
      S.items = [];
      storedIds = [];
      index.forEach(function (id) {
        try {
          var it = JSON.parse(store.get(K_ITEM + id) || 'null');
          if (it && defOf(it.t)) {
            var nIt = normalizeItem(it, id);
            S.items.push(nIt);
            storedIds.push(nIt.id);
          }
        } catch (e2) { /* skip broken item */ }
      });
    } else {
      // 이전(v1) 저장값은 통합 기본 프리셋으로 전환하고, 예전 키는 바로 정리한다.
      // 저장값이 아예 없는 첫 실행에서는 아무것도 쓰지 않는다.
      var hadLegacy = !!(room || index);
      storedIds = (index && Object.prototype.toString.call(index) === '[object Array]') ? index.slice() : [];
      applyPresetInMemory(PRESETS[0]);
      if (hadLegacy) persistAll();
    }
    S.snap = store.get(K_SNAP) !== '0';
  }

  function applyPresetInMemory(preset) {
    S.room = normalizeRoom({
      w: preset.w, h: preset.h,
      door: preset.door, pass: preset.pass || { wall: 'none' },
      divider: preset.divider || null,
      cut: preset.cut || { kind: 'none' },
      preset: preset.id
    });
    S.room.preset = preset.id;
    S.items = preset.items.map(function (p) { return makeItem(p.t, p.x, p.y, p.rot, p.cond); });
    S.sel = null; S.wallSel = null; S.utilSel = null; S.drawWall = null;
    S.activeSaveId = null; S.activeSaveName = null;
    if (!S.utilities) S.utilities = []; // 프리셋에는 유틸 포인트가 없음 → 기존 포인트 유지? 새 도면이므로 비우지 않고 그대로 둠
  }

  function saveRoom() { store.set(K_ROOM, JSON.stringify(S.room)); }
  function saveItem(it) { store.set(K_ITEM + it.id, JSON.stringify(it)); }
  function saveIndex() { store.set(K_INDEX, JSON.stringify(S.items.map(function (i) { return i.id; }))); }
  function saveSnap() { store.set(K_SNAP, S.snap ? '1' : '0'); }

  /* 현재 상태 전체를 저장(이전에 저장했던 아이템 키는 정리) */
  function persistAll() {
    var keep = {};
    S.items.forEach(function (it) { keep[it.id] = true; saveItem(it); });
    storedIds.forEach(function (id) { if (!keep[id]) store.remove(K_ITEM + id); });
    storedIds = S.items.map(function (i) { return i.id; });
    saveIndex();
    saveRoom();
  }

  // ------------------------------------------------------------------
  // 기하 계산 : 겹침 / 경계(비정형 폴리곤) / 통로(최대너비 경로)
  // ------------------------------------------------------------------
  function rectsOverlap(a, b) {
    var EPS = 0.5;
    return a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS;
  }
  function rectDist(px, py, r) {
    var dx = Math.max(r.x - px, 0, px - (r.x + r.w));
    var dy = Math.max(r.y - py, 0, py - (r.y + r.h));
    return Math.hypot(dx, dy);
  }
  function segDist(px, py, s) {
    var dx = s[2] - s[0], dy = s[3] - s[1];
    var l2 = dx * dx + dy * dy;
    if (l2 === 0) return Math.hypot(px - s[0], py - s[1]);
    var t = ((px - s[0]) * dx + (py - s[1]) * dy) / l2;
    t = clamp(t, 0, 1);
    return Math.hypot(px - (s[0] + t * dx), py - (s[1] + t * dy));
  }

  /* 임의 각도 선분 ↔ 축 정렬 사각형(안쪽 eps만큼 줄인 영역) 교차 — Liang–Barsky */
  function edgeCrossesRect(e, r, eps) {
    var rx1 = r.x + eps, rx2 = r.x + r.w - eps, ry1 = r.y + eps, ry2 = r.y + r.h - eps;
    if (rx2 <= rx1 || ry2 <= ry1) return false;
    var x1 = e.x1, y1 = e.y1, dx = e.x2 - e.x1, dy = e.y2 - e.y1;
    var t0 = 0, t1 = 1;
    function clip(p, q) {
      if (Math.abs(p) < 1e-12) return q >= 0;
      var t = q / p;
      if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
      else { if (t < t0) return false; if (t < t1) t1 = t; }
      return true;
    }
    if (!clip(-dx, x1 - rx1)) return false;
    if (!clip(dx, rx2 - x1)) return false;
    if (!clip(-dy, y1 - ry1)) return false;
    if (!clip(dy, ry2 - y1)) return false;
    return t0 <= t1;
  }
  function rectInsideFloor(r, poly, edges) {
    var eps = 0.5, i;
    var ix = Math.min(1, r.w / 4), iy = Math.min(1, r.h / 4);
    var pts = [
      [r.x + ix, r.y + iy], [r.x + r.w - ix, r.y + iy],
      [r.x + r.w - ix, r.y + r.h - iy], [r.x + ix, r.y + r.h - iy],
      [r.x + r.w / 2, r.y + r.h / 2]
    ];
    for (i = 0; i < pts.length; i++) if (!pointInPoly(pts[i][0], pts[i][1], poly)) return false;
    for (i = 0; i < edges.length; i++) if (edgeCrossesRect(edges[i], r, eps)) return false;
    return true;
  }

  /* 통로 계산 격자 — 바닥 폴리곤 안쪽 칸만 남기고 벽·가벽·기물까지 거리 */
  function buildRouteGrid(room, R, poly, wallSegs, divSegs) {
    var W = room.w, H = room.h;
    var nx = Math.max(0, Math.floor(W / GRID)), ny = Math.max(0, Math.floor(H / GRID));
    var N = nx * ny;
    var clear = new Float32Array(N);
    var segArr = [];
    wallSegs.concat(divSegs || []).forEach(function (s) { segArr.push([s.x1, s.y1, s.x2, s.y2]); });
    for (var j = 0; j < ny; j++) {
      var py = (j + 0.5) * GRID;
      for (var i = 0; i < nx; i++) {
        var px = (i + 0.5) * GRID;
        var k = j * nx + i;
        if (!pointInPoly(px, py, poly)) { clear[k] = 0; continue; }
        var c = Infinity, s, r;
        for (s = 0; s < segArr.length; s++) { var d = segDist(px, py, segArr[s]); if (d < c) c = d; }
        for (r = 0; r < R.length; r++) { var d2 = rectDist(px, py, R[r]); if (d2 < c) { c = d2; if (c <= 0) break; } }
        clear[k] = c > 0 ? c : 0;
      }
    }
    return { nx: nx, ny: ny, clear: clear };
  }

  /* start 좌표 → targetBox 구역까지, 가장 넓은 통로의 최소 폭(병목)과 경로 */
  function findRoute(grid, start, targetBox) {
    var nx = grid.nx, ny = grid.ny, clear = grid.clear;
    if (nx < 4 || ny < 4) return { width: 0, path: [], bottleneck: null, none: true };
    var N = nx * ny, i, j;
    var si = clamp(Math.floor(start.x / GRID), 0, nx - 1);
    var sj = clamp(Math.floor(start.y / GRID), 0, ny - 1);
    var startIdx = sj * nx + si;
    if (!(clear[startIdx] > 0)) return { width: 0, path: [], bottleneck: null, none: true };

    var tx1 = Math.min(targetBox.x1, targetBox.x2), tx2 = Math.max(targetBox.x1, targetBox.x2);
    var ty1 = Math.min(targetBox.y1, targetBox.y2), ty2 = Math.max(targetBox.y1, targetBox.y2);
    var isTarget = new Uint8Array(N), anyTarget = false;
    for (j = 0; j < ny; j++) {
      var py = (j + 0.5) * GRID;
      if (py < ty1 || py > ty2) continue;
      for (i = 0; i < nx; i++) {
        var px = (i + 0.5) * GRID;
        if (px < tx1 || px > tx2) continue;
        var kk = j * nx + i;
        if (clear[kk] > 0) { isTarget[kk] = 1; anyTarget = true; }
      }
    }
    if (!anyTarget) return { width: 0, path: [], bottleneck: null, none: true };

    var cap = new Float32Array(N);
    for (i = 0; i < N; i++) cap[i] = -1;
    var prev = new Int32Array(N);
    for (i = 0; i < N; i++) prev[i] = -1;
    var hIdx = [], hVal = [];
    function hPush(idx, val) {
      var n = hIdx.length;
      hIdx.push(idx); hVal.push(val);
      while (n > 0) {
        var par = (n - 1) >> 1;
        if (hVal[par] >= hVal[n]) break;
        var ti = hIdx[par]; hIdx[par] = hIdx[n]; hIdx[n] = ti;
        var tv = hVal[par]; hVal[par] = hVal[n]; hVal[n] = tv;
        n = par;
      }
    }
    function hPop() {
      var topI = hIdx[0], topV = hVal[0];
      var li = hIdx.pop(), lv = hVal.pop();
      if (hIdx.length > 0) {
        hIdx[0] = li; hVal[0] = lv;
        var n = 0, len = hIdx.length;
        for (;;) {
          var l = 2 * n + 1, rr = l + 1, m = n;
          if (l < len && hVal[l] > hVal[m]) m = l;
          if (rr < len && hVal[rr] > hVal[m]) m = rr;
          if (m === n) break;
          var ti = hIdx[m]; hIdx[m] = hIdx[n]; hIdx[n] = ti;
          var tv = hVal[m]; hVal[m] = hVal[n]; hVal[n] = tv;
          n = m;
        }
      }
      return [topI, topV];
    }

    cap[startIdx] = 1e9;
    hPush(startIdx, 1e9);
    var bestT = -1, bestCap = -1;
    while (hIdx.length > 0) {
      var popped = hPop();
      var u = popped[0], pv = popped[1];
      if (pv < cap[u] - 1e-6) continue;
      if (isTarget[u]) { bestT = u; bestCap = cap[u]; break; }
      var ui = u % nx, uj = (u - ui) / nx;
      for (var dj = -1; dj <= 1; dj++) {
        for (var di = -1; di <= 1; di++) {
          if (di === 0 && dj === 0) continue;
          var vi = ui + di, vj = uj + dj;
          if (vi < 0 || vj < 0 || vi >= nx || vj >= ny) continue;
          var v = vj * nx + vi;
          var cv = clear[v];
          if (cv <= 0) continue;
          var nc = pv < cv ? pv : cv;
          if (nc > cap[v]) { cap[v] = nc; prev[v] = u; hPush(v, nc); }
        }
      }
    }
    if (bestT < 0) return { width: 0, path: [], bottleneck: null, none: true };

    // 2단계: 병목 폭을 유지하는 칸들만 지나는 '최단' 경로
    hIdx.length = 0; hVal.length = 0;
    var dArr = new Float32Array(N), pArr = new Int32Array(N);
    for (i = 0; i < N; i++) { dArr[i] = 1e18; pArr[i] = -1; }
    dArr[startIdx] = 0;
    hPush(startIdx, 0);
    var reachOK = false;
    while (hIdx.length > 0) {
      var pr = hPop();
      var cu = pr[0], cd = -pr[1];
      if (cd > dArr[cu] + 1e-5) continue;
      if (cu === bestT) { reachOK = true; break; }
      var cui = cu % nx, cuj = (cu - cui) / nx;
      for (var djj = -1; djj <= 1; djj++) {
        for (var dii = -1; dii <= 1; dii++) {
          if (dii === 0 && djj === 0) continue;
          var cvi = cui + dii, cvj = cuj + djj;
          if (cvi < 0 || cvj < 0 || cvi >= nx || cvj >= ny) continue;
          var cvv = cvj * nx + cvi;
          if (cvv !== bestT && clear[cvv] < bestCap - 1e-5) continue;
          var step = (dii !== 0 && djj !== 0) ? 1.41421356 : 1;
          var ndd = cd + step;
          if (ndd < dArr[cvv] - 1e-5) { dArr[cvv] = ndd; pArr[cvv] = cu; hPush(cvv, -ndd); }
        }
      }
    }
    var path = [];
    var cur = bestT, guard = 0;
    if (reachOK || pArr[bestT] !== -1) {
      while (cur !== -1 && guard < 200000) {
        path.push({ x: (cur % nx + 0.5) * GRID, y: (Math.floor(cur / nx) + 0.5) * GRID });
        if (cur === startIdx) break;
        cur = pArr[cur];
        guard++;
      }
    } else {
      cur = bestT;
      while (cur !== -1 && guard < 200000) {
        path.push({ x: (cur % nx + 0.5) * GRID, y: (Math.floor(cur / nx) + 0.5) * GRID });
        if (cur === startIdx) break;
        cur = prev[cur];
        guard++;
      }
    }
    path.reverse();
    var width = Math.round((2 * bestCap + GRID / 2) / 10) * 10;
    var bn = null, bnC = Infinity;
    for (i = 1; i < path.length; i++) {
      var ci = Math.floor(path[i].x / GRID) + Math.floor(path[i].y / GRID) * nx;
      if (clear[ci] < bnC) { bnC = clear[ci]; bn = path[i]; }
    }
    return { width: width, path: path, bottleneck: bn, raw: bestCap, none: false };
  }

  function firstOpening(room, kind) {
    var ops = room.openings || [];
    for (var i = 0; i < ops.length; i++) if (ops[i].kind === kind) return ops[i];
    return null;
  }
  function doorStart(room) {
    var poly = floorPoly(room);
    var dOp = firstOpening(room, 'door') || (room.openings && room.openings.length ? room.openings[0] : null);
    if (dOp && dOp.edge >= 0 && dOp.edge < poly.length) {
      var g = openingGeom(poly, dOp);
      return { x: g.mid[0] + g.nx * 25, y: g.mid[1] + g.ny * 25 };
    }
    var c = polyCentroid(poly);
    return { x: c[0], y: c[1] };
  }
  function passTarget(room) {
    var poly = floorPoly(room);
    var pOp = firstOpening(room, 'pass');
    if (!pOp || pOp.edge < 0 || pOp.edge >= poly.length) return { x1: 0, x2: room.w, y1: 0, y2: room.h };
    var g = openingGeom(poly, pOp);
    // 벽 안쪽 600~1400mm 띠의 축 정렬 바운딩 박스 (임의 각도 변도 커버)
    var pts = [
      [g.p0[0] + g.nx * 600, g.p0[1] + g.ny * 600], [g.p1[0] + g.nx * 600, g.p1[1] + g.ny * 600],
      [g.p0[0] + g.nx * 1400, g.p0[1] + g.ny * 1400], [g.p1[0] + g.nx * 1400, g.p1[1] + g.ny * 1400]
    ];
    var x1 = Infinity, x2 = -Infinity, y1 = Infinity, y2 = -Infinity;
    pts.forEach(function (p) { x1 = Math.min(x1, p[0]); x2 = Math.max(x2, p[0]); y1 = Math.min(y1, p[1]); y2 = Math.max(y2, p[1]); });
    return { x1: clamp(x1, 0, room.w), x2: clamp(x2, 0, room.w), y1: clamp(y1, 0, room.h), y2: clamp(y2, 0, room.h) };
  }
  function hallTarget(room) {
    var d = room.divider, W = room.w, H = room.h;
    if (d.axis === 'x') {
      var at = clamp(d.at, 0, W);
      return d.side === 'right'
        ? { x1: at - 750, x2: at - 50, y1: d.a, y2: d.b }
        : { x1: at + 50, x2: Math.min(W, at + 750), y1: d.a, y2: d.b };
    }
    var aty = clamp(d.at, 0, H);
    return d.side === 'bottom'
      ? { x1: d.a, x2: d.b, y1: aty - 750, y2: aty - 50 }
      : { x1: d.a, x2: d.b, y1: aty + 50, y2: Math.min(H, aty + 750) };
  }
  function kitchenStart(room) {
    var d = room.divider, W = room.w, H = room.h;
    if (d.axis === 'x') { var at = clamp(d.at, 0, W); return { x: d.side === 'right' ? at + 25 : at - 25, y: (d.a + d.b) / 2 }; }
    var aty = clamp(d.at, 0, H);
    return { x: (d.a + d.b) / 2, y: d.side === 'bottom' ? aty + 25 : aty - 25 };
  }
  function kitchenTarget(room) {
    var zb = zoneBoxes(room).kitchen, d = room.divider, mx = 100, my = 100;
    if (d.axis === 'x') {
      if (d.side === 'right') return { x1: zb.x + zb.w * 0.55, x2: zb.x + zb.w - mx, y1: zb.y + my, y2: zb.y + zb.h - my };
      return { x1: zb.x + mx, x2: zb.x + zb.w * 0.45, y1: zb.y + my, y2: zb.y + zb.h - my };
    }
    if (d.side === 'bottom') return { x1: zb.x + mx, x2: zb.x + zb.w - mx, y1: zb.y + zb.h * 0.55, y2: zb.y + zb.h - my };
    return { x1: zb.x + mx, x2: zb.x + zb.w - mx, y1: zb.y + my, y2: zb.y + zb.h * 0.45 };
  }

  function analyze(room, items) {
    var poly = floorPoly(room);
    var R = items.map(function (it) { var r = rectOf(it); r.id = it.id; return r; });
    var wallEdges = boundarySegs(room, poly, false);
    var wallsClear = boundarySegs(room, poly, 'door');
    var divSegs = dividerSegs(room);
    var overlaps = [], oob = [], i, j;
    for (i = 0; i < R.length; i++) {
      for (j = i + 1; j < R.length; j++) {
        if (rectsOverlap(R[i], R[j])) overlaps.push({ a: R[i].id, b: R[j].id });
      }
    }
    for (i = 0; i < R.length; i++) if (!rectInsideFloor(R[i], poly, wallEdges)) oob.push(R[i].id);

    var grid = buildRouteGrid(room, R, poly, wallsClear, divSegs);
    var routes = { kitchen: null, hall: null };
    if (room.divider) {
      routes.hall = findRoute(grid, doorStart(room), hallTarget(room));
      routes.kitchen = findRoute(grid, kitchenStart(room), kitchenTarget(room));
    } else if (firstOpening(room, 'pass')) {
      routes.kitchen = findRoute(grid, doorStart(room), passTarget(room));
    } else {
      routes.kitchen = findRoute(grid, doorStart(room), { x1: 0, x2: room.w, y1: 0, y2: room.h });
    }

    // 기둥·죽는 공간 ↔ 기물 좁은 이격 (지나가기 어려운 틈)
    var colGaps = [];
    for (i = 0; i < items.length; i++) {
      var ia = infoOf(items[i]); if (!ia || ia.zone !== 'obstacle') continue;
      var ra = rectOf(items[i]);
      for (j = 0; j < items.length; j++) {
        if (i === j) continue;
        var ib = infoOf(items[j]); if (!ib || ib.zone === 'obstacle') continue;
        var rb = rectOf(items[j]);
        if (rectsOverlap(ra, rb)) continue;
        var dx = Math.max(0, ra.x - (rb.x + rb.w), rb.x - (ra.x + ra.w));
        var dy = Math.max(0, ra.y - (rb.y + rb.h), rb.y - (ra.y + ra.h));
        var gap = (dx > 0 && dy > 0) ? Math.hypot(dx, dy) : Math.max(dx, dy);
        if (gap > 0.5 && gap < COL_GAP_MIN) colGaps.push({ obs: items[i].id, item: items[j].id, gap: Math.round(gap) });
      }
    }
    return { overlaps: overlaps, oob: oob, routes: routes, poly: poly, colGaps: colGaps, W: room.w, H: room.h };
  }

  /* 선택 기물과 다른 기물 사이의 최소 이격 거리 */
  function nearestGap(selId) {
    var sel = findItem(selId);
    if (!sel) return null;
    var a = rectOf(sel), best = null;
    for (var i = 0; i < S.items.length; i++) {
      var o = S.items[i];
      if (o.id === selId) continue;
      var b = rectOf(o);
      var dx = Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w));
      var dy = Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h));
      var gap = (dx > 0 && dy > 0) ? Math.hypot(dx, dy) : Math.max(dx, dy);
      if (!best || gap < best.gap) best = { gap: gap, item: o, overlap: rectsOverlap(a, b) };
    }
    return best;
  }

  // ------------------------------------------------------------------
  // 테마 색 읽기
  // ------------------------------------------------------------------
  var theme = {
    ground: '#F6F7F9', card: '#FFFFFF', fill: '#F3F4F6', fill2: '#E9EBEF', text: '#111214',
    quiet: '#6B7078', faint: '#9AA0A8', key: '#000000', onKey: '#FFFFFF', line: '#D9DCE1',
    red: '#B3261E', redBg: '#FBE9E7', amber: '#8A5200', amberBg: '#FBF0D9', green: '#146B3A', greenBg: '#E4F2E9',
    cat: { heat: '#C2452A', cold: '#2B63C0', wash: '#147A62', seating: '#A96A12', hallop: '#5B4BC4', obs: '#4B5563' }, dark: false
  };
  function readTheme() {
    try {
      var cs = window.getComputedStyle(document.documentElement);
      var g = function (n) { return (cs.getPropertyValue(n) || '').trim(); };
      var map = {
        ground: '--ground', card: '--card', fill: '--fill', fill2: '--fill-2', text: '--text', quiet: '--quiet',
        faint: '--faint', key: '--key', onKey: '--on-key', line: '--line', red: '--red', redBg: '--red-bg',
        amber: '--amber', amberBg: '--amber-bg', green: '--green', greenBg: '--green-bg'
      };
      Object.keys(map).forEach(function (k) { var v = g(map[k]); if (v) theme[k] = v; });
      ['heat', 'cold', 'wash', 'seating', 'hallop', 'obs'].forEach(function (k) {
        var v = g('--cat-' + k); if (v) theme.cat[k] = v;
      });
      theme.dark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    } catch (e) { /* 기본값 유지 */ }
  }
  function catColor(inf) {
    if (inf.zone === 'obstacle') return theme.cat.obs;
    return theme.cat[inf.cat] || theme.text;
  }

  // ------------------------------------------------------------------
  // DOM refs · canvas 공통
  // ------------------------------------------------------------------
  var els = {};
  function cacheEls() {
    ['statusBadge', 'statusText', 'tab2d', 'tab3d', 'tools2d', 'tools3d', 'snapToggle', 'zoom3d', 'btnResetView',
      'zoneAll', 'zoneKitchen', 'zoneHall', 'zoneBar',
      'stage', 'wrap2d', 'wrap3d', 'planCanvas', 'view3d', 'floatBar', 'fbRotate', 'fbCopy', 'fbCond', 'fbCondText', 'fbDelete',
      'checkChips', 'warnList', 'selBody', 'presetList', 'roomW', 'roomH', 'roomMeta',
      'btnFloorSheet', 'btnResetLayout', 'btnClear', 'catSearch', 'catChips', 'catalogList', 'btnNewCustom',
      'quoteNow', 'quoteSub', 'quoteSave', 'quoteZones', 'btnAllNew', 'btnAllUsed', 'quoteTable', 'quoteTotal', 'quoteNote', 'btnCopyQuote',
      'sumSeats', 'sumSeatsSub', 'sumKitchen', 'sumHall', 'sumObs',
      'toast', 'sheetBackdrop', 'sheetMsg', 'sheetSub', 'sheetCancel', 'sheetOk',
      'summaryBackdrop', 'summaryText', 'summarySelect', 'summaryClose',
      'floorBackdrop', 'floorClose', 'floorDone', 'shapeChips', 'shapeOpts', 'obsKindChips', 'obsW', 'obsH', 'btnAddObs',
      'customBackdrop', 'customClose', 'cfName', 'cfZoneChips', 'cfCatChips', 'cfW', 'cfD', 'cfH', 'cfNew', 'cfUsed', 'cfSeats', 'cfSeatsField', 'cfCancel', 'cfSubmit',
      'modePlace', 'modeWall', 'modeUtil', 'wallBar', 'utilBar', 'btnDrawWall', 'btnDrawUndo', 'btnDrawClear', 'freeAngleToggle',
      'btnAddDoor', 'btnAddPass', 'utilTypeChips', 'utilHint', 'energyChips', 'energyBox', 'btnSavePng',
      'btnShelf', 'shelfBackdrop', 'shelfClose', 'shelfName', 'btnShelfSave', 'shelfList'
    ].forEach(function (id) { els[id] = $(id); });
  }

  var dprCache = null;
  function dprOf() {
    if (dprCache == null) dprCache = Math.min(window.devicePixelRatio || 1, 3);
    return dprCache;
  }
  function fitCanvas(cv) {
    var w = cv.clientWidth, h = cv.clientHeight;
    if (w < 2 || h < 2) return false;
    var dpr = dprOf();
    var bw = Math.round(w * dpr), bh = Math.round(h * dpr);
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
    return true;
  }

  // ------------------------------------------------------------------
  // 2D 평면
  // ------------------------------------------------------------------
  var plan = { scale: 1, ox: 0, oy: 0, vx: 0, vy: 0, cw: 0, ch: 0 };
  function computePlanView(cw, ch, vbOverride) {
    var vb = vbOverride || viewBox(S.room, S.zoneView);
    var pl = 24, pr = 24, pt = 28, pb = 26;
    var availW = Math.max(40, cw - pl - pr), availH = Math.max(40, ch - pt - pb);
    var sc = Math.min(availW / Math.max(1, vb.w), availH / Math.max(1, vb.h));
    plan.scale = sc; plan.vx = vb.x; plan.vy = vb.y;
    plan.ox = pl + (availW - vb.w * sc) / 2;
    plan.oy = pt + (availH - vb.h * sc) / 2;
    plan.cw = cw; plan.ch = ch;
    return plan;
  }
  function toMm(clientX, clientY) {
    var cv = els.planCanvas, r = cv.getBoundingClientRect();
    var px = clientX - r.left, py = clientY - r.top;
    return { x: (px - plan.ox) / plan.scale + plan.vx, y: (py - plan.oy) / plan.scale + plan.vy };
  }
  function hitTest(x, y) {
    for (var i = S.items.length - 1; i >= 0; i--) {
      var it = S.items[i], r = rectOf(it);
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return it;
    }
    return null;
  }

  function pill(ctx, text, x, y, fs, bg, fg, weight) {
    fs = fs || 11; weight = weight || 700;
    ctx.save();
    ctx.font = weight + ' ' + fs + 'px Pretendard, system-ui, sans-serif';
    var tw = ctx.measureText(text).width;
    var w = tw + 10, h = fs + 6;
    roundRectPath(ctx, x - w / 2, y - h / 2, w, h, h / 2);
    ctx.fillStyle = bg; ctx.fill();
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 0.5);
    ctx.restore();
    return w;
  }

  function wrapText(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW * 1.15) return [text];
    var sp = text.lastIndexOf(' ');
    if (sp > 0) return [text.slice(0, sp), text.slice(sp + 1)];
    var mid = Math.ceil(text.length / 2);
    return [text.slice(0, mid), text.slice(mid)];
  }

  function openingPx(o, X, Y, W, H) {
    if (o.wall === 'bottom') return { x1: X(o.a), y1: Y(H), x2: X(o.b), y2: Y(H), nx: 0, ny: -1, tx: 1, ty: 0 };
    if (o.wall === 'top') return { x1: X(o.a), y1: Y(0), x2: X(o.b), y2: Y(0), nx: 0, ny: 1, tx: 1, ty: 0 };
    if (o.wall === 'left') return { x1: X(0), y1: Y(o.a), x2: X(0), y2: Y(o.b), nx: 1, ny: 0, tx: 0, ty: 1 };
    return { x1: X(W), y1: Y(o.a), x2: X(W), y2: Y(o.b), nx: -1, ny: 0, tx: 0, ty: 1 };
  }

  function rdp(pts, eps) {
    if (!pts || pts.length < 3) return (pts || []).slice();
    function perp(p, a, b) {
      var dx = b.x - a.x, dy = b.y - a.y;
      var l = Math.hypot(dx, dy) || 1;
      return Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / l;
    }
    function rec(arr) {
      if (arr.length < 3) return arr.slice();
      var maxD = -1, idx = -1;
      for (var i = 1; i < arr.length - 1; i++) {
        var dd = perp(arr[i], arr[0], arr[arr.length - 1]);
        if (dd > maxD) { maxD = dd; idx = i; }
      }
      if (maxD > eps && idx > 0) {
        var left = rec(arr.slice(0, idx + 1)), right = rec(arr.slice(idx));
        return left.slice(0, -1).concat(right);
      }
      return [arr[0], arr[arr.length - 1]];
    }
    return rec(pts);
  }
  function smoothPath(ctx, pts) {
    if (!pts || pts.length === 0) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length - 1; i++) {
      var mx = (pts[i].x + pts[i + 1].x) / 2, my = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    var last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
  }

  function drawPlan() {
    var cv = els.planCanvas;
    var cw = cv.clientWidth, ch = cv.clientHeight;
    if (cw < 20 || ch < 20) return;
    if (!fitCanvas(cv)) return;
    var ctx = cv.getContext('2d');
    if (!ctx) return;
    var dpr = dprOf();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    drawPlanCore(ctx, cw, ch, null);
  }

  /* 2D 평면 렌더 본체 — 화면 캔버스와 PNG 리포트(offscreen)가 함께 사용 */
  function drawPlanCore(ctx, cw, ch, opts) {
    var report = !!(opts && opts.report);
    computePlanView(cw, ch, report ? { x: 0, y: 0, w: S.room.w, h: S.room.h } : null);
    var sc = plan.scale, vx = plan.vx, vy = plan.vy;
    var X = function (x) { return plan.ox + (x - vx) * sc; };
    var Y = function (y) { return plan.oy + (y - vy) * sc; };
    var room = S.room, W = room.w, H = room.h;
    var A = S.analysis || analyze(room, S.items);
    var poly = A.poly;
    var i;

    function polyPath() {
      ctx.beginPath();
      for (var ii = 0; ii < poly.length; ii++) {
        if (ii) ctx.lineTo(X(poly[ii][0]), Y(poly[ii][1])); else ctx.moveTo(X(poly[ii][0]), Y(poly[ii][1]));
      }
      ctx.closePath();
    }

    // ---- 바닥(비정형 다각형) + 구역 틴트 + 격자
    ctx.save();
    polyPath();
    ctx.fillStyle = theme.ground; ctx.fill();
    ctx.clip();
    var zb = zoneBoxes(room);
    if (zb.hall) {
      ctx.fillStyle = rgba(theme.text, theme.dark ? 0.055 : 0.035);
      ctx.fillRect(X(zb.hall.x), Y(zb.hall.y), zb.hall.w * sc, zb.hall.h * sc);
      ctx.fillStyle = rgba(theme.cat.wash, theme.dark ? 0.06 : 0.035);
      ctx.fillRect(X(zb.kitchen.x), Y(zb.kitchen.y), zb.kitchen.w * sc, zb.kitchen.h * sc);
    }
    if (sc * 100 >= 7) {
      ctx.beginPath();
      for (i = 100; i < W; i += 100) { ctx.moveTo(X(i), Y(0)); ctx.lineTo(X(i), Y(H)); }
      for (i = 100; i < H; i += 100) { ctx.moveTo(X(0), Y(i)); ctx.lineTo(X(W), Y(i)); }
      ctx.strokeStyle = rgba(theme.line, 0.38); ctx.lineWidth = 0.6; ctx.stroke();
    }
    ctx.beginPath();
    for (i = 500; i < W; i += 500) { ctx.moveTo(X(i), Y(0)); ctx.lineTo(X(i), Y(H)); }
    for (i = 500; i < H; i += 500) { ctx.moveTo(X(0), Y(i)); ctx.lineTo(X(W), Y(i)); }
    ctx.strokeStyle = rgba(theme.line, 0.85); ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();

    // ---- 외벽 (폴리곤 경계, 출입문·배식구 구간은 비움)
    var wallW = clamp(110 * sc, 3.5, 9);
    var walls = boundarySegs(room, poly, 'all');
    ctx.save();
    ctx.strokeStyle = theme.dark ? '#B4BBC7' : theme.text; ctx.lineWidth = wallW; ctx.globalAlpha = 0.88; ctx.lineCap = 'butt';
    walls.forEach(function (sg) {
      ctx.beginPath(); ctx.moveTo(X(sg.x1), Y(sg.y1)); ctx.lineTo(X(sg.x2), Y(sg.y2)); ctx.stroke();
    });
    ctx.restore();

    // ---- 출입문 · 배식구 (폴리곤 변 위 개구부: 폭 치수 + 여닫이 회전 호)
    function drawOpeningDim(o, g, P0, P1, n, focus, label) {
      var off = Math.max(12, wallW + 5);
      var A0 = { x: P0.x - n.x * off, y: P0.y - n.y * off };
      var B0 = { x: P1.x - n.x * off, y: P1.y - n.y * off };
      ctx.save();
      ctx.strokeStyle = focus ? theme.key : theme.quiet; ctx.globalAlpha = 0.72; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(A0.x, A0.y); ctx.lineTo(B0.x, B0.y); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(A0.x - n.x * 4, A0.y - n.y * 4); ctx.lineTo(A0.x + n.x * 4, A0.y + n.y * 4);
      ctx.moveTo(B0.x - n.x * 4, B0.y - n.y * 4); ctx.lineTo(B0.x + n.x * 4, B0.y + n.y * 4);
      ctx.stroke();
      ctx.restore();
      var mx = (A0.x + B0.x) / 2, my = (A0.y + B0.y) / 2;
      pill(ctx, label + ' ' + Math.round(g.width) + 'mm',
        clamp(mx, Math.min(58, cw / 2), Math.max(cw / 2, cw - 58)),
        clamp(my, 12, ch - 12), 10,
        focus ? theme.key : rgba(theme.card, 0.94), focus ? theme.onKey : theme.text, 700);
    }
    function drawOpening2D(o) {
      if (o.edge < 0 || o.edge >= poly.length) return;
      var g = openingGeom(poly, o);
      var P0 = { x: X(g.p0[0]), y: Y(g.p0[1]) };
      var P1 = { x: X(g.p1[0]), y: Y(g.p1[1]) };
      var wpx = g.width * sc;
      var focus = !report && S.mode === 'wall' && S.wallSel && S.wallSel.kind === 'opening' && S.wallSel.id === o.id;
      var n = { x: g.nx, y: g.ny };
      if (o.kind === 'pass') {
        ctx.save();
        ctx.strokeStyle = focus ? theme.key : theme.text; ctx.globalAlpha = 0.6; ctx.lineWidth = focus ? 2.2 : 1.4;
        ctx.beginPath(); ctx.moveTo(P0.x, P0.y); ctx.lineTo(P1.x, P1.y); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(P0.x + n.x * 5, P0.y + n.y * 5); ctx.lineTo(P1.x + n.x * 5, P1.y + n.y * 5);
        ctx.setLineDash([5, 3]); ctx.stroke();
        ctx.restore();
        drawOpeningDim(o, g, P0, P1, n, focus, '배식구');
        return;
      }
      // 출입문: 경첩 + 문짝(90° 열림) + 점선 회전 호
      var hinge = g.hingeAtStart ? P0 : P1;
      var other = g.hingeAtStart ? P1 : P0;
      var openX = o.swing === 'out' ? -n.x : n.x;
      var openY = o.swing === 'out' ? -n.y : n.y;
      var hx = hinge.x, hy = hinge.y;
      var leafX = hx + openX * wpx, leafY = hy + openY * wpx;
      ctx.save();
      ctx.strokeStyle = focus ? theme.key : theme.text; ctx.globalAlpha = 0.85;
      ctx.lineWidth = focus ? 2.4 : 1.6; ctx.lineCap = 'round';
      // 문틀 양쪽 짧은 선
      ctx.beginPath();
      ctx.moveTo(P0.x - n.x * wallW * 0.45, P0.y - n.y * wallW * 0.45); ctx.lineTo(P0.x + n.x * wallW * 0.45, P0.y + n.y * wallW * 0.45);
      ctx.moveTo(P1.x - n.x * wallW * 0.45, P1.y - n.y * wallW * 0.45); ctx.lineTo(P1.x + n.x * wallW * 0.45, P1.y + n.y * wallW * 0.45);
      ctx.stroke();
      // 문짝 (열린 위치)
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(leafX, leafY); ctx.stroke();
      // 닫힌 위치 → 열린 위치 회전 호 (점선)
      var aClosed = Math.atan2(other.y - hy, other.x - hx);
      var aOpen = Math.atan2(openY, openX);
      var dAng = aOpen - aClosed;
      while (dAng > Math.PI) dAng -= Math.PI * 2;
      while (dAng < -Math.PI) dAng += Math.PI * 2;
      ctx.setLineDash([4, 4]); ctx.lineWidth = focus ? 1.8 : 1.2; ctx.globalAlpha = 0.7;
      ctx.beginPath(); ctx.arc(hx, hy, wpx, aClosed, aOpen, dAng < 0); ctx.stroke();
      ctx.restore();
      drawOpeningDim(o, g, P0, P1, n, focus, '출입문');
    }
    (room.openings || []).forEach(drawOpening2D);

    // ---- 가벽 / 배식구(주방 출입구)
    if (room.divider) {
      var dv = room.divider;
      var spans = dv.axis === 'x' ? floorSpansAt(poly, 'x', dv.at) : floorSpansAt(poly, 'y', dv.at);
      ctx.save();
      ctx.strokeStyle = theme.dark ? '#B4BBC7' : theme.text; ctx.lineWidth = wallW * 0.78; ctx.globalAlpha = 0.82; ctx.lineCap = 'butt';
      spans.forEach(function (sp) {
        subtractInterval(sp[0], sp[1], dv.a, dv.b).forEach(function (iv) {
          ctx.beginPath();
          if (dv.axis === 'x') { ctx.moveTo(X(dv.at), Y(iv[0])); ctx.lineTo(X(dv.at), Y(iv[1])); }
          else { ctx.moveTo(X(iv[0]), Y(dv.at)); ctx.lineTo(X(iv[1]), Y(dv.at)); }
          ctx.stroke();
        });
      });
      ctx.restore();
      // 배식구 문턱 점선 + 라벨
      ctx.save();
      ctx.strokeStyle = theme.text; ctx.globalAlpha = 0.45; ctx.lineWidth = 1.4;
      ctx.beginPath();
      if (dv.axis === 'x') { ctx.moveTo(X(dv.at), Y(dv.a)); ctx.lineTo(X(dv.at), Y(dv.b)); }
      else { ctx.moveTo(X(dv.a), Y(dv.at)); ctx.lineTo(X(dv.b), Y(dv.at)); }
      ctx.setLineDash([5, 3]); ctx.stroke();
      ctx.restore();
      if (S.zoneView === 'all') {
        var omx = dv.axis === 'x' ? X(dv.at) : X(dv.a + 150);
        var omy = dv.axis === 'x' ? Y(dv.a + 150) : Y(dv.at);
        pill(ctx, '배식구·주방 출입구 ' + Math.round(dv.b - dv.a), clamp(omx, 68, cw - 68), clamp(omy, 12, ch - 12), 10, rgba(theme.card, 0.94), theme.text, 700);
      }

      // 구역 라벨 (상단 벽 바깥 줄)
      var kz = zb.kitchen, hz = zb.hall;
      if (S.zoneView !== 'hall') pill(ctx, '주방 ' + kz.w + '×' + kz.h, clamp(X(kz.x + kz.w / 2), 46, cw - 46), clamp(Y(0) - 15, 11, ch - 11), 10, rgba(theme.card, 0.9), theme.quiet, 700);
      if (S.zoneView !== 'kitchen') pill(ctx, '홀 ' + hz.w + '×' + hz.h, clamp(X(hz.x + hz.w / 2), 46, cw - 46), clamp(Y(0) - 15, 11, ch - 11), 10, rgba(theme.card, 0.9), theme.quiet, 700);
    }

    // ---- 통로 (주방 / 홀 서빙)
    function drawRoute(rt, minW, label, frac, hide) {
      if (!rt || hide) return;
      if (rt.path && rt.path.length > 1) {
        var narrow = rt.width < minW;
        var simple = rdp(rt.path, 90);
        var pathPx = simple.map(function (p) { return { x: X(p.x), y: Y(p.y) }; });
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.strokeStyle = narrow ? theme.red : theme.green;
        ctx.globalAlpha = narrow ? 0.85 : 0.5;
        ctx.lineWidth = 2.4; ctx.setLineDash([7, 7]);
        smoothPath(ctx, pathPx); ctx.stroke();
        ctx.restore();
        if (rt.bottleneck) {
          ctx.save();
          ctx.beginPath(); ctx.arc(X(rt.bottleneck.x), Y(rt.bottleneck.y), 4.5, 0, Math.PI * 2);
          ctx.strokeStyle = narrow ? theme.red : theme.green; ctx.lineWidth = 1.6; ctx.stroke();
          ctx.restore();
        }
        var midP = rt.path[Math.floor(rt.path.length * frac)];
        pill(ctx, label + ' ' + rt.width + 'mm', clamp(X(midP.x), 64, cw - 64), clamp(Y(midP.y) - 14, 12, ch - 12), 10, rgba(theme.card, 0.94), narrow ? theme.red : theme.green, 800);
      } else {
        pill(ctx, label + ' 막힘', clamp(cw / 2, 40, cw - 40), clamp(ch - 18, 12, ch - 12), 10, theme.redBg, theme.red, 800);
      }
    }
    if (room.divider) {
      drawRoute(A.routes.kitchen, AISLE_MIN, '주방 통로', 0.45, S.zoneView === 'hall');
      drawRoute(A.routes.hall, HALL_AISLE_MIN, '홀 서빙 통로', 0.55, S.zoneView === 'kitchen');
    } else {
      drawRoute(A.routes.kitchen, AISLE_MIN, '주방 통로', 0.52, false);
    }

    // ---- 후드 배기 구역 (hood: true 열기구) — 기물 아래에 반투명 영역 + 점선 외곽
    S.items.forEach(function (it) {
      var inf = infoOf(it); if (!inf || !inf.c || !inf.c.hood) return;
      var r = rectOf(it);
      var hx1 = Math.max(0, r.x - 60), hy1 = Math.max(0, r.y - 60);
      var hx2 = Math.min(W, r.x + r.w + 60), hy2 = Math.min(H, r.y + r.h + 60);
      ctx.save();
      ctx.fillStyle = rgba(theme.amber, theme.dark ? 0.15 : 0.12);
      roundRectPath(ctx, X(hx1), Y(hy1), Math.max(1, (hx2 - hx1) * sc), Math.max(1, (hy2 - hy1) * sc), 4);
      ctx.fill();
      ctx.strokeStyle = theme.amber; ctx.globalAlpha = 0.8; ctx.lineWidth = 1.4; ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.restore();
    });

    // ---- 기물
    var overlapIds = {}, oobIds = {};
    A.overlaps.forEach(function (o) { overlapIds[o.a] = true; overlapIds[o.b] = true; });
    A.oob.forEach(function (id) { oobIds[id] = true; });
    var sel = (!report && S.mode === 'place' && S.sel) ? findItem(S.sel) : null;

    S.items.forEach(function (it) {
      var inf = infoOf(it); if (!inf) return;
      var f = foot(it);
      var px = X(it.x), py = Y(it.y), pw = f.w * sc, ph = f.h * sc;
      if (px > cw + 40 || py > ch + 40 || px + pw < -40 || py + ph < -40) return;
      var col = catColor(inf);
      var isObs = inf.zone === 'obstacle';
      var warn = !!overlapIds[it.id] || !!oobIds[it.id];
      var isSel = sel && sel.id === it.id;
      var rad = Math.min(6, pw * 0.14, ph * 0.14);

      roundRectPath(ctx, px + 1, py + 1, Math.max(2, pw - 2), Math.max(2, ph - 2), rad);
      ctx.fillStyle = rgba(col, theme.dark ? 0.24 : 0.13);
      ctx.fill();
      if (isObs) {
        ctx.fillStyle = rgba(col, theme.dark ? 0.34 : 0.26); ctx.fill();
        // 콘크리트 빗금
        ctx.save();
        roundRectPath(ctx, px + 1, py + 1, Math.max(2, pw - 2), Math.max(2, ph - 2), rad);
        ctx.clip();
        ctx.strokeStyle = rgba(col, theme.dark ? 0.75 : 0.7); ctx.lineWidth = 1.2;
        for (var hx = px - ph; hx < px + pw; hx += 11) {
          ctx.beginPath(); ctx.moveTo(hx, py + ph); ctx.lineTo(hx + ph, py); ctx.stroke();
        }
        ctx.restore();
      }
      if (warn) { ctx.fillStyle = rgba(theme.red, theme.dark ? 0.30 : 0.18); ctx.fill(); }
      if (isSel) { ctx.fillStyle = rgba(col, theme.dark ? 0.2 : 0.1); ctx.fill(); }

      // 앞면 표시
      if (!isObs && pw > 20 && ph > 20) {
        ctx.save();
        ctx.strokeStyle = col; ctx.globalAlpha = 0.95; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
        ctx.beginPath();
        if (it.rot === 0) { ctx.moveTo(px + 6, py + ph - 3.5); ctx.lineTo(px + pw - 6, py + ph - 3.5); }
        else if (it.rot === 90) { ctx.moveTo(px + 3.5, py + 6); ctx.lineTo(px + 3.5, py + ph - 6); }
        else if (it.rot === 180) { ctx.moveTo(px + 6, py + 3.5); ctx.lineTo(px + pw - 6, py + 3.5); }
        else { ctx.moveTo(px + pw - 3.5, py + 6); ctx.lineTo(px + pw - 3.5, py + ph - 6); }
        ctx.stroke();
        ctx.restore();
      }

      roundRectPath(ctx, px + 1, py + 1, Math.max(2, pw - 2), Math.max(2, ph - 2), rad);
      ctx.lineWidth = isSel ? 2.4 : (warn ? 2.2 : 1.4);
      ctx.strokeStyle = isSel ? theme.key : (warn ? theme.red : col);
      ctx.stroke();

      // 이름 / 치수
      if (pw > 24 && ph > 20) {
        var fs = clamp(Math.min(pw / 5.4, ph / 4.2), 8.5, 12.5);
        ctx.save();
        ctx.beginPath(); ctx.rect(px + 2, py + 2, Math.max(1, pw - 4), Math.max(1, ph - 4)); ctx.clip();
        ctx.font = '700 ' + fs + 'px Pretendard, system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        var lines = wrapText(ctx, inf.short, pw - 8);
        var lineH = fs * 1.12;
        var showDims = pw > 46 && ph > 32;
        var blockH = lines.length * lineH + (showDims ? fs * 0.95 : 0);
        var ty = py + ph / 2 - blockH / 2 + lineH / 2 + (showDims ? -fs * 0.25 : 0);
        ctx.fillStyle = theme.text;
        lines.forEach(function (ln) { ctx.fillText(ln, px + pw / 2, ty); ty += lineH; });
        if (showDims) {
          ctx.font = '500 ' + Math.max(8, fs - 2) + 'px Pretendard, system-ui, sans-serif';
          ctx.fillStyle = theme.quiet;
          ctx.fillText(inf.w + '×' + inf.d + (inf.seats && pw > 84 ? ' · ' + inf.seats + '석' : ''), px + pw / 2, ty + fs * 0.05);
        }
        ctx.restore();
      }
      if (it.cond === 'used' && !isObs) {
        if (pw >= 116 && ph >= 58) pill(ctx, '중고', px + pw - 19, py + 14, 9, theme.amberBg, theme.amber, 700);
        else if (pw > 26 && ph > 24) {
          ctx.save(); ctx.beginPath(); ctx.arc(px + pw - 8, py + 8, 3.4, 0, Math.PI * 2);
          ctx.fillStyle = theme.amber; ctx.fill(); ctx.restore();
        }
      }
      // 후드 필요 설비 표시
      if (inf.c && inf.c.hood && pw > 36 && ph > 26) {
        pill(ctx, '후드', px + 17, py + 12, 8.5, rgba(theme.amberBg, 0.96), theme.amber, 800);
      }
    });

    // ---- 겹침 영역 하이라이트
    A.overlaps.forEach(function (o) {
      var ia = findItem(o.a), ib = findItem(o.b);
      if (!ia || !ib) return;
      var ra = rectOf(ia), rb = rectOf(ib);
      var x1 = Math.max(ra.x, rb.x), y1 = Math.max(ra.y, rb.y);
      var x2 = Math.min(ra.x + ra.w, rb.x + rb.w), y2 = Math.min(ra.y + ra.h, rb.y + rb.h);
      if (x2 <= x1 || y2 <= y1) return;
      ctx.save();
      ctx.fillStyle = rgba(theme.red, 0.32);
      roundRectPath(ctx, X(x1), Y(y1), (x2 - x1) * sc, (y2 - y1) * sc, 3);
      ctx.fill();
      ctx.restore();
    });

    // ---- 선택 기물 치수선
    if (sel) {
      var f2 = foot(sel);
      var sx1 = sel.x, sy1 = sel.y, sx2 = sel.x + f2.w, sy2 = sel.y + f2.h;
      if (!room.free) {
        var midX = X((sx1 + sx2) / 2), midY = Y((sy1 + sy2) / 2);
        var dims = [
          { v: sx1, a: [X(0), midY], b: [X(sx1), midY], lx: (X(0) + X(sx1)) / 2, ly: midY - 13 },
          { v: W - sx2, a: [X(sx2), midY], b: [X(W), midY], lx: (X(sx2) + X(W)) / 2, ly: midY - 13 },
          { v: sy1, a: [midX, Y(0)], b: [midX, Y(sy1)], lx: midX + 30, ly: (Y(0) + Y(sy1)) / 2 },
          { v: H - sy2, a: [midX, Y(sy2)], b: [midX, Y(H)], lx: midX + 30, ly: (Y(sy2) + Y(H)) / 2 }
        ];
        ctx.save();
        ctx.strokeStyle = theme.key; ctx.globalAlpha = 0.55; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
        dims.forEach(function (dm) {
          if (Math.hypot(dm.b[0] - dm.a[0], dm.b[1] - dm.a[1]) > 2) {
            ctx.beginPath(); ctx.moveTo(dm.a[0], dm.a[1]); ctx.lineTo(dm.b[0], dm.b[1]); ctx.stroke();
          }
        });
        ctx.restore();
        dims.forEach(function (dm) {
          var tx = clamp(dm.lx, 22, cw - 22), ty = clamp(dm.ly, 11, ch - 11);
          pill(ctx, fmtNum(dm.v), tx, ty, 10, rgba(theme.card, 0.94), dm.v < 0 ? theme.red : theme.text, 700);
        });
      }

      // 최소 이격 (다른 기물까지)
      var nb = nearestGap(sel.id);
      if (nb && !nb.overlap && nb.gap > 0.5) {
        var ra2 = rectOf(sel), rb2 = rectOf(nb.item);
        var ax = clamp(rb2.x + rb2.w / 2, ra2.x, ra2.x + ra2.w);
        var ay = clamp(rb2.y + rb2.h / 2, ra2.y, ra2.y + ra2.h);
        var bx2 = clamp(ax, rb2.x, rb2.x + rb2.w);
        var by2 = clamp(ay, rb2.y, rb2.y + rb2.h);
        ctx.save();
        ctx.strokeStyle = theme.key; ctx.globalAlpha = 0.75; ctx.lineWidth = 1.2; ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.moveTo(X(ax), Y(ay)); ctx.lineTo(X(bx2), Y(by2)); ctx.stroke();
        ctx.restore();
        var gapBad = inf0(sel) && inf0(sel).zone === 'obstacle' && nb.gap < COL_GAP_MIN;
        pill(ctx, '이격 ' + Math.round(nb.gap) + 'mm', clamp(X((ax + bx2) / 2), 44, cw - 44), clamp(Y((ay + by2) / 2) + 12, 11, ch - 11), 10, rgba(theme.card, 0.94), gapBad ? theme.red : theme.text, 700);
      }
    }

    // ---- 방 치수
    pill(ctx, W + 'mm', clamp(X(W / 2), 30, cw - 30), clamp(Y(0) - 15, 11, ch - 11), 10, rgba(theme.card, 0.9), theme.quiet, 700);
    ctx.save();
    ctx.translate(clamp(X(0) - 15, 11, cw - 11), Y(H / 2));
    ctx.rotate(-Math.PI / 2);
    pill(ctx, H + 'mm', 0, 0, 10, rgba(theme.card, 0.9), theme.quiet, 700);
    ctx.restore();

    // ---- 벽·문 편집 오버레이 (꼭짓점 핸들 · 변 치수선 · 면적)
    if (!report && S.mode === 'wall' && !S.drawWall) {
      for (var vi = 0; vi < poly.length; vi++) {
        var a2 = poly[vi], b2 = poly[(vi + 1) % poly.length];
        var dxe = b2[0] - a2[0], dye = b2[1] - a2[1], le = Math.hypot(dxe, dye);
        if (le > 1) {
          var uxe = dxe / le, uye = dye / le;
          var ox = uye, oy = -uxe; // 바깥쪽 법선
          var offPx = 20;
          var ax2 = X(a2[0]) + ox * offPx, ay2 = Y(a2[1]) + oy * offPx;
          var bx3 = X(b2[0]) + ox * offPx, by3 = Y(b2[1]) + oy * offPx;
          ctx.save();
          ctx.strokeStyle = theme.key; ctx.globalAlpha = 0.35; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(ax2, ay2); ctx.lineTo(bx3, by3); ctx.stroke();
          ctx.globalAlpha = 0.22;
          ctx.beginPath();
          ctx.moveTo(X(a2[0]), Y(a2[1])); ctx.lineTo(ax2, ay2);
          ctx.moveTo(X(b2[0]), Y(b2[1])); ctx.lineTo(bx3, by3);
          ctx.stroke();
          ctx.globalAlpha = 0.55;
          ctx.beginPath();
          ctx.moveTo(ax2 - ox * 4, ay2 - oy * 4); ctx.lineTo(ax2 + ox * 4, ay2 + oy * 4);
          ctx.moveTo(bx3 - ox * 4, by3 - oy * 4); ctx.lineTo(bx3 + ox * 4, by3 + oy * 4);
          ctx.stroke();
          ctx.restore();
          pill(ctx, fmtNum(Math.round(le)) + 'mm', clamp((ax2 + bx3) / 2, 44, cw - 44), clamp((ay2 + by3) / 2, 12, ch - 12), 10, rgba(theme.card, 0.94), theme.quiet, 700);
        }
      }
      for (vi = 0; vi < poly.length; vi++) {
        var vpx = X(poly[vi][0]), vpy = Y(poly[vi][1]);
        var selV = S.wallSel && S.wallSel.kind === 'vertex' && S.wallSel.index === vi;
        ctx.save();
        ctx.beginPath(); ctx.arc(vpx, vpy, selV ? 9 : 6.5, 0, Math.PI * 2);
        ctx.fillStyle = selV ? theme.key : theme.card;
        ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = theme.key; ctx.stroke();
        if (selV) { ctx.beginPath(); ctx.arc(vpx, vpy, 3, 0, Math.PI * 2); ctx.fillStyle = theme.onKey; ctx.fill(); }
        ctx.restore();
      }
      var areaM2 = polyArea(poly) / 1000000;
      var ctr = polyCentroid(poly);
      var areaTxt = '약 ' + (areaM2 / 3.3058).toFixed(1) + '평 (' + areaM2.toFixed(1) + '㎡)';
      pill(ctx, areaTxt, clamp(X(ctr[0]), 78, Math.max(78, cw - 78)), clamp(Y(ctr[1]), 16, ch - 16), 12, rgba(theme.card, 0.96), theme.text, 800);
    }

    // ---- 선으로 새로 그리기 (진행 중)
    if (!report && S.mode === 'wall' && S.drawWall) {
      var dp = S.drawWall.pts || [];
      var hover = S.drawWall.hover;
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = theme.key; ctx.lineWidth = 2.4;
      if (dp.length > 0) {
        ctx.beginPath();
        ctx.moveTo(X(dp[0].x), Y(dp[0].y));
        for (var di = 1; di < dp.length; di++) ctx.lineTo(X(dp[di].x), Y(dp[di].y));
        ctx.stroke();
      }
      if (hover && dp.length > 0) {
        ctx.setLineDash([6, 5]); ctx.globalAlpha = 0.7; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(X(dp[dp.length - 1].x), Y(dp[dp.length - 1].y)); ctx.lineTo(X(hover.x), Y(hover.y)); ctx.stroke();
        if (dp.length >= 3) {
          ctx.beginPath(); ctx.moveTo(X(hover.x), Y(hover.y)); ctx.lineTo(X(dp[0].x), Y(dp[0].y)); ctx.stroke();
        }
        ctx.setLineDash([]); ctx.globalAlpha = 1;
        var hd = Math.hypot(hover.x - dp[dp.length - 1].x, hover.y - dp[dp.length - 1].y);
        pill(ctx, fmtNum(Math.round(hd)) + 'mm', clamp(X((dp[dp.length - 1].x + hover.x) / 2), 44, cw - 44), clamp(Y((dp[dp.length - 1].y + hover.y) / 2) - 12, 12, ch - 12), 10, rgba(theme.card, 0.94), theme.key, 700);
      }
      ctx.restore();
      for (var ei = 1; ei < dp.length; ei++) {
        var l0 = dp[ei - 1], l1 = dp[ei];
        var ll = Math.hypot(l1.x - l0.x, l1.y - l0.y);
        pill(ctx, fmtNum(Math.round(ll)) + 'mm', clamp(X((l0.x + l1.x) / 2), 44, cw - 44), clamp(Y((l0.y + l1.y) / 2) - 12, 12, ch - 12), 10, rgba(theme.card, 0.94), theme.text, 700);
      }
      for (var pi = 0; pi < dp.length; pi++) {
        var pxp = X(dp[pi].x), pyp = Y(dp[pi].y);
        var isFirst = pi === 0;
        ctx.save();
        if (isFirst && dp.length >= 3) {
          ctx.beginPath(); ctx.arc(pxp, pyp, 12, 0, Math.PI * 2);
          ctx.strokeStyle = theme.green; ctx.lineWidth = 2; ctx.setLineDash([3, 3]); ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.beginPath(); ctx.arc(pxp, pyp, isFirst ? 7.5 : 5.5, 0, Math.PI * 2);
        ctx.fillStyle = isFirst ? theme.key : theme.card; ctx.fill();
        ctx.strokeStyle = theme.key; ctx.lineWidth = 2; ctx.stroke();
        ctx.restore();
      }
      var hintTxt = dp.length === 0 ? '벽의 첫 점을 눌러 주세요'
        : (dp.length < 3 ? '다음 점을 눌러 이어 주세요 (' + dp.length + '점)'
          : '첫 점을 누르면 닫힌 방으로 완성돼요');
      pill(ctx, hintTxt, clamp(cw / 2, 88, Math.max(88, cw - 88)), clamp(ch - 18, 14, ch - 14), 11, rgba(theme.card, 0.96), theme.text, 700);
    }

    // ---- 가스·물·전기 포인트
    var UTILS = S.utilities || [];
    for (var ui = 0; ui < UTILS.length; ui++) {
      var up = UTILS[ui];
      var ut = utilTypeOf(up.type);
      var upx = X(up.x), upy = Y(up.y);
      var uSel = !report && S.mode === 'util' && S.utilSel === up.id;
      ctx.save();
      if (uSel) {
        ctx.beginPath(); ctx.arc(upx, upy, 15, 0, Math.PI * 2);
        ctx.strokeStyle = theme.key; ctx.lineWidth = 2.2; ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(upx, upy, 9.5, 0, Math.PI * 2);
      ctx.fillStyle = ut.color; ctx.fill();
      ctx.lineWidth = 1.8; ctx.strokeStyle = theme.card; ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 10px Pretendard, system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(ut.glyph, upx, upy + 0.5);
      ctx.restore();
      if ((!report && S.mode === 'util') || uSel) {
        pill(ctx, ut.short, clamp(upx + 38, 40, cw - 40), clamp(upy, 12, ch - 12), 10, rgba(theme.card, 0.94), ut.color, 700);
      }
    }
  }
  function inf0(it) { return infoOf(it); }

  // ------------------------------------------------------------------
  // 3D 렌더러 (자체 투영 엔진)
  // ------------------------------------------------------------------
  var cam3 = { yaw: -0.62, pitch: 0.55, zoom: 1 };
  var CAM3_DEFAULT = { yaw: -0.62, pitch: 0.55, zoom: 1 };
  var WALL_H = 2400, DIV_H = 1500;

  function v3sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function v3dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function v3cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function v3norm(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function centroid(pts) {
    var x = 0, y = 0, z = 0;
    for (var i = 0; i < pts.length; i++) { x += pts[i][0]; y += pts[i][1]; z += pts[i][2]; }
    return [x / pts.length, y / pts.length, z / pts.length];
  }
  function boxFaces(x1, x2, y0, y1, z1, z2) {
    return [
      { n: [0, 1, 0], pts: [[x1, y1, z1], [x2, y1, z1], [x2, y1, z2], [x1, y1, z2]] },
      { n: [0, -1, 0], pts: [[x1, y0, z1], [x2, y0, z1], [x2, y0, z2], [x1, y0, z2]] },
      { n: [0, 0, 1], pts: [[x1, y0, z2], [x2, y0, z2], [x2, y1, z2], [x1, y1, z2]] },
      { n: [0, 0, -1], pts: [[x1, y0, z1], [x2, y0, z1], [x2, y1, z1], [x1, y1, z1]] },
      { n: [1, 0, 0], pts: [[x2, y0, z1], [x2, y0, z2], [x2, y1, z2], [x2, y1, z1]] },
      { n: [-1, 0, 0], pts: [[x1, y0, z1], [x1, y0, z2], [x1, y1, z2], [x1, y1, z1]] }
    ];
  }
  function boxEdges(x1, x2, y0, y1, z1, z2) {
    return [
      [[x1, y0, z1], [x2, y0, z1]], [[x2, y0, z1], [x2, y0, z2]], [[x2, y0, z2], [x1, y0, z2]], [[x1, y0, z2], [x1, y0, z1]],
      [[x1, y1, z1], [x2, y1, z1]], [[x2, y1, z1], [x2, y1, z2]], [[x2, y1, z2], [x1, y1, z2]], [[x1, y1, z2], [x1, y1, z1]],
      [[x1, y0, z1], [x1, y1, z1]], [[x2, y0, z1], [x2, y1, z1]], [[x2, y0, z2], [x2, y1, z2]], [[x1, y0, z2], [x1, y1, z2]]
    ];
  }
  function frontDir(rot) {
    if (rot === 0) return [0, 1];
    if (rot === 90) return [-1, 0];
    if (rot === 180) return [0, -1];
    return [1, 0];
  }
  function frontDir3(rot) {
    var f = frontDir(rot);
    return [f[0], 0, f[1]];
  }
  function frontPoint(b, rot, u, v) {
    if (rot === 0) return [b.x1 + (b.x2 - b.x1) * u, v, b.z2];
    if (rot === 90) return [b.x1, v, b.z2 - (b.z2 - b.z1) * u];
    if (rot === 180) return [b.x2 - (b.x2 - b.x1) * u, v, b.z1];
    return [b.x2, v, b.z1 + (b.z2 - b.z1) * u];
  }

  /* 벽 세그먼트를 개구부(문·배식구) 기준으로 자른 조각들 — cuts: [{t0,t1,v0,v1}] (t: 변 시작부터 거리, 임의 각도 변 지원) */
  function wallCutPieces(a, b, cuts) {
    var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    var pieces = [{ t0: 0, t1: len, v0: 0, v1: WALL_H }];
    cuts.forEach(function (cut) {
      var ta = clamp(cut.t0, 0, len), tb = clamp(cut.t1, 0, len);
      if (ta > tb) { var t = ta; ta = tb; tb = t; }
      if (tb - ta < 1) return;
      var next = [];
      pieces.forEach(function (pc) {
        if (tb <= pc.t0 + 0.5 || ta >= pc.t1 - 0.5) { next.push(pc); return; }
        if (ta > pc.t0 + 0.5) next.push({ t0: pc.t0, t1: ta, v0: pc.v0, v1: pc.v1 });
        if (tb < pc.t1 - 0.5) next.push({ t0: tb, t1: pc.t1, v0: pc.v0, v1: pc.v1 });
        var o0 = Math.max(ta, pc.t0), o1 = Math.min(tb, pc.t1);
        if (cut.v0 > pc.v0 + 0.5) next.push({ t0: o0, t1: o1, v0: pc.v0, v1: Math.min(cut.v0, pc.v1) });
        if (cut.v1 < pc.v1 - 0.5) next.push({ t0: o0, t1: o1, v0: Math.max(cut.v1, pc.v0), v1: pc.v1 });
      });
      pieces = next;
    });
    return pieces;
  }

  /* 임의의 직육면체 면 6개 (P(u,w,y) 좌표계) */
  function pboxFaces(faces, P, u0, u1, w0, w1, y0, y1, color) {
    var c000 = P(u0, w0, y0), c100 = P(u1, w0, y0), c110 = P(u1, w1, y0), c010 = P(u0, w1, y0);
    var c001 = P(u0, w0, y1), c101 = P(u1, w0, y1), c111 = P(u1, w1, y1), c011 = P(u0, w1, y1);
    var ctr = [(c000[0] + c111[0]) / 2, (c000[1] + c111[1]) / 2, (c000[2] + c111[2]) / 2];
    var quads = [
      [c001, c101, c111, c011], [c000, c100, c110, c010],
      [c010, c110, c111, c011], [c000, c100, c101, c001],
      [c000, c010, c011, c001], [c100, c110, c111, c101]
    ];
    quads.forEach(function (q) {
      var e1 = v3sub(q[1], q[0]), e2 = v3sub(q[3], q[0]);
      var n = v3norm(v3cross(e1, e2));
      var fc = centroid(q);
      var toC = v3sub(fc, ctr);
      if (v3dot(n, toC) < 0) n = [-n[0], -n[1], -n[2]];
      faces.push({ n: n, pts: q, col: color, raw: true });
    });
  }

  function draw3D() {
    var cv = els.view3d;
    var cw = cv.clientWidth, ch = cv.clientHeight;
    if (cw < 20 || ch < 20) return;
    if (!fitCanvas(cv)) return;
    var ctx = cv.getContext('2d');
    if (!ctx) return;
    var dpr = dprOf();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    var room = S.room, W = room.w, H = room.h;
    var A = S.analysis || analyze(room, S.items);
    var poly = A.poly;
    var vb = viewBox(room, S.zoneView);
    var aspect = cw / ch;
    var fov = 40 * Math.PI / 180, tanF = Math.tan(fov / 2);
    var tgt = [vb.x + vb.w / 2, 600, vb.y + vb.h / 2];
    var focal = (ch / 2) / tanF;

    var fitPts = [
      [vb.x, 0, vb.y], [vb.x + vb.w, 0, vb.y], [vb.x + vb.w, 0, vb.y + vb.h], [vb.x, 0, vb.y + vb.h],
      [vb.x, WALL_H, vb.y], [vb.x + vb.w, WALL_H, vb.y], [vb.x + vb.w, WALL_H, vb.y + vb.h], [vb.x, WALL_H, vb.y + vb.h]
    ];
    var baseDist = Math.max(vb.w, vb.h) / (2 * tanF * Math.max(aspect, 0.45)) * 0.9;
    var fyDef = CAM3_DEFAULT.yaw, fpDef = CAM3_DEFAULT.pitch;
    for (var fitIt = 0; fitIt < 6; fitIt++) {
      var cpF = Math.cos(fpDef), spF = Math.sin(fpDef);
      var eyeF = [tgt[0] + baseDist * Math.sin(fyDef) * cpF, tgt[1] + baseDist * spF, tgt[2] + baseDist * Math.cos(fyDef) * cpF];
      var fwdF = v3norm(v3sub(tgt, eyeF)), rF = v3norm(v3cross(fwdF, [0, 1, 0])), uF = v3cross(rF, fwdF);
      var maxR = 0;
      for (var fk = 0; fk < fitPts.length; fk++) {
        var vF = v3sub(fitPts[fk], eyeF);
        var zF = v3dot(vF, fwdF);
        if (zF <= 1) { maxR = Math.max(maxR, 4); continue; }
        var pxF = cw / 2 + focal * v3dot(vF, rF) / zF;
        var pyF = ch / 2 - focal * v3dot(vF, uF) / zF;
        maxR = Math.max(maxR, Math.abs(pxF - cw / 2) / (cw / 2 - 4), Math.abs(pyF - ch / 2) / (ch / 2 - 4));
      }
      if (Math.abs(maxR - 1) <= 0.02) break;
      baseDist *= maxR * 1.01;
    }
    var dist = baseDist / cam3.zoom;
    var cp = Math.cos(cam3.pitch), sp = Math.sin(cam3.pitch);
    var eye = [tgt[0] + dist * Math.sin(cam3.yaw) * cp, tgt[1] + dist * sp, tgt[2] + dist * Math.cos(cam3.yaw) * cp];
    var fwd = v3norm(v3sub(tgt, eye));
    var rightV = v3norm(v3cross(fwd, [0, 1, 0]));
    var upV = v3cross(rightV, fwd);

    function proj(p) {
      var v = v3sub(p, eye);
      var z = v3dot(v, fwd);
      var x = v3dot(v, rightV), y = v3dot(v, upV);
      return { x: cw / 2 + focal * x / z, y: ch / 2 - focal * y / z, z: z };
    }
    function projPts(pts3) {
      var out = [];
      for (var ii = 0; ii < pts3.length; ii++) {
        var p = proj(pts3[ii]);
        if (p.z <= 1) return null;
        out.push(p);
      }
      return out;
    }
    function fillPoly(pts3, fill, stroke, lw) {
      var sp2 = projPts(pts3); if (!sp2) return;
      ctx.beginPath(); ctx.moveTo(sp2[0].x, sp2[0].y);
      for (var ii = 1; ii < sp2.length; ii++) ctx.lineTo(sp2[ii].x, sp2[ii].y);
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
    }
    function line3(a, b, color, lw, dash) {
      var pa = proj(a), pb = proj(b);
      if (pa.z <= 1 || pb.z <= 1) return;
      ctx.save();
      if (dash) ctx.setLineDash(dash);
      ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y);
      ctx.strokeStyle = color; ctx.lineWidth = lw || 1; ctx.lineCap = 'round'; ctx.stroke();
      ctx.restore();
    }
    function circle3(cx0, cy0, cz0, r, n) {
      var pts = [];
      for (var ii = 0; ii < n; ii++) { var a = ii / n * Math.PI * 2; pts.push([cx0 + Math.cos(a) * r, cy0, cz0 + Math.sin(a) * r]); }
      return pts;
    }

    var floorFill = theme.dark ? '#14161A' : '#EDEFF3';
    var wallFill = theme.dark ? '#22252B' : '#E2E6ED';
    var divFill = theme.dark ? '#2C3038' : '#D2D8E2';
    var wallEdge = theme.dark ? 'rgba(255,255,255,.10)' : 'rgba(17,18,20,.10)';
    var faceEdge = theme.dark ? 'rgba(0,0,0,.45)' : 'rgba(17,18,20,.22)';
    var detailEdge = theme.dark ? 'rgba(0,0,0,.42)' : 'rgba(17,18,20,.3)';
    var steel = theme.dark ? '#A7ADB7' : '#CBD0D7';
    var steelDk = theme.dark ? '#6E747D' : '#9AA0AB';
    var gridCol = theme.dark ? 'rgba(255,255,255,.09)' : 'rgba(17,18,20,.08)';

    // ---- 바닥(비정형 폴리곤)
    fillPoly(poly.map(function (p) { return [p[0], 0, p[1]]; }), floorFill, null);
    ctx.save();
    for (var gi = 500; gi < W; gi += 500) {
      for (var gj = 0; gj < H; gj += 500) {
        if (pointInPoly(gi, gj + 250, poly)) line3([gi, 0, gj], [gi, 0, Math.min(gj + 500, H)], gridCol, 1);
      }
    }
    for (gi = 500; gi < H; gi += 500) {
      for (gj = 0; gj < W; gj += 500) {
        if (pointInPoly(gj + 250, gi, poly)) line3([gj, 0, gi], [Math.min(gj + 500, W), 0, gi], gridCol, 1);
      }
    }
    ctx.restore();

    var drawables = [];
    function addD(d, fn) { drawables.push({ d: d, fn: fn }); }
    var labels = [];

    // ---- 외벽 (폴리곤 경계 · 안쪽 면이 보이는 조각만 · 임의 각도 변 + 개구부 컷)
    boundarySegs(room, poly, false).forEach(function (sg) {
      var cxm = (sg.x1 + sg.x2) / 2, czm = (sg.y1 + sg.y2) / 2;
      if (sg.nx * (eye[0] - cxm) + sg.ny * (eye[2] - czm) <= 0) return;
      var cuts = [];
      (room.openings || []).forEach(function (o) {
        if (o.edge !== sg.edge) return;
        if (o.kind === 'pass') cuts.push({ t0: o.c - o.width / 2, t1: o.c + o.width / 2, v0: 850, v1: 2050 });
        else cuts.push({ t0: o.c - o.width / 2, t1: o.c + o.width / 2, v0: 0, v1: 2100 });
      });
      var a = [sg.x1, sg.y1], b = [sg.x2, sg.y2];
      var pieces = wallCutPieces(a, b, cuts);
      var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
      pieces.forEach(function (pc) {
        var x0 = a[0] + dx * pc.t0 / len, z0 = a[1] + dy * pc.t0 / len;
        var x1 = a[0] + dx * pc.t1 / len, z1 = a[1] + dy * pc.t1 / len;
        var quad = [[x0, pc.v0, z0], [x1, pc.v0, z1], [x1, pc.v1, z1], [x0, pc.v1, z0]];
        var cen = [(x0 + x1) / 2, (pc.v0 + pc.v1) / 2, (z0 + z1) / 2];
        var dd = Math.hypot(cen[0] - eye[0], cen[1] - eye[1], cen[2] - eye[2]);
        addD(dd, function () { fillPoly(quad, wallFill, wallEdge, 1); });
        // 벽 두께감: 상단 캡(윗면)과 안쪽 면 밑선
        if (pc.v1 >= WALL_H - 0.5) {
          var capQ = [[x0, WALL_H, z0], [x1, WALL_H, z1], [x1 + sg.nx * 120, WALL_H, z1 + sg.ny * 120], [x0 + sg.nx * 120, WALL_H, z0 + sg.ny * 120]];
          var capC = [(capQ[0][0] + capQ[2][0]) / 2, WALL_H, (capQ[0][2] + capQ[2][2]) / 2];
          var ddc = Math.hypot(capC[0] - eye[0], capC[1] - eye[1], capC[2] - eye[2]);
          addD(ddc, function () { fillPoly(capQ, theme.dark ? '#2B2F36' : '#C9D0DA', wallEdge, 1); });
        }
      });
    });

    // ---- 개구부 라벨
    (function () {
      (room.openings || []).forEach(function (o) {
        if (o.edge < 0 || o.edge >= poly.length) return;
        var g = openingGeom(poly, o);
        var isPass = o.kind === 'pass';
        var p = [g.mid[0] + g.nx * 40, isPass ? 1400 : 1000, g.mid[1] + g.ny * 40];
        labels.push({ p: p, text: isPass ? '배식구' : '출입문', d: Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]), kind: 'op' });
      });
    })();

    // ---- 가벽 / 배식구(주방 출입구)
    if (room.divider) {
      var dv = room.divider;
      var spans = dv.axis === 'x' ? floorSpansAt(poly, 'x', dv.at) : floorSpansAt(poly, 'y', dv.at);
      spans.forEach(function (sp) {
        subtractInterval(sp[0], sp[1], dv.a, dv.b).forEach(function (iv) {
          var quad = dv.axis === 'x'
            ? [[dv.at, 0, iv[0]], [dv.at, 0, iv[1]], [dv.at, DIV_H, iv[1]], [dv.at, DIV_H, iv[0]]]
            : [[iv[0], 0, dv.at], [iv[1], 0, dv.at], [iv[1], DIV_H, dv.at], [iv[0], DIV_H, dv.at]];
          var cen = [(quad[0][0] + quad[1][0]) / 2, DIV_H / 2, (quad[0][2] + quad[1][2]) / 2];
          var dd = Math.hypot(cen[0] - eye[0], cen[1] - eye[1], cen[2] - eye[2]);
          addD(dd, function () { fillPoly(quad, divFill, wallEdge, 1.2); });
        });
      });
      var lp = dv.axis === 'x' ? [dv.at, DIV_H - 160, (dv.a + dv.b) / 2] : [(dv.a + dv.b) / 2, DIV_H - 160, dv.at];
      labels.push({ p: lp, text: '배식구·주방 출입구', d: Math.hypot(lp[0] - eye[0], lp[1] - eye[1], lp[2] - eye[2]), kind: 'op' });
    }

    // ---- 기물
    var overlapIds = {}, oobIds = {};
    A.overlaps.forEach(function (o) { overlapIds[o.a] = true; overlapIds[o.b] = true; });
    A.oob.forEach(function (id) { oobIds[id] = true; });

    function drawItem3D(entry) {
      var it = entry.it, inf = entry.inf, f = entry.f, cx = entry.cx, cz = entry.cz;
      var x1 = it.x, x2 = it.x + f.w, z1 = it.y, z2 = it.y + f.h, y1 = f.hh;
      var col = catColor(inf);
      var fv = frontDir3(it.rot);
      var warn = !!overlapIds[it.id] || !!oobIds[it.id];
      var isSel = it.id === S.sel;
      var B = { x1: x1, x2: x2, z1: z1, z2: z2, y1: y1, cx: cx, cz: cz };
      var alongX = (it.rot % 180 === 0);
      var Llen = Math.max(1, alongX ? (x2 - x1) : (z2 - z1));
      var Dlen = Math.max(1, alongX ? (z2 - z1) : (x2 - x1));
      var L0 = alongX ? x1 : z1;
      var D0 = alongX ? z1 : x1;
      function P(u, w, yv) {
        var lu = L0 + Llen * u, dw = D0 + Dlen * w;
        return alongX ? [lu, yv, dw] : [dw, yv, lu];
      }

      var facesOut = [];
      var isObs = inf.zone === 'obstacle';
      var isTable = (it.t === 'table2' || it.t === 'table4' || it.t === 'bartable');
      var legCol = shade(col, -0.28);
      var chairCol = shade(col, theme.dark ? 0.14 : 0.22);

      function buildTableFaces() {
        if (it.t === 'bartable') {
          pboxFaces(facesOut, P, 0, 1, 0, 1, y1 - 50, y1, col);
          [0.08, 0.86].forEach(function (uu) { pboxFaces(facesOut, P, uu, uu + 0.06, 0.42, 0.58, 0, y1 - 50, legCol); });
          var st = 340;
          var frontAt1 = (it.rot === 0 || it.rot === 270);
          [0.28, 0.72].forEach(function (uc) {
            var um = uc * Llen;
            var wStart = frontAt1 ? Dlen - 80 : -80 - st;
            pboxFaces(facesOut, P, (um - st / 2) / Llen, (um + st / 2) / Llen, wStart / Dlen, (wStart + st) / Dlen, 0, 640, chairCol);
          });
          return;
        }
        pboxFaces(facesOut, P, 0, 1, 0, 1, y1 - 50, y1, col);
        var lg = 60, ins = 80;
        [ins, Llen - ins - lg].forEach(function (uu) {
          [ins, Dlen - ins - lg].forEach(function (ww) {
            pboxFaces(facesOut, P, uu / Llen, (uu + lg) / Llen, ww / Dlen, (ww + lg) / Dlen, 0, y1 - 50, legCol);
          });
        });
        var cw2 = 340, ch2 = 440;
        var frontAt1b = (it.rot === 0 || it.rot === 270);
        var us = it.t === 'table2' ? [0.5] : [0.28, 0.72];
        us.forEach(function (uc) {
          var um = uc * Llen;
          chairBox(um, frontAt1b ? Dlen - 80 : -80 - cw2);
          chairBox(um, frontAt1b ? -80 - cw2 : Dlen - 80);
        });
        function chairBox(um, wStart) {
          var u0 = (um - cw2 / 2) / Llen, u1 = (um + cw2 / 2) / Llen;
          var w0 = wStart / Dlen, w1 = (wStart + cw2) / Dlen;
          pboxFaces(facesOut, P, u0, u1, w0, w1, 0, ch2, chairCol);
          var out0 = (wStart < 0) ? w0 : w1 - 56 / Dlen;
          var out1 = (wStart < 0) ? w0 + 56 / Dlen : w1;
          pboxFaces(facesOut, P, u0, u1, out0, out1, ch2, ch2 + 420, chairCol);
        }
      }

      if (isObs) {
        boxFaces(x1, x2, 0, y1, z1, z2).forEach(function (fc) { facesOut.push(fc); });
      } else if (it.t === 'shelf' || it.t === 'shelf900') {
        [0, Math.max(45, y1 - 45)].forEach(function (sy) {
          boxFaces(x1, x2, sy, sy + 45, z1, z2).forEach(function (fc) { facesOut.push(fc); });
        });
      } else if (isTable) {
        buildTableFaces();
      } else if (it.t === 'sofa2') {
        pboxFaces(facesOut, P, 0, 1, 0, 1, 0, 420, col);
        var lowBack = (it.rot === 0 || it.rot === 270);
        if (lowBack) pboxFaces(facesOut, P, 0, 1, 0, 0.22, 420, Math.max(620, y1), col);
        else pboxFaces(facesOut, P, 0, 1, 0.78, 1, 420, Math.max(620, y1), col);
        pboxFaces(facesOut, P, 0, 0.07, 0, 1, 420, 640, col);
        pboxFaces(facesOut, P, 0.93, 1, 0, 1, 420, 640, col);
      } else {
        boxFaces(x1, x2, 0, y1, z1, z2).forEach(function (fc) { facesOut.push(fc); });
        if (it.t === 'pos') {
          pboxFaces(facesOut, P, 0, 1, 0, 1, y1 - 50, y1, shade(col, theme.dark ? 0.12 : 0.22));
        } else if (it.t === 'kiosk') {
          var fw = (it.rot === 0 || it.rot === 270) ? 1 : 0;
          if (fw === 1) pboxFaces(facesOut, P, 0.12, 0.88, 0.86, 0.98, 1150, 1450, shade(col, -0.32));
          else pboxFaces(facesOut, P, 0.12, 0.88, 0.02, 0.14, 1150, 1450, shade(col, -0.32));
        } else if (it.t === 'selfbar' || it.t === 'showcase') {
          var fw2 = (it.rot === 0 || it.rot === 270) ? 1 : 0;
          if (fw2 === 1) pboxFaces(facesOut, P, 0.08, 0.92, 0.94, 1, 420, Math.max(500, y1 - 160), steel);
          else pboxFaces(facesOut, P, 0.08, 0.92, 0, 0.06, 420, Math.max(500, y1 - 160), steel);
        }
      }

      var vis = [];
      facesOut.forEach(function (fc) {
        if (fc.n[1] < 0) return;
        var cen = centroid(fc.pts);
        var toEye = v3sub(eye, cen);
        if (v3dot(fc.n, toEye) <= 0) return;
        var bc = fc.col || col;
        var fill;
        if (fc.raw) fill = shade(bc, fc.n[1] > 0.5 ? (theme.dark ? 0.16 : 0.3) : (theme.dark ? -0.3 : -0.16));
        else if (fc.n[1] > 0) fill = shade(bc, theme.dark ? 0.2 : 0.32);
        else if (fc.n[0] === fv[0] && fc.n[2] === fv[2]) fill = shade(bc, theme.dark ? -0.1 : -0.03);
        else fill = shade(bc, theme.dark ? -0.4 : -0.2);
        vis.push({ pts: fc.pts, fill: fill, depth: Math.hypot(cen[0] - eye[0], cen[1] - eye[1], cen[2] - eye[2]) });
      });
      vis.sort(function (a, b) { return b.depth - a.depth; });
      vis.forEach(function (fc) { fillPoly(fc.pts, fc.fill, faceEdge, 0.8); });

      // ---- 디테일
      var backW = (it.rot === 0 || it.rot === 270) ? 0.05 : 0.95;
      var fdxz = frontDir(it.rot);
      var di;
      if (isObs) {
        line3([x1, y1, z1], [x2, y1, z2], detailEdge, 1);
        line3([x2, y1, z1], [x1, y1, z2], detailEdge, 1);
      } else if (it.t === 'gantaek' || it.t === 'range2' || it.t === 'grang5') {
        var nB = it.t === 'gantaek' ? 3 : (it.t === 'range2' ? 2 : 5);
        var br = Math.min(150, Llen / nB * 0.38);
        for (di = 0; di < nB; di++) {
          var pc = P((di + 0.5) / nB, 0.5, y1 + 2);
          fillPoly(circle3(pc[0], y1 + 2, pc[2], br, 18), steelDk, detailEdge, 1);
          fillPoly(circle3(pc[0], y1 + 2, pc[2], br * 0.62, 16), steel, detailEdge, 1);
        }
      } else if (it.t === 'autowok') {
        var pa = P(0.5, 0.55, y1 + 2);
        fillPoly(circle3(pa[0], y1 + 2, pa[2], Math.min(190, Llen / 2 - 10), 20), steel, detailEdge, 1);
        fillPoly(circle3(pa[0], y1 + 2, pa[2], Math.min(128, Llen / 2 - 20), 20), steelDk, detailEdge, 1);
      } else if (it.t === 'tongdori') {
        var pt2 = P(0.5, 0.5, y1 + 2);
        fillPoly(circle3(pt2[0], y1 + 2, pt2[2], Math.min(165, Llen / 2 - 10), 20), steel, detailEdge, 1);
        fillPoly(circle3(pt2[0], y1 + 2, pt2[2], Math.min(68, Llen / 2 - 20), 16), steelDk, detailEdge, 1);
      } else if (it.t === 'fryer2') {
        for (di = 0; di < 2; di++) {
          var a0 = di / 2 + 0.045, a1 = (di + 1) / 2 - 0.045;
          fillPoly([P(a0, 0.14, y1 + 2), P(a1, 0.14, y1 + 2), P(a1, 0.86, y1 + 2), P(a0, 0.86, y1 + 2)], steelDk, detailEdge, 1);
          fillPoly([P(a0 + 0.03, 0.2, y1 + 3), P(a1 - 0.03, 0.2, y1 + 3), P(a1 - 0.03, 0.8, y1 + 3), P(a0 + 0.03, 0.8, y1 + 3)], steel, null);
        }
      } else if (it.t === 'box45') {
        line3(frontPoint(B, it.rot, 0.5, 90), frontPoint(B, it.rot, 0.5, y1 - 70), detailEdge, 1.2);
        line3(frontPoint(B, it.rot, 0.44, 1050), frontPoint(B, it.rot, 0.44, 1400), detailEdge, 1.8);
        line3(frontPoint(B, it.rot, 0.56, 1050), frontPoint(B, it.rot, 0.56, 1400), detailEdge, 1.8);
      } else if (it.t === 'banchan1200' || it.t === 'banchan900') {
        line3(frontPoint(B, it.rot, 0, y1 * 0.76), frontPoint(B, it.rot, 1, y1 * 0.76), detailEdge, 1.2);
        line3(frontPoint(B, it.rot, 0.5, 34), frontPoint(B, it.rot, 0.5, y1 * 0.76), detailEdge, 1.2);
        line3(frontPoint(B, it.rot, 0.42, y1 * 0.64), frontPoint(B, it.rot, 0.42, y1 * 0.71), detailEdge, 1.5);
        line3(frontPoint(B, it.rot, 0.58, y1 * 0.64), frontPoint(B, it.rot, 0.58, y1 * 0.71), detailEdge, 1.5);
      } else if (it.t === 'ice') {
        line3(frontPoint(B, it.rot, 0, y1 * 0.62), frontPoint(B, it.rot, 1, y1 * 0.62), detailEdge, 1.2);
        line3(frontPoint(B, it.rot, 0.2, y1 * 0.3), frontPoint(B, it.rot, 0.8, y1 * 0.3), detailEdge, 1);
      } else if (it.t === 'sink2') {
        for (di = 0; di < 2; di++) {
          var s0 = di / 2 + 0.03, s1 = (di + 1) / 2 - 0.03;
          fillPoly([P(s0, 0.16, y1 + 2), P(s1, 0.16, y1 + 2), P(s1, 0.84, y1 + 2), P(s0, 0.84, y1 + 2)], steelDk, detailEdge, 1);
          fillPoly([P(s0 + 0.03, 0.22, y1 + 4), P(s1 - 0.03, 0.22, y1 + 4), P(s1 - 0.03, 0.78, y1 + 4), P(s0 + 0.03, 0.78, y1 + 4)], steel, null);
        }
        var fb = P(0.5, backW, y1);
        line3([fb[0], y1, fb[2]], [fb[0], y1 + 260, fb[2]], steelDk, 2.6);
        line3([fb[0], y1 + 260, fb[2]], [fb[0] + fdxz[0] * 150, y1 + 260, fb[2] + fdxz[1] * 150], steelDk, 2.6);
      } else if (it.t === 'dishwasher') {
        line3(frontPoint(B, it.rot, 0, y1 * 0.12), frontPoint(B, it.rot, 1, y1 * 0.12), detailEdge, 1.2);
        line3(frontPoint(B, it.rot, 0, y1 * 0.8), frontPoint(B, it.rot, 1, y1 * 0.8), detailEdge, 1.2);
      } else if (it.t === 'pass1500') {
        fillPoly([P(0.03, 0.03, y1 + 2), P(0.97, 0.03, y1 + 2), P(0.97, 0.38, y1 + 2), P(0.03, 0.38, y1 + 2)], shade(col, 0.35), detailEdge, 1);
      } else if (it.t === 'work1200' || it.t === 'work900' || it.t === 'work600' || it.t === 'work400') {
        line3(frontPoint(B, it.rot, 0, 190), frontPoint(B, it.rot, 1, 190), detailEdge, 1.1);
      }

      // 선택 / 경고 외곽선
      if (isSel || warn) {
        var ec = isSel ? theme.key : theme.red;
        boxEdges(x1, x2, 0, y1, z1, z2).forEach(function (e) { line3(e[0], e[1], ec, isSel ? 2.2 : 1.8); });
      }
      labels.push({ p: [cx, y1 + 170, cz], text: inf.short, d: entry.d, sel: isSel, warn: warn, w: f.w });
    }

    S.items.forEach(function (it) {
      var inf = infoOf(it); if (!inf) return;
      var f = foot(it);
      var cx = it.x + f.w / 2, cz = it.y + f.h / 2;
      var dd = Math.hypot(cx - eye[0], inf.h / 2 - eye[1], cz - eye[2]);
      var entry = { it: it, inf: inf, f: f, cx: cx, cz: cz, d: dd };
      addD(dd, function () { drawItem3D(entry); });
    });

    drawables.sort(function (a, b) { return b.d - a.d; });
    drawables.forEach(function (d) { d.fn(); });

    // ---- 가스·물·전기 포인트 (바닥 마커 + 짧은 스템)
    (S.utilities || []).forEach(function (up) {
      var ut = utilTypeOf(up.type);
      fillPoly(circle3(up.x, 6, up.y, 120, 16), ut.color, theme.card, 1.5);
      fillPoly(circle3(up.x, 8, up.y, 58, 12), shade(ut.color, 0.35), null);
      line3([up.x, 8, up.y], [up.x, 520, up.y], ut.color, 2.2);
      if (S.mode === 'util') {
        var lp = [up.x, 780, up.y];
        labels.push({ p: lp, text: ut.short, d: Math.hypot(lp[0] - eye[0], lp[1] - eye[1], lp[2] - eye[2]), kind: 'op' });
      }
    });

    // ---- 라벨 (먼 것부터)
    labels.sort(function (a, b) { return b.d - a.d; });
    labels.forEach(function (lb) {
      var pp = proj(lb.p);
      if (pp.z <= 1) return;
      // 작은 화면에서 라벨이 서로 덮지 않도록, 투영 폭이 좁은 기물은 선택했을 때만 이름을 띄운다
      if (!lb.sel && lb.kind !== 'op' && lb.w && (focal * lb.w / pp.z) < 36) return;
      var fs = lb.sel ? 11.5 : 10.5;
      var bg = lb.sel ? theme.key : rgba(theme.card, 0.9);
      var fg = lb.sel ? theme.onKey : (lb.warn ? theme.red : (lb.kind === 'op' ? theme.quiet : theme.text));
      pill(ctx, lb.text, clamp(pp.x, 26, cw - 26), clamp(pp.y, 12, ch - 12), fs, bg, fg, lb.sel ? 800 : 600);
    });

    // ---- 빈 상태 / 조작 힌트
    if (S.items.length === 0) {
      pill(ctx, '기물이 없어요 — 카탈로그에서 추가해 보세요', cw / 2, ch / 2, 12, rgba(theme.card, 0.94), theme.text, 700);
    }
    ctx.save();
    ctx.font = '600 11px Pretendard, system-ui, sans-serif';
    var hintText = '드래그: 360° 회전 · 핀치/휠: 확대';
    var hw = ctx.measureText(hintText).width + 14;
    roundRectPath(ctx, 10, ch - 30, hw, 22, 11);
    ctx.fillStyle = rgba(theme.card, 0.86); ctx.fill();
    ctx.fillStyle = theme.quiet; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(hintText, 17, ch - 19);
    ctx.restore();
  }

  // ------------------------------------------------------------------
  // 집계 · 견적
  // ------------------------------------------------------------------
  function zoneStats() {
    var st = {
      kitchen: { count: 0, now: 0, totalNew: 0, totalUsed: 0 },
      hall: { count: 0, now: 0, totalNew: 0, totalUsed: 0 },
      obstacle: 0, seats: 0, tables: 0, seatMix: {}
    };
    S.items.forEach(function (it) {
      var inf = infoOf(it); if (!inf) return;
      if (inf.zone === 'obstacle') { st.obstacle += 1; return; }
      var z = inf.zone === 'hall' ? st.hall : st.kitchen;
      z.count += 1;
      var price = it.cond === 'used' ? inf.usedPrice : inf.newPrice;
      z.now += price; z.totalNew += inf.newPrice; z.totalUsed += inf.usedPrice;
      if (inf.seats > 0) {
        st.seats += inf.seats; st.tables += 1;
        st.seatMix[inf.seats] = (st.seatMix[inf.seats] || 0) + 1;
      }
    });
    st.all = {
      count: st.kitchen.count + st.hall.count,
      now: st.kitchen.now + st.hall.now,
      totalNew: st.kitchen.totalNew + st.hall.totalNew,
      totalUsed: st.kitchen.totalUsed + st.hall.totalUsed
    };
    st.all.savings = st.all.totalNew - st.all.now;
    st.kitchen.savings = st.kitchen.totalNew - st.kitchen.now;
    st.hall.savings = st.hall.totalNew - st.hall.now;
    return st;
  }

  function quoteData() {
    var map = {}, groups = [];
    S.items.forEach(function (it) {
      var inf = infoOf(it); if (!inf) return;
      if (inf.zone === 'obstacle') return;
      var zone = inf.zone === 'hall' ? 'hall' : 'kitchen';
      var key = zone + '|' + it.t + '|' + inf.name + '|' + inf.newPrice + '|' + inf.usedPrice;
      var g = map[key];
      if (!g) {
        g = { id: it.id, t: it.t, zone: zone, name: inf.name, nNew: 0, nUsed: 0, sub: 0, totalNew: 0, totalUsed: 0, newPrice: inf.newPrice, usedPrice: inf.usedPrice };
        map[key] = g; groups.push(g);
      }
      if (it.cond === 'used') { g.nUsed += 1; g.sub += inf.usedPrice; } else { g.nNew += 1; g.sub += inf.newPrice; }
      g.totalNew += inf.newPrice; g.totalUsed += inf.usedPrice;
    });
    var st = zoneStats();
    return { groups: groups, zones: st, now: st.all.now, totalNew: st.all.totalNew, totalUsed: st.all.totalUsed, savings: st.all.savings, count: st.all.count, obstacleCount: st.obstacle };
  }

  /* 전력(kW) · 가스 열기구 · 필요 후드 길이 — 카탈로그 kw/gas/hood 기준 실시간 집계 */
  function energyStats() {
    var kw = 0, gasN = 0, hoodLen = 0, hoodN = 0, gasTypes = {};
    S.items.forEach(function (it) {
      var inf = infoOf(it); if (!inf) return;
      if (inf.zone === 'obstacle') return;
      var d = inf.c || {};
      kw += Number(d.kw) || 0;
      if (d.gas) { gasN += 1; gasTypes[d.gas] = (gasTypes[d.gas] || 0) + 1; }
      if (d.hood) { hoodLen += inf.w; hoodN += 1; }
    });
    kw = Math.round(kw * 100) / 100;
    var gasMixed = Object.keys(gasTypes).length > 1;
    return { kw: kw, limit: KW_LIMIT, overLimit: kw > KW_LIMIT + 1e-9, gasN: gasN, gasTypes: gasTypes, gasMixed: gasMixed, hoodLen: Math.round(hoodLen), hoodN: hoodN };
  }

  function openingSummaryText(room, poly, o) {
    var g = openingGeom(poly, o);
    var wall = wallNameOf(room, g.a, g.b);
    var wname = wall ? wallLabel(wall) : '사선 벽 ' + (o.edge + 1);
    var span;
    if (Math.abs(g.a[1] - g.b[1]) < 0.6) {
      var x0 = Math.round(Math.min(g.p0[0], g.p1[0])), x1 = Math.round(Math.max(g.p0[0], g.p1[0]));
      span = wname + ' ' + x0 + '~' + x1 + 'mm';
    } else if (Math.abs(g.a[0] - g.b[0]) < 0.6) {
      var y0 = Math.round(Math.min(g.p0[1], g.p1[1])), y1 = Math.round(Math.max(g.p0[1], g.p1[1]));
      span = wname + ' ' + y0 + '~' + y1 + 'mm';
    } else {
      span = wname + ' ' + Math.round(g.t0) + '~' + Math.round(g.t1) + 'mm';
    }
    var txt = span + ' (' + Math.round(g.width) + 'mm';
    if (o.kind === 'door') txt += ' · 경첩 ' + (o.hinge === 'left' ? '왼쪽' : '오른쪽') + ' · ' + (o.swing === 'out' ? '밖으로 열림' : '안으로 열림');
    return txt + ')';
  }

  function wallLabel(w) {
    return w === 'top' ? '상단' : w === 'bottom' ? '하단' : w === 'left' ? '좌측' : '우측';
  }
  function cutName(room) {
    if (room.free && room.vertices && room.vertices.length >= 3) return '자유 다각형 (' + room.vertices.length + '각형)';
    var c = room.cut;
    if (!c || c.kind === 'none') return '직사각형';
    if (c.kind === 'corner') {
      var nm = c.corner === 'tl' ? '좌상단' : c.corner === 'tr' ? '우상단' : c.corner === 'bl' ? '좌하단' : '우하단';
      return '모서리 빠짐 (ㄱ·ㄴ자) ' + nm + ' ' + c.w + '×' + c.h;
    }
    var e = c.edge === 'top' ? '상단' : c.edge === 'bottom' ? '하단' : c.edge === 'left' ? '좌측' : '우측';
    return '오목 (ㄷ자) ' + e + ' ' + c.a + '~' + c.b + ' · 깊이 ' + c.depth;
  }

  function issuesList() {
    var A = S.analysis, out = [];
    if (!A) return out;
    A.overlaps.forEach(function (o) {
      var a = findItem(o.a), b = findItem(o.b);
      if (a && b) out.push('겹침: ' + infoOf(a).name + ' ↔ ' + infoOf(b).name);
    });
    A.oob.forEach(function (id) {
      var it = findItem(id);
      if (it) out.push('경계 이탈: ' + infoOf(it).name + ' — 실측 바닥 밖으로 나갔어요');
    });
    var kr = A.routes.kitchen;
    if (kr) {
      if (!kr.width || kr.width <= 0) out.push('주방 통로 없음 — 출입구·배식구 사이 통로가 막혀 있어요');
      else if (kr.width < AISLE_MIN) out.push('주방 통로 ' + kr.width + 'mm — ' + AISLE_MIN + 'mm 미만');
    }
    var hr = A.routes.hall;
    if (hr) {
      if (!hr.width || hr.width <= 0) out.push('홀 서빙 통로 없음 — 출입구에서 배식구까지 이어지는 통로가 막혀 있어요');
      else if (hr.width < HALL_AISLE_MIN) out.push('홀 서빙 통로 ' + hr.width + 'mm — ' + HALL_AISLE_MIN + 'mm 미만');
    }
    (A.colGaps || []).forEach(function (g) {
      var a = findItem(g.obs), b = findItem(g.item);
      if (a && b) out.push('기둥 협소: ' + infoOf(a).name + ' ↔ ' + infoOf(b).name + ' ' + g.gap + 'mm (' + COL_GAP_MIN + 'mm 미만)');
    });
    return out;
  }

  function buildSummary() {
    var room = S.room, A = S.analysis, q = quoteData(), st = q.zones;
    var pName = null;
    PRESETS.forEach(function (p) { if (p.id === room.preset) pName = p.name; });
    var poly = floorPoly(room);
    var lines = [];
    lines.push('[피크테이블 주방·홀 통합 도면 견적 요약]');
    lines.push('공간: ' + (pName || '사용자 지정') + ' · ' + room.w + ' × ' + room.h + ' mm · 외곽: ' + cutName(room) + ' · 실사용 ' + fmtArea(polyArea(poly)));
    if (room.free) {
      var lens = [];
      for (var ei2 = 0; ei2 < poly.length; ei2++) lens.push(Math.round(edgeLenOf(poly, ei2)));
      lines.push('외곽 변: ' + poly.length + '각형 · ' + lens.join(' / ') + ' mm');
    }
    if (room.divider) {
      var zb = zoneBoxes(room), dv = room.divider;
      lines.push('구역: 주방 ' + zb.kitchen.w + '×' + zb.kitchen.h + ' · 홀 ' + zb.hall.w + '×' + zb.hall.h + ' · 배식구·주방 출입구 ' + Math.round(dv.b - dv.a) + 'mm');
    }
    var doorTxts = [], passTxts = [];
    (room.openings || []).forEach(function (o) {
      var dTxt = openingSummaryText(room, poly, o);
      if (o.kind === 'pass') passTxts.push(dTxt); else doorTxts.push(dTxt);
    });
    lines.push('출입문: ' + (doorTxts.length ? doorTxts.join(' / ') : '없음') + (passTxts.length ? ' · 배식구: ' + passTxts.join(' / ') : ''));
    var mix = Object.keys(st.seatMix).map(function (k) { return k + '인 ' + st.seatMix[k]; }).join(' · ');
    lines.push('좌석: 테이블 ' + st.tables + '개 · 총 ' + st.seats + '석' + (mix ? ' (' + mix + ')' : ''));
    lines.push('배치: 주방 ' + st.kitchen.count + '개 · 홀 ' + st.hall.count + '개' + (st.obstacle ? ' · 기둥·죽는 공간 ' + st.obstacle + '개(견적 제외)' : ''));
    var kr = A.routes.kitchen, hr = A.routes.hall;
    var rt = [];
    if (kr) rt.push('주방 ' + (kr.width > 0 ? '약 ' + kr.width + 'mm' : '경로 없음'));
    if (hr) rt.push('홀 서빙 ' + (hr.width > 0 ? '약 ' + hr.width + 'mm' : '경로 없음'));
    lines.push('통로: ' + rt.join(' · '));
    var es = energyStats();
    var gt = Object.keys(es.gasTypes).map(function (k) { return k + ' ' + es.gasTypes[k]; }).join('·');
    lines.push('전력·가스·후드: 총 소비전력 ' + es.kw.toFixed(1) + 'kW' + (es.overLimit ? ' (기본 ' + es.limit + 'kW 초과 — 승압 확인 필요)' : ' (기본 ' + es.limit + 'kW 이내)') +
      ' · 가스 열기구 ' + es.gasN + '대' + (es.gasN ? ' (' + gt + ')' : '') + ' · 필요 후드 길이 ' + fmtNum(es.hoodLen) + 'mm' + (es.hoodN ? ' (' + es.hoodN + '대)' : ''));
    if (S.utilities.length) {
      lines.push('가스·물·전기 포인트: ' + UTIL_TYPES.map(function (t) {
        var n = 0; S.utilities.forEach(function (u) { if (u.type === t.id) n++; });
        return n ? t.label + ' ' + n + '개' : null;
      }).filter(Boolean).join(' · '));
    }
    // 기둥·죽는 공간 목록
    var obsTxt = [];
    S.items.forEach(function (it) {
      var inf = infoOf(it);
      if (inf && inf.zone === 'obstacle') obsTxt.push(inf.name + ' ' + inf.w + '×' + inf.d + ' @(' + it.x + ',' + it.y + ')');
    });
    if (obsTxt.length) lines.push('기둥·죽는 공간: ' + obsTxt.join(' / '));
    lines.push('');

    // 가스·물·전기 포인트 요약
    lines.push('[가스·물·전기 설비 포인트' + (S.utilities.length ? ' · ' + S.utilities.length + '개]' : ']'));
    if (S.utilities.length) {
      UTIL_TYPES.forEach(function (ut) {
        var list = S.utilities.filter(function (u) { return u.type === ut.id; });
        if (!list.length) return;
        lines.push('· ' + ut.label + ' ×' + list.length + ' — ' + list.map(function (u) { return '(' + Math.round(u.x) + ', ' + Math.round(u.y) + ')'; }).join(', '));
      });
    } else {
      lines.push('· 배치 없음');
    }
    lines.push('');

    function zoneBlock(zone, title) {
      var zs = st[zone];
      lines.push('[' + title + ' 소계 · ' + zs.count + '개]');
      var any = false;
      q.groups.forEach(function (g) {
        if (g.zone !== zone) return;
        any = true;
        var qty = g.nNew + g.nUsed;
        var condTxt = (g.nNew && g.nUsed) ? ('신품 ' + g.nNew + '·중고 ' + g.nUsed) : (g.nUsed ? '중고' : '신품');
        lines.push('· ' + g.name + ' ×' + qty + ' (' + condTxt + ') — ' + fmtWon(g.sub));
      });
      if (!any) lines.push('· 배치된 기물 없음');
      lines.push(title + ' 소계: ' + fmtWon(zs.now) + ' (신품 기준 ' + fmtWon(zs.totalNew) + ' · 중고 기준 ' + fmtWon(zs.totalUsed) + ' · 절감 ' + fmtWon(zs.savings) + ')');
      lines.push('');
    }
    zoneBlock('kitchen', '주방');
    zoneBlock('hall', '홀');
    lines.push('전체 합계: ' + fmtWon(q.now));
    lines.push('신품 전체 기준: ' + fmtWon(q.totalNew) + ' · 중고 전체 기준: ' + fmtWon(q.totalUsed));
    lines.push('신품 대비 절감: ' + fmtWon(q.savings));
    lines.push('※ 신품 단가: 한미에프앤씨 구의점 견적 반영 항목 포함 · VAT 별도 · 설치·운반 250,000원·국산 수전 60,000원 별도 옵션');
    var iss = issuesList();
    if (iss.length) {
      lines.push('');
      lines.push('[확인 필요]');
      iss.forEach(function (t) { lines.push('· ' + t); });
    }
    return lines.join('\n');
  }

  // ------------------------------------------------------------------
  // UI 갱신
  // ------------------------------------------------------------------
  function updateStatus() {
    var A = S.analysis;
    var overlapCount = A.overlaps.length, oobCount = A.oob.length;
    var kr = A.routes.kitchen, hr = A.routes.hall;
    var kW = kr ? kr.width : 0, kBad = !kr || kr.width < AISLE_MIN;
    var hBad = hr ? hr.width < HALL_AISLE_MIN : false;
    var colGaps = A.colGaps || [];
    var obsCount = 0;
    S.items.forEach(function (it) { var inf = infoOf(it); if (inf && inf.zone === 'obstacle') obsCount++; });

    var anyBad = overlapCount || oobCount || kBad || hBad || colGaps.length;
    var badge = els.statusBadge, txt = els.statusText;
    if (anyBad) {
      var parts = [];
      if (overlapCount) parts.push('겹침 ' + overlapCount);
      if (oobCount) parts.push('경계 ' + oobCount);
      if (kBad) parts.push('주방통로 ' + (kW > 0 ? kW + 'mm' : '없음'));
      if (hBad) parts.push('홀통로 ' + (hr.width > 0 ? hr.width + 'mm' : '없음'));
      if (colGaps.length) parts.push('기둥협소 ' + colGaps.length);
      badge.classList.add('warn');
      txt.textContent = '주의 · ' + parts.join(' · ');
    } else {
      badge.classList.remove('warn');
      txt.textContent = '배치 정상 · 주방 ' + kW + 'mm' + (hr ? ' · 홀 ' + hr.width + 'mm' : '');
    }

    function chk(label, val, cls) {
      return '<span class="check ' + cls + '"><span>' + label + '</span><b>' + val + '</b></span>';
    }
    var chips = '';
    chips += chk('겹침', overlapCount, overlapCount ? 'bad' : 'ok');
    chips += chk('경계 이탈', oobCount, oobCount ? 'bad' : 'ok');
    chips += chk('주방 통로', kW > 0 ? kW + 'mm' : '없음', kBad ? 'bad' : 'ok');
    if (hr) chips += chk('홀 서빙 통로', hr.width > 0 ? hr.width + 'mm' : '없음', hBad ? 'bad' : 'ok');
    if (obsCount) chips += chk('기둥 협소', colGaps.length, colGaps.length ? 'bad' : 'ok');
    els.checkChips.innerHTML = chips;

    var iss = issuesList();
    var html = '';
    iss.forEach(function (t) {
      html += '<li><svg class="glyph" aria-hidden="true"><use href="#glyph-alert-circle"></use></svg><span>' + escapeHtml(t) + '</span></li>';
    });
    els.warnList.innerHTML = html;
  }

  function updateSummaryBar() {
    var st = zoneStats();
    els.sumSeats.textContent = st.seats;
    els.sumSeatsSub.textContent = '테이블 ' + st.tables + '개';
    els.sumKitchen.textContent = st.kitchen.count;
    els.sumHall.textContent = st.hall.count;
    els.sumObs.textContent = st.obstacle;
  }

  /* 전력(kW)·가스 열기구·후드 길이 실시간 요약 (상단 칩 + 견적 카드 박스) */
  function updateEnergyUI() {
    var es = energyStats();
    var chip = '<span class="check ' + (es.overLimit ? 'bad' : 'ok') + '"><span>총 소비전력</span><b>' + es.kw.toFixed(1) + 'kW</b>' +
      (es.overLimit ? '<span class="badge">승압 확인 필요</span>' : '') + '</span>';
    chip += '<span class="check"><span>가스 열기구</span><b>' + es.gasN + '대</b></span>';
    chip += '<span class="check"><span>필요 후드</span><b>' + fmtNum(es.hoodLen) + 'mm</b></span>';
    els.energyChips.innerHTML = chip;

    var gt = Object.keys(es.gasTypes).map(function (k) { return k + ' ' + es.gasTypes[k]; }).join(' · ');
    var html = '';
    html += '<div class="eRow' + (es.overLimit ? ' over' : '') + '"><span class="ek">총 소비전력</span><span class="ev">' + es.kw.toFixed(1) + ' kW</span>' +
      (es.overLimit ? '<span class="eBadge">승압 확인 필요 · 기본 ' + es.limit + 'kW 초과</span>' : '<span class="eOk">기본 ' + es.limit + 'kW 이내</span>') + '</div>';
    html += '<div class="eRow"><span class="ek">가스 열기구</span><span class="ev">' + es.gasN + '대</span><span class="esub">' + (gt || '—') + '</span></div>';
    html += '<div class="eRow"><span class="ek">필요 후드 길이</span><span class="ev">' + fmtNum(es.hoodLen) + ' mm</span><span class="esub">' + (es.hoodN ? '열기구 ' + es.hoodN + '대 기준' : '—') + '</span></div>';
    if (es.gasMixed) html += '<div class="eWarn">도시가스·LPG 설비가 섞여 있어요 — 현장 가스 공급 방식 확인 필요</div>';
    var gasPts = 0, elecPts = 0;
    (S.utilities || []).forEach(function (u) { var kk = utilTypeOf(u.type).kind; if (kk === 'gas') gasPts++; else if (kk === 'electric') elecPts++; });
    if (es.gasN > 0 && gasPts === 0) html += '<div class="eWarn">가스 열기구 ' + es.gasN + '대 — 가스 포인트(도시가스/LPG)가 아직 없어요. 「가스·물·전기」 모드에서 찍어 보세요.</div>';
    if (es.kw > 0 && elecPts === 0) html += '<div class="eWarn">전기 포인트(단상/삼상)가 아직 없어요. 「가스·물·전기」 모드에서 찍어 보세요.</div>';
    els.energyBox.innerHTML = html;
  }

  /* ---------- 벽·문 편집 모드 선택 카드 ---------- */
  function renderWallPanel(body) {
    var room = S.room, poly = floorPoly(room);
    body.className = '';
    if (S.drawWall) {
      var n = S.drawWall.pts.length;
      var dh = '<div class="selHead"><div><div class="selName">선으로 새로 그리기</div>' +
        '<div class="selMeta">' + (n === 0 ? '도면을 눌러 벽의 첫 점을 찍어요. 이어서 누르면 벽이 연결되고 길이가 mm로 표시돼요.'
          : (n < 3 ? n + '점 찍음 — 점을 3개 이상 찍어 주세요.' : n + '점 찍음 — 첫 점을 누르면 닫힌 방으로 완성돼요.')) + '</div></div></div>';
      dh += '<p class="selNote">위 도구줄의 「마지막 점 빼기 · 모두 지우기」로 되돌릴 수 있어요. 방을 닫으면 기존 문·배식구는 지워지고, 기물은 그대로 남아 새 외곽 기준으로 경계 이탈을 다시 체크해요.</p>';
      body.innerHTML = dh;
      return;
    }
    var sel = S.wallSel;
    if (sel && sel.kind === 'vertex' && sel.index >= 0 && sel.index < poly.length) {
      var v = poly[sel.index], nv = poly.length;
      var prev = poly[(sel.index - 1 + nv) % nv], next = poly[(sel.index + 1) % nv];
      var lPrev = Math.hypot(v[0] - prev[0], v[1] - prev[1]);
      var lNext = Math.hypot(next[0] - v[0], next[1] - v[1]);
      var vh = '<div class="selHead"><div><div class="selName">꼭짓점 ' + (sel.index + 1) + ' / ' + nv + '</div>' +
        '<div class="selMeta">이전 변 ' + Math.round(lPrev) + 'mm · 다음 변 ' + Math.round(lNext) + 'mm · 끌어서 옮겨도 돼요</div></div></div>';
      vh += '<div class="fieldGrid">' +
        '<label>X(mm)<input type="number" inputmode="numeric" data-wf="x" value="' + Math.round(v[0]) + '" step="' + (S.freeAngle ? 10 : 100) + '" min="0" max="' + room.w + '" aria-label="꼭짓점 X"></label>' +
        '<label>Y(mm)<input type="number" inputmode="numeric" data-wf="y" value="' + Math.round(v[1]) + '" step="' + (S.freeAngle ? 10 : 100) + '" min="0" max="' + room.h + '" aria-label="꼭짓점 Y"></label>' +
        '</div>';
      vh += '<div class="selCondRow" style="margin-top:10px">' +
        '<button class="btn small" type="button" data-wallact="deleteVertex"' + (nv <= 3 ? ' disabled' : '') + ' style="color:var(--red)">이 꼭짓점 삭제</button>' +
        '<span class="hint">' + (nv <= 3 ? '최소 3각형은 유지돼요' : '') + '</span></div>';
      body.innerHTML = vh;
      return;
    }
    if (sel && sel.kind === 'opening') {
      var o = null;
      (room.openings || []).forEach(function (x) { if (x.id === sel.id) o = x; });
      if (o) {
        var g = openingGeom(poly, o);
        var wall = wallNameOf(room, g.a, g.b);
        var wname = wall ? ({ top: '상단 벽', bottom: '하단 벽', left: '좌측 벽', right: '우측 벽' })[wall] : '사선 벽 ' + (o.edge + 1);
        var isPass = o.kind === 'pass';
        var title = isPass ? '배식구' : '출입문';
        var oh = '<div class="selHead"><div><div class="selName">' + title + '</div>' +
          '<div class="selMeta">' + wname + ' · 변 길이 ' + Math.round(g.len) + 'mm · 지금 위치 ' + Math.round(g.t0) + '~' + Math.round(g.t1) + 'mm</div></div></div>';
        oh += '<div class="formBlock" style="margin-top:10px"><p class="fLabel">문 폭 (mm)</p><div class="chips">' +
          [800, 900, 1000, 1200].map(function (w) {
            return '<button class="chip" type="button" data-dw="' + w + '" aria-pressed="' + (Math.round(o.width) === w) + '">' + w + '</button>';
          }).join('') + '</div>' +
          '<label class="fField"><span>직접 입력 (mm)</span><input type="number" inputmode="numeric" data-of="width" value="' + Math.round(o.width) + '" step="50" min="300" max="' + Math.max(300, Math.min(4000, Math.round(g.len))) + '"></label></div>';
        if (!isPass) {
          oh += '<div class="formBlock" style="margin-top:10px"><p class="fLabel">경첩 좌우</p><div class="chips">' +
            '<button class="chip" type="button" data-dh="left" aria-pressed="' + (o.hinge !== 'right') + '">왼쪽 경첩</button>' +
            '<button class="chip" type="button" data-dh="right" aria-pressed="' + (o.hinge === 'right') + '">오른쪽 경첩</button></div></div>';
          oh += '<div class="formBlock" style="margin-top:10px"><p class="fLabel">열림 방향</p><div class="chips">' +
            '<button class="chip" type="button" data-ds="in" aria-pressed="' + (o.swing !== 'out') + '">안으로 열림</button>' +
            '<button class="chip" type="button" data-ds="out" aria-pressed="' + (o.swing === 'out') + '">밖으로 열림</button></div></div>';
        }
        oh += '<div class="formBlock" style="margin-top:10px"><p class="fLabel">벽 따라 위치 이동</p>' +
          '<input type="range" class="wallRange" data-of="c" min="' + Math.round(g.width / 2) + '" max="' + Math.round(Math.max(g.width / 2, g.len - g.width / 2)) + '" step="50" value="' + Math.round(o.c) + '" aria-label="벽 위 문 위치"></div>';
        oh += '<div class="selCondRow" style="margin-top:10px">' +
          '<button class="btn small" type="button" data-wallact="deleteOpening" style="color:var(--red)">삭제</button>' +
          '<span class="hint">도면에서 문을 끌어 벽을 따라 옮길 수도 있어요</span></div>';
        body.innerHTML = oh;
        return;
      }
      S.wallSel = null;
    }
    var areaM2 = polyArea(poly) / 1000000;
    var doorN = (room.openings || []).filter(function (o) { return o.kind !== 'pass'; }).length;
    var passN = (room.openings || []).filter(function (o) { return o.kind === 'pass'; }).length;
    body.innerHTML = '<div class="selHead"><div><div class="selName">벽·문 편집</div>' +
      '<div class="selMeta">' + poly.length + '각형 · 면적 약 ' + (areaM2 / 3.3058).toFixed(1) + '평 (' + areaM2.toFixed(1) + '㎡) · 출입문 ' + doorN + ' · 배식구 ' + passN + '</div></div></div>' +
      '<p class="selNote">꼭짓점(점 핸들)을 끌어 벽 모양을 바꿔요. 벽을 누르면 그 자리에 꼭짓점이 생겨 벽을 꺾을 수 있고, 문을 누르면 폭·경첩·열림 방향을 바꿀 수 있어요. 「+ 출입문 · + 배식구」로 벽에 개구부를 추가하세요.</p>';
  }

  /* ---------- 가스·물·전기 모드 선택 카드 ---------- */
  function renderUtilPanel(body) {
    body.className = '';
    var sel = null;
    (S.utilities || []).forEach(function (u) { if (u.id === S.utilSel) sel = u; });
    if (sel) {
      var ut = utilTypeOf(sel.type);
      var uh = '<div class="selHead"><div><div class="selName">' + ut.label + '</div>' +
        '<div class="selMeta">' + ut.kindLabel + ' 포인트 · (' + Math.round(sel.x) + ', ' + Math.round(sel.y) + ') mm</div></div></div>';
      uh += '<div class="formBlock" style="margin-top:10px"><p class="fLabel">종류 바꾸기</p><div class="chips">' +
        UTIL_TYPES.map(function (t) {
          return '<button class="chip utilChip uk-' + t.kind + '" type="button" data-utype="' + t.id + '" aria-pressed="' + (t.id === sel.type) + '"><span class="udot"></span>' + t.label + '</button>';
        }).join('') + '</div></div>';
      uh += '<div class="fieldGrid">' +
        '<label>X(mm)<input type="number" inputmode="numeric" data-uf="x" value="' + Math.round(sel.x) + '" step="10" min="0" max="' + S.room.w + '" aria-label="포인트 X"></label>' +
        '<label>Y(mm)<input type="number" inputmode="numeric" data-uf="y" value="' + Math.round(sel.y) + '" step="10" min="0" max="' + S.room.h + '" aria-label="포인트 Y"></label>' +
        '</div>';
      uh += '<div class="selCondRow" style="margin-top:10px">' +
        '<button class="btn small" type="button" data-utilact="delete" style="color:var(--red)">삭제</button>' +
        '<span class="hint">도면에서 끌어 옮길 수 있어요</span></div>';
      body.innerHTML = uh;
      return;
    }
    var counts = UTIL_TYPES.map(function (t) {
      var n = 0; S.utilities.forEach(function (u) { if (u.type === t.id) n++; });
      return n ? t.label + ' ' + n + '개' : null;
    }).filter(Boolean);
    body.innerHTML = '<div class="selHead"><div><div class="selName">가스·물·전기 포인트</div>' +
      '<div class="selMeta">' + (S.utilities.length ? '총 ' + S.utilities.length + '개 — ' + counts.join(' · ') : '아직 찍은 포인트가 없어요') + '</div></div></div>' +
      '<p class="selNote">위에서 설비 종류를 고르고 도면을 누르면 그 자리에 포인트가 찍혀요. 포인트를 누르면 종류를 바꾸거나 삭제할 수 있고, 끌어서 옮길 수 있어요. 견적 요약 복사에도 포인트 목록이 들어갑니다.</p>';
  }

  /* 사발(사선 벽 포함) 경계까지의 방향별 거리 — 기물 중심에서 축 방향 레이캐스팅 */
  function wallDist(it, dir, edges) {
    var r = rectOf(it);
    var cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    var dx = dir === 'left' ? -1 : (dir === 'right' ? 1 : 0);
    var dy = dir === 'top' ? -1 : (dir === 'bottom' ? 1 : 0);
    var best = Infinity;
    edges.forEach(function (e) {
      var sx = e.x2 - e.x1, sy = e.y2 - e.y1;
      var den = dx * sy - dy * sx;
      if (Math.abs(den) < 1e-9) return;
      var ax = e.x1 - cx, ay = e.y1 - cy;
      var t = (ax * sy - ay * sx) / den;
      var u = (ax * dy - ay * dx) / den;
      if (t > 0.01 && u >= -1e-6 && u <= 1 + 1e-6) best = Math.min(best, t);
    });
    if (best === Infinity) {
      if (dir === 'left') return r.x;
      if (dir === 'right') return S.room.w - (r.x + r.w);
      if (dir === 'top') return r.y;
      return S.room.h - (r.y + r.h);
    }
    var half = (dir === 'left' || dir === 'right') ? r.w / 2 : r.h / 2;
    return best - half;
  }

  function updateSelPanel() {
    var body = els.selBody;
    if (S.mode === 'wall') { renderWallPanel(body); return; }
    if (S.mode === 'util') { renderUtilPanel(body); return; }
    var it = S.sel ? findItem(S.sel) : null;
    if (!it) {
      body.className = 'empty';
      body.innerHTML = '도면의 기물을 눌러 선택하세요. 끌어서 옮기고, 위에 뜨는 버튼으로 회전·복사·삭제할 수 있어요.';
      return;
    }
    body.className = '';
    var inf = infoOf(it); if (!inf) return;
    var isObs = inf.zone === 'obstacle';
    var room = S.room;
    var edges = boundarySegs(room, floorPoly(room), false);
    var dL = wallDist(it, 'left', edges), dR = wallDist(it, 'right', edges), dT = wallDist(it, 'top', edges), dB = wallDist(it, 'bottom', edges);
    var nb = nearestGap(it.id);
    var price = it.cond === 'used' ? inf.usedPrice : inf.newPrice;
    var zoneTxt = isObs ? '기둥·죽는 공간' : (inf.zone === 'hall' ? '홀' : '주방');
    var catTxt = (CAT_LABEL[inf.cat] || '') + (inf.custom ? ' · 제작 설비' : '');

    function stat(k, v, bad, sub) {
      return '<div class="stat' + (bad ? ' bad' : '') + '"><div class="k">' + k + '</div><div class="v">' + v + '</div>' + (sub ? '<div class="k">' + sub + '</div>' : '') + '</div>';
    }
    var nbVal, nbSub = '', nbBad = false;
    if (!nb) { nbVal = '—'; }
    else if (nb.overlap) { nbVal = '겹침'; nbSub = infoOf(nb.item).name; nbBad = true; }
    else { nbVal = fmtMm(nb.gap); nbSub = infoOf(nb.item).name; nbBad = (isObs && nb.gap < COL_GAP_MIN); }

    var html = '';
    html += '<div class="selHead"><div>';
    html += '<div class="selName">' + escapeHtml(inf.name) + '</div>';
    html += '<div class="selMeta">' + inf.w + ' × ' + inf.d + ' × ' + inf.h + 'mm · ' + zoneTxt + ' · ' + escapeHtml(catTxt) + (inf.seats ? ' · ' + inf.seats + '석' : '') + ' · 회전 ' + it.rot + '°</div>';
    html += '</div></div>';
    html += '<div class="selGrid">';
    html += stat('왼쪽 경계까지', fmtMm(dL), dL < 0);
    html += stat('오른쪽 경계까지', fmtMm(dR), dR < 0);
    html += stat('위쪽 경계까지', fmtMm(dT), dT < 0);
    html += stat('아래쪽 경계까지', fmtMm(dB), dB < 0);
    html += stat(isObs ? '최소 이격 (기둥 ↔ 기물)' : '최소 이격 (다른 기물)', nbVal, nbBad, nbSub);
    html += isObs ? stat('견적 반영', '0원 (제외)') : stat('적용 단가 (' + (it.cond === 'used' ? '중고' : '신품') + ')', fmtWon(price));
    html += '</div>';

    html += '<div class="fieldGrid">';
    html += '<label>이름<input type="text" data-f="name" value="' + escapeHtml(inf.name) + '" maxlength="30" aria-label="설비 이름"></label>';
    if (inf.zone === 'hall' || inf.seats > 0) html += '<label>좌석 수<input type="number" inputmode="numeric" data-f="seats" value="' + inf.seats + '" step="1" min="0" max="30" aria-label="좌석 수"></label>';
    html += '<label>가로(mm)<input type="number" inputmode="numeric" data-f="w" value="' + inf.w + '" step="10" min="100" max="6000" aria-label="가로 mm"></label>';
    html += '<label>세로(mm)<input type="number" inputmode="numeric" data-f="d" value="' + inf.d + '" step="10" min="100" max="6000" aria-label="세로 mm"></label>';
    html += '<label>높이(mm)<input type="number" inputmode="numeric" data-f="h" value="' + inf.h + '" step="10" min="50" max="3000" aria-label="높이 mm"></label>';
    html += '<label>X(mm)<input type="number" inputmode="numeric" data-f="x" value="' + Math.round(it.x) + '" step="10" aria-label="X 좌표 mm"></label>';
    html += '<label>Y(mm)<input type="number" inputmode="numeric" data-f="y" value="' + Math.round(it.y) + '" step="10" aria-label="Y 좌표 mm"></label>';
    if (!isObs) {
      html += '<label>신품 단가(원)<input type="number" inputmode="numeric" data-f="newPrice" value="' + inf.newPrice + '" step="1000" min="0" aria-label="신품 단가"></label>';
      html += '<label>중고 단가(원)<input type="number" inputmode="numeric" data-f="usedPrice" value="' + inf.usedPrice + '" step="1000" min="0" aria-label="중고 단가"></label>';
    }
    html += '</div>';
    html += '<p class="selNote">' + escapeHtml(inf.power) + '</p>';
    html += '<div class="selCondRow" style="margin-top:10px">';
    if (!isObs) {
      html += '<button class="chip" type="button" data-act="cond" data-cond="new" aria-pressed="' + (it.cond === 'new') + '">신품 단가</button>';
      html += '<button class="chip" type="button" data-act="cond" data-cond="used" aria-pressed="' + (it.cond === 'used') + '">중고 단가</button>';
    }
    html += '<span style="flex:1 1 20px"></span>';
    html += '<button class="btn small" type="button" data-act="rotate">90° 회전</button>';
    html += '<button class="btn small" type="button" data-act="copy">복사</button>';
    html += '<button class="btn small" type="button" data-act="delete" style="color:var(--red)">삭제</button>';
    html += '</div>';
    body.innerHTML = html;
  }

  function updateQuote() {
    var q = quoteData();
    var st = q.zones;
    els.quoteNow.innerHTML = fmtNum(q.now) + '<span class="unit">원</span>';
    els.quoteSub.textContent = '신품 전체 ' + fmtWon(q.totalNew) + ' · 중고 전체 ' + fmtWon(q.totalUsed);
    if (q.savings > 0) {
      els.quoteSave.textContent = '신품 대비 ' + fmtWon(q.savings) + ' 절약';
      els.quoteSave.classList.remove('zero');
    } else if (q.count === 0) {
      els.quoteSave.textContent = '기물을 배치하면 견적이 계산돼요';
      els.quoteSave.classList.add('zero');
    } else {
      els.quoteSave.textContent = '신품 기준 견적 (절감 0원)';
      els.quoteSave.classList.add('zero');
    }
    function zRow(label, z, isTotal) {
      return '<div class="zRow' + (isTotal ? ' total' : '') + '">' +
        '<div class="zTop"><span class="zl">' + label + '</span><span class="zq">' + z.count + '개</span><span class="za">' + fmtWon(z.now) + '</span></div>' +
        '<div class="zs">신품 ' + fmtWon(z.totalNew) + ' · 중고 ' + fmtWon(z.totalUsed) + ' · 절감 ' + fmtWon(z.savings) + '</div></div>';
    }
    var zh = '';
    zh += zRow('주방 소계', st.kitchen);
    zh += zRow('홀 소계', st.hall);
    zh += zRow('전체 합계', st.all, true);
    if (q.obstacleCount) zh += '<p class="qNote">기둥·죽는 공간 ' + q.obstacleCount + '개 — 견적 제외(0원)</p>';
    els.quoteZones.innerHTML = zh;

    var html = '';
    ['kitchen', 'hall'].forEach(function (zone) {
      var gs = q.groups.filter(function (g) { return g.zone === zone; });
      if (!gs.length) return;
      html += '<div class="qHead">' + (zone === 'hall' ? '홀' : '주방') + '</div>';
      gs.forEach(function (g) {
        var qty = g.nNew + g.nUsed;
        var condTxt = (g.nNew && g.nUsed) ? ('신품 ' + g.nNew + '·중고 ' + g.nUsed) : (g.nUsed ? '중고 적용' : '신품 적용');
        html += '<button class="qRow" type="button" data-id="' + g.id + '">';
        html += '<span class="qName">' + escapeHtml(g.name) + '<small>신품 ' + fmtWon(g.newPrice) + ' · 중고 ' + fmtWon(g.usedPrice) + '</small></span>';
        html += '<span class="qQty">' + qty + '개<br>' + condTxt + '</span>';
        html += '<span class="qAmt">' + fmtWon(g.sub) + '</span>';
        html += '</button>';
      });
    });
    if (!html) html = '<p class="qEmpty">배치된 기물이 없어요. 카탈로그에서 기물을 추가해 보세요.</p>';
    els.quoteTable.innerHTML = html;
    els.quoteTotal.textContent = fmtWon(q.now);
  }

  function updateFloatBar() {
    var bar = els.floatBar;
    var it = S.sel ? findItem(S.sel) : null;
    if (S.mode !== 'place' || S.view !== '2d' || !it) { bar.hidden = true; return; }
    var cv = els.planCanvas;
    var cw = cv.clientWidth, ch = cv.clientHeight;
    if (cw < 20) { bar.hidden = true; return; }
    computePlanView(cw, ch);
    els.fbCondText.textContent = it.cond === 'used' ? '신품으로' : '중고로';
    bar.hidden = false;
    var bw = bar.offsetWidth || 220, bh = bar.offsetHeight || 52;
    var f = foot(it);
    var cx = plan.ox + (it.x + f.w / 2 - plan.vx) * plan.scale;
    var topY = plan.oy + (it.y - plan.vy) * plan.scale;
    var botY = plan.oy + (it.y + f.h - plan.vy) * plan.scale;
    var left = clamp(cx, 8 + bw / 2, Math.max(8 + bw / 2, cw - 8 - bw / 2));
    var top;
    if (topY - bh - 8 >= 0) top = topY - 8; else top = botY + bh + 8;
    bar.style.left = left + 'px';
    bar.style.top = top + 'px';
  }

  function renderPresets() {
    var html = '';
    PRESETS.forEach(function (p) {
      html += '<button class="preset" type="button" data-preset="' + p.id + '" aria-pressed="' + (S.room && S.room.preset === p.id) + '">' +
        '<span class="pname">' + p.name + '</span><span class="psize">' + p.w + ' × ' + p.h + ' mm · ' + (p.divider ? '주방+홀' : '주방') + '</span></button>';
    });
    els.presetList.innerHTML = html;
  }

  function renderCatChips() {
    var html = '<button class="chip" type="button" data-cat="all" aria-pressed="' + (S.cat === 'all') + '">전체</button>';
    CATS.forEach(function (c) {
      html += '<button class="chip" type="button" data-cat="' + c.id + '" aria-pressed="' + (S.cat === c.id) + '">' + c.label + '</button>';
    });
    els.catChips.innerHTML = html;
  }

  function renderCatalog() {
    var q = (S.q || '').trim().toLowerCase();
    var html = '';
    allCatalog().forEach(function (c) {
      if (S.cat !== 'all' && c.cat !== S.cat) return;
      var hay = (c.name + ' ' + (c.short || '') + ' ' + (CAT_LABEL[c.cat] || '')).toLowerCase();
      if (q && hay.indexOf(q) < 0) return;
      var meta;
      if (c.zone === 'obstacle') meta = c.w + '×' + c.d + '×' + c.h + 'mm · 실측 치수로 조정 · 견적 제외';
      else meta = c.w + '×' + c.d + '×' + c.h + 'mm · ' + (c.seats ? c.seats + '석 · ' : '') + c.power;
      html += '<li><button class="catRow" type="button" data-cat="' + c.cat + '" data-id="' + c.id + '">' +
        '<span class="catDot" aria-hidden="true"></span>' +
        '<span class="info"><span class="cname">' + escapeHtml(c.name) + (c.custom ? ' <span class="tag">제작</span>' : '') + '</span>' +
        '<span class="cmeta">' + escapeHtml(meta) + '</span>' +
        (c.zone === 'obstacle' ? '' : '<span class="cprice">신품 ' + fmtWon(c.newPrice) + ' · 중고 ' + fmtWon(c.usedPrice) + '</span>') +
        '</span>' +
        '<span class="add" aria-hidden="true"><svg class="glyph"><use href="#glyph-plus"></use></svg></span>' +
        '</button></li>';
    });
    if (!html) html = '<li class="catEmpty">검색 결과가 없어요. 다른 이름으로 찾아보거나 「+ 제작 설비」로 직접 만들어 보세요.</li>';
    els.catalogList.innerHTML = html;
  }

  function syncRoomInputs() {
    els.roomW.value = S.room.w;
    els.roomH.value = S.room.h;
    var room = S.room;
    var poly = floorPoly(room);
    var obs = 0;
    S.items.forEach(function (it) { var inf = infoOf(it); if (inf && inf.zone === 'obstacle') obs++; });
    var txt = '실사용 ' + fmtArea(polyArea(poly)) + ' · 외곽 ' + cutName(room);
    var opN = (room.openings || []).length;
    if (opN) txt += ' · 개구부 ' + opN + '개';
    if (room.divider) {
      var zb = zoneBoxes(room);
      txt += ' · 주방 ' + zb.kitchen.w + '×' + zb.kitchen.h + ' / 홀 ' + zb.hall.w + '×' + zb.hall.h + ' · 가벽 ' + room.divider.at + 'mm';
    }
    txt += obs ? ' · 기둥·죽는 공간 ' + obs + '개' : '';
    if (S.utilities && S.utilities.length) txt += ' · 유틸 포인트 ' + S.utilities.length + '개';
    els.roomMeta.textContent = txt;
  }

  function updateZoneButtons() {
    var hasDiv = !!S.room.divider;
    els.zoneHall.disabled = !hasDiv;
    els.zoneKitchen.disabled = !hasDiv;
    if (!hasDiv && S.zoneView !== 'all') S.zoneView = 'all';
    els.zoneAll.setAttribute('aria-selected', S.zoneView === 'all' ? 'true' : 'false');
    els.zoneKitchen.setAttribute('aria-selected', S.zoneView === 'kitchen' ? 'true' : 'false');
    els.zoneHall.setAttribute('aria-selected', S.zoneView === 'hall' ? 'true' : 'false');
  }

  // ---- 바닥 실측 · 기둥 시트 렌더
  function renderShapeSheet() {
    var room = S.room, c = room.cut;
    var kind = c.kind || 'none';
    var chips = [
      ['none', '직사각형'],
      ['corner', '모서리 빠짐 (ㄱ·ㄴ자)'],
      ['notch', '한 변 오목 (ㄷ자)']
    ].map(function (k) {
      return '<button class="chip" type="button" data-shape="' + k[0] + '" aria-pressed="' + (kind === k[0]) + '">' + k[1] + '</button>';
    }).join('');
    els.shapeChips.innerHTML = chips;
    var html = '';
    if (kind === 'corner') {
      var corners = [['tl', '좌상단'], ['tr', '우상단'], ['bl', '좌하단'], ['br', '우하단']];
      html += '<p class="fLabel">빠지는 모서리</p><div class="chips">' + corners.map(function (k) {
        return '<button class="chip" type="button" data-corner="' + k[0] + '" aria-pressed="' + (c.corner === k[0]) + '">' + k[1] + '</button>';
      }).join('') + '</div>';
      html += '<div class="dimRow2"><label>빠짐 가로(mm)<input type="number" inputmode="numeric" data-cf="w" value="' + c.w + '" step="50" min="100" max="' + (room.w - 800) + '"></label>' +
        '<label>빠짐 세로(mm)<input type="number" inputmode="numeric" data-cf="h" value="' + c.h + '" step="50" min="100" max="' + (room.h - 800) + '"></label></div>';
      html += '<p class="hint">예: ㄱ자 매장 = 우하단 모서리를 가로 2000 × 세로 1500(mm) 빠짐으로 기입.</p>';
    } else if (kind === 'notch') {
      var edges = [['top', '상단'], ['bottom', '하단'], ['left', '좌측'], ['right', '우측']];
      var isH = (c.edge === 'top' || c.edge === 'bottom');
      var L = isH ? room.w : room.h, P = isH ? room.h : room.w;
      html += '<p class="fLabel">오목한 변</p><div class="chips">' + edges.map(function (k) {
        return '<button class="chip" type="button" data-edge="' + k[0] + '" aria-pressed="' + (c.edge === k[0]) + '">' + k[1] + '</button>';
      }).join('') + '</div>';
      html += '<div class="dimRow3"><label>시작(mm)<input type="number" inputmode="numeric" data-cf="a" value="' + c.a + '" step="50" min="0" max="' + (L - 200) + '"></label>' +
        '<label>끝(mm)<input type="number" inputmode="numeric" data-cf="b" value="' + c.b + '" step="50" min="200" max="' + L + '"></label>' +
        '<label>깊이(mm)<input type="number" inputmode="numeric" data-cf="depth" value="' + c.depth + '" step="50" min="100" max="' + (P - 800) + '"></label></div>';
      html += '<p class="hint">예: ㄷ자 매장 = 상단 변 2500~4500mm · 깊이 1800mm 오목으로 기입.</p>';
    } else {
      html += '<p class="hint">직사각형 매장이에요. 빠지는 부분이 있으면 위에서 형태를 골라 실측 치수를 넣어 주세요. 깎인 영역에는 기물을 놓을 수 없어요.</p>';
    }
    els.shapeOpts.innerHTML = html;
  }

  function renderObsKindChips() {
    var kinds = [['col_sq', '사각 기둥'], ['col_duct', '덕트·샤프트'], ['col_dead', '죽는 공간']];
    els.obsKindChips.innerHTML = kinds.map(function (k) {
      return '<button class="chip" type="button" data-obsk="' + k[0] + '" aria-pressed="' + ((S.obsKind || 'col_sq') === k[0]) + '">' + k[1] + '</button>';
    }).join('');
  }

  // ---- 제작 설비 폼 렌더
  function renderCustomForm() {
    var z = S.cf.zone;
    els.cfZoneChips.innerHTML = [['kitchen', '주방'], ['hall', '홀']].map(function (k) {
      return '<button class="chip" type="button" data-cfzone="' + k[0] + '" aria-pressed="' + (z === k[0]) + '">' + k[1] + '</button>';
    }).join('');
    var cats = z === 'hall' ? ['seating', 'hallop'] : ['heat', 'cold', 'wash'];
    if (cats.indexOf(S.cf.cat) < 0) S.cf.cat = cats[0];
    els.cfCatChips.innerHTML = cats.map(function (cid) {
      return '<button class="chip" type="button" data-cfcat="' + cid + '" aria-pressed="' + (S.cf.cat === cid) + '">' + CAT_LABEL[cid] + '</button>';
    }).join('');
    els.cfSeatsField.style.display = (z === 'hall') ? '' : 'none';
  }

  // ------------------------------------------------------------------
  // 동작
  // ------------------------------------------------------------------
  var rafPending = false;
  function scheduleRefresh() {
    if (rafPending) return;
    rafPending = true;
    var cb = function () { rafPending = false; refreshNow(); };
    if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(cb);
    else cb();
  }

  function syncStageHeight() {
    var cw = els.stage.clientWidth;
    if (cw < 60) return;
    var vb = viewBox(S.room, S.zoneView);
    var h = Math.round(clamp(54 + (cw - 48) * vb.h / vb.w, 200, 680));
    if (els.wrap2d.style.height !== h + 'px') els.wrap2d.style.height = h + 'px';
  }

  function refreshNow() {
    S.analysis = analyze(S.room, S.items);
    readTheme();
    syncStageHeight();
    updateZoneButtons();
    updateModeUI();
    updateStatus();
    updateSummaryBar();
    updateEnergyUI();
    updateSelPanel();
    updateQuote();
    updateFloatBar();
    if (S.view === '2d') drawPlan(); else draw3D();
  }

  function select(id) {
    S.sel = id || null;
    refreshNow();
  }

  var toastTimer = null;
  function toast(msg) {
    var el = els.toast;
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2400);
  }

  var sheetCb = null;
  function askConfirm(msg, sub, okLabel, cb) {
    els.sheetMsg.textContent = msg;
    els.sheetSub.textContent = sub || '';
    els.sheetOk.textContent = okLabel || '확인';
    els.sheetBackdrop.hidden = false;
    sheetCb = cb;
    try { els.sheetOk.focus(); } catch (e) { }
  }
  function closeSheet() {
    els.sheetBackdrop.hidden = true;
    sheetCb = null;
  }

  function openFloorSheet() {
    renderShapeSheet();
    renderObsKindChips();
    els.floorBackdrop.hidden = false;
  }
  function closeFloorSheet() { els.floorBackdrop.hidden = true; }

  function openCustomSheet() {
    S.cf = { zone: 'kitchen', cat: 'heat' };
    els.cfName.value = '';
    els.cfW.value = 1000; els.cfD.value = 600; els.cfH.value = 850;
    els.cfNew.value = 0; els.cfUsed.value = 0; els.cfSeats.value = 0;
    renderCustomForm();
    els.customBackdrop.hidden = false;
    try { els.cfName.focus(); } catch (e) { }
  }
  function closeCustomSheet() { els.customBackdrop.hidden = true; }

  var grab = null;   // 2D 드래그 상태 (item | vertex | opening | util)

  function canvasPxOf(e) {
    var r = els.planCanvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function planToPx(mmX, mmY) {
    return { x: plan.ox + (mmX - plan.vx) * plan.scale, y: plan.oy + (mmY - plan.vy) * plan.scale };
  }
  function hitVertexAt(px, py, touch) {
    var poly = floorPoly(S.room);
    var tol = touch ? 24 : 14;
    var best = -1, bestD = tol;
    for (var i = 0; i < poly.length; i++) {
      var q = planToPx(poly[i][0], poly[i][1]);
      var d = Math.hypot(q.x - px, q.y - py);
      if (d <= bestD) { bestD = d; best = i; }
    }
    return best;
  }
  function hitOpeningAt(px, py, touch) {
    var poly = floorPoly(S.room);
    var tol = touch ? 28 : 15;
    var best = null, bestD = tol;
    (S.room.openings || []).forEach(function (o) {
      if (o.edge < 0 || o.edge >= poly.length) return;
      var g = openingGeom(poly, o);
      var q0 = planToPx(g.p0[0], g.p0[1]), q1 = planToPx(g.p1[0], g.p1[1]);
      var d = segDist(px, py, [q0.x, q0.y, q1.x, q1.y]);
      if (o.kind !== 'pass') {
        // 열린 문짝 근처도 선택 영역에 포함
        var hinge = g.hingeAtStart ? q0 : q1;
        var ox = o.swing === 'out' ? -g.nx : g.nx, oy = o.swing === 'out' ? -g.ny : g.ny;
        var wpx = g.width * plan.scale;
        d = Math.min(d, segDist(px, py, [hinge.x, hinge.y, hinge.x + ox * wpx, hinge.y + oy * wpx]));
      }
      if (d <= bestD) { bestD = d; best = o; }
    });
    return best;
  }
  function hitEdgeAt(px, py, p, touch) {
    var poly = floorPoly(S.room);
    var tol = touch ? 22 : 10;
    var best = -1, bestT = 0, bestD = tol;
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length];
      var qa = planToPx(a[0], a[1]), qb = planToPx(b[0], b[1]);
      var d = segDist(px, py, [qa.x, qa.y, qb.x, qb.y]);
      if (d <= bestD) {
        var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
        var t = clamp(((p.x - a[0]) * dx + (p.y - a[1]) * dy) / len, 0, len);
        bestD = d; best = i; bestT = t;
      }
    }
    return best >= 0 ? { edge: best, t: bestT } : null;
  }
  function hitUtilityAt(px, py, touch) {
    var tol = touch ? 28 : 15;
    var best = null, bestD = tol;
    (S.utilities || []).forEach(function (u) {
      var q = planToPx(u.x, u.y);
      var d = Math.hypot(q.x - px, q.y - py);
      if (d <= bestD) { bestD = d; best = u; }
    });
    return best;
  }

  function onPlanDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    var cv = els.planCanvas;
    computePlanView(cv.clientWidth, cv.clientHeight);
    var px = canvasPxOf(e);
    var touch = e.pointerType !== 'mouse';
    var p = toMm(e.clientX, e.clientY);

    // ---- 벽·문 편집 모드
    if (S.mode === 'wall') {
      if (S.drawWall) {
        var pts = S.drawWall.pts;
        if (pts.length >= 3) {
          var fq = planToPx(pts[0].x, pts[0].y);
          if (Math.hypot(px.x - fq.x, px.y - fq.y) <= (touch ? 28 : 17)) {
            closeDrawWall();
            e.preventDefault();
            return;
          }
        }
        var stepA = S.freeAngle ? 10 : 100;
        var npx = clamp(Math.round(clamp(p.x, 0, S.room.w) / stepA) * stepA, 0, S.room.w);
        var npy = clamp(Math.round(clamp(p.y, 0, S.room.h) / stepA) * stepA, 0, S.room.h);
        if (pts.length && Math.hypot(pts[pts.length - 1].x - npx, pts[pts.length - 1].y - npy) < 50) { e.preventDefault(); return; }
        pts.push({ x: npx, y: npy });
        refreshNow();
        e.preventDefault();
        return;
      }
      // 1) 문·배식구
      var opHit = hitOpeningAt(px.x, px.y, touch);
      if (opHit) {
        S.wallSel = { kind: 'opening', id: opHit.id };
        var gp = openingGeom(floorPoly(S.room), opHit);
        var gdx = gp.b[0] - gp.a[0], gdy = gp.b[1] - gp.a[1], glen = Math.hypot(gdx, gdy) || 1;
        var tx = ((p.x - gp.a[0]) * gdx + (p.y - gp.a[1]) * gdy) / glen;
        grab = { type: 'opening', id: opHit.id, offT: opHit.c - tx, moved: false, pid: e.pointerId };
        try { cv.setPointerCapture(e.pointerId); } catch (err) { }
        refreshNow();
        e.preventDefault();
        return;
      }
      // 2) 꼭짓점
      var vi = hitVertexAt(px.x, px.y, touch);
      if (vi >= 0) {
        S.wallSel = { kind: 'vertex', index: vi };
        grab = { type: 'vertex', index: vi, moved: false, pid: e.pointerId };
        try { cv.setPointerCapture(e.pointerId); } catch (err) { }
        refreshNow();
        e.preventDefault();
        return;
      }
      // 3) 벽 변 → 그 자리에 꼭짓점 삽입 (벽 꺾기)
      var eh = hitEdgeAt(px.x, px.y, p, touch);
      if (eh) {
        var poly0 = floorPoly(S.room);
        var len0 = edgeLenOf(poly0, eh.edge);
        if (eh.t > 80 && eh.t < len0 - 80) {
          var stepW = S.freeAngle ? 10 : 50;
          var insT = clamp(Math.round(eh.t / stepW) * stepW, 50, len0 - 50);
          var ptIns = edgePoint(poly0, eh.edge, insT);
          insertVertexAt(eh.edge, insT, ptIns);
          e.preventDefault();
          return;
        }
      }
      if (S.wallSel) { S.wallSel = null; refreshNow(); }
      e.preventDefault();
      return;
    }

    // ---- 가스·물·전기 모드
    if (S.mode === 'util') {
      var uHit = hitUtilityAt(px.x, px.y, touch);
      if (uHit) {
        S.utilSel = uHit.id;
        grab = { type: 'util', id: uHit.id, offX: p.x - uHit.x, offY: p.y - uHit.y, moved: false, pid: e.pointerId };
        try { cv.setPointerCapture(e.pointerId); } catch (err) { }
        refreshNow();
      } else {
        var stepU = S.snap ? 100 : 10;
        var ux = clamp(Math.round(clamp(p.x, 0, S.room.w) / stepU) * stepU, 0, S.room.w);
        var uy = clamp(Math.round(clamp(p.y, 0, S.room.h) / stepU) * stepU, 0, S.room.h);
        var nu = { id: newId('u'), type: S.utilType, x: ux, y: uy };
        S.utilities.push(nu);
        saveUtilities();
        S.utilSel = nu.id;
        refreshNow();
        toast(utilTypeOf(nu.type).label + ' 포인트 추가 — 끌어서 옮기세요');
      }
      e.preventDefault();
      return;
    }

    // ---- 설비 배치 모드 (기존 동작)
    var hit = hitTest(p.x, p.y);
    if (hit) {
      if (S.sel !== hit.id) { S.sel = hit.id; refreshNow(); }
      else updateFloatBar();
      grab = { type: 'item', id: hit.id, offX: p.x - hit.x, offY: p.y - hit.y, moved: false, pid: e.pointerId };
      try { cv.setPointerCapture(e.pointerId); } catch (err) { }
      e.preventDefault();
    } else {
      if (S.sel) { S.sel = null; refreshNow(); }
    }
  }

  function onPlanMove(e) {
    if (S.mode === 'wall' && S.drawWall && !grab) {
      // 그리기 중 미리보기 선 (마우스·펜)
      computePlanView(els.planCanvas.clientWidth, els.planCanvas.clientHeight);
      var pm = toMm(e.clientX, e.clientY);
      var stepH = S.freeAngle ? 10 : 100;
      S.drawWall.hover = {
        x: clamp(Math.round(clamp(pm.x, 0, S.room.w) / stepH) * stepH, 0, S.room.w),
        y: clamp(Math.round(clamp(pm.y, 0, S.room.h) / stepH) * stepH, 0, S.room.h)
      };
      scheduleRefresh();
      return;
    }
    if (!grab || e.pointerId !== grab.pid) return;
    var p = toMm(e.clientX, e.clientY);

    if (grab.type === 'vertex') {
      var room = S.room, poly = floorPoly(room), i = grab.index;
      if (i >= poly.length) { grab = null; return; }
      var stepV = S.freeAngle ? 10 : 100;
      var nx = clamp(Math.round(p.x / stepV) * stepV, 0, room.w);
      var ny = clamp(Math.round(p.y / stepV) * stepV, 0, room.h);
      var prev = poly[(i - 1 + poly.length) % poly.length], next = poly[(i + 1) % poly.length];
      if (Math.hypot(nx - prev[0], ny - prev[1]) < 150 || Math.hypot(next[0] - nx, next[1] - ny) < 150) { e.preventDefault(); return; }
      if (Math.abs(room.vertices[i].x - nx) > 0.01 || Math.abs(room.vertices[i].y - ny) > 0.01) {
        room.vertices[i].x = nx; room.vertices[i].y = ny;
        room.free = true; room.cut = { kind: 'none' }; room.preset = null;
        grab.moved = true;
        scheduleRefresh();
      }
      e.preventDefault();
      return;
    }
    if (grab.type === 'opening') {
      var roomO = S.room, polyO = floorPoly(roomO), op = null;
      (roomO.openings || []).forEach(function (o) { if (o.id === grab.id) op = o; });
      if (!op) { grab = null; return; }
      var go = openingGeom(polyO, op);
      var odx = go.b[0] - go.a[0], ody = go.b[1] - go.a[1], olen = Math.hypot(odx, ody) || 1;
      var oux = odx / olen, ouy = ody / olen;
      var t = ((p.x - go.a[0]) * oux + (p.y - go.a[1]) * ouy) + grab.offT;
      var half = op.width / 2;
      var stepO = S.freeAngle ? 10 : 50;
      t = Math.round(t / stepO) * stepO;
      t = clamp(t, half, Math.max(half, olen - half));
      if (Math.abs(op.c - t) > 0.01) { op.c = t; grab.moved = true; scheduleRefresh(); }
      e.preventDefault();
      return;
    }
    if (grab.type === 'util') {
      var u = null;
      (S.utilities || []).forEach(function (x) { if (x.id === grab.id) u = x; });
      if (!u) { grab = null; return; }
      var stepU = S.snap ? 100 : 10;
      var ux2 = clamp(Math.round((p.x - grab.offX) / stepU) * stepU, 0, S.room.w);
      var uy2 = clamp(Math.round((p.y - grab.offY) / stepU) * stepU, 0, S.room.h);
      if (u.x !== ux2 || u.y !== uy2) { u.x = ux2; u.y = uy2; grab.moved = true; scheduleRefresh(); }
      e.preventDefault();
      return;
    }

    // 설비 배치 모드 기물 드래그
    var it = findItem(grab.id);
    if (!it) { grab = null; return; }
    var nx3 = p.x - grab.offX, ny3 = p.y - grab.offY;
    if (S.snap) { nx3 = Math.round(nx3 / SNAP_MM) * SNAP_MM; ny3 = Math.round(ny3 / SNAP_MM) * SNAP_MM; }
    else { nx3 = Math.round(nx3); ny3 = Math.round(ny3); }
    if (nx3 !== it.x || ny3 !== it.y) {
      it.x = nx3; it.y = ny3; grab.moved = true;
      scheduleRefresh();
    }
    e.preventDefault();
  }

  function onPlanUp(e) {
    if (!grab || e.pointerId !== grab.pid) return;
    if (grab.type === 'vertex') {
      if (grab.moved) { clampOpenings(S.room); saveRoom(); syncRoomInputs(); renderPresets(); refreshNow(); }
    } else if (grab.type === 'opening') {
      if (grab.moved) { clampOpenings(S.room); saveRoom(); refreshNow(); }
    } else if (grab.type === 'util') {
      if (grab.moved) { saveUtilities(); refreshNow(); }
    } else if (grab.type === 'item') {
      var it = findItem(grab.id);
      if (grab.moved && it) { saveItem(it); syncRoomInputs(); }
    }
    grab = null;
  }

  /* ---------- 벽·문 편집 동작 ---------- */
  function setMode(m) {
    if (m !== 'wall' && m !== 'util') m = 'place';
    if (S.mode === m) return;
    S.mode = m;
    S.wallSel = null; S.utilSel = null; S.drawWall = null;
    if (m !== 'place' && S.view !== '2d') setView('2d');
    refreshNow();
  }
  function updateModeUI() {
    var m = S.mode, is2d = S.view === '2d';
    if (els.modePlace) {
      els.modePlace.setAttribute('aria-selected', m === 'place' ? 'true' : 'false');
      els.modeWall.setAttribute('aria-selected', m === 'wall' ? 'true' : 'false');
      els.modeUtil.setAttribute('aria-selected', m === 'util' ? 'true' : 'false');
      els.wallBar.hidden = !(m === 'wall' && is2d);
      els.utilBar.hidden = !(m === 'util' && is2d);
      els.tools2d.hidden = !(is2d && m === 'place');
      var drawing = !!S.drawWall;
      els.btnDrawWall.textContent = drawing ? '그리기 취소' : '선으로 새로 그리기';
      els.btnDrawWall.setAttribute('aria-pressed', drawing ? 'true' : 'false');
      els.btnDrawUndo.disabled = !drawing || !S.drawWall.pts.length;
      els.btnDrawClear.disabled = !drawing || !S.drawWall.pts.length;
      els.btnAddDoor.disabled = drawing;
      els.btnAddPass.disabled = drawing;
      els.freeAngleToggle.setAttribute('aria-checked', S.freeAngle ? 'true' : 'false');
    }
  }
  function setFreeAngle(on) {
    S.freeAngle = !!on;
    store.set(K_FREEANGLE, S.freeAngle ? '1' : '0');
    if (els.freeAngleToggle) els.freeAngleToggle.setAttribute('aria-checked', S.freeAngle ? 'true' : 'false');
    if (S.mode === 'wall') refreshNow();
  }
  function setVertexPos(index, x, y) {
    var room = S.room, poly = floorPoly(room);
    if (index < 0 || index >= poly.length) return false;
    var nx = clamp(Math.round(Number(x)), 0, room.w), ny = clamp(Math.round(Number(y)), 0, room.h);
    if (!isFinite(nx) || !isFinite(ny)) return false;
    var prev = poly[(index - 1 + poly.length) % poly.length], next = poly[(index + 1) % poly.length];
    if (Math.hypot(nx - prev[0], ny - prev[1]) < 100 || Math.hypot(next[0] - nx, next[1] - ny) < 100) {
      toast('꼭짓점이 너무 가까워요');
      refreshNow();
      return false;
    }
    room.vertices[index].x = nx; room.vertices[index].y = ny;
    room.free = true; room.cut = { kind: 'none' }; room.preset = null;
    clampOpenings(room);
    saveRoom(); syncRoomInputs(); renderPresets(); refreshNow();
    return true;
  }
  function insertVertexAt(edgeIdx, t, pt) {
    var room = S.room;
    if (!room.vertices || room.vertices.length < 3) return -1;
    var poly = floorPoly(room);
    if (edgeIdx < 0 || edgeIdx >= poly.length) return -1;
    room.vertices.splice(edgeIdx + 1, 0, { x: Math.round(pt[0] * 10) / 10, y: Math.round(pt[1] * 10) / 10 });
    room.free = true; room.cut = { kind: 'none' }; room.preset = null;
    (room.openings || []).forEach(function (o) {
      if (o.edge > edgeIdx) o.edge += 1;
      else if (o.edge === edgeIdx && o.c > t) { o.edge = edgeIdx + 1; o.c -= t; }
    });
    clampOpenings(room);
    S.wallSel = { kind: 'vertex', index: edgeIdx + 1 };
    saveRoom(); syncRoomInputs(); renderPresets(); refreshNow();
    toast('벽을 꺾었어요 — 새 꼭짓점을 끌어 옮겨 보세요');
    return edgeIdx + 1;
  }
  function deleteVertexAt(index) {
    var room = S.room;
    if (!room.vertices || room.vertices.length <= 3) { toast('최소 3개 꼭짓점은 남아야 해요'); return false; }
    if (index < 0 || index >= room.vertices.length) return false;
    var oldPoly = floorPoly(room);
    room.vertices.splice(index, 1);
    room.free = true; room.cut = { kind: 'none' }; room.preset = null;
    remapOpenings(room, oldPoly);
    clampOpenings(room);
    S.wallSel = null;
    saveRoom(); syncRoomInputs(); renderPresets(); refreshNow();
    toast('꼭짓점을 삭제했어요');
    return true;
  }

  /* ---------- 선으로 새로 그리기 ---------- */
  function setDrawWall(on) {
    if (on) {
      S.drawWall = { pts: [], hover: null };
      S.wallSel = null;
      if (S.view !== '2d') setView('2d');
      toast('점을 눌러 벽을 이어 그리세요');
    } else {
      S.drawWall = null;
    }
    refreshNow();
  }
  function drawWallUndo() {
    if (!S.drawWall || !S.drawWall.pts.length) return;
    S.drawWall.pts.pop();
    refreshNow();
  }
  function drawWallClear() {
    if (!S.drawWall) return;
    S.drawWall.pts = [];
    refreshNow();
  }
  function closeDrawWall() {
    if (!S.drawWall) return false;
    var pts = S.drawWall.pts.slice();
    if (pts.length < 3) { toast('점을 3개 이상 찍어 주세요'); return false; }
    var poly = ensureCW(pts.map(function (p) { return [p.x, p.y]; }));
    if (Math.abs(polySignedArea(poly)) < 150000) { toast('방이 너무 작아요 — 점을 더 넓게 찍어 주세요'); return false; }
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    poly.forEach(function (p) { minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]); maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]); });
    var W = clamp(Math.ceil((maxX - minX) / 100) * 100, 1500, 12000);
    var H = clamp(Math.ceil((maxY - minY) / 100) * 100, 1500, 12000);
    var room = S.room;
    room.vertices = poly.map(function (p) {
      return { x: clamp(Math.round((p[0] - minX) * 10) / 10, 0, W), y: clamp(Math.round((p[1] - minY) * 10) / 10, 0, H) };
    });
    room.w = W; room.h = H;
    room.free = true; room.cut = { kind: 'none' }; room.preset = null;
    room.openings = [];
    S.drawWall = null;
    S.wallSel = null;
    clampOpenings(room);
    saveRoom(); renderPresets(); syncRoomInputs(); refreshNow();
    toast('방이 완성됐어요 — 꼭짓점을 끌어 다듬어 보세요');
    return true;
  }

  /* ---------- 출입문 · 배식구 ---------- */
  function addOpening(kind) {
    var room = S.room, poly = floorPoly(room);
    var n = poly.length;
    var bestI = 0, bestScore = -Infinity;
    for (var i = 0; i < n; i++) {
      var len = edgeLenOf(poly, i);
      var a = poly[i], b = poly[(i + 1) % n];
      var existing = 0;
      (room.openings || []).forEach(function (o) { if (o.edge === i) existing++; });
      var isBottom = Math.abs(a[1] - room.h) < 0.6 && Math.abs(b[1] - room.h) < 0.6;
      var score = len - existing * 5000 + (isBottom ? 1200 : 0);
      if (score > bestScore) { bestScore = score; bestI = i; }
    }
    var lenSel = edgeLenOf(poly, bestI);
    var width = kind === 'pass' ? 1300 : 900;
    width = Math.max(300, Math.min(width, Math.floor(lenSel)));
    var o = {
      id: newId(kind === 'pass' ? 'p' : 'd'),
      kind: kind === 'pass' ? 'pass' : 'door',
      edge: bestI, c: Math.round(lenSel / 2), width: width, hinge: 'left', swing: 'in'
    };
    room.openings.push(o);
    room.preset = null;
    clampOpenings(room);
    S.wallSel = { kind: 'opening', id: o.id };
    S.drawWall = null;
    saveRoom(); syncRoomInputs(); renderPresets(); refreshNow();
    toast((o.kind === 'pass' ? '배식구' : '출입문') + ' 추가 — 끌어서 벽을 따라 옮기세요');
    return o;
  }
  function openingById(id) {
    var found = null;
    (S.room.openings || []).forEach(function (o) { if (o.id === id) found = o; });
    return found;
  }
  function updateOpening(id, field, val) {
    var room = S.room, o = openingById(id);
    if (!o) return false;
    var poly = floorPoly(room), len = edgeLenOf(poly, o.edge);
    if (field === 'width') {
      var w = Number(val);
      if (!isFinite(w)) return false;
      o.width = clamp(Math.round(w), 300, Math.max(300, Math.min(4000, Math.round(len))));
    } else if (field === 'hinge') {
      o.hinge = val === 'right' ? 'right' : 'left';
    } else if (field === 'swing') {
      o.swing = val === 'out' ? 'out' : 'in';
    } else if (field === 'c') {
      var c = Number(val);
      if (!isFinite(c)) return false;
      var half = o.width / 2;
      o.c = Math.round(clamp(c, half, Math.max(half, len - half)));
    } else return false;
    room.preset = null;
    clampOpenings(room);
    saveRoom(); refreshNow();
    return true;
  }
  function deleteOpening(id) {
    var room = S.room;
    var before = room.openings.length;
    room.openings = room.openings.filter(function (o) { return o.id !== id; });
    if (room.openings.length === before) return false;
    S.wallSel = null;
    saveRoom(); syncRoomInputs(); refreshNow();
    toast('개구부를 삭제했어요');
    return true;
  }

  /* ---------- 가스·물·전기 포인트 ---------- */
  function setUtilType(id) {
    S.utilType = utilTypeOf(id).id;
    renderUtilChips();
  }
  function updateUtility(id, field, val) {
    var u = null;
    (S.utilities || []).forEach(function (x) { if (x.id === id) u = x; });
    if (!u) return false;
    if (field === 'type') u.type = utilTypeOf(val).id;
    else if (field === 'x' || field === 'y') {
      var v = Number(val);
      if (!isFinite(v)) return false;
      u[field] = clamp(Math.round(v), 0, field === 'x' ? S.room.w : S.room.h);
    } else return false;
    saveUtilities(); refreshNow();
    return true;
  }
  function deleteUtility(id) {
    var before = S.utilities.length;
    S.utilities = S.utilities.filter(function (u) { return u.id !== id; });
    if (S.utilities.length === before) return false;
    if (S.utilSel === id) S.utilSel = null;
    saveUtilities(); refreshNow();
    toast('포인트를 삭제했어요');
    return true;
  }
  function renderUtilChips() {
    if (!els.utilTypeChips) return;
    els.utilTypeChips.innerHTML = UTIL_TYPES.map(function (t) {
      return '<button class="chip utilChip uk-' + t.kind + '" type="button" data-utype="' + t.id + '" aria-pressed="' + (S.utilType === t.id) + '"><span class="udot" aria-hidden="true"></span>' + t.label + '</button>';
    }).join('');
  }

  function setSnap(on) {
    S.snap = !!on;
    els.snapToggle.setAttribute('aria-checked', S.snap ? 'true' : 'false');
    saveSnap();
  }

  function setView(v) {
    S.view = v === '3d' ? '3d' : '2d';
    var is3 = S.view === '3d';
    els.tab2d.setAttribute('aria-selected', is3 ? 'false' : 'true');
    els.tab3d.setAttribute('aria-selected', is3 ? 'true' : 'false');
    els.wrap2d.hidden = is3;
    els.wrap3d.hidden = !is3;
    els.tools2d.hidden = is3;
    els.tools3d.hidden = !is3;
    try { window.sessionStorage.setItem('ptk.view', S.view); } catch (e) { }
    refreshNow();
  }

  function setZoneView(z) {
    if (z !== 'all' && z !== 'kitchen' && z !== 'hall') z = 'all';
    if (!S.room.divider) z = 'all';
    S.zoneView = z;
    try { window.sessionStorage.setItem('ptk.zone', z); } catch (e) { }
    updateZoneButtons();
    refreshNow();
  }

  function rotateSelected(id) {
    var it = findItem(id || S.sel);
    if (!it) return;
    var W = S.room.w, H = S.room.h;
    var f0 = foot(it);
    var leftFlush = it.x <= 0.5, rightFlush = it.x + f0.w >= W - 0.5;
    var topFlush = it.y <= 0.5, botFlush = it.y + f0.h >= H - 0.5;
    var cx = it.x + f0.w / 2, cy = it.y + f0.h / 2;
    it.rot = (it.rot + 90) % 360;
    var f1 = foot(it);
    var nx = cx - f1.w / 2, ny = cy - f1.h / 2;
    if (leftFlush) nx = 0; else if (rightFlush) nx = W - f1.w;
    if (topFlush) ny = 0; else if (botFlush) ny = H - f1.h;
    it.x = Math.round(nx); it.y = Math.round(ny);
    saveItem(it);
    refreshNow();
  }

  function findFreeSpot(w, h, prefX, prefY) {
    var W = S.room.w, H = S.room.h;
    var poly = floorPoly(S.room), edges = boundarySegs(S.room, poly, false);
    function fits(x, y) {
      if (x < 0 || y < 0 || x + w > W || y + h > H) return false;
      var r = { x: x, y: y, w: w, h: h };
      if (!rectInsideFloor(r, poly, edges)) return false;
      for (var i = 0; i < S.items.length; i++) if (rectsOverlap(r, rectOf(S.items[i]))) return false;
      return true;
    }
    if (prefX != null) {
      var cands = [];
      for (var dy = -1500; dy <= 1500; dy += 100) {
        for (var dx = -1500; dx <= 1500; dx += 100) {
          var xx = Math.round((prefX + dx) / 100) * 100, yy = Math.round((prefY + dy) / 100) * 100;
          cands.push([dx * dx + dy * dy, xx, yy]);
        }
      }
      cands.sort(function (a, b) { return a[0] - b[0]; });
      for (var k = 0; k < cands.length; k++) if (fits(cands[k][1], cands[k][2])) return { x: cands[k][1], y: cands[k][2] };
    }
    for (var y = 0; y + h <= H; y += 100) {
      for (var x = 0; x + w <= W; x += 100) {
        if (fits(x, y)) return { x: x, y: y };
      }
    }
    return { x: Math.max(0, Math.round((W - w) / 2 / 100) * 100), y: Math.max(0, Math.round((H - h) / 2 / 100) * 100) };
  }

  function addCatalogItem(t) {
    var c = defOf(t); if (!c) return null;
    var spot = findFreeSpot(c.w, c.d, Math.round((S.room.w - c.w) / 2 / 100) * 100, Math.round((S.room.h - c.d) / 2 / 100) * 100);
    var cond = (c.newPrice || 0) > 0 ? 'new' : ((c.usedPrice || 0) > 0 ? 'used' : 'new');
    var it = makeItem(t, spot.x, spot.y, 0, cond);
    S.items.push(it);
    saveItem(it); saveIndex();
    S.sel = it.id;
    if (S.view !== '2d') setView('2d'); else refreshNow();
    toast(c.name + ' 추가 — 끌어서 배치하세요');
    try {
      var r = els.stage.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) els.stage.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (e) { }
    return it;
  }

  function addObstacle(kindId, wmm, dmm) {
    var c = defOf(kindId); if (!c) return null;
    var w = clamp(Math.round((Number(wmm) || 500) / 50) * 50, 100, 5000);
    var d = clamp(Math.round((Number(dmm) || 500) / 50) * 50, 100, 5000);
    var spot = findFreeSpot(w, d, Math.round((S.room.w - w) / 2 / 100) * 100, Math.round((S.room.h - d) / 2 / 100) * 100);
    var it = makeItem(kindId, spot.x, spot.y, 0, 'new');
    it.w = w; it.d = d;
    S.items.push(it);
    saveItem(it); saveIndex();
    S.sel = it.id;
    if (S.view !== '2d') setView('2d'); else refreshNow();
    toast(c.name + ' ' + w + '×' + d + 'mm 추가 — 끌어서 자리를 잡으세요');
    return it;
  }

  function copySelected(id) {
    var it = findItem(id || S.sel);
    if (!it) return null;
    var f = foot(it);
    var nx = it.x + 100, ny = it.y + 100;
    var r = { x: nx, y: ny, w: f.w, h: f.h };
    var blocked = nx < 0 || ny < 0 || nx + f.w > S.room.w || ny + f.h > S.room.h;
    if (!blocked) {
      for (var i = 0; i < S.items.length; i++) if (rectsOverlap(r, rectOf(S.items[i]))) { blocked = true; break; }
    }
    if (blocked) {
      var spot = findFreeSpot(f.w, f.h, it.x, it.y);
      nx = spot.x; ny = spot.y;
    }
    var n = JSON.parse(JSON.stringify(it));
    n.id = newId();
    n.x = nx; n.y = ny;
    S.items.push(n);
    saveItem(n); saveIndex();
    S.sel = n.id;
    refreshNow();
    toast(infoOf(it).name + ' 복사됨');
    return n;
  }

  function deleteSelected(id) {
    var it = findItem(id || S.sel);
    if (!it) return false;
    var name = infoOf(it).name;
    S.items = S.items.filter(function (o) { return o.id !== it.id; });
    store.remove(K_ITEM + it.id);
    storedIds = storedIds.filter(function (x) { return x !== it.id; });
    saveIndex();
    if (S.sel === it.id) S.sel = null;
    refreshNow();
    toast(name + ' 삭제됨');
    return true;
  }

  function setCond(id, cond) {
    var it = findItem(id || S.sel);
    if (!it) return;
    var nc = cond === 'used' ? 'used' : 'new';
    if (it.cond === nc) return;
    it.cond = nc;
    saveItem(it);
    refreshNow();
    toast(infoOf(it).name + ' → ' + (nc === 'used' ? '중고 단가' : '신품 단가'));
  }

  function setAllCond(cond) {
    var nc = cond === 'used' ? 'used' : 'new';
    var changed = 0;
    S.items.forEach(function (it) {
      var inf = infoOf(it);
      if (inf && inf.zone === 'obstacle') return;
      if (it.cond !== nc) { it.cond = nc; saveItem(it); changed++; }
    });
    refreshNow();
    toast(nc === 'used' ? '전체 중고로 맞췄어요' : '전체 신품으로 맞췄어요');
    return changed;
  }

  function setRoomSize(w, h) {
    w = clamp(Math.round((Number(w) || S.room.w) / 100) * 100, 1500, 12000);
    h = clamp(Math.round((Number(h) || S.room.h) / 100) * 100, 1500, 12000);
    var room = S.room;
    if (w === room.w && h === room.h) { syncRoomInputs(); return; }
    var oldPoly = floorPoly(room), oldW = room.w, oldH = room.h;
    room.w = w; room.h = h; room.preset = null;
    if (room.free && room.vertices && room.vertices.length === oldPoly.length) {
      // 자유 다각형: 비율 유지 확대·축소, 개구부 위치도 변 비율에 맞춰 이동
      var sx = w / oldW, sy = h / oldH;
      room.vertices.forEach(function (v) {
        v.x = clamp(Math.round(v.x * sx / 10) * 10, 0, w);
        v.y = clamp(Math.round(v.y * sy / 10) * 10, 0, h);
      });
      var newPoly = floorPoly(room);
      (room.openings || []).forEach(function (o) {
        var ol = edgeLenOf(oldPoly, o.edge), nl = edgeLenOf(newPoly, o.edge);
        if (ol > 0.01) o.c = o.c * nl / ol;
      });
      clampOpenings(room);
    } else {
      room.free = false;
      sanitizeCut(room);
      room.vertices = ensureCW(rectCutPoly(w, h, room.cut)).map(function (p) { return { x: p[0], y: p[1] }; });
      remapOpenings(room, oldPoly);
      clampOpenings(room);
    }
    saveRoom();
    renderPresets();
    syncRoomInputs();
    refreshNow();
  }

  function applyPresetAndSave(preset) {
    applyPresetInMemory(preset);
    S.zoneView = 'all';
    try { window.sessionStorage.setItem('ptk.zone', 'all'); } catch (e) { }
    persistAll();
    renderPresets();
    syncRoomInputs();
    refreshNow();
  }

  function clearAllItems() {
    S.items.forEach(function (it) { store.remove(K_ITEM + it.id); });
    S.items = [];
    S.sel = null;
    storedIds = [];
    saveIndex();
    refreshNow();
    toast('배치를 모두 비웠어요');
  }

  function setCutKind(kind) {
    var room = S.room, c = room.cut || {};
    var oldPoly = floorPoly(room);
    if (kind === 'none') room.cut = { kind: 'none' };
    else if (kind === 'corner') room.cut = { kind: 'corner', corner: (c.kind === 'corner' ? c.corner : 'br'), w: (c.kind === 'corner' ? c.w : 1500), h: (c.kind === 'corner' ? c.h : 1200) };
    else room.cut = { kind: 'notch', edge: (c.kind === 'notch' ? c.edge : 'top'), a: (c.kind === 'notch' ? c.a : 1000), b: (c.kind === 'notch' ? c.b : 2500), depth: (c.kind === 'notch' ? c.depth : 1200) };
    room.preset = null;
    room.free = false;
    sanitizeCut(room);
    room.vertices = ensureCW(rectCutPoly(room.w, room.h, room.cut)).map(function (p) { return { x: p[0], y: p[1] }; });
    remapOpenings(room, oldPoly);
    clampOpenings(room);
    saveRoom();
    renderShapeSheet(); renderPresets(); syncRoomInputs(); refreshNow();
  }
  function updateCutField(field, val) {
    var room = S.room, c = room.cut; if (!c || c.kind === 'none') return;
    var v = Number(val); if (!isFinite(v)) { renderShapeSheet(); return; }
    var oldPoly = floorPoly(room);
    c[field] = v;
    sanitizeCut(room);
    room.preset = null;
    room.free = false;
    room.vertices = ensureCW(rectCutPoly(room.w, room.h, room.cut)).map(function (p) { return { x: p[0], y: p[1] }; });
    remapOpenings(room, oldPoly);
    clampOpenings(room);
    saveRoom();
    renderShapeSheet(); renderPresets(); syncRoomInputs(); refreshNow();
  }

  function applyItemField(it, f, raw) {
    var inf = infoOf(it); if (!inf) return;
    if (f === 'x' || f === 'y') {
      var v = Math.round(Number(raw));
      if (!isFinite(v)) { updateSelPanel(); return; }
      it[f] = v;
    } else if (f === 'w' || f === 'd') {
      it[f] = clamp(Math.round(Number(raw) || 0), 100, 6000);
    } else if (f === 'h') {
      it.h = clamp(Math.round(Number(raw) || 0), 50, 3000);
    } else if (f === 'name') {
      var s = String(raw || '').trim().slice(0, 30);
      if (s && s !== inf.c.name) it.name = s; else delete it.name;
    } else if (f === 'seats') {
      it.seats = clamp(Math.round(Number(raw) || 0), 0, 30);
    } else if (f === 'newPrice' || f === 'usedPrice') {
      it[f] = Math.max(0, Math.round(Number(raw) || 0));
    }
    saveItem(it);
    refreshNow();
    var label = { name: '이름', w: '가로', d: '세로', h: '높이', x: 'X', y: 'Y', seats: '좌석 수', newPrice: '신품 단가', usedPrice: '중고 단가' }[f] || f;
    toast(label + ' 수정 반영');
  }

  function submitCustom() {
    var name = String(els.cfName.value || '').trim().slice(0, 30);
    var z = S.cf.zone === 'hall' ? 'hall' : 'kitchen';
    var cats = z === 'hall' ? ['seating', 'hallop'] : ['heat', 'cold', 'wash'];
    var cat = cats.indexOf(S.cf.cat) >= 0 ? S.cf.cat : cats[0];
    if (!name) name = '제작 설비 ' + (customOrder.length + 1);
    function numOr(el, d, lo, hi) { var v = Number(el.value); if (!isFinite(v) || el.value === '') v = d; return clamp(Math.round(v), lo, hi); }
    var w = numOr(els.cfW, 1000, 100, 6000);
    var d = numOr(els.cfD, 600, 100, 6000);
    var h = numOr(els.cfH, 850, 50, 3000);
    var nw = Math.max(0, Math.round(Number(els.cfNew.value) || 0));
    var us = Math.max(0, Math.round(Number(els.cfUsed.value) || 0));
    var seats = z === 'hall' ? numOr(els.cfSeats, 0, 0, 30) : 0;
    var def = { id: newId('c'), name: name, short: name, cat: cat, zone: z, seats: seats, w: w, d: d, h: h, newPrice: nw, usedPrice: us, power: '제작 설비 · 직접 입력' };
    saveCustomDef(def);
    renderCatalog();
    closeCustomSheet();
    addCatalogItem(def.id);
    els.cfName.value = ''; els.cfNew.value = 0; els.cfUsed.value = 0; els.cfSeats.value = 0;
    toast('제작 설비 「' + name + '」 저장·배치 완료');
    return def;
  }

  function showSummarySheet(text) {
    els.summaryText.value = text;
    els.summaryBackdrop.hidden = false;
  }
  function closeSummarySheet() {
    els.summaryBackdrop.hidden = true;
  }
  /* 클립보드 API 없이도 동작하도록 execCommand 복사 → 막히면 선택 요약 시트 */
  function legacyCopy(text) {
    var ok = false;
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0'; ta.style.opacity = '0';
      document.body.appendChild(ta);
      try { ta.focus(); } catch (e0) { }
      ta.select();
      if (ta.setSelectionRange) ta.setSelectionRange(0, ta.value.length);
      try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      document.body.removeChild(ta);
    } catch (e3) { ok = false; }
    if (ok) toast('견적 요약을 복사했어요');
    else showSummarySheet(text);
    return ok;
  }
  function copySummary() {
    var text = buildSummary();
    legacyCopy(text);
    return text;
  }

  // ------------------------------------------------------------------
  // 저장함 (매장별 도면 A안 / B안) — ptk.saved.index · ptk.saved.<id>
  // ------------------------------------------------------------------
  function currentSnapshot() {
    return {
      room: JSON.parse(JSON.stringify(S.room)),
      items: S.items.map(function (it) { return JSON.parse(JSON.stringify(it)); }),
      utilities: JSON.parse(JSON.stringify(S.utilities || []))
    };
  }
  function planStatsOf(room, items) {
    var keepRoom = S.room, keepItems = S.items;
    S.room = room; S.items = items;
    var st = zoneStats(), es = energyStats(), q = quoteData();
    var poly = floorPoly(room);
    var mm2 = polyArea(poly);
    S.room = keepRoom; S.items = keepItems;
    return {
      m2: Math.round(mm2 / 100000) / 10,
      pyeong: Math.round(mm2 / 1000000 / 3.3058 * 10) / 10,
      seats: st.seats, tables: st.tables, total: q.now, kw: es.kw
    };
  }
  function saveCurrentPlan(name) {
    name = String(name || '').trim().slice(0, 40);
    if (!name) return null;
    var snap = currentSnapshot();
    var existing = null;
    savedOrder.forEach(function (id) { if (savedMap[id] && savedMap[id].name === name) existing = id; });
    var id = existing || newId('s');
    var now = new Date();
    var rec = {
      id: id, name: name, savedAt: now.toISOString(),
      savedAtText: now.getFullYear() + '.' + (now.getMonth() + 1) + '.' + now.getDate(),
      room: snap.room, items: snap.items, utilities: snap.utilities,
      stats: planStatsOf(snap.room, snap.items)
    };
    savedMap[id] = rec;
    if (!existing) savedOrder.unshift(id);
    store.set(K_SAVED + id, JSON.stringify(rec));
    store.set(K_SAVED_INDEX, JSON.stringify(savedOrder));
    S.activeSaveId = id; S.activeSaveName = name;
    updateShelfBtn();
    renderShelfList();
    toast('「' + name + '」 ' + (existing ? '덮어썼어요' : '저장함에 저장됨'));
    return rec;
  }
  function loadSavedPlan(id) {
    var rec = savedMap[id];
    if (!rec) return false;
    var room = normalizeRoom(JSON.parse(JSON.stringify(rec.room)));
    var items = [];
    (rec.items || []).forEach(function (it) {
      if (!it || !defOf(it.t)) return;
      items.push(normalizeItem(it, it.id || newId()));
    });
    var keep = {};
    items.forEach(function (it) { keep[it.id] = true; });
    storedIds.forEach(function (sid) { if (!keep[sid]) store.remove(K_ITEM + sid); });
    S.room = room;
    S.items = items;
    storedIds = [];
    persistAll();
    S.utilities = [];
    (rec.utilities || []).forEach(function (u) {
      if (!u) return;
      var x = Number(u.x), y = Number(u.y);
      if (isFinite(x) && isFinite(y)) S.utilities.push({ id: u.id || newId('u'), type: utilTypeOf(u.type).id, x: x, y: y });
    });
    saveUtilities();
    S.sel = null; S.wallSel = null; S.utilSel = null; S.drawWall = null;
    S.activeSaveId = id; S.activeSaveName = rec.name;
    renderPresets(); syncRoomInputs(); updateShelfBtn();
    refreshNow();
    toast('「' + rec.name + '」 불러왔어요');
    return true;
  }
  function renameSavedPlan(id, name) {
    var rec = savedMap[id]; if (!rec) return false;
    name = String(name || '').trim().slice(0, 40);
    if (!name) return false;
    rec.name = name;
    store.set(K_SAVED + id, JSON.stringify(rec));
    if (S.activeSaveId === id) S.activeSaveName = name;
    renderShelfList();
    toast('이름을 「' + name + '」로 바꿨어요');
    return true;
  }
  function deleteSavedPlan(id) {
    if (!savedMap[id]) return false;
    delete savedMap[id];
    savedOrder = savedOrder.filter(function (x) { return x !== id; });
    store.remove(K_SAVED + id);
    store.set(K_SAVED_INDEX, JSON.stringify(savedOrder));
    if (S.activeSaveId === id) { S.activeSaveId = null; S.activeSaveName = null; }
    if (S.shelfEditId === id) S.shelfEditId = null;
    updateShelfBtn(); renderShelfList();
    toast('저장한 도면을 삭제했어요');
    return true;
  }
  function updateShelfBtn() {
    if (els.btnShelf) els.btnShelf.textContent = '저장함' + (savedOrder.length ? ' (' + savedOrder.length + ')' : '');
  }
  function renderShelfList() {
    if (!els.shelfList) return;
    var html = '';
    if (!savedOrder.length) html = '<li class="shelfEmpty">저장된 도면이 없어요. 위에 매장 이름(예: 경희대점 A안)을 넣고 「현재 도면 저장」을 눌러 보세요.</li>';
    savedOrder.forEach(function (id) {
      var r = savedMap[id]; if (!r) return;
      var st = r.stats || {};
      if (S.shelfEditId === id) {
        html += '<li class="shelfRow" data-sid="' + id + '">' +
          '<div class="sEdit"><input type="text" data-shelf-rename-input value="' + escapeHtml(r.name) + '" maxlength="40" aria-label="저장 이름 변경">' +
          '<button class="btn small key" type="button" data-shelf-act="renameOk">확인</button>' +
          '<button class="btn small" type="button" data-shelf-act="renameCancel">취소</button></div></li>';
        return;
      }
      var meta = (r.savedAtText || '') +
        (st.pyeong != null ? ' · 약 ' + st.pyeong + '평' : '') +
        (st.seats != null ? ' · ' + st.seats + '석' : '') +
        (st.total != null ? ' · ' + fmtWon(st.total) : '') +
        (st.kw != null ? ' · ' + Number(st.kw).toFixed(1) + 'kW' : '') +
        ' · 개구부 ' + ((r.room && r.room.openings) ? r.room.openings.length : 0) +
        ' · 유틸 ' + ((r.utilities || []).length);
      html += '<li class="shelfRow" data-sid="' + id + '">' +
        '<div class="sInfo"><span class="sName">' + escapeHtml(r.name) + (S.activeSaveId === id ? '<span class="sActive">현재</span>' : '') + '</span>' +
        '<span class="sMeta">' + escapeHtml(meta) + '</span></div>' +
        '<div class="sBtns">' +
        '<button class="btn small key" type="button" data-shelf-act="load">불러오기</button>' +
        '<button class="btn small" type="button" data-shelf-act="rename">이름 변경</button>' +
        '<button class="btn small" type="button" data-shelf-act="delete" style="color:var(--red)">삭제</button>' +
        '</div></li>';
    });
    els.shelfList.innerHTML = html;
  }
  function openShelfSheet() {
    els.shelfName.value = S.activeSaveName || '';
    S.shelfEditId = null;
    renderShelfList();
    els.shelfBackdrop.hidden = false;
    try { els.shelfName.focus(); } catch (e) { }
  }
  function closeShelfSheet() {
    els.shelfBackdrop.hidden = true;
    S.shelfEditId = null;
  }

  // ------------------------------------------------------------------
  // 도면·견적 PNG 리포트 (오프스크린 Canvas → <a download>)
  // ------------------------------------------------------------------
  var REPORT_THEME = {
    ground: '#F6F7F9', card: '#FFFFFF', fill: '#F3F4F6', fill2: '#E9EBEF', text: '#111214',
    quiet: '#6B7078', faint: '#9AA0A8', key: '#000000', onKey: '#FFFFFF', line: '#D9DCE1',
    red: '#B3261E', redBg: '#FBE9E7', amber: '#8A5200', amberBg: '#FBF0D9', green: '#146B3A', greenBg: '#E4F2E9',
    cat: { heat: '#C2452A', cold: '#2B63C0', wash: '#147A62', seating: '#A96A12', hallop: '#5B4BC4', obs: '#4B5563' }, dark: false
  };
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function reportRR(ctx, x, y, w, h, r) {
    var rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y); ctx.arcTo(x + w, y, x + w, y + rr, rr);
    ctx.lineTo(x + w, y + h - rr); ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
    ctx.lineTo(x + rr, y + h); ctx.arcTo(x, y + h, x, y + h - rr, rr);
    ctx.lineTo(x, y + rr); ctx.arcTo(x, y, x + rr, y, rr);
    ctx.closePath();
  }
  function buildReportCanvas() {
    var room = S.room, q = quoteData(), st = q.zones, es = energyStats();
    var A = S.analysis || analyze(room, S.items);
    var poly = floorPoly(room);
    var mm2 = polyArea(poly), m2 = mm2 / 1000000, pyeong = m2 / 3.3058;
    var scale = 2, LW = 1200, pad = 40;
    var planW = LW - pad * 2;
    var planH = Math.round(clamp(planW * room.h / Math.max(1, room.w) + 60, 380, 720));

    var rows = [];
    ['kitchen', 'hall'].forEach(function (zone) {
      var gs = q.groups.filter(function (g) { return g.zone === zone; });
      if (!gs.length) return;
      rows.push({ kind: 'head', text: zone === 'hall' ? '홀' : '주방' });
      gs.forEach(function (g) {
        var qty = g.nNew + g.nUsed;
        var cond = (g.nNew && g.nUsed) ? ('신품 ' + g.nNew + '·중고 ' + g.nUsed) : (g.nUsed ? '중고' : '신품');
        rows.push({ kind: 'row', name: g.name, qty: qty + '개', cond: cond, amt: fmtWon(g.sub), used: g.nUsed > 0 && g.nNew === 0 });
      });
      var zs = st[zone];
      rows.push({ kind: 'sub', text: (zone === 'hall' ? '홀' : '주방') + ' 소계 · ' + zs.count + '개', amt: fmtWon(zs.now) });
    });
    if (!rows.length) rows.push({ kind: 'empty', text: '배치된 기물 없음' });

    var headerH = 118;
    var summaryH = 150;
    var quoteHeadH = 56;
    var rowH = 36, headRowH = 40, subRowH = 42;
    var rowsH = rows.reduce(function (a, r) { return a + (r.kind === 'row' ? rowH : (r.kind === 'head' ? headRowH : subRowH)); }, 0);
    var totalsH = 132;
    var footerH = 96;
    var gap = 22;
    var planY = pad + headerH;
    var sumY = planY + planH + gap;
    var quoteY = sumY + summaryH + gap;
    var tableTop = quoteY + quoteHeadH;
    var totalsY = tableTop + rowsH + 8;
    var totalH = Math.ceil(totalsY + totalsH + footerH + pad);
    // 매우 긴 견적표에서도 모바일 캔버스 면적 한도(약 1,677만 px)를 넘지 않게 배율 조정
    if (totalH * scale > 6800) scale = 1.5;
    if (totalH * scale > 6800) scale = 1;

    var cv = document.createElement('canvas');
    cv.width = LW * scale;
    cv.height = totalH * scale;
    var ctx = cv.getContext('2d');
    if (!ctx) return null;
    ctx.scale(scale, scale);
    var C = REPORT_THEME;
    var FONT = 'Pretendard, system-ui, sans-serif';
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, LW, totalH);

    // ---- 헤더
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    ctx.fillStyle = C.text; ctx.font = '800 30px ' + FONT;
    ctx.fillText('피크테이블 주방·홀 통합 도면 · 견적 리포트', pad, pad + 32);
    var pName = null;
    PRESETS.forEach(function (p) { if (p.id === room.preset) pName = p.name; });
    var subTxt = (S.activeSaveName ? S.activeSaveName + ' · ' : '') + (pName || (room.free ? '자유 다각형 도면' : '사용자 지정 도면'));
    ctx.fillStyle = C.quiet; ctx.font = '600 15px ' + FONT;
    ctx.fillText(subTxt, pad, pad + 62);
    var now = new Date();
    var dateTxt = now.getFullYear() + '.' + pad2(now.getMonth() + 1) + '.' + pad2(now.getDate()) + ' ' + pad2(now.getHours()) + ':' + pad2(now.getMinutes());
    ctx.textAlign = 'right'; ctx.font = '600 14px ' + FONT; ctx.fillStyle = C.quiet;
    ctx.fillText(dateTxt, LW - pad, pad + 30);
    ctx.font = '800 16px ' + FONT; ctx.fillStyle = C.text;
    ctx.fillText('현재 구성 합계 ' + fmtWon(q.now), LW - pad, pad + 58);
    ctx.textAlign = 'left';

    // ---- 2D 도면 (오프스크린 렌더)
    ctx.save();
    reportRR(ctx, pad, planY, planW, planH, 18);
    ctx.fillStyle = C.ground; ctx.fill();
    ctx.clip();
    var oldTheme = theme;
    var oldPlan = { scale: plan.scale, ox: plan.ox, oy: plan.oy, vx: plan.vx, vy: plan.vy, cw: plan.cw, ch: plan.ch };
    theme = REPORT_THEME;
    ctx.save();
    ctx.translate(pad, planY);
    drawPlanCore(ctx, planW, planH, { report: true });
    ctx.restore();
    theme = oldTheme;
    plan.scale = oldPlan.scale; plan.ox = oldPlan.ox; plan.oy = oldPlan.oy; plan.vx = oldPlan.vx; plan.vy = oldPlan.vy; plan.cw = oldPlan.cw; plan.ch = oldPlan.ch;
    ctx.restore();
    ctx.save();
    reportRR(ctx, pad, planY, planW, planH, 18);
    ctx.strokeStyle = '#E1E4EA'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();

    // ---- 요약 박스 (평수 · 좌석 · 통로 · 전력 · 가스 · 후드 · 개구부)
    var kr = A.routes.kitchen, hr = A.routes.hall;
    var routeTxt = (kr ? '주방 ' + (kr.width > 0 ? kr.width + 'mm' : '없음') : '') + (hr ? ' · 홀 ' + (hr.width > 0 ? hr.width + 'mm' : '없음') : '');
    var doorN = (room.openings || []).filter(function (o) { return o.kind !== 'pass'; }).length;
    var passN = (room.openings || []).filter(function (o) { return o.kind === 'pass'; }).length;
    var gt = Object.keys(es.gasTypes).map(function (k) { return k + ' ' + es.gasTypes[k]; }).join(' · ');
    var boxes = [
      { label: '실사용 면적', value: '약 ' + pyeong.toFixed(1) + '평 (' + m2.toFixed(1) + '㎡)', sub: poly.length + '각형 외곽' },
      { label: '좌석', value: st.seats + '석', sub: '테이블 ' + st.tables + '개' },
      { label: '통로 폭', value: routeTxt || '—', sub: '최소 주방 750 · 홀 800mm' },
      { label: '배치', value: '주방 ' + st.kitchen.count + ' · 홀 ' + st.hall.count + '개', sub: (st.obstacle ? '기둥·죽는 공간 ' + st.obstacle + '개 ' : '') + '개구부 문 ' + doorN + ' · 배식구 ' + passN },
      { label: '총 소비전력', value: es.kw.toFixed(1) + ' kW', sub: es.overLimit ? '승압 확인 필요 (기본 ' + es.limit + 'kW 초과)' : '기본 ' + es.limit + 'kW 이내', bad: es.overLimit },
      { label: '가스 열기구 · 필요 후드', value: '가스 ' + es.gasN + '대 · 후드 ' + fmtNum(es.hoodLen) + 'mm', sub: (gt || '가스 설비 없음') + (es.gasMixed ? ' · 혼재 확인' : '') }
    ];
    var bCols = 3, bGap = 10;
    var bW = (planW - bGap * (bCols - 1)) / bCols, bH = 66;
    boxes.forEach(function (b, bi) {
      var bx = pad + (bi % bCols) * (bW + bGap);
      var by = sumY + Math.floor(bi / bCols) * (bH + 8);
      ctx.save();
      reportRR(ctx, bx, by, bW, bH, 12);
      ctx.fillStyle = b.bad ? '#FBE9E7' : '#F3F4F6'; ctx.fill();
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = b.bad ? C.red : C.quiet; ctx.font = '700 12px ' + FONT;
      ctx.fillText(b.label, bx + 14, by + 21);
      ctx.fillStyle = b.bad ? C.red : C.text; ctx.font = '800 17px ' + FONT;
      ctx.fillText(b.value, bx + 14, by + 43);
      ctx.fillStyle = b.bad ? C.red : C.quiet; ctx.font = '600 11px ' + FONT;
      ctx.fillText(b.sub, bx + 14, by + 59);
      if (b.bad) {
        ctx.fillStyle = C.red; ctx.font = '800 11px ' + FONT; ctx.textAlign = 'right';
        ctx.fillText('승압 확인 필요', bx + bW - 12, by + 21);
      }
      ctx.restore();
    });

    // ---- 견적표
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = C.text; ctx.font = '800 20px ' + FONT;
    ctx.fillText('품목별 견적', pad, quoteY + 26);
    ctx.textAlign = 'right'; ctx.fillStyle = C.quiet; ctx.font = '600 13px ' + FONT;
    ctx.fillText('VAT 별도 · 신품/중고 선택 반영', LW - pad, quoteY + 25);
    ctx.textAlign = 'left';
    var colName = pad + 16, colQty = pad + 690, colCond = pad + 790, colAmt = LW - pad - 16;
    // table header
    ctx.save();
    reportRR(ctx, pad, tableTop, planW, 34, 10);
    ctx.fillStyle = '#111214'; ctx.fill();
    ctx.fillStyle = '#FFFFFF'; ctx.font = '700 12.5px ' + FONT;
    ctx.fillText('품목', colName, tableTop + 22);
    ctx.fillText('수량', colQty, tableTop + 22);
    ctx.fillText('신품/중고', colCond, tableTop + 22);
    ctx.textAlign = 'right'; ctx.fillText('금액', colAmt, tableTop + 22);
    ctx.restore();
    var ry = tableTop + 34;
    rows.forEach(function (r) {
      if (r.kind === 'head') {
        ctx.fillStyle = '#E9EBEF'; ctx.fillRect(pad, ry + 4, planW, headRowH - 4);
        ctx.fillStyle = C.text; ctx.font = '800 13.5px ' + FONT; ctx.textAlign = 'left';
        ctx.fillText(r.text, colName, ry + 28);
        ry += headRowH;
      } else if (r.kind === 'sub') {
        ctx.fillStyle = '#F6F7F9'; ctx.fillRect(pad, ry, planW, subRowH);
        ctx.fillStyle = C.text; ctx.font = '800 13.5px ' + FONT; ctx.textAlign = 'left';
        ctx.fillText(r.text, colName, ry + 27);
        ctx.textAlign = 'right'; ctx.fillText(r.amt, colAmt, ry + 27);
        ry += subRowH;
      } else if (r.kind === 'empty') {
        ctx.fillStyle = C.quiet; ctx.font = '600 13px ' + FONT; ctx.textAlign = 'left';
        ctx.fillText(r.text, colName, ry + 24);
        ry += rowH;
      } else {
        ctx.fillStyle = C.text; ctx.font = '600 13px ' + FONT; ctx.textAlign = 'left';
        ctx.fillText(r.name, colName, ry + 24);
        ctx.fillStyle = C.quiet; ctx.font = '600 12.5px ' + FONT;
        ctx.fillText(r.qty, colQty, ry + 24);
        ctx.fillStyle = r.used ? C.amber : C.quiet;
        ctx.fillText(r.cond, colCond, ry + 24);
        ctx.fillStyle = C.text; ctx.font = '700 13px ' + FONT; ctx.textAlign = 'right';
        ctx.fillText(r.amt, colAmt, ry + 24);
        ctx.strokeStyle = '#EDEFF2'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(pad + 8, ry + rowH); ctx.lineTo(LW - pad - 8, ry + rowH); ctx.stroke();
        ry += rowH;
      }
    });

    // ---- 합계
    ctx.save();
    reportRR(ctx, pad, totalsY, planW, totalsH - 8, 14);
    ctx.fillStyle = '#F6F7F9'; ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = C.quiet; ctx.font = '700 13px ' + FONT;
    ctx.fillText('전체 합계 (현재 구성)', pad + 18, totalsY + 34);
    ctx.fillStyle = C.text; ctx.font = '800 30px ' + FONT;
    ctx.fillText(fmtWon(q.now), pad + 18, totalsY + 72);
    ctx.font = '600 12.5px ' + FONT; ctx.fillStyle = C.quiet;
    ctx.fillText('신품 전체 기준 ' + fmtWon(q.totalNew) + ' · 중고 전체 기준 ' + fmtWon(q.totalUsed) + ' · 신품 대비 절감 ' + fmtWon(q.savings), pad + 18, totalsY + 98);
    ctx.textAlign = 'right'; ctx.font = '700 13px ' + FONT; ctx.fillStyle = C.text;
    ctx.fillText('주방 ' + fmtWon(st.kitchen.now) + '  ·  홀 ' + fmtWon(st.hall.now), LW - pad - 18, totalsY + 42);
    ctx.fillStyle = C.quiet; ctx.font = '600 12px ' + FONT;
    ctx.fillText('좌석 ' + st.seats + '석 · 테이블 ' + st.tables + '개', LW - pad - 18, totalsY + 66);
    if (es.overLimit) { ctx.fillStyle = C.red; ctx.font = '800 12px ' + FONT; ctx.fillText('전력 ' + es.kw.toFixed(1) + 'kW — 승압 확인 필요', LW - pad - 18, totalsY + 90); }
    ctx.restore();

    // ---- 푸터 (유틸리티 요약 + 안내)
    var fy = totalsY + totalsH + 8;
    ctx.textAlign = 'left'; ctx.fillStyle = C.text; ctx.font = '700 12.5px ' + FONT;
    var utilTxt = S.utilities.length ? UTIL_TYPES.map(function (t) {
      var n = 0; S.utilities.forEach(function (u) { if (u.type === t.id) n++; });
      return n ? t.label + ' ' + n : null;
    }).filter(Boolean).join(' · ') : '배치 없음';
    ctx.fillText('가스·물·전기 포인트: ' + utilTxt, pad, fy + 18);
    ctx.fillStyle = C.quiet; ctx.font = '600 11.5px ' + FONT;
    ctx.fillText('※ 신품 단가: 한미에프앤씨 구의점 견적 반영 항목 포함 · VAT 별도 · 설치·운반 250,000원 · 국산 수전 60,000원 별도 옵션', pad, fy + 38);
    ctx.fillText('피크테이블 · 순삭곱창 주방·홀 통합 도면 도구', pad, fy + 56);

    return { canvas: cv, width: cv.width, height: cv.height };
  }
  function buildReportPng() {
    var r = buildReportCanvas();
    if (!r) return null;
    var dataUrl = r.canvas.toDataURL('image/png');
    var nm = (S.activeSaveName || '피크테이블').replace(/[\\/:*?"<>|\s]+/g, '_');
    var d = new Date();
    var filename = nm + '_도면견적_' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '.png';
    return { dataUrl: dataUrl, width: r.width, height: r.height, filename: filename };
  }
  function saveReportPng() {
    try {
      var out = buildReportPng();
      if (!out) { toast('PNG를 만들지 못했어요'); return null; }
      var a = document.createElement('a');
      a.href = out.dataUrl;
      a.download = out.filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      try { a.click(); } catch (e0) { }
      setTimeout(function () { try { document.body.removeChild(a); } catch (e1) { } }, 1500);
      toast('도면·견적 PNG 저장 — ' + out.width + '×' + out.height + 'px');
      return out;
    } catch (e) {
      toast('PNG 저장에 실패했어요');
      return null;
    }
  }

  // ------------------------------------------------------------------
  // 3D 조작
  // ------------------------------------------------------------------
  var ptr3 = new Map();
  var orbitStart = null;
  var pinchStart = null;

  function on3Down(e) {
    try { els.view3d.setPointerCapture(e.pointerId); } catch (err) { }
    ptr3.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptr3.size === 1) orbitStart = { x: e.clientX, y: e.clientY, yaw: cam3.yaw, pitch: cam3.pitch };
    if (ptr3.size === 2) {
      var arr = [];
      ptr3.forEach(function (v) { arr.push(v); });
      pinchStart = { dist: Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y) || 1, zoom: cam3.zoom };
      orbitStart = null;
    }
    e.preventDefault();
  }
  function on3Move(e) {
    if (!ptr3.has(e.pointerId)) return;
    ptr3.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptr3.size === 1 && orbitStart) {
      cam3.yaw = orbitStart.yaw - (e.clientX - orbitStart.x) * 0.008;
      cam3.pitch = clamp(orbitStart.pitch + (e.clientY - orbitStart.y) * 0.006, 0.18, 1.32);
      draw3D();
    } else if (ptr3.size === 2 && pinchStart) {
      var arr = [];
      ptr3.forEach(function (v) { arr.push(v); });
      var d = Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y) || 1;
      cam3.zoom = clamp(pinchStart.zoom * d / pinchStart.dist, 0.55, 2.6);
      els.zoom3d.value = Math.round(cam3.zoom * 100);
      draw3D();
    }
    e.preventDefault();
  }
  function on3Up(e) {
    ptr3.delete(e.pointerId);
    if (ptr3.size < 2) pinchStart = null;
    if (ptr3.size === 0) orbitStart = null;
    else if (ptr3.size === 1) {
      var only = null; ptr3.forEach(function (v) { only = v; });
      orbitStart = { x: only.x, y: only.y, yaw: cam3.yaw, pitch: cam3.pitch };
    }
  }
  function on3Wheel(e) {
    e.preventDefault();
    cam3.zoom = clamp(cam3.zoom * Math.exp(-e.deltaY * 0.0012), 0.55, 2.6);
    els.zoom3d.value = Math.round(cam3.zoom * 100);
    draw3D();
  }
  function resetCam3() {
    cam3.yaw = CAM3_DEFAULT.yaw; cam3.pitch = CAM3_DEFAULT.pitch; cam3.zoom = CAM3_DEFAULT.zoom;
    els.zoom3d.value = 100;
    draw3D();
  }

  // ------------------------------------------------------------------
  // 이벤트 연결
  // ------------------------------------------------------------------
  function bindEvents() {
    els.planCanvas.addEventListener('pointerdown', onPlanDown);
    els.planCanvas.addEventListener('pointermove', onPlanMove);
    els.planCanvas.addEventListener('pointerup', onPlanUp);
    els.planCanvas.addEventListener('pointercancel', onPlanUp);

    els.tab2d.addEventListener('click', function () { setView('2d'); });
    els.tab3d.addEventListener('click', function () { setView('3d'); });
    els.snapToggle.addEventListener('click', function () { setSnap(!S.snap); });
    els.zoneAll.addEventListener('click', function () { setZoneView('all'); });
    els.zoneKitchen.addEventListener('click', function () { setZoneView('kitchen'); });
    els.zoneHall.addEventListener('click', function () { setZoneView('hall'); });

    // ---- 작업 모드 탭 · 벽/문 도구줄 · 유틸리티 도구줄
    els.modePlace.addEventListener('click', function () { setMode('place'); });
    els.modeWall.addEventListener('click', function () { setMode('wall'); });
    els.modeUtil.addEventListener('click', function () { setMode('util'); });
    els.btnDrawWall.addEventListener('click', function () { setDrawWall(!S.drawWall); });
    els.btnDrawUndo.addEventListener('click', drawWallUndo);
    els.btnDrawClear.addEventListener('click', drawWallClear);
    els.freeAngleToggle.addEventListener('click', function () { setFreeAngle(!S.freeAngle); });
    els.btnAddDoor.addEventListener('click', function () { addOpening('door'); });
    els.btnAddPass.addEventListener('click', function () { addOpening('pass'); });
    els.utilTypeChips.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-utype]') : null;
      if (!btn) return;
      setUtilType(btn.getAttribute('data-utype'));
    });
    els.btnSavePng.addEventListener('click', function () { saveReportPng(); });

    // ---- 저장함
    els.btnShelf.addEventListener('click', openShelfSheet);
    els.shelfClose.addEventListener('click', closeShelfSheet);
    els.shelfBackdrop.addEventListener('click', function (e) { if (e.target === els.shelfBackdrop) closeShelfSheet(); });
    els.btnShelfSave.addEventListener('click', function () {
      var nm = String(els.shelfName.value || '').trim();
      if (!nm) { toast('매장 이름을 먼저 넣어 주세요 (예: 경희대점 A안)'); try { els.shelfName.focus(); } catch (e) { } return; }
      saveCurrentPlan(nm);
    });
    els.shelfName.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); els.btnShelfSave.click(); }
    });
    els.shelfList.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var row = t.closest('[data-sid]');
      if (!row) return;
      var id = row.getAttribute('data-sid');
      var btn = t.closest('[data-shelf-act]');
      if (!btn) return;
      var act = btn.getAttribute('data-shelf-act');
      if (act === 'load') { if (loadSavedPlan(id)) closeShelfSheet(); }
      else if (act === 'rename') { S.shelfEditId = id; renderShelfList(); try { var inp = els.shelfList.querySelector('[data-shelf-rename-input]'); if (inp) { inp.focus(); inp.select(); } } catch (e2) { } }
      else if (act === 'renameCancel') { S.shelfEditId = null; renderShelfList(); }
      else if (act === 'renameOk') {
        var inp2 = row.querySelector('[data-shelf-rename-input]');
        var val = inp2 ? String(inp2.value || '').trim() : '';
        if (!val) { toast('이름을 입력해 주세요'); return; }
        S.shelfEditId = null;
        renameSavedPlan(id, val);
      } else if (act === 'delete') {
        var rec = savedMap[id];
        if (!rec) return;
        askConfirm('「' + rec.name + '」을(를) 저장함에서 삭제할까요?', '지금 편집 중인 도면은 그대로 남아요. 저장해 둔 목록에서만 사라져요.', '삭제', function () { deleteSavedPlan(id); });
      }
    });
    els.shelfList.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      var inp = e.target && e.target.getAttribute && e.target.getAttribute('data-shelf-rename-input') != null ? e.target : null;
      if (!inp) return;
      e.preventDefault();
      var row = inp.closest('[data-sid]');
      if (!row) return;
      var val = String(inp.value || '').trim();
      if (!val) { toast('이름을 입력해 주세요'); return; }
      var id2 = row.getAttribute('data-sid');
      S.shelfEditId = null;
      renameSavedPlan(id2, val);
    });

    els.fbRotate.addEventListener('click', function () { rotateSelected(); });
    els.fbCopy.addEventListener('click', function () { copySelected(); });
    els.fbCond.addEventListener('click', function () {
      var it = findItem(S.sel); if (!it) return;
      setCond(it.id, it.cond === 'used' ? 'new' : 'used');
    });
    els.fbDelete.addEventListener('click', function () { deleteSelected(); });

    els.selBody.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var actEl = t.closest('[data-act]');
      if (actEl) {
        var act = actEl.getAttribute('data-act');
        if (act === 'cond') setCond(S.sel, actEl.getAttribute('data-cond'));
        else if (act === 'rotate') rotateSelected();
        else if (act === 'copy') copySelected();
        else if (act === 'delete') deleteSelected();
        return;
      }
      if (S.mode === 'wall') {
        var wa = t.closest('[data-wallact]');
        if (wa) {
          var wact = wa.getAttribute('data-wallact');
          if (wact === 'deleteVertex' && S.wallSel && S.wallSel.kind === 'vertex') deleteVertexAt(S.wallSel.index);
          else if (wact === 'deleteOpening' && S.wallSel && S.wallSel.kind === 'opening') deleteOpening(S.wallSel.id);
          return;
        }
        var dw = t.closest('[data-dw]');
        if (dw && S.wallSel && S.wallSel.kind === 'opening') {
          if (updateOpening(S.wallSel.id, 'width', Number(dw.getAttribute('data-dw')))) toast('문 폭 ' + dw.getAttribute('data-dw') + 'mm');
          return;
        }
        var dh = t.closest('[data-dh]');
        if (dh && S.wallSel && S.wallSel.kind === 'opening') {
          if (updateOpening(S.wallSel.id, 'hinge', dh.getAttribute('data-dh'))) toast('경첩을 ' + (dh.getAttribute('data-dh') === 'right' ? '오른쪽' : '왼쪽') + '으로 바꿨어요');
          return;
        }
        var ds = t.closest('[data-ds]');
        if (ds && S.wallSel && S.wallSel.kind === 'opening') {
          if (updateOpening(S.wallSel.id, 'swing', ds.getAttribute('data-ds'))) toast(ds.getAttribute('data-ds') === 'out' ? '밖으로 열림' : '안으로 열림');
          return;
        }
      }
      if (S.mode === 'util') {
        var ut = t.closest('[data-utype]');
        if (ut && S.utilSel) {
          if (updateUtility(S.utilSel, 'type', ut.getAttribute('data-utype'))) toast(utilTypeOf(ut.getAttribute('data-utype')).label + '로 바꿨어요');
          return;
        }
        var ua = t.closest('[data-utilact]');
        if (ua && ua.getAttribute('data-utilact') === 'delete' && S.utilSel) {
          deleteUtility(S.utilSel);
          return;
        }
      }
    });
    els.selBody.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.getAttribute) return;
      var f = t.getAttribute('data-f');
      if (f) {
        var it = S.sel ? findItem(S.sel) : null;
        if (it) applyItemField(it, f, t.value);
        return;
      }
      if (S.mode === 'wall') {
        var wf = t.getAttribute('data-wf');
        if (wf && S.wallSel && S.wallSel.kind === 'vertex') {
          var poly = floorPoly(S.room), cur = poly[S.wallSel.index];
          if (cur) {
            var nx = wf === 'x' ? Number(t.value) : cur[0];
            var ny = wf === 'y' ? Number(t.value) : cur[1];
            setVertexPos(S.wallSel.index, nx, ny);
          }
          return;
        }
        var of = t.getAttribute('data-of');
        if (of && S.wallSel && S.wallSel.kind === 'opening') {
          if (updateOpening(S.wallSel.id, of, t.value) && of === 'width') toast('문 폭 ' + Math.round(Number(t.value)) + 'mm');
          return;
        }
      }
      if (S.mode === 'util') {
        var uf = t.getAttribute('data-uf');
        if (uf && S.utilSel) updateUtility(S.utilSel, uf, t.value);
      }
    });
    els.selBody.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || !t.getAttribute) return;
      if (S.mode === 'wall' && t.getAttribute('data-of') === 'c' && S.wallSel && S.wallSel.kind === 'opening') {
        // 슬라이더를 끄는 동안은 카드 재렌더 없이 캔버스만 갱신
        var o = openingById(S.wallSel.id);
        if (!o) return;
        var poly = floorPoly(S.room), len = edgeLenOf(poly, o.edge), half = o.width / 2;
        o.c = Math.round(clamp(Number(t.value), half, Math.max(half, len - half)));
        saveRoom();
        S.analysis = analyze(S.room, S.items);
        drawPlan();
      }
    });

    els.presetList.addEventListener('click', function (e) {
      var t = e.target;
      var btn = t && t.closest ? t.closest('[data-preset]') : null;
      if (!btn) return;
      var pid = btn.getAttribute('data-preset');
      var p = null;
      PRESETS.forEach(function (x) { if (x.id === pid) p = x; });
      if (!p) return;
      if (S.room.preset === p.id) { toast('이미 이 프리셋으로 배치되어 있어요'); return; }
      askConfirm('「' + p.name + '」 표준 배치를 불러올까요?', '지금 배치한 기물(' + S.items.length + '개)은 이 프리셋의 표준 배치로 교체돼요.', '불러오기', function () {
        applyPresetAndSave(p);
        toast(p.name + ' 배치를 불러왔어요');
      });
    });

    els.roomW.addEventListener('change', function () { setRoomSize(els.roomW.value, els.roomH.value); });
    els.roomH.addEventListener('change', function () { setRoomSize(els.roomW.value, els.roomH.value); });

    els.btnFloorSheet.addEventListener('click', openFloorSheet);
    els.floorClose.addEventListener('click', closeFloorSheet);
    els.floorDone.addEventListener('click', closeFloorSheet);
    els.floorBackdrop.addEventListener('click', function (e) { if (e.target === els.floorBackdrop) closeFloorSheet(); });

    els.shapeChips.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-shape]') : null;
      if (!btn) return;
      setCutKind(btn.getAttribute('data-shape'));
    });
    els.shapeOpts.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-corner],[data-edge]') : null;
      if (!btn) return;
      var c = S.room.cut;
      if (btn.getAttribute('data-corner')) { c.corner = btn.getAttribute('data-corner'); }
      else if (btn.getAttribute('data-edge')) { c.edge = btn.getAttribute('data-edge'); }
      S.room.preset = null;
      sanitizeCut(S.room);
      saveRoom(); renderShapeSheet(); renderPresets(); syncRoomInputs(); refreshNow();
    });
    els.shapeOpts.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.getAttribute) return;
      var f = t.getAttribute('data-cf');
      if (!f) return;
      updateCutField(f, t.value);
    });
    els.obsKindChips.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-obsk]') : null;
      if (!btn) return;
      S.obsKind = btn.getAttribute('data-obsk');
      renderObsKindChips();
      if (S.obsKind === 'col_duct') { els.obsW.value = 800; els.obsH.value = 600; }
      else if (S.obsKind === 'col_dead') { els.obsW.value = 1000; els.obsH.value = 800; }
      else { els.obsW.value = 500; els.obsH.value = 500; }
    });
    els.btnAddObs.addEventListener('click', function () {
      closeFloorSheet();
      addObstacle(S.obsKind || 'col_sq', els.obsW.value, els.obsH.value);
    });

    els.btnResetLayout.addEventListener('click', function () {
      var cur = null;
      PRESETS.forEach(function (p) { if (p.id === S.room.preset) cur = p; });
      var target = cur || PRESETS[0];
      askConfirm('「' + target.name + '」 표준 배치로 되돌릴까요?', '지금 배치한 기물은 표준 배치로 교체돼요.', '되돌리기', function () {
        applyPresetAndSave(target);
        toast('표준 배치를 불러왔어요');
      });
    });
    els.btnClear.addEventListener('click', function () {
      if (S.items.length === 0) { toast('비울 기물이 없어요'); return; }
      askConfirm('배치한 기물을 모두 비울까요?', S.items.length + '개 기물이 도면에서 사라져요. 공간 크기·외곽·기둥 설정은 그대로 남아요.', '모두 비우기', function () {
        clearAllItems();
      });
    });

    els.catSearch.addEventListener('input', function () { S.q = els.catSearch.value || ''; renderCatalog(); });
    els.catChips.addEventListener('click', function (e) {
      var t = e.target;
      var btn = t && t.closest ? t.closest('[data-cat]') : null;
      if (!btn) return;
      S.cat = btn.getAttribute('data-cat');
      renderCatChips();
      renderCatalog();
    });
    els.catalogList.addEventListener('click', function (e) {
      var t = e.target;
      var btn = t && t.closest ? t.closest('.catRow') : null;
      if (!btn) return;
      addCatalogItem(btn.getAttribute('data-id'));
    });

    els.btnNewCustom.addEventListener('click', openCustomSheet);
    els.customClose.addEventListener('click', closeCustomSheet);
    els.cfCancel.addEventListener('click', closeCustomSheet);
    els.customBackdrop.addEventListener('click', function (e) { if (e.target === els.customBackdrop) closeCustomSheet(); });
    els.cfZoneChips.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-cfzone]') : null;
      if (!btn) return;
      S.cf.zone = btn.getAttribute('data-cfzone');
      renderCustomForm();
    });
    els.cfCatChips.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-cfcat]') : null;
      if (!btn) return;
      S.cf.cat = btn.getAttribute('data-cfcat');
      renderCustomForm();
    });
    els.cfSubmit.addEventListener('click', function () { submitCustom(); });

    els.btnAllNew.addEventListener('click', function () { setAllCond('new'); });
    els.btnAllUsed.addEventListener('click', function () { setAllCond('used'); });
    els.btnCopyQuote.addEventListener('click', function () { copySummary(); });
    els.quoteTable.addEventListener('click', function (e) {
      var t = e.target;
      var row = t && t.closest ? t.closest('[data-id]') : null;
      if (!row) return;
      var id = row.getAttribute('data-id');
      if (findItem(id)) { S.sel = id; }
      if (S.view !== '2d') setView('2d'); else refreshNow();
    });

    els.sheetCancel.addEventListener('click', closeSheet);
    els.sheetOk.addEventListener('click', function () {
      var cb = sheetCb;
      closeSheet();
      if (cb) cb();
    });
    els.sheetBackdrop.addEventListener('click', function (e) {
      if (e.target === els.sheetBackdrop) closeSheet();
    });

    els.summaryClose.addEventListener('click', closeSummarySheet);
    els.summaryBackdrop.addEventListener('click', function (e) {
      if (e.target === els.summaryBackdrop) closeSummarySheet();
    });
    els.summarySelect.addEventListener('click', function () {
      try {
        els.summaryText.focus();
        els.summaryText.select();
        if (els.summaryText.setSelectionRange) els.summaryText.setSelectionRange(0, els.summaryText.value.length);
        toast('전체 선택했어요 — 길게 눌러 복사하세요');
      } catch (e) { }
    });

    els.view3d.addEventListener('pointerdown', on3Down);
    els.view3d.addEventListener('pointermove', on3Move);
    els.view3d.addEventListener('pointerup', on3Up);
    els.view3d.addEventListener('pointercancel', on3Up);
    els.view3d.addEventListener('wheel', on3Wheel, { passive: false });
    els.zoom3d.addEventListener('input', function () {
      cam3.zoom = clamp(Number(els.zoom3d.value) / 100, 0.55, 2.6);
      draw3D();
    });
    els.btnResetView.addEventListener('click', resetCam3);

    window.addEventListener('keydown', function (e) {
      var tg = e.target;
      var tag = tg && tg.tagName ? tg.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || (tg && tg.isContentEditable)) return;
      if (S.view !== '2d') return;

      if (S.mode === 'wall') {
        if (S.drawWall) {
          if (e.key === 'Backspace') { drawWallUndo(); e.preventDefault(); }
          else if (e.key === 'Escape') { setDrawWall(false); e.preventDefault(); }
          return;
        }
        if (!S.wallSel) return;
        var stepW = e.shiftKey ? 500 : (S.freeAngle ? 50 : 100);
        if (S.wallSel.kind === 'vertex') {
          var polyV = floorPoly(S.room), vv = polyV[S.wallSel.index];
          if (!vv) return;
          var vi = S.wallSel.index, movedV = false;
          if (e.key === 'ArrowLeft') { movedV = setVertexPos(vi, vv[0] - stepW, vv[1]); }
          else if (e.key === 'ArrowRight') { movedV = setVertexPos(vi, vv[0] + stepW, vv[1]); }
          else if (e.key === 'ArrowUp') { movedV = setVertexPos(vi, vv[0], vv[1] - stepW); }
          else if (e.key === 'ArrowDown') { movedV = setVertexPos(vi, vv[0], vv[1] + stepW); }
          else if (e.key === 'Delete' || e.key === 'Backspace') { deleteVertexAt(vi); movedV = true; }
          else if (e.key === 'Escape') { S.wallSel = null; refreshNow(); movedV = true; }
          if (movedV) e.preventDefault();
          return;
        }
        if (S.wallSel.kind === 'opening') {
          var op = openingById(S.wallSel.id);
          if (!op) return;
          if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { updateOpening(op.id, 'c', op.c - stepW); e.preventDefault(); }
          else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { updateOpening(op.id, 'c', op.c + stepW); e.preventDefault(); }
          else if (e.key === 'Delete' || e.key === 'Backspace') { deleteOpening(op.id); e.preventDefault(); }
          else if (e.key === 'Escape') { S.wallSel = null; refreshNow(); e.preventDefault(); }
          return;
        }
        return;
      }
      if (S.mode === 'util') {
        if (!S.utilSel) return;
        var uu = null;
        (S.utilities || []).forEach(function (x) { if (x.id === S.utilSel) uu = x; });
        if (!uu) return;
        var stepU = e.shiftKey ? 500 : 100;
        if (e.key === 'ArrowLeft') { updateUtility(uu.id, 'x', uu.x - stepU); e.preventDefault(); }
        else if (e.key === 'ArrowRight') { updateUtility(uu.id, 'x', uu.x + stepU); e.preventDefault(); }
        else if (e.key === 'ArrowUp') { updateUtility(uu.id, 'y', uu.y - stepU); e.preventDefault(); }
        else if (e.key === 'ArrowDown') { updateUtility(uu.id, 'y', uu.y + stepU); e.preventDefault(); }
        else if (e.key === 'Delete' || e.key === 'Backspace') { deleteUtility(uu.id); e.preventDefault(); }
        else if (e.key === 'Escape') { S.utilSel = null; refreshNow(); e.preventDefault(); }
        return;
      }

      if (!S.sel) return;
      var it = findItem(S.sel);
      if (!it) return;
      var step = e.shiftKey ? 500 : (S.snap ? 100 : 50);
      var handled = true;
      if (e.key === 'ArrowLeft') { it.x -= step; }
      else if (e.key === 'ArrowRight') { it.x += step; }
      else if (e.key === 'ArrowUp') { it.y -= step; }
      else if (e.key === 'ArrowDown') { it.y += step; }
      else if (e.key === 'r' || e.key === 'R') { rotateSelected(); handled = true; }
      else if (e.key === 'Delete') { deleteSelected(); handled = true; }
      else if (e.key === 'Escape') { S.sel = null; refreshNow(); handled = true; }
      else handled = false;
      if (handled) {
        if (e.key.indexOf('Arrow') === 0) { saveItem(it); refreshNow(); }
        e.preventDefault();
      }
    });

    function onResize() {
      dprCache = null;
      syncStageHeight();
      if (S.view === '2d') drawPlan(); else draw3D();
      updateFloatBar();
    }
    if (typeof window.ResizeObserver === 'function') {
      var ro = new window.ResizeObserver(function () { onResize(); });
      ro.observe(els.wrap2d);
      ro.observe(els.wrap3d);
      ro.observe(els.stage);
    }
    window.addEventListener('resize', onResize);

    try {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      if (mq && mq.addEventListener) mq.addEventListener('change', function () { readTheme(); onResize(); });
    } catch (e2) { }
  }

  // ------------------------------------------------------------------
  // 초기화
  // ------------------------------------------------------------------
  function init() {
    cacheEls();
    readTheme();
    loadCustomCatalog();
    loadState();
    loadUtilities();
    loadSavedPlans();
    S.freeAngle = store.get(K_FREEANGLE) === '1';

    try {
      var sv = window.sessionStorage.getItem('ptk.view');
      if (sv === '3d' || sv === '2d') S.view = sv;
      var sz = window.sessionStorage.getItem('ptk.zone');
      if (sz === 'all' || sz === 'kitchen' || sz === 'hall') S.zoneView = sz;
      if (S.zoneView !== 'all' && !S.room.divider) S.zoneView = 'all';
    } catch (e) { }

    els.snapToggle.setAttribute('aria-checked', S.snap ? 'true' : 'false');
    els.zoom3d.value = Math.round(cam3.zoom * 100);

    renderPresets();
    renderCatChips();
    renderCatalog();
    syncRoomInputs();
    renderObsKindChips();
    updateZoneButtons();
    renderUtilChips();
    updateShelfBtn();
    bindEvents();

    var is3 = S.view === '3d';
    els.tab2d.setAttribute('aria-selected', is3 ? 'false' : 'true');
    els.tab3d.setAttribute('aria-selected', is3 ? 'true' : 'false');
    els.wrap2d.hidden = is3;
    els.wrap3d.hidden = !is3;
    els.tools2d.hidden = is3;
    els.tools3d.hidden = !is3;

    refreshNow();
    setTimeout(function () { if (S.view === '2d') drawPlan(); else draw3D(); updateFloatBar(); }, 60);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // 디버그 · 검증용 훅
  window.__ptk = {
    state: S,
    plan: plan,
    cam3: cam3,
    analyze: analyze,
    quoteData: quoteData,
    zoneStats: zoneStats,
    issuesList: issuesList,
    buildSummary: buildSummary,
    refreshNow: refreshNow,
    select: select,
    addCatalogItem: addCatalogItem,
    addObstacle: addObstacle,
    rotateSelected: rotateSelected,
    copySelected: copySelected,
    deleteSelected: deleteSelected,
    setCond: setCond,
    setAllCond: setAllCond,
    setRoomSize: setRoomSize,
    setView: setView,
    setZoneView: setZoneView,
    setSnap: setSnap,
    setCutKind: setCutKind,
    updateCutField: updateCutField,
    applyItemField: applyItemField,
    submitCustom: submitCustom,
    drawPlan: drawPlan,
    draw3D: draw3D,
    findItem: findItem,
    rectOf: rectOf,
    foot: foot,
    infoOf: infoOf,
    defOf: defOf,
    nearestGap: nearestGap,
    loadState: loadState,
    persistAll: persistAll,
    copySummary: copySummary,
    buildSummaryText: buildSummary,
    floorPoly: floorPoly,
    zoneBoxes: zoneBoxes,
    applyPreset: applyPresetAndSave,
    findFreeSpot: findFreeSpot,
    // v3: 자유 벽·문·유틸리티·전력/후드·저장함·PNG
    UTIL_TYPES: UTIL_TYPES,
    utilTypeOf: utilTypeOf,
    setMode: setMode,
    setFreeAngle: setFreeAngle,
    setDrawWall: setDrawWall,
    drawWallUndo: drawWallUndo,
    drawWallClear: drawWallClear,
    closeDrawWall: closeDrawWall,
    insertVertexAt: insertVertexAt,
    deleteVertexAt: deleteVertexAt,
    setVertexPos: setVertexPos,
    addOpening: addOpening,
    updateOpening: updateOpening,
    deleteOpening: deleteOpening,
    setUtilType: setUtilType,
    updateUtility: updateUtility,
    deleteUtility: deleteUtility,
    energyStats: energyStats,
    openingGeom: openingGeom,
    openingSummaryText: openingSummaryText,
    edgeLenOf: edgeLenOf,
    remapOpenings: remapOpenings,
    clampOpenings: clampOpenings,
    polyArea: polyArea,
    polySignedArea: polySignedArea,
    polyCentroid: polyCentroid,
    planToPx: planToPx,
    buildReportCanvas: buildReportCanvas,
    buildReportPng: buildReportPng,
    saveReportPng: saveReportPng,
    saveCurrentPlan: saveCurrentPlan,
    loadSavedPlan: loadSavedPlan,
    renameSavedPlan: renameSavedPlan,
    deleteSavedPlan: deleteSavedPlan,
    openShelfSheet: openShelfSheet,
    closeShelfSheet: closeShelfSheet,
    renderShelfList: renderShelfList,
    savedOrder: function () { return savedOrder.slice(); },
    savedMap: function () { return savedMap; },
    loadUtilities: loadUtilities,
    saveUtilities: saveUtilities,
    saveRoom: saveRoom
  };
})();
