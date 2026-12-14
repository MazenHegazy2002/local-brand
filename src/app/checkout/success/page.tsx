'use client';

import Navbar from '@/components/Navbar';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { Suspense, useEffect } from 'react';
import { useCartStore } from '@/lib/cartStore';
import { useLanguage } from '@/providers/LanguageContext';
import type { TrackProductItem } from '@/lib/pixel-events';

function SuccessContent() {
  const searchParams = useSearchParams();
  const orderId = searchParams.get('orderId');
  const displayOrderId = orderId
    ? orderId.length > 20
      ? `ORD-${orderId.substring(0, 8).toUpperCase()}`
      : orderId
    : 'ORD-XXXX-XXXX';
  const { data: session } = useSession();
  const isGuest = !session?.user;
  // Logged-in customers land on their dashboard; guests get the public
  // tracking page with the order ID pre-filled.
  const trackHref = isGuest
    ? `/track/${encodeURIComponent(orderId || '')}`
    : '/dashboard?tab=orders';
  const clearCart = useCartStore(s => s.clearCart);
  const { t } = useLanguage();

  // Clear cart on mount — safety net in case the checkout redirect didn't clear it
  useEffect(() => {
    clearCart();
    if (orderId) {
      import('@/lib/pixel-events').then(({ trackPurchase }) => {
        let totalAmount = 0;
        let items: TrackProductItem[] = [];
        try {
          // Reloading this page must not report the same order twice.
          const trackedKey = `purchase-tracked-${orderId}`;
          if (localStorage.getItem(trackedKey)) return;
          localStorage.setItem(trackedKey, '1');
        } catch {}
        try {
          totalAmount = Number(sessionStorage.getItem(`order-total-${orderId}`)) || 0;
          sessionStorage.removeItem(`order-total-${orderId}`);
          items = JSON.parse(sessionStorage.getItem(`order-items-${orderId}`) || '[]');
          sessionStorage.removeItem(`order-items-${orderId}`);
        } catch {}
        trackPurchase({ id: orderId, totalAmount, currency: 'EGP', items }, orderId);
      });
    }
  }, [clearCart, orderId]);

  useEffect(() => {
    // Fire simple confetti effect if available, or just ignore
    try {
      if (typeof window !== 'undefined') {
        const script = document.createElement('script');
        script.src =
          'https://cdn.jsdelivr.net/npm/canvas-confetti@1.6.0/dist/confetti.browser.min.js';
        script.onload = () => {
          const confetti = (
            window as unknown as {
              confetti?: (opts: {
                particleCount: number;
                spread: number;
                origin: { y: number };
                colors: string[];
              }) => void;
            }
          ).confetti;
          confetti?.({
            particleCount: 150,
            spread: 70,
            origin: { y: 0.6 },
            colors: ['#1e3b8a', '#facc15', '#1d9e75'],
          });
        };
        document.body.appendChild(script);
      }
    } catch {}
  }, []);

  return (
    <div className="relative z-10">
      <div className="w-24 h-24 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-8">
        <svg
          width="48"
          height="48"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="20 6 9 17 4 12" />
        </svg>
      </div>

      <h1 className="text-4xl font-black text-gray-900 mb-4 tracking-tight">
        {t('OrderConfirmed')}
      </h1>
      <p className="text-gray-500 text-lg mb-2 leading-relaxed max-w-md mx-auto">
        {t('OrderConfirmedThankYou')}
      </p>
      <p className="text-gray-400 text-sm mb-8 leading-relaxed max-w-md mx-auto">
        {t('OrderConfirmedEmailSent')}
      </p>

      <div className="flex flex-col gap-4 items-center mb-10">
        <div className="bg-gray-50 rounded-xl p-6 border border-gray-100 inline-block min-w-[280px]">
          <div className="text-sm font-bold text-gray-400 uppercase tracking-widest mb-1">
            {t('OrderReference')}
          </div>
          <div className="text-xl font-bold text-[#1e3b8a] font-mono" dir="ltr">
            {displayOrderId}
          </div>
        </div>

        {searchParams.get('fawryRef') && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-start max-w-md w-full animate-in fade-in slide-in-from-bottom-2 duration-300">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-2xl">🏪</span>
              <h3 className="font-black text-amber-900 text-base">{t('FawryPaymentRequired')}</h3>
            </div>
            <p className="text-amber-800 text-xs leading-relaxed mb-4">
              {t('FawryPaymentInstructions')}
            </p>
            <div
              className="bg-white border border-amber-300 rounded-xl p-3 text-center shadow-sm font-mono font-black text-amber-700 text-lg tracking-wider mb-4"
              dir="ltr"
            >
              {searchParams.get('fawryRef')}
            </div>
            <p className="text-[10px] text-amber-600 leading-tight">⚠️ {t('FawryAutoCancel')}</p>
          </div>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-4 justify-center">
        <Link
          href={trackHref}
          className="bg-[#1e3b8a] text-white font-bold py-4 px-8 rounded-xl hover:bg-[#152c6e] shadow-lg shadow-[#1e3b8a]/20 transition-all"
        >
          {t('TrackMyOrder')}
        </Link>
        <Link
          href="/shop"
          className="bg-white text-gray-900 border border-gray-200 font-bold py-4 px-8 rounded-xl hover:bg-gray-50 transition-colors"
        >
          {t('ContinueShopping')}
        </Link>
      </div>

      {isGuest && (
        <div className="mt-10 bg-blue-50 border border-blue-100 rounded-2xl p-6 text-start">
          <h3 className="font-bold text-gray-900 mb-1">{t('SaveOrderToAccount')}</h3>
          <p className="text-sm text-gray-600 mb-4">{t('SaveOrderToAccountDesc')}</p>
          <Link
            href="/register"
            className="inline-block bg-white border border-[#1e3b8a] text-[#1e3b8a] font-bold py-2.5 px-5 rounded-lg hover:bg-[#1e3b8a] hover:text-white transition-colors text-sm"
          >
            {t('CreateAccount')}
          </Link>
        </div>
      )}
    </div>
  );
}

export default function CheckoutSuccessPage() {
  const { t } = useLanguage();
  return (
    <main className="min-h-screen bg-[#f9f8f6]">
      <Navbar />

      <div className="container mx-auto px-4 py-32 text-center">
        <div className="max-w-xl mx-auto bg-white p-10 md:p-16 rounded-3xl shadow-xl border border-gray-100 relative overflow-hidden">
          {/* Background decoration */}
          <div className="absolute -top-24 -end-24 w-48 h-48 bg-[#facc15] opacity-20 rounded-full blur-3xl"></div>
          <div className="absolute -bottom-24 -start-24 w-64 h-64 bg-[#1e3b8a] opacity-10 rounded-full blur-3xl"></div>

          <Suspense
            fallback={<div className="relative z-10 py-10">{t('LoadingOrderDetails')}</div>}
          >
            <SuccessContent />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
