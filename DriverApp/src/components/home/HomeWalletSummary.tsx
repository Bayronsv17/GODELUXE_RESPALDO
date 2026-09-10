import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useOrderStore } from '../../store/useOrderStore';
import { walletTotalCents } from '../../utils/walletBalance';

const amount = (cents: number) => `${cents < 0 ? '-' : ''}$${(Math.abs(cents) / 100).toFixed(2)}`;

export const HomeWalletSummary = () => {
  const { t } = useTranslation();
  const summary = useOrderStore(state => state.homeWalletSummary);
  return (
    <View style={styles.container}>
      <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
        {summary ? amount(walletTotalCents(summary)) : '—'}
      </Text>
      <Text style={styles.label}>{t('wallet.homeTotalBalance', 'Total balance')}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { width: '100%', alignItems: 'center', backgroundColor: '#FAF9F6', borderRadius: 14, borderWidth: 1, borderColor: '#E8E5DE', marginBottom: 12, padding: 12 },
  value: { fontSize: 17, fontWeight: '800', color: '#1C1B1F', letterSpacing: -0.5, maxWidth: '100%' },
  label: { fontSize: 9, fontWeight: '700', color: '#77737B', letterSpacing: 0.8, marginTop: 3, textAlign: 'center', textTransform: 'uppercase' },
});
