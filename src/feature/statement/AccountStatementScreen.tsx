import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Eye,
  FileDown,
  FileSpreadsheet,
  Image as ImageIcon,
  Maximize2,
  MessageCircle,
  Minimize2,
  Palette,
  Printer,
  RotateCcw,
  Share2,
  UserPlus,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AccountStatement,
  Currency,
  Language,
  TransactionDirection,
  TransactionType,
} from '../../domain/model/types';
import {
  CURRENCY_CONFIGS,
  getTodayIsoDate,
} from '../../core/formatting/formatters';
import { formatMinorAmountWithFullCurrency } from '../../core/formatting/arabicWords';
import {
  buildArabicStatementFileName,
  buildStatementShareCaption,
  generateElementPdfAndPngBlobs,
  generateStatementPdfFromData,
} from '../../core/export/reportExporter';
import {
  DocumentSharePreviewModal,
  ShareDocumentPayload,
} from '../../core/share/DocumentSharePreviewModal';
import {
  StatementPdfExporter,
  StatementThemeStyle,
  UnifiedAccountStatementDocument,
  buildMultiCurrencyAccountStatements,
} from '../../core/pdf/statementGenerator';
import { getStrings } from '../../core/i18n/strings';
import { AppButton, AppCard } from '../../core/designsystem/components';
import { useLedger } from '../../state/LedgerContext';

const STATEMENT_CURRENCIES: Currency[] = [
  Currency.SAR, // ريال سعودي
  Currency.YER, // ريال يمني
  Currency.USD, // دولار أمريكي
];

interface StatementThemeOption extends StatementThemeStyle {
  id: string;
  nameAr: string;
  nameEn: string;
}

const STATEMENT_THEMES: StatementThemeOption[] = [
  {
    id: 'waffi-official',
    nameAr: 'أخضر وَفّي مع ذهبي',
    nameEn: 'Waffi Green & Gold',
    primaryHex: '#0B3D2E',
    secondaryHex: '#C9A227',
    softBgHex: '#F3F8F5',
    borderHex: '#C9A227',
  },
  {
    id: 'emerald',
    nameAr: 'أخضر زمردي بنكي',
    nameEn: 'Bank Emerald',
    primaryHex: '#065F46',
    secondaryHex: '#047857',
    softBgHex: '#ECFDF5',
    borderHex: '#6EE7B7',
  },
  {
    id: 'navy',
    nameAr: 'كحلي تنفيذي',
    nameEn: 'Executive Navy',
    primaryHex: '#0F172A',
    secondaryHex: '#1E293B',
    softBgHex: '#F1F5F9',
    borderHex: '#94A3B8',
  },
  {
    id: 'amber-gold',
    nameAr: 'ذهبي معتمد',
    nameEn: 'Classic Gold',
    primaryHex: '#92400E',
    secondaryHex: '#B45309',
    softBgHex: '#FFFBEB',
    borderHex: '#FCD34D',
  },
];

type PopupWindowSize = 'compact' | 'fit' | 'fullscreen';

function getInitialFitZoom(): number {
  if (typeof window === 'undefined') return 90;
  if (window.innerWidth < 480) return 65;
  if (window.innerWidth < 768) return 80;
  return 95;
}

function buildSamplePreviewStatements(today: string): AccountStatement[] {
  const nowIso = new Date().toISOString();
  return [
    {
      accountId: 'sample-acc-1',
      accountName: 'مؤسسة النور للتجارة والتوريدات',
      accountPhone: '967771234567',
      currency: Currency.SAR,
      currencyNameAr: CURRENCY_CONFIGS[Currency.SAR].nameAr,
      currencyNameEn: CURRENCY_CONFIGS[Currency.SAR].nameEn,
      fromDate: `${today.slice(0, 8)}01`,
      toDate: today,
      openingBalanceMinor: 0,
      totalDebitMinor: 680000, // 6,800 SAR
      totalCreditMinor: 230000, // 2,300 SAR
      totalPaymentsMinor: 230000,
      finalBalanceMinor: 450000, // 4,500 SAR
      generatedAtIso: nowIso,
      transactions: [
        {
          transactionId: 'sample-tx-3',
          sequenceNumber: 1001,
          occurredAt: `${today.slice(0, 8)}03T11:00:00Z`,
          type: TransactionType.DEBT,
          direction: TransactionDirection.FOR_ME,
          note: 'مستحقات عقد توريد تجهيزات بالريال السعودي',
          debitMinor: 680000,
          creditMinor: 0,
          runningBalanceMinor: 680000,
        },
        {
          transactionId: 'sample-tx-4',
          sequenceNumber: 1002,
          occurredAt: `${today.slice(0, 8)}06T16:20:00Z`,
          type: TransactionType.PAYMENT,
          direction: TransactionDirection.IN,
          note: 'سداد الدفعة الأولى نقداً في الصندوق',
          debitMinor: 0,
          creditMinor: 230000,
          runningBalanceMinor: 450000,
        },
      ],
    },
    {
      accountId: 'sample-acc-1',
      accountName: 'مؤسسة النور للتجارة والتوريدات',
      accountPhone: '967771234567',
      currency: Currency.YER,
      currencyNameAr: CURRENCY_CONFIGS[Currency.YER].nameAr,
      currencyNameEn: CURRENCY_CONFIGS[Currency.YER].nameEn,
      fromDate: `${today.slice(0, 8)}01`,
      toDate: today,
      openingBalanceMinor: 5000000, // 50,000 YER
      totalDebitMinor: 15000000, // 150,000 YER
      totalCreditMinor: 6000000, // 60,000 YER
      totalPaymentsMinor: 6000000,
      finalBalanceMinor: 14000000, // 140,000 YER
      generatedAtIso: nowIso,
      transactions: [
        {
          transactionId: 'sample-tx-1',
          sequenceNumber: 1003,
          occurredAt: `${today.slice(0, 8)}02T10:30:00Z`,
          type: TransactionType.DEBT,
          direction: TransactionDirection.FOR_ME,
          note: 'توريد بضاعة آجلة — فاتورة مبيعات رقم 101',
          debitMinor: 15000000,
          creditMinor: 0,
          runningBalanceMinor: 20000000,
        },
        {
          transactionId: 'sample-tx-2',
          sequenceNumber: 1004,
          occurredAt: `${today.slice(0, 8)}05T14:15:00Z`,
          type: TransactionType.PAYMENT,
          direction: TransactionDirection.IN,
          note: 'دفعة سداد نقدية مستلمة بموجب إيصال قبض',
          debitMinor: 0,
          creditMinor: 6000000,
          runningBalanceMinor: 14000000,
        },
      ],
    },
  ];
}

export const AccountStatementScreen: React.FC = () => {
  const { snapshot, statementAccountId, openAccountModal, showToast } = useLedger();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const s = getStrings(lang);
  const today = getTodayIsoDate();

  const activeAccounts = useMemo(
    () => snapshot.accounts.filter((a) => !a.archived),
    [snapshot.accounts]
  );

  const [selectedAccountId, setSelectedAccountId] = useState<string>(
    () => statementAccountId || activeAccounts[0]?.id || ''
  );
  const [selectedCurrency, setSelectedCurrency] = useState<'ALL' | Currency>('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedTheme, setSelectedTheme] = useState<StatementThemeOption>(STATEMENT_THEMES[0]);
  const [copied] = useState(false);
  const [exportingType, setExportingType] = useState<null | 'pdf' | 'png' | 'xlsx' | 'share'>(null);
  const [sharePreviewPayload, setSharePreviewPayload] = useState<ShareDocumentPayload | null>(null);
  const statementDocRef = useRef<HTMLDivElement | null>(null);

  // Popup Preview Modal state — opens in a screen-fitting popup window with zoom & resize controls
  const [isPopupOpen, setIsPopupOpen] = useState(true);
  const [windowSize, setWindowSize] = useState<PopupWindowSize>('fit');
  const [zoomPercent, setZoomPercent] = useState<number>(() => getInitialFitZoom());

  useEffect(() => {
    if (statementAccountId) {
      setSelectedAccountId(statementAccountId);
      setIsPopupOpen(true);
    }
  }, [statementAccountId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isPopupOpen) {
        setIsPopupOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isPopupOpen]);

  const selectedAccount = useMemo(
    () =>
      snapshot.accounts.find((a) => a.id === selectedAccountId) ?? activeAccounts[0],
    [snapshot.accounts, selectedAccountId, activeAccounts]
  );

  const isSampleMode = activeAccounts.length === 0 || !selectedAccount;

  const allCurrencyStatements = useMemo(() => {
    if (!selectedAccount) {
      return buildSamplePreviewStatements(today);
    }
    return buildMultiCurrencyAccountStatements({
      account: selectedAccount,
      transactions: snapshot.ledger_transactions,
      selectedCurrency: 'ALL',
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
    });
  }, [selectedAccount, snapshot.ledger_transactions, fromDate, toDate, today]);

  const currencyTxCounts = useMemo(() => {
    const counts: Record<'ALL' | Currency, number> = {
      ALL: 0,
      [Currency.SAR]: 0,
      [Currency.YER]: 0,
      [Currency.USD]: 0,
    };
    for (const st of allCurrencyStatements) {
      counts[st.currency] = st.transactions.length;
      counts.ALL += st.transactions.length;
    }
    return counts;
  }, [allCurrencyStatements]);

  const statements = useMemo(() => {
    if (!selectedAccount) {
      const sample = buildSamplePreviewStatements(today);
      return selectedCurrency === 'ALL'
        ? sample
        : sample.filter((st) => st.currency === selectedCurrency);
    }
    return buildMultiCurrencyAccountStatements({
      account: selectedAccount,
      transactions: snapshot.ledger_transactions,
      selectedCurrency,
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
    });
  }, [selectedAccount, snapshot.ledger_transactions, selectedCurrency, fromDate, toDate, today]);

  const handleZoomIn = () => {
    setZoomPercent((prev) => Math.min(150, prev + 10));
  };

  const handleZoomOut = () => {
    setZoomPercent((prev) => Math.max(50, prev - 10));
  };

  const handleZoomFit = () => {
    setZoomPercent(getInitialFitZoom());
    setWindowSize('fit');
  };

  const handlePrint = () => {
    StatementPdfExporter.printPdf();
  };

  const handleDownloadPdf = async () => {
    if (statements.length === 0 || exportingType) return;
    setExportingType('pdf');
    try {
      await StatementPdfExporter.downloadStatementPdf({
        element: statementDocRef.current,
        statements,
      });
      showToast(
        isAr ? 'تم حفظ كشف الحساب بصيغة PDF بنجاح' : 'Account statement saved as PDF',
        'success'
      );
    } catch {
      showToast(
        isAr ? 'تعذر إنشاء ملف PDF، يمكنك استخدام خيار الطباعة.' : 'Failed to create PDF file.',
        'error'
      );
    } finally {
      setExportingType(null);
    }
  };

  const handleDownloadImage = async () => {
    if (statements.length === 0 || exportingType) return;
    setExportingType('png');
    try {
      await StatementPdfExporter.downloadStatementImage({
        element: statementDocRef.current,
        statements,
      });
      showToast(
        isAr ? 'تم تصدير كشف الحساب كصورة PNG بنجاح' : 'Account statement exported as PNG',
        'success'
      );
    } catch {
      showToast(
        isAr ? 'تعذر تصدير الصورة حالياً.' : 'Failed to export PNG image.',
        'error'
      );
    } finally {
      setExportingType(null);
    }
  };

  const handleDownloadExcel = () => {
    if (statements.length === 0 || exportingType) return;
    setExportingType('xlsx');
    try {
      StatementPdfExporter.downloadStatementExcel({
        statements,
        appName: s.appName,
        businessName: snapshot.app_settings.businessName,
        language: lang,
      });
      showToast(
        isAr ? 'تم تصدير كشف الحساب بصيغة Excel بنجاح' : 'Account statement exported to Excel',
        'success'
      );
    } catch {
      showToast(
        isAr ? 'تعذر تصدير ملف إكسل.' : 'Failed to export Excel file.',
        'error'
      );
    } finally {
      setExportingType(null);
    }
  };

  const openStatementSharePreview = async () => {
    if (statements.length === 0 || exportingType) return;
    setExportingType('share');
    try {
      const primary = statements[0];
      const generated = statementDocRef.current
        ? await generateElementPdfAndPngBlobs(statementDocRef.current, { widthPx: 1040, scale: 2 })
        : await generateStatementPdfFromData({
            statements,
            businessName: snapshot.app_settings.businessName,
            language: lang,
          });

      setSharePreviewPayload({
        kind: 'statement',
        title: `مشاركة كشف حساب — ${primary.accountName}`,
        primaryFileType: 'pdf',
        pdfBlob: generated.pdfBlob,
        pdfFileName: buildArabicStatementFileName(primary.accountName, '.pdf'),
        pngBlob: generated.pngBlob,
        pngFileName: buildArabicStatementFileName(primary.accountName, '.png'),
        previewImageUrl: generated.previewDataUrl,
        shareMessageText: buildStatementShareCaption(statements),
        customerPhone: primary.accountPhone,
      });
    } catch {
      showToast(
        isAr ? 'تعذر تجهيز ملف PDF لكشف الحساب حالياً.' : 'Failed to prepare statement PDF.',
        'error'
      );
    } finally {
      setExportingType(null);
    }
  };

  const handleShare = () => {
    void openStatementSharePreview();
  };

  const handleShareWhatsApp = () => {
    void openStatementSharePreview();
  };

  const renderCurrencyFilterChips = (compact = false) => {
    const options: Array<{ value: 'ALL' | Currency; label: string; count: number }> = [
      {
        value: 'ALL',
        label: isAr ? 'عرض الكل معاً' : 'Show All',
        count: currencyTxCounts.ALL,
      },
      ...STATEMENT_CURRENCIES.map((c) => ({
        value: c,
        label: isAr ? `${CURRENCY_CONFIGS[c].nameAr} (${c})` : `${CURRENCY_CONFIGS[c].nameEn} (${c})`,
        count: currencyTxCounts[c],
      })),
    ];

    return (
      <div
        role="group"
        aria-label={isAr ? 'تصفية الحركات حسب العملة' : 'Filter transactions by currency'}
        className="flex flex-wrap items-center gap-1.5"
      >
        {options.map((opt) => {
          const active = selectedCurrency === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => setSelectedCurrency(opt.value)}
              className={`${
                compact ? 'min-h-[30px] px-2.5 py-1 text-[11px]' : 'min-h-[34px] px-3 py-1.5 text-xs'
              } rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer glass-6d-base ${
                active ? 'glass-6d-primary' : 'glass-6d-surface'
              }`}
            >
              <span>{opt.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-md font-num text-[10px] ${
                  active
                    ? 'bg-white/25 text-white'
                    : 'bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {opt.count}
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  const renderUnifiedDocument = () => (
    <UnifiedAccountStatementDocument
      statements={statements}
      appName={s.appName}
      businessName={snapshot.app_settings.businessName}
      language={lang}
      theme={selectedTheme}
      allTransactions={snapshot.ledger_transactions}
      allPromises={snapshot.payment_promises}
    />
  );

  const popupSizeClass =
    windowSize === 'fullscreen'
      ? 'w-screen h-[100dvh] max-w-none max-h-none rounded-none'
      : windowSize === 'compact'
      ? 'w-full max-w-2xl max-h-[82dvh] rounded-3xl'
      : 'w-full max-w-5xl max-h-[90dvh] rounded-3xl';

  return (
    <div className="space-y-4">
      {/* Notice banner if showing sample statement because no accounts exist yet */}
      {isSampleMode && (
        <AppCard
          padding="sm"
          className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-blue-50/80 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900"
        >
          <div className="flex items-center gap-2.5 text-xs text-blue-900 dark:text-blue-200">
            <FileSpreadsheet className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
            <span>
              {isAr
                ? 'لا توجد حسابات مسجلة بعد. أضف حسابك الأول لإصدار كشف حسابه الرسمي.'
                : 'No accounts registered yet. Add your first account to generate its official statement.'}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <AppButton
              size="sm"
              variant="primary"
              icon={<UserPlus className="w-3.5 h-3.5" />}
              onClick={() => openAccountModal()}
            >
              {isAr ? 'حساب جديد' : 'Add Account'}
            </AppButton>
          </div>
        </AppCard>
      )}

      {/* Selection Bar: Account (WITHOUT currency suffix), Currency Filter, From Date, To Date & Popup Trigger */}
      <AppCard padding="sm" className="no-print space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {isAr ? 'اسم الحساب' : 'Account'}
            </label>
            <select
              value={selectedAccount?.id ?? 'sample'}
              disabled={isSampleMode}
              onChange={(e) => setSelectedAccountId(e.target.value)}
              className="w-full min-h-[40px] px-3 py-1.5 text-xs font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            >
              {isSampleMode ? (
                <option value="sample">
                  {isAr ? 'مؤسسة النور للتجارة والتوريدات' : 'Al-Noor Trading Co.'}
                </option>
              ) : (
                activeAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {isAr ? 'تصفية حسب العملة' : 'Filter by Currency'}
            </label>
            <select
              value={selectedCurrency}
              onChange={(e) => setSelectedCurrency(e.target.value as 'ALL' | Currency)}
              className="w-full min-h-[40px] px-3 py-1.5 text-xs font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            >
              <option value="ALL">
                {isAr
                  ? 'عرض الكل معاً (كشف موحّد لكل العملات)'
                  : 'Show All Together (Unified Statement)'}
              </option>
              {STATEMENT_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {isAr ? CURRENCY_CONFIGS[c].nameAr : CURRENCY_CONFIGS[c].nameEn} ({c})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {isAr ? 'من تاريخ (ميلادي)' : 'From Date (Gregorian)'}
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full min-h-[40px] px-3 py-1.5 text-xs font-num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {isAr ? 'إلى تاريخ (ميلادي)' : 'To Date (Gregorian)'}
            </label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full min-h-[40px] px-3 py-1.5 text-xs font-num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        {/* One-Tap Currency Filter Bar (Show All Together or Specific Currency) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800">
          <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
            {isAr ? 'تصفية حركات الكشف بالعملة:' : 'Filter Statement by Currency:'}
          </span>
          {renderCurrencyFilterChips(false)}
        </div>

        {/* Theme Palette + Popup Preview & Export Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 me-1">
              <Palette className="w-3.5 h-3.5 text-blue-600" />
              {isAr ? 'اللون:' : 'Theme:'}
            </span>
            {STATEMENT_THEMES.map((theme) => {
              const active = selectedTheme.id === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => setSelectedTheme(theme)}
                  className={`min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer glass-6d-base ${
                    active ? 'glass-6d-primary' : 'glass-6d-surface'
                  }`}
                >
                  <span
                    style={{ backgroundColor: theme.primaryHex }}
                    className="w-2.5 h-2.5 rounded-full border border-white/80"
                  />
                  <span>{isAr ? theme.nameAr : theme.nameEn}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <AppButton
              size="sm"
              variant="primary"
              icon={<Eye className="w-3.5 h-3.5" />}
              onClick={() => setIsPopupOpen(true)}
            >
              {isAr ? 'معاينة الكشف' : 'Preview Statement'}
            </AppButton>
            <AppButton
              size="sm"
              variant="primary"
              disabled={exportingType !== null}
              icon={<FileDown className="w-3.5 h-3.5" />}
              onClick={() => void handleDownloadPdf()}
            >
              {exportingType === 'pdf'
                ? isAr
                  ? 'جارٍ الحفظ...'
                  : 'Saving...'
                : isAr
                ? 'حفظ PDF'
                : 'Save PDF'}
            </AppButton>
            <AppButton
              size="sm"
              variant="outline"
              disabled={exportingType !== null}
              icon={<ImageIcon className="w-3.5 h-3.5" />}
              onClick={() => void handleDownloadImage()}
            >
              {exportingType === 'png'
                ? isAr
                  ? 'جارٍ التصدير...'
                  : 'Exporting...'
                : isAr
                ? 'تصدير صورة'
                : 'Image'}
            </AppButton>
            <AppButton
              size="sm"
              variant="outline"
              disabled={exportingType !== null}
              icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
              onClick={handleDownloadExcel}
            >
              {isAr ? 'تصدير إكسل' : 'Excel'}
            </AppButton>
            <AppButton
              size="sm"
              variant="outline"
              icon={<Printer className="w-3.5 h-3.5" />}
              onClick={handlePrint}
            >
              {isAr ? 'طباعة' : 'Print'}
            </AppButton>
            <AppButton
              size="sm"
              variant="secondary"
              icon={copied ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
              onClick={handleShare}
            >
              {copied ? (isAr ? 'تم النسخ' : 'Copied') : isAr ? 'مشاركة' : 'Share'}
            </AppButton>
          </div>
        </div>
      </AppCard>

      {/* Compact Quick-Summary Cards on the background screen when popup is closed */}
      <div className="no-print grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {statements.map((stmt) => {
          const currencyFullName = isAr ? stmt.currencyNameAr : stmt.currencyNameEn;
          const directionWord =
            stmt.finalBalanceMinor > 0
              ? s.common.forMe
              : stmt.finalBalanceMinor < 0
              ? s.common.onMe
              : s.common.settled;

          return (
            <AppCard
              key={stmt.currency}
              onClick={() => setIsPopupOpen(true)}
              className="flex items-center justify-between gap-4 border-blue-200/80 dark:border-blue-900/60"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                    {stmt.accountName}
                  </span>
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                    {currencyFullName}
                  </span>
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {isAr
                    ? `عدد القيود: ${stmt.transactions.length} · اضغط لفتح معاينة الكشف الموحّد`
                    : `${stmt.transactions.length} entries · Click to open unified statement preview`}
                </div>
              </div>
              <div className="text-end shrink-0">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {isAr ? 'الرصيد المتبقي' : 'Remaining Balance'} ({directionWord})
                </div>
                <div className="text-sm sm:text-base font-extrabold font-num text-blue-700 dark:text-blue-400 mt-0.5">
                  {formatMinorAmountWithFullCurrency(
                    Math.abs(stmt.finalBalanceMinor),
                    stmt.currency,
                    lang
                  )}
                </div>
              </div>
            </AppCard>
          );
        })}
      </div>

      {/* Offscreen printable & exportable container when popup is closed so PDF/Image/Print always work */}
      {!isPopupOpen && (
        <div
          ref={statementDocRef}
          id="mizan-pdf-statement"
          dir={isAr ? 'rtl' : 'ltr'}
          className="fixed -left-[10000px] top-0 w-[1040px] pointer-events-none opacity-0 print:static print:opacity-100 print:w-full"
        >
          {renderUnifiedDocument()}
        </div>
      )}

      {/* Screen-Fitting Popup Statement Preview Window with Zoom Out / Zoom In & Currency Filter */}
      {isPopupOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={isAr ? 'وَفّي - كشف حساب' : 'Waffi - Account Statement'}
          className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/75 backdrop-blur-sm"
        >
          <div
            className="fixed inset-0"
            onClick={() => setIsPopupOpen(false)}
            aria-hidden="true"
          />

          <div
            className={`relative z-10 bg-slate-100 dark:bg-slate-900 border-2 border-[#C9A227]/70 dark:border-[#C9A227]/50 shadow-2xl flex flex-col overflow-hidden transition-all duration-200 ${popupSizeClass}`}
          >
            {/* Popup Top Control Bar: Statement Header Title, Account Switcher, Zoom Out / Zoom In, Window Size Toggle & Export */}
            <div className="no-print bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 py-2.5 space-y-2 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {/* Left/Start: Statement Title + Account Switcher inside Popup */}
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-extrabold bg-[#0B3D2E] text-white border border-[#C9A227]">
                    <span>{isAr ? 'وَفّي - كشف حساب' : 'Waffi - Account Statement'}</span>
                  </span>
                  <select
                    aria-label={isAr ? 'اسم الحساب' : 'Account'}
                    value={selectedAccount?.id ?? 'sample'}
                    disabled={isSampleMode}
                    onChange={(e) => setSelectedAccountId(e.target.value)}
                    className="min-h-[34px] px-2.5 py-1 text-xs font-bold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 max-w-[200px] truncate"
                  >
                    {isSampleMode ? (
                      <option value="sample">
                        {isAr ? 'مؤسسة النور للتجارة والتوريدات' : 'Al-Noor Trading Co.'}
                      </option>
                    ) : (
                      activeAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {/* Center: Zoom Out (-) / Percentage / Zoom In (+) / Fit to Screen Controls */}
                <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800/90 px-2 py-1 rounded-xl border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={handleZoomOut}
                    title={isAr ? 'تصغير الكشف' : 'Zoom Out'}
                    className="min-w-[30px] min-h-[30px] px-2 rounded-lg flex items-center justify-center gap-1 text-xs font-bold cursor-pointer glass-6d-base glass-6d-surface"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{isAr ? 'تصغير' : 'Out'}</span>
                  </button>

                  <span className="min-w-[46px] text-center text-xs font-num font-extrabold text-blue-700 dark:text-blue-300">
                    {zoomPercent}%
                  </span>

                  <button
                    type="button"
                    onClick={handleZoomIn}
                    title={isAr ? 'تكبير الكشف' : 'Zoom In'}
                    className="min-w-[30px] min-h-[30px] px-2 rounded-lg flex items-center justify-center gap-1 text-xs font-bold cursor-pointer glass-6d-base glass-6d-surface"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{isAr ? 'تكبير' : 'In'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleZoomFit}
                    title={isAr ? 'ملائمة للشاشة' : 'Fit to Screen'}
                    className="min-h-[30px] px-2 rounded-lg flex items-center justify-center gap-1 text-[11px] font-bold cursor-pointer glass-6d-base glass-6d-surface"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{isAr ? 'ملائمة' : 'Fit'}</span>
                  </button>
                </div>

                {/* Right/End: Window Size Toggle (Compact / Fit / Fullscreen) + Print/Download/Close */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setWindowSize((prev) =>
                        prev === 'fullscreen' ? 'fit' : prev === 'fit' ? 'compact' : 'fullscreen'
                      )
                    }
                    title={
                      windowSize === 'fullscreen'
                        ? isAr
                          ? 'تصغير النافذة'
                          : 'Restore Window'
                        : isAr
                        ? 'تكبير / تصغير النافذة'
                        : 'Resize Window'
                    }
                    className="min-h-[34px] px-2.5 rounded-xl flex items-center justify-center gap-1 text-xs font-bold cursor-pointer glass-6d-base glass-6d-surface"
                  >
                    {windowSize === 'fullscreen' ? (
                      <>
                        <Minimize2 className="w-3.5 h-3.5" />
                        <span className="hidden md:inline">{isAr ? 'تصغير النافذة' : 'Restore'}</span>
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-3.5 h-3.5" />
                        <span className="hidden md:inline">
                          {windowSize === 'compact'
                            ? isAr
                              ? 'ملء الشاشة'
                              : 'Maximize'
                            : isAr
                            ? 'حجم النافذة'
                            : 'Window'}
                        </span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={exportingType !== null}
                    onClick={() => void handleDownloadPdf()}
                    title={isAr ? 'حفظ الكشف بصيغة PDF' : 'Save Statement as PDF'}
                    className="min-h-[34px] px-2.5 rounded-xl flex items-center justify-center gap-1 text-xs font-bold cursor-pointer glass-6d-base glass-6d-primary disabled:opacity-60"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>
                      {exportingType === 'pdf'
                        ? isAr
                          ? 'جارٍ الحفظ...'
                          : 'Saving...'
                        : isAr
                        ? 'حفظ PDF'
                        : 'PDF'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={exportingType !== null}
                    onClick={() => void handleDownloadImage()}
                    title={isAr ? 'تصدير كصورة PNG' : 'Export as PNG Image'}
                    className="min-h-[34px] px-2.5 rounded-xl flex items-center justify-center gap-1 text-xs font-bold cursor-pointer glass-6d-base glass-6d-surface disabled:opacity-60"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{isAr ? 'صورة' : 'PNG'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={exportingType !== null}
                    onClick={handleDownloadExcel}
                    title={isAr ? 'تصدير إلى Excel' : 'Export to Excel'}
                    className="min-h-[34px] px-2.5 rounded-xl flex items-center justify-center gap-1 text-xs font-bold cursor-pointer glass-6d-base glass-6d-surface disabled:opacity-60"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{isAr ? 'إكسل' : 'Excel'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePrint}
                    title={isAr ? 'طباعة' : 'Print'}
                    className="min-w-[34px] min-h-[34px] px-2 rounded-xl flex items-center justify-center cursor-pointer glass-6d-base glass-6d-surface"
                  >
                    <Printer className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={handleShareWhatsApp}
                    title={isAr ? 'مشاركة واتساب مع العميل' : 'Share via WhatsApp'}
                    className="min-h-[34px] px-2.5 rounded-xl flex items-center justify-center gap-1 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{isAr ? 'واتساب' : 'WhatsApp'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleShare}
                    title={isAr ? 'مشاركة' : 'Share'}
                    className="min-w-[34px] min-h-[34px] px-2 rounded-xl flex items-center justify-center cursor-pointer glass-6d-base glass-6d-surface"
                  >
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Share2 className="w-3.5 h-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsPopupOpen(false)}
                    aria-label={isAr ? 'إغلاق المعاينة' : 'Close Preview'}
                    className="min-w-[34px] min-h-[34px] rounded-xl flex items-center justify-center text-slate-600 hover:text-red-600 dark:text-slate-300 cursor-pointer glass-6d-base glass-6d-surface"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Dedicated Currency Filter Row inside Popup Preview */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  {isAr ? 'تصفية الحركات بالعملة:' : 'Filter by Currency:'}
                </span>
                {renderCurrencyFilterChips(true)}
              </div>
            </div>

            {/* Scrollable & Zoomable Unified Statement Viewport */}
            <div className="flex-1 overflow-auto p-3 sm:p-6 flex justify-center items-start">
              <div
                ref={statementDocRef}
                id="mizan-pdf-statement"
                dir={isAr ? 'rtl' : 'ltr'}
                style={{
                  zoom: `${zoomPercent}%`,
                }}
                className="w-full max-w-4xl transition-all duration-150 origin-top"
              >
                {renderUnifiedDocument()}
              </div>
            </div>
          </div>
        </div>
      )}
      <DocumentSharePreviewModal
        payload={sharePreviewPayload}
        onClose={() => setSharePreviewPayload(null)}
      />
    </div>
  );
};
