import React, { useEffect, useState } from 'react';
import {
  View, Text, Pressable, StyleSheet,
  FlatList, ActivityIndicator, Alert
} from 'react-native';
import { fetchBilliards } from '../services/api';
import { saveBilliards, getBilliards } from '../db/sessionRepository';
import { isOnline } from '../services/syncService';

interface Props {
  onSelectBilliard: (billiard: any) => void;
  onLogout: () => void;
}

export default function BilliardsScreen({ onSelectBilliard, onLogout }: Props) {
  const [billiards, setBilliards] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [online, setOnline] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    loadBilliards();
    checkOnline();
  }, []);

  async function checkOnline() {
    setOnline(await isOnline());
  }

  async function loadBilliards() {
    setLoading(true);
    const online = await isOnline();
    setOnline(online);

    if (online) {
      const res = await fetchBilliards();
      if (res.ok && res.data) {
        saveBilliards(res.data);
        setBilliards(res.data);
      } else {
        // fallback locale
        setBilliards(getBilliards());
        Alert.alert('Attenzione', 'Impossibile aggiornare i biliardi. Mostro dati in cache.');
      }
    } else {
      setBilliards(getBilliards());
    }
    setLoading(false);
  }

  async function handleRefresh() {
    setRefreshing(true);
    await loadBilliards();
    setRefreshing(false);
  }

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>BILIARDI</Text>
          <Text style={styles.subtitle}>Seleziona un tavolo</Text>
        </View>
        <View style={styles.headerRight}>
          <View style={[styles.badge, online ? styles.online : styles.offline]}>
            <Text style={styles.badgeText}>{online ? 'ONLINE' : 'OFFLINE'}</Text>
          </View>
          <Pressable style={styles.refreshBtn} onPress={handleRefresh}>
            <Text style={styles.refreshText}>↻</Text>
          </Pressable>
          <Pressable style={styles.logoutBtn} onPress={onLogout}>
            <Text style={styles.logoutText}>ESCI</Text>
          </Pressable>
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color="#0ea5e9" size="large" />
        </View>
      ) : billiards.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.emptyText}>Nessun biliardo trovato</Text>
          <Pressable style={styles.retryBtn} onPress={loadBilliards}>
            <Text style={styles.retryText}>RIPROVA</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={billiards}
          keyExtractor={item => item.id}
          numColumns={2}
          contentContainerStyle={styles.grid}
          columnWrapperStyle={styles.row}
          renderItem={({ item }) => (
            <Pressable
              style={styles.card}
              onPress={() => onSelectBilliard(item)}
            >
              <Text style={styles.cardName}>{item.name}</Text>
              <Text style={styles.cardCode}>{item.code}</Text>
              <View style={styles.cardButton}>
                <Text style={styles.cardButtonText}>GESTISCI →</Text>
              </View>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0a0a0a', padding: 20 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  title: {
    color: 'white',
    fontSize: 32,
    fontWeight: '900',
    letterSpacing: -2,
  },
  subtitle: {
    color: '#525252',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 4,
    textTransform: 'uppercase',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  badge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  online: { backgroundColor: '#16a34a' },
  offline: { backgroundColor: '#dc2626' },
  badgeText: {
    color: 'white',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 1,
  },
  refreshBtn: {
    width: 40,
    height: 40,
    backgroundColor: '#171717',
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#262626',
  },
  refreshText: { color: '#737373', fontSize: 20 },
  logoutBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#171717',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#262626',
  },
  logoutText: {
    color: '#737373',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 2,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  emptyText: {
    color: '#525252',
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 16,
  },
  retryBtn: {
    backgroundColor: '#0ea5e9',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 10,
  },
  retryText: { color: '#000', fontWeight: '900', fontSize: 13, letterSpacing: 2 },
  grid: { paddingBottom: 20 },
  row: { gap: 12, marginBottom: 12 },
  card: {
    flex: 1,
    backgroundColor: '#111111',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#262626',
    padding: 20,
    minHeight: 140,
    justifyContent: 'space-between',
  },
  cardName: {
    color: 'white',
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: -1,
  },
  cardCode: {
    color: '#0ea5e9',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 3,
    marginTop: 4,
  },
  cardButton: {
    backgroundColor: '#0ea5e9',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: 16,
  },
  cardButtonText: {
    color: '#000',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 2,
  },
});