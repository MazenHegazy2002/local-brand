// Affiliate home — the only screen an AFFILIATE account sees.
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  Share,
  Alert,
  Platform,
  ActivityIndicator,
  Modal,
  TextInput,
  KeyboardAvoidingView,
} from 'react-native';
import { useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/store/auth';
import { api, fmtEGP } from '@/lib/api';
import { colors, radii, spacing } from '@/lib/tokens';
import { useT, statusKey, LANGS, LANG_NAMES } from '@/lib/i18n';
import { confirmDeleteAccount } from '@/lib/delete-account';

const TIER_COLORS: Record<string, string> = {
  GOLD: '#f59e0b',
  SILVER: '#94a3b8',
  PLATINUM: '#7c3aed',
  STARTER: '#b45309',
};

type Dashboard = {
  affiliate: {
    referralLink: string;
    status: string;
    tier: string;
    tierName: string;
    commissionPct: number;
    discountPct: number;
    totalEarnedEgp: number;
    pendingEarningsEgp: number;
    confirmedEgp?: number;
    totalConversions: number;
  };
  nextTier: { name: string; minConversions: number; commissionPct: number | string } | null;
  recentCommissions: {
    id: string;
    orderTotalEgp: number;
    commissionPct: number;
    commissionEgp: number;
    status: string;
    usedByName?: string;
    usedByRole?: string;
  }[];
};

const egp = (n: number) => fmtEGP(Math.round(n * 100) / 100);

// react-native-web's Alert ignores buttons, so use the browser dialogs there.
const notify = (msg: string) =>
  Platform.OS === 'web' ? window.alert(msg) : Alert.alert('Brandyy', msg);

export default function Affiliate() {
  const signOut = useAuth(s => s.signOut);
  const setLang = useAuth(s => s.setLang);
  const { t, lang } = useT();
  const qc = useQueryClient();
  const [copied, setCopied] = useState(false);
  const { data, isLoading, error } = useQuery({
    queryKey: ['affiliate-dashboard'],
    queryFn: () => api.get<Dashboard>('/api/affiliate/dashboard'),
  });
  // The server needs where to send the money; ask for it when the button is tapped.
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [method, setMethod] = useState<(typeof PAYOUT_METHODS)[number]['id']>('VODAFONE_CASH');
  const [details, setDetails] = useState('');
  const payout = useMutation({
    mutationFn: () =>
      api.post<{ amountEgp: number }>('/api/affiliate/payout', {
        method,
        payoutDetails: details.trim(),
      }),
    onSuccess: r => {
      setPayoutOpen(false);
      notify(t('Payout of {amount} requested.', { amount: egp(r.amountEgp) }));
      qc.invalidateQueries({ queryKey: ['affiliate-dashboard'] });
    },
    onError: e => notify((e as Error).message || t('Could not request a payout.')),
  });

  function confirmSignOut() {
    if (Platform.OS === 'web') {
      if (window.confirm(t('Sign out?'))) signOut();
      return;
    }
    Alert.alert(t('Sign out'), t('Are you sure?'), [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Sign out'), style: 'destructive', onPress: () => signOut() },
    ]);
  }

  const header = (
    <View style={styles.header}>
      <Text style={styles.title}>{t('Earn with Brandyy')}</Text>
      <Pressable
        onPress={() => setLang(LANGS[(LANGS.indexOf(lang) + 1) % LANGS.length])}
        hitSlop={8}
      >
        <Text style={styles.signOut}>{LANG_NAMES[lang]}</Text>
      </Pressable>
      <Pressable onPress={confirmSignOut} accessibilityRole="button" hitSlop={8}>
        <Text style={styles.signOut}>{t('Sign out')}</Text>
      </Pressable>
    </View>
  );

  const deleteAccount = (
    <Pressable
      style={styles.deleteBtn}
      onPress={() => confirmDeleteAccount(t, signOut)}
      accessibilityRole="button"
    >
      <Text style={styles.deleteText}>{t('Delete account')}</Text>
    </Pressable>
  );

  if (!data)
    return (
      <View style={styles.root}>
        {header}
        {isLoading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
        ) : (
          <Text style={styles.empty}>
            {error ? t('Could not load your affiliate account.') : t('No affiliate account found.')}
          </Text>
        )}
        {!isLoading && deleteAccount}
      </View>
    );

  // Applications wait for manual admin approval; no code or link until then.
  if (data.affiliate.status !== 'ACTIVE') {
    const rejected = ['REJECTED', 'BANNED'].includes(data.affiliate.status);
    return (
      <View style={styles.root}>
        {header}
        <Text style={styles.empty}>
          {rejected
            ? t('Your affiliate application was not approved.')
            : data.affiliate.status === 'PAUSED'
              ? t('Your affiliate account is paused. Please contact support.')
              : t(
                  'Your application is under review. We will email you once it is approved and your promo code will appear here.'
                )}
        </Text>
        {deleteAccount}
      </View>
    );
  }

  const a = data.affiliate;
  const next = data.nextTier;
  const confirmed = a.confirmedEgp ?? 0;
  const link = a.referralLink.replace(/^https?:\/\//, '');
  const slash = link.lastIndexOf('/') + 1;
  const progress = next ? Math.min(100, (a.totalConversions / next.minConversions) * 100) : 100;

  const stats = [
    { label: t('Pending'), value: egp(a.pendingEarningsEgp) },
    { label: t('Confirmed'), value: egp(confirmed) },
    { label: t('Total earned'), value: egp(a.totalEarnedEgp) },
    { label: t('Conversions'), value: String(a.totalConversions) },
  ];

  const share = (message: string) => Share.share({ message });
  const copy = (text: string) =>
    Clipboard.setStringAsync(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });

  return (
    <View style={styles.root}>
      {header}

      <ScrollView contentContainerStyle={styles.inner}>
        {/* Tier card */}
        <View style={[styles.tierCard, { backgroundColor: TIER_COLORS[a.tier] ?? colors.accent }]}>
          <View style={styles.tierTop}>
            <View>
              <Text style={styles.tierLabel}>{t('YOUR TIER')}</Text>
              <Text style={styles.tierName}>{a.tierName}</Text>
            </View>
            <Text style={styles.tierRate}>{a.commissionPct}%</Text>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${progress}%` }]} />
          </View>
          <Text style={styles.tierHint}>
            {next
              ? t('{done}/{need} conversions to {tier} ({pct}%)', {
                  done: a.totalConversions,
                  need: next.minConversions,
                  tier: next.name,
                  pct: Number(next.commissionPct),
                })
              : t('Top tier reached')}
          </Text>
        </View>

        {/* Stats grid */}
        <View style={styles.statsGrid}>
          {stats.map(({ label, value }) => (
            <View key={label} style={styles.statCard}>
              <Text style={styles.statValue}>{value}</Text>
              <Text style={styles.statLabel}>{label}</Text>
            </View>
          ))}
        </View>

        {/* Referral link */}
        <View style={styles.linkCard}>
          <Text style={styles.linkCardTitle}>{t('Your referral link')}</Text>
          <View style={styles.linkRow}>
            <Text style={styles.linkText} numberOfLines={1}>
              {link.slice(0, slash)}
              <Text style={styles.linkCode}>{link.slice(slash)}</Text>
            </Text>
            <Pressable style={styles.copyBtn} onPress={() => copy(a.referralLink)}>
              <Text style={styles.copyBtnText}>{copied ? t('Copied') : t('Copy')}</Text>
            </Pressable>
          </View>
          <Text style={styles.linkHint}>
            {t('Friends get {pct}% off. You earn once their order is delivered.', {
              pct: a.discountPct,
            })}
          </Text>

          {/* Share buttons */}
          <View style={styles.shareRow}>
            {[
              { label: 'WhatsApp', bg: '#25d366' },
              { label: 'Instagram', bg: '#e1306c' },
              { label: 'TikTok', bg: '#111' },
            ].map(({ label, bg }) => (
              <Pressable
                key={label}
                style={[styles.shareBtn, { backgroundColor: bg }]}
                onPress={() =>
                  share(t('Shop on Brandyy with my link: {link}', { link: a.referralLink }))
                }
              >
                <Text style={styles.shareBtnText}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Payout */}
        <Pressable
          style={[styles.payoutBtn, (confirmed <= 0 || payout.isPending) && { opacity: 0.5 }]}
          disabled={confirmed <= 0 || payout.isPending}
          onPress={() => setPayoutOpen(true)}
        >
          <Text style={styles.payoutBtnText}>
            {t('Request payout · {amount}', { amount: egp(confirmed) })}
          </Text>
        </Pressable>

        <Modal
          visible={payoutOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setPayoutOpen(false)}
        >
          <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
            <Pressable style={styles.backdrop} onPress={() => setPayoutOpen(false)} />
            <View style={styles.sheet}>
              <Text style={styles.sheetTitle}>{t('Where should we send it?')}</Text>
              <View style={styles.methodRow}>
                {PAYOUT_METHODS.map(m => (
                  <Pressable
                    key={m.id}
                    onPress={() => setMethod(m.id)}
                    style={[styles.methodChip, method === m.id && styles.methodChipOn]}
                  >
                    <Text style={[styles.methodText, method === m.id && styles.methodTextOn]}>
                      {t(m.label)}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <TextInput
                style={styles.input}
                value={details}
                onChangeText={setDetails}
                placeholder={t(
                  method === 'BANK_TRANSFER'
                    ? 'Bank, account name and IBAN'
                    : method === 'INSTAPAY'
                      ? 'InstaPay address or number'
                      : 'Wallet number'
                )}
                placeholderTextColor={colors.placeholder}
                keyboardType={
                  method === 'BANK_TRANSFER' || method === 'INSTAPAY' ? 'default' : 'phone-pad'
                }
              />
              <Pressable
                style={[
                  styles.payoutBtn,
                  (details.trim().length < 5 || payout.isPending) && { opacity: 0.5 },
                ]}
                disabled={details.trim().length < 5 || payout.isPending}
                onPress={() => payout.mutate()}
              >
                {payout.isPending ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.payoutBtnText}>
                    {t('Request payout · {amount}', { amount: egp(confirmed) })}
                  </Text>
                )}
              </Pressable>
            </View>
          </KeyboardAvoidingView>
        </Modal>

        {/* Who used the code — sits under the original design */}
        <View style={styles.secHead}>
          <Text style={styles.secTitle}>{t('Who used your code')}</Text>
          <Text style={styles.statLabel}>{t('Last 10 orders')}</Text>
        </View>
        <View style={styles.usageCard}>
          {data.recentCommissions.length === 0 && (
            <Text style={[styles.statLabel, { paddingVertical: 16 }]}>
              {t('No one has used your code yet.')}
            </Text>
          )}
          {data.recentCommissions.map((c, i) => {
            const seller = c.usedByRole === 'SELLER';
            const done = c.status === 'CONFIRMED' || c.status === 'PAID';
            return (
              <View key={c.id} style={[styles.usageRow, i > 0 && styles.usageDivider]}>
                <View style={{ flex: 1 }}>
                  <View style={styles.usageNameRow}>
                    <Text style={styles.usageName}>{c.usedByName ?? t('Guest')}</Text>
                    <Text style={[styles.chip, seller ? styles.chipSeller : styles.chipBuyer]}>
                      {seller ? t('SELLER') : t('BUYER')}
                    </Text>
                  </View>
                  <Text style={styles.statLabel}>
                    {t('Order {amount} · {pct}%', {
                      amount: egp(c.orderTotalEgp),
                      pct: c.commissionPct,
                    })}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.usageAmount}>+{egp(c.commissionEgp)}</Text>
                  <Text style={[styles.usageStatus, { color: done ? '#15803d' : '#b45309' }]}>
                    {t(statusKey(c.status))}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>

        {deleteAccount}
      </ScrollView>
    </View>
  );
}

const PAYOUT_METHODS = [
  { id: 'VODAFONE_CASH', label: 'Vodafone Cash' },
  { id: 'INSTAPAY', label: 'InstaPay' },
  { id: 'ORANGE_MONEY', label: 'Orange Money' },
  { id: 'ETISALAT_CASH', label: 'Etisalat Cash' },
  { id: 'BANK_TRANSFER', label: 'Bank transfer' },
] as const;

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(14,22,51,0.4)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
    padding: spacing.page,
    paddingBottom: 32,
    gap: 12,
  },
  sheetTitle: { fontFamily: 'Outfit-Bold', fontSize: 20, color: colors.ink },
  methodRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  methodChip: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: radii.button,
    borderWidth: 1,
    borderColor: colors.border,
  },
  methodChipOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  methodText: { fontFamily: 'Inter-Medium', fontSize: 13, color: colors.ink },
  methodTextOn: { color: '#fff' },
  input: {
    height: 50,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    borderRadius: radii.input,
    paddingHorizontal: 14,
    fontFamily: 'Inter-Regular',
    fontSize: 15,
    color: colors.ink,
  },
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.top,
    paddingHorizontal: spacing.page,
    paddingBottom: 16,
  },
  title: { fontFamily: 'Outfit-Bold', fontSize: 22, color: colors.ink },
  signOut: { fontFamily: 'Inter-SemiBold', fontSize: 13, color: colors.muted },
  deleteBtn: { alignSelf: 'center', marginTop: 28, padding: 12 },
  deleteText: { fontFamily: 'Inter-SemiBold', fontSize: 13.5, color: colors.danger },
  empty: { fontFamily: 'Inter-Regular', fontSize: 14, color: colors.muted, padding: spacing.page },
  inner: { paddingHorizontal: spacing.page, paddingBottom: 40 },
  tierCard: {
    borderRadius: radii.cardLg,
    padding: 20,
    marginBottom: 16,
  },
  tierTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  tierLabel: {
    fontFamily: 'Inter-Bold',
    fontSize: 10,
    color: 'rgba(255,255,255,.8)',
    letterSpacing: 1.5,
    marginBottom: 4,
  },
  tierName: { fontFamily: 'Outfit-ExtraBold', fontSize: 28, color: '#fff' },
  tierRate: { fontFamily: 'Outfit-ExtraBold', fontSize: 32, color: '#fff' },
  progressTrack: {
    height: 6,
    backgroundColor: 'rgba(255,255,255,.3)',
    borderRadius: 3,
    marginBottom: 8,
  },
  progressFill: { height: 6, backgroundColor: '#fff', borderRadius: 3 },
  tierHint: { fontFamily: 'Inter-Regular', fontSize: 12, color: 'rgba(255,255,255,.8)' },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 16 },
  statCard: {
    width: '47%',
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statValue: { fontFamily: 'Outfit-Bold', fontSize: 20, color: colors.ink, marginBottom: 2 },
  statLabel: { fontFamily: 'Inter-Regular', fontSize: 12, color: colors.muted },
  linkCard: {
    backgroundColor: colors.ink,
    borderRadius: radii.cardLg,
    padding: 20,
    marginBottom: 16,
  },
  linkCardTitle: {
    fontFamily: 'Inter-SemiBold',
    fontSize: 13,
    color: 'rgba(255,255,255,.6)',
    marginBottom: 12,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: radii.sm,
    paddingLeft: 14,
    marginBottom: 12,
    overflow: 'hidden',
  },
  linkText: { flex: 1, fontFamily: 'Inter-Regular', fontSize: 14, color: 'rgba(255,255,255,.8)' },
  linkCode: { fontFamily: 'Inter-Bold', color: colors.accent },
  copyBtn: {
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  copyBtnText: { fontFamily: 'Inter-SemiBold', fontSize: 13, color: colors.ink },
  linkHint: {
    fontFamily: 'Inter-Regular',
    fontSize: 12,
    color: 'rgba(255,255,255,.5)',
    marginBottom: 16,
    lineHeight: 17,
  },
  shareRow: { flexDirection: 'row', gap: 10 },
  shareBtn: {
    flex: 1,
    height: 40,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shareBtnText: { fontFamily: 'Inter-SemiBold', fontSize: 13, color: '#fff' },
  secHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: 10,
  },
  secTitle: { fontFamily: 'Outfit-Bold', fontSize: 17, color: colors.ink },
  usageCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    marginBottom: 16,
  },
  usageRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  usageDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  usageNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 3 },
  usageName: { fontFamily: 'Inter-SemiBold', fontSize: 14, color: colors.ink },
  chip: {
    fontFamily: 'Inter-Bold',
    fontSize: 10,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  chipBuyer: { backgroundColor: '#e0e7ff', color: colors.primary },
  chipSeller: { backgroundColor: '#fef3c7', color: colors.accentText },
  usageAmount: { fontFamily: 'Outfit-Bold', fontSize: 15, color: colors.ink },
  usageStatus: { fontFamily: 'Inter-SemiBold', fontSize: 11 },
  payoutBtn: {
    height: 56,
    borderRadius: radii.button,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  payoutBtnText: { fontFamily: 'Inter-SemiBold', fontSize: 15, color: colors.ink },
});
