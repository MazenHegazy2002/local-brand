'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useLanguage } from '@/providers/LanguageContext';

export default function VerifyPhoneClient() {
  const { tr } = useLanguage();
  const router = useRouter();
  const params = useSearchParams();
  const { data: session, update } = useSession();

  const pendingToken = params.get('vt') || '';
  const initialPhone = params.get('phone') || session?.user?.phone || '';
  const initialEmail = params.get('email') || session?.user?.email || '';
  const initialSent = params.get('sent') === '1';
  const initialChannel = params.get('ch') || 'none';
  const mode = params.get('mode') || '';
  const returnTo = params.get('returnTo') || '';

  const [phone, setPhone] = useState(initialPhone);
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useState(initialSent ? 60 : 0);
  const [sending, setSending] = useState<'whatsapp' | 'sms' | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [continuingWithEmail, setContinuingWithEmail] = useState(false);
  const [resendingEmail, setResendingEmail] = useState(false);
  const [emailResent, setEmailResent] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState(
    initialSent
      ? initialChannel === 'sms'
        ? tr('Activation code sent via SMS. Enter the 6-digit code below.')
        : tr('Activation code sent to your WhatsApp. Enter the 6-digit code below.')
      : ''
  );

  useEffect(() => {
    if (!phone && session?.user?.phone) {
      setPhone(session.user.phone);
    }
  }, [phone, session?.user?.phone]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown(prev => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleSendOtp = async (channel: 'whatsapp' | 'sms') => {
    if (!phone.trim()) {
      setErrorMsg(tr('Please enter your phone number first.'));
      return;
    }
    setSending(channel);
    setErrorMsg('');
    setInfoMsg('');
    try {
      const res = await fetch('/api/auth/phone/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: phone.trim(),
          channel,
          ...(pendingToken ? { pendingToken } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (typeof data.retryAfterSec === 'number') setCooldown(data.retryAfterSec);
        throw new Error(data.message || tr('Could not send activation code.'));
      }
      if (data.phone) setPhone(data.phone);
      setCooldown(60);
      if (data.sent) {
        setInfoMsg(
          data.channel === 'sms'
            ? tr('Activation code sent via SMS.')
            : tr('Activation code sent via WhatsApp.')
        );
      } else {
        setErrorMsg(
          data.message ||
            tr(
              'WhatsApp/SMS gateway is unavailable right now. You can use email verification below.'
            )
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : tr('Failed to send code.'));
    } finally {
      setSending(null);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      setErrorMsg(tr('Please enter the 6-digit code.'));
      return;
    }
    setVerifying(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/auth/phone/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: code.trim(),
          ...(pendingToken ? { pendingToken } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || tr('Invalid verification code.'));
      }
      if (session?.user) {
        await update();
      }
      if (returnTo) {
        router.push(returnTo);
      } else if (mode === 'verify') {
        router.push('/dashboard?tab=settings');
      } else if (session?.user) {
        router.push('/dashboard?verified=1');
      } else {
        router.push('/login?verified=1');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : tr('Verification failed.'));
    } finally {
      setVerifying(false);
    }
  };

  const handleContinueWithEmail = async () => {
    if (!phone.trim()) {
      setErrorMsg(tr('Please enter your phone number first.'));
      return;
    }
    setContinuingWithEmail(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/auth/phone/save-unverified', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: phone.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || tr('Could not save phone number.'));
      }
      await update();
      router.push(returnTo || '/dashboard');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : tr('Failed to save phone number.'));
    } finally {
      setContinuingWithEmail(false);
    }
  };

  const handleResendEmail = async () => {
    if (!initialEmail) return;
    setResendingEmail(true);
    setErrorMsg('');
    try {
      await fetch('/api/auth/resend-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: initialEmail }),
      });
      setEmailResent(true);
    } finally {
      setResendingEmail(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[hsl(var(--background))] via-white to-[hsl(var(--accent)/0.06)] flex flex-col items-center justify-center py-12 px-4">
      <div className="w-full max-w-md">
        <Link href="/" className="flex justify-center mb-8">
          <span className="text-4xl font-black tracking-tighter">
            <span className="text-[hsl(var(--primary))]">BRAND</span>
            <span className="text-[hsl(var(--accent))]">Y</span>
          </span>
        </Link>

        <div className="bg-white rounded-2xl shadow-2xl border border-gray-100 p-8">
          <h1 className="text-2xl font-black text-gray-900 mb-2 text-center">
            {tr('Verify Your Phone Number')}
          </h1>
          <p className="text-gray-500 text-sm text-center mb-6 leading-relaxed">
            {tr(
              'Enter your phone number to receive a 6-digit activation code via WhatsApp or SMS.'
            )}
          </p>

          {errorMsg && (
            <div className="mb-4 bg-red-50 text-red-700 p-3 rounded-xl text-xs border border-red-200">
              {errorMsg}
            </div>
          )}
          {infoMsg && (
            <div className="mb-4 bg-emerald-50 text-emerald-700 p-3 rounded-xl text-xs border border-emerald-200">
              {infoMsg}
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase text-gray-500 mb-1">
                {tr('Phone Number')}
              </label>
              <input
                type="tel"
                value={phone}
                onChange={e => setPhone(e.target.value)}
                placeholder="e.g. 010 1234 5678"
                className="w-full px-3 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:border-[hsl(var(--primary))]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={sending !== null || cooldown > 0}
                onClick={() => handleSendOtp('whatsapp')}
                className="py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl disabled:opacity-50 transition-colors"
              >
                {sending === 'whatsapp'
                  ? tr('Sending...')
                  : cooldown > 0
                    ? `${tr('WhatsApp')} (${cooldown}s)`
                    : tr('Send via WhatsApp')}
              </button>
              <button
                type="button"
                disabled={sending !== null || cooldown > 0}
                onClick={() => handleSendOtp('sms')}
                className="py-2.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold rounded-xl disabled:opacity-50 transition-colors"
              >
                {sending === 'sms'
                  ? tr('Sending...')
                  : cooldown > 0
                    ? `${tr('SMS')} (${cooldown}s)`
                    : tr('Send via SMS')}
              </button>
            </div>

            <form onSubmit={handleVerifyOtp} className="space-y-3 pt-2">
              <div>
                <label className="block text-xs font-bold uppercase text-gray-500 mb-1">
                  {tr('6-Digit Activation Code')}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={code}
                  onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  className="w-full px-3 py-2.5 border border-gray-300 rounded-xl text-center text-lg tracking-widest font-bold focus:outline-none focus:border-[hsl(var(--primary))]"
                />
              </div>
              <button
                type="submit"
                disabled={verifying || code.length < 6}
                className="w-full py-3 bg-[hsl(var(--primary))] hover:bg-[hsl(var(--primary-dark))] text-white font-bold text-sm rounded-xl disabled:opacity-50 transition-colors"
              >
                {verifying ? tr('Verifying...') : tr('Verify & Activate Account')}
              </button>
            </form>
          </div>

          {/* Email Verification Fallback */}
          <div className="mt-6 pt-5 border-t border-gray-100">
            <p className="text-xs font-bold text-gray-700 mb-1">
              {tr("Can't verify via WhatsApp or SMS right now?")}
            </p>
            {session?.user ? (
              <>
                <p className="text-xs text-gray-500 mb-3 leading-relaxed">
                  {tr(
                    'Enter your phone number above to save it and continue using your verified email. Your profile will show your phone as Not Verified until you confirm it.'
                  )}
                </p>
                <button
                  type="button"
                  disabled={continuingWithEmail || !phone.trim()}
                  onClick={handleContinueWithEmail}
                  className="w-full py-2.5 border border-gray-300 hover:bg-gray-50 text-gray-800 text-xs font-bold rounded-xl disabled:opacity-50"
                >
                  {continuingWithEmail ? tr('Saving...') : tr('Continue with Verified Email')}
                </button>
              </>
            ) : (
              <>
                <p className="text-xs text-gray-500 mb-3 leading-relaxed">
                  {tr('You can also activate your account via the link sent to')}{' '}
                  <strong>{initialEmail || tr('your email')}</strong>{' '}
                  {tr('and verify your phone later from Profile Settings.')}
                </p>
                {initialEmail &&
                  (emailResent ? (
                    <p className="text-xs text-emerald-600 font-semibold">
                      ✓ {tr('Verification email sent again! Check your inbox.')}
                    </p>
                  ) : (
                    <button
                      type="button"
                      disabled={resendingEmail}
                      onClick={handleResendEmail}
                      className="w-full py-2.5 border border-gray-300 hover:bg-gray-50 text-gray-800 text-xs font-bold rounded-xl disabled:opacity-50"
                    >
                      {resendingEmail ? tr('Sending...') : tr('Resend Verification Email')}
                    </button>
                  ))}
              </>
            )}
          </div>

          <p className="text-xs text-gray-400 mt-5 text-center">
            {returnTo ? (
              <Link href={returnTo} className="hover:underline text-gray-500">
                {tr('Back')}
              </Link>
            ) : (
              <Link href="/login" className="hover:underline text-gray-500">
                {tr('Back to sign in')}
              </Link>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
