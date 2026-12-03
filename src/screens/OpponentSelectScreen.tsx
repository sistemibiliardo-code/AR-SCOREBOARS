import React, { useEffect, useState, useMemo } from 'react';
import {
  View, Text, Pressable, StyleSheet, TextInput,
  FlatList, ActivityIndicator
} from 'react-native';
import { fetchMyClubs, fetchClubRanking } from '../services/api';

interface Props {
  onSelectOpponent: (club: any, opponent: any) => void;
  onBack: () => void;
}

export default function OpponentSelectScreen({ onSelectOpponent, onBack }: Props) {
  const [loading, setLoading] = useState(true);
  const [club, setClub] = useState<any>(null);
  const [ranking, setRanking] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);
    setError(null);

    const clubsRes = await fetchMyClubs();
    if (!clubsRes.ok || !clubsRes.data || clubsRes.data.length === 0) {
      setError('Nessun circolo trovato. Devi essere membro di un circolo per registrare partite ufficiali.');
      setLoading(false);
      return;
    }

    const firstClub = clubsRes.data[0];
    setClub(firstClub);

    const rankingRes = await fetchClubRanking(firstClub.id);
    if (rankingRes.ok && rankingRes.data) {
      setRanking(rankingRes.data.ranking || []);
    } else {
      setError('Impossibile caricare la classifica del circolo.');
    }

    setLoading(false);
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ranking;
    return ranking.filter(item =>
      (item.users?.nickname ?? '').toLowerCase().includes(q)
    );
  }, [ranking, search]);

  function handleSelect(player: any) {
    if (!club) return;
    onSelectOpponent(club, player);
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#0ea5e9" size="large" />
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{error}</Text>
        <Pressable style={styles.backBtnCentered} onPress={onBack}>
          <Text style={styles.backBtnCenteredText}>← TORNA INDIETRO</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Pressable style={styles.backBtn} onPress={onBack}>
          <Text style={styles.backText}>←</Text>
        </Pressable>
        <View style={styles.headerCenter}>
          <Text style={styles.clubName} numberOfLines={1}>{club?.name}</Text>
          {!!club?.city && <Text style={styles.clubCity}>{club.city}</Text>}
        </View>
        <View style={styles.headerSpacer} />
      </View>

      {/* Barra di ricerca */}
      <View style={styles.searchWrap}>
        <Text style={styles.searchIcon}>🔍</Text>
        <TextInput
          style={styles.searchInput}
          placeholder="Cerca giocatore..."
          placeholderTextColor="#8a8a8a"
          value={search}
          onChangeText={setSearch}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {search.length > 0 && (
          <Pressable onPress={() => setSearch('')} style={styles.clearBtn}>
            <Text style={styles.clearBtnText}>✕</Text>
          </Pressable>
        )}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={item => item.user_id}
        contentContainerStyle={styles.list}
        renderItem={({ item, index }) => (
          <Pressable style={styles.row} onPress={() => handleSelect(item)}>
            <Text style={styles.pos}>{index + 1}</Text>
            <View style={styles.playerInfo}>
              <Text style={styles.playerName}>
                {item.users?.nickname ?? 'Giocatore'}
                {(() => {
                  const cat = item.users?.category ?? item.category ?? item.users?.player_level ?? item.player_level ?? null;
                  return cat ? <Text style={styles.playerCategory}> ({cat})</Text> : null;
                })()}
              </Text>
              <Text style={styles.playerStats}>
                <Text style={styles.wlWin}>{item.wins ?? 0}W</Text>
                {'  '}
                <Text style={styles.wlLoss}>{item.losses ?? 0}L</Text>
              </Text>
            </View>
            <View style={styles.eloBox}>
              <Text style={styles.eloValue}>{item.points ?? 1000}</Text>
              <Text style={styles.eloLabel}>ELO</Text>
            </View>
            <Text style={styles.arrow}>›</Text>
          </Pressable>
        )}
        ListEmptyComponent={
          <Text style={styles.emptyText}>
            {search ? 'Nessun giocatore trovato' : 'Nessun giocatore nel circolo'}
          </Text>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0a0a0a' },
  center: { flex: 1, backgroundColor: '#0a0a0a', alignItems: 'center', justifyContent: 'center', padding: 24 },
  errorText: { color: '#ef4444', fontSize: 14, fontWeight: '700', textAlign: 'center', marginBottom: 20, lineHeight: 20 },
  backBtnCentered: { backgroundColor: 'white', borderRadius: 10, paddingHorizontal: 20, paddingVertical: 12 },
  backBtnCenteredText: { color: '#000', fontSize: 12, fontWeight: '900', letterSpacing: 2 },

  header: { flexDirection: 'row', alignItems: 'center', padding: 20, paddingTop: 34, gap: 14, borderBottomWidth: 1, borderBottomColor: '#171717' },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center' },
  backText: { color: '#000', fontSize: 20, fontWeight: '900' },
  headerCenter: { flex: 1, alignItems: 'center' },
  headerSpacer: { width: 40 },
  clubName: { color: 'white', fontSize: 19, fontWeight: '900', letterSpacing: -0.5, textAlign: 'center' },
  clubCity: { color: '#8a8a8a', fontSize: 11, fontWeight: '700', letterSpacing: 1, marginTop: 2, textTransform: 'uppercase' },

  // Ricerca
  searchWrap: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: 'white', borderRadius: 14,
    marginHorizontal: 16, marginTop: 14, paddingHorizontal: 16, paddingVertical: 12,
  },
  searchIcon: { fontSize: 15 },
  searchInput: { flex: 1, color: '#000', fontSize: 14, fontWeight: '700' },
  clearBtn: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#e5e5e5', alignItems: 'center', justifyContent: 'center' },
  clearBtnText: { color: '#000', fontSize: 12, fontWeight: '900' },

  list: { padding: 16, gap: 10 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    backgroundColor: 'white', borderRadius: 14, padding: 16,
  },
  pos: { color: '#a3a3a3', fontSize: 14, fontWeight: '900', width: 20, textAlign: 'center' },
  playerInfo: { flex: 1 },
  playerName: { color: '#000', fontSize: 16, fontWeight: '900' },
  playerCategory: { color: '#8a8a8a', fontSize: 13, fontWeight: '700' },
  playerStats: { fontSize: 11, fontWeight: '800', marginTop: 2 },
  wlWin: { color: '#16a34a' },
  wlLoss: { color: '#dc2626' },
  eloBox: { alignItems: 'center', backgroundColor: '#f2f2f2', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 6 },
  eloValue: { color: '#0369a1', fontSize: 16, fontWeight: '900' },
  eloLabel: { color: '#8a8a8a', fontSize: 8, fontWeight: '700', letterSpacing: 1 },
  arrow: { color: '#a3a3a3', fontSize: 24, fontWeight: '900' },
  emptyText: { color: '#525252', textAlign: 'center', marginTop: 40, fontSize: 13 },
});
