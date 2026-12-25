/* app.js — giao diện Xếp TKB HUST. Logic đọc dữ liệu và xếp lịch nằm ở core.js. */
(function () {
  'use strict';
  const T = window.TKB;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LS_STATE = 'tkb_state_v2', LS_DATA = 'tkb_data_v2';

  const S = {
    data: null, courses: [], skip: {}, disabled: {}, off: {}, busy: [], manual: {}, tab: 'auto',
    limit: 1000000, interleave: true, adjacent: false,
    ran: false, ranSort: 'random',                 // tab gợi ý đã xếp với danh sách môn hiện tại chưa (để tự xếp lại khi đổi giờ bận)
    search: null, cur: 0, week: null, token: 0
  };

  /* ---------- lưu / khôi phục ---------- */
  function save() {
    try { localStorage.setItem(LS_STATE, JSON.stringify({ courses: S.courses, skip: S.skip, disabled: S.disabled, off: S.off, busy: S.busy, manual: S.manual, tab: S.tab, limit: S.limit, interleave: S.interleave, adjacent: S.adjacent })); } catch (e) { /* bỏ qua */ }
  }
  function saveData() {
    try { localStorage.setItem(LS_DATA, JSON.stringify(T.packData(S.data))); return true; }
    catch (e) { try { localStorage.removeItem(LS_DATA); } catch (e2) { /* bỏ qua */ } return false; }
  }
  function restore() {
    try { const s = JSON.parse(localStorage.getItem(LS_STATE) || 'null'); if (s) Object.assign(S, { courses: s.courses || [], skip: s.skip || {}, disabled: s.disabled || {}, off: s.off || {}, busy: s.busy || [], manual: s.manual || {}, tab: s.tab === 'manual' ? 'manual' : 'auto', limit: s.limit || S.limit, interleave: s.interleave !== false, adjacent: !!s.adjacent }); } catch (e) { /* bỏ qua */ }
    try { const d = JSON.parse(localStorage.getItem(LS_DATA) || 'null'); if (d && d.classes) S.data = T.unpackData(d); } catch (e) { /* bỏ qua */ }
  }
  function resetResults() {
    S.token++; if (S.search) S.search.stop(); S.search = null; S.cur = 0; S.week = null; S.ran = false;
    // mở lại các nút bị khóa khi đang tìm / đang sắp xếp (nếu bị ngắt giữa chừng thì finish() không chạy)
    $('#runBtn').disabled = false; $('#sortSel').disabled = false; $('#barFill').style.width = '0';
    $('#progress').hidden = true; $('#results').hidden = true; setStatus(''); syncPreview();
  }

  /* ---------- nạp file ---------- */
  async function loadFile(file) {
    const say = h => { $('#fileStatus').innerHTML = h; };
    say('<div class="notice">Đang đọc ' + esc(file.name) + '…</div>');
    try {
      const buf = await file.arrayBuffer();
      let rows;
      if (/\.csv$/i.test(file.name)) rows = T.parseCSV(T.decodeBytes(buf));
      else { const wb = XLSX.read(buf, { sheets: 0 }); rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' }); }
      S.data = T.loadRows(rows, file.name);
      say(saveData() ? '' : '<div class="notice">Trình duyệt không đủ chỗ để nhớ file này, lần sau mở app bạn cần nạp lại file.</div>');
      resetResults(); save(); renderAll(); applyPending();
    } catch (e) { say('<div class="notice err">Không đọc được file: ' + esc(e.message) + '</div>'); }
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
  // Map mã HP -> môn, dựng lại chỉ khi đổi file TKB (trước đây dựng lại mỗi lần vẽ, ~vài nghìn môn)
  let cmFor = undefined, cmMap = new Map();
  const courseMap = () => {
    if (cmFor !== S.data) { cmFor = S.data; cmMap = new Map((S.data ? S.data.courses : []).map(c => [c.hp, c])); }
    return cmMap;
  };
  // thông tin môn: ưu tiên file TKB, không có thì lấy từ kế hoạch đang xem
  const courseInfo = hp => courseMap().get(hp) || (S.search && S.search.info && S.search.info.get(hp)) || null;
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
  const planState = () => ({ disabled: S.disabled, skip: S.skip, off: S.tab === 'auto' ? S.off : {}, busy: S.busy });   // buổi nghỉ chỉ dùng cho tab gợi ý
  function sessionText(sessions) {
    return sessions.slice().sort((a, b) => a.day - b.day || a.s - b.s).map(s => `${T.dayName(s.day)} ${T.fmtTime(s.s)}–${T.fmtTime(s.e)}`).join(' · ');
  }
  const TYPE_ORDER = { TN: 0, 'LT+BT': 1, LT: 2, BT: 3, TH: 4, TT: 5, KHAC: 6 };
  // thứ tự hiện lớp: TN trước, rồi LT+BT, rồi từng lớp LT với các lớp BT/TH của nó ngay bên dưới -> [{ k, sub }]
  function classTree(all, attach) {
    const child = new Set(), out = [], byId = (a, b) => +a.id - +b.id;
    all.forEach(k => (attach.get(k.id) || []).forEach(b => { if (b.hp === k.hp) child.add(b); }));
    all.filter(k => !child.has(k)).sort((a, b) => (TYPE_ORDER[a.type] - TYPE_ORDER[b.type]) || byId(a, b)).forEach(k => {
      out.push({ k, sub: false });
      (attach.get(k.id) || []).filter(b => child.has(b)).sort(byId).forEach(b => out.push({ k: b, sub: true }));
    });
    return out;
  }
  // vẽ lại danh sách môn, giữ nguyên các môn đang mở
  function renderCourses() {
    const box = $('#courses'), open = [...box.querySelectorAll('details[open]')].map(d => d.dataset.hp);
    if (!S.data) { box.innerHTML = ''; $('#credits').textContent = ''; renderManual(); return; }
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
        const n = pc.options, t = pc.tnOptions, hasTN = pl.groups.some(g => g.hp === hp && g.kind === 'tn');
        const none = pl.notes.some(x => x.hp === hp && x.t === 'noSchedule');
        badge = none ? '<span class="badge err">chưa có lịch học</span>' : `<span class="badge${pl.groups.some(g => g.hp === hp && !g.options.length) ? ' err' : ''}">${n} lịch${hasTN ? ' + ' + t + ' TN' : ''}</span>`;
        if (pc.tn && !hasTN && !none) badge += ' <span class="badge warn" title="Môn có thí nghiệm; lịch TN chưa có trong file">TN</span>';
      }
      const rows = classTree(all, idx.attach).map(({ k, sub }) => {
        const has = k.sessions.length > 0;
        return `<div class="cls${sub ? ' sub' : ''}${has ? '' : ' dim'}"><label><input type="checkbox" data-cls="${esc(k.id)}"${(!S.disabled[k.id] && has) ? ' checked' : ''}${has ? '' : ' disabled'}>
          <span><b>${esc(k.id)}</b> <span class="badge">${esc(typeName(k.type))}</span>
          ${has ? esc(sessionText(k.sessions)) : '<i>chưa có lịch</i>'}
          <span class="muted small">${has ? ' · tuần ' + esc(T.weeksText(k.sessions.flatMap(s => s.weeks))) : ''}${k.note ? ' · ' + esc(k.note) : ''}${k.program ? ' · ' + esc(k.program) : ''}${k.kem && k.kem !== k.id ? ' · kèm ' + esc(k.kem) : ''}</span></span></label></div>`;
      }).join('');
      return `<details data-hp="${esc(hp)}"${open.includes(hp) ? ' open' : ''}><summary><span class="cc">${esc(hp)}</span><span class="cn">${esc(c ? c.name : '')}</span>${badge}<button class="x" data-rm="${esc(hp)}" title="Bỏ môn này">×</button></summary>
        <div class="ctl"><button type="button" data-all="${esc(hp)}">Chọn tất cả lớp</button><button type="button" data-none="${esc(hp)}">Bỏ chọn tất cả</button>
        <label class="check"><input type="checkbox" data-skip="${esc(hp)}"${S.skip[hp] ? ' checked' : ''}> Tạm bỏ qua môn này</label></div>${rows}</details>`;
    }).join('');
    $('#credits').textContent = S.courses.length ? `Tổng: ${credits} tín chỉ, ${S.courses.filter(h => !S.skip[h]).length}/${S.courses.length} môn đang xếp` : 'Chưa chọn môn nào.';
    renderManual();
  }
  // danh sách môn / lớp / cài đặt vừa đổi: bỏ kết quả cũ, lưu và vẽ lại
  function refresh() { resetResults(); save(); renderCourses(); }
  function addCourses(raw) {
    const msg = $('#addMsg');
    if (!S.data) { msg.textContent = 'Hãy nạp file TKB trước.'; return; }
    const cm = courseMap(), text = String(raw || '').trim().toUpperCase();
    const codes = cm.has(text) ? [text] : text.split(/[\s,;\-–]+/).filter(Boolean);
    const bad = [], dup = []; let added = 0;
    codes.forEach(hp => {
      if (!cm.has(hp)) bad.push(hp); else if (S.courses.includes(hp)) dup.push(hp); else { S.courses.push(hp); added++; }
    });
    msg.textContent = [bad.length ? 'Không có học phần: ' + bad.join(', ') : '', dup.length ? 'Đã có: ' + dup.join(', ') : ''].filter(Boolean).join(' · ');
    if (added) { if (S.tab === 'manual' && !M.act) activate(S.courses[S.courses.length - added]); $('#addCode').value = ''; refresh(); }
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
    if (by('noSchedule').length) h += `<div class="notice">Môn ${list('noSchedule')} không có lớp nào có lịch cụ thể nên bị bỏ qua.</div>`;
    if (by('tnNoClass').length) h += `<div class="notice">Môn ${list('tnNoClass')} có yêu cầu thí nghiệm nhưng file chưa có lớp TN. Lịch TN thường được cập nhật muộn hơn. Khi đăng ký, cổng yêu cầu chọn mã lớp TN trước rồi mới tới mã LT+BT/BT.</div>`;
    by('allUnchecked').forEach(n => { h += `<div class="notice err">Không có cách chọn lớp ${n.kind === 'tn' ? 'TN' : 'LT/BT'} của môn ${nm(n.hp)} do tất cả các lớp đã bị bỏ chọn.</div>`; });
    by('offConflict').forEach(n => { h += `<div class="notice err">Tất cả các lớp ${n.kind === 'tn' ? 'TN' : 'LT/BT'} được chọn của môn ${nm(n.hp)} đều trùng vào các buổi nghỉ hoặc giờ bận.</div>`; });
    if (by('selfConflict').length) h += `<div class="notice err">Môn ${list('selfConflict')}: các buổi học của cùng một lựa chọn (lớp LT và BT/TH đi kèm) trùng nhau nên không chọn được.</div>`;
    return h;
  }

  /* ---------- xếp lịch ---------- */
  function run(sort) {
    if (!S.data) return setStatus('<div class="notice err">Hãy nạp file TKB trước.</div>');
    if (!S.courses.filter(h => !S.skip[h]).length) return setStatus('<div class="notice err">Chưa có môn nào để xếp.</div>');
    resetResults(); S.ran = true;
    const my = S.token;
    const pl = T.plan(S.data, S.courses, planState());
    const notes = notesHTML(pl);
    if (!pl.groups.length) return setStatus(notes + '<div class="notice err">Không có môn nào đủ điều kiện để xếp.</div>');
    if (pl.groups.some(g => !g.options.length)) return setStatus(notes + '<div class="notice err">Không thể xếp vì có môn không còn lớp nào để chọn.</div>');
    setStatus(notes);
    $('#runBtn').disabled = true;
    const s = S.search = T.createSearch(pl.groups, { limit: S.limit, interleave: S.interleave, adjacent: S.adjacent });
    s.notesHtml = notes; s.wantSort = sort;
    if (s.error) { setStatus(notes + `<div class="notice err">${esc(s.error)}</div>`); $('#runBtn').disabled = false; return; }
    $('#progress').hidden = false; syncPreview();
    const tick = () => {
      if (my !== S.token) return;
      s.step(150000);
      if (s.done) return finish(s);
      $('#barFill').style.width = s.progress().toFixed(2) + '%';
      $('#progText').textContent = `Đang tìm… ${s.progress().toFixed(2)}% · đã có ${s.count.toLocaleString('vi-VN')} kết quả`;
      if (s.count > 1e7) $('#progText').textContent += ' — quá nhiều kết quả có thể gây tràn bộ nhớ!';
      setTimeout(tick, 5);
    };
    setTimeout(tick, 20);
  }
  function finish(s) {
    $('#runBtn').disabled = false; $('#progress').hidden = true;
    s.finalize(); syncPreview();
    let msg = s.notesHtml;
    if (s.limitHit) msg += '<div class="notice">Đã dừng tìm kiếm vì đạt giới hạn số kết quả. Nâng giới hạn ở mục "Cài đặt nâng cao" để tìm thêm.</div>';
    else if (s.stoppedByUser) msg += '<div class="notice">Đã dừng tìm kiếm theo yêu cầu.</div>';
    if (!s.count && s.stoppedByUser) { setStatus(msg + '<div class="notice err">Chưa tìm thấy cách sắp xếp nào trước khi dừng. Hãy chạy lại và chờ lâu hơn.</div>'); return; }
    if (!s.count) {
      const d = T.diagnose(s.groups, { adjacent: S.adjacent, interleave: S.interleave });
      if (d.length) d.forEach(([a, b]) => { msg += `<div class="notice err">Môn <b>${esc(a.hp)}</b> và môn <b>${esc(b.hp)}</b> chỉ còn một lựa chọn mỗi môn và hai lựa chọn này trùng lịch nhau, nên không thể xếp.</div>`; });
      else msg += '<div class="notice err">Không có cách sắp xếp nào không trùng lịch. Hãy bỏ bớt môn, bỏ bớt buổi nghỉ, giờ bận hoặc chọn thêm lớp.</div>';
      setStatus(msg); return;
    }
    setStatus(msg);
    $('#sortSel').value = s.wantSort || 'random';
    $('#results').hidden = false; syncPreview(); go(0);
    if (s.wantSort && s.wantSort !== 'random') applySort(s.wantSort);
  }
  function go(i) { S.cur = i; S.week = null; renderResult(); }   // chuyển tới kết quả thứ i
  function applySort(crit) {
    const s = S.search; if (!s || !s.count) return;
    if (crit === 'random') { s.finalize(); go(0); return; }
    const my = S.token, job = s.sortJob(crit);
    $('#sortSel').disabled = true;
    const tick = () => {
      if (my !== S.token) return;
      const done = job.step(30000);
      $('#pInfo').textContent = `Đang sắp xếp… ${job.progress().toFixed(0)}%`;
      if (!done) return void setTimeout(tick, 5);
      job.apply(); $('#sortSel').disabled = false; go(0);
    };
    setTimeout(tick, 10);
  }

  /* ---------- giờ bận: khoảng giờ người dùng không muốn học, dùng chung cho cả hai tab ---------- */
  const span = x => `${T.fmtTime(x.s)}–${T.fmtTime(x.e)}`;
  const busyText = b => `${T.dayName(b.day)} ${span(b)}`;
  function renderBusy() {
    $('#busyList').innerHTML = S.busy.map(b => `<li><b>${busyText(b)}</b><span class="bl">${esc(b.label || '')}</span><button type="button" class="x" data-busyrm="${esc(b.id)}" title="Xóa giờ bận này">×</button></li>`).join('');
  }
  const busyBlocks = () => S.busy.map(b => ({
    day: b.day, s: b.s, e: b.e, cls: 'busy', title: `Giờ bận ${busyText(b)}${b.label ? ' · ' + b.label : ''}`,
    html: `<button type="button" class="bx" data-busyrm="${esc(b.id)}" title="Xóa giờ bận này">×</button><b>${esc(b.label || 'Bận')}</b><br>${span(b)}`
  }));
  // sau khi thêm/xóa giờ bận: tab gợi ý tự xếp lại nếu đang có kết quả, tab tự xếp bỏ các lớp đã chọn bị trùng
  function busyChanged() {
    const again = S.ran, sort = $('#sortSel').value;
    save(); renderBusy();
    if (S.search && S.search.imported) renderResult();
    else if (again && S.tab === 'auto') run(sort);
    else { resetResults(); S.ran = again; S.ranSort = sort; }
    renderCourses();
  }
  function addBusy(items) { items.forEach(x => { S.busy = T.addBusy(S.busy, x); }); busyChanged(); }
  function submitBusy() {
    const msg = $('#busyMsg'), days = [...document.querySelectorAll('#busyDays input:checked')].map(i => +i.value);
    const s = T.parseClock($('#busyFrom').value), e = T.parseClock($('#busyTo').value);
    if (!days.length) { msg.textContent = 'Hãy chọn ít nhất một thứ.'; return; }
    if (isNaN(s) || isNaN(e)) { msg.textContent = 'Giờ chưa đúng, nhập dạng 6h45 hoặc 06:45.'; return; }
    if (e <= s) { msg.textContent = 'Giờ kết thúc phải sau giờ bắt đầu.'; return; }
    msg.textContent = '';
    const label = $('#busyLabel').value.trim();
    document.querySelectorAll('#busyDays input').forEach(i => { i.checked = false; });
    $('#busyFrom').value = $('#busyTo').value = $('#busyLabel').value = '';
    addBusy(days.map(day => ({ day, s, e, label })));
  }

  /* ---------- lưới thời khóa biểu dùng chung ----------
     blocks: [{ day, s, e, html, cls, h (màu), title, attr, tag }]; các khối chồng giờ nhau được chia cột cạnh nhau */
  const PPM = 0.75;
  function gridHTML(blocks) {
    const start = Math.min(6 * 60 + 30, ...blocks.filter(x => x.s < 6 * 60 + 30).map(x => Math.floor(x.s / 60) * 60)), end = Math.max(18 * 60, ...blocks.map(x => Math.ceil(x.e / 60) * 60));
    const days = DAYS.filter(d => d !== 8 || blocks.some(x => x.day === 8)), H = (end - start) * PPM, first = Math.ceil(start / 60) * 60;
    let g = `<div class="tt" data-start="${start}" data-end="${end}" style="grid-template-columns:44px repeat(${days.length},minmax(0,1fr));--hh:${60 * PPM}px;--h0:${(first - start) * PPM}px"><div class="h" style="border-left:0"></div>${days.map(d => `<div class="h">${T.dayName(d)}</div>`).join('')}`;
    let tl = ''; for (let t = first; t <= end; t += 60) tl += `<span${t === end ? ' class="last"' : ''} style="top:${(t - start) * PPM}px">${String(t / 60).padStart(2, '0')}:00</span>`;
    g += `<div class="tl" style="height:${H}px">${tl}</div>`;
    days.forEach(d => {
      g += `<div class="dc" data-day="${d}" style="height:${H}px">` + T.layoutLanes(blocks.filter(x => x.day === d)).map(({ item: x, lane, lanes }) => {
        const tag = x.tag || 'div', w = 100 / lanes;
        return `<${tag}${tag === 'button' ? ' type="button"' : ''} class="blk ${x.cls || ''}" ${x.attr || ''} style="top:${(x.s - start) * PPM}px;height:${(x.e - x.s) * PPM - 1}px;left:calc(${lane * w}% + 2px);width:calc(${w}% - 3px)${x.h === undefined ? '' : ';--h:' + x.h}" title="${esc(x.title || '')}">${x.html}</${tag}>`;
      }).join('') + '</div>';
    });
    return g + '</div>';
  }
  // kéo chuột trên chỗ trống của lưới để thêm giờ bận (làm tròn 15 phút)
  function bindDrag() {
    let dr = null;
    const at = e => { const r = dr.dc.getBoundingClientRect(), m = dr.start + (e.clientY - r.top) / r.height * (dr.end - dr.start); return Math.max(dr.start, Math.min(dr.end, Math.round(m / 15) * 15)); };
    const cancel = () => { if (dr) { dr.box.remove(); dr = null; } };
    document.addEventListener('pointerdown', e => {
      const dc = e.target.closest && e.target.closest('.tt .dc');
      if (!dc || e.button !== 0 || e.pointerType === 'touch' || e.target.closest('.blk')) return;
      e.preventDefault(); cancel();
      const tt = dc.closest('.tt'), box = document.createElement('div');
      box.className = 'dragbox'; box.hidden = true; dc.appendChild(box);
      dr = { dc, box, start: +tt.dataset.start, end: +tt.dataset.end };
      dr.a = dr.b = at(e);
    });
    document.addEventListener('pointermove', e => {
      if (!dr) return;
      dr.b = at(e);
      const s = Math.min(dr.a, dr.b), t = Math.max(dr.a, dr.b);
      dr.box.hidden = t === s; dr.box.style.top = (s - dr.start) * PPM + 'px'; dr.box.style.height = (t - s) * PPM + 'px';
      dr.box.textContent = span({ s, e: t });
    });
    document.addEventListener('pointerup', () => {
      if (!dr) return;
      const day = +dr.dc.dataset.day, s = Math.min(dr.a, dr.b), e = Math.max(dr.a, dr.b);
      cancel();
      if (e - s >= 15) addBusy([{ day, s, e, label: '' }]);
    });
    document.addEventListener('pointercancel', cancel);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') cancel(); });
  }
  // lưới trống (chỉ có giờ bận) khi tab gợi ý chưa có kết quả
  function syncPreview() {
    const p = $('#preview');
    p.hidden = !$('#results').hidden || !$('#progress').hidden;
    if (!p.hidden) p.innerHTML = `<div class="small muted">Kéo chuột trên lịch để đánh dấu giờ bận, lớp học sẽ không được xếp vào đó. Bấm "Xếp thời khóa biểu" để xem các cách xếp.</div>${gridHTML(busyBlocks())}`;
  }

  /* ---------- hai tab: gợi ý lịch / tự xếp lịch ---------- */
  function showTab() {
    $('.layout').dataset.tab = S.tab;
    document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === S.tab)));
  }
  function setTab(t) {
    S.tab = t; showTab(); save(); renderCourses(); applyPending();
    if (S.tab === 'auto' && S.ran && !S.search) run(S.ranSort); else syncPreview();
  }

  /* ---------- tab tự xếp lịch ----------
     S.manual[hp] = { tn: khóa lựa chọn, main: khóa lựa chọn }; khóa = các mã lớp nối bằng "+" */
  const KIND = { tn: 'Thí nghiệm', main: 'Lý thuyết / Bài tập' };
  const typeName = t => t === 'KHAC' ? 'khác' : t;
  const M = { act: null, slot: '', week: 0, note: [], plan: '', pend: null };   // môn đang chọn {hp, kind}, khung giờ đang lọc, tuần đang xem (0 = cả kỳ), thông báo, thông báo của lần mở kế hoạch gần nhất, kế hoạch chờ file TKB
  const variants = o => [o].concat(o.alts);
  const groupOf = (gs, kind) => gs.find(g => g.kind === kind);
  const slotKey = x => x.day + '|' + x.s + '|' + x.e;
  const blockText = b => b.busy ? `trùng giờ bận ${busyText(b.busy)}${b.busy.label ? ' (' + b.busy.label + ')' : ''}` : `trùng lịch với ${b.pick.hp} (lớp ${b.pick.opt.regIds.join(' + ')})`;
  // đọc lựa chọn hiện tại, bỏ những lớp không còn hợp lệ (bị bỏ tick, trùng giờ bận, trùng lịch) và ghi lại lý do
  function manualState() {
    const list = [], picks = [];
    if (!S.data) return { list, picks };
    let dropped = false;
    S.courses.filter(hp => !S.skip[hp]).forEach(hp => {
      const pl = T.plan(S.data, [hp], { disabled: S.disabled }), sel = S.manual[hp] || {}, it = { hp, groups: pl.groups, notes: pl.notes, sel: {} };
      list.push(it);
      ['tn', 'main'].forEach(kind => {
        const key = sel[kind]; if (!key) return;
        const g = groupOf(pl.groups, kind);
        let hit = null, why = '';
        for (const o of g ? g.options : []) {
          const v = variants(o); hit = v.find(x => x.key === key);
          if (hit) { hit = Object.assign({}, hit, { alts: v.filter(x => x.key !== key) }); break; }
        }
        if (!hit) why = 'lớp đã bị bỏ tick hoặc không còn trong file TKB';
        else { const b = T.blockedBy(hit, S.busy, picks, !S.interleave); if (b) why = blockText(b); }
        if (why) {
          delete sel[kind]; dropped = true;
          M.note.push(`Đã bỏ lớp <b>${esc(key.split('+').join(' + '))}</b> của môn <b>${esc(hp)}</b>: ${esc(why)}.`);
          return;
        }
        it.sel[kind] = hit; picks.push({ hp, kind, opt: hit });
      });
    });
    if (dropped) save();
    return { list, picks };
  }
  function activate(hp, kind) { M.act = hp ? { hp, kind: kind || '' } : null; M.slot = ''; M.note = []; }
  function manualPick(hp, kind, key) {
    (S.manual[hp] = S.manual[hp] || {})[kind] = key;
    const gs = T.plan(S.data, [hp], { disabled: S.disabled }).groups;
    if (kind === 'tn' && groupOf(gs, 'main') && !S.manual[hp].main) activate(hp, 'main'); else activate(null);
    save(); renderManual();
  }
  function manualRemove(hp, kind) {
    if (S.manual[hp]) delete S.manual[hp][kind];
    activate(hp, kind); save(); renderManual();
  }
  // gộp các buổi giống giờ của một lựa chọn: [{ day, s, e, types, weeks, rooms }]
  function mergeSessions(sessions, byType) {
    const m = new Map();
    sessions.forEach(x => {
      const k = slotKey(x) + (byType ? '|' + x.type : '');
      if (!m.has(k)) m.set(k, { day: x.day, s: x.s, e: x.e, types: [], weeks: [], rooms: [] });
      const r = m.get(k);
      if (!r.types.includes(typeName(x.type))) r.types.push(typeName(x.type));
      if (x.room && !r.rooms.includes(x.room)) r.rooms.push(x.room);
      r.weeks.push(...x.weeks);
    });
    return [...m.values()].sort((a, b) => a.day - b.day || a.s - b.s);
  }
  function renderManual() {
    if (S.tab !== 'manual') return;
    const st = manualState();
    $('#mStatus').innerHTML = (M.plan ? `<div class="planmsg">${M.plan}<button type="button" class="x" data-planok title="Ẩn thông báo">×</button></div>` : '') + M.note.map(x => `<div class="notice">${x}</div>`).join('');
    if (!st.list.length) $('#mCourses').innerHTML = `<span class="muted">${S.data ? 'Thêm môn ở mục "Môn học", rồi bấm vào môn để chọn giờ học. Hoặc mở kế hoạch (.json) đã lưu để sửa tiếp.' : 'Nạp file thời khóa biểu trước, sau đó thêm các môn muốn học hoặc mở kế hoạch (.json) đã lưu để sửa tiếp.'}</span>`;

    // môn đang chọn: có TN thì phải chọn TN trước, chưa có TN thì khóa bước LT/BT
    let it = (M.act && st.list.find(x => x.hp === M.act.hp && x.groups.length)) || null, cand = [], locked = false;
    if (!it) M.act = null;
    else {
      const tn = groupOf(it.groups, 'tn'), main = groupOf(it.groups, 'main');
      locked = !!(tn && main && !it.sel.tn);
      if (locked || !main) M.act.kind = 'tn'; else if (!tn || !M.act.kind) M.act.kind = 'main';
      const others = st.picks.filter(p => !(p.hp === it.hp && p.kind === M.act.kind)), first = o => Math.min(...o.sessions.map(x => x.day * 1440 + x.s));
      cand = groupOf(it.groups, M.act.kind).options.map(o => ({ o, block: T.blockedBy(o, S.busy, others, !S.interleave) })).sort((a, b) => first(a.o) - first(b.o));
    }
    if (st.list.length) $('#mCourses').innerHTML = st.list.map(x => {
      const c = courseInfo(x.hp), need = x.groups.filter(g => !x.sel[g.kind]);
      const state = !x.groups.length ? 'chưa có lịch học' : !need.length ? '✓ ' + ['tn', 'main'].filter(k => x.sel[k]).map(k => x.sel[k].regIds.join(' + ')).join(' · ')
        : need.length < x.groups.length ? 'còn ' + KIND[need[0].kind].toLowerCase() : 'chưa chọn';
      return `<button type="button" class="mc${x.groups.length && !need.length ? ' ok' : ''}" data-mact="${esc(x.hp)}" aria-pressed="${!!M.act && M.act.hp === x.hp}" style="--h:${hue(x.hp)}"${x.groups.length ? '' : ' disabled'}><b>${esc(x.hp)}</b><span class="mn">${esc(c ? c.name : '')}</span><span class="ms">${esc(state)}</span></button>`;
    }).join('');
    renderManualGrid(st, it, cand);
    renderManualPanel(it, cand, locked);
    renderManualSum(st);
  }
  function renderManualGrid(st, it, cand) {
    const weeks = [...new Set(st.picks.flatMap(p => p.opt.sessions.flatMap(x => x.weeks)))].sort((a, b) => a - b);
    if (M.week && !weeks.includes(M.week)) M.week = 0;
    const inWeek = ss => M.week ? ss.filter(x => x.weeks.includes(M.week)) : ss;
    const blocks = st.picks.flatMap(p => {
      const c = courseInfo(p.hp), on = it && it.hp === p.hp && M.act.kind === p.kind, code = p.opt.regIds.join(' + ');
      return mergeSessions(inWeek(p.opt.sessions)).map(x => ({
        day: x.day, s: x.s, e: x.e, h: hue(p.hp), cls: 'sel' + (on ? ' on' : ''), attr: `data-mact="${esc(p.hp)}" data-kind="${p.kind}"`,
        title: `${p.hp} ${c ? c.name : ''} · ${x.types.join(' + ')} · ${code} · ${span(x)} · tuần ${T.weeksText(x.weeks)} · bấm để đổi lớp`,
        html: `<button type="button" class="bx" data-mrm="${esc(p.hp)}" data-kind="${p.kind}" title="Bỏ chọn lớp này">×</button><b>${esc(p.hp)}</b> ${esc(x.types.join(' + '))}<br>${esc(code)}${x.rooms.length ? ' · ' + esc(x.rooms.join(', ')) : ''}<br>${span(x)}`
      }));
    }).concat(busyBlocks());
    // các khung giờ còn chọn được của môn đang chọn (trừ lịch đang chọn), gộp theo thứ + giờ
    const slots = new Map(), cur = it && it.sel[M.act.kind];
    cand.filter(c => !c.block && !(cur && c.o.sig === cur.sig)).forEach(c => mergeSessions(inWeek(c.o.sessions)).forEach(x => {
      const k = slotKey(x);
      if (!slots.has(k)) slots.set(k, { x, n: 0, types: new Set() });
      const r = slots.get(k); r.n += variants(c.o).length; x.types.forEach(t => r.types.add(t));
    }));
    slots.forEach((r, k) => blocks.push({
      day: r.x.day, s: r.x.s, e: r.x.e, h: hue(it.hp), tag: 'button', cls: 'ghost' + (M.slot === k ? ' on' : ''), attr: `data-slot="${k}" aria-pressed="${M.slot === k}"`,
      title: `${it.hp} ${[...r.types].join(' + ')} · ${busyText(r.x)} · ${r.n} lớp, bấm để chọn`,
      html: `<b>${span(r.x)}</b><br>${r.n} lớp`
    }));
    const hint = it ? 'Bấm vào khung giờ nét đứt để xem các lớp học vào giờ đó.' : 'Bấm vào một môn ở trên để xem các giờ học có thể chọn. Kéo chuột trên chỗ trống để đánh dấu giờ bận.';
    $('#mGrid').innerHTML = `<div class="vtools"><label>Xem tuần <select id="mWeek"><option value="0">Cả kỳ</option>${weeks.map(w => `<option value="${w}"${w === M.week ? ' selected' : ''}>${w}</option>`).join('')}</select></label><span class="small">${hint}</span></div>${gridHTML(blocks)}`;
  }
  function renderManualPanel(it, cand, locked) {
    const box = $('#mPick');
    box.hidden = !it;
    if (!it) { box.innerHTML = ''; return; }
    const kind = M.act.kind, c = courseInfo(it.hp), cur = it.sel[kind];
    let h = `<div class="mph"><b>${esc(it.hp)}</b> ${esc(c ? c.name : '')}<button type="button" class="x" data-mclose title="Đóng">×</button></div>`;
    if (it.groups.length > 1) {
      h += `<div class="steps">${['tn', 'main'].map((k, i) => `<button type="button" data-step="${k}" aria-pressed="${k === kind}"${k === 'main' && locked ? ' disabled' : ''}>${i + 1}. ${KIND[k]}${it.sel[k] ? ' ✓' : ''}</button>`).join('')}</div>`;
      if (locked) h += '<div class="small muted">Môn này có thí nghiệm: chọn lớp TN trước, sau đó mới chọn lớp LT/BT.</div>';
    }
    if (it.notes.some(n => n.t === 'tnNoClass')) h += '<div class="notice">Môn này có thí nghiệm nhưng file TKB chưa có lớp TN.</div>';
    if (cur) h += `<div class="slotf"><span>Đang chọn <b>${esc(cur.regIds.join(' + '))}</b></span><button type="button" data-mrm="${esc(it.hp)}" data-kind="${kind}">Bỏ chọn</button></div>`;
    if (M.slot) { const [day, s, e] = M.slot.split('|').map(Number); h += `<div class="slotf"><span>Lớp học lúc <b>${busyText({ day, s, e })}</b></span><button type="button" data-slot="${esc(M.slot)}">Xem mọi giờ</button></div>`; }
    const times = o => {
      const ls = mergeSessions(o.sessions, true), many = ls.some(y => y.types[0] !== ls[0].types[0]);
      return ls.map(x => `<div>${many ? `<span class="badge">${esc(x.types[0])}</span> ` : ''}<b>${busyText(x)}</b> <span class="muted">tuần ${esc(T.weeksText(x.weeks))}</span></div>`).join('');
    };
    const card = o => `<div class="opt">${times(o)}${variants(o).map(v => {
      const reg = v.classes.filter(k => v.regIds.includes(k.id)), auto = v.classes.filter(k => !v.regIds.includes(k.id)), on = !!cur && cur.key === v.key;
      const info = [...new Set(reg.flatMap(k => [k.note, k.program]).filter(Boolean))].join(' · ');
      return `<button type="button" class="ob" data-pick="${esc(v.key)}" aria-pressed="${on}"><b>${on ? '✓ ' : ''}${esc(v.regIds.join(' + '))}</b> <span class="badge">${esc(reg.map(k => typeName(k.type)).join(' + '))}</span> ${esc(info)}${auto.length ? `<span class="muted"> · LT ${esc(auto.map(k => k.id).join(', '))} tự đi theo</span>` : ''}</button>`;
    }).join('')}</div>`;
    const free = cand.filter(x => !x.block && (!M.slot || x.o.sessions.some(y => slotKey(y) === M.slot))), blocked = M.slot ? [] : cand.filter(x => x.block);
    if (!cand.length) h += '<div class="notice err">Tất cả các lớp của phần này đã bị bỏ tick ở mục "Môn học".</div>';
    else if (!free.length) h += '<div class="notice err">Không còn giờ nào trống cho phần này. Hãy đổi lớp của môn khác hoặc xóa bớt giờ bận.</div>';
    h += free.map(x => card(x.o)).join('');
    if (blocked.length) h += `<details class="blocked"><summary>${blocked.length} lịch không chọn được</summary>${blocked.map(x => `<div class="opt no">${times(x.o)}<div class="small">${esc(variants(x.o).map(v => v.regIds.join(' + ')).join(', '))}</div><div class="small why">${esc(blockText(x.block))}</div></div>`).join('')}</details>`;
    box.innerHTML = h;
  }
  function renderManualSum(st) {
    const el = $('#mSum');
    el.hidden = !st.picks.length;
    if (!st.picks.length) { el.innerHTML = ''; return; }
    const left = st.list.filter(x => x.groups.some(g => !x.sel[g.kind])).map(x => x.hp), none = st.list.filter(x => !x.groups.length).map(x => x.hp);
    el.innerHTML = `<div class="vtools">${left.length ? `<span class="warnt">Chưa chọn xong: ${esc(left.join(', '))}</span>` : '<span class="okt">Đã chọn xong mọi môn có lịch.</span>'}${none.length ? `<span class="warnt">Chưa có lịch học: ${esc(none.join(', '))}</span>` : ''}<span class="sp"></span>${ACT_BTNS}</div>${chipsHTML(st.picks)}${regHTML(st.picks)}<div style="margin-top:8px">${listHTML(st.picks)}</div>`;
  }
  /* ---------- mở kế hoạch (.json) để sửa tiếp: chỉ ở tab tự xếp lịch, bắt buộc có file TKB ---------- */
  const planErr = (name, e) => `<div class="notice err">Không mở được kế hoạch${name ? ' ' + esc(name) : ''}:<br>${esc(e.message).replace(/\n/g, '<br>')}</div>`;
  function sayPlan(html) { M.plan = html; renderManual(); }
  function openForEdit(text, name) {
    let p;
    try { p = T.parsePlan(text); } catch (e) { M.pend = null; sayPlan(planErr(name, e)); return false; }
    M.pend = { p, name: name || 'JSON đã dán' };
    if (S.data) return applyPending();
    sayPlan(`<div class="notice">Đã đọc kế hoạch <b>${esc(M.pend.name)}</b>. Hãy nạp file TKB tổng để bắt đầu chỉnh sửa.</div>`);
    return true;
  }
  // đưa kế hoạch đang chờ vào tab tự xếp khi đã có file TKB
  function applyPending() {
    if (!M.pend || !S.data || S.tab !== 'manual') return false;
    const { p, name } = M.pend, r = T.editPlan(S.data, p, !S.interleave), label = x => `<b>${esc(x.hp)}${x.kind === 'tn' ? ' TN' : ''}</b> (lớp ${esc(x.opt.regIds.join(' + '))})`;
    M.pend = null;
    const lost = r.lost.map(x => `<div class="notice err">${x.noCourse ? `Môn <b>${esc(x.hp)}</b> không có trong file TKB đang nạp nên bị bỏ qua.` : `Môn <b>${esc(x.hp)}</b>: không tìm thấy lớp ${esc(x.ids.join(' + '))} trong file TKB, hãy chọn lại lớp.`}</div>`).join('');
    if (!r.courses.length) { sayPlan(`<div class="notice err">Không môn nào trong <b>${esc(name)}</b> có trong file TKB đang nạp. Có thể kế hoạch này thuộc kỳ khác. Lịch đang xếp được giữ nguyên.</div>`); return false; }
    if (S.courses.some(h => S.manual[h] && (S.manual[h].tn || S.manual[h].main)) && !window.confirm(`Mở "${name}" sẽ thay lịch đang xếp ở tab này. Tiếp tục?`)) return false;
    S.courses = r.courses; S.manual = {};
    r.courses.forEach(h => delete S.skip[h]);
    r.picks.forEach(x => { (S.manual[x.hp] = S.manual[x.hp] || {})[x.kind] = x.opt.key; x.opt.ids.forEach(id => delete S.disabled[id]); });
    M.week = 0; activate(null);
    M.plan = `<div class="notice ok">Đã mở kế hoạch <b>${esc(name)}</b>. Bấm vào môn hoặc lớp trên lịch để sửa tiếp.</div>` + lost
      + r.clash.map(c => `<div class="notice err">${c.b ? `Đã hủy ${label(c.a)} và ${label(c.b)} vì trùng lịch nhau` : `Đã hủy ${label(c.a)} vì các buổi của lớp tự trùng nhau`} lúc ${busyText(c.at)}${c.json ? ' (theo giờ ghi trong file JSON)' : ''}. Hãy chọn lại.</div>`).join('')
      + (r.changed.length ? `<div class="notice">Giờ học của lớp ${esc(r.changed.join(', '))} trong file JSON khác với file TKB, app dùng giờ của file TKB.</div>` : '');
    refresh();
    return true;
  }

  function bindManual() {
    $('.tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); });
    $('#busyDays').innerHTML = DAYS.map(d => `<label><input type="checkbox" value="${d}"><span>${T.dayName(d)}</span></label>`).join('');
    $('#busyForm').addEventListener('submit', e => { e.preventDefault(); submitBusy(); });
    document.addEventListener('click', e => { const b = e.target.closest('[data-busyrm]'); if (b) { S.busy = S.busy.filter(x => x.id !== b.dataset.busyrm); busyChanged(); } });
    const box = $('#tabManual');
    box.addEventListener('click', e => {
      const hit = a => e.target.closest('[data-' + a + ']');
      let b;
      if (hit('busyrm')) return;
      if ((b = hit('mrm'))) return manualRemove(b.dataset.mrm, b.dataset.kind);
      if ((b = hit('pick'))) return manualPick(M.act.hp, M.act.kind, b.dataset.pick);
      if ((b = hit('slot'))) { M.slot = M.slot === b.dataset.slot ? '' : b.dataset.slot; return renderManual(); }
      if ((b = hit('step'))) { activate(M.act.hp, b.dataset.step); return renderManual(); }
      if (hit('planok')) return sayPlan('');
      if (hit('mclose')) { activate(null); return renderManual(); }
      if ((b = hit('mact'))) { const same = M.act && M.act.hp === b.dataset.mact && !b.dataset.kind; activate(same ? null : b.dataset.mact, b.dataset.kind); return renderManual(); }
    });
    box.addEventListener('change', e => { if (e.target.id === 'mWeek') { M.week = +e.target.value; renderManual(); } });
    bindDrag();
  }

  /* ---------- hiển thị kết quả ---------- */
  function hue(hp) { let h = 0; for (const ch of hp) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; }
  function renderResult() {
    const s = S.search; if (!s || !s.count) return;
    const n = s.count;
    S.cur = Math.max(0, Math.min(n - 1, S.cur));
    $('#total').innerHTML = s.imported ? `Kế hoạch đã nhập: <b>${esc(s.imported)}</b>`
      : `Tổng số cách chọn môn học: <b>${n.toLocaleString('vi-VN')}</b>${s.limitHit ? ' <span class="badge warn">đạt giới hạn</span>' : ''}`;
    $('#sortSel').disabled = !!s.imported;
    $('#pInfo').textContent = `Kết quả ${(S.cur + 1).toLocaleString('vi-VN')} / ${n.toLocaleString('vi-VN')}`;
    $('#pFirst').disabled = $('#pPrev').disabled = S.cur === 0; $('#pNext').disabled = S.cur >= n - 1;
    const picks = s.get(s.order[S.cur]);
    const all = picks.flatMap(p => p.opt.sessions), count = new Map();
    all.forEach(x => x.weeks.forEach(w => count.set(w, (count.get(w) || 0) + 1)));
    const weeks = [...count.keys()].sort((a, b) => a - b);
    if (S.week === null || !count.has(S.week)) { let best = weeks[0]; weeks.forEach(w => { if (count.get(w) > count.get(best)) best = w; }); S.week = best; }
    const wk = S.week, sess = all.filter(x => x.weeks.includes(wk));
    const grid = gridHTML(sess.map(x => {
      const c = courseInfo(x.hp);
      return {
        day: x.day, s: x.s, e: x.e, h: hue(x.hp), title: x.hp + ' ' + (c ? c.name : '') + ' · lớp ' + x.classId + ' · ' + span(x),
        html: `<b>${esc(x.hp)}</b> ${esc(x.type === 'KHAC' ? '' : x.type)}<br>${esc(x.classId)}${x.room ? ' · ' + esc(x.room) : ''}<br>${span(x)}`
      };
    }).concat(busyBlocks()));
    $('#viewer').innerHTML = `<div class="vtools"><label>Xem tuần <select id="weekSel">${weeks.map(w => `<option value="${w}"${w === wk ? ' selected' : ''}>${w} (${count.get(w)} buổi)</option>`).join('')}</select></label><span class="sp"></span>${ACT_BTNS}</div>${chipsHTML(picks)}${grid}<div class="small muted">Chỉ hiện các buổi diễn ra trong tuần đã chọn. Kéo chuột trên chỗ trống để thêm giờ bận.</div>${regHTML(picks)}<div style="margin-top:8px">${listHTML(picks)}</div>`;
  }

  /* ---------- các phần hiển thị dùng chung cho hai tab ---------- */
  const ACT_BTNS = '<button type="button" data-act="copy">Sao chép danh sách lớp</button><button type="button" data-act="export" title="Tải file kế hoạch đăng ký cho tool đăng ký lớp">Xuất kế hoạch (.json)</button><button type="button" data-act="copyjson" title="Sao chép nội dung kế hoạch để dán vào tool đăng ký lớp">Sao chép JSON</button>'
    + (window.A3_LICH ? '<button type="button" data-act="lich" title="Đưa lịch học này lên lịch rảnh chung của nhóm">Đưa lên lịch chung</button>' : ''); // chỉ có khi mở từ trang của bot
  const codesText = picks => picks.map(p => `${p.hp}${p.kind === 'tn' ? ' (TN)' : ''}: ${p.opt.regIds.join(' + ')}`).join('\n');
  function chipsHTML(picks) {
    const m = T.metricsOf(picks.map(p => p.opt)), hrs = v => (v / 60).toFixed(1).replace('.0', '') + 'h';
    return `<div class="chips"><span class="chip">${m.daysOff} ngày nghỉ (T2–CN)</span><span class="chip">${m.halfOff} buổi nghỉ</span><span class="chip">học sáng ${hrs(m.morningMin)}</span><span class="chip">học chiều ${hrs(m.afternoonMin)}</span></div>`;
  }
  function regHTML(picks) {
    return `<div class="reg"><b>Mã cần đăng ký, theo thứ tự:</b><ol>${picks.map(p => `<li><span class="pid">${esc(p.opt.regIds.join(' + '))}</span> <span class="muted">${esc(p.hp)} · ${esc([...new Set(p.opt.classes.filter(k => p.opt.regIds.includes(k.id)).map(k => typeName(k.type)))].join(' + '))}</span></li>`).join('')}</ol></div>`;
  }
  function listHTML(picks) {
    // mỗi môn: dòng tiêu đề (mã + tên môn + số TC), rồi từng lớp kèm thông tin lớp (cột Ghi_chú, Mã_QL trong file TKB), lịch và phòng
    const clsInfo = k => [k.note, k.program].filter(Boolean).join(' · ');
    return picks.map(p => {
      const c = courseInfo(p.hp);
      const head = `<div class="ph"><b>${esc(p.hp)}${p.kind === 'tn' ? ' (TN)' : ''}</b><span class="pn">${esc(c ? c.name : '')}</span>${c && c.credits ? `<span class="muted">${esc(c.credits)} TC</span>` : ''}</div>`;
      const rows = p.opt.classes.map(k => {
        const ss = p.opt.sessions.filter(x => x.classId === k.id);
        const rooms = [...new Set(ss.map(x => x.room).filter(Boolean))].join(', ');
        const info = clsInfo(k), auto = !p.opt.regIds.includes(k.id);
        return `<div class="pc"><span class="pid">${esc(k.id)}</span>${k.type !== 'KHAC' ? `<span class="badge">${esc(k.type)}</span>` : ''}${auto ? '<span class="badge">tự đi theo BT, không cần đăng ký</span>' : ''}${info ? `<span class="pinfo">${esc(info)}</span>` : ''}<span class="muted">${esc(sessionText(ss))}${rooms ? ' · ' + esc(rooms) : ''}</span></div>`;
      }).join('');
      const altText = a => { const n = [...new Set(a.classes.filter(k => a.regIds.includes(k.id)).map(k => k.note).filter(Boolean))].join(' / '); return a.regIds.join('+') + (n ? ` (${n})` : ''); };
      const alts = p.opt.alts.length ? `<div class="pa muted small">Cùng lịch: ${esc(p.opt.alts.map(altText).join(', '))}</div>` : '';
      return `<div class="pick">${head}${rows}${alts}</div>`;
    }).join('');
  }
  /* ---------- xuất kế hoạch đăng ký (JSON cho tool đăng ký lớp) ---------- */
  function currentPicks() {
    if (S.tab === 'manual') return manualState().picks;
    const s = S.search; return s && s.count ? s.get(s.order[S.cur]) : [];
  }
  function buildPlan() {
    const picks = currentPicks(), s = S.search; if (!picks.length) return null;
    const choice = (o, rank) => ({
      rank,
      registerIds: o.regIds,
      classIds: o.ids,
      classes: o.classes.map(k => ({ id: k.id, type: k.type, linkedTo: k.kem && k.kem !== k.id ? k.kem : null, note: k.note || '', program: k.program || '' })),
      schedule: o.sessions.map(x => ({ classId: x.classId, day: x.day, start: T.fmtTime(x.s), end: T.fmtTime(x.e), periods: null, weeks: x.weeks, room: x.room || '' }))
    });
    const courses = picks.map(p => {
      const c = courseInfo(p.hp);
      return { hp: p.hp, name: c ? c.name : '', credits: c ? c.credits : 0, kind: p.kind, choices: variants(p.opt).map((o, i) => choice(o, i + 1)) };
    });
    return {
      format: 'tkb-plan', version: 2, school: 'HUST',   // định dạng chung, xem docs/dinh-dang-tkb-plan.md
      createdAt: new Date().toISOString(),
      source: S.data ? S.data.title || S.data.source || '' : (s && s.source) || '',
      about: 'courses[].choices xếp theo ưu tiên: rank 1 là lớp trong phương án đã chọn, các rank sau có cùng lịch học và có thể thay thế. day: 2..7 = Thứ 2..Thứ 7, 8 = Chủ nhật. Giờ dạng HH:MM, weeks là các tuần học. classIds ở ngoài cùng là các mã cần đăng ký, theo đúng thứ tự (mã TN trước); môn có LT và BT tách riêng chỉ ghi mã BT. Trong mỗi choice: registerIds là mã cần đăng ký, classIds là mọi lớp sẽ học.',
      classIds: courses.flatMap(c => c.choices[0].registerIds),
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

  /* ---------- nhập lại kế hoạch đã xuất (.json hoặc dán JSON) ---------- */
  function importPlan(text, name) {
    if (S.tab === 'manual') return openForEdit(text, name);      // tab gợi ý chỉ xem lại, tab tự xếp mở để sửa
    let r;
    try { r = T.readPlan(S.data, text); }
    catch (e) { setStatus(planErr(name, e)); return false; }
    resetResults();
    const ids = list => list.map(esc).join(', ');
    let msg = '';
    if (S.data) {                                    // đặt danh sách môn theo kế hoạch để có thể bấm "Xếp" tìm lại phương án khác
      const cm = courseMap(), hps = [...r.info.keys()].filter(h => cm.has(h));
      if (hps.length) {                              // không môn nào có trong file TKB (khác kỳ) thì giữ nguyên danh sách cũ
        S.courses = hps; hps.forEach(h => delete S.skip[h]);
        save(); renderCourses();
        msg += '<div class="notice">Danh sách môn đã được đặt theo kế hoạch. Bấm "Xếp thời khóa biểu" nếu muốn tìm các phương án khác.</div>';
      }
      if (r.missing.length) msg += `<div class="notice err">Lớp ${ids(r.missing)} không có trong file TKB đang nạp, đang hiển thị theo lịch lưu trong kế hoạch.</div>`;
      if (r.changed.length) msg += `<div class="notice">Lịch của lớp ${ids(r.changed)} trong file TKB đã khác so với lúc xuất kế hoạch, đang hiển thị theo file TKB.</div>`;
    } else msg += '<div class="notice">Chưa nạp file TKB nên lịch và thông tin lớp lấy theo nội dung lưu trong kế hoạch.</div>';
    const picks = r.picks, when = r.createdAt && !isNaN(new Date(r.createdAt)) ? new Date(r.createdAt).toLocaleString('vi-VN') : '';
    S.search = {                                     // một "kết quả tìm kiếm" chỉ có đúng phương án trong kế hoạch
      imported: (name || 'JSON đã dán') + (when ? ' · xuất lúc ' + when : ''), info: r.info, source: r.source,
      count: 1, order: [0], get: () => picks, stop() { }
    };
    setStatus(msg); $('#sortSel').value = 'random'; $('#results').hidden = false; syncPreview(); renderResult();
    return true;
  }
  async function pastePlan() {
    let t = '';
    try { t = await navigator.clipboard.readText(); } catch (e) { /* trình duyệt chặn đọc clipboard */ }
    if (!/tkb-plan/.test(t)) t = window.prompt('Dán nội dung JSON của kế hoạch vào đây:') || '';
    if (t.trim()) importPlan(t, '');
  }
  async function openFile(file) {
    if (/\.json$/i.test(file.name)) importPlan(await file.text(), file.name); else await loadFile(file);
  }

  /* ---------- sự kiện ---------- */
  function bind() {
    const fi = $('#fileInput'), drop = $('#drop');
    fi.addEventListener('change', () => { if (fi.files[0]) openFile(fi.files[0]); fi.value = ''; });
    ['dragover', 'dragenter'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
    document.addEventListener('drop', async e => {      // .json = kế hoạch, còn lại = file TKB; thả cả hai cùng lúc thì nạp file TKB trước
      const fs = [...(e.dataTransfer ? e.dataTransfer.files : [])], js = f => /\.json$/i.test(f.name);
      for (const f of [fs.find(x => !js(x)), fs.find(js)]) if (f) await openFile(f);
    });
    const pi = $('#planInput');
    $('#planBtn').addEventListener('click', () => pi.click());
    pi.addEventListener('change', () => { if (pi.files[0]) openFile(pi.files[0]); pi.value = ''; });
    $('#planPaste').addEventListener('click', pastePlan);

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
      if (rm) { e.preventDefault(); S.courses = S.courses.filter(h => h !== rm.dataset.rm); delete S.manual[rm.dataset.rm]; refresh(); return; }
      const sm = e.target.closest('summary');
      if (sm && S.tab === 'manual') { activate(sm.parentNode.dataset.hp); renderManual(); return; }
      const { all, none } = e.target.dataset;
      if (!all && !none) return;
      (T.indexData(S.data).byHp.get(all || none) || []).forEach(c => { if (all) delete S.disabled[c.id]; else S.disabled[c.id] = true; });
      refresh();
    });
    box.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.cls) { if (t.checked) delete S.disabled[t.dataset.cls]; else S.disabled[t.dataset.cls] = true; }
      else if (t.dataset.skip) { if (t.checked) S.skip[t.dataset.skip] = true; else delete S.skip[t.dataset.skip]; }
      else return;
      refresh();
    });
    $('#offTable').addEventListener('change', e => { const k = e.target.dataset.off; if (!k) return; if (e.target.checked) S.off[k] = true; else delete S.off[k]; refresh(); });
    $('#lim').addEventListener('change', e => { S.limit = +e.target.value; save(); });
    $('#optWeek').addEventListener('change', e => { S.interleave = e.target.checked; refresh(); });
    $('#optAdj').addEventListener('change', e => { S.adjacent = e.target.checked; refresh(); });
    $('#themeBtn').addEventListener('click', () => applyTheme(THEMES[(THEMES.indexOf(document.documentElement.dataset.theme) + 1) % THEMES.length]));
    $('#resetBtn').addEventListener('click', onResetClick);
    $('#resetBtn').addEventListener('blur', () => armReset(false));
    $('#runBtn').addEventListener('click', () => run());
    $('#stopBtn').addEventListener('click', () => { if (S.search) { S.search.stoppedByUser = true; S.search.stop(); } });

    $('#sortSel').addEventListener('change', e => applySort(e.target.value));
    $('#pFirst').addEventListener('click', () => go(0));
    $('#pPrev').addEventListener('click', () => go(S.cur - 1));
    $('#pNext').addEventListener('click', () => go(S.cur + 1));
    $('#viewer').addEventListener('change', e => { if (e.target.id === 'weekSel') { S.week = +e.target.value; renderResult(); } });
    const flash = (btn, text) => { const old = btn.textContent; btn.textContent = text; setTimeout(() => { btn.textContent = old; }, 1500); };
    $('.layout').addEventListener('click', async e => {
      const id = e.target.dataset.act;
      if (id === 'copy') { await copyText(codesText(currentPicks())); flash(e.target, 'Đã sao chép'); }
      else if (id === 'export') { const p = buildPlan(); if (p) { downloadText(planFileName(), planJSON(p)); flash(e.target, 'Đã tải xuống'); } }
      else if (id === 'lich') { const p = buildPlan(); if (p) window.A3_LICH.send(p); }
      else if (id === 'copyjson') { const p = buildPlan(); if (p) { await copyText(planJSON(p)); flash(e.target, 'Đã sao chép'); } }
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
    Object.assign(S, { data: null, courses: [], skip: {}, disabled: {}, off: {}, busy: [], manual: {}, limit: 1000000, interleave: true, adjacent: false });
    M.plan = ''; M.pend = null;
    resetResults(); activate(null); $('#fileStatus').innerHTML = '';
    try { localStorage.removeItem(LS_STATE); localStorage.removeItem(LS_DATA); } catch (e) { /* bỏ qua */ }
    $('#addCode').value = ''; $('#addMsg').textContent = ''; hideSug();
    $('#sortSel').value = 'random';
    renderAll();
  }
  let resetTimer = 0;
  function armReset(on) {
    clearTimeout(resetTimer);
    resetTimer = on ? setTimeout(() => armReset(false), 3000) : 0;
    $('#resetBtn').textContent = on ? 'Bấm lại để xóa hết' : '↺ Đặt lại'; $('#resetBtn').classList.toggle('danger', on);
  }
  function onResetClick() { const armed = !!resetTimer; armReset(!armed); if (armed) resetAll(); }

  function renderAll() { renderData(); buildSuggest(); renderCourses(); renderOff(); renderSettings(); renderBusy(); }
  restore(); bind(); bindManual(); showTab(); renderAll(); syncPreview(); applyTheme(document.documentElement.dataset.theme);
  window.__TKB_APP = { S, loadFile, addCourses, addBusy, setTab, currentPicks, codesText, buildPlan, importPlan };   // để kiểm thử
})();
