// Xử lý dữ liệu Messenger cho Memorizer. Không đụng tới giao diện, không dùng mạng.
(function (root) {
  "use strict";

  // Gói Facebook ghi tiếng Việt sai bảng mã (UTF-8 bị đọc như Latin-1); hàm này sửa lại.
  function fixText(s) {
    if (typeof s !== "string") return "";
    if (!/[\u0080-\u00ff]/.test(s) || /[^\u0000-\u00ff]/.test(s)) return s;
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(
        Uint8Array.from(s, function (c) { return c.charCodeAt(0); }));
    } catch (e) { return s; }
  }

  function list(x) { return Array.isArray(x) ? x : []; }

  // Đưa cả hai kiểu file (gói Facebook và gói mã hóa đầu cuối) về một dạng. Trả null nếu không phải file chat.
  function parseThread(json, path) {
    if (!json || !Array.isArray(json.messages) || !Array.isArray(json.participants)) return null;
    var e2ee = typeof json.threadName === "string";
    var fix = e2ee ? function (s) { return typeof s === "string" ? s : ""; } : fixText;
    var title = e2ee ? json.threadName.replace(/_\d+$/, "") : fix(json.title);
    var members = json.participants
      .map(function (p) { return fix(typeof p === "string" ? p : p && p.name); }).filter(Boolean);
    var messages = json.messages.map(function (m) {
      var media = e2ee ? list(m.media) : list(m.photos).concat(list(m.videos), list(m.gifs));
      return {
        ts: Number(e2ee ? m.timestamp : m.timestamp_ms),
        sender: fix(e2ee ? m.senderName : m.sender_name),
        text: fix(e2ee ? m.text : m.content).trim(),
        media: media.map(function (x) { return fix(x && x.uri); }).filter(Boolean),
        reactions: list(m.reactions).map(function (r) { return { by: fix(r.actor), emoji: fix(r.reaction) }; }),
        skip: !!(m.isUnsent || m.is_unsent || m.call_duration !== undefined)
      };
    }).filter(function (m) { return m.ts > 0 && m.sender; });
    var key = e2ee ? "e2ee:" + json.threadName : "fb:" + (json.thread_path || path.replace(/[^/]*$/, ""));
    return { key: key, source: e2ee ? "Messenger mã hóa" : "Facebook", title: title || members.join(", "),
             members: members, messages: messages };
  }

  // Một đoạn chat dài bị chia thành message_1.json, message_2.json... -> gộp theo key.
  function groupThreads(parts) {
    var map = new Map();
    parts.forEach(function (p) {
      var g = map.get(p.key);
      if (!g) { map.set(p.key, Object.assign({}, p, { messages: p.messages.slice() })); return; }
      g.messages = g.messages.concat(p.messages);
      g.members = Array.from(new Set(g.members.concat(p.members)));
    });
    return Array.from(map.values());
  }

  // Gộp nhiều nguồn của cùng nhóm, bỏ tin trùng (cùng giây, người gửi, nội dung), xếp theo thời gian.
  function mergeMessages(threads) {
    var seen = new Map();
    threads.forEach(function (t) {
      t.messages.forEach(function (m) {
        var k = Math.floor(m.ts / 1000) + "|" + m.sender + "|" + (m.text || m.media.length + " media");
        var old = seen.get(k);
        if (!old || m.reactions.length > old.reactions.length) seen.set(k, m);
      });
    });
    return Array.from(seen.values()).sort(function (a, b) { return a.ts - b.ts; });
  }

  var LAUGH = /(ha){2,}|(hi){2,}|(he){2,}|(hê ?){2,}|k{3,}|[=:]\)\)+|😂|🤣|😆|😹|\b(vcl|lmao|lol)\b/i;
  var LAUGH_ONLY = /^(?:[hk]+[aeiê]*|[aeiê]+h+|[=:]\)+|😂|🤣|😆|😹|vcl|lmao|lol|[\s.!?])+$/i;
  var SYSTEM = /^(reacted .+ to your message|đã bày tỏ cảm xúc .+)|( sent an attachment\.?| đã gửi (một )?(file|tệp|ảnh|video|nhãn dán).*)$|( set the nickname | set your nickname | đã đặt biệt danh | named the group | đã đặt tên nhóm | changed the (theme|group photo)| đã (đổi|thay đổi) (chủ đề|ảnh nhóm)| (added|removed) .+ (to|from) the group| đã (thêm|xóa) .+ (vào|khỏi) nhóm| left the group| đã rời khỏi nhóm| (started|joined) (a|the) (video )?(call|chat)| created a poll| pinned a message| đã ghim)/i;
  // Dấu hiệu riêng tư: để bỏ chọn sẵn, không phải bộ lọc hoàn hảo.
  var SENSITIVE = /mật khẩu|password|\bpass\b|\botp\b|\bstk\b|số tài khoản|cccd|cmnd|căn cước|(?:\d[ .-]?){9,}|[\w.+-]+@[\w-]+\.\w+/i;

  function usable(m) { return !m.skip && !(m.text && SYSTEM.test(m.text)) && (m.text || m.media.length); }

  function idOf(m) { // Cố định qua các lần nhập, để nhập lại không bị trùng.
    var s = Math.floor(m.ts / 1000) + "|" + m.sender + "|" + m.text, h = 2166136261, g = 5381;
    for (var i = 0; i < s.length; i++) {
      h = Math.imul(h ^ s.charCodeAt(i), 16777619);
      g = (Math.imul(g, 33) + s.charCodeAt(i)) | 0;
    }
    return (h >>> 0).toString(16).padStart(8, "0") + (g >>> 0).toString(16).padStart(8, "0");
  }

  function dayVN(ts) { return new Date(ts + 7 * 3600e3).toISOString().slice(0, 10); }
  function slim(m) { return { sender: m.sender, text: m.text, media: m.media }; }

  function findMoments(messages, opt) {
    opt = Object.assign({ limit: 300, mediaOnly: false }, opt);
    var ms = messages.filter(usable), cands = [], MIN = 60e3;
    ms.forEach(function (m, i) {
      if (!m.text && !opt.mediaOnly) return;
      if (m.text && !m.media.length && (m.text.length < 6 || LAUGH_ONLY.test(m.text) || /^https?:\/\/\S+$/.test(m.text))) return;
      var score = 0, why = [];
      var reacts = new Set(m.reactions.map(function (r) { return r.by; })).size;
      if (reacts) { score += reacts * 3; why.push(reacts + " người thả cảm xúc"); }
      var laughs = 0, j;
      for (j = i + 1; j < ms.length && j <= i + 8 && ms[j].ts - m.ts < 3 * MIN; j++)
        if (ms[j].sender !== m.sender && LAUGH.test(ms[j].text)) laughs++;
      if (laughs) { score += Math.min(laughs, 4) * 2; why.push(laughs + " tin cười theo sau"); }
      var who = new Set(), n = 0;
      for (j = i; j >= 0 && m.ts - ms[j].ts <= 2 * MIN && n < 40; j--) { who.add(ms[j].sender); n++; }
      for (j = i + 1; j < ms.length && ms[j].ts - m.ts <= 2 * MIN && n < 80; j++) { who.add(ms[j].sender); n++; }
      if (who.size >= 3 && n >= 10) { score += 3; why.push("cả nhóm đang nhắn dồn dập"); }
      if (m.media.length) { score += 2; why.push("có ảnh/video"); }
      if (m.text.length >= 15 && m.text.length <= 300) score += 1;
      if (score >= 4) cands.push({ i: i, m: m, score: score, why: why });
    });
    cands.sort(function (a, b) { return b.score - a.score || a.m.ts - b.m.ts; });
    var picked = [], perDay = {}, slots = {}, GAP = 10 * MIN;
    for (var c = 0; c < cands.length && picked.length < opt.limit; c++) {
      var x = cands[c], d = dayVN(x.m.ts), s = Math.floor(x.m.ts / GAP);
      if ((perDay[d] || 0) >= 5) continue; // tránh một ngày chiếm hết chỗ
      if ([s - 1, s, s + 1].some(function (k) { return slots[k] && Math.abs(slots[k] - x.m.ts) < GAP; })) continue;
      perDay[d] = (perDay[d] || 0) + 1; slots[s] = x.m.ts; picked.push(x);
    }
    return picked.map(function (x) {
      var near = function (y) { return Math.abs(y.ts - x.m.ts) < 10 * MIN; };
      var before = ms.slice(Math.max(0, x.i - 2), x.i).filter(near);
      var after = ms.slice(x.i + 1, x.i + 4).filter(near);
      return { id: idOf(x.m), ts: x.m.ts, date: dayVN(x.m.ts), score: x.score, why: x.why,
        before: before.map(slim), main: slim(x.m), after: after.map(slim),
        sensitive: before.concat(x.m, after).some(function (y) { return SENSITIVE.test(y.text); }) };
    });
  }

  function buildExport(group, members, moments, now) {
    return { format: "a3-moments", version: 1, group: group, exportedAt: (now || new Date()).toISOString(),
      members: members, moments: moments.map(function (m) {
        return { id: m.id, ts: m.ts, date: m.date, score: m.score, before: m.before, main: m.main, after: m.after };
      }) };
  }

  var api = { fixText: fixText, parseThread: parseThread, groupThreads: groupThreads, mergeMessages: mergeMessages,
              findMoments: findMoments, buildExport: buildExport, dayVN: dayVN };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.MemorizerCore = api;
})(typeof self !== "undefined" ? self : this);
