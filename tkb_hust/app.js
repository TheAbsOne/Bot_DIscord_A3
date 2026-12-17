/* app.js — giao diện Xếp TKB HUST. Logic đọc dữ liệu và xếp lịch nằm ở core.js. */
(function () {
  'use strict';
  const T = window.TKB;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LS_STATE = 'tkb_state_v2', LS_DATA = 'tkb_data_v2';

  const S = {
    data: null, courses: [], skip: {}, disabled: {}, off: {},
    limit: 1000000, interleave: true, adjacent: false, sort: 'random',
    search: null, cur: 0, week: null, token: 0
  };

  /* ---------- lưu / khôi phục ---------- */
  function save() {
    try { localStorage.setItem(LS_STATE, JSON.stringify({ courses: S.courses, skip: S.skip, disabled: S.disabled, off: S.off, limit: S.limit, interleave: S.interleave, adjacent: S.adjacent })); } catch (e) { /* bỏ qua */ }
  }
  function saveData() {
    try { const d = S.data; localStorage.setItem(LS_DATA, JSON.stringify({ title: d.title, source: d.source, encoding: d.encoding, classes: d.classes, courses: d.courses, lostDiacritics: d.lostDiacritics, warn: d.warn })); }
    catch (e) { try { localStorage.removeItem(LS_DATA); } catch (e2) { /* bỏ qua */ } }
  }
  function restore() {
    try { const s = JSON.parse(localStorage.getItem(LS_STATE) || 'null'); if (s) Object.assign(S, { courses: s.courses || [], skip: s.skip || {}, disabled: s.disabled || {}, off: s.off || {}, limit: s.limit || S.limit, interleave: s.interleave !== false, adjacent: !!s.adjacent }); } catch (e) { /* bỏ qua */ }
    try { const d = JSON.parse(localStorage.getItem(LS_DATA) || 'null'); if (d && d.classes) S.data = d; } catch (e) { /* bỏ qua */ }
  }
  function resetResults() {
    S.token++; if (S.search) S.search.stop(); S.search = null; S.cur = 0; S.week = null;
    $('#progress').hidden = true; $('#results').hidden = true; setStatus('');
  }

  /* ---------- nạp file ---------- */
  async function loadFile(file) {
    setStatus('<div class="notice">Đang đọc ' + esc(file.name) + '…</div>');
    try {
      const buf = await file.arrayBuffer();
      let rows, enc = '';
      if (/\.csv$/i.test(file.name)) { const d = T.decodeBytes(buf); enc = d.encoding; rows = T.parseCSV(d.text); }
      else { const wb = XLSX.read(new Uint8Array(buf), { type: 'array' }); rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' }); }
      S.data = T.loadRows(rows, { name: file.name, encoding: enc });
      resetResults(); saveData(); save(); renderAll();
    } catch (e) { setStatus('<div class="notice err">Không đọc được file: ' + esc(e.message) + '</div>'); }
  }
  function setStatus(html) { $('#status').innerHTML = html || ''; }

  /* ---------- dữ liệu ---------- */
  function renderData() {
    const d = S.data, info = $('#dataInfo'), warn = $('#dataWarn');
    if (!d) { info.textContent = 'Chưa nạp dữ liệu'; warn.innerHTML = ''; return; }
    info.textContent = `${d.title || d.source} · ${d.classes.length} lớp · ${d.courses.length} học phần`;
    let w = '';
    if (d.lostDiacritics) w += '<div class="notice">File này đã mất dấu tiếng Việt (tên môn, ghi chú hiện dấu "?"). Mã lớp và giờ học vẫn đúng. Nên dùng file .xlsx gốc của trường.</div>';
    if (d.warn && d.warn.noTime) w += `<div class="notice">${d.warn.noTime} dòng chưa có lịch cụ thể (đồ án, học online…) nên không đưa vào xếp lịch.</div>`;
    warn.innerHTML = w;
  }

  /* ---------- môn học ---------- */
  const courseMap = () => new Map((S.data ? S.data.courses : []).map(c => [c.hp, c]));
  /* gợi ý mã học phần: tự làm, chỉ hiện tối đa SUG_MAX môn khớp nhất (thay cho <datalist> của trình duyệt, vốn khựng khi có >1000 mục) */
  const SUG_MAX = 8;
  let sugIdx = [], sugItems = [], sugActive = -1;
  const fold = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd');
  function buildSuggest() {
    sugIdx = (S.data ? S.data.courses : []).map(c => ({ hp: c.hp, name: c.name, credits: c.credits, h: c.hp.toLowerCase(), n: fold(c.name) }));
    hideSug();
  }
  function findSug(text) {
    const q = fold(text.trim()); if (!q) return [];
    const have = new Set(S.courses), hit = [];
    for (const c of sugIdx) {
      if (have.has(c.hp)) continue;
      const sc = c.h.startsWith(q) ? 0 : c.h.includes(q) ? 1 : c.n.startsWith(q) ? 2 : c.n.includes(' ' + q) ? 3 : c.n.includes(q) ? 4 : -1;
      if (sc >= 0) hit.push([sc, c]);
    }
    hit.sort((a, b) => a[0] - b[0] || (a[1].hp < b[1].hp ? -1 : a[1].hp > b[1].hp ? 1 : 0));
    return hit.slice(0, SUG_MAX).map(x => x[1]);
  }
  function renderSug() {
    const v = $('#addCode').value;
    sugItems = /[,;]/.test(v) ? [] : findSug(v);       // đang gõ nhiều mã thì không gợi ý
    sugActive = -1;
    if (!sugItems.length) return hideSug();
    $('#sugList').innerHTML = sugItems.map((c, i) => `<li role="option" id="sug${i}" data-i="${i}"><b>${esc(c.hp)}</b><span class="sn">${esc(c.name)}</span><span class="sc">${c.credits} tc</span></li>`).join('');
    $('#sugList').hidden = false; $('#addCode').setAttribute('aria-expanded', 'true');
  }
  function hideSug() {
    const box = $('#sugList'), inp = $('#addCode'); if (!box || !inp) return;
    box.hidden = true; sugItems = []; sugActive = -1;
    inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant');
  }
  function moveSug(d) {
    if (!sugItems.length) return;
    sugActive = (sugActive + d + sugItems.length + (sugActive < 0 && d < 0 ? 1 : 0)) % sugItems.length;
    document.querySelectorAll('#sugList li').forEach((li, i) => li.classList.toggle('on', i === sugActive));
    const li = $('#sug' + sugActive); $('#addCode').setAttribute('aria-activedescendant', li.id);
  }
  function pickSug(i) {
    const c = sugItems[i]; if (!c) return;
    hideSug(); addCourses(c.hp); $('#addCode').focus();
  }
  const planState = () => ({ disabled: S.disabled, skip: S.skip, off: S.off });
  function sessionText(sessions) {
    return sessions.slice().sort((a, b) => a.day - b.day || a.s - b.s).map(s => `${T.dayName(s.day)} ${T.fmtTime(s.s)}–${T.fmtTime(s.e)}`).join(' · ');
  }
  function weeksText(list) {
    const w = [...new Set(list)].sort((a, b) => a - b), out = [];
    for (let i = 0; i < w.length;) { let j = i; while (j + 1 < w.length && w[j + 1] === w[j] + 1) j++; out.push(j > i ? w[i] + '-' + w[j] : '' + w[i]); i = j + 1; }
    return out.join(',');
  }
  const TYPE_ORDER = { 'LT+BT': 0, LT: 1, BT: 2, TN: 3, KHAC: 4 };
  function renderCourses() {
    const box = $('#courses');
    if (!S.data) { box.innerHTML = ''; $('#credits').textContent = ''; return; }
    const idx = T.indexData(S.data), cm = courseMap();
    const pl = T.plan(S.data, S.courses, planState());
    let credits = 0;
    box.innerHTML = S.courses.map(hp => {
      const c = cm.get(hp), pc = pl.perCourse[hp], all = idx.byHp.get(hp) || [];
      if (c && !S.skip[hp]) credits += c.credits;
      let badge;
      if (!c) badge = '<span class="badge err">không có trong file</span>';
      else if (S.skip[hp]) badge = '<span class="badge">đang bỏ qua</span>';
      else {
        const n = pc.options, t = pc.tnOptions;
        const none = pl.notes.some(x => x.hp === hp && x.t === 'noSchedule');
        badge = none ? '<span class="badge err">chưa có lịch học</span>' : `<span class="badge${n || t ? '' : ' err'}">${n} lịch${t ? ' + ' + t + ' TN' : ''}</span>`;
        if (pc.tn && !t && !none) badge += ' <span class="badge warn" title="Môn có thí nghiệm; lịch TN chưa có trong file">TN</span>';
      }
      const classes = all.slice().sort((a, b) => (TYPE_ORDER[a.type] - TYPE_ORDER[b.type]) || (+a.id - +b.id));
      const rows = classes.map(k => {
        const has = k.sessions.length > 0;
        return `<div class="cls${has ? '' : ' dim'}"><label><input type="checkbox" data-cls="${esc(k.id)}"${(!S.disabled[k.id] && has) ? ' checked' : ''}${has ? '' : ' disabled'}>
          <span><b>${esc(k.id)}</b> <span class="badge">${esc(k.type === 'KHAC' ? 'khác' : k.type)}</span>
          ${has ? esc(sessionText(k.sessions)) : '<i>chưa có lịch</i>'}
          <span class="muted small">${has ? ' · tuần ' + esc(weeksText(k.sessions.flatMap(s => s.weeks))) : ''}${k.note ? ' · ' + esc(k.note) : ''}${k.program ? ' · ' + esc(k.program) : ''}${k.kem && k.kem !== k.id ? ' · kèm ' + esc(k.kem) : ''}</span></span></label></div>`;
      }).join('');
      return `<details data-hp="${esc(hp)}"><summary><span class="cc">${esc(hp)}</span><span class="cn">${esc(c ? c.name : '')}</span>${badge}<button class="x" data-rm="${esc(hp)}" title="Bỏ môn này">×</button></summary>
        <div class="ctl"><button type="button" data-all="${esc(hp)}">Chọn tất cả lớp</button><button type="button" data-none="${esc(hp)}">Bỏ chọn tất cả</button>
        <label class="check"><input type="checkbox" data-skip="${esc(hp)}"${S.skip[hp] ? ' checked' : ''}> Tạm bỏ qua môn này</label></div>${rows}</details>`;
    }).join('');
    $('#credits').textContent = S.courses.length ? `Tổng: ${credits} tín chỉ, ${S.courses.filter(h => !S.skip[h]).length}/${S.courses.length} môn đang xếp` : 'Chưa chọn môn nào.';
  }
  function keepOpen(fn) {
    const open = [...document.querySelectorAll('#courses details[open]')].map(d => d.dataset.hp);
    fn();
    document.querySelectorAll('#courses details').forEach(d => { if (open.includes(d.dataset.hp)) d.open = true; });
  }
  function addCourses(raw) {
    const msg = $('#addMsg');
    if (!S.data) { msg.textContent = 'Hãy nạp file TKB trước.'; return; }
    const cm = courseMap(), text = String(raw || '').trim().toUpperCase();
    let codes = cm.has(text) ? [text] : text.split(/[\s,;\-–]+/).filter(Boolean);
    const bad = [], dup = []; let added = 0;
    codes.forEach(hp => {
      if (!cm.has(hp)) bad.push(hp); else if (S.courses.includes(hp)) dup.push(hp); else { S.courses.push(hp); added++; }
    });
    msg.textContent = [bad.length ? 'Không có học phần: ' + bad.join(', ') : '', dup.length ? 'Đã có: ' + dup.join(', ') : ''].filter(Boolean).join(' · ');
    if (added) { $('#addCode').value = ''; resetResults(); save(); renderCourses(); }
  }

  /* ---------- buổi nghỉ ---------- */
  const DAYS = [2, 3, 4, 5, 6, 7, 8];
  function renderOff() {
    $('#offTable').innerHTML = '<tr><th></th><th>Sáng</th><th>Chiều</th></tr>' + DAYS.map(d =>
      `<tr><th>${T.dayName(d)}</th>${['S', 'C'].map(h => `<td><input type="checkbox" data-off="${d}${h}"${S.off[d + h] ? ' checked' : ''}></td>`).join('')}</tr>`).join('');
  }
  function renderSettings() {
    $('#lim').value = String(S.limit); $('#optWeek').checked = S.interleave; $('#optAdj').checked = S.adjacent;
  }

  /* ---------- thông báo cho từng môn ---------- */
  function notesHTML(pl) {
    const cm = courseMap(), nm = hp => `<b>${esc(hp)}</b>${cm.get(hp) ? ' (' + esc(cm.get(hp).name) + ')' : ''}`;
    const by = t => pl.notes.filter(n => n.t === t);
    const list = t => by(t).map(n => nm(n.hp)).join(', ');
    let h = '';
    if (by('missing').length) h += `<div class="notice err">Không có học phần trong file: ${list('missing')}.</div>`;
    if (by('noSchedule').length) h += `<div class="notice">Môn ${list('noSchedule')} không có lớp LT/BT/TN nào có lịch cụ thể nên bị bỏ qua.</div>`;
    if (by('tnNoClass').length) h += `<div class="notice">Môn ${list('tnNoClass')} có yêu cầu thí nghiệm nhưng file chưa có lớp TN. Lịch TN thường được cập nhật muộn hơn.</div>`;
    by('allUnchecked').forEach(n => { h += `<div class="notice err">Không có cách chọn lớp ${n.kind === 'tn' ? 'TN' : 'LT/BT'} của môn ${nm(n.hp)} do tất cả các lớp đã bị bỏ chọn.</div>`; });
    by('offConflict').forEach(n => { h += `<div class="notice err">Tất cả các lớp ${n.kind === 'tn' ? 'TN' : 'LT/BT'} được chọn của môn ${nm(n.hp)} đều trùng vào các buổi nghỉ.</div>`; });
    if (by('selfConflict').length) h += `<div class="notice err">Môn ${list('selfConflict')}: lớp LT và BT đi kèm trùng lịch nhau nên không chọn được.</div>`;
    return h;
  }

  /* ---------- xếp lịch ---------- */
  function run() {
    if (!S.data) return setStatus('<div class="notice err">Hãy nạp file TKB trước.</div>');
    if (!S.courses.filter(h => !S.skip[h]).length) return setStatus('<div class="notice err">Chưa có môn nào để xếp.</div>');
    resetResults();
    const my = S.token;
    const pl = T.plan(S.data, S.courses, planState());
    const notes = notesHTML(pl);
    if (!pl.groups.length) return setStatus(notes + '<div class="notice err">Không có môn nào đủ điều kiện để xếp.</div>');
    if (pl.groups.some(g => !g.options.length)) return setStatus(notes + '<div class="notice err">Không thể xếp vì có môn không còn lớp nào để chọn.</div>');
    setStatus(notes);
    $('#runBtn').disabled = true;
    const s = S.search = T.createSearch(pl.groups, { limit: S.limit, interleave: S.interleave, adjacent: S.adjacent });
    s.plan = pl; s.notesHtml = notes;
    if (s.error) { setStatus(notes + `<div class="notice err">${esc(s.error)}</div>`); $('#runBtn').disabled = false; return; }
    $('#progress').hidden = false;
    const tick = () => {
      if (my !== S.token) return;
      s.step(150000);
      if (s.done) return finish(s, my);
      $('#barFill').style.width = s.progress().toFixed(2) + '%';
      $('#progText').textContent = `Đang tìm… ${s.progress().toFixed(2)}% · đã có ${s.count.toLocaleString('vi-VN')} kết quả`;
      if (s.count > 1e7) $('#progText').textContent += ' — quá nhiều kết quả có thể gây tràn bộ nhớ!';
      setTimeout(tick, 5);
    };
    setTimeout(tick, 20);
  }
  function finish(s, my) {
    if (my !== S.token) return;
    $('#runBtn').disabled = false; $('#progress').hidden = true;
    s.finalize();
    let msg = s.notesHtml;
    if (s.limitHit) msg += '<div class="notice">Đã dừng tìm kiếm vì đạt giới hạn số kết quả. Nâng giới hạn ở mục "Cài đặt nâng cao" để tìm thêm.</div>';
    else if (s.stoppedByUser) msg += '<div class="notice">Đã dừng tìm kiếm theo yêu cầu.</div>';
    if (!s.count && s.stoppedByUser) { setStatus(msg + '<div class="notice err">Chưa tìm thấy cách sắp xếp nào trước khi dừng. Hãy chạy lại và chờ lâu hơn.</div>'); $('#results').hidden = true; return; }
    if (!s.count) {
      const d = T.diagnose(s.groups, { adjacent: S.adjacent, interleave: S.interleave });
      if (d.length) d.forEach(([a, b]) => { msg += `<div class="notice err">Môn <b>${esc(a.hp)}</b> và môn <b>${esc(b.hp)}</b> chỉ còn một lựa chọn mỗi môn và hai lựa chọn này trùng lịch nhau, nên không thể xếp.</div>`; });
      else msg += '<div class="notice err">Không có cách sắp xếp nào không trùng lịch. Hãy bỏ bớt môn, bỏ bớt buổi nghỉ hoặc chọn thêm lớp.</div>';
      setStatus(msg); $('#results').hidden = true; return;
    }
    setStatus(msg);
    S.cur = 0; S.week = null; S.sort = 'random'; $('#sortSel').value = 'random';
    $('#results').hidden = false; renderResult();
  }
  function applySort(crit) {
    const s = S.search; if (!s || !s.count) return;
    S.sort = crit;
    if (crit === 'random') { s.finalize(); S.cur = 0; S.week = null; renderResult(); return; }
    const my = S.token, job = s.sortJob(crit);
    $('#sortSel').disabled = true;
    const tick = () => {
      if (my !== S.token) return;
      const done = job.step(30000);
      $('#pInfo').textContent = `Đang sắp xếp… ${job.progress().toFixed(0)}%`;
      if (!done) return void setTimeout(tick, 5);
      job.apply(); $('#sortSel').disabled = false; S.cur = 0; S.week = null; renderResult();
    };
    setTimeout(tick, 10);
  }

  /* ---------- hiển thị kết quả ---------- */
  function hue(hp) { let h = 0; for (const ch of hp) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; }
  function renderResult() {
    const s = S.search; if (!s || !s.count) return;
    const n = s.count;
    S.cur = Math.max(0, Math.min(n - 1, S.cur));
    $('#total').innerHTML = `Tổng số cách chọn môn học: <b>${n.toLocaleString('vi-VN')}</b>${s.limitHit ? ' <span class="badge warn">đạt giới hạn</span>' : ''}`;
    $('#pInfo').textContent = `Kết quả ${(S.cur + 1).toLocaleString('vi-VN')} / ${n.toLocaleString('vi-VN')}`;
    $('#pFirst').disabled = $('#pPrev').disabled = S.cur === 0; $('#pNext').disabled = S.cur >= n - 1;
    const picks = s.get(s.order[S.cur]), cm = courseMap();
    const m = T.metricsOf(picks.map(p => p.opt));
    const all = picks.flatMap(p => p.opt.sessions), count = new Map();
    all.forEach(x => x.weeks.forEach(w => count.set(w, (count.get(w) || 0) + 1)));
    const weeks = [...count.keys()].sort((a, b) => a - b);
    if (S.week === null || !count.has(S.week)) { let best = weeks[0]; weeks.forEach(w => { if (count.get(w) > count.get(best)) best = w; }); S.week = best; }
    const wk = S.week, sess = all.filter(x => x.weeks.includes(wk));
    const PPM = 0.75, start = 6 * 60 + 30, end = Math.max(18 * 60, ...sess.map(x => Math.ceil(x.e / 60) * 60));
    const days = DAYS.filter(d => d !== 8 || sess.some(x => x.day === 8)), H = (end - start) * PPM;
    let grid = `<div class="tt" style="grid-template-columns:44px repeat(${days.length},1fr);--hh:${60 * PPM}px"><div class="h" style="border-left:0"></div>${days.map(d => `<div class="h">${T.dayName(d)}</div>`).join('')}`;
    let tl = ''; for (let t = Math.ceil(start / 60) * 60; t <= end; t += 60) tl += `<span style="top:${(t - start) * PPM}px">${String(t / 60).padStart(2, '0')}:00</span>`;
    grid += `<div class="tl" style="height:${H}px">${tl}</div>`;
    days.forEach(d => {
      grid += `<div class="dc" style="height:${H}px">` + sess.filter(x => x.day === d).map(x => {
        const c = cm.get(x.hp);
        return `<div class="blk" style="top:${(x.s - start) * PPM}px;height:${(x.e - x.s) * PPM - 1}px;--h:${hue(x.hp)}" title="${esc(x.hp + ' ' + (c ? c.name : '') + ' · lớp ' + x.classId + ' · ' + T.fmtTime(x.s) + '–' + T.fmtTime(x.e))}"><b>${esc(x.hp)}</b> ${esc(x.type === 'KHAC' ? '' : x.type)}<br>${esc(x.classId)}${x.room ? ' · ' + esc(x.room) : ''}<br>${T.fmtTime(x.s)}–${T.fmtTime(x.e)}</div>`;
      }).join('') + '</div>';
    });
    grid += '</div>';
    const hrs = v => (v / 60).toFixed(1).replace('.0', '') + 'h';
    const chips = `<div class="chips"><span class="chip">${m.daysOff} ngày nghỉ (T2–CN)</span><span class="chip">${m.halfOff} buổi nghỉ</span><span class="chip">học sáng ${hrs(m.morningMin)}</span><span class="chip">học chiều ${hrs(m.afternoonMin)}</span></div>`;
    const list = picks.map(p => `<div class="pick"><b>${esc(p.hp)}${p.kind === 'tn' ? ' (TN)' : ''}</b><span>${esc(p.opt.ids.join(' + '))} <span class="muted">${esc(sessionText(p.opt.sessions))}${p.opt.alts.length ? ' · cùng lịch: ' + esc(p.opt.alts.map(a => a.ids.join('+')).join(', ')) : ''}</span></span></div>`).join('');
    $('#viewer').innerHTML = `<div class="vtools"><label>Xem tuần <select id="weekSel">${weeks.map(w => `<option value="${w}"${w === wk ? ' selected' : ''}>${w} (${count.get(w)} buổi)</option>`).join('')}</select></label><span class="sp"></span><button id="copyBtn" type="button">Sao chép danh sách lớp</button><button id="expBtn" type="button" title="Tải file kế hoạch đăng ký cho tool đăng ký lớp">Xuất kế hoạch (.json)</button><button id="expCopyBtn" type="button" title="Sao chép nội dung kế hoạch để dán vào tool đăng ký lớp">Sao chép JSON</button></div>${chips}${grid}<div class="small muted">Chỉ hiện các buổi diễn ra trong tuần đã chọn.</div><div style="margin-top:8px">${list}</div>`;
    $('#viewer').dataset.codes = picks.map(p => `${p.hp}${p.kind === 'tn' ? ' (TN)' : ''}: ${p.opt.ids.join(' + ')}`).join('\n');
  }
  /* ---------- xuất kế hoạch đăng ký (JSON cho tool đăng ký lớp) ---------- */
  function buildPlan() {
    const s = S.search; if (!s || !s.count) return null;
    const picks = s.get(s.order[S.cur]), cm = courseMap();
    const choice = (o, rank) => ({
      rank,
      classIds: o.ids.slice(),
      classes: o.classes.map(k => ({ id: k.id, type: k.type, linkedTo: k.kem && k.kem !== k.id ? k.kem : null })),
      schedule: o.sessions.map(x => ({ classId: x.classId, day: x.day, start: T.fmtTime(x.s), end: T.fmtTime(x.e), periods: null, weeks: [...new Set(x.weeks)].sort((a, b) => a - b), room: x.room || '' }))
    });
    const courses = picks.map(p => {
      const c = cm.get(p.hp);
      return { hp: p.hp, name: c ? c.name : '', credits: c ? c.credits : 0, kind: p.kind === 'tn' ? 'tn' : 'main', choices: [p.opt].concat(p.opt.alts).map((o, i) => choice(o, i + 1)) };
    });
    return {
      format: 'tkb-plan', version: 2, school: 'HUST',
      createdAt: new Date().toISOString(),
      source: S.data.title || S.data.source || '',
      about: 'courses[].choices xếp theo ưu tiên: rank 1 là lớp trong phương án đã chọn, các rank sau có cùng lịch học và có thể thay thế. day: 2..7 = Thứ 2..Thứ 7, 8 = Chủ nhật. Giờ dạng HH:MM (null nếu chưa biết giờ của tiết; khi đó dùng periods), weeks là các tuần học, null nếu file nguồn không ghi.',
      classIds: courses.flatMap(c => c.choices[0].classIds),
      courses
    };
  }
  function planJSON(plan) {
    // mảng số/chuỗi ngắn gọn trên một dòng cho dễ đọc
    return JSON.stringify(plan, null, 2).replace(/\[\s*((?:"[^"\n]*"|-?\d+)(?:\s*,\s*(?:"[^"\n]*"|-?\d+))*)\s*\]/g, (m, g) => '[' + g.split(/\s*,\s*/).join(', ') + ']');
  }
  function downloadText(name, text) {
    const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  function planFileName() {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    return `tkb-plan_HUST_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); } catch (e) { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); } catch (e2) { /* bỏ qua */ } a.remove(); }
  }

  /* ---------- sự kiện ---------- */
  function bind() {
    const fi = $('#fileInput'), drop = $('#drop');
    drop.addEventListener('click', e => { if (e.target !== fi) fi.click(); });
    fi.addEventListener('change', () => { if (fi.files[0]) loadFile(fi.files[0]); fi.value = ''; });
    ['dragover', 'dragenter'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
    document.addEventListener('drop', e => { const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) loadFile(f); });

    $('#addBtn').addEventListener('click', () => addCourses($('#addCode').value));
    const ac = $('#addCode');
    ac.addEventListener('input', renderSug);
    ac.addEventListener('focus', () => { if (ac.value) renderSug(); });
    ac.addEventListener('blur', hideSug);
    ac.addEventListener('keydown', e => {
      if (e.isComposing) return;                       // đang gõ dấu tiếng Việt
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (sugItems.length) { e.preventDefault(); moveSug(e.key === 'ArrowDown' ? 1 : -1); }
        else if (e.key === 'ArrowDown') renderSug();
      } else if (e.key === 'Enter') {
        if (sugActive >= 0) { e.preventDefault(); pickSug(sugActive); } else { hideSug(); addCourses(ac.value); }
      } else if (e.key === 'Escape') hideSug();
    });
    $('#sugList').addEventListener('mousedown', e => { e.preventDefault(); const li = e.target.closest('li'); if (li) pickSug(+li.dataset.i); });

    const box = $('#courses');
    box.addEventListener('click', e => {
      const rm = e.target.closest('[data-rm]');
      if (rm) { e.preventDefault(); S.courses = S.courses.filter(h => h !== rm.dataset.rm); resetResults(); save(); renderCourses(); return; }
      const setAll = (hp, on) => { ((T.indexData(S.data).byHp.get(hp)) || []).forEach(c => { if (on) delete S.disabled[c.id]; else S.disabled[c.id] = true; }); resetResults(); save(); keepOpen(renderCourses); };
      if (e.target.dataset.all) setAll(e.target.dataset.all, true);
      if (e.target.dataset.none) setAll(e.target.dataset.none, false);
    });
    box.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.cls) { if (t.checked) delete S.disabled[t.dataset.cls]; else S.disabled[t.dataset.cls] = true; }
      else if (t.dataset.skip) { if (t.checked) S.skip[t.dataset.skip] = true; else delete S.skip[t.dataset.skip]; }
      else return;
      resetResults(); save(); keepOpen(renderCourses);
    });
    $('#offTable').addEventListener('change', e => { const k = e.target.dataset.off; if (!k) return; if (e.target.checked) S.off[k] = true; else delete S.off[k]; resetResults(); save(); keepOpen(renderCourses); });
    $('#lim').addEventListener('change', e => { S.limit = +e.target.value; save(); });
    $('#optWeek').addEventListener('change', e => { S.interleave = e.target.checked; resetResults(); save(); });
    $('#optAdj').addEventListener('change', e => { S.adjacent = e.target.checked; resetResults(); save(); });
    $('#themeBtn').addEventListener('click', () => applyTheme(THEMES[(THEMES.indexOf(document.documentElement.dataset.theme) + 1) % THEMES.length]));
    $('#resetBtn').addEventListener('click', onResetClick);
    $('#resetBtn').addEventListener('blur', () => { if (resetTimer) { clearTimeout(resetTimer); resetTimer = 0; $('#resetBtn').textContent = '↺ Đặt lại'; $('#resetBtn').classList.remove('danger'); } });
    $('#runBtn').addEventListener('click', run);
    $('#stopBtn').addEventListener('click', () => { if (S.search) { S.search.stoppedByUser = true; S.search.stop(); } });

    $('#sortSel').addEventListener('change', e => applySort(e.target.value));
    $('#pFirst').addEventListener('click', () => { S.cur = 0; S.week = null; renderResult(); });
    $('#pPrev').addEventListener('click', () => { S.cur--; S.week = null; renderResult(); });
    $('#pNext').addEventListener('click', () => { S.cur++; S.week = null; renderResult(); });
    $('#viewer').addEventListener('change', e => { if (e.target.id === 'weekSel') { S.week = +e.target.value; renderResult(); } });
    const flash = (btn, text) => { const old = btn.textContent; btn.textContent = text; setTimeout(() => { btn.textContent = old; }, 1500); };
    $('#viewer').addEventListener('click', async e => {
      const id = e.target.id;
      if (id === 'copyBtn') { await copyText($('#viewer').dataset.codes || ''); flash(e.target, 'Đã sao chép'); }
      else if (id === 'expBtn') { const p = buildPlan(); if (p) { downloadText(planFileName(), planJSON(p)); flash(e.target, 'Đã tải xuống'); } }
      else if (id === 'expCopyBtn') { const p = buildPlan(); if (p) { await copyText(planJSON(p)); flash(e.target, 'Đã sao chép'); } }
    });
  }

  /* ---------- giao diện: OLED / Dark / Light ---------- */
  const THEMES = ['oled', 'dark', 'light'], THEME_LABEL = { oled: '● OLED', dark: '◐ Dark', light: '○ Light' };
  function applyTheme(t) {
    if (!THEMES.includes(t)) t = 'oled';
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('tkb_theme', t); } catch (e) { /* bỏ qua */ }
    $('#themeBtn').textContent = THEME_LABEL[t];
  }

  /* ---------- đặt lại về mặc định (bấm 2 lần để xác nhận) ---------- */
  function resetAll() {
    resetResults();
    Object.assign(S, { data: null, courses: [], skip: {}, disabled: {}, off: {}, limit: 1000000, interleave: true, adjacent: false, sort: 'random' });
    try { localStorage.removeItem(LS_STATE); localStorage.removeItem(LS_DATA); } catch (e) { /* bỏ qua */ }
    $('#addCode').value = ''; $('#addMsg').textContent = ''; hideSug();
    $('#runBtn').disabled = false; $('#sortSel').disabled = false; $('#sortSel').value = 'random';
    renderAll();
  }
  let resetTimer = 0;
  function onResetClick() {
    const b = $('#resetBtn');
    if (resetTimer) { clearTimeout(resetTimer); resetTimer = 0; b.textContent = '↺ Đặt lại'; b.classList.remove('danger'); resetAll(); return; }
    b.textContent = 'Bấm lại để xóa hết'; b.classList.add('danger');
    resetTimer = setTimeout(() => { resetTimer = 0; b.textContent = '↺ Đặt lại'; b.classList.remove('danger'); }, 3000);
  }

  function renderAll() { renderData(); buildSuggest(); renderCourses(); renderOff(); renderSettings(); }
  restore(); bind(); renderAll(); applyTheme(document.documentElement.dataset.theme);
  window.__TKB_APP = { S, loadFile, run, addCourses, finish, buildPlan, planJSON, findSug };   // để kiểm thử
})();
