import {
  Currency,
  DebtPaymentMethod,
  DebtReceipt,
  DebtReceiptType,
  Language,
} from '../../domain/model/types';
import { CURRENCY_CONFIGS, formatDateDisplay } from '../formatting/formatters';
import { formatMinorAmountWithFullCurrency } from '../formatting/arabicWords';
import { getStrings } from '../i18n/strings';

export interface DebtReceiptThemeOption {
  id: 'royal_blue' | 'emerald_green' | 'amber_gold' | 'classic_navy';
  nameAr: string;
  nameEn: string;
  primaryHex: string;
  borderHex: string;
  badgeBgHex: string;
  softBgHex: string;
}

export const DEBT_RECEIPT_THEMES: DebtReceiptThemeOption[] = [
  {
    id: 'royal_blue',
    nameAr: 'أزرق رسمي',
    nameEn: 'Royal Blue',
    primaryHex: '#1D4ED8',
    borderHex: '#93C5FD',
    badgeBgHex: '#EFF6FF',
    softBgHex: '#F8FAFC',
  },
  {
    id: 'emerald_green',
    nameAr: 'أخضر مالي',
    nameEn: 'Emerald Green',
    primaryHex: '#15803D',
    borderHex: '#86EFAC',
    badgeBgHex: '#F0FDF4',
    softBgHex: '#F8FAFC',
  },
  {
    id: 'amber_gold',
    nameAr: 'ذهبي كلاسيكي',
    nameEn: 'Classic Gold',
    primaryHex: '#B45309',
    borderHex: '#FCD34D',
    badgeBgHex: '#FFFBEB',
    softBgHex: '#FAF9F6',
  },
  {
    id: 'classic_navy',
    nameAr: 'كحلي رسمي',
    nameEn: 'Executive Navy',
    primaryHex: '#0F172A',
    borderHex: '#CBD5E1',
    badgeBgHex: '#F1F5F9',
    softBgHex: '#F8FAFC',
  },
];

/**
 * DebtReceiptPdfExporter — Local-first official Arabic RTL PDF exporter & FileProvider share handler
 * for "سند دين" and "سند استلام دين".
 * Always displays the full currency name next to the amount and in all financial fields.
 * Zero remittance or wire transfer fields or terminology.
 */
export class DebtReceiptPdfExporter {
  public static getDocumentTitle(type: DebtReceiptType, language: Language = Language.AR): string {
    return getStrings(language).debtReceiptTypes[type];
  }

  public static getPaymentMethodLabel(
    method: DebtPaymentMethod,
    language: Language = Language.AR
  ): string {
    return getStrings(language).debtPaymentMethods[method];
  }

  public static getCurrencyFullName(currency: Currency, language: Language = Language.AR): string {
    const cfg = CURRENCY_CONFIGS[currency];
    return language === Language.AR ? cfg.nameAr : cfg.nameEn;
  }

  /**
   * Builds a self-contained Arabic RTL HTML document representing the official DebtReceipt PDF.
   */
  public static buildStandaloneHtml(params: {
    receipt: DebtReceipt;
    appName: string;
    businessName?: string;
    language?: Language;
    theme?: DebtReceiptThemeOption;
  }): string {
    const {
      receipt,
      appName,
      businessName = '',
      language = Language.AR,
      theme = DEBT_RECEIPT_THEMES[0],
    } = params;
    const isAr = language === Language.AR;
    const esc = (str: string) =>
      (str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const title = this.getDocumentTitle(receipt.type, language);
    const currencyFullName = this.getCurrencyFullName(receipt.currency, language);
    const formattedAmountWithCurrency = formatMinorAmountWithFullCurrency(
      receipt.amount,
      receipt.currency,
      language
    );
    const paymentMethodLabel = this.getPaymentMethodLabel(receipt.paymentMethod, language);

    return `<!doctype html>
<html lang="${language}" dir="${isAr ? 'rtl' : 'ltr'}">
<head>
  <meta charset="utf-8" />
  <title>${esc(title)} - ${esc(receipt.documentNumber)}</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    body {
      font-family: 'IBM Plex Sans Arabic', Tahoma, Arial, sans-serif;
      color: #0F172A;
      background: #FFFFFF;
      margin: 20px;
    }
    .voucher-frame {
      border: 2px solid ${theme.primaryHex};
      border-radius: 18px;
      padding: 24px;
      background: #FFFFFF;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid ${theme.borderHex};
      padding-bottom: 16px;
      margin-bottom: 20px;
    }
    .brand {
      font-size: 18px;
      font-weight: 700;
      color: ${theme.primaryHex};
    }
    .title-badge {
      background: ${theme.badgeBgHex};
      border: 1.5px solid ${theme.primaryHex};
      color: ${theme.primaryHex};
      font-size: 20px;
      font-weight: 700;
      padding: 8px 24px;
      border-radius: 14px;
      text-align: center;
    }
    .amount-banner {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: ${theme.badgeBgHex};
      border: 1.5px solid ${theme.borderHex};
      border-radius: 14px;
      padding: 14px 18px;
      margin-bottom: 18px;
    }
    .amount-num {
      font-size: 22px;
      font-weight: 700;
      color: ${theme.primaryHex};
      font-family: 'IBM Plex Mono', monospace;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 12px;
      margin-bottom: 16px;
    }
    .party-box {
      border: 1px solid #CBD5E1;
      border-radius: 12px;
      padding: 12px 14px;
      background: ${theme.softBgHex};
    }
    .party-title {
      font-size: 12px;
      font-weight: 700;
      color: ${theme.primaryHex};
      margin-bottom: 6px;
    }
    .field-row {
      font-size: 13px;
      margin-bottom: 6px;
    }
    .details-box {
      border: 1px solid #E2E8F0;
      border-radius: 12px;
      padding: 14px;
      margin-bottom: 18px;
      font-size: 13px;
      line-height: 1.7;
    }
    .signatures {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 16px;
      margin-top: 28px;
      padding-top: 16px;
      border-top: 1px dashed #CBD5E1;
      text-align: center;
      font-size: 12px;
    }
    .sig-line {
      margin-top: 36px;
      border-bottom: 1px solid #94A3B8;
      height: 1px;
    }
    .footer {
      margin-top: 18px;
      text-align: center;
      font-size: 11px;
      color: #64748B;
    }
  </style>
</head>
<body>
  <div class="voucher-frame">
    <div class="header">
      <div>
        <div class="brand">${esc(appName)}${businessName ? ` — ${esc(businessName)}` : ''}</div>
        <div style="font-size:12px;color:#475569;margin-top:4px;">${esc(isAr ? 'مستند مالي محلي موثق' : 'Verified Local Financial Document')}</div>
      </div>
      <div class="title-badge">${esc(title)} (${esc(currencyFullName)})</div>
      <div style="font-size:12.5px;text-align:${isAr ? 'left' : 'right'};">
        <div><strong>${esc(isAr ? 'رقم السند:' : 'Receipt No:')}</strong> ${esc(receipt.documentNumber)}</div>
        <div><strong>${esc(isAr ? 'التاريخ:' : 'Date:')}</strong> ${esc(formatDateDisplay(receipt.date, language))}</div>
        <div><strong>${esc(isAr ? 'تاريخ الاستحقاق:' : 'Due Date:')}</strong> ${esc(receipt.dueDate ? formatDateDisplay(receipt.dueDate, language) : '—')}</div>
      </div>
    </div>

    <div class="amount-banner">
      <div>
        <div style="font-size:11px;color:#475569;">${esc(isAr ? 'المبلغ رقماً والعملة' : 'Amount in Figures & Currency')}</div>
        <div class="amount-num">${esc(formattedAmountWithCurrency)}</div>
      </div>
      <div style="text-align:${isAr ? 'left' : 'right'};">
        <div style="font-size:11px;color:#475569;">${esc(isAr ? 'المبلغ كتابة (التفقيط)' : 'Amount in Words')}</div>
        <div style="font-size:14px;font-weight:700;color:#0F172A;">${esc(receipt.amountWords)}</div>
      </div>
    </div>

    <div class="grid-2">
      <div class="party-box">
        <div class="party-title">${esc(isAr ? 'بيانات الدائن' : 'Creditor Details')}</div>
        <div class="field-row"><strong>${esc(isAr ? 'الاسم:' : 'Name:')}</strong> ${esc(receipt.creditorName)}</div>
        <div class="field-row"><strong>${esc(isAr ? 'رقم الهاتف:' : 'Phone:')}</strong> ${esc(receipt.creditorPhone || '—')}</div>
      </div>
      <div class="party-box">
        <div class="party-title">${esc(isAr ? 'بيانات المدين' : 'Debtor Details')}</div>
        <div class="field-row"><strong>${esc(isAr ? 'الاسم:' : 'Name:')}</strong> ${esc(receipt.debtorName)}</div>
        <div class="field-row"><strong>${esc(isAr ? 'رقم الهاتف:' : 'Phone:')}</strong> ${esc(receipt.debtorPhone || '—')}</div>
        <div class="field-row"><strong>${esc(isAr ? 'رقم الحساب:' : 'Account No:')}</strong> ${esc(receipt.accountNumber || '—')}</div>
      </div>
    </div>

    <div class="details-box">
      <div><strong>${esc(isAr ? 'العملة المعتمدة:' : 'Currency:')}</strong> ${esc(currencyFullName)} (${receipt.currency})</div>
      <div><strong>${esc(isAr ? 'طريقة السداد:' : 'Payment Method:')}</strong> ${esc(paymentMethodLabel)}</div>
      <div><strong>${esc(isAr ? 'البيان / سبب الدين:' : 'Statement / Reason:')}</strong> ${esc(receipt.statement || '—')}</div>
      <div><strong>${esc(isAr ? 'الملاحظات:' : 'Notes:')}</strong> ${esc(receipt.notes || '—')}</div>
      <div><strong>${esc(isAr ? 'اسم الشاهد / المستلم:' : 'Witness / Recipient:')}</strong> ${esc(receipt.witnessName || '—')}</div>
    </div>

    <div class="signatures">
      <div>
        <div><strong>${esc(isAr ? 'توقيع الدائن' : 'Creditor Signature')}</strong></div>
        <div style="font-size:11px;color:#64748B;margin-top:2px;">${esc(receipt.creditorName)}</div>
        <div class="sig-line"></div>
      </div>
      <div>
        <div><strong>${esc(isAr ? 'توقيع المدين' : 'Debtor Signature')}</strong></div>
        <div style="font-size:11px;color:#64748B;margin-top:2px;">${esc(receipt.debtorName)}</div>
        <div class="sig-line"></div>
      </div>
      <div>
        <div><strong>${esc(isAr ? 'توقيع الشاهد / المستلم' : 'Witness Signature')}</strong></div>
        <div style="font-size:11px;color:#64748B;margin-top:2px;">${esc(receipt.witnessName || '—')}</div>
        <div class="sig-line"></div>
      </div>
    </div>

    <div class="footer">
      ${esc(appName)} · ${esc(isAr ? `جميع المبالغ مقومة بعملة ${currencyFullName}` : `All amounts denominated in ${currencyFullName}`)}
    </div>
  </div>
</body>
</html>`;
  }

  /**
   * Triggers native print/PDF dialog for the active DebtReceipt preview.
   */
  public static exportToPdfPrint(): void {
    window.print();
  }

  /**
   * Downloads a standalone printable Arabic RTL document file locally.
   */
  public static downloadReceiptDocument(params: {
    receipt: DebtReceipt;
    appName: string;
    businessName?: string;
    language?: Language;
    theme?: DebtReceiptThemeOption;
  }): void {
    const html = this.buildStandaloneHtml(params);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${params.receipt.documentNumber}-${params.receipt.currency}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  /**
   * Shares the receipt via Web Share API (FileProvider equivalent on web/Android PWA)
   * or copies the formatted official summary to the clipboard.
   */
  public static async shareViaFileProvider(params: {
    receipt: DebtReceipt;
    appName: string;
    businessName?: string;
    language?: Language;
    theme?: DebtReceiptThemeOption;
  }): Promise<'shared' | 'copied'> {
    const { receipt, appName, businessName = '', language = Language.AR } = params;
    const isAr = language === Language.AR;
    const title = this.getDocumentTitle(receipt.type, language);
    const amountWithCurr = formatMinorAmountWithFullCurrency(
      receipt.amount,
      receipt.currency,
      language
    );
    const paymentMethodLabel = this.getPaymentMethodLabel(receipt.paymentMethod, language);

    const summaryText = [
      `${appName}${businessName ? ` — ${businessName}` : ''}`,
      `${title} — ${isAr ? 'رقم' : 'No:'} ${receipt.documentNumber}`,
      `${isAr ? 'التاريخ:' : 'Date:'} ${receipt.date}${receipt.dueDate ? ` | ${isAr ? 'الاستحقاق:' : 'Due:'} ${receipt.dueDate}` : ''}`,
      `${isAr ? 'الدائن:' : 'Creditor:'} ${receipt.creditorName}${receipt.creditorPhone ? ` (${receipt.creditorPhone})` : ''}`,
      `${isAr ? 'المدين:' : 'Debtor:'} ${receipt.debtorName}${receipt.debtorPhone ? ` (${receipt.debtorPhone})` : ''}`,
      receipt.accountNumber ? `${isAr ? 'رقم الحساب:' : 'Account No:'} ${receipt.accountNumber}` : '',
      `${isAr ? 'المبلغ رقماً:' : 'Amount:'} ${amountWithCurr}`,
      `${isAr ? 'المبلغ كتابة:' : 'In Words:'} ${receipt.amountWords}`,
      `${isAr ? 'طريقة السداد:' : 'Payment Method:'} ${paymentMethodLabel}`,
      receipt.statement ? `${isAr ? 'البيان:' : 'Statement:'} ${receipt.statement}` : '',
      receipt.notes ? `${isAr ? 'ملاحظات:' : 'Notes:'} ${receipt.notes}` : '',
      receipt.witnessName ? `${isAr ? 'الشاهد / المستلم:' : 'Witness:'} ${receipt.witnessName}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        const html = this.buildStandaloneHtml(params);
        const file = new File(
          [html],
          `${receipt.documentNumber}-${receipt.currency}.html`,
          { type: 'text/html' }
        );
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: `${title} #${receipt.documentNumber}`,
            text: summaryText,
            files: [file],
          });
          return 'shared';
        }
        await navigator.share({
          title: `${title} #${receipt.documentNumber}`,
          text: summaryText,
        });
        return 'shared';
      } catch {
        // Fallback to clipboard copy
      }
    }

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(summaryText);
    }
    return 'copied';
  }
}
