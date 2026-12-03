// Screen 2b — Sign in / Register
import { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
  ScrollView,
  StatusBar,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react-native';
import { useAuth } from '@/store/auth';
import { colors, radii, spacing } from '@/lib/tokens';
import { useT } from '@/lib/i18n';
import { getGoogleIdToken } from '@/lib/google-signin';
import { appleSignInAvailable, getAppleIdentity } from '@/lib/apple-signin';

const BASE = process.env.EXPO_PUBLIC_API_URL ?? 'https://brandyy.shop';

export default function SignIn() {
  const router = useRouter();
  const [tab, setTab] = useState<'signin' | 'register'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // Set after sign-up (or an unverified sign-in): show phone OTP + email fallback step.
  const [verifyEmail, setVerifyEmail] = useState('');
  const [verifyPhone, setVerifyPhone] = useState('');
  const [pendingToken, setPendingToken] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [sendingChannel, setSendingChannel] = useState<'whatsapp' | 'sms' | null>(null);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [otpMsg, setOtpMsg] = useState('');
  const [resent, setResent] = useState(false);
  const { signIn, signInWithGoogle, signInWithApple } = useAuth();
  const [appleAvailable, setAppleAvailable] = useState(false);
  useEffect(() => {
    appleSignInAvailable()
      .then(setAppleAvailable)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = setInterval(() => {
      setOtpCooldown(prev => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [otpCooldown]);
  const [googleLoading, setGoogleLoading] = useState(false);
  const { t } = useT();

  function showError(msg: string) {
    setError(msg);
    Alert.alert(t('Error'), msg);
  }

  async function handleSignIn() {
    if (!email || !password) {
      showError(t('Please enter your email and password'));
      return;
    }
    setError('');
    setLoading(true);
    try {
      await signIn(email.trim(), password);
    } catch (e: unknown) {
      if ((e as { status?: number }).status === 403) {
        // Unverified account: send a fresh link and show the verify step.
        await resendVerification(email.trim());
        setVerifyEmail(email.trim());
        return;
      }
      showError((e as Error).message ?? t('Sign in failed'));
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    setError('');
    setGoogleLoading(true);
    try {
      const idToken = await getGoogleIdToken();
      if (idToken) await signInWithGoogle(idToken);
    } catch (e: unknown) {
      const code = (e as { code?: string }).code;
      if (code !== 'SIGN_IN_CANCELLED' && code !== '12501') {
        showError((e as Error).message ?? t('Sign in failed'));
      }
    } finally {
      setGoogleLoading(false);
    }
  }

  async function handleApple() {
    setError('');
    setGoogleLoading(true);
    try {
      const identity = await getAppleIdentity();
      if (identity) await signInWithApple(identity.identityToken, identity.name);
    } catch (e: unknown) {
      showError((e as Error).message ?? t('Sign in failed'));
    } finally {
      setGoogleLoading(false);
    }
  }

  async function handleRegister() {
    if (!name || !email || !phone.trim() || !password) {
      showError(t('Please fill in all fields including your phone number'));
      return;
    }
    setError('');
    setLoading(true);
    try {
      const res = await fetch(`${BASE}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          email: email.trim(),
          phone: phone.trim(),
          password,
          role: 'BUYER',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? t('Registration failed'));
      setResent(false);
      setOtpCode('');
      setPendingToken(data.pendingToken ?? '');
      setVerifyPhone(data.phone ?? phone.trim());
      setOtpCooldown(data.otpSent ? 60 : 0);
      setOtpMsg(
        data.otpSent
          ? data.otpChannel === 'sms'
            ? t('Activation code sent via SMS.')
            : t('Activation code sent via WhatsApp.')
          : ''
      );
      setVerifyEmail(email.trim());
    } catch (e: unknown) {
      showError((e as Error).message ?? t('Registration failed'));
    } finally {
      setLoading(false);
    }
  }

  async function handleSendOtp(channel: 'whatsapp' | 'sms') {
    if (!verifyPhone.trim()) {
      showError(t('Please enter your phone number'));
      return;
    }
    setSendingChannel(channel);
    setOtpMsg('');
    try {
      const res = await fetch(`${BASE}/api/auth/phone/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: verifyPhone.trim(),
          channel,
          ...(pendingToken ? { pendingToken } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? t('Failed to send code'));
      if (data.phone) setVerifyPhone(data.phone);
      setOtpCooldown(60);
      setOtpMsg(data.message ?? t('Code sent.'));
    } catch (e: unknown) {
      showError((e as Error).message ?? t('Failed to send code'));
    } finally {
      setSendingChannel(null);
    }
  }

  async function handleVerifyOtp() {
    if (otpCode.trim().length < 6) {
      showError(t('Please enter the 6-digit code'));
      return;
    }
    setVerifyingOtp(true);
    try {
      const res = await fetch(`${BASE}/api/auth/phone/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: otpCode.trim(),
          ...(pendingToken ? { pendingToken } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? t('Verification failed'));
      Alert.alert(t('Account activated'), t('Your phone is verified. You can sign in now.'));
      setVerifyEmail('');
      setPendingToken('');
      setOtpCode('');
      setTab('signin');
    } catch (e: unknown) {
      showError((e as Error).message ?? t('Verification failed'));
    } finally {
      setVerifyingOtp(false);
    }
  }

  async function resendVerification(addr: string) {
    await fetch(`${BASE}/api/auth/resend-verification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: addr }),
    }).catch(() => {});
  }

  if (verifyEmail) {
    return (
      <View style={styles.root}>
        <StatusBar barStyle="dark-content" />
        <ScrollView contentContainerStyle={styles.inner} keyboardShouldPersistTaps="handled">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Back')}
            style={styles.back}
            onPress={() => setVerifyEmail('')}
          >
            <ArrowLeft size={22} color={colors.ink} strokeWidth={2} />
          </Pressable>
          <Text style={styles.heading}>{t('Activate account')}</Text>
          <Text style={styles.sub}>
            {pendingToken
              ? `${t('Enter the 6-digit code sent to')} ${verifyPhone}`
              : `${t('We sent a verification link to')} ${verifyEmail}.`}
          </Text>

          {pendingToken ? (
            <>
              <Text style={styles.label}>{t('Phone number')}</Text>
              <TextInput
                style={styles.input}
                value={verifyPhone}
                onChangeText={setVerifyPhone}
                keyboardType="phone-pad"
                placeholder="010 1234 5678"
                placeholderTextColor={colors.placeholder}
              />

              <View style={[styles.socialRow, { marginBottom: 14 }]}>
                <Pressable
                  style={[
                    styles.socialBtn,
                    styles.socialBtnLight,
                    otpCooldown > 0 && { opacity: 0.6 },
                  ]}
                  onPress={() => handleSendOtp('whatsapp')}
                  disabled={sendingChannel !== null || otpCooldown > 0}
                >
                  <Text style={styles.socialTextDark}>
                    {sendingChannel === 'whatsapp'
                      ? t('Sending...')
                      : otpCooldown > 0
                        ? `${t('WhatsApp')} (${otpCooldown}s)`
                        : t('Send via WhatsApp')}
                  </Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.socialBtn,
                    styles.socialBtnLight,
                    otpCooldown > 0 && { opacity: 0.6 },
                  ]}
                  onPress={() => handleSendOtp('sms')}
                  disabled={sendingChannel !== null || otpCooldown > 0}
                >
                  <Text style={styles.socialTextDark}>
                    {sendingChannel === 'sms'
                      ? t('Sending...')
                      : otpCooldown > 0
                        ? `${t('SMS')} (${otpCooldown}s)`
                        : t('Send via SMS')}
                  </Text>
                </Pressable>
              </View>

              {otpMsg ? <Text style={[styles.sub, { marginBottom: 12 }]}>{otpMsg}</Text> : null}

              <Text style={styles.label}>{t('6-digit activation code')}</Text>
              <TextInput
                style={styles.input}
                value={otpCode}
                onChangeText={v => setOtpCode(v.replace(/\D/g, ''))}
                keyboardType="number-pad"
                maxLength={6}
                placeholder="123456"
                placeholderTextColor={colors.placeholder}
              />

              <Pressable
                style={[styles.btnPrimary, verifyingOtp && { opacity: 0.7 }]}
                onPress={handleVerifyOtp}
                disabled={verifyingOtp}
              >
                {verifyingOtp ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.btnPrimaryText}>{t('Verify & Activate')}</Text>
                )}
              </Pressable>

              <View style={styles.divider}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText}>{t('or verify via email')}</Text>
                <View style={styles.dividerLine} />
              </View>
            </>
          ) : null}

          <Pressable
            style={[styles.socialBtn, styles.socialBtnLight]}
            onPress={() => {
              setVerifyEmail('');
              setTab('signin');
            }}
          >
            <Text style={styles.socialTextDark}>{t('I verified via email, sign in')}</Text>
          </Pressable>
          <Pressable
            style={styles.resendRow}
            onPress={async () => {
              await resendVerification(verifyEmail);
              setResent(true);
            }}
          >
            <Text style={styles.forgotText}>
              {resent ? t('Email sent again') : t('Resend verification email')}
            </Text>
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.root}
    >
      {/* Onboarding sets light icons; this screen is light. */}
      <StatusBar barStyle="dark-content" />
      <ScrollView contentContainerStyle={styles.inner} keyboardShouldPersistTaps="handled">
        {/* Back */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Back')}
          style={styles.back}
          onPress={() => router.back()}
        >
          <ArrowLeft size={22} color={colors.ink} strokeWidth={2} />
        </Pressable>

        <Text style={styles.heading}>
          {tab === 'signin' ? t('Welcome back') : t('Create account')}
        </Text>
        <Text style={styles.sub}>
          {tab === 'signin'
            ? t('Sign in to track orders and use your points.')
            : t('Join Brandyy to discover local Egyptian brands.')}
        </Text>

        {/* Tab switcher */}
        <View style={styles.seg}>
          {(['signin', 'register'] as const).map(k => (
            <Pressable
              key={k}
              style={[styles.segBtn, tab === k && styles.segBtnActive]}
              onPress={() => setTab(k)}
            >
              <Text style={[styles.segText, tab === k && styles.segTextActive]}>
                {k === 'signin' ? t('Sign in') : t('Create account')}
              </Text>
            </Pressable>
          ))}
        </View>

        {tab === 'register' && (
          <>
            <Text style={styles.label}>{t('Full name')}</Text>
            <TextInput
              style={styles.input}
              placeholder="Omar Hassan"
              placeholderTextColor={colors.placeholder}
              value={name}
              onChangeText={setName}
              autoCapitalize="words"
            />
            <Text style={styles.label}>{t('Phone number')}</Text>
            <TextInput
              style={styles.input}
              placeholder="010 1234 5678"
              placeholderTextColor={colors.placeholder}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
            />
          </>
        )}

        <Text style={styles.label}>{t('Email')}</Text>
        <TextInput
          style={styles.input}
          placeholder="omar@gmail.com"
          placeholderTextColor={colors.placeholder}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
        />

        <Text style={styles.label}>{t('Password')}</Text>
        <View style={styles.passwordRow}>
          <TextInput
            style={[styles.input, styles.passwordInput]}
            placeholder="••••••••"
            placeholderTextColor={colors.placeholder}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPw}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={showPw ? t('Hide password') : t('Show password')}
            style={styles.eyeBtn}
            onPress={() => setShowPw(!showPw)}
          >
            {showPw ? (
              <EyeOff size={18} color={colors.placeholder} strokeWidth={2} />
            ) : (
              <Eye size={18} color={colors.placeholder} strokeWidth={2} />
            )}
          </Pressable>
        </View>

        {tab === 'signin' && (
          <Pressable
            style={styles.forgotRow}
            onPress={() => WebBrowser.openBrowserAsync(`${BASE}/forgot-password`)}
          >
            <Text style={styles.forgotText}>{t('Forgot password?')}</Text>
          </Pressable>
        )}

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <Pressable
          style={[styles.btnPrimary, loading && { opacity: 0.7 }]}
          onPress={tab === 'signin' ? handleSignIn : handleRegister}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.btnPrimaryText}>
              {tab === 'signin' ? t('Sign in') : t('Create account')}
            </Text>
          )}
        </Pressable>

        <View style={styles.divider}>
          <View style={styles.dividerLine} />
          <Text style={styles.dividerText}>{t('or')}</Text>
          <View style={styles.dividerLine} />
        </View>
        {appleAvailable && (
          <View style={[styles.socialRow, { marginBottom: 12 }]}>
            <Pressable
              style={[styles.socialBtn, styles.socialBtnDark]}
              onPress={handleApple}
              disabled={googleLoading || loading}
              accessibilityRole="button"
            >
              <Text style={styles.socialTextLight}>
                {'\uF8FF'} {t('Continue with Apple')}
              </Text>
            </Pressable>
          </View>
        )}
        <View style={styles.socialRow}>
          <Pressable
            style={[styles.socialBtn, styles.socialBtnLight, googleLoading && { opacity: 0.7 }]}
            onPress={handleGoogle}
            disabled={googleLoading || loading}
            accessibilityRole="button"
          >
            {googleLoading ? (
              <ActivityIndicator color={colors.ink} />
            ) : (
              <Text style={styles.socialTextDark}>G {t('Continue with Google')}</Text>
            )}
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  inner: {
    flexGrow: 1,
    paddingHorizontal: spacing.page,
    paddingTop: spacing.top,
    paddingBottom: 40,
  },
  back: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 28,
  },
  heading: {
    fontFamily: 'InstrumentSerif-Regular',
    fontSize: 34,
    color: colors.ink,
    marginBottom: 8,
  },
  sub: {
    fontFamily: 'Inter-Regular',
    fontSize: 14,
    color: colors.primary,
    marginBottom: 28,
    lineHeight: 20,
  },
  seg: {
    flexDirection: 'row',
    backgroundColor: '#efece6',
    borderRadius: radii.button,
    padding: 4,
    marginBottom: 24,
  },
  segBtn: {
    flex: 1,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segBtnActive: {
    backgroundColor: colors.surface,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  segText: { fontFamily: 'Inter-SemiBold', fontSize: 14, color: colors.muted },
  segTextActive: { color: colors.ink },
  label: {
    fontFamily: 'Inter-Medium',
    fontSize: 13,
    color: colors.ink,
    marginBottom: 6,
  },
  input: {
    height: 52,
    borderRadius: radii.input,
    borderWidth: 1.5,
    borderColor: colors.inputBorder,
    paddingHorizontal: 16,
    marginBottom: 16,
    fontFamily: 'Inter-Regular',
    fontSize: 15,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  passwordRow: { position: 'relative' },
  passwordInput: { paddingRight: 48 },
  eyeBtn: {
    position: 'absolute',
    right: 14,
    top: 14,
    padding: 2,
  },
  forgotRow: { alignItems: 'flex-end', marginTop: -8, marginBottom: 20 },
  resendRow: { alignItems: 'center', marginTop: 20 },
  forgotText: { fontFamily: 'Inter-SemiBold', fontSize: 13, color: colors.primary },
  btnPrimary: {
    height: 56,
    borderRadius: radii.button,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimaryText: { fontFamily: 'Inter-SemiBold', fontSize: 16, color: '#fff' },
  divider: { flexDirection: 'row', alignItems: 'center', marginVertical: 24, gap: 12 },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.border },
  dividerText: { fontFamily: 'Inter-Regular', fontSize: 13, color: colors.muted },
  socialRow: { flexDirection: 'row', gap: 12 },
  socialBtn: {
    flex: 1,
    height: 52,
    borderRadius: radii.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  socialBtnLight: {
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  socialBtnDark: { backgroundColor: '#111' },
  socialTextDark: { fontFamily: 'Inter-SemiBold', fontSize: 15, color: colors.ink },
  socialTextLight: { fontFamily: 'Inter-SemiBold', fontSize: 15, color: '#fff' },
  errorText: {
    fontFamily: 'Inter-Regular',
    fontSize: 13,
    color: '#dc2626',
    marginBottom: 12,
    textAlign: 'center',
  },
});
