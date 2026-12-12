import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  FileDown,
  FileText,
  Image as ImageIcon,
  MessageCircle,
  Share2,
  X,
} from 'lucide-react';
import { triggerBlobDownload } from '../export/reportExporter';
import { buildWhatsAppUrl } from '../formatting/formatters';

export interface ShareDocumentPayload {
  kind: 'statement' | 'voucher';
  title: string;
  primaryFileType: 'pdf' | 'png';
  pdfBlob?: Blob | null;
  pdfFileName?: string;
  pngBlob?: Blob | null;
  pngFileName?: string;
  previewImageUrl: string;
  shareMessageText: string;
  customerPhone?: string;
}

interface DocumentSharePreviewModalProps {
  payload: ShareDocumentPayload | null;
  onClose: () => void;
}

export const DocumentSharePreviewModal: React.FC<DocumentSharePreviewModalProps> = ({
  payload,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => {
    setCopied(false);
    setStatusNotice(null);
  }, [payload]);

  const primaryFile = useMemo(() => {
    if (!payload) return null;
    if (payload.primaryFileType === 'pdf' && payload.pdfBlob) {
      return new File([payload.pdfBlob], payload.pdfFileName || 'كشف-حساب.pdf', {
        type: 'application/pdf',
      });
    }
    if (payload.pngBlob) {
      return new File([payload.pngBlob], payload.pngFileName || 'سند.png', {
        type: 'image/png',
      });
    }
    if (payload.pdfBlob) {
      return new File([payload.pdfBlob], payload.pdfFileName || 'كشف-حساب.pdf', {
        type: 'application/pdf',
      });
    }
    return null;
  }, [payload]);

  const supportsFileShare = useMemo(() => {
    if (!primaryFile || typeof navigator === 'undefined') return false;
    if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
      return false;
    }
    try {
      return navigator.canShare({ files: [primaryFile] });
    } catch {
      return false;
    }
  }, [primaryFile]);

  if (!payload) return null;

  const isStatement = payload.kind === 'statement';
  const primaryFileName =
    payload.primaryFileType === 'pdf'
      ? payload.pdfFileName || 'كشف-حساب.pdf'
      : payload.pngFileName || 'سند.png';

  const handleNativeFileShare = async () => {
    if (!primaryFile) return;
    setSharing(true);
    setStatusNotice(null);
    try {
      await navigator.share({
        title: payload.title,
        text: payload.shareMessageText,
        files: [primaryFile],
      });
      setStatusNotice(
        isStatement ? 'تمت مشاركة ملف PDF بنجاح' : 'تمت مشاركة صورة السند بنجاح'
      );
    } catch (err) {
      // Ignore user cancellation; otherwise inform gently
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      setStatusNotice('تعذرت المشاركة المباشرة على هذا الجهاز، يمكنك التحميل أو نسخ الرسالة أدناه.');
    } finally {
      setSharing(false);
    }
  };

  const handleDownloadPdf = () => {
    if (!payload.pdfBlob) return;
    triggerBlobDownload(payload.pdfBlob, payload.pdfFileName || 'كشف-حساب.pdf');
    setStatusNotice(`تم تحميل الملف: ${payload.pdfFileName || 'كشف-حساب.pdf'}`);
  };

  const handleDownloadPng = () => {
    if (!payload.pngBlob) return;
    triggerBlobDownload(payload.pngBlob, payload.pngFileName || 'سند.png');
    setStatusNotice(`تم تحميل الصورة: ${payload.pngFileName || 'سند.png'}`);
  };

  const handleCopyMessage = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(payload.shareMessageText);
      } else {
        const ta = document.createElement('textarea');
        ta.value = payload.shareMessageText;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      setStatusNotice('تم نسخ نص الرسالة إلى الحافظة');
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setStatusNotice('تعذر النسخ التلقائي، يمكنك تحديد النص ونسخه يدوياً.');
    }
  };

  const handleOpenWhatsAppWithText = () => {
    const url =
      payload.customerPhone && payload.customerPhone.trim()
        ? buildWhatsAppUrl(payload.customerPhone, payload.shareMessageText)
        : `https://wa.me/?text=${encodeURIComponent(payload.shareMessageText)}`;
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label={payload.title}
      className="no-print fixed inset-0 z-[60] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[92dvh] bg-white dark:bg-slate-900 rounded-3xl border-2 border-[#C9A227]/80 shadow-2xl flex flex-col overflow-hidden my-auto"
      >
        {/* Waffi Official Header */}
        <div className="bg-[#0B3D2E] text-white px-4 py-3 border-b-2 border-[#C9A227] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {payload.primaryFileType === 'pdf' ? (
              <FileText className="w-4 h-4 text-[#C9A227] shrink-0" />
            ) : (
              <ImageIcon className="w-4 h-4 text-[#C9A227] shrink-0" />
            )}
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-white truncate">{payload.title}</h3>
              <p className="text-[11px] text-[#C9A227] font-bold truncate">{primaryFileName}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق المعاينة"
            className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Preview Body */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3 bg-[#F4F7FB] dark:bg-slate-950">
          {/* Document Visual Preview (PDF Rendered Pages or Crisp Voucher PNG) */}
          <div className="rounded-2xl bg-white border border-slate-200 dark:border-slate-700 p-2 shadow-xs">
            <div className="flex items-center justify-between px-2 pb-1.5 mb-1.5 border-b border-slate-100 text-[11px] font-bold text-slate-600">
              <span>
                {payload.primaryFileType === 'pdf'
                  ? 'معاينة ملف PDF قبل الإرسال'
                  : 'معاينة صورة السند (PNG) قبل الإرسال'}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-[#F3F8F5] text-[#0B3D2E] border border-[#C9A227]/60 text-[10px]">
                {payload.primaryFileType === 'pdf' ? 'PDF' : 'PNG'}
              </span>
            </div>
            <div className="max-h-[42dvh] overflow-y-auto rounded-xl bg-slate-50 border border-slate-100 flex justify-center p-1">
              <img
                src={payload.previewImageUrl}
                alt={payload.title}
                className="w-full h-auto rounded-lg object-contain bg-white"
              />
            </div>
          </div>

          {/* Accompanying WhatsApp / Share Message Preview */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#C9A227]/50 p-3 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-extrabold text-[#0B3D2E] dark:text-[#C9A227]">
              <span>نص الرسالة المرفقة مع الملف:</span>
              <button
                type="button"
                onClick={() => void handleCopyMessage()}
                className="px-2 py-0.5 rounded-lg bg-[#F3F8F5] dark:bg-slate-800 hover:bg-emerald-100 text-[#0B3D2E] dark:text-[#C9A227] inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copied ? 'تم النسخ' : 'نسخ النص'}</span>
              </button>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed bg-slate-50 dark:bg-slate-950 rounded-xl p-2.5 border border-slate-200/80 dark:border-slate-800">
              {payload.shareMessageText}
            </p>
          </div>

          {statusNotice && (
            <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-200 text-center">
              {statusNotice}
            </div>
          )}
        </div>

        {/* Action Footer: Direct File Share (Android/iOS Web Share API) + Fallback Download PDF/PNG & Copy */}
        <div className="p-3.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 space-y-2 shrink-0">
          {supportsFileShare && primaryFile ? (
            <button
              type="button"
              disabled={sharing}
              onClick={() => void handleNativeFileShare()}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer transition-colors"
            >
              <Share2 className="w-4 h-4" />
              <span>
                {sharing
                  ? 'جارٍ فتح نافذة المشاركة...'
                  : payload.primaryFileType === 'pdf'
                  ? 'إرسال ملف PDF عبر واتساب / مشاركة'
                  : 'إرسال صورة السند عبر واتساب / مشاركة'}
              </span>
            </button>
          ) : (
            <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl px-3 py-1.5 text-center">
              هذا المتصفح لا يدعم إرسال الملفات مباشرة — حمّل الملف أدناه أو انسخ الرسالة لإرسالها في واتساب
            </div>
          )}

          {/* Always-Accessible Download PDF / Download Image / Copy Message Buttons */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {payload.pdfBlob && (
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="min-h-[38px] px-2.5 py-2 rounded-xl bg-[#0B3D2E] hover:bg-[#082d22] text-white border border-[#C9A227]/60 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <FileDown className="w-3.5 h-3.5 text-[#C9A227]" />
                <span>تحميل PDF</span>
              </button>
            )}

            {payload.pngBlob && (
              <button
                type="button"
                onClick={handleDownloadPng}
                className="min-h-[38px] px-2.5 py-2 rounded-xl bg-[#0B3D2E] hover:bg-[#082d22] text-white border border-[#C9A227]/60 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <ImageIcon className="w-3.5 h-3.5 text-[#C9A227]" />
                <span>تحميل صورة</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleCopyMessage()}
              className="min-h-[38px] px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors col-span-2 sm:col-span-1"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#0B3D2E] dark:text-[#C9A227]" />
              )}
              <span>{copied ? 'تم النسخ' : 'نسخ نص الرسالة'}</span>
            </button>
          </div>

          {!supportsFileShare && (
            <button
              type="button"
              onClick={handleOpenWhatsAppWithText}
              className="w-full min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>فتح محادثة واتساب مع العميل</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
