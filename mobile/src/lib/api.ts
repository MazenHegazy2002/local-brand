import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { Lang } from '@/lib/i18n';

export const BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? 'https://brandyy.shop';

// Disk-stored images come back as "/api/files/..."; React Native needs a full URL.
export function absUrl(u: string): string;
export function absUrl(u?: string | null): string | undefined;
export function absUrl(u?: string | null): string | undefined {
  if (!u) return undefined;
  return u.startsWith('/') ? `${BASE_URL}${u}` : u;
}

const storage = {
  get: (key: string) =>
    Platform.OS === 'web'
      ? Promise.resolve(localStorage.getItem(key))
      : // A Keychain read error must not block public requests: treat it as signed out.
        SecureStore.getItemAsync(key).catch(() => null),
  set: (key: string, value: string) =>
    Platform.OS === 'web'
      ? Promise.resolve(localStorage.setItem(key, value))
      : SecureStore.setItemAsync(key, value),
  del: (key: string) =>
    Platform.OS === 'web'
      ? Promise.resolve(localStorage.removeItem(key))
      : SecureStore.deleteItemAsync(key),
};

async function getToken(): Promise<string | null> {
  return storage.get('access_token');
}

async function refreshAccessToken(): Promise<string | null> {
  const refreshToken = await storage.get('refresh_token');
  if (!refreshToken) return null;
  const res = await fetch(`${BASE_URL}/api/auth/mobile/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });
  if (!res.ok) return null;
  const { accessToken } = await res.json();
  await storage.set('access_token', accessToken);
  return accessToken;
}

// Set by the auth store; called when the refresh token is rejected (e.g. signed in elsewhere).
let onSessionExpired: (() => void) | null = null;
export function setOnSessionExpired(fn: () => void) {
  onSessionExpired = fn;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let token = await getToken();
  const makeReq = (t: string | null) =>
    fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(t ? { Authorization: `Bearer ${t}` } : {}),
        ...(init.headers as Record<string, string> | undefined),
      },
    });

  let res = await makeReq(token);

  if (res.status === 401 && token) {
    token = await refreshAccessToken();
    if (token) res = await makeReq(token);
    else onSessionExpired?.();
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw Object.assign(new Error(body?.error ?? body?.message ?? res.statusText), {
      status: res.status,
    });
  }
  return res.json();
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(body) }),
  patch: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
  put: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};

// Auth helpers
export async function signIn(email: string, password: string) {
  const data = await request<{
    accessToken: string;
    refreshToken: string;
    user: {
      id: string;
      name: string;
      email: string;
      role: string;
      image: string | null;
      phone?: string | null;
      phoneVerified?: boolean;
    };
  }>('/api/auth/mobile/token', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  await storage.set('access_token', data.accessToken);
  await storage.set('refresh_token', data.refreshToken);
  return data.user;
}

// Google sign-in: the native sheet returns an ID token for our web client ID;
// the server verifies it and signs in or creates the account.
export async function signInWithGoogleToken(idToken: string) {
  const data = await request<{
    accessToken: string;
    refreshToken: string;
    user: {
      id: string;
      name: string;
      email: string;
      role: string;
      image: string | null;
      phone?: string | null;
      phoneVerified?: boolean;
    };
  }>('/api/auth/mobile/google', {
    method: 'POST',
    body: JSON.stringify({ idToken }),
  });
  await storage.set('access_token', data.accessToken);
  await storage.set('refresh_token', data.refreshToken);
  return data.user;
}

export async function signInWithAppleToken(identityToken: string, name: string | null) {
  const data = await request<{
    accessToken: string;
    refreshToken: string;
    user: {
      id: string;
      name: string;
      email: string;
      role: string;
      image: string | null;
      phone?: string | null;
      phoneVerified?: boolean;
    };
  }>('/api/auth/mobile/apple', {
    method: 'POST',
    body: JSON.stringify({ identityToken, name }),
  });
  await storage.set('access_token', data.accessToken);
  await storage.set('refresh_token', data.refreshToken);
  return data.user;
}

export async function signOut() {
  await storage.del('access_token');
  await storage.del('refresh_token');
}

// Currency formatter
// Kept in sync by the auth store, so api.ts doesn't import it (that would be a cycle).
let fmtLang: Lang = 'en';
export const setFmtLang = (lang: Lang) => {
  fmtLang = lang;
};

export function fmtEGP(amount: number | null | undefined, lang: Lang = fmtLang) {
  if (amount == null) return lang === 'ar' ? '— ج.م' : '— EGP';
  return lang === 'ar'
    ? `${amount.toLocaleString('en-EG', { maximumFractionDigits: 2 })} ج.م`
    : `${amount.toLocaleString('en-EG', { maximumFractionDigits: 2 })} EGP`;
}
