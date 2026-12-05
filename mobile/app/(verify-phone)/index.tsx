import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { useT } from '@/lib/i18n';
import { colors, radii, spacing } from '@/lib/tokens';

// Every buyer must have a WhatsApp-verified phone number, however they signed in
// (Google, Apple or email). The root layout shows only this screen until it is done.
export default function VerifyPhone() {
  const { t } = useT();
  const user = useAuth(s => s.user);
  const updateUser = useAuth(s => s.updateUser);
  const signOut = useAuth(s => s.signOut);

  const [phone, setPhone] = useState(user?.phone ?? '');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => setCooldown(c => (c > 0 ? c - 1 : 0)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  async function sendCode() {
    if (!phone.trim()) {
      setError(t('Please enter your phone number'));
      return;
    }
    setError('');
    setMsg('');
    setSending(true);
    try {
      const data = await api.post<{ sent: boolean; phone: string; message?: string }>(
        '/api/auth/phone/send-otp',
        { phone: phone.trim(), channel: 'whatsapp' }
      );
      if (data.phone) setPhone(data.phone);
      if (!data.sent) throw new Error(t('Could not send the code on WhatsApp. Please try again.'));
      setCodeSent(true);
      setCooldown(60);
      setMsg(t('We sent a 6-digit code to your WhatsApp.'));
    } catch (e: unknown) {
      setError((e as Error).message || t('Could not send code'));
    } finally {
      setSending(false);
    }
  }

  async function verify() {
    if (code.trim().length < 6) {
      setError(t('Please enter the 6-digit code.'));
      return;
    }
    setError('');
    setVerifying(true);
    try {
      const data = await api.post<{ phone: string }>('/api/auth/phone/verify-otp', {
        code: code.trim(),
      });
      // Flipping phoneVerified makes the root layout move on to the store.
      await updateUser({ phone: data.phone, phoneVerified: true });
    } catch (e: unknown) {
      setError((e as Error).message || t('Verification failed'));
    } finally {
      setVerifying(false);
    }
  }

  function confirmSignOut() {
    Alert.alert(t('Sign out'), t('You need a verified phone number to use Brandyy.'), [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Sign out'), style: 'destructive', onPress: () => signOut() },
    ]);
  }

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <StatusBar barStyle="dark-content" />
      <ScrollView contentContainerStyle={styles.inner} keyboardShouldPersistTaps="handled">
        <Text style={styles.heading}>{t('Verify your phone')}</Text>
        <Text style={styles.sub}>
          {t('A WhatsApp-verified phone number is required for your account and your orders.')}
        </Text>

        <Text style={styles.label}>{t('WhatsApp number')}</Text>
        <TextInput
          testID="verify-phone-input"
          style={styles.input}
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          autoComplete="tel"
          placeholder="010 1234 5678"
          placeholderTextColor={colors.placeholder}
        />

        <Pressable
          testID="verify-phone-send"
          style={[styles.btnSecondary, (sending || cooldown > 0) && { opacity: 0.6 }]}
          onPress={sendCode}
          disabled={sending || cooldown > 0}
        >
          {sending ? (
            <ActivityIndicator color={colors.ink} />
          ) : (
            <Text style={styles.btnSecondaryText}>
              {cooldown > 0
                ? `${t('Resend code')} (${cooldown}s)`
                : codeSent
                  ? t('Resend code')
                  : t('Send code on WhatsApp')}
            </Text>
          )}
        </Pressable>

        {msg ? <Text style={styles.msg}>{msg}</Text> : null}

        {codeSent ? (
          <>
            <Text style={[styles.label, { marginTop: 20 }]}>{t('6-digit code')}</Text>
            <TextInput
              testID="verify-phone-code"
              style={styles.input}
              value={code}
              onChangeText={v => setCode(v.replace(/\D/g, ''))}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={6}
              placeholder="123456"
              placeholderTextColor={colors.placeholder}
            />
            <Pressable
              testID="verify-phone-confirm"
              style={[styles.btnPrimary, verifying && { opacity: 0.7 }]}
              onPress={verify}
              disabled={verifying}
            >
              {verifying ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.btnPrimaryText}>{t('Confirm code')}</Text>
              )}
            </Pressable>
          </>
        ) : null}

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <Pressable style={styles.signOut} onPress={confirmSignOut}>
          <Text style={styles.signOutText}>{t('Sign out')}</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  inner: {
    flexGrow: 1,
    paddingHorizontal: spacing.page,
    paddingTop: spacing.top + 40,
    paddingBottom: 40,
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
  label: { fontFamily: 'Inter-Medium', fontSize: 13, color: colors.ink, marginBottom: 6 },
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
  btnPrimary: {
    height: 56,
    borderRadius: radii.button,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimaryText: { fontFamily: 'Inter-SemiBold', fontSize: 16, color: '#fff' },
  btnSecondary: {
    height: 52,
    borderRadius: radii.button,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSecondaryText: { fontFamily: 'Inter-SemiBold', fontSize: 15, color: colors.ink },
  msg: { fontFamily: 'Inter-Regular', fontSize: 13, color: colors.muted, marginTop: 12 },
  errorText: {
    fontFamily: 'Inter-Regular',
    fontSize: 13,
    color: '#dc2626',
    marginTop: 16,
    textAlign: 'center',
  },
  signOut: { alignItems: 'center', marginTop: 32, padding: 8 },
  signOutText: { fontFamily: 'Inter-SemiBold', fontSize: 14, color: colors.muted },
});
