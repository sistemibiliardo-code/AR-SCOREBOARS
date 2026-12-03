import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  View, Text, Pressable, StyleSheet, TextInput, Image,
  FlatList, ActivityIndicator, RefreshControl, useWindowDimensions
} from 'react-native';
import { fetchMyClubs, fetchClubRanking, fetchClubMatches } from '../services/api';
import { getConfigValue } from '../services/deviceService';

type Tab = 'ranking' | 'matches';
interface Props { onBack: () => void; }

export default function ClubHistoryScreen({ onBack }: Props) {
  const { width } = useWindowDimensions();
  const matchNumCols = 2;
  const k = Math.max(0.7, Math.min(1.5, width / 1150));   // scala dei mockup (disegnati a ~1150 dp)
  const styles = useMemo(() => makeStyles(k), [k]);

  const rankListRef = useRef<any>(null);
  const matchListRef = useRef<any>(null);
  const rankScrollOffset = useRef(0);
  const matchScrollOffset = useRef(0);
  const scrollInterval = useRef<ReturnType<typeof setInterval> | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>('ranking');
  const [club, setClub] = useState<any>(null);
  const [ranking, setRanking] = useState<any[]>([]);
  const [matches, setMatches] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const myUsername = getConfigValue('username');
  const myNickname = getConfigValue('nickname');

  useEffect(() => { loadAll(); }, []);

  async function loadAll() {
    setError(null);
    const clubsRes = await fetchMyClubs();
    if (!clubsRes.ok || !clubsRes.data || clubsRes.data.length === 0) {
      setError('Nessun circolo trovato.');
      setLoading(false); setRefreshing(false); return;
    }
    const firstClub = clubsRes.data[0];
    setClub(firstClub);
    const [rankingRes, matchesRes] = await Promise.all([
      fetchClubRanking(firstClub.id),
      fetchClubMatches(firstClub.id),
    ]);
    if (rankingRes.ok && rankingRes.data) setRanking(rankingRes.data.ranking || []);
    if (matchesRes.ok && matchesRes.data) setMatches(matchesRes.data.matches || []);
    setLoading(false); setRefreshing(false);
  }

  async function handleRefresh() { setRefreshing(true); await loadAll(); }

  function formatDate(iso: string) {
    if (!iso) return '';
    const d = new Date(iso);
    return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`;
  }

  const filteredRanking = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ranking;
    return ranking.filter(item => (item.users?.nickname ?? '').toLowerCase().includes(q));
  }, [ranking, search]);

  const filteredMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return matches;
    return matches.filter(item => {
      const p1 = (item.player1?.nickname ?? item.player1_name ?? '').toLowerCase();
      const p2 = (item.player2?.nickname ?? item.player2_name ?? '').toLowerCase();
      return p1.includes(q) || p2.includes(q);
    });
  }, [matches, search]);

  function switchTab(t: Tab) { setTab(t); setSearch(''); }

  if (loading) {
    return <View style={styles.center}><ActivityIndicator color="#d9a404" size="large" /></View>;
  }

  return (
    <View style={styles.container}>

      {/* HEADER BAR */}
      <View style={styles.header}>
        <Pressable style={styles.backBtn} onPress={onBack}>
          <Text style={styles.backLabel}>‹ INDIETRO</Text>
        </Pressable>
        <View style={styles.headerCenter}>
          <Text style={styles.clubName} numberOfLines={1}>{club?.name ?? 'CIRCOLO'}</Text>
          {!!club?.city && <Text style={styles.clubCity}>{club.city.toUpperCase()}</Text>}
        </View>
        <View style={styles.headerSpacer} />
      </View>

      {/* MAIN PANEL */}
      <View style={styles.megaContainer}>

        {/* TAB SWITCHER */}
        <View style={styles.tabRow}>
          <Pressable
            style={[styles.tab, tab === 'ranking' ? styles.tabActive : styles.tabInactive]}
            onPress={() => switchTab('ranking')}
          >
            <Text style={[styles.tabText, tab === 'ranking' ? styles.tabTextActive : styles.tabTextInactive]}>
              CLASSIFICA ELO
            </Text>
          </Pressable>
          <Pressable
            style={[styles.tab, tab === 'matches' ? styles.tabActive : styles.tabInactive]}
            onPress={() => switchTab('matches')}
          >
            <Text style={[styles.tabText, tab === 'matches' ? styles.tabTextActive : styles.tabTextInactive]}>
              PARTITE UFFICIALI
            </Text>
          </Pressable>
        </View>

        {/* SEARCH BAR */}
        <View style={styles.searchWrap}>
          <TextInput
            style={styles.searchInput}
            placeholder="Cerca giocatore…"
            placeholderTextColor="rgba(255,255,255,0.85)"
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

        {/* CONTENT */}
        {error ? (
          <View style={styles.centerInner}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : tab === 'ranking' ? (
          <View style={styles.listRow}>
            <FlatList
              ref={rankListRef}
              key="ranking-list"
              data={filteredRanking}
              keyExtractor={item => item.user_id}
              style={styles.listFlex}
              contentContainerStyle={styles.listPad}
              showsVerticalScrollIndicator={false}
              onScroll={e => { rankScrollOffset.current = e.nativeEvent.contentOffset.y; }}
              scrollEventThrottle={16}
              refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor="#d9a404" />}
              renderItem={({ item, index }) => {
                const isTop1 = index === 0;
                const isTop2 = index === 1;
                const isTop3 = index === 2;
                const isPodium = isTop1 || isTop2 || isTop3;

                return (
                  <View style={styles.rankRow}>
                    <View style={[styles.rankPos, isPodium && styles.rankPosPodium]}>
                      <Text style={[styles.rankPosNum, isPodium && styles.rankPosNumPodium]}>{index + 1}</Text>
                    </View>

                    <View style={styles.rankInfo}>
                      <Text style={styles.rankName} numberOfLines={1}>
                        {(item.users?.nickname ?? 'Giocatore').toUpperCase()}
                      </Text>
                      <View style={styles.rankSubRow}>
                        {!!item.users?.category && (
                          <Text style={styles.rankCategory}>({item.users.category.toUpperCase()})</Text>
                        )}
                        {item.win_streak > 0 && (
                          <View style={styles.streakBadge}>
                            <Text style={styles.streakText}>{item.win_streak} W</Text>
                          </View>
                        )}
                      </View>
                    </View>

                    <View style={styles.rankStat}>
                      <Text style={styles.rankStatNum}>{item.wins ?? 0}</Text>
                      <Text style={styles.rankStatLbl}>VITTORIE</Text>
                    </View>
                    <View style={styles.rankStat}>
                      <Text style={styles.rankStatNum}>{item.losses ?? 0}</Text>
                      <Text style={styles.rankStatLbl}>SCONFITTE</Text>
                    </View>
                    <View style={[styles.rankStat, styles.rankStatElo]}>
                      <Text style={styles.rankStatNum}>{item.points ?? 1000}</Text>
                      <Text style={styles.rankStatLbl}>PUNTI ELO</Text>
                    </View>
                  </View>
                );
              }}
              ListEmptyComponent={<Text style={styles.emptyText}>Nessun giocatore in classifica</Text>}
            />
            {/* Scroll Control */}
            <View style={styles.scrollBar}>
              <Pressable
                style={styles.scrollBtn}
                onPressIn={() => { scrollInterval.current = setInterval(() => { rankScrollOffset.current = Math.max(0, rankScrollOffset.current - 50); rankListRef.current?.scrollToOffset({ offset: rankScrollOffset.current, animated: false }); }, 60); }}
                onPressOut={() => { if (scrollInterval.current) { clearInterval(scrollInterval.current); scrollInterval.current = null; } }}
              >
                <Text style={styles.scrollBtnTxt}>▲</Text>
              </Pressable>
              <View style={styles.scrollTrack} />
              <Pressable
                style={styles.scrollBtn}
                onPressIn={() => { scrollInterval.current = setInterval(() => { rankScrollOffset.current += 50; rankListRef.current?.scrollToOffset({ offset: rankScrollOffset.current, animated: false }); }, 60); }}
                onPressOut={() => { if (scrollInterval.current) { clearInterval(scrollInterval.current); scrollInterval.current = null; } }}
              >
                <Text style={styles.scrollBtnTxt}>▼</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={styles.listRow}>
            <FlatList
              ref={matchListRef}
              key={`matches-grid-${matchNumCols}`}
              data={filteredMatches}
              keyExtractor={(item, i) => item.id ?? String(i)}
              numColumns={matchNumCols}
              style={styles.listFlex}
              contentContainerStyle={styles.listPad}
              columnWrapperStyle={{ gap: 12 }}
              showsVerticalScrollIndicator={false}
              onScroll={e => { matchScrollOffset.current = e.nativeEvent.contentOffset.y; }}
              scrollEventThrottle={16}
              refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor="#d9a404" />}
              renderItem={({ item }) => {
                const p1Name = item.player1?.nickname ?? item.player1_name ?? 'Giocatore 1';
                const p2Name = item.player2?.nickname ?? item.player2_name ?? 'Giocatore 2';
                const p1Score = item.player1_score ?? 0;
                const p2Score = item.player2_score ?? 0;
                const p1Wins = p1Score > p2Score;
                const p2Wins = p2Score > p1Score;
                const pending = item.status === 'pending';

                const big = String(p1Score).length >= 3 || String(p2Score).length >= 3;
                const player = (name: string, cat: string | undefined, wins: boolean, delta: number) => (
                  <View style={styles.playerColumn}>
                    <Text style={[styles.playerName, wins && styles.playerNameWin]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>{name.toUpperCase()}</Text>
                    <Text style={styles.nameCategory}>{cat ? `(${cat.toUpperCase()})` : ' '}</Text>
                    <View style={[styles.eloChip, delta >= 0 ? styles.eloChipPos : styles.eloChipNeg, pending && { opacity: 0 }]}>
                      <Text style={styles.eloChipTxt} numberOfLines={1}>{delta >= 0 ? '+' : '−'}{Math.abs(delta)} ELO</Text>
                    </View>
                    <Text style={[styles.winnerLabel, !wins && { opacity: 0 }]} numberOfLines={1}>VINCITORE</Text>
                  </View>
                );

                return (
                  <View style={styles.matchCard}>
                    <View style={styles.matchTop}>
                      <Text style={styles.matchDate}>{formatDate(item.created_at)}</Text>
                      <Text style={[styles.matchStatus, pending && styles.matchStatusPending]}>
                        {pending ? 'IN ATTESA' : 'CONCLUSA'}
                      </Text>
                    </View>
                    <View style={styles.matchBody}>
                      {player(p1Name, item.player1?.category, p1Wins, item.points_delta_p1 ?? 0)}
                      <View style={styles.scoreBoardCenter}>
                        <Text style={[styles.scoreNum, big && styles.scoreNumBig]} numberOfLines={1}>{p1Score}</Text>
                        <Text style={styles.scoreDash}>-</Text>
                        <Text style={[styles.scoreNum, big && styles.scoreNumBig]} numberOfLines={1}>{p2Score}</Text>
                      </View>
                      {player(p2Name, item.player2?.category, p2Wins, item.points_delta_p2 ?? 0)}
                    </View>
                  </View>
                );
              }}
              ListEmptyComponent={<Text style={styles.emptyText}>Nessuna partita ufficiale registrata</Text>}
            />
            {/* Scroll Controller */}
            <View style={styles.scrollBar}>
              <Pressable
                style={styles.scrollBtn}
                onPressIn={() => { scrollInterval.current = setInterval(() => { matchScrollOffset.current = Math.max(0, matchScrollOffset.current - 50); matchListRef.current?.scrollToOffset({ offset: matchScrollOffset.current, animated: false }); }, 60); }}
                onPressOut={() => { if (scrollInterval.current) { clearInterval(scrollInterval.current); scrollInterval.current = null; } }}
              >
                <Text style={styles.scrollBtnTxt}>▲</Text>
              </Pressable>
              <View style={styles.scrollTrack} />
              <Pressable
                style={styles.scrollBtn}
                onPressIn={() => { scrollInterval.current = setInterval(() => { matchScrollOffset.current += 50; matchListRef.current?.scrollToOffset({ offset: matchScrollOffset.current, animated: false }); }, 60); }}
                onPressOut={() => { if (scrollInterval.current) { clearInterval(scrollInterval.current); scrollInterval.current = null; } }}
              >
                <Text style={styles.scrollBtnTxt}>▼</Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>
    </View>
  );
}

// Palette dei mockup: sfondo #1c2623, card #253c34, verde #2d736c, oro #d9a404, rosso #950e0e
const C = { bg: '#1c2623', card: '#253c34', line: '#36554d', teal: '#2d736c', gold: '#d9a404', red: '#950e0e', green: '#1f7a46' };

function makeStyles(k: number) {
  const f = (n: number) => Math.round(n * k);
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: C.bg },
    center: { flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
    centerInner: { alignItems: 'center', paddingVertical: 40 },
    errorText: { color: '#ef4444', fontSize: f(17), fontWeight: '700' },

    // Header
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: f(14), paddingTop: f(12), paddingBottom: f(8), gap: 12 },
    backBtn: { width: f(130), paddingVertical: f(6) },
    backLabel: { color: 'white', fontSize: f(17), fontWeight: '900', letterSpacing: 0.5 },
    headerCenter: { flex: 1, alignItems: 'center' },
    headerSpacer: { width: f(130) },
    clubName: { color: 'white', fontSize: f(30), fontWeight: '900', textAlign: 'center' },
    clubCity: { color: 'white', fontSize: f(15), fontWeight: '600', letterSpacing: 3, marginTop: 0 },

    // Pannello principale (senza riquadro: le card stanno direttamente sullo sfondo)
    megaContainer: { flex: 1, marginHorizontal: f(14), marginBottom: f(12), paddingTop: f(4), gap: f(14) },

    // Tab
    tabRow: { flexDirection: 'row', gap: f(10) },
    tab: { flex: 1, paddingVertical: f(10), paddingHorizontal: 12, borderRadius: f(8), alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
    tabActive: { backgroundColor: C.teal, borderColor: C.teal },
    tabInactive: { backgroundColor: 'transparent', borderColor: C.line },
    tabText: { fontSize: f(24), fontWeight: '900', letterSpacing: 0.5, color: '#ffffff' },
    tabTextActive: { color: '#ffffff' },
    tabTextInactive: { color: '#ffffff' },

    // Ricerca
    searchWrap: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: f(8), borderWidth: 1, borderColor: C.line, paddingHorizontal: f(12), paddingVertical: f(8) },
    searchInput: { flex: 1, color: 'white', fontSize: f(17), fontWeight: '500', paddingVertical: 2 },
    clearBtn: { width: f(26), height: f(26), borderRadius: f(13), backgroundColor: C.line, alignItems: 'center', justifyContent: 'center' },
    clearBtnText: { color: 'white', fontSize: f(14), fontWeight: '900' },

    // Liste
    listRow: { flex: 1, flexDirection: 'row', gap: 10 },
    listFlex: { flex: 1 },
    listPad: { paddingVertical: 2, paddingBottom: 20, gap: f(10) },
    emptyText: { color: 'rgba(255,255,255,0.8)', textAlign: 'center', marginTop: 40, fontSize: f(18), fontWeight: '700' },

    scrollBar: { width: f(44), flexDirection: 'column', gap: 6 },
    scrollBtn: { width: f(44), height: f(44), borderRadius: f(10), backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center' },
    scrollBtnTxt: { color: 'white', fontSize: f(22), fontWeight: '900' },
    scrollTrack: { flex: 1, backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 10 },

    // Classifica
    rankRow: { flexDirection: 'row', alignItems: 'center', gap: f(12), backgroundColor: C.card, borderRadius: f(12), borderWidth: 1, borderColor: C.line, paddingVertical: f(14), paddingHorizontal: f(8), minHeight: f(94) },
    rankPos: { width: f(42), height: f(42), borderRadius: f(8), alignItems: 'center', justifyContent: 'center' },
    rankPosPodium: { backgroundColor: C.gold },
    rankPosNum: { color: '#ffffff', fontSize: f(22), fontWeight: '900' },
    rankPosNumPodium: { color: '#1c2623' },

    rankInfo: { flex: 1, gap: 2 },
    rankName: { color: '#ffffff', fontSize: f(22), fontWeight: '900' },
    rankSubRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    rankCategory: { color: '#ffffff', fontSize: f(11), fontWeight: '700' },
    streakBadge: { backgroundColor: C.teal, borderRadius: 6, paddingHorizontal: f(7), paddingVertical: 1 },
    streakText: { color: '#ffffff', fontSize: f(11), fontWeight: '900' },

    rankStat: { width: f(150), alignItems: 'center' },
    rankStatElo: { width: f(190), borderLeftWidth: 1, borderLeftColor: C.line },
    rankStatNum: { color: '#ffffff', fontSize: f(26), fontWeight: '900' },
    rankStatLbl: { color: '#ffffff', fontSize: f(11), fontWeight: '800' },

    // Partite ufficiali
    matchCard: { flex: 1, backgroundColor: C.card, borderRadius: f(12), borderWidth: 1, borderColor: C.line, paddingHorizontal: f(12), paddingVertical: f(10), gap: f(6) },
    matchTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    matchDate: { color: '#ffffff', fontSize: f(12), fontWeight: '800' },
    matchStatus: { color: '#ffffff', fontSize: f(12), fontWeight: '800' },
    matchStatusPending: { color: C.gold },

    matchBody: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: f(10), paddingBottom: f(4) },
    playerColumn: { flex: 1, minWidth: 0, alignItems: 'center', gap: f(3) },
    playerName: { color: '#ffffff', fontSize: f(24), fontWeight: '900', textAlign: 'center', alignSelf: 'stretch' },
    playerNameWin: { color: C.gold },
    nameCategory: { color: '#ffffff', fontSize: f(17), fontWeight: '700' },
    eloChip: { borderRadius: 6, paddingHorizontal: f(12), paddingVertical: f(2), marginTop: f(2) },
    eloChipPos: { backgroundColor: C.green },
    eloChipNeg: { backgroundColor: C.red },
    eloChipTxt: { color: '#ffffff', fontSize: f(17), fontWeight: '900' },
    winnerLabel: { color: C.gold, fontSize: f(17), fontWeight: '900', marginTop: f(2) },

    scoreBoardCenter: { flexDirection: 'row', alignItems: 'center', gap: f(8), flexShrink: 0 },
    scoreNum: { color: '#ffffff', fontSize: f(64), fontWeight: '900' },
    scoreNumBig: { fontSize: f(44) },
    scoreDash: { color: '#ffffff', fontSize: f(34), fontWeight: '900' },
  });
}
