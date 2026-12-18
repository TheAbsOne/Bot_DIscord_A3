/**
 * Giờ bắt đầu / kết thúc của từng tiết học NEU.
 *
 * CHƯA có số liệu đã xác minh nên để trống: các văn bản của trường qua các năm ghi bảng giờ khác nhau
 * (tiết 50, 60 hay 75 phút tùy năm và hệ đào tạo). Khi đã có bảng đúng của học kỳ đang dùng, điền vào đây,
 * ví dụ: 1: { start: '07:00', end: '07:50' }. Điền xong thì file JSON xuất ra sẽ có sẵn giờ HH:MM.
 *
 * Nếu để trống, file xuất vẫn có số tiết (periods) và start/end là null; bot tự quy đổi theo bảng giờ của trường.
 */
export const NEU_PERIOD_TIMES: Record<number, { start: string; end: string }> = {};

export function periodsToTimes(
  fromPeriod: number,
  toPeriod: number,
): { start: string; end: string } | null {
  const first = NEU_PERIOD_TIMES[fromPeriod];
  const last = NEU_PERIOD_TIMES[toPeriod];
  return first && last ? { start: first.start, end: last.end } : null;
}
