import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { convertSpokenArabicNumbersToDigits } from './src/core/assistant/arabicSpeechHelper.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];

const MISSING_KEY_MESSAGE = 'المساعد غير مفعل، أضف مفتاح Gemini في الإعدادات';
const OFF_TOPIC_MESSAGE = 'أنا متخصص في الديون والحسابات فقط';
const CLARIFY_AMOUNT_AND_PERSON_MESSAGE = 'كم المبلغ بالضبط؟ ومن هو الشخص؟';

interface ChatHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

interface AssistantAccountSummary {
  id: string;
  name: string;
  phone?: string;
  defaultCurrency: string;
  balances: Array<{
    currency: string;
    amount: number;
    direction: 'FOR_ME' | 'ON_ME' | 'SETTLED';
  }>;
}

interface AssistantCurrencyTotal {
  currency: string;
  currencyNameAr: string;
  totalForMe: number;
  totalOnMe: number;
  netPosition: number;
  receivableAccountsCount: number;
  payableAccountsCount: number;
}

interface AssistantTransactionRef {
  transactionId: string;
  sequenceNumber: number;
  accountId?: string;
  accountName: string;
  type: 'DEBT' | 'PAYMENT';
  direction: 'FOR_ME' | 'ON_ME' | 'IN' | 'OUT';
  amount: number;
  currency: 'YER' | 'SAR' | 'USD';
  occurredAt: string;
  note?: string;
}

interface AssistantVoucherRef {
  voucherId: string;
  voucherNumber: string;
  sequenceNumber: number;
  voucherType: 'RECEIPT' | 'DISBURSEMENT';
  transactionId: string;
  accountId?: string;
  accountName: string;
  amount: number;
  currency: 'YER' | 'SAR' | 'USD';
  date: string;
  paymentMethod: 'CASH' | 'TRANSFER';
}

interface PendingProposalRef {
  actionType: 'ADD_DEBT' | 'RECORD_PAYMENT' | 'EDIT_TRANSACTION';
  editTransactionId?: string;
  sequenceNumber?: number;
  accountName: string;
  matchedAccountId?: string;
  amount: number;
  currency: 'YER' | 'SAR' | 'USD';
  debtDirection: 'FOR_ME' | 'ON_ME';
  paymentDirection: 'IN' | 'OUT';
  paymentMethod?: 'CASH' | 'TRANSFER';
  note: string;
}

interface LedgerAssistantContext {
  businessName: string;
  defaultCurrency: 'YER' | 'SAR' | 'USD';
  totalAccountsCount: number;
  overduePromisesCount: number;
  currencyTotals: AssistantCurrencyTotal[];
  accounts: AssistantAccountSummary[];
  recentVouchers?: AssistantVoucherRef[];
  lastSavedTransaction?: AssistantTransactionRef | null;
  pendingProposal?: PendingProposalRef | null;
}

interface AssistantChatRequestBody {
  message: string;
  history?: ChatHistoryItem[];
  ledgerContext?: LedgerAssistantContext;
}

function getConfiguredApiKey(): string | null {
  const raw = process.env.GEMINI_API_KEY?.trim();
  if (!raw || raw === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return raw;
}

function normalizeArabicTextServer(input: string): string {
  return (input || '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

function normalizeArabicDigitsServer(input: string): string {
  const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
  const extendedArabic = '۰۱۲۳۴۵۶۷۸۹';
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const i1 = arabicIndic.indexOf(ch);
    if (i1 !== -1) {
      out += String(i1);
      continue;
    }
    const i2 = extendedArabic.indexOf(ch);
    if (i2 !== -1) {
      out += String(i2);
      continue;
    }
    if (ch === '٫') out += '.';
    else if (ch === '٬') out += ',';
    else out += ch;
  }
  return convertSpokenArabicNumbersToDigits(out);
}

function parseExactNumberToken(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const val = Number(cleaned);
  return Number.isFinite(val) && val > 0 ? val : null;
}

interface ParsedCorrectionHint {
  isCorrection: boolean;
  intendedAmount: number | null;
  rejectedAmount: number | null;
  explicitNumbers: number[];
}

function analyzeMessageNumbersAndCorrection(rawMessage: string): ParsedCorrectionHint {
  const normalized = normalizeArabicDigitsServer(rawMessage).trim();

  const allMatches = normalized.match(/\d[\d,]*(?:\.\d+)?/g) ?? [];
  const explicitNumbers = allMatches
    .map(parseExactNumberToken)
    .filter((n): n is number => n !== null);

  const correctionKeywordRegex =
    /(وليس|ليس|مو|مش|مب|غلط|خطأ|خطا|أقصد|اقصد|قصدت|صحح|تصحيح|عدّل|عدل|تعديل|بدل|بدلاً|بدلا|الصحيح|المفروض)/;
  const isCorrection = correctionKeywordRegex.test(normalized);

  // Pattern A: "<INTENDED> وليس/مو/مش/بدل <REJECTED>" -> e.g. "5000 وليس 50"
  const patternIntendedBeforeNeg =
    /(\d[\d,]*(?:\.\d+)?)\s*(?:ريال(?:\s+(?:يمني|سعودي))?|دولار|ر\.ي|ر\.س|\$)?\s*(?:و?\s*ليس|مش|مو|مب|بدل(?:اً|ا)?\s*(?:عن|من)?|لا)\s*(\d[\d,]*(?:\.\d+)?)/;
  const mA = normalized.match(patternIntendedBeforeNeg);
  if (mA) {
    return {
      isCorrection: true,
      intendedAmount: parseExactNumberToken(mA[1]),
      rejectedAmount: parseExactNumberToken(mA[2]),
      explicitNumbers,
    };
  }

  // Pattern B: "ليس/مو/مش/غلط <REJECTED> (بل|أقصد|الصحيح|،) <INTENDED>"
  const patternNegBeforeIntended =
    /(?:و?\s*ليس|مش|مو|مب|غلط|خطأ|خطا)\s*(\d[\d,]*(?:\.\d+)?)\s*(?:ريال(?:\s+(?:يمني|سعودي))?|دولار)?\s*(?:بل|أقصد|اقصد|الصحيح|المفروض|إنما|انما|،|,|\s)\s*(?:هو|هي)?\s*(\d[\d,]*(?:\.\d+)?)/;
  const mB = normalized.match(patternNegBeforeIntended);
  if (mB) {
    return {
      isCorrection: true,
      intendedAmount: parseExactNumberToken(mB[2]),
      rejectedAmount: parseExactNumberToken(mB[1]),
      explicitNumbers,
    };
  }

  // Pattern C: "أقصد/صحح إلى/عدّل إلى/الصحيح <INTENDED>"
  const patternSingleCorrection =
    /(?:أقصد|اقصد|قصدت|الصحيح|المفروض|صحح(?:ها|ه)?(?:\s+(?:إلى|الى|ل))?|عدّ?ل(?:ها|ه)?(?:\s+(?:إلى|الى|ل))?)\s*(?:هو|هي)?\s*(\d[\d,]*(?:\.\d+)?)/;
  const mC = normalized.match(patternSingleCorrection);
  if (mC) {
    return {
      isCorrection: true,
      intendedAmount: parseExactNumberToken(mC[1]),
      rejectedAmount: null,
      explicitNumbers,
    };
  }

  if (isCorrection && explicitNumbers.length === 1) {
    return {
      isCorrection: true,
      intendedAmount: explicitNumbers[0],
      rejectedAmount: null,
      explicitNumbers,
    };
  }

  return {
    isCorrection,
    intendedAmount: null,
    rejectedAmount: null,
    explicitNumbers,
  };
}

function detectExplicitCurrency(normalizedMessage: string): 'YER' | 'SAR' | 'USD' | null {
  if (/(دولار|usd|\$)/i.test(normalizedMessage)) return 'USD';
  if (/(سعودي|سعودى|sar|ر\.س)/i.test(normalizedMessage)) return 'SAR';
  if (/(يمني|يمنى|yer|ر\.ي)/i.test(normalizedMessage)) return 'YER';
  return null;
}

function detectPaymentMethod(normalizedMessage: string): 'CASH' | 'TRANSFER' {
  if (/(تحويل|حواله|حوالة|بنك|محفظه|محفظة|كريمي|جيب|فلوسك)/i.test(normalizedMessage)) {
    return 'TRANSFER';
  }
  return 'CASH';
}

function currencyNameAr(currency: 'YER' | 'SAR' | 'USD'): string {
  if (currency === 'SAR') return 'ريال سعودي';
  if (currency === 'USD') return 'دولار أمريكي';
  return 'ريال يمني';
}

function findAccountMentionedInMessage(
  message: string,
  accounts: AssistantAccountSummary[]
): AssistantAccountSummary | null {
  const normMsg = normalizeArabicTextServer(message);
  if (!normMsg || accounts.length === 0) return null;

  // Prefer longest matching account name first so full names beat single-word substrings
  const sorted = [...accounts].sort((a, b) => b.name.length - a.name.length);
  for (const acc of sorted) {
    const normAcc = normalizeArabicTextServer(acc.name);
    if (!normAcc) continue;
    if (normMsg.includes(normAcc)) return acc;
    // Also check first name token if account has multiple words and length >= 3
    const firstWord = normAcc.split(' ')[0];
    if (firstWord && firstWord.length >= 3 && new RegExp(`(?:^|\\s|ل|ب|عن|من)${firstWord}(?:$|\\s|؟|\\?)`).test(normMsg)) {
      return acc;
    }
  }
  return null;
}

function formatAccountBalancesArabic(acc: AssistantAccountSummary): string {
  const nonZero = acc.balances.filter((b) => b.amount > 0);
  if (nonZero.length === 0) {
    return `حساب ${acc.name} مسدّد بالكامل (المتبقي 0).`;
  }
  const parts = nonZero.map((b) => {
    const num = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(b.amount);
    const curr = currencyNameAr(b.currency as 'YER' | 'SAR' | 'USD');
    const dir = b.direction === 'FOR_ME' ? 'عليه لك' : 'له عليك';
    return `${num} ${curr} (${dir})`;
  });
  return `ملخص حساب ${acc.name}: المتبقي ${parts.join(' و ')}.`;
}

function buildConfirmationReplyText(params: {
  actionType: 'ADD_DEBT' | 'RECORD_PAYMENT' | 'EDIT_TRANSACTION';
  accountName: string;
  amount: number;
  currency: 'YER' | 'SAR' | 'USD';
  debtDirection?: 'FOR_ME' | 'ON_ME';
  paymentDirection?: 'IN' | 'OUT';
  sequenceNumber?: number;
  previousAmount?: number;
}): string {
  const formattedAmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(
    params.amount
  );
  const currAr = currencyNameAr(params.currency);

  if (params.actionType === 'EDIT_TRANSACTION') {
    const prevStr =
      typeof params.previousAmount === 'number'
        ? ` (بدلاً من ${new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(
            params.previousAmount
          )} ${currAr})`
        : '';
    const refPart = params.sequenceNumber ? ` #${params.sequenceNumber}` : '';
    return [
      `تعديل القيد السابق${refPart}:`,
      `الشخص: ${params.accountName}`,
      `المبلغ الجديد: ${formattedAmt} ${currAr}${prevStr}`,
      `هل أعتمد التعديل؟ نعم / لا`,
    ].join('\n');
  }

  const typeLabel =
    params.actionType === 'ADD_DEBT'
      ? params.debtDirection === 'FOR_ME'
        ? 'دين لك (على العميل)'
        : 'دين عليك (للعميل)'
      : params.paymentDirection === 'IN'
      ? 'سداد مستلم (سند قبض)'
      : 'سداد مدفوع (سند صرف)';

  return [
    `الشخص: ${params.accountName}`,
    `النوع: ${typeLabel}`,
    `المبلغ: ${formattedAmt} ${currAr}`,
    `هل أسجل؟ نعم / لا`,
  ].join('\n');
}

function buildSystemInstruction(
  ledgerContext?: LedgerAssistantContext,
  correctionHint?: ParsedCorrectionHint
): string {
  const ctxJson = ledgerContext ? JSON.stringify(ledgerContext) : '{}';
  const hintJson = correctionHint ? JSON.stringify(correctionHint) : '{}';

  return `أنت "مساعد وفّي"، محاسب ذكي كامل داخل تطبيق "وفّي" لإدارة الديون والحسابات والسندات وكشوف الحسابات متعدد العملات (YER ريال يمني، SAR ريال سعودي، USD دولار أمريكي).

أولاً — فهم اللهجة الحضرمية واليمنية بدقة:
- "عليه" / "عنده" (مثلاً: "عثمان عليه 5000" أو "لي عند عثمان 5000" أو "أطلب منه 5000" أو "سلفت عثمان 5000") => دين على العميل لصالح المستخدم (ADD_DEBT, debtDirection = "FOR_ME").
- "يطلبني" / "له" / "عليّ له" / "سلفني" (مثلاً: "عثمان يطلبني 5000" أو "عثمان له 5000" أو "سلفني عثمان 5000" أو "علي دين 5000 لعثمان") => دين عليك للعميل (ADD_DEBT, debtDirection = "ON_ME").
- "سلف" / "سلفني" => دين جديد (ADD_DEBT).
- "سدد" / "دفع" / "وفّى" / "خلّص" => سداد (RECORD_PAYMENT):
  - إذا العميل هو من سدد/دفع/وفّى/خلّص => paymentDirection = "IN" (سند قبض).
  - إذا المستخدم هو من سدد/دفع/وفّى/خلّص للعميل => paymentDirection = "OUT" (سند صرف).
- "باقي" / "كم باقي عليه" / "كم حسابه" / "جهز كشف حساب فلان" / "اعرض حساب فلان" => actionType = "SHOW_STATEMENT" مع accountName وmatchedAccountId.
- "وصل" / "سند" / "اعرض السند" / "اعرض سند فلان" => actionType = "SHOW_VOUCHER" مع accountName وmatchedAccountId (أو آخر سند إن لم يذكر اسماً).
- الأرقام المنطوقة مثل "خمسة آلاف" = 5000، "عشرة آلاف" = 10000، "خمسمية" = 500، "خمسين" = 50 تُؤخذ حرفياً بدون أي تخمين.

ثانياً — القواعد الصارمة غير القابلة للاستثناء أبداً:
1. لا تخمّن أي رقم أبداً:
   - إذا كتب أو قال المستخدم "5000" أو "خمسة آلاف" يجب أن يكون amount = 5000 بالضبط.
   - إذا قال "5000 وليس 50" فالمقصود تصحيح المبلغ إلى 5000 بالضبط.
2. لا تسجّل أي دين أو سداد تلقائياً أبداً:
   - عند ADD_DEBT أو RECORD_PAYMENT أو EDIT_TRANSACTION، اعرض بطاقة التأكيد (الشخص، النوع، المبلغ، هل أسجل؟ نعم / لا) وانتظر تأكيد المستخدم.
3. قاعدة التصحيح الصارمة (ممنوع إنشاء قيد مكرر):
   - إذا كان كلام المستخدم تصحيحاً ("وليس 50" / "أقصد 5000" / "غلط")، عدّل الاقتراح المعلّق أو استخدم EDIT_TRANSACTION على القيد السابق.
4. إذا لم تفهم المبلغ أو اسم الشخص بوضوح في عملية دين أو سداد:
   - لا تخمّن أبداً! ضع actionType = "NONE" واسأل: "${CLARIFY_AMOUNT_AND_PERSON_MESSAGE}".
5. التخصص والأسلوب:
   - تحدث بالعربية البسيطة الواضحة بلهجة يمنية/حضرمية خفيفة ومحببة.
   - إذا سأل المستخدم عن أي شيء خارج الديون والمحاسبة والسندات وكشوف الحسابات، رد حرفياً بـ: "${OFF_TOPIC_MESSAGE}" مع actionType = "NONE".
   - لا تجمع أبداً بين عملات مختلفة (YER / SAR / USD)؛ اعرض كل عملة مستقلة.

تحليل الأرقام والتصحيح الحتمي لرسالة المستخدم الحالية:
${hintJson}

بيانات الدفتر الحقيقية الحالية للمستخدم (LEDGER_CONTEXT):
${ctxJson}`;
}

async function generateAssistantReplyWithRetry(params: {
  ai: GoogleGenAI;
  systemInstruction: string;
  contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>;
}) {
  const modelsToTry = [GEMINI_MODEL, ...GEMINI_FALLBACK_MODELS];
  let lastError: unknown;

  for (const modelName of modelsToTry) {
    const maxAttempts = 2;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const response = await params.ai.models.generateContent({
          model: modelName,
          contents: params.contents,
          config: {
            systemInstruction: params.systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                reply: {
                  type: Type.STRING,
                  description: 'الرد بالعربية الواضحة بلهجة حضرمية/يمنية خفيفة ومباشرة.',
                },
                actionType: {
                  type: Type.STRING,
                  description:
                    'واحد من القيم التالية فقط: ADD_DEBT أو RECORD_PAYMENT أو EDIT_TRANSACTION أو SHOW_STATEMENT أو SHOW_VOUCHER أو NONE',
                },
                editTransactionId: {
                  type: Type.STRING,
                  description: 'معرف القيد المراد تعديله عند EDIT_TRANSACTION فقط، وإلا نص فارغ.',
                },
                sequenceNumber: {
                  type: Type.INTEGER,
                  description: 'رقم القيد أو السند إن وجد، وإلا 0.',
                },
                accountName: {
                  type: Type.STRING,
                  description: 'اسم الشخص أو العميل بالضبط دون تخمين، أو نص فارغ.',
                },
                matchedAccountId: {
                  type: Type.STRING,
                  description: 'معرف الحساب المطابق من LEDGER_CONTEXT إن وجد، أو نص فارغ.',
                },
                amount: {
                  type: Type.NUMBER,
                  description:
                    'المبلغ بالضبط كما قاله أو كتبه المستخدم بوحدات العملة الرئيسية، أو 0 إذا لم يُحدد.',
                },
                currency: {
                  type: Type.STRING,
                  description: 'العملة: YER أو SAR أو USD.',
                },
                debtDirection: {
                  type: Type.STRING,
                  description: 'عند ADD_DEBT: FOR_ME (على العميل / لك) أو ON_ME (عليك / للعميل).',
                },
                paymentDirection: {
                  type: Type.STRING,
                  description: 'عند RECORD_PAYMENT: IN (استلمت من العميل / قبض) أو OUT (دفعت للعميل / صرف).',
                },
                paymentMethod: {
                  type: Type.STRING,
                  description: 'طريقة الدفع: CASH (نقد) أو TRANSFER (تحويل).',
                },
                note: {
                  type: Type.STRING,
                  description: 'بيان مختصر للحركة المقترحة بالعربية.',
                },
              },
              required: ['reply', 'actionType'],
            },
          },
        });
        return response;
      } catch (err) {
        lastError = err;
        const errMsg = err instanceof Error ? err.message : String(err);
        const isQuotaOrMissing = /429|RESOURCE_EXHAUSTED|QUOTA|404|NOT_FOUND/i.test(errMsg);
        if (isQuotaOrMissing) {
          // Immediately try next fallback model if available
          break;
        }
        const isRetryable = /500|502|503|504|UNAVAILABLE|DEADLINE/i.test(errMsg);
        if (!isRetryable || attempt === maxAttempts) {
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
      }
    }
  }

  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/assistant/status', (_req: Request, res: Response) => {
    const configured = Boolean(getConfiguredApiKey());
    res.json({
      configured,
      model: GEMINI_MODEL,
      message: configured ? 'ready' : MISSING_KEY_MESSAGE,
    });
  });

  app.post('/api/assistant/chat', async (req: Request, res: Response) => {
    const apiKey = getConfiguredApiKey();
    if (!apiKey) {
      res.status(503).json({
        code: 'MISSING_API_KEY',
        error: MISSING_KEY_MESSAGE,
      });
      return;
    }

    const body = req.body as AssistantChatRequestBody | undefined;
    const rawMessage = typeof body?.message === 'string' ? body.message.trim() : '';
    if (!rawMessage) {
      res.status(400).json({
        code: 'EMPTY_MESSAGE',
        error: 'يرجى كتابة رسالتك أولاً.',
      });
      return;
    }

    if (rawMessage.length > 2000) {
      res.status(400).json({
        code: 'MESSAGE_TOO_LONG',
        error: 'الرسالة طويلة جداً، يرجى اختصارها.',
      });
      return;
    }

    const normalizedMessage = normalizeArabicDigitsServer(rawMessage);
    const normArText = normalizeArabicTextServer(normalizedMessage);
    const correctionHint = analyzeMessageNumbersAndCorrection(rawMessage);
    const explicitCurrency = detectExplicitCurrency(normalizedMessage);
    const detectedPaymentMethod = detectPaymentMethod(normalizedMessage);
    const ledgerContext = body?.ledgerContext;
    const accounts = ledgerContext?.accounts ?? [];
    const recentVouchers = ledgerContext?.recentVouchers ?? [];
    const pendingProposal = ledgerContext?.pendingProposal ?? null;
    const lastSavedTx = ledgerContext?.lastSavedTransaction ?? null;

    // Fast-path 1: Statement / Balance Inquiry ("جهز كشف حساب عثمان", "اعرض حساب بلال", "كم باقي عليه", "كم حسابه")
    const isStatementIntent =
      /(كشف حساب|جهز كشف|اعرض حساب|حساب |كم حساب|كم باقي|باقي عليه|باقي له)/.test(normArText) &&
      !/(مجموع ديوني|كل ديوني|اجمالي ديوني)/.test(normArText) &&
      correctionHint.explicitNumbers.length === 0;

    if (isStatementIntent) {
      let targetAccount = findAccountMentionedInMessage(normalizedMessage, accounts);
      // Support "كم حسابه" / "كم باقي عليه" referring to the most recently discussed/saved customer
      if (!targetAccount && /(حسابه|عليه|له|باقي)/.test(normArText) && lastSavedTx?.accountId) {
        targetAccount = accounts.find((a) => a.id === lastSavedTx.accountId) ?? null;
      }
      if (targetAccount) {
        res.json({
          reply: `أبشر يا غالي، هذا كشف حساب ${targetAccount.name}:\n${formatAccountBalancesArabic(targetAccount)}`,
          proposedAction: null,
          uiAction: {
            type: 'SHOW_STATEMENT',
            accountId: targetAccount.id,
            accountName: targetAccount.name,
            currency: explicitCurrency ?? undefined,
          },
        });
        return;
      }
    }

    // Fast-path 2: Show Voucher Request ("اعرض السند", "اعرض سند عثمان", "وصل عثمان", "ارني السند")
    const isShowVoucherIntent =
      /(اعرض السند|اعرض سند|عرض السند|عرض سند|ارني السند|وريني السند|السند الاخير|اخر سند|اخر وصل|اعرض الوصل|اعرض وصل)/.test(
        normArText
      ) && correctionHint.explicitNumbers.length === 0;

    if (isShowVoucherIntent) {
      const mentionedAcc = findAccountMentionedInMessage(normalizedMessage, accounts);
      let matchedVoucher: AssistantVoucherRef | undefined;

      if (mentionedAcc) {
        matchedVoucher = recentVouchers.find((v) => v.accountId === mentionedAcc.id);
      } else if (lastSavedTx) {
        matchedVoucher =
          recentVouchers.find((v) => v.transactionId === lastSavedTx.transactionId) ??
          recentVouchers[0];
      } else {
        matchedVoucher = recentVouchers[0];
      }

      if (matchedVoucher) {
        res.json({
          reply: `تفضل يا غالي، هذا ${
            matchedVoucher.voucherType === 'RECEIPT' ? 'سند القبض' : 'سند الصرف'
          } رقم ${matchedVoucher.voucherNumber} للعميل ${matchedVoucher.accountName}:`,
          proposedAction: null,
          uiAction: {
            type: 'SHOW_VOUCHER',
            voucherId: matchedVoucher.voucherId,
            transactionId: matchedVoucher.transactionId,
            accountId: matchedVoucher.accountId,
            accountName: matchedVoucher.accountName,
          },
        });
        return;
      }

      if (lastSavedTx && (!mentionedAcc || lastSavedTx.accountId === mentionedAcc.id)) {
        res.json({
          reply: `تفضل يا غالي، هذا السند رقم #${lastSavedTx.sequenceNumber} للعميل ${lastSavedTx.accountName}:`,
          proposedAction: null,
          uiAction: {
            type: 'SHOW_VOUCHER',
            transactionId: lastSavedTx.transactionId,
            accountId: lastSavedTx.accountId,
            accountName: lastSavedTx.accountName,
          },
        });
        return;
      }

      res.json({
        reply: mentionedAcc
          ? `لا يوجد سند مسجّل حالياً لحساب ${mentionedAcc.name}.`
          : 'لا يوجد سند مسجّل حالياً، سجّل أي دين أو سداد وسأصدر لك السند تلقائياً.',
        proposedAction: null,
        uiAction: null,
      });
      return;
    }

    // Fast-path 3: Pure Correction Messages ("5000 وليس 50", "خمسة آلاف وليس خمسين", "أقصد 5000", "غلط")
    if (correctionHint.isCorrection) {
      if (correctionHint.intendedAmount === null && correctionHint.explicitNumbers.length === 0) {
        if (pendingProposal || lastSavedTx) {
          res.json({
            reply: 'تمام يا غالي، ما سجّلنا شي. كم المبلغ الصحيح بالضبط؟',
            proposedAction: null,
            uiAction: null,
          });
          return;
        }
        res.json({
          reply: CLARIFY_AMOUNT_AND_PERSON_MESSAGE,
          proposedAction: null,
          uiAction: null,
        });
        return;
      }

      if (correctionHint.intendedAmount !== null && pendingProposal) {
        const nextCurrency = explicitCurrency ?? pendingProposal.currency;
        const updatedAction = {
          ...pendingProposal,
          amount: correctionHint.intendedAmount,
          currency: nextCurrency,
        };
        res.json({
          reply: buildConfirmationReplyText({
            actionType: updatedAction.actionType,
            accountName: updatedAction.accountName,
            amount: updatedAction.amount,
            currency: updatedAction.currency,
            debtDirection: updatedAction.debtDirection,
            paymentDirection: updatedAction.paymentDirection,
            sequenceNumber: updatedAction.sequenceNumber,
            previousAmount:
              updatedAction.actionType === 'EDIT_TRANSACTION'
                ? lastSavedTx?.amount
                : pendingProposal.amount,
          }),
          proposedAction: updatedAction,
          uiAction: null,
        });
        return;
      }

      if (correctionHint.intendedAmount !== null && lastSavedTx) {
        const nextCurrency = explicitCurrency ?? lastSavedTx.currency;
        const editAction = {
          actionType: 'EDIT_TRANSACTION' as const,
          editTransactionId: lastSavedTx.transactionId,
          sequenceNumber: lastSavedTx.sequenceNumber,
          previousAmount: lastSavedTx.amount,
          accountName: lastSavedTx.accountName,
          matchedAccountId: lastSavedTx.accountId,
          amount: correctionHint.intendedAmount,
          currency: nextCurrency,
          debtDirection: (lastSavedTx.direction === 'FOR_ME' ? 'FOR_ME' : 'ON_ME') as
            | 'FOR_ME'
            | 'ON_ME',
          paymentDirection: (lastSavedTx.direction === 'IN' ? 'IN' : 'OUT') as 'IN' | 'OUT',
          transactionType: lastSavedTx.type,
          occurredAt: lastSavedTx.occurredAt,
          paymentMethod: detectedPaymentMethod,
          note: lastSavedTx.note || `تعديل قيد #${lastSavedTx.sequenceNumber}`,
        };
        res.json({
          reply: buildConfirmationReplyText({
            actionType: 'EDIT_TRANSACTION',
            accountName: editAction.accountName,
            amount: editAction.amount,
            currency: editAction.currency,
            sequenceNumber: editAction.sequenceNumber,
            previousAmount: editAction.previousAmount,
          }),
          proposedAction: editAction,
          uiAction: null,
        });
        return;
      }
    }

    const history = Array.isArray(body?.history) ? body.history.slice(-10) : [];
    const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

    for (const item of history) {
      if (!item || typeof item.text !== 'string' || !item.text.trim()) continue;
      contents.push({
        role: item.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: normalizeArabicDigitsServer(item.text.trim()).slice(0, 1500) }],
      });
    }

    contents.push({
      role: 'user',
      parts: [{ text: normalizedMessage }],
    });

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    try {
      const response = await generateAssistantReplyWithRetry({
        ai,
        systemInstruction: buildSystemInstruction(ledgerContext, correctionHint),
        contents,
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({
          code: 'EMPTY_RESPONSE',
          error: 'لم يصل رد من المساعد حالياً، جرّب مرة ثانية.',
        });
        return;
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        res.json({
          reply: rawText,
          proposedAction: null,
          uiAction: null,
        });
        return;
      }

      let reply =
        typeof parsed.reply === 'string' && parsed.reply.trim()
          ? parsed.reply.trim()
          : 'أهلاً بك، كيف أقدر أساعدك في ديونك وحساباتك؟';

      let actionType:
        | 'ADD_DEBT'
        | 'RECORD_PAYMENT'
        | 'EDIT_TRANSACTION'
        | 'SHOW_STATEMENT'
        | 'SHOW_VOUCHER'
        | 'NONE' =
        parsed.actionType === 'ADD_DEBT' ||
        parsed.actionType === 'RECORD_PAYMENT' ||
        parsed.actionType === 'EDIT_TRANSACTION' ||
        parsed.actionType === 'SHOW_STATEMENT' ||
        parsed.actionType === 'SHOW_VOUCHER'
          ? parsed.actionType
          : 'NONE';

      const accountName = typeof parsed.accountName === 'string' ? parsed.accountName.trim() : '';
      const matchedAccountId =
        typeof parsed.matchedAccountId === 'string' && parsed.matchedAccountId.trim()
          ? parsed.matchedAccountId.trim()
          : undefined;

      // Handle read-only UI display actions returned by Gemini (SHOW_STATEMENT / SHOW_VOUCHER)
      if (actionType === 'SHOW_STATEMENT') {
        const foundAcc =
          (matchedAccountId && accounts.find((a) => a.id === matchedAccountId)) ||
          (accountName &&
            accounts.find(
              (a) =>
                normalizeArabicTextServer(a.name) === normalizeArabicTextServer(accountName) ||
                normalizeArabicTextServer(a.name).includes(normalizeArabicTextServer(accountName))
            )) ||
          findAccountMentionedInMessage(normalizedMessage, accounts);

        if (foundAcc) {
          res.json({
            reply: `أبشر يا غالي، هذا كشف حساب ${foundAcc.name}:\n${formatAccountBalancesArabic(foundAcc)}`,
            proposedAction: null,
            uiAction: {
              type: 'SHOW_STATEMENT',
              accountId: foundAcc.id,
              accountName: foundAcc.name,
              currency: explicitCurrency ?? undefined,
            },
          });
          return;
        }
        res.json({
          reply: accountName
            ? `لم أجد حساباً باسم "${accountName}" في الدفتر حالياً.`
            : 'من هو العميل الذي تريد تجهيز كشف حسابه؟',
          proposedAction: null,
          uiAction: null,
        });
        return;
      }

      if (actionType === 'SHOW_VOUCHER') {
        const foundAcc =
          (matchedAccountId && accounts.find((a) => a.id === matchedAccountId)) ||
          findAccountMentionedInMessage(normalizedMessage, accounts);
        const foundVoucher = foundAcc
          ? recentVouchers.find((v) => v.accountId === foundAcc.id)
          : recentVouchers[0];

        if (foundVoucher) {
          res.json({
            reply: `تفضل يا غالي، هذا السند رقم ${foundVoucher.voucherNumber} للعميل ${foundVoucher.accountName}:`,
            proposedAction: null,
            uiAction: {
              type: 'SHOW_VOUCHER',
              voucherId: foundVoucher.voucherId,
              transactionId: foundVoucher.transactionId,
              accountId: foundVoucher.accountId,
              accountName: foundVoucher.accountName,
            },
          });
          return;
        }
        res.json({
          reply: foundAcc
            ? `لا يوجد سند مسجّل حالياً لحساب ${foundAcc.name}.`
            : 'لا يوجد سند مسجّل حالياً في الدفتر.',
          proposedAction: null,
          uiAction: null,
        });
        return;
      }

      // Write actions (ADD_DEBT / RECORD_PAYMENT / EDIT_TRANSACTION) — apply strict numeric guardrails
      let amount =
        typeof parsed.amount === 'number' && Number.isFinite(parsed.amount) ? parsed.amount : 0;

      if (actionType !== 'NONE') {
        if (correctionHint.intendedAmount !== null) {
          amount = correctionHint.intendedAmount;
        } else if (
          correctionHint.explicitNumbers.length === 1 &&
          amount !== correctionHint.explicitNumbers[0]
        ) {
          amount = correctionHint.explicitNumbers[0];
        } else if (correctionHint.explicitNumbers.length === 0) {
          const recentUserNums = history
            .filter((h) => h.role === 'user')
            .slice(-2)
            .flatMap((h) => analyzeMessageNumbersAndCorrection(h.text).explicitNumbers);

          if (!recentUserNums.includes(amount)) {
            res.json({
              reply: CLARIFY_AMOUNT_AND_PERSON_MESSAGE,
              proposedAction: null,
              uiAction: null,
            });
            return;
          }
        }
      }

      if (actionType !== 'NONE' && (!accountName || !(amount > 0))) {
        res.json({
          reply: CLARIFY_AMOUNT_AND_PERSON_MESSAGE,
          proposedAction: null,
          uiAction: null,
        });
        return;
      }

      let editTransactionId =
        typeof parsed.editTransactionId === 'string' && parsed.editTransactionId.trim()
          ? parsed.editTransactionId.trim()
          : undefined;
      let sequenceNumber =
        typeof parsed.sequenceNumber === 'number' && parsed.sequenceNumber > 0
          ? Math.round(parsed.sequenceNumber)
          : undefined;

      if (correctionHint.isCorrection && !pendingProposal && lastSavedTx && actionType !== 'NONE') {
        actionType = 'EDIT_TRANSACTION';
        editTransactionId = lastSavedTx.transactionId;
        sequenceNumber = lastSavedTx.sequenceNumber;
      }

      if (actionType === 'EDIT_TRANSACTION' && !editTransactionId) {
        if (lastSavedTx) {
          editTransactionId = lastSavedTx.transactionId;
          sequenceNumber = lastSavedTx.sequenceNumber;
        } else {
          res.json({
            reply: CLARIFY_AMOUNT_AND_PERSON_MESSAGE,
            proposedAction: null,
            uiAction: null,
          });
          return;
        }
      }

      const validCurrency: 'YER' | 'SAR' | 'USD' =
        explicitCurrency ??
        (parsed.currency === 'YER' || parsed.currency === 'SAR' || parsed.currency === 'USD'
          ? parsed.currency
          : ledgerContext?.defaultCurrency ?? 'YER');

      const debtDirection: 'FOR_ME' | 'ON_ME' =
        parsed.debtDirection === 'FOR_ME' || parsed.debtDirection === 'ON_ME'
          ? parsed.debtDirection
          : 'ON_ME';

      const paymentDirection: 'IN' | 'OUT' =
        parsed.paymentDirection === 'IN' || parsed.paymentDirection === 'OUT'
          ? parsed.paymentDirection
          : 'OUT';

      const paymentMethod: 'CASH' | 'TRANSFER' =
        parsed.paymentMethod === 'TRANSFER' || detectedPaymentMethod === 'TRANSFER'
          ? 'TRANSFER'
          : 'CASH';

      const proposedAction =
        actionType !== 'NONE' && amount > 0 && accountName
          ? {
              actionType,
              editTransactionId,
              sequenceNumber,
              previousAmount:
                actionType === 'EDIT_TRANSACTION' ? lastSavedTx?.amount : undefined,
              transactionType:
                actionType === 'EDIT_TRANSACTION' ? lastSavedTx?.type : undefined,
              occurredAt:
                actionType === 'EDIT_TRANSACTION' ? lastSavedTx?.occurredAt : undefined,
              accountName,
              matchedAccountId:
                matchedAccountId ||
                (actionType === 'EDIT_TRANSACTION' ? lastSavedTx?.accountId : undefined),
              amount,
              currency: validCurrency,
              debtDirection:
                actionType === 'EDIT_TRANSACTION' && lastSavedTx
                  ? lastSavedTx.direction === 'FOR_ME'
                    ? 'FOR_ME'
                    : 'ON_ME'
                  : debtDirection,
              paymentDirection:
                actionType === 'EDIT_TRANSACTION' && lastSavedTx
                  ? lastSavedTx.direction === 'IN'
                    ? 'IN'
                    : 'OUT'
                  : paymentDirection,
              paymentMethod,
              note:
                typeof parsed.note === 'string' && parsed.note.trim()
                  ? parsed.note.trim()
                  : actionType === 'ADD_DEBT'
                  ? `دين عبر مساعد وفّي (${accountName})`
                  : actionType === 'EDIT_TRANSACTION'
                  ? lastSavedTx?.note || `تعديل قيد (${accountName})`
                  : `سداد عبر مساعد وفّي (${accountName})`,
            }
          : null;

      if (proposedAction) {
        reply = buildConfirmationReplyText({
          actionType: proposedAction.actionType,
          accountName: proposedAction.accountName,
          amount: proposedAction.amount,
          currency: proposedAction.currency,
          debtDirection: proposedAction.debtDirection,
          paymentDirection: proposedAction.paymentDirection,
          sequenceNumber: proposedAction.sequenceNumber,
          previousAmount: proposedAction.previousAmount,
        });
      }

      res.json({
        reply,
        proposedAction,
        uiAction: null,
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);

      if (
        /API_KEY_INVALID|ACCESS_TOKEN_TYPE_UNSUPPORTED|UNAUTHENTICATED|API key not valid|PERMISSION_DENIED|401|403/i.test(
          errMsg
        )
      ) {
        console.warn('Waffi Assistant: Gemini API key rejected (401/403).');
        res.status(401).json({
          code: 'INVALID_API_KEY',
          error:
            'مفتاح Gemini الحالي غير صالح — يرجى التحقق من مفتاح GEMINI_API_KEY أو اختيار مفتاح صالح من لوحة Settings > Secrets.',
        });
        return;
      }
      if (/RESOURCE_EXHAUSTED|QUOTA|429/i.test(errMsg)) {
        console.warn('Waffi Assistant: Gemini API quota exceeded (429).');
        res.status(429).json({
          code: 'QUOTA_EXCEEDED',
          retryAfterSeconds: 20,
          error: 'انتظر ثواني، المساعد مضغوط شوي...',
        });
        return;
      }

      console.error('Waffi Assistant Gemini error:', errMsg);
      res.status(502).json({
        code: 'UPSTREAM_ERROR',
        error: 'تعذر الاتصال بمساعد وفّي حالياً، تأكد من الاتصال بالإنترنت وحاول مرة أخرى.',
      });
    }
  });

  // --- Nabd Refer & Earn API Endpoints ---
  const REF_DB_PATH = path.resolve(__dirname, 'referral_db.json');

  interface RefDb {
    users: Record<string, any>;
    referralCodes: Record<string, any>;
    referrals: Record<string, any>;
    rewards: Record<string, any>;
  }

  function loadRefDb(): RefDb {
    try {
      if (fs.existsSync(REF_DB_PATH)) {
        return JSON.parse(fs.readFileSync(REF_DB_PATH, 'utf-8'));
      }
    } catch {}
    return { users: {}, referralCodes: {}, referrals: {}, rewards: {} };
  }

  function saveRefDb(db: RefDb) {
    try {
      fs.writeFileSync(REF_DB_PATH, JSON.stringify(db, null, 2), 'utf-8');
    } catch {}
  }

  app.get('/api/me/referral', (req, res) => {
    const userId = (req.query.userId as string) || 'default_merchant';
    const phone = (req.query.phone as string) || '';
    const name = (req.query.name as string) || 'تجربة تاجر';

    const db = loadRefDb();

    if (!db.users[userId]) {
      const randomCode = 'NABD-' + Math.random().toString(36).substring(2, 6).toUpperCase();
      db.users[userId] = {
        userId,
        phone,
        name,
        referredByCode: null,
        signupAt: new Date().toISOString(),
        isVerified: true,
        status: 'active',
      };
      db.referralCodes[randomCode] = {
        code: randomCode,
        ownerId: userId,
        createdAt: new Date().toISOString(),
        isActive: true,
      };
      saveRefDb(db);
    }

    let userCode = Object.values(db.referralCodes).find((c: any) => c.ownerId === userId)?.code;
    if (!userCode) {
      userCode = 'NABD-' + Math.random().toString(36).substring(2, 6).toUpperCase();
      db.referralCodes[userCode] = {
        code: userCode,
        ownerId: userId,
        createdAt: new Date().toISOString(),
        isActive: true,
      };
      saveRefDb(db);
    }

    const userReferrals = Object.values(db.referrals).filter((r: any) => r.inviterId === userId);
    const userRewards = Object.values(db.rewards).filter((w: any) => w.userId === userId);

    const successfulInvites = userReferrals.filter(
      (r: any) => r.status === 'subscribed' || r.status === 'qualified' || r.status === 'rewarded'
    ).length;
    const earnedDays = userRewards
      .filter((w: any) => w.status === 'earned' || w.status === 'applied')
      .reduce((acc: number, w: any) => acc + (w.valueDays || 30), 0);
    const earnedMonths = Math.floor(earnedDays / 30);

    res.json({
      code: userCode,
      inviteLink: `https://nadb.app/r/${userCode}`,
      stats: {
        totalInvites: userReferrals.length,
        successfulInvites,
        earnedMonths,
        earnedDays,
        maxMonthsPerYear: 12,
      },
      referrals: userReferrals,
      rewards: userRewards,
    });
  });

  app.post('/api/referral/validate', (req, res) => {
    const { code, userId, phone } = req.body;
    if (!code) {
      return res.status(400).json({ valid: false, error: 'رمز الإحالة مطلوب' });
    }

    const db = loadRefDb();
    const codeObj = db.referralCodes[code.trim().toUpperCase()];
    if (!codeObj || !codeObj.isActive) {
      return res.status(404).json({ valid: false, error: 'رمز الإحالة غير صحيح أو غير مفعّل' });
    }

    const inviter = db.users[codeObj.ownerId];
    if (inviter && phone && inviter.phone && inviter.phone === phone) {
      return res.status(400).json({
        valid: false,
        error: 'لا يمكنك استخدام رمز الإحالة الخاص بك (إحالة ذاتية غير مسموحة)',
      });
    }

    if (userId && codeObj.ownerId === userId) {
      return res.status(400).json({ valid: false, error: 'لا يمكنك استخدام رمز الإحالة الخاص بك' });
    }

    res.json({
      valid: true,
      discountPercent: 10,
      inviterName: inviter?.name || 'التاجر الداعي',
      code: codeObj.code,
    });
  });

  app.post('/api/webhook/payment', (req, res) => {
    const { inviteeId, codeUsed, planType } = req.body;
    if (!inviteeId || !codeUsed) {
      return res.status(400).json({ success: false, error: 'Missing inviteeId or codeUsed' });
    }

    const db = loadRefDb();
    const codeObj = db.referralCodes[codeUsed.trim().toUpperCase()];
    if (!codeObj) {
      return res.status(404).json({ success: false, error: 'Invalid referral code' });
    }

    const inviterId = codeObj.ownerId;
    if (inviterId === inviteeId) {
      return res.status(400).json({ success: false, error: 'Self referral not allowed' });
    }

    const existing = Object.values(db.referrals).find((r: any) => r.inviteeId === inviteeId);
    if (existing) {
      return res.json({ success: true, message: 'Referral already recorded for this invitee' });
    }

    const referralId = 'ref_' + Date.now() + Math.random().toString(36).substring(2, 6);
    const now = Date.now();
    db.referrals[referralId] = {
      referralId,
      inviterId,
      inviteeId,
      codeUsed: codeObj.code,
      status: 'subscribed',
      inviteePaidAt: new Date(now).toISOString(),
      qualifyAt: now + 7 * 24 * 60 * 60 * 1000,
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    };

    saveRefDb(db);
    res.json({
      success: true,
      referralId,
      status: 'subscribed',
      message: 'Payment recorded, 7-day qualification period started.',
    });
  });

  app.post('/api/webhook/refund', (req, res) => {
    const { inviteeId } = req.body;
    if (!inviteeId) {
      return res.status(400).json({ success: false, error: 'Missing inviteeId' });
    }

    const db = loadRefDb();
    const ref = Object.values(db.referrals).find((r: any) => r.inviteeId === inviteeId);
    if (!ref) {
      return res.status(404).json({ success: false, error: 'Referral not found for this invitee' });
    }

    ref.status = 'cancelled';
    ref.updatedAt = new Date().toISOString();

    Object.values(db.rewards).forEach((w: any) => {
      if (w.referralId === ref.referralId) {
        w.status = 'expired';
      }
    });

    saveRefDb(db);
    res.json({ success: true, message: 'Refund processed, referral cancelled and reward revoked.' });
  });

  app.get('/api/admin/referrals', (_req, res) => {
    const db = loadRefDb();
    res.json({
      users: Object.values(db.users),
      referralCodes: Object.values(db.referralCodes),
      referrals: Object.values(db.referrals),
      rewards: Object.values(db.rewards),
    });
  });

  app.post('/api/admin/run-payouts', (_req, res) => {
    const db = loadRefDb();
    const now = Date.now();
    let processedCount = 0;

    Object.values(db.referrals).forEach((ref: any) => {
      if (ref.status === 'subscribed' && ref.qualifyAt <= now) {
        const inviterRewards = Object.values(db.rewards).filter(
          (w: any) =>
            w.userId === ref.inviterId &&
            new Date(w.earnedAt).getFullYear() === new Date().getFullYear()
        );

        if (inviterRewards.length < 12) {
          ref.status = 'rewarded';
          ref.updatedAt = new Date().toISOString();

          const rewardId = 'rew_' + Date.now() + Math.random().toString(36).substring(2, 6);
          db.rewards[rewardId] = {
            rewardId,
            userId: ref.inviterId,
            referralId: ref.referralId,
            type: 'free_month',
            valueDays: 30,
            status: 'earned',
            earnedAt: new Date().toISOString(),
            expiresAt: new Date(now + 365 * 24 * 60 * 60 * 1000).toISOString(),
          };
          processedCount++;
        } else {
          ref.status = 'qualified';
          ref.updatedAt = new Date().toISOString();
        }
      }
    });

    saveRefDb(db);
    res.json({
      success: true,
      processedCount,
      message: `Payout cron executed successfully. ${processedCount} rewards granted.`,
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Waffi server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
