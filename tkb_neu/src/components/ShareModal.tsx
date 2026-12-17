import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, Link2, Upload, X } from 'lucide-react';
import type { Course, SharePayload, TimetableSettings } from '../types/timetable';
import { buildTkbPlan, tkbPlanFileName } from '../utils/exportPlan';
import { encodeShareState, getAssignedSlot, parseShareJson } from '../utils/scheduler';

interface ShareModalProps {
  isOpen: boolean;
  courses: Course[];
  settings: TimetableSettings;
  /** Tên file TKB tổng đang dùng, ghi vào trường "source" của file xuất. */
  sourceName?: string;
  onClose: () => void;
  onImportPayload: (payload: SharePayload) => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({
  isOpen,
  courses,
  settings,
  sourceName,
  onClose,
  onImportPayload,
}) => {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const payload: SharePayload = {
    version: 1,
    courses,
    settings,
  };
  const encodedHash = encodeShareState(payload);
  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}#s=${encodedHash}`
      : `#s=${encodedHash}`;
  const placedCount = courses.filter((c) => getAssignedSlot(c) !== null).length;
  // File xuất dùng định dạng chung tkb-plan v2 (cùng định dạng với tool HUST), chỉ gồm các môn đã xếp lên bảng
  const jsonString = JSON.stringify(
    buildTkbPlan(courses, settings, { source: sourceName }),
    null,
    2,
  );

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Fallback: ignore if clipboard permission blocked
    }
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(jsonString);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      // Fallback
    }
  };

  const handleDownloadJson = () => {
    const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = tkbPlanFileName();
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setImportText(content);
      setImportError(null);
    };
    reader.readAsText(file);
  };

  const handleApplyImport = () => {
    const parsed = parseShareJson(importText);
    if (!parsed || parsed.courses.length === 0) {
      setImportError(
        'Dữ liệu JSON không hợp lệ hoặc không chứa môn học nào hợp lệ.',
      );
      return;
    }
    onImportPayload(parsed);
    setImportText('');
    setImportError(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl shadow-xl p-5 sm:p-6 flex flex-col gap-5 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="share-modal-title" className="text-lg font-bold text-[#0f172a]">
            Chia sẻ &amp; Sao lưu lịch học
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại chia sẻ"
            className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Shareable URL Hash */}
        <div className="flex flex-col gap-2">
          <label
            htmlFor="share-url-input"
            className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
          >
            <Link2 className="w-3.5 h-3.5 text-[#055a9c]" aria-hidden="true" />
            Liên kết chia sẻ (Lưu toàn bộ môn học và lịch đã xếp trong URL)
          </label>
          <div className="flex items-center gap-2">
            <input
              id="share-url-input"
              type="text"
              readOnly
              value={shareUrl}
              onFocus={(e) => e.currentTarget.select()}
              className="flex-1 px-3 py-2 text-xs font-mono-num text-slate-700 bg-slate-50 border border-slate-300 rounded-lg"
            />
            <button
              type="button"
              onClick={handleCopyUrl}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#055a9c] hover:bg-[#044980] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedUrl ? (
                <>
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  Đã sao chép
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Sao chép link
                </>
              )}
            </button>
          </div>
        </div>

        {/* Export JSON */}
        <div className="flex flex-col gap-2 pt-2 border-t border-slate-200">
          <span className="text-xs font-semibold text-slate-700">
            Xuất dữ liệu JSON (định dạng chung tkb-plan v2, dùng cho bot)
          </span>
          <p className="text-xs text-slate-500">
            Chỉ gồm các môn đã xếp lên bảng ({placedCount}/{courses.length} môn), kèm đủ mọi buổi của
            lớp đã chọn.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadJson}
              disabled={placedCount === 0}
              className="disabled:opacity-45 disabled:pointer-events-none inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#055a9c] bg-[#b8daf0]/45 hover:bg-[#b8daf0]/75 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Tải tệp JSON
            </button>
            <button
              type="button"
              onClick={handleCopyJson}
              disabled={placedCount === 0}
              className="disabled:opacity-45 disabled:pointer-events-none inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedJson ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                  Đã sao chép JSON
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Sao chép JSON
                </>
              )}
            </button>
          </div>
        </div>

        {/* Import JSON */}
        <div className="flex flex-col gap-2 pt-2 border-t border-slate-200">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="import-json-textarea"
              className="text-xs font-semibold text-slate-700"
            >
              Nhập lịch từ JSON (Dán nội dung hoặc chọn tệp)
            </label>
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Chọn tệp .json
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>
          </div>

          <textarea
            id="import-json-textarea"
            rows={4}
            value={importText}
            onChange={(e) => {
              setImportText(e.target.value);
              if (importError) setImportError(null);
            }}
            placeholder='Dán JSON tkb-plan (hoặc JSON cũ {"version": 1, "courses": [...]})'
            className="w-full px-3 py-2 text-xs font-mono-num text-slate-800 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#055a9c]"
          />

          {importError && (
            <p
              role="alert"
              className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"
            >
              {importError}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleApplyImport}
              disabled={!importText.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#055a9c] hover:bg-[#044980] disabled:opacity-45 disabled:pointer-events-none rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Nhập dữ liệu vào bảng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
