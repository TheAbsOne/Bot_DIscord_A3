/* core.js — đọc dữ liệu TKB HUST (xlsx/csv), gom lớp thành các "nhóm lựa chọn" và liệt kê mọi cách xếp không trùng lịch.
   Cách làm mô phỏng trang "Soạn thời khóa biểu HUST": mỗi môn là một nhóm, mỗi nhóm chọn đúng 1 lựa chọn (lớp LT+BT, hoặc cặp LT+BT đi kèm),
   dựng đồ thị xung đột giữa các lựa chọn, rồi duyệt quay lui mọi tổ hợp không xung đột; sắp xếp kết quả theo tiêu chí do người dùng chọn.
   Dùng được cả trong trình duyệt (window.TKB) lẫn Node (module.exports) để kiểm thử. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TKB = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- tiện ích chuỗi ---------- */
  const stripAccents = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
  const norm = s => stripAccents(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const clean = v => { if (v === null || v === undefined) return ''; const s = String(v).trim(); return s === 'NULL' ? '' : s; };

  /* ---------- ánh xạ cột ---------- */
  const HEADER_NAMES = {
    ma_lop: 'ma_lop', ma_lop_kem: 'ma_lop_kem', ma_hp: 'ma_hp', ten_hp: 'ten_hp',
    khoi_luong: 'khoi_luong', ghi_chu: 'ghi_chu', thu: 'thu', thoi_gian: 'thoi_gian', bd: 'bd', kt: 'kt', kip: 'kip',
    tuan: 'tuan', phong: 'phong', can_tn: 'can_tn', loai_lop: 'loai_lop', ma_ql: 'ma_ql'
  };
  // File CSV bị mất dấu tiếng Việt ở dòng tiêu đề nên dùng vị trí cột cố định
  const CSV_POS = {
    ma_lop: 2, ma_lop_kem: 3, ma_hp: 4, ten_hp: 5, khoi_luong: 7, ghi_chu: 8, thu: 10, thoi_gian: 11,
    bd: 12, kt: 13, kip: 14, tuan: 15, phong: 16, can_tn: 17, loai_lop: 21, ma_ql: 23
  };

  /* ---------- đọc CSV / giải mã ---------- */
  function decodeBytes(buf) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
    catch (e) { return new TextDecoder('windows-1258').decode(buf); }
  }
  function parseCSV(text) {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cur); cur = ''; rows.push(row); row = [];
      } else cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }

  /* ---------- tuần / thời gian ---------- */
  function parseWeeks(str) {
    const out = [];
    String(str || '').replace(/[.;]/g, ',').replace(/\s+/g, '').split(',').forEach(part => {
      const m = part.match(/^(\d+)(?:-(\d+))?$/);
      if (!m) return;
      const a = +m[1], b = m[2] ? +m[2] : a;
      for (let w = a; w <= b && w <= 56; w++) if (w >= 1) out.push(w);
    });
    return [...new Set(out)].sort((x, y) => x - y);
  }
  // [22,25,26,27] -> "22,25-27" (đọc lại bằng parseWeeks)
  function weeksText(list) {
    const w = [...new Set(list)].sort((a, b) => a - b), out = [];
    for (let i = 0; i < w.length;) { let j = i; while (j + 1 < w.length && w[j + 1] === w[j] + 1) j++; out.push(j > i ? w[i] + '-' + w[j] : '' + w[i]); i = j + 1; }
    return out.join(',');
  }
  function weekMask(weeks) {
    let lo = 0, hi = 0;
    for (const w of weeks) { if (w < 32) lo |= (1 << w); else hi |= (1 << (w - 32)); }
    return [lo, hi];
  }
  function parseTime(str) {
    const m = String(str || '').match(/(\d{2})(\d{2})\s*-\s*(\d{2})(\d{2})/);
    if (!m) return null;
    const s = +m[1] * 60 + +m[2], e = +m[3] * 60 + +m[4];
    return e > s ? [s, e] : null;
  }
  // Bảng giờ của tiết 1..12 (phút trong ngày). Sáng: tiết 1-6; chiều: tiết 7-12 (hoặc 1-6 kèm kíp "chiều").
  const P_START = [0, 405, 450, 505, 560, 615, 660, 750, 795, 850, 905, 960, 1005];
  const P_END = [0, 450, 495, 550, 605, 660, 705, 795, 840, 895, 950, 1005, 1050];
  function timeFromPeriods(bd, kt, kip) {
    let a = parseInt(bd, 10), b = parseInt(kt, 10);
    if (!(a >= 1 && b >= a)) return null;
    const k = norm(kip);
    if (k.includes('chieu') && a <= 6 && b <= 6) { a += 6; b += 6; }
    else if (!(a <= 12 && b <= 12)) return null;
    if (k.includes('sang') && a > 6) return null;
    return [P_START[a], P_END[b]];
  }
  const fmtTime = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const dayName = d => d === 8 ? 'CN' : 'T' + d;
  function classType(raw) {
    const n = norm(raw);
    if (['lt_bt', 'bt_lt', 'ltbt', 'btlt'].includes(n)) return 'LT+BT';
    if (n === 'lt' || n === 'ly_thuyet') return 'LT';
    if (n === 'bt' || n === 'bai_tap') return 'BT';
    if (n === 'tn' || n === 'thi_nghiem') return 'TN';
    if (n === 'th' || n === 'thuc_hanh') return 'TH';
    if (n === 'tt' || n === 'thuc_tap') return 'TT';
    return 'KHAC';
  }
  // lớp có thể đi kèm một lớp LT (KHAC: dữ liệu lưu từ bản cũ chưa tách riêng TH/TT)
  const isPart = t => t === 'BT' || t === 'TH' || t === 'TT' || t === 'KHAC';

  /* ---------- nạp dữ liệu -> dataset ---------- */
  const makeSession = (day, s, e, weeks, room) => { const [wlo, whi] = weekMask(weeks); return { day, s, e, weeks, wlo, whi, room }; };
  const sessSig = s => s.day + '|' + s.s + '|' + s.e + '|' + s.weeks.join(',');
  const schedSig = ss => ss.map(sessSig).sort().join(';');
  function loadRows(rows, source) {
    let headerIdx = -1;
    for (let i = 0; i < Math.min(rows.length, 15); i++) {
      const names = rows[i].map(c => norm(clean(c)));
      if (names.includes('ma_lop') && names.includes('ma_hp')) { headerIdx = i; break; }
    }
    let col = {}, dataStart;
    if (headerIdx >= 0) {
      const names = rows[headerIdx].map(c => norm(clean(c)));
      for (const k in HEADER_NAMES) { const j = names.indexOf(HEADER_NAMES[k]); if (j >= 0) col[k] = j; }
      dataStart = headerIdx + 1;
    } else {
      col = Object.assign({}, CSV_POS);
      dataStart = rows.findIndex(r => /^\d{5}$/.test(clean(r[0])) && /^\d+$/.test(clean(r[2])));
      if (dataStart < 0) throw new Error('Không nhận ra định dạng file TKB (không thấy dòng dữ liệu).');
    }
    for (const k of ['ma_lop', 'ma_hp', 'thu']) if (col[k] === undefined) throw new Error('Thiếu cột bắt buộc: ' + k);
    if (col.thoi_gian === undefined && (col.bd === undefined || col.kt === undefined)) throw new Error('Thiếu cột thời gian học.');
    const get = (r, k) => col[k] === undefined ? '' : clean(r[col[k]]);

    let title = '';
    for (let i = 0; i < Math.min(rows.length, 3); i++) { const c = clean(rows[i][0]); if (c) { title = c.split('\n')[0]; break; } }

    const classes = new Map(), courses = new Map();
    const warn = { noTime: 0 };
    for (let i = dataStart; i < rows.length; i++) {
      const r = rows[i];
      const id = get(r, 'ma_lop');
      if (!/^\d+$/.test(id)) continue;
      let c = classes.get(id);
      if (!c) {
        const hp = get(r, 'ma_hp').toUpperCase();
        if (!courses.has(hp)) {
          const cm = get(r, 'khoi_luong').match(/^(\d+(?:\.\d+)?)\s*\(/);
          courses.set(hp, { hp, name: get(r, 'ten_hp'), credits: cm ? +cm[1] : 0 });
        }
        c = {
          id, hp, note: get(r, 'ghi_chu'), program: get(r, 'ma_ql'), type: classType(get(r, 'loai_lop')),
          kem: get(r, 'ma_lop_kem'), tn: get(r, 'can_tn').toUpperCase() === 'TN', sessions: []
        };
        classes.set(id, c);
      }
      const dstr = get(r, 'thu');
      const day = /cn|chu/i.test(dstr) ? 8 : parseInt(dstr, 10);
      let tm = parseTime(get(r, 'thoi_gian'));
      if (!tm) tm = timeFromPeriods(get(r, 'bd'), get(r, 'kt'), get(r, 'kip'));
      if (!tm || !(day >= 2 && day <= 8)) { warn.noTime++; continue; }   // chưa có lịch cụ thể (đồ án, online...)
      const ses = makeSession(day, tm[0], tm[1], parseWeeks(get(r, 'tuan')), get(r, 'phong')), sig = sessSig(ses);
      if (!c.sessions.some(s => sessSig(s) === sig)) c.sessions.push(ses);
    }
    const list = [...courses.values()].sort((a, b) => a.hp.localeCompare(b.hp));
    const lostDiacritics = list.filter(c => c.name.includes('?')).length > 20;
    return { title, source: source || '', classes: [...classes.values()], courses: list, lostDiacritics, warn };
  }
  // dạng gọn để lưu vào localStorage (giới hạn khoảng 5 triệu ký tự): buổi học ghi thành mảng, tuần ghi dạng "22,25-31"
  const packData = d => Object.assign({}, d, { packed: 1, classes: d.classes.map(c => Object.assign({}, c, { sessions: c.sessions.map(s => [s.day, s.s, s.e, weeksText(s.weeks), s.room]) })) });
  function unpackData(d) {
    if (d.packed) { d.classes.forEach(c => { c.sessions = c.sessions.map(([day, s, e, w, room]) => makeSession(day, s, e, parseWeeks(w), room)); }); delete d.packed; }
    return d;                                          // không có packed: dữ liệu lưu từ bản cũ, dùng được ngay
  }

  function indexData(data) {
    if (data._index) return data._index;
    const byHp = new Map(), byId = new Map(), attach = new Map();
    data.classes.forEach(c => { byId.set(c.id, c); if (!byHp.has(c.hp)) byHp.set(c.hp, []); byHp.get(c.hp).push(c); });
    data.classes.forEach(c => {                       // BT/TH đi kèm LT: Mã_lớp_kèm của BT/TH trỏ tới mã lớp LT
      if (isPart(c.type) && c.kem && c.kem !== c.id) {
        const p = byId.get(c.kem);
        if (p && p.type === 'LT') { if (!attach.has(p.id)) attach.set(p.id, []); attach.get(p.id).push(c); }
      }
    });
    Object.defineProperty(data, '_index', { value: { byHp, byId, attach } });      // không enumerable: không bị ghi vào localStorage
    return data._index;
  }

  /* ---------- xung đột lịch ---------- */
  // touch = true: hai buổi nối liền nhau (kết thúc đúng lúc buổi kia bắt đầu) cũng tính là xung đột
  function sessionsConflict(a, b, touch, ignoreWeeks) {
    if (a.day !== b.day) return false;
    if (touch ? !(a.s <= b.e && b.s <= a.e) : !(a.s < b.e && b.s < a.e)) return false;
    return ignoreWeeks || (a.wlo & b.wlo) !== 0 || (a.whi & b.whi) !== 0;
  }
  function optionsConflict(A, B, touch, ignoreWeeks) {
    for (const x of A.sessions) for (const y of B.sessions) if (sessionsConflict(x, y, touch, ignoreWeeks)) return true;
    return false;
  }
  function selfConflict(sessions) {
    for (let i = 0; i < sessions.length; i++) for (let j = i + 1; j < sessions.length; j++) if (sessionsConflict(sessions[i], sessions[j], false, false)) return true;
    return false;
  }
  // buổi nghỉ: sáng = trước 12:30, chiều = 12:30–17:45
  function offHit(s, off) {
    if (off[s.day + 'S'] && s.s < 750) return true;
    if (off[s.day + 'C'] && s.e > 750 && s.s < 1065) return true;
    return false;
  }

  /* ---------- giờ bận: [{ id, day, s, e, label }], áp dụng cho mọi tuần ---------- */
  // đọc giờ gõ tay: 6h45, 6:45, 06:45, 645, 10h, 10 -> phút trong ngày (NaN nếu sai)
  function parseClock(str) {
    const m = String(str || '').trim().toLowerCase().match(/^(\d{1,2})(?:\s*[h:g.]\s*(\d{1,2})?|(\d{2}))?$/);
    if (!m) return NaN;
    const p = +(m[2] || m[3] || 0), t = +m[1] * 60 + p;
    return p < 60 && t <= 1440 ? t : NaN;
  }
  const busyHit = (s, busy) => busy.find(b => b.day === s.day && s.s < b.e && b.s < s.e) || null;
  // thêm một giờ bận, gộp với các khoảng cùng ghi chú đang chồng hoặc nối liền
  let BID = 0;
  function addBusy(list, x) {
    let { day, s, e } = x; const label = x.label || '';
    const rest = list.filter(b => {
      if (b.day !== day || (b.label || '') !== label || b.s > e || s > b.e) return true;
      s = Math.min(s, b.s); e = Math.max(e, b.e); return false;
    });
    if (rest.length < list.length) return addBusy(rest, { day, s, e, label });   // khoảng vừa nở ra có thể chạm thêm khoảng khác
    return rest.concat({ id: Date.now().toString(36) + '-' + (++BID), day, s, e, label }).sort((a, b) => a.day - b.day || a.s - b.s);
  }
  // vì sao không chọn được lựa chọn này: { busy } | { pick } | null. picks: [{ hp, kind, opt }] đã chọn
  function blockedBy(opt, busy, picks, ignoreWeeks) {
    for (const s of opt.sessions) { const b = busyHit(s, busy); if (b) return { busy: b }; }
    for (const p of picks) if (optionsConflict(opt, p.opt, false, ignoreWeeks)) return { pick: p };
    return null;
  }
  // chia cột cho các khối chồng giờ nhau trong một ngày -> [{ item, lane, lanes }]
  function layoutLanes(items) {
    const out = []; let cl = [], ends = [], max = -1;
    const flush = () => { cl.forEach(x => { x.lanes = ends.length; }); cl = []; ends = []; max = -1; };
    items.slice().sort((a, b) => a.s - b.s || b.e - a.e).forEach(item => {
      if (item.s >= max) flush();
      let lane = ends.findIndex(e => e <= item.s); if (lane < 0) lane = ends.length;
      ends[lane] = item.e; max = Math.max(max, item.e);
      const r = { item, lane, lanes: 1 }; cl.push(r); out.push(r);
    });
    flush();
    return out;
  }

  /* ---------- chia nhóm lựa chọn cho từng môn ---------- */
  // Mã lớp phải chọn trên cổng đăng ký: LT và BT tách riêng thì chỉ cần mã BT (lớp LT tự đi theo); các trường hợp khác lấy đủ mã
  function registerIds(members) {
    const hasBT = members.some(c => c.type === 'BT');
    return members.filter(c => !(hasBT && c.type === 'LT')).map(c => c.id);
  }
  function makeOption(members) {
    const sessions = [];
    members.forEach(c => c.sessions.forEach(s => sessions.push({ day: s.day, s: s.s, e: s.e, wlo: s.wlo, whi: s.whi, weeks: s.weeks, room: s.room, classId: c.id, type: c.type, hp: c.hp })));
    const ids = members.map(c => c.id);
    return { key: ids.join('+'), classes: members, ids, regIds: registerIds(members), sessions, sig: schedSig(sessions), alts: [] };
  }
  // gộp các lựa chọn cùng lịch (vào alts), bỏ lựa chọn có buổi tự trùng nhau
  function dedupe(rawMembers) {
    const bySig = new Map(), out = [];
    rawMembers.forEach(m => {
      const o = makeOption(m);
      if (selfConflict(o.sessions)) return;
      const ex = bySig.get(o.sig);
      if (ex) ex.alts.push(o); else { bySig.set(o.sig, o); out.push(o); }
    });
    return out;
  }

  /* plan: trả về { groups:[{hp,kind,options}], notes:[{t,hp,kind}], perCourse:{hp:{tn,options,tnOptions}} }
     st: { disabled:{mãLớp:true}, skip:{hp:true}, off:{'2S':true,...}, busy:[{day,s,e}] } */
  function plan(data, hps, st) {
    st = st || {};
    const disabled = st.disabled || {}, skip = st.skip || {}, off = st.off || {}, busy = st.busy || [];
    const free = o => !o.sessions.some(s => offHit(s, off) || busyHit(s, busy));
    const { byHp, attach } = indexData(data);
    const groups = [], notes = [], perCourse = {};
    const addGroup = (hp, kind, raw) => {
      const all = dedupe(raw), options = all.filter(free);
      const t = !raw.length ? 'allUnchecked' : !all.length ? 'selfConflict' : !options.length ? 'offConflict' : '';
      if (t) notes.push({ t, hp, kind });
      groups.push({ hp, kind, options });
      return options.length;
    };
    hps.forEach(hp => {
      const all = byHp.get(hp) || [];
      const pc = perCourse[hp] = { tn: all.some(c => c.tn), options: 0, tnOptions: 0 };
      if (skip[hp]) return;
      if (!all.length) { notes.push({ t: 'missing', hp }); return; }
      const sched = all.filter(c => c.sessions.length);
      const mainCls = sched.filter(c => c.type !== 'TN');
      const tnCls = sched.filter(c => c.type === 'TN');
      if (!mainCls.length && !tnCls.length) { notes.push({ t: 'noSchedule', hp }); return; }
      if (pc.tn && !tnCls.length) notes.push({ t: 'tnNoClass', hp });

      // nhóm TN đứng trước nhóm LT/BT: cổng đăng ký yêu cầu chọn mã lớp TN trước
      if (tnCls.length) pc.tnOptions = addGroup(hp, 'tn', tnCls.filter(c => !disabled[c.id]).map(c => [c]));
      if (mainCls.length) {
        const raw = [];
        mainCls.forEach(c => {
          if (disabled[c.id] || (attach.get(c.kem) || []).includes(c)) return;       // BT/TH đi kèm một lớp LT -> xử lý ở nhánh LT
          if (c.type === 'LT') {
            const atts = (attach.get(c.id) || []).filter(b => b.sessions.length);
            if (atts.length) atts.forEach(b => { if (!disabled[b.id]) raw.push([c, b]); });
            else raw.push([c]);
          } else raw.push([c]);
        });
        pc.options = addGroup(hp, 'main', raw);
      }
    });
    return { groups, notes, perCourse };
  }

  /* ---------- liệt kê mọi cách xếp ---------- */
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const MAX_OPTIONS = 20000, MAX_RESULTS = 2e7;

  function optDays(o) {
    if (o._byDay) return o._byDay;
    const by = {};
    for (let d = 2; d <= 8; d++) by[d] = [];
    o.sessions.forEach(s => { if (!by[s.day].some(x => x[0] === s.s && x[1] === s.e)) by[s.day].push([s.s, s.e]); });
    Object.defineProperty(o, '_byDay', { value: by, enumerable: false });
    return by;
  }
  // Số buổi/ngày nghỉ và số phút học buổi sáng (trước 12:30) / chiều, tính trên 7 ngày T2..CN, bỏ qua tuần học
  function metricsOf(options) {
    let mOff = 0, aOff = 0, half = 0, dOff = 0, mMin = 0, aMin = 0;
    for (let d = 2; d <= 8; d++) {
      const iv = [];
      for (const o of options) for (const x of optDays(o)[d]) if (!iv.some(y => y[0] === x[0] && y[1] === x[1])) iv.push(x);
      if (!iv.length) { mOff++; aOff++; half += 2; dOff++; continue; }
      let m = false, a = false;
      for (const [s, e] of iv) {
        if (s >= 750) { a = true; aMin += e - s; }
        else { m = true; if (e > 750) { a = true; mMin += 750 - s; aMin += e - 750; } else mMin += e - s; }
      }
      if (!m) { mOff++; half++; }
      if (!a) { aOff++; half++; }
    }
    return { morningOff: mOff, afternoonOff: aOff, halfOff: half, daysOff: dOff, morningMin: mMin, afternoonMin: aMin };
  }
  const SORT_KEYS = {
    mOff: m => m.morningOff, aOff: m => m.afternoonOff, hOff: m => m.halfOff, dOff: m => m.daysOff,
    mHrs: m => m.morningMin, aHrs: m => m.afternoonMin, mHrsAsc: m => -m.morningMin, aHrsAsc: m => -m.afternoonMin
  };

  /* st: { limit, interleave (true = khác tuần học thì không trùng), adjacent (true = buổi nối liền cũng là xung đột), seed } */
  function createSearch(groups, st) {
    st = st || {};
    const touch = !!st.adjacent, ignoreWeeks = st.interleave === false;
    const limit = Math.min(st.limit || 1e6, MAX_RESULTS);
    const G = groups.length;
    const R = { groups, done: false, limitHit: false, count: 0, error: null, order: new Uint32Array(0) };
    const finishEmpty = () => Object.assign(R, { done: true, step() { }, stop() { }, finalize() { } });
    if (!G || groups.some(g => !g.options.length)) return finishEmpty();

    const opts = [], gStart = [], gEnd = [];
    groups.forEach(g => { gStart.push(opts.length); g.options.forEach(o => opts.push(o)); gEnd.push(opts.length); });
    const N = opts.length;
    if (N > MAX_OPTIONS) { R.error = 'Quá nhiều lựa chọn (' + N + ') — hãy bỏ bớt lớp hoặc môn.'; return finishEmpty(); }

    // đồ thị xung đột giữa các lựa chọn của hai nhóm khác nhau
    const conf = new Uint8Array(N * N);
    const dm = opts.map(o => o.sessions.reduce((m, s) => m | (1 << s.day), 0));
    for (let g = 0; g < G; g++) for (let h = g + 1; h < G; h++)
      for (let i = gStart[g]; i < gEnd[g]; i++) for (let j = gStart[h]; j < gEnd[h]; j++)
        if ((dm[i] & dm[j]) && optionsConflict(opts[i], opts[j], touch, ignoreWeeks)) { conf[i * N + j] = 1; conf[j * N + i] = 1; }

    // loại trước các lựa chọn chắc chắn không thể nằm trong lời giải nào (không có lựa chọn tương thích ở một nhóm khác)
    const alive = new Uint8Array(N).fill(1);
    for (let changed = true; changed;) {
      changed = false;
      for (let g = 0; g < G; g++) for (let i = gStart[g]; i < gEnd[g]; i++) {
        if (!alive[i]) continue;
        for (let h = 0; h < G; h++) {
          if (h === g) continue;
          let ok = false;
          for (let j = gStart[h]; j < gEnd[h]; j++) if (alive[j] && !conf[i * N + j]) { ok = true; break; }
          if (!ok) { alive[i] = 0; changed = true; break; }
        }
      }
    }
    const rnd = mulberry32(st.seed !== undefined ? st.seed : (Math.random() * 4294967296) >>> 0);
    const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
    const lists = [];
    for (let g = 0; g < G; g++) {
      const ids = []; for (let i = gStart[g]; i < gEnd[g]; i++) if (alive[i]) ids.push(i);
      lists.push(ids);
    }
    if (lists.some(l => !l.length)) return finishEmpty();
    const gOrder = [...Array(G).keys()].sort((a, b) => lists[a].length - lists[b].length);   // nhóm ít lựa chọn duyệt trước
    const depthIds = gOrder.map(g => shuffle(lists[g].slice()));
    const size = depthIds.map(l => l.length);
    const suf = new Array(G + 1).fill(1);
    for (let d = G - 1; d >= 0; d--) suf[d] = suf[d + 1] * size[d];
    const total = suf[0];

    // kho kết quả: lưu vị trí lựa chọn ở từng tầng, 16 bit mỗi giá trị
    const CH = 1 << 15, chunks = [];
    const push = pos => {
      const ci = R.count >>> 15, off = (R.count & (CH - 1)) * G;
      if (!chunks[ci]) chunks[ci] = new Uint16Array(CH * G);
      const ch = chunks[ci]; for (let d = 0; d < G; d++) ch[off + d] = pos[d];
      R.count++;
    };
    const pos = new Int32Array(G), chosen = new Int32Array(G);
    let m = 0;

    R.step = function (budget) {
      if (R.done) return;
      let nodes = 0;
      while (nodes < budget) {
        if (pos[m] >= size[m]) {
          if (m === 0) { R.done = true; break; }
          m--; pos[m]++; continue;
        }
        nodes++;
        const o = depthIds[m][pos[m]];
        let ok = true;
        const base = o * N;
        for (let j = 0; j < m; j++) if (conf[base + chosen[j]]) { ok = false; break; }
        if (!ok) { pos[m]++; continue; }
        chosen[m] = o;
        if (m === G - 1) {
          push(pos);
          if (R.count >= limit) { R.done = true; R.limitHit = true; break; }
          pos[m]++;
        } else { m++; pos[m] = 0; }
      }
    };
    R.stop = () => { R.done = true; };
    R.progress = () => {
      if (R.done && !R.limitHit) return 100;
      let f = 0; for (let d = 0; d < G; d++) f += pos[d] * suf[d + 1];
      return Math.min(100, 100 * f / total);
    };
    // kết quả thứ i -> mảng theo đúng thứ tự nhóm ban đầu: { hp, kind, opt }
    R.get = function (i) {
      const ch = chunks[i >>> 15], off = (i & (CH - 1)) * G, out = new Array(G);
      for (let d = 0; d < G; d++) { const g = gOrder[d]; out[g] = { hp: groups[g].hp, kind: groups[g].kind, opt: opts[depthIds[d][ch[off + d]]] }; }
      return out;
    };
    // dùng khi sắp xếp (tới 1 triệu lần): đọc thẳng các lựa chọn, không tạo object trung gian như R.get
    const mBuf = new Array(G);
    R.metrics = function (i) {
      const ch = chunks[i >>> 15], off = (i & (CH - 1)) * G;
      for (let d = 0; d < G; d++) mBuf[d] = opts[depthIds[d][ch[off + d]]];
      return metricsOf(mBuf);
    };
    // thứ tự hiển thị: mặc định xáo ngẫu nhiên
    R.finalize = function () {
      const n = R.count; R.order = new Uint32Array(n);
      for (let i = 0; i < n; i++) R.order[i] = i;
      for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = R.order[i]; R.order[i] = R.order[j]; R.order[j] = t; }
    };
    // sắp xếp theo tiêu chí: tính khóa cho tối đa 1 triệu kết quả đầu, chia nhỏ để không treo giao diện
    R.sortJob = function (crit) {
      const M = Math.min(R.count, 1e6), keyFn = SORT_KEYS[crit], keys = new Float32Array(M);
      let i = 0;
      return {
        step(n) { const end = Math.min(M, i + n); for (; i < end; i++) keys[i] = keyFn(R.metrics(R.order[i])); return i >= M; },
        progress() { return M ? 100 * i / M : 100; },
        apply() {
          const idx = new Uint32Array(M); for (let k = 0; k < M; k++) idx[k] = k;
          idx.sort((a, b) => keys[b] - keys[a]);
          const old = R.order.slice(0, M); for (let k = 0; k < M; k++) R.order[k] = old[idx[k]];
        }
      };
    };
    return R;
  }

  /* ---------- đọc lại file kế hoạch đã xuất (format "tkb-plan" v2, và bản cũ "hust-tkb-plan" v1) ----------
     Lớp có trong file TKB đang nạp thì lấy theo file TKB (thông tin mới nhất); không có thì dựng lại từ lịch lưu trong kế hoạch.
     Trả về { picks:[{hp,kind,opt}], info: Map hp->{hp,name,credits}, missing:[mã lớp], changed:[mã lớp], createdAt, source } */
  const hmToMin = t => { const m = String(t || '').match(/^(\d{1,2}):([0-5]\d)$/); return m ? +m[1] * 60 + +m[2] : NaN; };
  const byRank = choices => choices.slice().sort((a, b) => (a.rank || 0) - (b.rank || 0));
  // đọc và kiểm tra nội dung JSON; sai chỗ nào thì ném lỗi ghi rõ chỗ đó (mỗi lỗi một dòng)
  function parsePlan(text) {
    let p;
    text = String(text).replace(/^\uFEFF/, '');
    try { p = JSON.parse(text); }
    catch (e) {
      const at = /position (\d+)/.exec(e.message), line = at ? text.slice(0, +at[1]).split('\n').length : 0;
      throw new Error('Nội dung không phải JSON hợp lệ' + (line ? ', lỗi gần dòng ' + line : /end of JSON/i.test(e.message) ? ', file bị thiếu phần cuối' : '') + '.');
    }
    if (!p || (p.format !== 'tkb-plan' && p.format !== 'hust-tkb-plan')) throw new Error('Không phải file kế hoạch của app (thiếu format "tkb-plan").');
    if (p.format === 'tkb-plan' && p.school !== 'HUST') throw new Error('Đây là file kế hoạch của trường ' + (clean(p.school) || 'khác') + ', không phải HUST.');
    if (!Array.isArray(p.courses) || !p.courses.length) throw new Error('File kế hoạch không có môn nào (phần courses bị thiếu hoặc sai).');
    const errs = [], seen = new Set(), chosen = new Set(), isObj = x => !!x && typeof x === 'object' && !Array.isArray(x), isId = v => /^\d+$/.test(String(v));
    p.courses.forEach((c, i) => {
      const hp = isObj(c) ? clean(c.hp).toUpperCase() : '', where = hp ? 'Môn ' + hp + (c.kind === 'tn' ? ' (TN)' : '') : 'Môn thứ ' + (i + 1), bad = m => errs.push(where + ': ' + m);
      if (!hp) return bad('thiếu mã học phần (hp).');
      if (c.kind !== 'main' && c.kind !== 'tn') return bad('kind phải là "main" hoặc "tn".');
      if (seen.has(hp + c.kind)) return bad('bị ghi hai lần.');
      seen.add(hp + c.kind);
      if (!Array.isArray(c.choices) || !c.choices.length || !c.choices.every(isObj)) return bad('phần choices bị thiếu hoặc sai.');
      byRank(c.choices).forEach((ch, k) => {
        if (!Array.isArray(ch.classIds) || !ch.classIds.length || !ch.classIds.every(isId)) return bad('mã lớp (classIds) bị thiếu hoặc sai.');
        if (!k) ch.classIds.forEach(id => chosen.add(String(id)));
        if (!Array.isArray(ch.schedule)) return bad('lớp ' + ch.classIds.join(' + ') + ' thiếu lịch học (schedule).');
        ch.schedule.forEach(x => {
          if (!isObj(x) || !ch.classIds.map(String).includes(String(x.classId))) return bad('lịch học có mã lớp không khớp với classIds.');
          const cls = 'lớp ' + x.classId + ': ', s = hmToMin(x.start), e = hmToMin(x.end);
          if (!(Number.isInteger(+x.day) && +x.day >= 2 && +x.day <= 8)) bad(cls + 'thứ (day) phải từ 2 đến 8.');
          if (!(s < 1440 && e <= 1440)) bad(cls + 'giờ học phải có dạng "06:45".');
          else if (e <= s) bad(cls + 'giờ kết thúc phải sau giờ bắt đầu.');
          if (!Array.isArray(x.weeks) || !x.weeks.every(w => Number.isInteger(+w) && +w >= 1 && +w <= 56)) bad(cls + 'tuần học (weeks) phải là danh sách số từ 1 đến 56.');
        });
      });
    });
    if (!errs.length && Array.isArray(p.classIds)) p.classIds.forEach(id => { if (!chosen.has(String(id))) errs.push('Mã lớp ' + id + ' ở đầu file (classIds) không có trong phần courses.'); });
    if (errs.length) throw new Error([...new Set(errs)].slice(0, 6).join('\n') + (errs.length > 6 ? '\n…' : ''));
    return p;
  }
  // các buổi học ghi trong JSON của một lớp
  const planSessions = (ch, id) => ch.schedule.filter(x => String(x.classId) === String(id)).map(x =>
    makeSession(+x.day, hmToMin(x.start), hmToMin(x.end), [...new Set(x.weeks.map(Number))].sort((a, b) => a - b), clean(x.room)));

  function readPlan(data, text) {
    const p = parsePlan(text);
    const byId = data ? indexData(data).byId : new Map();
    const picks = [], info = new Map(), missing = new Set(), changed = new Set();
    p.courses.forEach(pc => {
      const hp = clean(pc.hp).toUpperCase();
      if (!info.has(hp)) info.set(hp, { hp, name: clean(pc.name), credits: +pc.credits || 0 });
      const opts = byRank(pc.choices).map(ch => makeOption(ch.classIds.map(v => {
        const id = String(v), sessions = planSessions(ch, id), known = byId.get(id);
        if (known) { if (sessions.length && schedSig(known.sessions) !== schedSig(sessions)) changed.add(id); return known; }
        missing.add(id);
        const meta = (ch.classes || []).find(k => String(k.id) === id) || {};
        return { id, hp, note: clean(meta.note), program: clean(meta.program), type: meta.type || 'KHAC', kem: clean(meta.linkedTo), tn: false, sessions };
      })));
      const opt = opts[0]; opt.alts = opts.slice(1);
      picks.push({ hp, kind: pc.kind, opt });
    });
    // cùng thứ tự với khi xếp: theo môn, trong mỗi môn TN đứng trước (kế hoạch xuất từ bản cũ để TN sau)
    const order = [...info.keys()];
    picks.sort((a, b) => order.indexOf(a.hp) - order.indexOf(b.hp) || (a.kind === 'tn' ? 0 : 1) - (b.kind === 'tn' ? 0 : 1));
    return { picks, info, missing: [...missing], changed: [...changed], createdAt: clean(p.createdAt), source: clean(p.source) };
  }

  /* ---------- mở kế hoạch để sửa tiếp ----------
     p: kết quả parsePlan. Giờ học luôn lấy theo file TKB; các lớp trùng lịch với nhau (theo file TKB hoặc theo giờ ghi trong JSON) bị hủy hết.
     Trả về { courses:[hp], picks:[{hp,kind,opt}], lost:[{hp,ids,noCourse}], clash:[{a,b,at,json}] (a, b: pick; b = null: tự trùng), changed:[mã lớp] } */
  function editPlan(data, p, ignoreWeeks) {
    const { byHp, byId } = indexData(data), courses = [], found = [], lost = [], clash = [], changed = [], cut = new Set();
    const firstHit = (A, B, anyWeek) => { for (const x of A) for (const y of B) if (x !== y && sessionsConflict(x, y, false, anyWeek)) return x; return null; };
    p.courses.forEach(pc => {
      const hp = clean(pc.hp).toUpperCase(), ch = byRank(pc.choices)[0], ids = ch.classIds.map(String), want = ids.slice().sort().join();
      if (!byHp.has(hp)) { lost.push({ hp, ids, noCourse: true }); return; }
      if (!courses.includes(hp)) courses.push(hp);
      const g = plan(data, [hp], {}).groups.find(x => x.kind === pc.kind);
      const opt = g && g.options.flatMap(o => [o, ...o.alts]).find(o => [o.ids, o.regIds].some(l => l.slice().sort().join() === want));
      if (!opt) { lost.push({ hp, ids }); return; }
      ids.forEach(id => { const ss = planSessions(ch, id); if (ss.length && schedSig(ss) !== schedSig(byId.get(id).sessions)) changed.push(id); });
      found.push({ hp, kind: pc.kind, opt, json: ids.flatMap(id => planSessions(ch, id)) });
    });
    found.forEach((a, i) => {
      const self = firstHit(a.json, a.json, false);
      if (self) { clash.push({ a, b: null, at: self, json: true }); cut.add(a); }
      found.slice(i + 1).forEach(b => {
        const real = firstHit(a.opt.sessions, b.opt.sessions, ignoreWeeks), at = real || firstHit(a.json, b.json, ignoreWeeks);
        if (at) { clash.push({ a, b, at, json: !real }); cut.add(a).add(b); }
      });
    });
    return { courses, picks: found.filter(x => !cut.has(x)), lost, clash, changed: changed.filter(id => !clash.some(c => [c.a, c.b].some(x => x && x.opt.ids.includes(id)))) };
  }

  // Khi không có cách xếp: tìm các cặp môn chỉ còn đúng 1 lựa chọn mà vẫn trùng nhau
  function diagnose(groups, st) {
    const single = groups.filter(g => g.options.length === 1), out = [];
    for (let i = 0; i < single.length; i++) for (let j = i + 1; j < single.length; j++)
      if (optionsConflict(single[i].options[0], single[j].options[0], st.adjacent, !st.interleave)) out.push([single[i], single[j]]);
    return out;
  }

  return {
    decodeBytes, parseCSV, loadRows, packData, unpackData, indexData, plan, createSearch, diagnose, metricsOf, parsePlan, readPlan, editPlan,
    parseClock, addBusy, blockedBy, layoutLanes, fmtTime, dayName, weeksText
  };
});
