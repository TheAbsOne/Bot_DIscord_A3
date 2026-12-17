import type { Course, DayOfWeek, TimetableSettings } from '../types/timetable';
import { formatDayLabel, formatNeuCardLines, getAssignedSlot } from './scheduler';

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function exportTimetableToPng(
  courses: Course[],
  settings: TimetableSettings,
): void {
  const days: DayOfWeek[] = settings.showSunday
    ? [2, 3, 4, 5, 6, 7, 8]
    : [2, 3, 4, 5, 6, 7];
  const periods = Array.from({ length: settings.maxPeriods }, (_, i) => i + 1);

  const periodColWidth = 64;
  const dayColWidth = 210;
  const headerHeight = 52;
  const rowHeight = 68;
  const outerPad = 24;
  const titleHeight = 44;

  const tableWidth = periodColWidth + days.length * dayColWidth;
  const tableHeight = headerHeight + periods.length * rowHeight;
  const canvasWidth = tableWidth + outerPad * 2;
  const canvasHeight = titleHeight + tableHeight + outerPad * 2;

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvasWidth * scale;
  canvas.height = canvasHeight * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.scale(scale, scale);

  // Canvas background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  // Top title
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('Thời Khóa Biểu Dự Kiến (NEU Planner)', outerPad, outerPad + 14);

  const placedCount = courses.filter((c) => getAssignedSlot(c) !== null).length;
  ctx.fillStyle = '#475569';
  ctx.font = '500 13px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(
    `Đã xếp: ${placedCount}/${courses.length} môn`,
    outerPad + tableWidth,
    outerPad + 14,
  );

  const tableX = outerPad;
  const tableY = outerPad + titleHeight;

  // Header row (#055a9c)
  ctx.fillStyle = '#055a9c';
  ctx.fillRect(tableX, tableY, tableWidth, headerHeight);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 14px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Tiết', tableX + periodColWidth / 2, tableY + headerHeight / 2);

  days.forEach((day, idx) => {
    const colX = tableX + periodColWidth + idx * dayColWidth;
    ctx.fillText(
      formatDayLabel(day),
      colX + dayColWidth / 2,
      tableY + headerHeight / 2,
    );
  });

  // Grid cells and borders
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;

  for (let r = 0; r < periods.length; r++) {
    const y = tableY + headerHeight + r * rowHeight;
    // Period index text
    ctx.fillStyle = '#334155';
    ctx.font = '600 13px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      String(periods[r]),
      tableX + periodColWidth / 2,
      y + rowHeight / 2,
    );

    // Horizontal row border
    ctx.beginPath();
    ctx.moveTo(tableX, y + rowHeight);
    ctx.lineTo(tableX + tableWidth, y + rowHeight);
    ctx.stroke();
  }

  // Vertical borders
  ctx.beginPath();
  ctx.moveTo(tableX, tableY);
  ctx.lineTo(tableX, tableY + tableHeight);
  ctx.moveTo(tableX + periodColWidth, tableY);
  ctx.lineTo(tableX + periodColWidth, tableY + tableHeight);
  days.forEach((_, idx) => {
    const x = tableX + periodColWidth + (idx + 1) * dayColWidth;
    ctx.moveTo(x, tableY);
    ctx.lineTo(x, tableY + tableHeight);
  });
  ctx.stroke();

  // Header vertical subtle dividers
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.moveTo(tableX + periodColWidth, tableY);
  ctx.lineTo(tableX + periodColWidth, tableY + headerHeight);
  days.forEach((_, idx) => {
    if (idx < days.length - 1) {
      const x = tableX + periodColWidth + (idx + 1) * dayColWidth;
      ctx.moveTo(x, tableY);
      ctx.lineTo(x, tableY + headerHeight);
    }
  });
  ctx.stroke();

  // Placed course cards
  for (const course of courses) {
    const slot = getAssignedSlot(course);
    if (!slot) continue;
    const dayIdx = days.indexOf(slot.day);
    if (dayIdx === -1) continue;
    if (slot.endPeriod > settings.maxPeriods) continue;

    const cardMargin = 8;
    const cardX = tableX + periodColWidth + dayIdx * dayColWidth + cardMargin;
    const cardY =
      tableY + headerHeight + (slot.startPeriod - 1) * rowHeight + cardMargin;
    const cardW = dayColWidth - cardMargin * 2;
    const cardH =
      (slot.endPeriod - slot.startPeriod + 1) * rowHeight - cardMargin * 2;

    ctx.fillStyle = '#b8daf0';
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 14);
    ctx.fill();

    // Text inside card
    const rawLines = formatNeuCardLines(course, slot);
    ctx.font = '500 11.5px "Plus Jakarta Sans", system-ui, sans-serif';
    const maxTextWidth = cardW - 18;
    const wrappedLines: string[] = [];
    for (const line of rawLines) {
      wrappedLines.push(...wrapCanvasText(ctx, line, maxTextWidth));
    }

    const lineHeight = 15;
    const totalTextHeight = wrappedLines.length * lineHeight;
    let startY = cardY + Math.max(12, (cardH - totalTextHeight) / 2) + lineHeight / 2;

    ctx.fillStyle = '#1e293b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const line of wrappedLines) {
      if (startY > cardY + cardH - 8) break;
      ctx.fillText(line, cardX + cardW / 2, startY);
      startY += lineHeight;
    }
  }

  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.download = 'thoi-khoa-bieu-neu.png';
  link.href = dataUrl;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
