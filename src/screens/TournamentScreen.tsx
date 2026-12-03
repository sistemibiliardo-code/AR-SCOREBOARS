import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  View, Text, Pressable, StyleSheet, FlatList,
  ActivityIndicator, RefreshControl, Image, Modal, TextInput, Animated
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchTournaments, fetchClubRanking, loginUser, joinClubWithToken, joinTournamentWithToken } from '../services/api';
import { getConfigValue } from '../services/deviceService';
interface Props {
  onBack: () => void;
  onSelectTournament: (tournament: any) => void;
}

function isElimination(format: string): boolean {
  return (format ?? '').toLowerCase().includes('elimination') || (format ?? '').toLowerCase().includes('bracket');
}

// Badge lampeggiante
function BlinkBadge({ label, color, borderColor }: { label: string; color: string; borderColor: string }) {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.3, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, []);
  return (
    <Animated.View style={[styles.statusBadge, { borderColor, opacity }]}>
      <Text style={[styles.statusBadgeTxt, { color }]}>{label}</Text>
    </Animated.View>
  );
}

export default function TournamentScreen({ onBack, onSelectTournament }: Props) {
  const insets = useSafeAreaInsets();
  const clubId = getConfigValue('tablet_club_id');
  const clubName = getConfigValue('tablet_club_name');
  const inviteCode = getConfigValue('tablet_club_invite_code');

  const [tournaments, setTournaments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Popup iscrizione
  const [joinTarget, setJoinTarget] = useState<any>(null);
  const [members, setMembers] = useState<any[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [selectedMember, setSelectedMember] = useState<any>(null);
  const [password, setPassword] = useState('');
  const [joinLoading, setJoinLoading] = useState(false);
  const [joinResult, setJoinResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const listRef = useRef<any>(null);
  const scrollInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const scrollOffset = useRef(0);

  const filteredMembers = members.filter(m =>
    (m.users?.nickname ?? m.users?.username ?? '').toLowerCase().includes(memberSearch.toLowerCase())
  );

  const load = useCallback(async () => {
    if (!clubId) { setError('Circolo non configurato'); setLoading(false); return; }
    const res = await fetchTournaments(clubId);
    if (res.ok && res.data) {
      const active = (res.data as any[]).filter(t => t.status === 'open' || t.status === 'active');
      setTournaments(active);
    } else {
      setError(res.error ?? 'Errore caricamento tornei');
    }
    setLoading(false);
    setRefreshing(false);
  }, [clubId]);

  useEffect(() => { load(); }, [load]);
  function handleRefresh() { setRefreshing(true); load(); }

  function formatDate(iso: string) {
    if (!iso) return '';
    const d = new Date(iso);
    return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`;
  }

  async function openJoin(tournament: any) {
    setJoinTarget(tournament);
    setSelectedMember(null);
    setPassword('');
    setMemberSearch('');
    setJoinResult(null);
    setLoadingMembers(true);
    if (clubId) {
      const res = await fetchClubRanking(clubId);
      if (res.ok && res.data) setMembers(res.data.ranking || []);
    }
    setLoadingMembers(false);
  }

  function closeJoin() {
    setJoinTarget(null);
    setSelectedMember(null);
    setPassword('');
    setJoinResult(null);
    if (scrollInterval.current) { clearInterval(scrollInterval.current); scrollInterval.current = null; }
  }

  async function handleJoin() {
    if (!selectedMember || !password.trim()) return;
    setJoinLoading(true);
    const username = (selectedMember.users?.username ?? '').toUpperCase();

    try {
      // 1. Login utente
      const loginRes = await loginUser(username, password);
      if (!loginRes.ok || !loginRes.data) {
        setJoinResult({ ok: false, msg: loginRes.error ?? 'Password non corretta' });
        setJoinLoading(false);
        return;
      }
      const token = (loginRes.data as any).token ?? (loginRes.data as any).user?.token;

      // 2. Iscrizione diretta al torneo (già membri del circolo)
      const joinRes = await joinTournamentWithToken(joinTarget.id, token);

      if (joinRes.status === 409 || (joinRes.error ?? '').toLowerCase().includes('già')) {
        setJoinResult({ ok: true, msg: `${selectedMember.users?.nickname ?? username} è già iscritto a questo torneo!` });
      } else if (!joinRes.ok) {
        setJoinResult({ ok: false, msg: joinRes.error ?? 'Iscrizione al torneo fallita' });
      } else {
        setJoinResult({ ok: true, msg: `🎉 ${selectedMember.users?.nickname ?? username} iscritto con successo al torneo!` });
      }
    } catch (e: any) {
      setJoinResult({ ok: false, msg: e.message ?? 'Errore di rete' });
    }
    setJoinLoading(false);
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>

      {/* POPUP ISCRIZIONE */}
      <Modal visible={joinTarget !== null} transparent animationType="fade">
        <View style={styles.joinBg}>
          <View style={styles.joinBox}>
            <Text style={styles.joinTitle}>ISCRIVITI AL TORNEO</Text>
            <Text style={styles.joinSub} numberOfLines={1}>{joinTarget?.name}</Text>

            {joinResult ? (
              /* Esito */
              <>
                <Text style={[styles.joinResultMsg, joinResult.ok ? styles.joinResultOk : styles.joinResultErr]}>
                  {joinResult.msg}
                </Text>
                <Pressable style={styles.joinDoneBtn} onPress={closeJoin}>
                  <Text style={styles.joinDoneTxt}>CHIUDI</Text>
                </Pressable>
              </>
            ) : selectedMember ? (
              /* Step 2: password */
              <>
                <Text style={styles.joinSelectedName}>
                  {(selectedMember.users?.nickname ?? selectedMember.users?.username ?? '').toUpperCase()}
                </Text>
                <TextInput
                  style={styles.joinInput}
                  placeholder="Password"
                  placeholderTextColor="rgba(255,255,255,0.7)"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  autoCapitalize="none"
                  autoFocus
                />
                <View style={styles.joinBtnRow}>
                  <Pressable style={[styles.joinCancelBtn, { flex: 1, width: undefined }]} onPress={() => setSelectedMember(null)} disabled={joinLoading}>
                    <Text style={styles.joinCancelTxt}>INDIETRO</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.joinConfirmBtn, !password.trim() && { opacity: 0.5 }]}
                    onPress={handleJoin}
                    disabled={joinLoading || !password.trim()}
                  >
                    {joinLoading ? <ActivityIndicator color="#1c2623" /> : <Text style={styles.joinConfirmTxt}>ISCRIVITI</Text>}
                  </Pressable>
                </View>
              </>
            ) : (
              /* Step 1: scegli iscritto */
              <>
                <Text style={styles.joinPickLabel}>Scegli il giocatore da iscrivere:</Text>
                <View style={styles.joinSearchWrap}>
                  <Image source={require('../../assets/search.png')} style={styles.joinSearchIcon} resizeMode="contain" />
                  <TextInput
                    style={styles.joinSearchInput}
                    placeholder="Cerca..."
                    placeholderTextColor="rgba(255,255,255,0.7)"
                    value={memberSearch}
                    onChangeText={setMemberSearch}
                    autoCapitalize="none"
                  />
                </View>
                {loadingMembers ? (
                  <ActivityIndicator color="#d9a404" style={{ marginVertical: 20 }} />
                ) : (
                  <View style={styles.joinListRow}>
                    <FlatList
                      ref={listRef}
                      data={filteredMembers}
                      keyExtractor={item => item.user_id}
                      style={styles.joinList}
                      showsVerticalScrollIndicator={false}
                      onScroll={e => { scrollOffset.current = e.nativeEvent.contentOffset.y; }}
                      scrollEventThrottle={16}
                      renderItem={({ item }) => (
                        <Pressable style={styles.memberRow} onPress={() => setSelectedMember(item)}>
                          <Text style={styles.memberName}>
                            {(item.users?.nickname ?? item.users?.username ?? 'Giocatore').toUpperCase()}
                          </Text>
                          <Text style={styles.memberElo}>{item.points ?? 1000} ELO</Text>
                        </Pressable>
                      )}
                      ListEmptyComponent={<Text style={styles.joinEmptyTxt}>Nessun membro trovato</Text>}
                    />
                    {/* Scrollbar ▲▼ */}
                    <View style={styles.scrollBar}>
                      <Pressable
                        style={styles.scrollBtn}
                        onPressIn={() => { scrollInterval.current = setInterval(() => { scrollOffset.current = Math.max(0, scrollOffset.current - 40); listRef.current?.scrollToOffset({ offset: scrollOffset.current, animated: false }); }, 80); }}
                        onPressOut={() => { if (scrollInterval.current) { clearInterval(scrollInterval.current); scrollInterval.current = null; } }}
                      >
                        <Text style={styles.scrollBtnTxt}>▲</Text>
                      </Pressable>
                      <View style={styles.scrollTrack} />
                      <Pressable
                        style={styles.scrollBtn}
                        onPressIn={() => { scrollInterval.current = setInterval(() => { scrollOffset.current += 40; listRef.current?.scrollToOffset({ offset: scrollOffset.current, animated: false }); }, 80); }}
                        onPressOut={() => { if (scrollInterval.current) { clearInterval(scrollInterval.current); scrollInterval.current = null; } }}
                      >
                        <Text style={styles.scrollBtnTxt}>▼</Text>
                      </Pressable>
                    </View>
                  </View>
                )}
                <Pressable style={styles.joinCancelBtn} onPress={closeJoin}>
                  <Text style={styles.joinCancelTxt}>ANNULLA</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* HEADER */}
      <View style={styles.header}>
        <Pressable style={styles.backBtn} onPress={onBack}>
          <Image source={require('../../assets/chevron-left.png')} style={styles.backChevron} resizeMode="contain" />
          <Text style={styles.backLabel}>INDIETRO</Text>
        </Pressable>
        <View style={styles.headerCenter}>
          <Text style={styles.title}>TORNEI</Text>
          {!!clubName && <Text style={styles.subtitle}>{clubName.toUpperCase()}</Text>}
        </View>
        <View style={{ width: 110 }} />
      </View>

      {loading ? (
        <View style={styles.center}><ActivityIndicator color="#d9a404" size="large" /></View>
      ) : error ? (
        <View style={styles.center}><Text style={styles.errorText}>{error}</Text></View>
      ) : tournaments.length === 0 ? (
        <View style={styles.center}><Text style={styles.emptyText}>Nessun torneo attivo al momento</Text></View>
      ) : (
        <FlatList
          data={tournaments}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listPad}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor="#d9a404" />}
          renderItem={({ item }) => {
            const isOpen = item.status === 'open';
            const elim = isElimination(item.format);
            const cardStyle = isOpen ? styles.cardOpen : styles.cardActive;
            const btnStyle = isOpen ? styles.cardBtnOpen : styles.cardBtnActive;
            const btnTxt = isOpen ? 'ISCRIVITI' : 'VAI AL TABELLONE';

            return (
              <View style={[styles.card, cardStyle]}>

                {/* Badge lampeggiante in alto a destra */}
                <View style={styles.cardHeaderRow}>
                  <View style={styles.cardTitleRow}>
                    <Image
                      source={elim ? require('../../assets/users.png') : require('../../assets/trophy.png')}
                      style={styles.cardIcon}
                      resizeMode="contain"
                    />
                    <Text style={styles.cardName} numberOfLines={1}>{item.name}</Text>
                  </View>
                  <BlinkBadge
                    label={isOpen ? 'ISCRIZIONI APERTE' : 'IN CORSO'}
                    color={isOpen ? '#4ade80' : '#d9a404'}
                    borderColor={isOpen ? '#22c55e' : '#d9a404'}
                  />
                </View>

                <View style={styles.cardMeta}>
                  <View style={styles.metaItem}>
                    <Image source={elim ? require('../../assets/users.png') : require('../../assets/trophy.png')} style={styles.metaIcon} resizeMode="contain" />
                    <Text style={styles.metaTxt}>{elim ? 'Eliminazione diretta' : 'Round Robin'}</Text>
                  </View>
                  {isOpen && !!item.registration_deadline && (
                    <View style={styles.metaItem}>
                      <Image source={require('../../assets/file-clock.png')} style={styles.metaIcon} resizeMode="contain" />
                      <Text style={styles.metaTxt}>Scadenza: {formatDate(item.registration_deadline)}</Text>
                    </View>
                  )}
                  {!!(item.players_count ?? item.players?.[0]?.count) && (
                    <View style={styles.metaItem}>
                      <Image source={require('../../assets/users.png')} style={styles.metaIcon} resizeMode="contain" />
                      <Text style={styles.metaTxt}>{item.players_count ?? item.players?.[0]?.count} iscritti</Text>
                    </View>
                  )}
                  {!!item.target_points && (
                    <View style={styles.metaItem}>
                      <Image source={require('../../assets/trophy.png')} style={styles.metaIcon} resizeMode="contain" />
                      <Text style={styles.metaTxt}>{item.target_points} punti</Text>
                    </View>
                  )}
                </View>

                <Pressable
                  style={[styles.cardBtn, btnStyle]}
                  onPress={() => isOpen ? openJoin(item) : onSelectTournament(item)}
                >
                  <Text style={styles.cardBtnTxt}>{btnTxt}</Text>
                </Pressable>
              </View>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1c2623' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  errorText: { color: '#ef4444', fontSize: 16, fontWeight: '700' },
  emptyText: { color: 'rgba(255,255,255,0.8)', fontSize: 17, fontWeight: '700', textAlign: 'center', paddingHorizontal: 40 },

  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 14, gap: 12 },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 4 },
  backChevron: { width: 16, height: 16, tintColor: '#ffffff' },
  backLabel: { color: '#ffffff', fontSize: 14, fontWeight: '900', letterSpacing: 1 },
  headerCenter: { flex: 1, alignItems: 'center' },
  title: { color: 'white', fontSize: 26, fontWeight: '900', letterSpacing: 2 },
  subtitle: { color: 'rgba(255,255,255,0.8)', fontSize: 12, fontWeight: '700', letterSpacing: 2, marginTop: 2 },

  listPad: { padding: 16, gap: 14 },

  card: { borderRadius: 12, padding: 16, gap: 10, borderWidth: 1 },
  cardOpen: {
    backgroundColor: '#253c34', borderColor: '#36554d',
  },
  cardActive: {
    backgroundColor: '#253c34', borderColor: '#36554d',
  },

  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardTitleRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardIcon: { width: 28, height: 28, tintColor: 'white' },
  cardName: { flex: 1, color: 'white', fontSize: 19, fontWeight: '900', letterSpacing: 0.3 },

  // Badge lampeggiante
  statusBadge: { borderRadius: 8, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 4 },
  statusBadgeTxt: { fontSize: 11, fontWeight: '900', letterSpacing: 0.8 },

  cardMeta: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaIcon: { width: 14, height: 14, tintColor: 'rgba(255,255,255,0.5)' },
  metaTxt: { color: 'rgba(255,255,255,0.6)', fontSize: 14, fontWeight: '700' },

  cardBtn: { borderRadius: 8, paddingVertical: 12, alignItems: 'center' },
  cardBtnOpen: { backgroundColor: '#d9a404' },
  cardBtnActive: { backgroundColor: '#2d736c' },
  cardBtnTxt: { color: '#ffffff', fontSize: 16, fontWeight: '900', letterSpacing: 1 },

  // Popup iscrizione
  joinBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.82)', alignItems: 'center', justifyContent: 'center' },
  joinBox: {
    width: 460, maxHeight: '82%', borderRadius: 12, padding: 24,
    backgroundColor: '#253c34',
    borderWidth: 1, borderColor: '#36554d',
    gap: 12,
  },
  joinTitle: { color: 'white', fontSize: 22, fontWeight: '900', letterSpacing: 2, textAlign: 'center' },
  joinSub: { color: '#d9a404', fontSize: 14, fontWeight: '700', textAlign: 'center', marginTop: -4 },
  joinPickLabel: { color: '#ffffff', fontSize: 14, fontWeight: '700' },

  // Ricerca dentro popup
  joinSearchWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#1c2623', borderWidth: 1, borderColor: '#36554d', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  joinSearchIcon: { width: 16, height: 16, tintColor: '#ffffff' },
  joinSearchInput: { flex: 1, color: '#ffffff', fontSize: 16, fontWeight: '700' },

  // Lista con scrollbar
  joinListRow: { flexDirection: 'row', gap: 8, flexShrink: 1, flexGrow: 1, minHeight: 160 },
  joinList: { flex: 1 },
  memberRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 12, marginBottom: 6, backgroundColor: '#1c2623', borderWidth: 1, borderColor: '#36554d', borderRadius: 8 },
  memberName: { color: '#ffffff', fontSize: 16, fontWeight: '800', flexShrink: 1 },
  memberElo: { color: '#d9a404', fontSize: 14, fontWeight: '900', marginLeft: 6 },
  joinEmptyTxt: { color: 'rgba(255,255,255,0.7)', textAlign: 'center', paddingVertical: 16, fontSize: 14 },

  scrollBar: { width: 38, flexDirection: 'column', gap: 4 },
  scrollBtn: { width: 38, height: 38, borderRadius: 8, backgroundColor: '#2d736c', alignItems: 'center', justifyContent: 'center' },
  scrollBtnTxt: { color: 'white', fontSize: 19, fontWeight: '900', lineHeight: 24 },
  scrollTrack: { flex: 1, backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 8 },

  // Step 2: giocatore selezionato
  joinSelectedName: { color: '#d9a404', fontSize: 19, fontWeight: '900', textAlign: 'center', letterSpacing: 1 },
  joinInput: {
    backgroundColor: '#1c2623', borderWidth: 1, borderColor: '#36554d',
    borderRadius: 8, paddingHorizontal: 16, paddingVertical: 12,
    color: 'white', fontSize: 17, fontWeight: '700',
  },
  joinBtnRow: { flexDirection: 'row', gap: 12, marginTop: 4 },
  joinCancelBtn: { width: '100%', paddingVertical: 18, borderRadius: 8, backgroundColor: 'transparent', borderWidth: 1, borderColor: '#ffffff', alignItems: 'center' },
  joinCancelTxt: { color: 'white', fontSize: 19, fontWeight: '900', letterSpacing: 1 },
  joinConfirmBtn: { flex: 1, paddingVertical: 12, borderRadius: 8, backgroundColor: '#d9a404', alignItems: 'center' },
  joinConfirmTxt: { color: '#1c2623', fontSize: 16, fontWeight: '900', letterSpacing: 1 },

  // Esito
  joinResultMsg: { fontSize: 17, fontWeight: '700', textAlign: 'center', lineHeight: 26, paddingHorizontal: 8 },
  joinResultOk: { color: '#4ade80' },
  joinResultErr: { color: '#f87171' },
  joinDoneBtn: { paddingVertical: 14, borderRadius: 8, backgroundColor: '#2d736c', alignItems: 'center' },
  joinDoneTxt: { color: 'white', fontSize: 16, fontWeight: '900', letterSpacing: 1 },
});
