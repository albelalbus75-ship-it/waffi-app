export type UserRole = 'admin' | 'cashier' | 'accountant' | 'warehouse' | 'custom';

export interface AppUser {
  id: string;
  name: string;
  username: string;
  password_hash: string;
  pin_code?: string;
  phone?: string;
  email?: string;
  photoURL?: string;
  firebaseUid?: string;
  authProvider?: 'local' | 'firebase';
  role: UserRole;
  is_active: boolean;
  created_at: string;
  avatar_color?: string;
}

export interface DeveloperPhone {
  id: string;
  number: string;
  display: string;
  carrier: string;
  whatsappUrl: string;
  callUrl: string;
  isPrimary?: boolean;
}

export interface SystemShowcaseItem {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  badge: string;
  iconType: 'pos' | 'accounting' | 'fuel' | 'hr';
  features: string[];
}

export interface DeveloperProfile {
  name: string;
  englishName: string;
  title: string;
  initials: string;
  website: string;
  aboutText: string;
  phones: DeveloperPhone[];
  socialLinks: {
    website: string;
    facebook: string;
    instagram: string;
    whatsapp1: string;
    whatsapp2: string;
  };
  systems: SystemShowcaseItem[];
}

export const DEFAULT_DEVELOPER_PROFILE: DeveloperProfile = {
  name: 'المهندس والمحاسب بلال البحري',
  englishName: 'BELAL ALBAHRI',
  title: 'المهندس والمحاسب / مصمم ومطور الأنظمة المحاسبية والإدارية',
  initials: 'BB',
  website: 'https://matjarproye.netlify.app',
  aboutText:
    'مهندس برمجيات ومحاسب مالي متخصص في هندسة وتصميم الأنظمة المحاسبية والإدارية، حلول نقاط البيع السريعة (POS)، وأنظمة إدارة محطات الوقود والنفط، مع التركيز على الأداء الفائق والسهولة والعمل دون اتصال بالإنترنت (Offline-First).',
  phones: [
    {
      id: 'phone_1',
      number: '775526937',
      display: '775 526 937',
      carrier: 'يمن موبايل (Yemen Mobile)',
      whatsappUrl:
        'https://wa.me/967775526937?text=' +
        encodeURIComponent('السلام عليكم مهندس بلال، أود الاستفسار بخصوص تطبيق وَفّي.'),
      callUrl: 'tel:00967775526937',
      isPrimary: true,
    },
    {
      id: 'phone_2',
      number: '718093309',
      display: '718 093 309',
      carrier: 'سبأفون / يو (SabaFon / YOU)',
      whatsappUrl:
        'https://wa.me/967718093309?text=' +
        encodeURIComponent('السلام عليكم مهندس بلال، أود الاستفسار بخصوص تطبيق وَفّي.'),
      callUrl: 'tel:00967718093309',
    },
  ],
  socialLinks: {
    website: 'https://matjarproye.netlify.app',
    facebook: 'https://www.facebook.com/share/1dEeFtoxf4/',
    instagram: 'https://www.instagram.com/b9e7al_albahri',
    whatsapp1: 'https://wa.me/967775526937',
    whatsapp2: 'https://wa.me/967718093309',
  },
  systems: [
    {
      id: 'matjar_pro',
      title: 'متجر برو (Matjar Pro POS)',
      subtitle: 'نظام إدارة المبيعات ونقاط البيع السريعة والمخزون',
      description:
        'حل برمجي فائق السرعة لكاشير المبيعات، الفواتير الحرارية، كود QR، وإدارة المخزون.',
      badge: 'للمحلات والمطاعم',
      iconType: 'pos',
      features: ['طباعة حرارية 72/80 مم', 'باركود سريع', 'جرد مخزني فوري', 'عمل بدون إنترنت'],
    },
    {
      id: 'alostaz_accounting',
      title: 'الأستاذ المحاسبي الشامل',
      subtitle: 'نظام محاسبي وإداري متكامل للشركات والمؤسسات',
      description:
        'دليل حسابات شجري، قيود يومية، ميزان مراجعة، أرباح وخسائر، وحاسبة الزكاة الشرعية.',
      badge: 'للشركات والمؤسسات',
      iconType: 'accounting',
      features: ['شجرة حسابات متعددة المستويات', 'تقارير مالية تفصيلية', 'أصول ثابتة وإهلاك', 'ربط الفروع'],
    },
    {
      id: 'fuel_station_pro',
      title: 'نظام إدارة محطات الوقود والنفط',
      subtitle: 'حسابات طرمبات البترول والديزل والخزانات والورديات',
      description:
        'منظومة دقيقة لإدارة قراءات العدادات، العجز والفائض، وحسابات الوكلاء والموردين.',
      badge: 'للمحطات والمشتقات',
      iconType: 'fuel',
      features: ['معايرة الطرمبات اليومية', 'جرد الخزانات', 'حسابات الوكلاء', 'ورديات وتصفية الكاش'],
    },
    {
      id: 'payroll_hr',
      title: 'نظام المرتبات والأجور والموظفين',
      subtitle: 'مسير الرواتب، السلف، المكافآت، والخصومات والغياب',
      description:
        'إدارة متكاملة لبيانات الموظفين، مسيرات الرواتب الشهرية، والربط بالدليل المحاسبي.',
      badge: 'شؤون الموظفين',
      iconType: 'hr',
      features: ['مسير رواتب آلي', 'سلف وقروض نقدية', 'بدلات ومكافآت', 'ربط آلي مع الصناديق'],
    },
  ],
};

const STORAGE_USERS_KEY = 'waffi_auth_users_v1';
const STORAGE_SESSION_KEY = 'waffi_auth_session_v1';
const AUTH_SALT = 'waffi_albahri_sec_2026_salt';

export async function hashSecret(secret: string): Promise<string> {
  const enc = new TextEncoder();
  const data = enc.encode(`${AUTH_SALT}_${secret.trim()}`);
  if (typeof window !== 'undefined' && window.crypto && window.crypto.subtle) {
    const hashBuf = await window.crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuf));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  let hash = 0;
  for (let i = 0; i < data.length; i++) {
    hash = (hash << 5) - hash + data[i];
    hash |= 0;
  }
  return Math.abs(hash).toString(16);
}

export function getStoredUsers(): AppUser[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_USERS_KEY);
    return raw ? (JSON.parse(raw) as AppUser[]) : [];
  } catch {
    return [];
  }
}

export function saveStoredUsers(users: AppUser[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_USERS_KEY, JSON.stringify(users));
  } catch {
    // ignore storage errors
  }
}

export function getActiveSessionUser(): AppUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_SESSION_KEY);
    return raw ? (JSON.parse(raw) as AppUser) : null;
  } catch {
    return null;
  }
}

export function saveActiveSessionUser(user: AppUser | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (user) {
      localStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(STORAGE_SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
}
