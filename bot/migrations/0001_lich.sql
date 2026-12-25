-- Ai là ai: mỗi tài khoản Discord nhận đúng một tên, mỗi tên chỉ một tài khoản.
CREATE TABLE links (
  discord_id TEXT PRIMARY KEY,
  member     TEXT NOT NULL UNIQUE
);
-- Link riêng (kind = 'link', sống ngắn) và phiên trên trình duyệt (kind = 'web').
CREATE TABLE sessions (
  hash       TEXT PRIMARY KEY,   -- chỉ lưu mã băm, không lưu mã thật
  discord_id TEXT NOT NULL,
  kind       TEXT NOT NULL,
  expires    INTEGER NOT NULL
);
-- Mỗi người một khung tuần chung.
CREATE TABLE schedules (
  member     TEXT PRIMARY KEY,
  classes    TEXT NOT NULL DEFAULT '[]',   -- lịch học: [{ d, p, n }]
  hand       TEXT NOT NULL DEFAULT '{}',   -- tô tay: { "d-p": 1 bận | 0 rảnh }, được ưu tiên hơn lịch học
  updated_at INTEGER NOT NULL
);
