-- Khoảnh khắc của nhóm, cho /nho.
CREATE TABLE moments (
  id       TEXT PRIMARY KEY,             -- cố định theo nội dung, nên nạp lại không bị trùng
  date     TEXT NOT NULL,                -- YYYY-MM-DD, giờ Việt Nam
  lines    TEXT NOT NULL,                -- [{ s: người nói, t: nội dung, m: số ảnh, x: 1 nếu là câu chính }]
  link     TEXT,                         -- tin gốc trên Discord, nếu có
  kept     INTEGER NOT NULL DEFAULT 0,   -- đã bấm Giữ: hay được nhắc lại hơn
  dropped  INTEGER NOT NULL DEFAULT 0,   -- đã bấm Bỏ: không hiện nữa, nạp lại cũng không hiện
  shown_at INTEGER NOT NULL DEFAULT 0
);
