'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { csrfFetch } from '@/lib/csrf';
import { useToast } from '@/components/ui/ToastProvider';
import { useConfirm } from '@/providers/ConfirmProvider';

interface WahaStatusResponse {
  configured: boolean;
  reachable: boolean;
  sessionName: string;
  status: string;
  engine: string | null;
  me: { id: string; pushName: string | null } | null;
  uptimeMs: number | null;
  smsGatewayConfigured: boolean;
  stats: {
    totalBuyers: number;
    verifiedPhones: number;
    unverifiedPhones: number;
    missingPhones: number;
  };
  error?: string;
}

function formatConnectedNumber(meId?: string | null): string {
  if (!meId) return 'Not linked';
  const digits = meId.split('@')[0];
  return digits ? `+${digits}` : meId;
}

function formatUptime(ms: number | null): string {
  if (ms === null || ms < 0) return '—';
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m ${totalSec % 60}s`;
}

function statusBadgeStyle(status: string): string {
  switch (status) {
    case 'WORKING':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'SCAN_QR_CODE':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'STARTING':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    default:
      return 'bg-red-50 text-red-700 border-red-200';
  }
}

export default function WahaGatewayTab() {
  const { toast } = useToast();
  const { confirm } = useConfirm();

  const [data, setData] = useState<WahaStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [qrBust, setQrBust] = useState<number>(() => Date.now());

  const [pairingPhone, setPairingPhone] = useState('');
  const [pairingCode, setPairingCode] = useState<string | null>(null);

  const [testPhone, setTestPhone] = useState('');
  const [testChannel, setTestChannel] = useState<'whatsapp' | 'sms'>('whatsapp');
  const [testMessage, setTestMessage] = useState('');

  const loadStatus = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await fetch('/api/admin/waha');
        const json = (await res.json()) as WahaStatusResponse & { error?: string };
        if (!res.ok) throw new Error(json.error || 'Failed to load WAHA status');
        setData(json);
        if (json.status === 'SCAN_QR_CODE') {
          setQrBust(Date.now());
        }
      } catch (err) {
        if (!silent) {
          toast({
            variant: 'error',
            title: 'Error',
            description: err instanceof Error ? err.message : 'Failed to load WAHA gateway status',
          });
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  // Auto-poll every 5s while waiting for QR scan or session startup
  useEffect(() => {
    if (!data || (data.status !== 'SCAN_QR_CODE' && data.status !== 'STARTING')) return;
    const timer = setInterval(() => {
      loadStatus(true);
    }, 5000);
    return () => clearInterval(timer);
  }, [data, loadStatus]);

  const runSessionAction = async (action: 'start' | 'restart' | 'stop' | 'logout') => {
    if (action === 'logout') {
      const ok = await confirm({
        title: 'Unlink WhatsApp Device?',
        message:
          'This will log out the currently linked Brandyy WhatsApp session. You will need to scan a new QR code before OTPs can be sent via WhatsApp.',
        confirmText: 'Logout & Relink',
        type: 'danger',
      });
      if (!ok) return;
    }

    setBusyAction(action);
    try {
      const res = await csrfFetch('/api/admin/waha', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `Action ${action} failed`);
      setPairingCode(null);
      toast({
        variant: 'success',
        title: 'Success',
        description: `Session ${action} completed.`,
      });
      await new Promise(r => setTimeout(r, 1200));
      await loadStatus(true);
    } catch (err) {
      toast({
        variant: 'error',
        title: 'Session Action Failed',
        description: err instanceof Error ? err.message : 'Failed to update session',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRequestPairingCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pairingPhone.trim()) return;
    setBusyAction('pairing-code');
    setPairingCode(null);
    try {
      const res = await csrfFetch('/api/admin/waha', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'pairing-code', phone: pairingPhone.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not request pairing code');
      setPairingCode(json.code || 'Requested — check WhatsApp on your phone');
      toast({
        variant: 'success',
        title: 'Pairing Code Ready',
        description: 'Enter the code in WhatsApp → Linked Devices → Link with phone number.',
      });
    } catch (err) {
      toast({
        variant: 'error',
        title: 'Pairing Code Failed',
        description: err instanceof Error ? err.message : 'Could not request pairing code',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleTestSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testPhone.trim()) return;
    setBusyAction('test-send');
    try {
      const res = await csrfFetch('/api/admin/waha', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test-send',
          phone: testPhone.trim(),
          channel: testChannel,
          message: testMessage.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.sent) {
        throw new Error(json.error || 'Failed to send test message');
      }
      toast({
        variant: 'success',
        title: 'Test Message Sent',
        description: `Sent to ${json.phone} via ${json.channel === 'sms' ? 'Android SMS Gateway' : 'WhatsApp (WAHA)'}.`,
      });
    } catch (err) {
      toast({
        variant: 'error',
        title: 'Test Send Failed',
        description: err instanceof Error ? err.message : 'Failed to send test message',
      });
    } finally {
      setBusyAction(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
        Loading WhatsApp &amp; SMS Gateway status…
      </div>
    );
  }

  const status = data?.status || 'OFFLINE';

  return (
    <div className="space-y-6">
      {/* Top KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-bold uppercase text-slate-400 mb-2">WAHA Status</div>
          <span
            className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${statusBadgeStyle(
              status
            )}`}
          >
            {status}
          </span>
          <div className="text-xs text-slate-500 mt-2">
            Session: <strong>{data?.sessionName || 'default'}</strong> ({data?.engine || '—'})
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-bold uppercase text-slate-400 mb-1">Connected Phone</div>
          <div className="text-sm font-bold text-slate-900 truncate">
            {data?.me?.pushName || 'Unlinked'}
          </div>
          <div className="text-xs text-slate-500 mt-1">{formatConnectedNumber(data?.me?.id)}</div>
          <div className="text-[11px] text-slate-400 mt-1">
            Uptime: {formatUptime(data?.uptimeMs ?? null)}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-bold uppercase text-slate-400 mb-1">
            Verified Buyer Phones
          </div>
          <div className="text-2xl font-black text-emerald-600">
            {data?.stats.verifiedPhones ?? 0}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            of {data?.stats.totalBuyers ?? 0} total buyers
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-bold uppercase text-slate-400 mb-1">
            Unverified / Missing
          </div>
          <div className="text-2xl font-black text-amber-600">
            {(data?.stats.unverifiedPhones ?? 0) + (data?.stats.missingPhones ?? 0)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {data?.stats.unverifiedPhones ?? 0} unverified · {data?.stats.missingPhones ?? 0}{' '}
            missing
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-bold uppercase text-slate-400 mb-2">
            Android SMS Fallback
          </div>
          <span
            className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${
              data?.smsGatewayConfigured
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            {data?.smsGatewayConfigured ? 'Configured' : 'Not Configured'}
          </span>
          <div className="text-[11px] text-slate-400 mt-2">
            Auto-used if WAHA fails or user picks SMS
          </div>
        </div>
      </div>

      {data?.error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-700">
          <strong>Gateway Notice:</strong> {data.error}
        </div>
      )}

      {/* Session Control Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">WAHA Session Controls</h3>
          <p className="text-xs text-slate-500">
            Manage the self-hosted WhatsApp session used to send free signup &amp; verification
            OTPs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => loadStatus()}
            disabled={busyAction !== null}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={() => runSessionAction('start')}
            disabled={busyAction !== null || !data?.configured}
            className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
          >
            {busyAction === 'start' ? 'Starting…' : 'Start / Connect'}
          </button>
          <button
            type="button"
            onClick={() => runSessionAction('restart')}
            disabled={busyAction !== null || !data?.configured}
            className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
          >
            {busyAction === 'restart' ? 'Restarting…' : 'Restart'}
          </button>
          <button
            type="button"
            onClick={() => runSessionAction('stop')}
            disabled={busyAction !== null || !data?.configured}
            className="px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold disabled:opacity-50"
          >
            {busyAction === 'stop' ? 'Stopping…' : 'Stop'}
          </button>
          <button
            type="button"
            onClick={() => runSessionAction('logout')}
            disabled={busyAction !== null || !data?.configured}
            className="px-3 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold disabled:opacity-50"
          >
            {busyAction === 'logout' ? 'Logging out…' : 'Logout & Relink'}
          </button>
        </div>
      </div>

      {/* QR Code & Pairing Code Panel (shown whenever WAHA is awaiting device link) */}
      {status === 'SCAN_QR_CODE' && (
        <div className="bg-amber-50/60 rounded-2xl border border-amber-200 p-6 grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
          <div className="flex flex-col items-center text-center">
            <h3 className="text-sm font-bold text-slate-900 mb-1">Scan QR Code with WhatsApp</h3>
            <p className="text-xs text-slate-600 mb-4">
              WhatsApp → Linked Devices → Link a Device (auto-checks every 5s)
            </p>
            <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-sm">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/admin/waha/qr?t=${qrBust}`}
                alt="WhatsApp Link QR Code"
                className="w-56 h-56 object-contain"
              />
            </div>
            <button
              type="button"
              onClick={() => setQrBust(Date.now())}
              className="mt-3 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Refresh QR
            </button>
          </div>

          <form
            onSubmit={handleRequestPairingCode}
            className="space-y-3 bg-white p-5 rounded-2xl border border-slate-200"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Alternative: Link with 8-Digit Pairing Code
            </h3>
            <p className="text-xs text-slate-500">
              Enter your dedicated Brandyy WhatsApp number to get an 8-character code instead of
              scanning the QR camera prompt.
            </p>
            <input
              type="tel"
              value={pairingPhone}
              onChange={e => setPairingPhone(e.target.value)}
              placeholder="e.g. 01020960757"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
            />
            <button
              type="submit"
              disabled={busyAction !== null || !pairingPhone.trim()}
              className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl disabled:opacity-50"
            >
              {busyAction === 'pairing-code' ? 'Requesting…' : 'Get Pairing Code'}
            </button>
            {pairingCode && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-center">
                <div className="text-[11px] font-bold uppercase text-emerald-700">Pairing Code</div>
                <div className="text-xl font-black tracking-widest text-emerald-900 mt-1">
                  {pairingCode}
                </div>
              </div>
            )}
          </form>
        </div>
      )}

      {/* Live Test & Android SMS Info */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleTestSend}
          className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
        >
          <div>
            <h3 className="text-sm font-bold text-slate-900">Send Live Test Message</h3>
            <p className="text-xs text-slate-500">
              Test activation delivery to any Egyptian or international number.
            </p>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-400 mb-1">
              Recipient Phone Number
            </label>
            <input
              type="tel"
              required
              value={testPhone}
              onChange={e => setTestPhone(e.target.value)}
              placeholder="e.g. 01094379477"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-400 mb-1">
              Channel
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setTestChannel('whatsapp')}
                className={`py-2 px-3 rounded-xl text-xs font-bold border ${
                  testChannel === 'whatsapp'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                WhatsApp (WAHA)
              </button>
              <button
                type="button"
                onClick={() => setTestChannel('sms')}
                className={`py-2 px-3 rounded-xl text-xs font-bold border ${
                  testChannel === 'sms'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                Android SMS Gateway
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-400 mb-1">
              Custom Message (Optional — defaults to sample 482910 OTP)
            </label>
            <input
              type="text"
              value={testMessage}
              onChange={e => setTestMessage(e.target.value)}
              placeholder="Leave blank to send sample activation code 482910"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={busyAction !== null || !testPhone.trim()}
            className="w-full py-2.5 bg-[#1e3b8a] hover:opacity-95 text-white text-xs font-bold rounded-xl disabled:opacity-50"
          >
            {busyAction === 'test-send' ? 'Sending…' : 'Send Test Message'}
          </button>
        </form>

        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">
            Android SMS Gateway Fallback Setup (Optional)
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            If a customer chooses <strong>Send via SMS</strong> or WAHA is temporarily disconnected,
            Brandyy automatically falls back to an Android SMS Gateway using your own SIM bundle.
          </p>
          <ol className="text-xs text-slate-600 space-y-2 list-decimal list-inside">
            <li>
              Install open-source <strong>SMSGate (Android SMS Gateway)</strong> on an Android phone
              with an active SMS bundle.
            </li>
            <li>
              Enable Cloud Server or Local Server mode in the app and note its endpoint URL,
              username, and password.
            </li>
            <li>
              Add <code className="bg-slate-100 px-1.5 py-0.5 rounded">SMS_GATEWAY_URL</code>,{' '}
              <code className="bg-slate-100 px-1.5 py-0.5 rounded">SMS_GATEWAY_USERNAME</code>, and{' '}
              <code className="bg-slate-100 px-1.5 py-0.5 rounded">SMS_GATEWAY_PASSWORD</code> to{' '}
              <code className="bg-slate-100 px-1.5 py-0.5 rounded">/opt/localbrand/.env</code> and
              restart the app container.
            </li>
          </ol>
        </div>
      </div>
    </div>
  );
}
