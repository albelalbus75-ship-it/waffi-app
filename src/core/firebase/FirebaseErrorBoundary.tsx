import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { WaffiLogoMark } from '../designsystem/components';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class FirebaseErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let friendly = error.message || 'حدث خطأ غير متوقع في الاتصال بقاعدة البيانات.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string };
      if (parsed && parsed.error) {
        if (parsed.error.toLowerCase().includes('permission')) {
          friendly =
            'تعذر إتمام العملية بسبب صلاحيات الوصول السحابية (Firebase). يرجى تسجيل الدخول بحساب جوجل المعتمد والمحاولة مجدداً.';
        } else {
          friendly = parsed.error;
        }
      }
    } catch {
      // keep raw message
    }
    return { hasError: true, errorMessage: friendly };
  }

  componentDidCatch(error: Error) {
    console.error('Waffi ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#F4F7FB] dark:bg-slate-950 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-[#C9A227]/40 shadow-xl p-6 text-center space-y-4">
            <div className="flex justify-center">
              <WaffiLogoMark size={56} />
            </div>
            <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-extrabold text-[#0B3D2E] dark:text-white">
              تنبيه في المزامنة السحابية
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0B3D2E] hover:bg-[#082c21] text-white font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <RefreshCw className="w-4 h-4 text-[#C9A227]" />
              <span>إعادة تحميل التطبيق</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
