import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, Pressable, StyleSheet, FlatList,
  ActivityIndicator, RefreshControl, Image,
  ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchTournamentMatches } from '../services/api';

interface Props {
  tournament: any;
  onBack: () => void;
  onSelectMatch: (match: any, tournament: any) => void;
}

const CARD_W = 200;
const MATCH_H = 82; 
const CONN_W = 40;
const SLOT_GAP = 30;

const STATUS_COLOR: Record<string, string> = {
  pending: 'rgba(255,255,255,0.6)',
  active: '#D9A404',
  completed: '#2D736C',
};

function getRoundLabel(idx: number, total: number) {
  const fromEnd = total - idx;
  if (fromEnd === 1) return 'FINALE';
  if (fromEnd === 2) return 'SEMIFINALE';
  if (fromEnd === 3) return 'QUARTI';
  if (fromEnd === 4) return 'OTTAVI';
  return idx === 0 ? 'PRELIMINARI' : `TURNO ${idx + 1}`;
}

// Tornei a batterie: preliminari, poi le batterie in ordine, poi la fase finale
function batteryGroup(m: any): { order: number; title: string } {
  if (m.phase === 'prelim') return { order: (m.section ?? 0), title: 'PRELIMINARI' + (m.section ? ` · GRUPPO ${m.section}` : '') };
  if (m.phase === 'final') return { order: 2000 + (m.section ?? 0), title: 'FASE FINALE' + (m.section ? ` · GRUPPO ${m.section}` : '') };
  return { order: 1000 + (m.battery_number ?? 0), title: `BATTERIA ${m.battery_number}` };
}

function batteryMatchLabel(m: any): string {
  const { title } = batteryGroup(m);
  return m.phase === 'battery' && m.battery_match ? `${title} · PARTITA ${m.battery_match}` : title;
}

function playerDisplay(player: any): { name: string; cat: string } {
  if (!player) return { name: '', cat: '' };
  const name = player.users?.nickname || player.users?.username || player.name || 'Giocatore';
  const cat = player.category || '';
  return { name, cat };
}

function BracketMatchCard({ match }: { match: any }) {
  const p1 = playerDisplay(match.player1);
  const p2 = playerDisplay(match.player2);
  const won1 = match.winner_id && match.winner_id === match.player1_id;
  const won2 = match.winner_id && match.winner_id === match.player2_id;
  const ready = (match.status === 'pending' || match.status === 'active') && match.player1_id && match.player2_id;
  const done = match.status === 'completed';

  function PlayerRow({ name, cat, isWin, score }: { name: string; cat: string; isWin: boolean; score?: number }) {
    const tbd = !name;
    return (
      <View style={[bStyles.player, isWin && bStyles.playerWon]}>
        <Text style={[bStyles.playerTxt, tbd && bStyles.playerTbd, isWin && bStyles.playerWonTxt]} numberOfLines={1}>
          {tbd ? 'In attesa...' : name.toUpperCase()}
          {!tbd && cat ? <Text style={bStyles.catTxt}> ({cat})</Text> : ''}
        </Text>
        {score !== undefined && (
          <Text style={[bStyles.scoreTxt, isWin ? bStyles.scoreWin : bStyles.scoreLose]}>{score}</Text>
        )}
      </View>
    );
  }

  const waiting = !done && !ready;
  const card = (
    <View style={[bStyles.card, { height: waiting ? MATCH_H - 2 : MATCH_H }, done && bStyles.cardDone, ready && bStyles.cardReady]}>
      <Text style={bStyles.matchNum}>P{match.progressive_number ?? match.match_number ?? ''}</Text>
      <PlayerRow name={p1.name} cat={p1.cat} isWin={won1} score={done ? (match.player1_score ?? 0) : undefined} />
      <PlayerRow name={p2.name} cat={p2.cat} isWin={won2} score={done ? (match.player2_score ?? 0) : undefined} />
    </View>
  );
  // in attesa: tratteggio spesso + sottile filo continuo esterno (tratteggio "quasi continuo")
  return waiting ? <View style={bStyles.waitWrap}>{card}</View> : card;
}

function BracketView({ allRounds, tournament, onSelectMatch }: {
  allRounds: Record<number, any[]>;
  tournament: any;
  onSelectMatch: (match: any, tournament: any) => void;
}) {
  const roundNums = Object.keys(allRounds).map(Number).sort((a, b) => a - b);
  const totalRounds = roundNums.length;

  if (totalRounds === 0) return null;

  const tree: Record<number, Record<number, any>> = {};
  roundNums.forEach(r => { tree[r] = {}; });

  const finalRound = roundNums[totalRounds - 1];
  const C = Math.max(1, (allRounds[finalRound] ?? []).length);
  const highestMatches = (allRounds[finalRound] ?? []).sort((a: any, b: any) => (a.match_number ?? 0) - (b.match_number ?? 0));
  
  highestMatches.forEach((m: any, idx: number) => {
    tree[finalRound][idx] = m;
  });

  for (let i = totalRounds - 1; i > 0; i--) {
    const currentRoundNum = roundNums[i];
    const prevRoundNum = roundNums[i - 1];
    const prevMatches = [...(allRounds[prevRoundNum] ?? [])].sort((a: any, b: any) => (a.match_number ?? 0) - (b.match_number ?? 0));
    const numSlotsCurrent = C * Math.pow(2, totalRounds - 1 - i);
    
    for (let slot = 0; slot < numSlotsCurrent; slot++) {
      const parentMatch = tree[currentRoundNum][slot];
      if (!parentMatch) continue;
      let child1 = null;
      let child2 = null;
      if (parentMatch.player1_id) {
        const idx = prevMatches.findIndex((m: any) => m.player1_id === parentMatch.player1_id || m.player2_id === parentMatch.player1_id || m.winner_id === parentMatch.player1_id);
        if (idx !== -1) child1 = prevMatches.splice(idx, 1)[0];
      }
      if (parentMatch.player2_id) {
        const idx = prevMatches.findIndex((m: any) => m.player1_id === parentMatch.player2_id || m.player2_id === parentMatch.player2_id || m.winner_id === parentMatch.player2_id);
        if (idx !== -1) child2 = prevMatches.splice(idx, 1)[0];
      }
      if (child1) tree[prevRoundNum][slot * 2] = child1;
      if (child2) tree[prevRoundNum][slot * 2 + 1] = child2;
    }
    let emptySlot = 0;
    while(prevMatches.length > 0) {
      while(tree[prevRoundNum][emptySlot] !== undefined) emptySlot++;
      tree[prevRoundNum][emptySlot] = prevMatches.shift();
    }
  }

  const maxSlots = C * Math.pow(2, totalRounds - 1);
  const totalH = Math.max(maxSlots * (MATCH_H + SLOT_GAP), 500);
  const TITLE_H = 28;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator
      style={{ flex: 1, backgroundColor: '#1C2623' }}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 60 }}
    >
      <ScrollView
        showsVerticalScrollIndicator
        contentContainerStyle={{ paddingBottom: 60 }}
      >
        <View style={{ flexDirection: 'row', height: TITLE_H, marginTop: 12 }}>
          {roundNums.map((roundNum, ri) => (
            <React.Fragment key={`title-${roundNum}`}>
              <View style={{ width: CARD_W, alignItems: 'center' }}>
                <Text style={bStyles.roundTitle}>{getRoundLabel(ri, roundNums.length)}</Text>
              </View>
              {ri < roundNums.length - 1 && <View style={{ width: CONN_W }} />}
            </React.Fragment>
          ))}
        </View>

        <View style={{ flexDirection: 'row', height: totalH }}>
          {roundNums.map((roundNum, ri) => {
            const numSlots = C * Math.pow(2, totalRounds - 1 - ri);
            const slotHeight = totalH / numSlots;
            const roundLabel = getRoundLabel(ri, totalRounds);

            return (
              <React.Fragment key={`col-${roundNum}`}>
                <View style={{ width: CARD_W, position: 'relative', height: totalH }}>
                  {Array.from({ length: numSlots }).map((_, slotIndex) => {
                    const match = tree[roundNum][slotIndex];
                    if (!match) return null;
                    const centerY = (slotIndex * slotHeight) + (slotHeight / 2);
                    const topY = centerY - (MATCH_H / 2);
                    return (
                      <View key={`match-${match.id || slotIndex}`} style={{ position: 'absolute', top: topY, width: CARD_W, height: MATCH_H }}>
                        <BracketMatchCard match={match} />
                      </View>
                    );
                  })}
                </View>

                {ri < totalRounds - 1 && (
                  <View style={{ width: CONN_W, height: totalH, position: 'relative' }}>
                    {Array.from({ length: numSlots }).map((_, slotIndex) => {
                      const match = tree[roundNum][slotIndex];
                      if (!match) return null;
                      const y1 = (slotIndex * slotHeight) + (slotHeight / 2);
                      const parentSlotIndex = Math.floor(slotIndex / 2);
                      const parentSlotHeight = totalH / (C * Math.pow(2, totalRounds - 1 - (ri + 1)));
                      const yn = (parentSlotIndex * parentSlotHeight) + (parentSlotHeight / 2);
                      return (
                        <React.Fragment key={`conn-${ri}-${slotIndex}`}>
                          <View style={{ position: 'absolute', left: 0, top: y1, width: CONN_W / 2, height: 2, backgroundColor: '#2D736C' }} />
                          <View style={{ position: 'absolute', left: CONN_W / 2 - 1, top: Math.min(y1, yn), width: 2, height: Math.abs(yn - y1) || 2, backgroundColor: '#2D736C' }} />
                          <View style={{ position: 'absolute', left: CONN_W / 2, top: yn, width: CONN_W / 2, height: 2, backgroundColor: '#2D736C' }} />
                        </React.Fragment>
                      );
                    })}
                  </View>
                )}
              </React.Fragment>
            );
          })}
        </View>
      </ScrollView>
    </ScrollView>
  );
}

export default function TournamentBracketScreen({ tournament, onBack, onSelectMatch }: Props) {
  const insets = useSafeAreaInsets();
  const [matches, setMatches] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showBracketWeb, setShowBracketWeb] = useState(false);

  const load = useCallback(async () => {
    const res = await fetchTournamentMatches(tournament.id);
    if (res.ok && res.data) {
      const rawMatches = (res.data as any).matches ?? res.data ?? [];
      const rNums = Array.from(new Set(rawMatches.map((m: any) => m.round ?? 0))).sort((a: any, b: any) => a - b);
      let count = 1;
      const handicapCfg = (res.data as any).handicap_config; // punti/categoria del circolo (italiana, goriziana)
      const processedMatches = rawMatches.map((m: any) => ({ ...m, ...(handicapCfg ? { handicap_config: handicapCfg } : {}) }));
      rNums.forEach((r) => {
        processedMatches
          .filter((m: any) => (m.round ?? 0) === r)
          .sort((a: any, b: any) => (a.match_number ?? 0) - (b.match_number ?? 0))
          .forEach((m: any) => { m.progressive_number = m.global_match_number ?? count; count++; });
      });
      setMatches(processedMatches);
    } else {
      setError(res.error ?? 'Errore caricamento tabellone');
    }
    setLoading(false);
    setRefreshing(false);
  }, [tournament.id]);

  useEffect(() => { load(); }, [load]);
  function handleRefresh() { setRefreshing(true); load(); }

  const isBattery = matches.some((m: any) => !!m.phase);

  // Gruppi dell'elenco: per turno, oppure per batteria / fase
  const rounds = matches.reduce((acc: Record<number, any[]>, m: any) => {
    if (m.status === 'completed') return acc;
    const r = isBattery ? batteryGroup(m).order : (m.round ?? 0);
    if (!acc[r]) acc[r] = [];
    acc[r].push(m);
    return acc;
  }, {});

  const allRounds = matches.reduce((acc: Record<number, any[]>, m: any) => {
    const r = m.round ?? 0;
    if (!acc[r]) acc[r] = [];
    acc[r].push(m);
    return acc;
  }, {});

  const roundNumbers = Object.keys(rounds).map(Number).sort((a, b) => a - b);
  const totalRoundsCount = Object.keys(allRounds).length;

  function canPlay(match: any) {
    return (match.status === 'pending' || match.status === 'active') && match.player1_id && match.player2_id;
  }

  function handleSelectMatch(match: any, roundIdx: number) {
    const roundLabel = isBattery ? batteryMatchLabel(match) : getRoundLabel(roundIdx, totalRoundsCount);
    onSelectMatch(match, { ...tournament, round_label: roundLabel });
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {showBracketWeb ? (
        <>
          <View style={styles.webHeader}>
            <Pressable style={styles.backBtn} onPress={() => setShowBracketWeb(false)}>
              <Image source={require('../../assets/chevron-left.png')} style={styles.backChevron} resizeMode="contain" />
              <Text style={styles.backLabel}>PARTITE</Text>
            </Pressable>
            <Text style={styles.webTitle}>TABELLONE GARA</Text>
            <View style={{ width: 110 }} />
          </View>
          <BracketView allRounds={allRounds} tournament={tournament} onSelectMatch={onSelectMatch} />
        </>
      ) : (
        <>
          <View style={styles.header}>
            <Pressable style={styles.backBtn} onPress={onBack}>
              <Image source={require('../../assets/chevron-left.png')} style={styles.backChevron} resizeMode="contain" />
              <Text style={styles.backLabel}>INDIETRO</Text>
            </Pressable>
            <View style={styles.headerCenter}>
              <Text style={styles.title} numberOfLines={1}>{tournament.name}</Text>
              <Text style={styles.subtitle}>TABELLONE</Text>
            </View>
            {isBattery ? (
              <View style={{ width: 110 }} />
            ) : (
              <Pressable style={styles.bracketBtn} onPress={() => setShowBracketWeb(true)}>
                <Text style={styles.bracketBtnTxt}>TABELLONE GARA</Text>
              </Pressable>
            )}
          </View>

          {loading ? (
            <View style={styles.center}><ActivityIndicator color="#D9A404" size="large" /></View>
          ) : error ? (
            <View style={styles.center}><Text style={styles.errorText}>{error}</Text></View>
          ) : matches.length === 0 ? (
            <View style={styles.center}><Text style={styles.emptyText}>Tabellone non ancora generato</Text></View>
          ) : (
            <FlatList
              data={roundNumbers}
              keyExtractor={r => String(r)}
              contentContainerStyle={styles.listPad}
              refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor="#D9A404" />}
              renderItem={({ item: roundNum }) => {
                const roundIndex = Object.keys(allRounds).map(Number).sort((a, b) => a - b).indexOf(roundNum);
                return (
                  <View style={styles.roundBlock}>
                    <Text style={styles.roundTitle}>
                      {isBattery ? batteryGroup(rounds[roundNum][0]).title : getRoundLabel(roundIndex, totalRoundsCount)}
                    </Text>
                    {rounds[roundNum].sort((a: any, b: any) => (a.progressive_number ?? 0) - (b.progressive_number ?? 0)).map((match: any) => {
                      const p1 = playerDisplay(match.player1);
                      const p2 = playerDisplay(match.player2);
                      const playable = canPlay(match);
                      return (
                        <View key={match.id} style={!playable && match.status !== 'completed' ? styles.waitWrap : undefined}>
                        <View
                          style={[styles.matchCard, !playable && match.status !== 'completed' && styles.matchCardWaiting, match.status === 'completed' && styles.matchCardDone, playable && styles.matchCardPlayable]}
                        >
                          <Pressable
                            style={{ flex: 1, gap: 10 }}
                            onPress={() => playable ? handleSelectMatch(match, roundIndex) : null}
                            disabled={!playable}
                          >
                            <View style={styles.matchTop}>
                              <Text style={styles.matchNum}>PARTITA P{match.progressive_number ?? match.match_number ?? ''}</Text>
                              <View style={[styles.statusDot, { backgroundColor: playable ? '#D9A404' : (match.status === 'completed' ? '#2D736C' : 'rgba(255,255,255,0.35)') }]} />
                              <Text style={[styles.statusLbl, { color: playable ? '#D9A404' : (match.status === 'completed' ? '#ffffff' : 'rgba(255,255,255,0.55)') }]}>
                                {playable ? 'PRONTA DA GIOCARE' : (match.status === 'completed' ? 'CONCLUSA' : 'IN ATTESA')}
                              </Text>
                            </View>
                            <View style={styles.matchPlayers}>
                              <View style={[styles.playerBox, match.winner_id === match.player1_id && styles.playerBoxWinner]}>
                                {p1.name === '' || !match.player1_id
                                  ? <Text style={styles.playerPending}>IN ATTESA DEL RISULTATO</Text>
                                  : <Text style={styles.playerName} numberOfLines={1}>{p1.name.toUpperCase()}{p1.cat ? <Text style={styles.playerCat}> ({p1.cat})</Text> : ''}</Text>
                                }
                              </View>
                              <Text style={styles.vsText}>VS</Text>
                              <View style={[styles.playerBox, styles.playerBoxRight, match.winner_id === match.player2_id && styles.playerBoxWinner]}>
                                {p2.name === '' || !match.player2_id
                                  ? <Text style={styles.playerPending}>IN ATTESA DEL RISULTATO</Text>
                                  : <Text style={styles.playerName} numberOfLines={1}>{p2.name.toUpperCase()}{p2.cat ? <Text style={styles.playerCat}> ({p2.cat})</Text> : ''}</Text>
                                }
                              </View>
                            </View>
                            {playable && (
                              <Pressable style={styles.playBtn} onPress={() => handleSelectMatch(match, roundIndex)}>
                                <Text style={styles.playBtnTxt}>▶ GIOCA</Text>
                              </Pressable>
                            )}
                            {!!match.target_points && <Text style={styles.targetPts}>🎯 {match.target_points} punti</Text>}
                          </Pressable>
                        </View>
                        </View>
                      );
                    })}
                  </View>
                );
              }}
            />
          )}
        </>
      )}
    </View>
  );
}

const bStyles = StyleSheet.create({
  roundTitle: { color: '#D9A404', fontSize: 10, fontWeight: '900', letterSpacing: 2, textAlign: 'center', height: 20 },
  card: { backgroundColor: '#1C2623', borderRadius: 7, borderWidth: 2, borderColor: '#36554d', borderStyle: 'dashed', overflow: 'hidden' },
  waitWrap: { borderRadius: 8, borderWidth: 1, borderColor: '#36554d', opacity: 0.8 },
  cardReady: { backgroundColor: '#253c34', borderWidth: 3, borderColor: '#D9A404', borderStyle: 'solid', borderRadius: 8 },
  cardDone: { backgroundColor: '#253c34', borderWidth: 2, borderColor: '#2D736C', borderStyle: 'solid', borderRadius: 8 },
  matchNum: { color: 'rgba(255,255,255,0.6)', fontSize: 9, fontWeight: '900', paddingHorizontal: 8, paddingTop: 4, letterSpacing: 1, height: 18 },
  player: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, height: 31, borderTopWidth: 0.5, borderTopColor: 'rgba(255,255,255,0.08)' },
  playerWon: { backgroundColor: '#2D736C' },
  playerTxt: { flex: 1, color: '#e5e7eb', fontSize: 11, fontWeight: '800' },
  playerTbd: { color: '#4b5563', fontStyle: 'italic' },
  playerWonTxt: { color: '#4ade80' },
  catTxt: { color: '#D9A404', fontSize: 10 },
  scoreTxt: { fontSize: 12, fontWeight: '900', marginLeft: 8 },
  scoreWin: { color: '#4ade80' },
  scoreLose: { color: 'rgba(255,255,255,0.6)' },
});

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1C2623' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  errorText: { color: '#ef4444', fontSize: 13, fontWeight: '700' },
  emptyText: { color: 'rgba(255,255,255,0.7)', fontSize: 14, fontWeight: '700', textAlign: 'center', paddingHorizontal: 40 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 14, gap: 12 },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 8, backgroundColor: 'transparent' },
  backChevron: { width: 16, height: 16, tintColor: '#ffffff' },
  backLabel: { color: '#ffffff', fontSize: 12, fontWeight: '900', letterSpacing: 1 },
  bracketBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 8, backgroundColor: '#2D736C' },
  bracketBtnTxt: { color: '#ffffff', fontSize: 12, fontWeight: '900', letterSpacing: 1 },
  webHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 14, gap: 12, backgroundColor: '#1C2623' },
  webTitle: { flex: 1, color: '#D9A404', fontSize: 16, fontWeight: '900', letterSpacing: 2, textAlign: 'center' },
  headerCenter: { flex: 1, alignItems: 'center' },
  title: { color: 'white', fontSize: 18, fontWeight: '900', letterSpacing: 1 },
  subtitle: { color: '#D9A404', fontSize: 10, fontWeight: '900', letterSpacing: 3, marginTop: 2 },
  listPad: { padding: 16, gap: 20, paddingBottom: 40 },
  roundBlock: { gap: 10 },
  roundTitle: { color: '#D9A404', fontSize: 12, fontWeight: '900', letterSpacing: 3, marginBottom: 4, paddingLeft: 4 },
  matchCard: { backgroundColor: '#253c34', borderRadius: 12, padding: 16, gap: 10, borderWidth: 1, borderColor: '#36554d' },
  matchCardPlayable: { backgroundColor: '#253c34', borderWidth: 4, borderColor: '#D9A404' },
  matchCardWaiting: { backgroundColor: '#1C2623', borderWidth: 3, borderColor: '#36554d', borderStyle: 'dashed', borderRadius: 11 },
  waitWrap: { borderRadius: 12, borderWidth: 1, borderColor: '#36554d', opacity: 0.8 },
  matchCardDone: { backgroundColor: '#253c34', borderWidth: 2, borderColor: '#2D736C' },
  matchTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  matchNum: { color: '#e5e7eb', fontSize: 13, fontWeight: '900', flex: 1, letterSpacing: 1 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusLbl: { fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  matchPlayers: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  playerBox: { flex: 1, backgroundColor: '#1C2623', borderRadius: 10, padding: 10, borderWidth: 1, borderColor: '#36554d' },
  playerBoxRight: {},
  playerBoxWinner: { borderColor: '#D9A404', borderWidth: 2 },
  playerName: { color: '#ffffff', fontSize: 14, fontWeight: '900' },
  playerCat: { color: '#D9A404', fontSize: 12, fontWeight: '700' },
  playerPending: { color: 'rgba(255,255,255,0.55)', fontSize: 11, fontWeight: '700', fontStyle: 'italic' },
  vsText: { color: '#ffffff', fontSize: 12, fontWeight: '900' },
  playBtn: { alignSelf: 'flex-end', paddingVertical: 9, paddingHorizontal: 16, borderRadius: 8, backgroundColor: '#D9A404' },
  playBtnTxt: { color: '#1C2623', fontSize: 12, fontWeight: '900', letterSpacing: 1 },
  targetPts: { color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: '700', textAlign: 'right' },
});
