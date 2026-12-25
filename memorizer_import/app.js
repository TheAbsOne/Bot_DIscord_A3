(function () {
  "use strict";
  var C = MemorizerCore, $ = function (id) { return document.getElementById(id); };
  var threads = [], chosen = new Set(), moments = [], keep = new Set(), group = "", members = [];

  function el(tag, text, cls) {
    var e = document.createElement(tag);
    if (text) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }

  $("dir").addEventListener("change", async function () {
    var files = Array.from(this.files).filter(function (f) { return /\.json$/i.test(f.name); });
    var parts = [], bad = 0;
    threads = []; chosen.clear(); $("s2").hidden = $("s3").hidden = true;
    for (var i = 0; i < files.length; i++) {
      if (i % 20 === 0) $("status").textContent = "Đang đọc " + (i + 1) + "/" + files.length + " file…";
      try {
        var t = C.parseThread(JSON.parse(await files[i].text()), files[i].webkitRelativePath || files[i].name);
        if (t && t.members.length >= 3) parts.push(t); // bỏ chat riêng ngay từ đây
      } catch (e) { bad++; }
    }
    threads = C.groupThreads(parts).sort(function (a, b) { return b.messages.length - a.messages.length; });
    var note = bad ? " Có " + bad + " file không đọc được." : "";
    if (!threads.length) {
      $("status").textContent = "Không thấy nhóm chat nào trong " + files.length +
        " file JSON. Kiểm tra lại: đã giải nén chưa, và lúc xuất có chọn định dạng JSON không." + note;
      return;
    }
    $("status").textContent = "Tìm thấy " + threads.length + " nhóm chat." + note;
    $("s2").hidden = false; showGroups();
  });

  function showGroups() {
    var q = $("q").value.trim().toLowerCase(), box = $("groups");
    box.textContent = "";
    threads.forEach(function (t) {
      if ((t.title + " " + t.members.join(" ")).toLowerCase().indexOf(q) < 0) return;
      var lab = el("label"), cb = el("input"), lo = Infinity, hi = 0;
      t.messages.forEach(function (m) { lo = Math.min(lo, m.ts); hi = Math.max(hi, m.ts); });
      cb.type = "checkbox"; cb.checked = chosen.has(t.key);
      cb.onchange = function () { cb.checked ? chosen.add(t.key) : chosen.delete(t.key); };
      lab.append(cb, " ", el("strong", t.title), el("div", t.source + " · " + t.messages.length + " tin" +
        (hi ? " · " + C.dayVN(lo) + " → " + C.dayVN(hi) : "") + " · " + t.members.join(", "), "muted"));
      box.append(lab);
    });
  }
  $("q").addEventListener("input", showGroups);

  $("run").addEventListener("click", function () {
    var sel = threads.filter(function (t) { return chosen.has(t.key); });
    if (!sel.length) { $("status").textContent = "Bạn chưa tick nhóm nào."; $("status").scrollIntoView(); return; }
    group = sel[0].title;
    members = Array.from(new Set([].concat.apply([], sel.map(function (t) { return t.members; }))));
    var all = C.mergeMessages(sel);
    moments = C.findMoments(all, { limit: Math.max(1, Number($("limit").value) || 300), mediaOnly: $("mediaOnly").checked });
    keep = new Set(moments.filter(function (m) { return !m.sensitive; }).map(function (m) { return m.id; }));
    $("summary").textContent = "Từ " + all.length + " tin, chọn ra " + moments.length +
      " khoảnh khắc, hay nhất ở trên. Bỏ tick cái không muốn đưa cho bot. Cái có vẻ riêng tư đã được bỏ tick sẵn.";
    $("s3").hidden = false; showMoments(); $("s3").scrollIntoView();
  });

  function line(m, cls) {
    var p = el("p", "", cls);
    p.append(el("strong", m.sender + ": "), m.text + (m.media.length ? " [" + m.media.length + " ảnh/video]" : ""));
    return p;
  }
  function count() { $("count").textContent = keep.size + "/" + moments.length + " được chọn"; $("save").disabled = !keep.size; }

  function showMoments() {
    var box = $("moments"); box.textContent = "";
    moments.forEach(function (m) {
      var row = el("label", "", "moment"), cb = el("input"), body = el("div");
      cb.type = "checkbox"; cb.checked = keep.has(m.id); row.classList.toggle("off", !cb.checked);
      cb.onchange = function () {
        cb.checked ? keep.add(m.id) : keep.delete(m.id);
        row.classList.toggle("off", !cb.checked); count();
      };
      body.append(el("div", m.date + " · " + m.why.join(", "), "why"));
      if (m.sensitive) body.append(el("div", "Có thể chứa thông tin riêng tư", "warn"));
      m.before.forEach(function (x) { body.append(line(x)); });
      body.append(line(m.main, "main"));
      m.after.forEach(function (x) { body.append(line(x)); });
      row.append(cb, body); box.append(row);
    });
    count();
  }

  $("save").addEventListener("click", function () {
    var out = C.buildExport(group, members, moments.filter(function (m) { return keep.has(m.id); }));
    var a = el("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: "application/json" }));
    a.download = "a3-moments.json"; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
  });
})();
