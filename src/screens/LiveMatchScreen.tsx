import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, Pressable, Animated, StyleSheet, Modal, Alert, TextInput,
  useWindowDimensions, ActivityIndicator, Image, FlatList, Platform
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { postClubMatch, fetchClubRanking, createScoreboardSession, patchScoreboardSession } from '../services/api';
import { connectLive, disconnectLive, sendScoreUpdate, endLiveSession } from '../services/liveSocket';
import { isOnline } from '../services/syncService';
import { getConfigValue } from '../services/deviceService';
import AdBanner from '../components/AdBanner';
import { designerScore } from '../services/designerParams';
import { isCompactTabletScreen } from '../services/deviceProfile';
import db from '../db/database';

type Mode = 'score' | 'match' | 'tiro';
interface TiroRecord { player: 1 | 2; value: number; }
interface Props {
  onBack: () => void;
}

export default function LiveMatchScreen({ onBack }: Props) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const shortSide = Math.min(width, height);
  const isTablet = shortSide >= 600;
  // Tablet compatto (es. 1280×800 pixel fisici): stesso layout del tablet, stili propri (tabletCompactStyles).
  const isCompactTablet = isTablet && isCompactTabletScreen(shortSide);
  const s = isTablet ? (isCompactTablet ? tabletCompactStyles : tabletStyles) : phoneStyles;

  // Protezione contro i doppi tocchi: la stessa cifra entro KEY_DEBOUNCE_MS dalla precedente viene ignorata.
  const lastKey = useRef({ k: '', t: 0 });
  function keyAllowed(k: string): boolean {
    const now = Date.now();
    if (lastKey.current.k === k && now - lastKey.current.t < KEY_DEBOUNCE_MS) return false;
    lastKey.current = { k, t: now };
    return true;
  }

  const clubLogo = getConfigValue('tablet_club_logo');
  const clubId = getConfigValue('tablet_club_id');
  const billiardId = getConfigValue('tablet_billiard_id');
  const billiardName = getConfigValue('tablet_billiard_name') || 'TAVOLO';
  const billiardCode = getConfigValue('tablet_billiard_code');

  const [sessionId, setSessionId] = useState<string | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const sessionCreateRetry = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  // Nomi liberi di default — l'admin può scriverli a mano o scegliere un membro dal circolo.
  const [player1Name, setPlayer1Name] = useState('GIOCATORE 1');
  const [player2Name, setPlayer2Name] = useState('GIOCATORE 2');
  const [player1Id, setPlayer1Id] = useState<string | null>(null);
  const [player2Id, setPlayer2Id] = useState<string | null>(null);
  const [editingName, setEditingName] = useState<1 | 2 | null>(null);
  const [editText, setEditText] = useState('');

  const [countElo, setCountElo] = useState(false);
  const bothAreClubMembers = !!player1Id && !!player2Id;

  const pickerListRef = useRef<any>(null);
  const pickerScrollInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const pickerScrollOffset = useRef(0);
  const [showPicker, setShowPicker] = useState<1 | 2 | null>(null);
  const [clubMembers, setClubMembers] = useState<any[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');

  const [score1, setScore1] = useState(designerScore(1, 0));
  const [score2, setScore2] = useState(designerScore(2, 0));
  const [match1, setMatch1] = useState(0);
  const [match2, setMatch2] = useState(0);
  const [whitePlayer, setWhitePlayer] = useState<1 | 2>(1);
  const leftIsWhite = whitePlayer === 1;
  const [input, setInput] = useState('');
  const [negative, setNegative] = useState(false);
  const [lastTiro1, setLastTiro1] = useState(0);
  const [lastTiro2, setLastTiro2] = useState(0);
  const [mode, setMode] = useState<Mode>('score');
  const [tiroIndex, setTiroIndex] = useState(0);
  const [tiroHistory, setTiroHistory] = useState<TiroRecord[]>([]);
  const [showResetModal, setShowResetModal] = useState(false);
  const [showFinishModal, setShowFinishModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const tiroTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  interface Snapshot {
    score1: number; score2: number; match1: number; match2: number;
    lastTiro1: number; lastTiro2: number; tiroHistory: TiroRecord[];
  }
  const [actionHistory, setActionHistory] = useState<Snapshot[]>([]);

  function pressUndo() {
    setActionHistory(prev => {
      if (prev.length === 0) return prev;
      const [last, ...rest] = prev;
      setScore1(last.score1);
      setScore2(last.score2);
      setMatch1(last.match1);
      setMatch2(last.match2);
      setLastTiro1(last.lastTiro1);
      setLastTiro2(last.lastTiro2);
      setTiroHistory(last.tiroHistory);
      return rest;
    });
  }

  useEffect(() => {
    let cancelled = false;

    async function tryCreateSession() {
      if (!billiardId || cancelled || sessionIdRef.current) return;
      const online = await isOnline();
      if (!online) return;
      const res = await createScoreboardSession(billiardId, player1Name, player2Name, 1, 'GORIZIANA');
      if (cancelled) return;
      if (res.ok && res.data?.id) {
        setSessionId(res.data.id);
        if (billiardCode) connectLive(billiardCode);
        if (sessionCreateRetry.current) {
          clearInterval(sessionCreateRetry.current);
          sessionCreateRetry.current = null;
        }
      }
    }

    tryCreateSession();
    sessionCreateRetry.current = setInterval(() => {
      if (!sessionIdRef.current) tryCreateSession();
    }, 3000);

    return () => {
      cancelled = true;
      if (sessionCreateRetry.current) clearInterval(sessionCreateRetry.current);
      disconnectLive();
    };
  }, [billiardId]);

  useEffect(() => {
    if (!sessionIdRef.current) return;
    sendScoreUpdate({
      player1_name: player1Name,
      player2_name: player2Name,
      score1,
      score2,
      matches1: match1,
      matches2: match2,
    });
    if (sessionIdRef.current) {
      patchScoreboardSession(sessionIdRef.current, {
        player1_name: player1Name,
        player2_name: player2Name,
        player1_score: score1,
        player2_score: score2,
        player1_matches: match1,
        player2_matches: match2,
      });
    }
  }, [score1, score2, match1, match2, player1Name, player2Name]);

  function resetTiroTimer() {
    if (tiroTimer.current) clearTimeout(tiroTimer.current);
    tiroTimer.current = setTimeout(() => { setMode('score'); setTiroIndex(0); }, 3000);
  }
  function pressNum(n: string) {
    if (mode === 'tiro') { resetTiroTimer(); return; }
    if (!keyAllowed(n)) return;
    setInput(prev => (prev + n).slice(-4));
  }
  function pressMinus() {
    if (mode === 'tiro') { resetTiroTimer(); return; }
    if (!keyAllowed('-')) return;
    setNegative(p => !p);
  }
  function pressC() {
    if (mode === 'tiro') { resetTiroTimer(); return; }
    setInput(''); setNegative(false);
  }
  function getVal() {
    const n = parseInt(input) || 0;
    return negative ? -n : n;
  }
  function addTo(player: 1 | 2) {
    if (mode === 'tiro') { resetTiroTimer(); return; }
    const val = getVal();
    if (val === 0) return;
    buzz(true);
    setActionHistory(prev => [
      { score1, score2, match1, match2, lastTiro1, lastTiro2, tiroHistory },
      ...prev,
    ].slice(0, 30));
    if (mode === 'score') {
      if (player === 1) {
        setScore1(p => p + val);
        setLastTiro1(val);
      } else {
        setScore2(p => p + val);
        setLastTiro2(val);
      }
      setTiroHistory(p => [{ player, value: val }, ...p]);
    } else {
      if (player === 1) setMatch1(p => Math.max(0, p + val));
      else setMatch2(p => Math.max(0, p + val));
    }
    setInput(''); setNegative(false);
  }
  function pressT() {
    if (mode === 'tiro') {
      const next = tiroIndex + 1;
      if (next >= tiroHistory.length) { setMode('score'); setTiroIndex(0); }
      else { setTiroIndex(next); resetTiroTimer(); }
    } else {
      if (tiroHistory.length === 0) return;
      setMode('tiro'); setTiroIndex(0); resetTiroTimer();
    }
  }
  function pressM() {
    setMode(p => p === 'match' ? 'score' : 'match');
    setInput(''); setNegative(false);
  }
  function pressReset() {
    if (isTablet) { setShowResetModal(true); return; }
    Alert.alert('RESET', mode === 'match' ? 'Azzera i match vinti?' : 'Azzera il punteggio?', [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Azzera', style: 'destructive', onPress: doResetConfirmed }
    ]);
  }
  function doResetConfirmed() {
    if (mode === 'match') { setMatch1(0); setMatch2(0); }
    else { setScore1(0); setScore2(0); setLastTiro1(0); setLastTiro2(0); setTiroHistory([]); }
    setInput(''); setNegative(false);
    setShowResetModal(false);
  }

  // ─── Editing nomi ─────────────────────────────────────

  function startEditName(player: 1 | 2) {
    setEditText(player === 1 ? player1Name : player2Name);
    setEditingName(player);
  }
  function confirmEditName() {
    if (editingName === 1) { setPlayer1Name(editText.toUpperCase() || 'GIOCATORE 1'); setPlayer1Id(null); }
    if (editingName === 2) { setPlayer2Name(editText.toUpperCase() || 'GIOCATORE 2'); setPlayer2Id(null); }
    setEditingName(null);
    setCountElo(false);
  }

  async function openPicker(player: 1 | 2) {
    setShowPicker(player);
    setMemberSearch('');
    if (!clubId) return;
    setLoadingMembers(true);
    const res = await fetchClubRanking(clubId);
    if (res.ok && res.data) setClubMembers(res.data.ranking || []);
    setLoadingMembers(false);
  }
  function pickMember(player: 1 | 2, member: any) {
    const baseName = member.users?.nickname ?? 'GIOCATORE';
    const category = member.users?.category ?? null;
    const name = (category ? `${baseName} (${category})` : baseName).toUpperCase();
    if (player === 1) { setPlayer1Name(name); setPlayer1Id(member.user_id); }
    else { setPlayer2Name(name); setPlayer2Id(member.user_id); }
    setShowPicker(null);
  }
  const filteredMembers = clubMembers.filter(m =>
    (m.users?.nickname ?? '').toLowerCase().includes(memberSearch.toLowerCase())
  );

  // ─── Fine partita ─────────────────────────────────────

  function pressFinish() {
    setShowFinishModal(true);
  }

  async function confirmFinish() {
    setSubmitting(true);

    endLiveSession();
    if (sessionIdRef.current) {
      const finalStatus = { status: 'finished', player1_score: score1, player2_score: score2 };
      patchScoreboardSession(sessionIdRef.current, finalStatus).then(res => {
        if (!res.ok) {
          setTimeout(() => patchScoreboardSession(sessionIdRef.current!, finalStatus), 3000);
        }
      });
    }
    disconnectLive();

    if (countElo && bothAreClubMembers && clubId) {
      const res = await postClubMatch(clubId, player2Id!, match1, match2, 'standard');
      if (Platform.OS !== 'web') {
        try {
          db.execSync(`CREATE TABLE IF NOT EXISTS official_matches_local (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            club_id TEXT, opponent_id TEXT, opponent_name TEXT,
            my_matches INTEGER, opponent_matches INTEGER,
            synced INTEGER, created_at TEXT
          );`);
          db.runSync(
            `INSERT INTO official_matches_local (club_id, opponent_id, opponent_name, my_matches, opponent_matches, synced, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [clubId, player2Id, player2Name, match1, match2, res.ok ? 1 : 0, new Date().toISOString()]
          );
        } catch {}
      }

      setSubmitting(false);
      setShowFinishModal(false);

      if (res.ok) {
        Alert.alert('Partita LIVE conclusa', `Risultato ${match1}-${match2} inviato per l'ELO.`, [{ text: 'OK', onPress: onBack }]);
      } else {
        Alert.alert('Partita conclusa', 'Salvata in locale, non inviata per ELO (errore di rete).', [{ text: 'OK', onPress: onBack }]);
      }
    } else {
      setSubmitting(false);
      setShowFinishModal(false);
      Alert.alert('Partita LIVE conclusa', `Risultato finale: ${player1Name} ${match1} — ${match2} ${player2Name}`, [{ text: 'OK', onPress: onBack }]);
    }
  }

  function skipFinish() {
    setShowFinishModal(false);
    endLiveSession();
    if (sessionIdRef.current) {
      const finalStatus = { status: 'finished', player1_score: score1, player2_score: score2 };
      patchScoreboardSession(sessionIdRef.current, finalStatus);
    }
    disconnectLive();
    onBack();
  }

  const tiro = mode === 'tiro' ? tiroHistory[tiroIndex] : null;
  const big1 = mode === 'match' ? match1 : tiro ? (tiro.player === 1 ? tiro.value : null) : score1;
  const big2 = mode === 'match' ? match2 : tiro ? (tiro.player === 2 ? tiro.value : null) : score2;

  // Effetto "pop" sul punteggio che cambia (solo grafica)
  const pulse1 = useRef(new Animated.Value(1)).current;
  const pulse2 = useRef(new Animated.Value(1)).current;
  const prevBig = useRef<{ a: number | null; b: number | null } | null>(null);
  useEffect(() => {
    const prev = prevBig.current;
    prevBig.current = { a: big1, b: big2 };
    if (!prev) return;
    if (prev.a !== big1) popScore(pulse1);
    if (prev.b !== big2) popScore(pulse2);
  }, [big1, big2]);
  const inputDisplay = (negative && input ? '−' : '') + (input || '');

  const topSafe = Math.max(insets.top, 12);
  const bottomSafe = Math.max(insets.bottom, 12);
  const leftSafe = Math.max(insets.left, 8);
  const rightSafe = Math.max(insets.right, 8);

  return (
    <View style={[s.root, { paddingLeft: leftSafe, paddingRight: rightSafe }]}>

      {/* EDIT NAME MODAL */}
      <Modal visible={editingName !== null} transparent animationType="fade">
        <View style={s.finishModalBg}>
          <View style={s.finishModalBox}>
            <Text style={s.finishModalTitle}>NOME GIOCATORE</Text>
            <TextInput
              style={s.nameInput}
              value={editText}
              onChangeText={setEditText}
              autoCapitalize="characters"
              autoFocus
            />
            <View style={s.finishModalButtons}>
              <Btn style={s.finishModalCancel} onPress={() => setEditingName(null)}>
                <Text style={s.finishModalCancelTxt}>ANNULLA</Text>
              </Btn>
              <Btn style={s.finishModalConfirm} onPress={confirmEditName}>
                <Text style={s.finishModalConfirmTxt}>OK</Text>
              </Btn>
            </View>
          </View>
        </View>
      </Modal>

      {/* PICKER CIRCOLO MODAL */}
      <Modal visible={showPicker !== null} transparent animationType="fade">
        <View style={s.finishModalBg}>
          <View style={s.pickerBox}>
            <Text style={s.pickerTitle}>SCEGLI DAL CIRCOLO</Text>
            <View style={s.pickerSearch}>
              <TextInput
                style={s.pickerSearchInput}
                placeholder="Cerca giocatore..."
                placeholderTextColor="#6b7280"
                value={memberSearch}
                onChangeText={setMemberSearch}
                autoCapitalize="none"
              />
            </View>
            {loadingMembers ? (
              <ActivityIndicator color="white" style={{ marginVertical: 20 }} />
            ) : (
              <View style={s.pickerListRow}>
                <FlatList
                  ref={pickerListRef}
                  data={filteredMembers}
                  keyExtractor={item => item.user_id}
                  style={s.pickerList}
                  showsVerticalScrollIndicator={false}
                  onScroll={e => { pickerScrollOffset.current = e.nativeEvent.contentOffset.y; }}
                  scrollEventThrottle={16}
                  renderItem={({ item }) => (
                    <Btn style={s.memberRow} onPress={() => pickMember(showPicker!, item)}>
                      <Text style={s.memberName}>
                        {(item.users?.nickname ?? 'Giocatore').toUpperCase()}
                        {!!item.users?.category && <Text style={s.memberCategory}> ({item.users.category.toUpperCase()})</Text>}
                      </Text>
                      <Text style={s.memberElo}>{item.points ?? 1000} ELO</Text>
                    </Btn>
                  )}
                  ListEmptyComponent={<Text style={s.pickerEmpty}>Nessun membro trovato</Text>}
                />
                <View style={s.scrollBar}>
                  <Btn
                    style={s.scrollBtn}
                    onPressIn={() => {
                      pickerScrollInterval.current = setInterval(() => {
                        pickerScrollOffset.current = Math.max(0, pickerScrollOffset.current - 40);
                        pickerListRef.current?.scrollToOffset({ offset: pickerScrollOffset.current, animated: false });
                      }, 80);
                    }}
                    onPressOut={() => { if (pickerScrollInterval.current) { clearInterval(pickerScrollInterval.current); pickerScrollInterval.current = null; } }}
                  >
                    <Text style={s.scrollBtnTxt}>▲</Text>
                  </Btn>
                  <View style={s.scrollTrack} />
                  <Btn
                    style={s.scrollBtn}
                    onPressIn={() => {
                      pickerScrollInterval.current = setInterval(() => {
                        pickerScrollOffset.current += 40;
                        pickerListRef.current?.scrollToOffset({ offset: pickerScrollOffset.current, animated: false });
                      }, 80);
                    }}
                    onPressOut={() => { if (pickerScrollInterval.current) { clearInterval(pickerScrollInterval.current); pickerScrollInterval.current = null; } }}
                  >
                    <Text style={s.scrollBtnTxt}>▼</Text>
                  </Btn>
                </View>
              </View>
            )}
            <Btn style={s.pickerCloseBtn} onPress={() => setShowPicker(null)}>
              <Text style={s.pickerCloseTxt}>ESCI</Text>
            </Btn>
          </View>
        </View>
      </Modal>

      {/* RESET MODAL */}
      <Modal visible={showResetModal} transparent animationType="fade">
        <View style={s.resetModalBg}>
          <View style={s.resetModalBox}>
            <Text style={s.resetModalIcon}>⚠️</Text>
            <Text style={s.resetModalTitle}>RESET</Text>
            <Text style={s.resetModalMsg}>
              {mode === 'match' ? 'Azzerare i MATCH vinti?' : 'Azzerare il PUNTEGGIO?'}
            </Text>
            <View style={s.resetModalButtons}>
              <Btn style={s.resetModalCancel} onPress={() => setShowResetModal(false)}>
                <Text style={s.resetModalCancelTxt}>ANNULLA</Text>
              </Btn>
              <Btn style={s.resetModalConfirm} onPress={doResetConfirmed}>
                <Text style={s.resetModalConfirmTxt}>AZZERA</Text>
              </Btn>
            </View>
          </View>
        </View>
      </Modal>

      {/* FINISH MODAL */}
      <Modal visible={showFinishModal} transparent animationType="fade">
        <View style={s.finishModalBg}>
          <View style={s.finishModalBox}>
            <Text style={s.finishModalTitle}>FINE PARTITA LIVE</Text>
            <Text style={s.finishModalMsg}>
              <Text style={leftIsWhite ? s.finishNameWhite : s.finishNameYellow}>{player1Name}</Text>
              <Text style={s.finishModalMsg}> {match1} — {match2} </Text>
              <Text style={leftIsWhite ? s.finishNameYellow : s.finishNameWhite}>{player2Name}</Text>
            </Text>
            <Text style={s.finishModalSub}>
              {countElo && bothAreClubMembers
                ? "Il risultato verrà inviato al circolo per l'ELO."
                : 'Solo per overlay/streaming — nessun impatto ELO.'}
            </Text>
            <View style={s.finishModalButtons}>
              <Btn style={s.finishModalCancel} onPress={() => setShowFinishModal(false)} disabled={submitting}>
                <Text style={s.finishModalCancelTxt}>ANNULLA</Text>
              </Btn>
              <Btn style={s.finishModalConfirm} onPress={confirmFinish} disabled={submitting}>
                {submitting ? <ActivityIndicator color="#000" /> : <Text style={s.finishModalConfirmTxt}>CONFERMA</Text>}
              </Btn>
            </View>
            <Btn style={s.exitNoSaveBtn} onPress={skipFinish} disabled={submitting}>
              <Text style={s.exitNoSaveBtnTxt}>ESCI SENZA REGISTRARE LA PARTITA</Text>
            </Btn>
          </View>
        </View>
      </Modal>

      {isTablet ? (
        <>
          {/* COLONNA SINISTRA — PLAYER 1 */}
          <View style={[s.colSide, { paddingTop: topSafe, paddingBottom: bottomSafe }]}>
            <View style={s.nameRow}>
              <Btn onPress={() => startEditName(1)} style={{ flex: 1 }}>
                <Text style={s.nameLabel} numberOfLines={1}>{player1Name} ✎</Text>
              </Btn>
              <Btn style={s.selectBtn} onPress={() => openPicker(1)}>
                <Text style={s.selectBtnTxt}>SELEZIONA</Text>
              </Btn>
            </View>
            <Animated.View style={[s.scoreCard, leftIsWhite ? s.scoreCardW : s.scoreCardY, { transform: [{ scale: pulse1 }] }]}>
              <View style={s.matchControlRow}>
                <Btn style={[s.matchAdjBtn, !leftIsWhite && s.matchAdjBtnY]} onPress={() => setMatch1(p => Math.max(0, p - 1))}>
                  <Text style={[s.matchAdjTxt, !leftIsWhite && s.matchAdjTxtY]}>−</Text>
                </Btn>
                <View style={[s.miniMatchBadge, leftIsWhite ? s.miniMatchBadgeW : s.miniMatchBadgeY]}>
                  <Text style={s.miniMatchBadgeTxt}>{match1}</Text>
                </View>
                <Btn style={[s.matchAdjBtn, !leftIsWhite && s.matchAdjBtnY]} onPress={() => setMatch1(p => p + 1)}>
                  <Text style={[s.matchAdjTxt, !leftIsWhite && s.matchAdjTxtY]}>+</Text>
                </Btn>
              </View>
              {big1 !== null
                ? <Text style={[leftIsWhite ? s.scoreW : s.scoreY, mode === 'match' && matchNum.blue]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.3}>{big1}</Text>
                : <Text style={s.scoreEmpty}>—</Text>}
              <View style={s.ultimoTiroInner}>
                <Text style={[s.ultimoTiroLabel, !leftIsWhite && s.ultimoTiroLabelY]}>ULTIMO TIRO</Text>
                <Text style={[s.ultimoTiroVal, !leftIsWhite && s.ultimoTiroValY]}>{lastTiro1}</Text>
              </View>
            </Animated.View>
            <Btn style={leftIsWhite ? s.assegnaBtnW : s.assegnaBtnY} onPress={() => addTo(1)}>
              <GlossyOverlay radius={14} />
              <Text style={leftIsWhite ? s.assegnaPlusW : s.assegnaPlusY}>+</Text>
              <Text style={leftIsWhite ? s.assegnaBtnWTxt : s.assegnaBtnYTxt} numberOfLines={1}>ASSEGNA PUNTI A {player1Name}</Text>
            </Btn>
            <AdBanner style={s.adFrame} />
          </View>

          {/* COLONNA CENTRALE */}
          <View style={[s.colCenterNew, { paddingTop: topSafe, paddingBottom: bottomSafe }]}>
            <Text style={s.gameTitle}>PARTITA LIVE</Text>
            <View style={s.tableInfoNew}>
              <Text style={s.tableNameNew}>{billiardName}</Text>
              {!!billiardCode && <Text style={s.tableCodeNew}>{billiardCode}</Text>}
            </View>

            <View style={s.puntiRow}>
              <View style={[s.puntiBox, { flex: 1 }]}>
                <Text style={s.puntiLabel}>PUNTI DA ASSEGNARE:</Text>
                <Text style={[s.puntiVal, negative && s.puntiValNeg]}>{inputDisplay || '0'}</Text>
              </View>
              <Btn style={s.invertBtn} onPress={() => setWhitePlayer(p => p === 1 ? 2 : 1)}>
                <Text style={s.invertBtnTxt}>INVERTI</Text>
              </Btn>
            </View>

            <View style={s.keypadFlex}>
              {[['1','2','3'],['4','5','6'],['7','8','9']].map((row, ri) => (
                <View key={ri} style={s.keyRowFlex}>
                  {row.map(k => (
                    <Btn key={k} style={s.keyFlex} onPress={() => pressNum(k)}>
                      <GlossyOverlay radius={12} />
                      <Text style={s.keyFlexTxt}>{k}</Text>
                    </Btn>
                  ))}
                </View>
              ))}
              <View style={s.keyRowFlex}>
                <Btn style={[s.keyFlex, negative && s.keyActive]} onPress={pressMinus}>
                  <GlossyOverlay radius={12} />
                  <Text style={s.keyFlexTxt}>-</Text>
                </Btn>
                <Btn style={s.keyFlex} onPress={() => pressNum('0')}>
                  <GlossyOverlay radius={12} />
                  <Text style={s.keyFlexTxt}>0</Text>
                </Btn>
                <Btn style={s.keyFlex} onPress={pressC}>
                  <GlossyOverlay radius={12} />
                  <Text style={s.keyFlexTxt}>C</Text>
                </Btn>
              </View>
            </View>

            <View style={s.rmtRowFull}>
              <Btn style={s.rmtBtnR} onPress={pressReset}>
                <GlossyOverlay radius={14} />
                <Text style={s.rmtBtnTxt}>RESET</Text>
              </Btn>
              <Btn style={[s.rmtBtnM, mode === 'match' && s.rmtBtnActive]} onPress={pressM}>
                <GlossyOverlay radius={14} />
                <Text style={s.rmtBtnTxt}>MATCH</Text>
              </Btn>
              <Btn style={[s.rmtBtnT, mode === 'tiro' && s.rmtBtnActive]} onPress={pressT}>
                <GlossyOverlay radius={14} />
                <Text style={s.rmtBtnTxt}>TIRI</Text>
              </Btn>
            </View>

            <Btn style={s.undoBtn} onPress={pressUndo} disabled={actionHistory.length === 0}>
              <GlossyOverlay radius={12} />
              <Text style={[s.undoBtnTxt, actionHistory.length === 0 && s.undoBtnTxtDisabled]}>
                <Text style={[s.undoBtnIcon, actionHistory.length === 0 && s.undoBtnTxtDisabled]}>↺</Text>
                {' '}ANNULLA ULTIMA AZIONE
              </Text>
            </Btn>

            {/* Toggle CONTA PER ELO — attivo solo se entrambi scelti dal circolo */}
            <Btn
              style={[s.eloToggle, countElo && bothAreClubMembers && s.eloToggleOn]}
              onPress={() => bothAreClubMembers && setCountElo(v => !v)}
              disabled={!bothAreClubMembers}
            >
              <Text style={[s.eloToggleTxt, !bothAreClubMembers && s.eloToggleTxtOff]}>
                {bothAreClubMembers ? (countElo ? '✓ CONTA PER ELO' : 'CONTA PER ELO') : 'CONTA PER ELO (scegli entrambi dal circolo)'}
              </Text>
            </Btn>
          </View>

          {/* COLONNA DESTRA — PLAYER 2 */}
          <View style={[s.colSide, { paddingTop: topSafe, paddingBottom: bottomSafe }]}>
            <View style={s.nameRow}>
              <Btn onPress={() => startEditName(2)} style={{ flex: 1 }}>
                <Text style={[s.nameLabel, leftIsWhite && s.nameLabelY]} numberOfLines={1}>{player2Name} ✎</Text>
              </Btn>
              <Btn style={s.selectBtn} onPress={() => openPicker(2)}>
                <Text style={s.selectBtnTxt}>SELEZIONA</Text>
              </Btn>
            </View>
            <Animated.View style={[s.scoreCard, leftIsWhite ? s.scoreCardY : s.scoreCardW, { transform: [{ scale: pulse2 }] }]}>
              <View style={s.matchControlRow}>
                <Btn style={[s.matchAdjBtn, leftIsWhite && s.matchAdjBtnY]} onPress={() => setMatch2(p => Math.max(0, p - 1))}>
                  <Text style={[s.matchAdjTxt, leftIsWhite && s.matchAdjTxtY]}>−</Text>
                </Btn>
                <View style={[s.miniMatchBadge, leftIsWhite ? s.miniMatchBadgeY : s.miniMatchBadgeW]}>
                  <Text style={s.miniMatchBadgeTxt}>{match2}</Text>
                </View>
                <Btn style={[s.matchAdjBtn, leftIsWhite && s.matchAdjBtnY]} onPress={() => setMatch2(p => p + 1)}>
                  <Text style={[s.matchAdjTxt, leftIsWhite && s.matchAdjTxtY]}>+</Text>
                </Btn>
              </View>
              {big2 !== null
                ? <Text style={[leftIsWhite ? s.scoreY : s.scoreW, mode === 'match' && matchNum.blue]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.3}>{big2}</Text>
                : <Text style={s.scoreEmpty}>—</Text>}
              <View style={s.ultimoTiroInner}>
                <Text style={[s.ultimoTiroLabel, leftIsWhite && s.ultimoTiroLabelY]}>ULTIMO TIRO</Text>
                <Text style={[s.ultimoTiroVal, leftIsWhite && s.ultimoTiroValY]}>{lastTiro2}</Text>
              </View>
            </Animated.View>
            <Btn style={leftIsWhite ? s.assegnaBtnY : s.assegnaBtnW} onPress={() => addTo(2)}>
              <GlossyOverlay radius={14} />
              <Text style={leftIsWhite ? s.assegnaPlusY : s.assegnaPlusW}>+</Text>
              <Text style={leftIsWhite ? s.assegnaBtnYTxt : s.assegnaBtnWTxt} numberOfLines={1}>ASSEGNA PUNTI A {player2Name}</Text>
            </Btn>
            <View style={s.clubLogoSlotTall}>
              {clubLogo ? (
                <Image source={{ uri: clubLogo }} style={s.clubLogoImgNew} resizeMode="contain" />
              ) : (
                <View style={s.clubLogoPlaceholderBox}>
                  <Text style={s.clubLogoPlaceholderTxt}>🏆</Text>
                </View>
              )}
            </View>
            <Btn style={s.terminaBtn} onPress={pressFinish}>
              <GlossyOverlay radius={12} />
              <Text style={s.terminaBtnTxt}>FINE PARTITA LIVE</Text>
            </Btn>
          </View>
        </>
      ) : (
      <>
      {/* ======= COLONNA SINISTRA (TELEFONO) ======= */}
      <View style={[s.colSide, { paddingTop: topSafe, paddingBottom: bottomSafe }]}>
        <View style={s.nameRowPhone}>
          <Btn style={{ flexShrink: 1 }} onPress={() => startEditName(1)}>
            <Text style={s.playerName} numberOfLines={1}>{player1Name} ✎</Text>
          </Btn>
          <Btn style={s.selectBtnPhone} onPress={() => openPicker(1)}>
            <Text style={s.selectBtnTxt}>SELEZIONA</Text>
          </Btn>
        </View>
        <Animated.View style={[s.scoreBox, s.scoreBoxBlack, s.scoreBorderW, { transform: [{ scale: pulse1 }] }]}>
          {big1 !== null ? <Text style={[s.scoreW, mode === 'match' && matchNum.blue]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.3}>{big1}</Text> : <Text style={s.scoreEmpty}>—</Text>}
        </Animated.View>
        <View style={s.under}>
          <View style={s.lastCol}>
            <Text style={s.lastLabel}>ULTIMO TIRO</Text>
            <Text style={s.lastVal}>{lastTiro1}</Text>
          </View>
          <Btn style={s.circleW} onPress={() => addTo(1)}>
            <Text style={s.circleTxt}>+</Text>
          </Btn>
        </View>
        <AdBanner style={s.adBanner} />
      </View>

      {/* ======= COLONNA CENTRALE (TELEFONO) ======= */}
      <View style={[s.colCenter, { paddingTop: topSafe, paddingBottom: bottomSafe }]}>
        <View style={s.tableInfo}>
          <Text style={s.tableName}>{billiardName}</Text>
          {!!billiardCode && <Text style={s.tableCode}>{billiardCode}</Text>}
        </View>

        <View style={s.matchRow}>
          <View style={[s.matchBox, s.matchBoxW]}><Text style={s.matchNum}>{match1}</Text></View>
          <Image source={require('../../assets/logosmall.png')} style={s.matchLogo} resizeMode="contain" />
          <View style={[s.matchBox, s.matchBoxY]}><Text style={s.matchNum}>{match2}</Text></View>
        </View>

        <View style={s.display}>
          <Text style={[s.displayTxt, negative && s.displayTxtNeg]}>{inputDisplay || ' '}</Text>
        </View>

        <View style={s.keypadWrap}>
          <View style={s.keypad}>
            {[['1','2','3'],['4','5','6'],['7','8','9']].map((row, ri) => (
              <View key={ri} style={s.keyRow}>
                {row.map(k => (
                  <Btn key={k} style={s.key} onPress={() => pressNum(k)}>
                    <Text style={s.keyTxt}>{k}</Text>
                  </Btn>
                ))}
              </View>
            ))}
            <View style={s.keyRow}>
              <Btn style={[s.key, negative && s.keyActive]} onPress={pressMinus}>
                <Text style={s.keyTxt}>-</Text>
              </Btn>
              <Btn style={s.key} onPress={() => pressNum('0')}>
                <Text style={s.keyTxt}>0</Text>
              </Btn>
              <Btn style={s.key} onPress={pressC}>
                <Text style={s.keyTxt}>C</Text>
              </Btn>
            </View>
          </View>
        </View>

        <Btn
          style={[s.eloToggle, countElo && bothAreClubMembers && s.eloToggleOn]}
          onPress={() => bothAreClubMembers && setCountElo(v => !v)}
          disabled={!bothAreClubMembers}
        >
          <Text style={[s.eloToggleTxt, !bothAreClubMembers && s.eloToggleTxtOff]}>
            {bothAreClubMembers ? (countElo ? '✓ CONTA PER ELO' : 'CONTA PER ELO') : 'CONTA PER ELO (scegli entrambi)'}
          </Text>
        </Btn>
      </View>

      {/* ======= COLONNA DESTRA (TELEFONO) ======= */}
      <View style={[s.colSide, { paddingTop: topSafe, paddingBottom: bottomSafe }]}>
        <View style={s.nameRowPhone}>
          <Btn style={s.selectBtnPhone} onPress={() => openPicker(2)}>
            <Text style={s.selectBtnTxt}>SELEZIONA</Text>
          </Btn>
          <Btn style={{ flexShrink: 1 }} onPress={() => startEditName(2)}>
            <Text style={[s.playerName, s.playerNameY]} numberOfLines={1}>{player2Name} ✎</Text>
          </Btn>
        </View>
        <Animated.View style={[s.scoreBox, s.scoreBoxBlack, s.scoreBorderY, { transform: [{ scale: pulse2 }] }]}>
          {big2 !== null ? <Text style={[s.scoreY, mode === 'match' && matchNum.blue]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.3}>{big2}</Text> : <Text style={s.scoreEmpty}>—</Text>}
        </Animated.View>
        <View style={s.under}>
          <Btn style={s.circleY} onPress={() => addTo(2)}>
            <Text style={s.circleTxt}>+</Text>
          </Btn>
          <View style={[s.lastCol, { alignItems: 'flex-end' }]}>
            <Text style={[s.lastLabel, s.lastLabelY]}>ULTIMO TIRO</Text>
            <Text style={[s.lastVal, s.lastValY]}>{lastTiro2}</Text>
          </View>
        </View>

        <View style={s.rmtWrap}>
          <View style={s.rmtRow}>
            <Btn style={s.btnR} onPress={pressReset}>
              <Text style={s.rmtTxt}>R</Text>
            </Btn>
            <Btn style={[s.btnM, mode === 'match' && s.btnActive]} onPress={pressM}>
              <Text style={s.rmtTxt}>M</Text>
            </Btn>
            <Btn style={[s.btnT, mode === 'tiro' && s.btnActive]} onPress={pressT}>
              <Text style={s.rmtTxt}>T</Text>
            </Btn>
            <Btn style={s.btnExit} onPress={onBack}>
              <Text style={s.btnExitTxt}>➜</Text>
            </Btn>
          </View>
          <Btn style={s.finishBtn} onPress={pressFinish}>
            <Text style={s.finishBtnTxt}>FINE PARTITA LIVE</Text>
          </Btn>
        </View>
      </View>
      </>
      )}

    </View>
  );
}

// ── Feedback tattile e grafico (nessun audio) ──
// Vibrazione leggera alla pressione; se il dispositivo non la supporta viene ignorata.
function buzz(strong = false) {
  if (Platform.OS === 'web') return;
  try {
    Haptics.impactAsync(strong ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  } catch {}
}

// Effetto "tasto schiacciato": il pulsante si rimpicciolisce e si scurisce finché è premuto.
const pressFx = StyleSheet.create({
  down: { transform: [{ scale: 0.93 }], opacity: 0.78 },
});

function Btn({ style, onPressIn, children, ...rest }: React.ComponentProps<typeof Pressable>) {
  return (
    <Pressable
      {...rest}
      onPressIn={(e) => { buzz(); onPressIn?.(e); }}
      style={(st) => [typeof style === 'function' ? style(st) : style, st.pressed && pressFx.down]}
    >
      {children as React.ReactNode}
    </Pressable>
  );
}

// "Pop" del riquadro punteggio quando il valore cambia (solo grafica).
function popScore(v: Animated.Value) {
  v.stopAnimation();
  v.setValue(1);
  Animated.sequence([
    Animated.timing(v, { toValue: 1.04, duration: 90, useNativeDriver: true }),
    Animated.spring(v, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }),
  ]).start();
}

// Numero grande dei match (tasto MATCH premuto): azzurro come il tasto, per entrambi i giocatori.
const matchNum = StyleSheet.create({
  blue: { color: '#3ba7e8' },
});

// Tempo minimo tra due pressioni della stessa cifra (ms): evita il doppio inserimento per rimbalzo del touch.
const KEY_DEBOUNCE_MS = 120;

function GlossyOverlay({ radius }: { radius: number }) {
  return (
    <>
      <LinearGradient
        colors={['rgba(255,255,255,0.7)', 'rgba(255,255,255,0.18)', 'rgba(255,255,255,0)']}
        locations={[0, 0.55, 1]}
        style={{
          position: 'absolute',
          top: 0, left: 0, right: 0,
          height: '58%',
          borderTopLeftRadius: radius,
          borderTopRightRadius: radius,
        }}
        pointerEvents="none"
      />
      <LinearGradient
        colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.22)']}
        style={{
          position: 'absolute',
          bottom: 0, left: 0, right: 0,
          height: '42%',
          borderBottomLeftRadius: radius,
          borderBottomRightRadius: radius,
        }}
        pointerEvents="none"
      />
    </>
  );
}

// ═══════════════════════════════════════════════════════════════
// STILI TABLET
// ═══════════════════════════════════════════════════════════════
const tabletStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#1C2623', flexDirection: 'row', paddingHorizontal: 12, gap: 12 },

  colSide: { flex: 1.58, gap: 8 },
  colCenterNew: { flex: 1, gap: 6, alignItems: 'center', justifyContent: 'flex-start' },

  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 28 },
  nameLabel: { color: 'white', fontSize: 20, fontWeight: '900', letterSpacing: 1, textAlign: 'center', height: 28 },
  nameLabelY: { color: '#D9A404' },
  selectBtn: { backgroundColor: '#d4d4d4', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  selectBtnTxt: { color: '#000', fontSize: 10, fontWeight: '900', letterSpacing: 0.5 },

  tableInfoNew: { alignItems: 'center', marginTop: 0 },
  tableNameNew: { color: 'white', fontSize: 16, fontWeight: '900', letterSpacing: 2 },
  tableCodeNew: { color: '#0ea5e9', fontSize: 13, fontWeight: '700', letterSpacing: 1 },

  scoreCard: {
    height: '55%', borderRadius: 24, backgroundColor: '#1c2623', alignItems: 'center', justifyContent: 'center',
    borderWidth: 3, overflow: 'hidden', paddingHorizontal: 8, paddingTop: 6,
    width: '99%',
    alignSelf: 'center',
  },
  scoreCardW: { borderColor: 'white' },
  scoreCardY: { borderColor: '#D9A404' },

  matchControlRow: { position: 'absolute', top: 8, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, zIndex: 10 },
  matchAdjBtn: { width: 59, height: 60, borderRadius: 10, backgroundColor: '#1C2623', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'white' },
  matchAdjBtnY: { borderColor: '#D9A404' },
  matchAdjTxt: { color: 'white', fontSize: 47, fontWeight: '900', lineHeight: 50 },
  matchAdjTxtY: { color: '#c19408' },
  miniMatchBadge: { minWidth: 60, paddingHorizontal: 29, paddingVertical: 11, borderRadius: 14 },
  miniMatchBadgeW: { backgroundColor: 'white' },
  miniMatchBadgeY: { backgroundColor: '#D9A404' },
  miniMatchBadgeTxt: { color: '#1C2623', fontSize: 53, fontWeight: '900', textAlign: 'center' },

  scoreW: { color: 'white', fontSize: 446, fontFamily: 'BebasNeue', lineHeight: 446, includeFontPadding: false, top: 30, position: 'relative' },
  scoreY: { color: '#D9A404', fontSize: 446, fontFamily: 'BebasNeue', lineHeight: 446, includeFontPadding: false, top: 30, position: 'relative' },
  scoreEmpty: { color: '#333', fontSize: 60, fontWeight: '900' },

  ultimoTiroInner: {
    position: 'absolute', bottom: 10, left: 16, right: 16,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.15)', paddingTop: 12,
  },
  ultimoTiroLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 13, fontWeight: '800', letterSpacing: 1 },
  ultimoTiroLabelY: { color: '#D9A404' },
  ultimoTiroVal: { color: 'white', fontSize: 34, fontWeight: '900' },
  ultimoTiroValY: { color: '#D9A404' },

  assegnaBtnW: {
    height: 100, borderRadius: 14, backgroundColor: '#f0f0f0', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.14)', paddingHorizontal: 8,
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.32, shadowRadius: 6,
  },
  assegnaPlusW: { color: '#000', fontSize: 48, fontWeight: '900', lineHeight: 48 },
  assegnaBtnWTxt: { color: '#000', fontSize: 27, fontWeight: '900', letterSpacing: 0.3, flexShrink: 1 },
  assegnaBtnY: {
    height: 100, borderRadius: 14, backgroundColor: '#D9A404', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)', paddingHorizontal: 8,
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 6,
  },
  assegnaPlusY: { color: '#000', fontSize: 48, fontWeight: '900', lineHeight: 48 },
  assegnaBtnYTxt: { color: '#000', fontSize: 27, fontWeight: '900', letterSpacing: 0.3, flexShrink: 1 },

  adFrame: {
    flex: 1, minHeight: 70, borderRadius: 16, borderWidth: 2, borderColor: 'rgba(255,255,255,0.25)',
    overflow: 'hidden', backgroundColor: '#1c2623',
  },

  clubLogoSlotTall: { flex: 1, minHeight: 84 },
  clubLogoImgNew: { flex: 1, width: '100%', borderRadius: 16, backgroundColor: 'white' },
  clubLogoPlaceholderBox: { flex: 1, borderRadius: 16, backgroundColor: '#1c2623', borderWidth: 2, borderColor: 'rgba(255,255,255,0.15)', borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  clubLogoPlaceholderTxt: { fontSize: 32, opacity: 0.3 },

  terminaBtn: {
    width: '100%', height: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    backgroundColor: '#950e0e', borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)',
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 6,
  },
  terminaBtnTxt: { color: 'white', fontSize: 13, fontWeight: '900', letterSpacing: 1 },

  gameTitle: { color: 'white', fontSize: 24, fontWeight: '900', letterSpacing: 3, marginTop: 0, transform: [{ scaleX: 1.06 }] },

  puntiRow: { width: '100%', flexDirection: 'row', gap: 8 },
  puntiBox: {
    borderRadius: 14, borderWidth: 2, borderColor: '#2D736C', backgroundColor: '#1C2623',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 14,
  },
  puntiLabel: { color: 'white', fontSize: 21, fontWeight: '800', letterSpacing: 0.3 },
  puntiVal: { color: '#ffffff', fontSize: 52, fontWeight: '900' },
  puntiValNeg: { color: '#ef4444' },

  invertBtn: {
    width: 72, borderRadius: 14, backgroundColor: '#4b5563', borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)',
    alignItems: 'center', justifyContent: 'center',
    elevation: 4, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, shadowRadius: 4,
  },
  invertBtnTxt: { color: 'white', fontSize: 12, fontWeight: '900', letterSpacing: 0.5 },

  keypadFlex: { width: '100%', flex: 1, gap: 6 },
  keyRowFlex: { flex: 1, flexDirection: 'row', gap: 6 },
  keyFlex: {
    flex: 1, backgroundColor: '#dedede', borderRadius: 19, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.12)',
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.32, shadowRadius: 6,
  },
  keyActive: { backgroundColor: '#fbbf24' },
  keyFlexTxt: { color: '#000', fontSize: 60, fontWeight: '900' },

  rmtRowFull: { width: '100%', flexDirection: 'row', gap: 8, height: 144 },
  rmtBtnR: {
    flex: 1, backgroundColor: '#950e0e', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)',
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 6,
  },
  rmtBtnM: {
    flex: 1, backgroundColor: '#2b7341', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)',
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 6,
  },
  rmtBtnT: {
    flex: 1, backgroundColor: '#2d736c', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)',
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 6,
  },
  rmtBtnActive: { borderWidth: 3, borderColor: 'white' },
  rmtBtnTxt: { color: 'white', fontSize: 27, fontWeight: '900', letterSpacing: 1, textShadowColor: 'rgba(0,0,0,0.35)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },

  undoBtn: {
    width: '100%', height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    backgroundColor: '#666666', borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)',
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 6,
  },
  undoBtnTxt: { color: 'white', fontSize: 11, fontWeight: '900', letterSpacing: 0.5 },
  undoBtnIcon: { fontSize: 18, fontWeight: '900' },
  undoBtnTxtDisabled: { color: 'rgba(255,255,255,0.5)' },

  eloToggle: { width: '100%', backgroundColor: '#1a1a1a', borderRadius: 10, paddingVertical: 10, alignItems: 'center', borderWidth: 1, borderColor: '#333' },
  eloToggleOn: { backgroundColor: '#052e16', borderColor: '#22c55e' },
  eloToggleTxt: { color: '#a3a3a3', fontSize: 10, fontWeight: '900' },
  eloToggleTxtOff: { color: '#525252' },

  resetModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center' },
  resetModalBox: { backgroundColor: '#dc2626', borderRadius: 28, paddingVertical: 36, paddingHorizontal: 40, width: '55%', maxWidth: 520, alignItems: 'center', borderWidth: 4, borderColor: '#fca5a5' },
  resetModalIcon: { fontSize: 56, marginBottom: 8 },
  resetModalTitle: { color: 'white', fontSize: 40, fontWeight: '900', letterSpacing: 4, marginBottom: 12 },
  resetModalMsg: { color: 'white', fontSize: 22, fontWeight: '800', textAlign: 'center', marginBottom: 28, lineHeight: 30 },
  resetModalButtons: { flexDirection: 'row', gap: 16, width: '100%' },
  resetModalCancel: { flex: 1, paddingVertical: 18, borderRadius: 16, borderWidth: 3, borderColor: 'white', alignItems: 'center' },
  resetModalCancelTxt: { color: 'white', fontSize: 18, fontWeight: '900', letterSpacing: 2 },
  resetModalConfirm: { flex: 1, paddingVertical: 18, borderRadius: 16, backgroundColor: 'white', alignItems: 'center' },
  resetModalConfirmTxt: { color: '#dc2626', fontSize: 18, fontWeight: '900', letterSpacing: 2 },

  finishModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', alignItems: 'center', justifyContent: 'center' },
  finishModalBox: { backgroundColor: '#7a1414', borderWidth: 4, borderColor: '#fca5a5', borderRadius: 20, padding: 32, width: '55%', maxWidth: 520, alignItems: 'center' },
  finishModalTitle: { color: 'white', fontSize: 22, fontWeight: '900', letterSpacing: 3, marginBottom: 12 },
  finishModalMsg: { color: 'white', fontSize: 20, fontWeight: '900', marginBottom: 12, textAlign: 'center' },
  finishNameWhite: { color: 'white', fontSize: 20, fontWeight: '900' },
  finishNameYellow: { color: '#f5a623', fontSize: 20, fontWeight: '900' },
  finishModalSub: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '600', textAlign: 'center', lineHeight: 19, marginBottom: 24 },
  finishModalButtons: { flexDirection: 'row', gap: 14, width: '100%' },
  finishModalCancel: { flex: 1, paddingVertical: 16, backgroundColor: 'rgba(0,0,0,0.25)', borderRadius: 14, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
  finishModalCancelTxt: { color: 'white', fontWeight: '900', fontSize: 13, letterSpacing: 1 },
  finishModalConfirm: { flex: 1, paddingVertical: 16, backgroundColor: 'white', borderRadius: 14, alignItems: 'center' },
  finishModalConfirmTxt: { color: '#7a1414', fontWeight: '900', fontSize: 13, letterSpacing: 1 },

  exitNoSaveBtn: { width: '100%', marginTop: 14, paddingVertical: 16, backgroundColor: '#1a0505', borderWidth: 2, borderColor: '#000', borderRadius: 14, alignItems: 'center' },
  exitNoSaveBtnTxt: { color: 'white', fontWeight: '900', fontSize: 13, letterSpacing: 1 },

  nameInput: { width: '100%', backgroundColor: 'rgba(255,255,255,0.9)', borderWidth: 1, borderColor: 'white', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 12, color: '#000', fontSize: 16, fontWeight: '900', textAlign: 'center', marginBottom: 20 },

  pickerBox: {
    backgroundColor: '#0ea5e9', borderRadius: 22, padding: 16,
    width: '70%', maxWidth: 620, maxHeight: '82%', gap: 10,
  },
  pickerTitle: { color: 'white', fontSize: 14, fontWeight: '900', letterSpacing: 2, textAlign: 'center' },
  pickerSearch: { backgroundColor: '#d1d5db', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 9 },
  pickerSearchInput: { color: '#111827', fontSize: 14, fontWeight: '700' },
  pickerListRow: { flexDirection: 'row', gap: 8, flexShrink: 1, flexGrow: 1 },
  pickerList: { flex: 1 },
  pickerEmpty: { color: 'white', textAlign: 'center', paddingVertical: 20, fontSize: 13, opacity: 0.7 },
  memberRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingVertical: 11, paddingHorizontal: 14, marginBottom: 6,
    backgroundColor: 'white', borderRadius: 12,
  },
  memberName: { color: '#111827', fontSize: 14, fontWeight: '800', flexShrink: 1 },
  memberCategory: { color: '#6b7280', fontSize: 11, fontWeight: '700' },
  memberElo: { color: '#0369a1', fontSize: 13, fontWeight: '900', marginLeft: 8 },
  scrollBar: { width: 44, flexDirection: 'column', gap: 4 },
  scrollBtn: { width: 44, height: 44, borderRadius: 10, backgroundColor: '#0284c7', alignItems: 'center', justifyContent: 'center' },
  scrollBtnTxt: { color: 'white', fontSize: 18, fontWeight: '900', lineHeight: 22 },
  scrollTrack: { flex: 1, backgroundColor: 'rgba(0,0,0,0.15)', borderRadius: 10 },
  pickerCloseBtn: { width: '100%', paddingVertical: 13, borderRadius: 12, alignItems: 'center', backgroundColor: '#4b5563' },
  pickerCloseTxt: { color: '#e5e7eb', fontSize: 13, fontWeight: '900', letterSpacing: 1 },

  playerName: { color: 'white', fontSize: 20, fontWeight: '900', letterSpacing: 1, textAlign: 'center' },
  playerNameY: { color: '#f5a623' },

  tableInfo: { alignItems: 'center', marginBottom: 2 },
  tableName: { color: 'white', fontSize: 11, fontWeight: '900', letterSpacing: 2 },
  tableCode: { color: '#0ea5e9', fontSize: 9, fontWeight: '700', letterSpacing: 1 },

  scoreBox: { height: '38%', borderRadius: 16, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', paddingHorizontal: 8, borderWidth: 3 },
  scoreBoxBlack: { backgroundColor: '#1c2623' },
  scoreBorderW: { borderColor: 'white' },
  scoreBorderY: { borderColor: '#D9A404' },

  under: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 64 },
  lastCol: { flex: 1, minWidth: 0 },
  lastLabel: { color: 'white', fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  lastLabelY: { color: '#f5a623' },
  lastVal: { color: 'white', fontSize: 24, fontWeight: '900' },
  lastValY: { color: '#f5a623' },
  circleW: { width: 130, height: '100%', borderRadius: 14, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderWidth: 3, borderColor: '#000' },
  circleY: { width: 130, height: '100%', borderRadius: 14, backgroundColor: '#f5a623', alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderWidth: 3, borderColor: '#000' },
  circleTxt: { color: '#000', fontSize: 30, fontWeight: '900' },

  adBanner: {
    flex: 1, backgroundColor: '#12304d', borderWidth: 2, borderColor: 'rgba(255,255,255,0.2)', borderStyle: 'dashed',
    borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 2,
  },
  adIcon: { fontSize: 19 },
  adText: { color: 'rgba(255,255,255,0.4)', fontSize: 9, fontWeight: '700', letterSpacing: 2 },

  colCenter: { flex: 1, gap: 6, alignItems: 'center' },
  matchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  matchBox: { borderRadius: 16, paddingHorizontal: 20, paddingVertical: 5, minWidth: 68, alignItems: 'center', borderWidth: 3, borderColor: '#000' },
  matchBoxW: { backgroundColor: 'white' },
  matchBoxY: { backgroundColor: '#f5a623' },
  matchNum: { color: '#000', fontSize: 50, fontWeight: '900' },
  matchLabel: { color: 'white', fontSize: 12, fontWeight: '900', letterSpacing: 2 },
  matchLogo: { width: 60, height: 60, marginHorizontal: 2 },

  display: { backgroundColor: '#000', borderRadius: 10, width: '100%', height: 34, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  displayTxt: { color: '#22c55e', fontSize: 20, fontWeight: '900', letterSpacing: 1 },
  displayTxtNeg: { color: '#ef4444' },

  keypadWrap: { width: '100%', alignItems: 'center' },
  keypad: { width: '100%', gap: 6 },
  keyRow: { flexDirection: 'row', gap: 6 },
  key: { flex: 1, aspectRatio: 1.3, maxHeight: 66, backgroundColor: 'white', borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  keyTxt: { color: '#000', fontSize: 44, fontWeight: '900' },

  rmtRowCenter: { flexDirection: 'row', gap: 8, justifyContent: 'center', alignItems: 'center', marginTop: 6 },
  rmtWrap: { flex: 1, justifyContent: 'flex-end', gap: 8 },
  rmtRow: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end', alignItems: 'center' },
  btnR: { width: 90, height: 90, borderRadius: 16, backgroundColor: '#950E0E', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  btnM: { width: 90, height: 90, borderRadius: 16, backgroundColor: '#3ba7e8', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  btnT: { width: 90, height: 90, borderRadius: 16, backgroundColor: '#2D736C', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  btnActive: { borderWidth: 4, borderColor: 'white' },
  rmtTxt: { color: 'white', fontSize: 36, fontWeight: '900' },
  btnExit: { width: 56, height: 56, borderRadius: 12, backgroundColor: '#4a7ba8', alignItems: 'center', justifyContent: 'center' },
  btnExitTxt: { color: 'white', fontSize: 24, fontWeight: '900' },

  finishBtn: { backgroundColor: '#dc2626', borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  finishBtnTxt: { color: 'white', fontSize: 13, fontWeight: '900', letterSpacing: 1 },

  clubLogoBox: { height: 76, backgroundColor: 'white', borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'rgba(255,255,255,0.15)', overflow: 'hidden' },
  clubLogoImg: { width: '85%', height: '85%' },
  clubLogoPlaceholder: { fontSize: 30, opacity: 0.3 },
});

// ── TABLET COMPATTO ── usato quando il lato corto dello schermo è < COMPACT_TABLET_MAX_PX pixel fisici (src/services/deviceProfile.ts).
// Parte come copia di tabletStyles: si modifica con lo Style Designer (profilo "Tablet compatto").
const tabletCompactStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#1C2623', flexDirection: 'row', paddingHorizontal: 12, gap: 12 },

  colSide: { flex: 1.58, gap: 8 },
  colCenterNew: { flex: 1, gap: 6, alignItems: 'center', justifyContent: 'flex-start' },

  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 28 },
  nameLabel: { color: 'white', fontSize: 20, fontWeight: '900', letterSpacing: 1, textAlign: 'center', height: 28 },
  nameLabelY: { color: '#f5a623' },
  selectBtn: { backgroundColor: '#d4d4d4', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  selectBtnTxt: { color: '#000', fontSize: 10, fontWeight: '900', letterSpacing: 0.5 },

  tableInfoNew: { alignItems: 'center', marginTop: 0 },
  tableNameNew: { color: 'white', fontSize: 16, fontWeight: '900', letterSpacing: 2 },
  tableCodeNew: { color: '#0ea5e9', fontSize: 13, fontWeight: '700', letterSpacing: 1 },

  scoreCard: {
    height: '55%', borderRadius: 24, backgroundColor: '#1c2623', alignItems: 'center', justifyContent: 'center',
    borderWidth: 3, overflow: 'hidden', paddingHorizontal: 8, paddingTop: 6,
    width: '99%',
    alignSelf: 'center',
  },
  scoreCardW: { borderColor: 'white' },
  scoreCardY: { borderColor: '#D9A404' },

  matchControlRow: { position: 'absolute', top: 8, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, zIndex: 10 },
  matchAdjBtn: { width: 54, height: 53, borderRadius: 10, backgroundColor: '#1C2623', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'white' },
  matchAdjBtnY: { borderColor: '#D9A404' },
  matchAdjTxt: { color: 'white', fontSize: 47, fontWeight: '900', lineHeight: 50 },
  matchAdjTxtY: { color: '#c19408' },
  miniMatchBadge: { minWidth: 25, paddingHorizontal: 28, paddingVertical: 11, borderRadius: 14 },
  miniMatchBadgeW: { backgroundColor: 'white' },
  miniMatchBadgeY: { backgroundColor: '#D9A404' },
  miniMatchBadgeTxt: { color: '#1C2623', fontSize: 40, fontWeight: '900', textAlign: 'center' },

  scoreW: { color: 'white', fontSize: 301, fontFamily: 'BebasNeue', lineHeight: 301, includeFontPadding: false, top: 20, position: 'relative' },
  scoreY: { color: '#D9A404', fontSize: 301, fontFamily: 'BebasNeue', lineHeight: 301, includeFontPadding: false, top: 20, position: 'relative' },
  scoreEmpty: { color: '#333', fontSize: 60, fontWeight: '900' },

  ultimoTiroInner: {
    position: 'absolute', bottom: 10, left: 16, right: 16,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.15)', paddingTop: 12,
  },
  ultimoTiroLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 13, fontWeight: '800', letterSpacing: 1 },
  ultimoTiroLabelY: { color: '#D9A404' },
  ultimoTiroVal: { color: 'white', fontSize: 34, fontWeight: '900' },
  ultimoTiroValY: { color: '#D9A404' },

  assegnaBtnW: {
    height: 90, borderRadius: 14, backgroundColor: '#f0f0f0', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.14)', paddingHorizontal: 8,
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.32, shadowRadius: 6,
  },
  assegnaPlusW: { color: '#000', fontSize: 46, fontWeight: '900', lineHeight: 46 },
  assegnaBtnWTxt: { color: '#000', fontSize: 18, fontWeight: '900', letterSpacing: 0.3, flexShrink: 1 },
  assegnaBtnY: {
    height: 90, borderRadius: 14, backgroundColor: '#D9A404', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)', paddingHorizontal: 8,
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 6,
  },
  assegnaPlusY: { color: '#000', fontSize: 46, fontWeight: '900', lineHeight: 46 },
  assegnaBtnYTxt: { color: '#000', fontSize: 18, fontWeight: '900', letterSpacing: 0.3, flexShrink: 1 },

  adFrame: {
    flex: 1, minHeight: 70, borderRadius: 16, borderWidth: 2, borderColor: 'rgba(255,255,255,0.25)',
    overflow: 'hidden', backgroundColor: '#1c2623',
  },

  clubLogoSlotTall: { flex: 1, minHeight: 84 },
  clubLogoImgNew: { flex: 1, width: '100%', borderRadius: 16, backgroundColor: 'white' },
  clubLogoPlaceholderBox: { flex: 1, borderRadius: 16, backgroundColor: '#1c2623', borderWidth: 2, borderColor: 'rgba(255,255,255,0.15)', borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  clubLogoPlaceholderTxt: { fontSize: 32, opacity: 0.3 },

  terminaBtn: {
    width: '100%', height: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    backgroundColor: '#950e0e', borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)',
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 6,
  },
  terminaBtnTxt: { color: 'white', fontSize: 13, fontWeight: '900', letterSpacing: 1 },

  gameTitle: { color: 'white', fontSize: 24, fontWeight: '900', letterSpacing: 3, marginTop: 0, transform: [{ scaleX: 1.06 }] },

  puntiRow: { width: '100%', flexDirection: 'row', gap: 8 },
  puntiBox: {
    borderRadius: 14, borderWidth: 2, borderColor: '#2D736C', backgroundColor: '#1C2623',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 14,
  },
  puntiLabel: { color: 'white', fontSize: 11, fontWeight: '800', letterSpacing: 0.3 },
  puntiVal: { color: '#ffffff', fontSize: 34, fontWeight: '900' },
  puntiValNeg: { color: '#ef4444' },

  invertBtn: {
    width: 72, borderRadius: 14, backgroundColor: '#4b5563', borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)',
    alignItems: 'center', justifyContent: 'center',
    elevation: 4, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, shadowRadius: 4,
  },
  invertBtnTxt: { color: 'white', fontSize: 9, fontWeight: '900', letterSpacing: 0.5 },

  keypadFlex: { width: '100%', flex: 1, gap: 6 },
  keyRowFlex: { flex: 1, flexDirection: 'row', gap: 6 },
  keyFlex: {
    flex: 1, backgroundColor: '#dedede', borderRadius: 19, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.12)',
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.32, shadowRadius: 6,
  },
  keyActive: { backgroundColor: '#fbbf24' },
  keyFlexTxt: { color: '#000', fontSize: 60, fontWeight: '900' },

  rmtRowFull: { width: '100%', flexDirection: 'row', gap: 8, height: 106 },
  rmtBtnR: {
    flex: 1, backgroundColor: '#950e0e', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)',
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 6,
  },
  rmtBtnM: {
    flex: 1, backgroundColor: '#2b7341', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)',
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 6,
  },
  rmtBtnT: {
    flex: 1, backgroundColor: '#2d736c', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)',
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 6,
  },
  rmtBtnActive: { borderWidth: 3, borderColor: 'white' },
  rmtBtnTxt: { color: 'white', fontSize: 20, fontWeight: '900', letterSpacing: 1, textShadowColor: 'rgba(0,0,0,0.35)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },

  undoBtn: {
    width: '100%', height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    backgroundColor: '#666666', borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)',
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 6,
  },
  undoBtnTxt: { color: 'white', fontSize: 11, fontWeight: '900', letterSpacing: 0.5 },
  undoBtnIcon: { fontSize: 18, fontWeight: '900' },
  undoBtnTxtDisabled: { color: 'rgba(255,255,255,0.5)' },

  eloToggle: { width: '100%', backgroundColor: '#1a1a1a', borderRadius: 10, paddingVertical: 10, alignItems: 'center', borderWidth: 1, borderColor: '#333' },
  eloToggleOn: { backgroundColor: '#052e16', borderColor: '#22c55e' },
  eloToggleTxt: { color: '#a3a3a3', fontSize: 10, fontWeight: '900' },
  eloToggleTxtOff: { color: '#525252' },

  resetModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center' },
  resetModalBox: { backgroundColor: '#dc2626', borderRadius: 28, paddingVertical: 36, paddingHorizontal: 40, width: '55%', maxWidth: 520, alignItems: 'center', borderWidth: 4, borderColor: '#fca5a5' },
  resetModalIcon: { fontSize: 56, marginBottom: 8 },
  resetModalTitle: { color: 'white', fontSize: 40, fontWeight: '900', letterSpacing: 4, marginBottom: 12 },
  resetModalMsg: { color: 'white', fontSize: 22, fontWeight: '800', textAlign: 'center', marginBottom: 28, lineHeight: 30 },
  resetModalButtons: { flexDirection: 'row', gap: 16, width: '100%' },
  resetModalCancel: { flex: 1, paddingVertical: 18, borderRadius: 16, borderWidth: 3, borderColor: 'white', alignItems: 'center' },
  resetModalCancelTxt: { color: 'white', fontSize: 18, fontWeight: '900', letterSpacing: 2 },
  resetModalConfirm: { flex: 1, paddingVertical: 18, borderRadius: 16, backgroundColor: 'white', alignItems: 'center' },
  resetModalConfirmTxt: { color: '#dc2626', fontSize: 18, fontWeight: '900', letterSpacing: 2 },

  finishModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', alignItems: 'center', justifyContent: 'center' },
  finishModalBox: { backgroundColor: '#7a1414', borderWidth: 4, borderColor: '#fca5a5', borderRadius: 20, padding: 32, width: '55%', maxWidth: 520, alignItems: 'center' },
  finishModalTitle: { color: 'white', fontSize: 22, fontWeight: '900', letterSpacing: 3, marginBottom: 12 },
  finishModalMsg: { color: 'white', fontSize: 20, fontWeight: '900', marginBottom: 12, textAlign: 'center' },
  finishNameWhite: { color: 'white', fontSize: 20, fontWeight: '900' },
  finishNameYellow: { color: '#f5a623', fontSize: 20, fontWeight: '900' },
  finishModalSub: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '600', textAlign: 'center', lineHeight: 19, marginBottom: 24 },
  finishModalButtons: { flexDirection: 'row', gap: 14, width: '100%' },
  finishModalCancel: { flex: 1, paddingVertical: 16, backgroundColor: 'rgba(0,0,0,0.25)', borderRadius: 14, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
  finishModalCancelTxt: { color: 'white', fontWeight: '900', fontSize: 13, letterSpacing: 1 },
  finishModalConfirm: { flex: 1, paddingVertical: 16, backgroundColor: 'white', borderRadius: 14, alignItems: 'center' },
  finishModalConfirmTxt: { color: '#7a1414', fontWeight: '900', fontSize: 13, letterSpacing: 1 },

  exitNoSaveBtn: { width: '100%', marginTop: 14, paddingVertical: 16, backgroundColor: '#1a0505', borderWidth: 2, borderColor: '#000', borderRadius: 14, alignItems: 'center' },
  exitNoSaveBtnTxt: { color: 'white', fontWeight: '900', fontSize: 13, letterSpacing: 1 },

  nameInput: { width: '100%', backgroundColor: 'rgba(255,255,255,0.9)', borderWidth: 1, borderColor: 'white', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 12, color: '#000', fontSize: 16, fontWeight: '900', textAlign: 'center', marginBottom: 20 },

  pickerBox: {
    backgroundColor: '#0ea5e9', borderRadius: 22, padding: 16,
    width: '70%', maxWidth: 620, maxHeight: '82%', gap: 10,
  },
  pickerTitle: { color: 'white', fontSize: 14, fontWeight: '900', letterSpacing: 2, textAlign: 'center' },
  pickerSearch: { backgroundColor: '#d1d5db', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 9 },
  pickerSearchInput: { color: '#111827', fontSize: 14, fontWeight: '700' },
  pickerListRow: { flexDirection: 'row', gap: 8, flexShrink: 1, flexGrow: 1 },
  pickerList: { flex: 1 },
  pickerEmpty: { color: 'white', textAlign: 'center', paddingVertical: 20, fontSize: 13, opacity: 0.7 },
  memberRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingVertical: 11, paddingHorizontal: 14, marginBottom: 6,
    backgroundColor: 'white', borderRadius: 12,
  },
  memberName: { color: '#111827', fontSize: 14, fontWeight: '800', flexShrink: 1 },
  memberCategory: { color: '#6b7280', fontSize: 11, fontWeight: '700' },
  memberElo: { color: '#0369a1', fontSize: 13, fontWeight: '900', marginLeft: 8 },
  scrollBar: { width: 44, flexDirection: 'column', gap: 4 },
  scrollBtn: { width: 44, height: 44, borderRadius: 10, backgroundColor: '#0284c7', alignItems: 'center', justifyContent: 'center' },
  scrollBtnTxt: { color: 'white', fontSize: 18, fontWeight: '900', lineHeight: 22 },
  scrollTrack: { flex: 1, backgroundColor: 'rgba(0,0,0,0.15)', borderRadius: 10 },
  pickerCloseBtn: { width: '100%', paddingVertical: 13, borderRadius: 12, alignItems: 'center', backgroundColor: '#4b5563' },
  pickerCloseTxt: { color: '#e5e7eb', fontSize: 13, fontWeight: '900', letterSpacing: 1 },

  playerName: { color: 'white', fontSize: 20, fontWeight: '900', letterSpacing: 1, textAlign: 'center' },
  playerNameY: { color: '#f5a623' },

  tableInfo: { alignItems: 'center', marginBottom: 2 },
  tableName: { color: 'white', fontSize: 11, fontWeight: '900', letterSpacing: 2 },
  tableCode: { color: '#0ea5e9', fontSize: 9, fontWeight: '700', letterSpacing: 1 },

  scoreBox: { height: '55%', borderRadius: 16, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', paddingHorizontal: 8, borderWidth: 3 },
  scoreBoxBlack: { backgroundColor: '#1c2623' },
  scoreBorderW: { borderColor: 'white' },
  scoreBorderY: { borderColor: '#D9A404' },

  under: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 64 },
  lastCol: { flex: 1, minWidth: 0 },
  lastLabel: { color: 'white', fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  lastLabelY: { color: '#f5a623' },
  lastVal: { color: 'white', fontSize: 24, fontWeight: '900' },
  lastValY: { color: '#f5a623' },
  circleW: { width: 130, height: '100%', borderRadius: 14, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderWidth: 3, borderColor: '#000' },
  circleY: { width: 130, height: '100%', borderRadius: 14, backgroundColor: '#f5a623', alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderWidth: 3, borderColor: '#000' },
  circleTxt: { color: '#000', fontSize: 30, fontWeight: '900' },

  adBanner: {
    flex: 1, backgroundColor: '#12304d', borderWidth: 2, borderColor: 'rgba(255,255,255,0.2)', borderStyle: 'dashed',
    borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 2,
  },
  adIcon: { fontSize: 19 },
  adText: { color: 'rgba(255,255,255,0.4)', fontSize: 9, fontWeight: '700', letterSpacing: 2 },

  colCenter: { flex: 1, gap: 6, alignItems: 'center' },
  matchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  matchBox: { borderRadius: 16, paddingHorizontal: 20, paddingVertical: 5, minWidth: 68, alignItems: 'center', borderWidth: 3, borderColor: '#000' },
  matchBoxW: { backgroundColor: 'white' },
  matchBoxY: { backgroundColor: '#f5a623' },
  matchNum: { color: '#000', fontSize: 50, fontWeight: '900' },
  matchLabel: { color: 'white', fontSize: 12, fontWeight: '900', letterSpacing: 2 },
  matchLogo: { width: 60, height: 60, marginHorizontal: 2 },

  display: { backgroundColor: '#000', borderRadius: 10, width: '100%', height: 34, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  displayTxt: { color: '#22c55e', fontSize: 20, fontWeight: '900', letterSpacing: 1 },
  displayTxtNeg: { color: '#ef4444' },

  keypadWrap: { width: '100%', alignItems: 'center' },
  keypad: { width: '100%', gap: 6 },
  keyRow: { flexDirection: 'row', gap: 6 },
  key: { flex: 1, aspectRatio: 1.3, maxHeight: 66, backgroundColor: 'white', borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  keyTxt: { color: '#000', fontSize: 44, fontWeight: '900' },

  rmtRowCenter: { flexDirection: 'row', gap: 8, justifyContent: 'center', alignItems: 'center', marginTop: 6 },
  rmtWrap: { flex: 1, justifyContent: 'flex-end', gap: 8 },
  rmtRow: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end', alignItems: 'center' },
  btnR: { width: 90, height: 90, borderRadius: 16, backgroundColor: '#950E0E', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  btnM: { width: 90, height: 90, borderRadius: 16, backgroundColor: '#3ba7e8', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  btnT: { width: 90, height: 90, borderRadius: 16, backgroundColor: '#2D736C', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  btnActive: { borderWidth: 4, borderColor: 'white' },
  rmtTxt: { color: 'white', fontSize: 20, fontWeight: '900' },
  btnExit: { width: 56, height: 56, borderRadius: 12, backgroundColor: '#4a7ba8', alignItems: 'center', justifyContent: 'center' },
  btnExitTxt: { color: 'white', fontSize: 24, fontWeight: '900' },

  finishBtn: { backgroundColor: '#dc2626', borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  finishBtnTxt: { color: 'white', fontSize: 13, fontWeight: '900', letterSpacing: 1 },

  clubLogoBox: { height: 76, backgroundColor: 'white', borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'rgba(255,255,255,0.15)', overflow: 'hidden' },
  clubLogoImg: { width: '85%', height: '85%' },
  clubLogoPlaceholder: { fontSize: 30, opacity: 0.3 },
});


// ═══════════════════════════════════════════════════════════════
// STILI TELEFONO
// ═══════════════════════════════════════════════════════════════
const phoneStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#1C2623', flexDirection: 'row', paddingHorizontal: 10, gap: 10 },

  colSide: { flex: 1, gap: 8 },
  colCenter: { width: 240, gap: 6, alignItems: 'center' },

  playerName: { color: 'white', fontSize: 11, fontWeight: '900', letterSpacing: 1, textAlign: 'center' },
  playerNameY: { color: '#d9a404' },
  nameRowPhone: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  selectBtnPhone: { backgroundColor: '#d4d4d4', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 3, flexShrink: 0, flexGrow: 0, alignSelf: 'center' },
  selectBtnTxt: { color: '#000', fontSize: 9, fontWeight: '900', letterSpacing: 0.3 },

  tableInfo: { alignItems: 'center' },
  tableName: { color: 'white', fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  tableCode: { color: '#0ea5e9', fontSize: 8, fontWeight: '700' },

  scoreBox: { height: '40%', borderRadius: 18, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', paddingHorizontal: 8, borderColor: '#ffffff' },
  scoreBoxBlack: { backgroundColor: '#1c2623', borderWidth: 2 },
  scoreW: { color: 'white', fontSize: 130, fontFamily: 'BebasNeue', lineHeight: 130, includeFontPadding: false, fontWeight: '100' },
  scoreY: { color: '#d9a404', fontSize: 130, fontFamily: 'BebasNeue', lineHeight: 130, includeFontPadding: false, fontWeight: '100' },
  scoreEmpty: { color: '#333', fontSize: 70, fontWeight: '900' },
  scoreBorderW: { borderColor: 'white' },
  scoreBorderY: { borderColor: '#f5a623' },

  under: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 64 },
  lastCol: { flex: 1, minWidth: 0 },
  lastLabel: { color: 'white', fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  lastLabelY: { color: '#d9a404' },
  lastVal: { color: 'white', fontSize: 32, fontWeight: '900' },
  lastValY: { color: '#d9a404' },
  circleW: { width: 90, height: '100%', borderRadius: 14, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  circleY: { width: 90, height: '100%', borderRadius: 14, backgroundColor: '#D9A404', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  circleTxt: { color: '#000', fontSize: 34, fontWeight: '900' },

  adBanner: { flex: 1, backgroundColor: '#1c2623', borderWidth: 2, borderColor: 'rgba(255,255,255,0.2)', borderStyle: 'dashed', borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 2 },
  adIcon: { fontSize: 22 },
  adText: { color: 'rgba(255,255,255,0.4)', fontSize: 10, fontWeight: '700', letterSpacing: 2 },

  matchRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  matchBox: { borderRadius: 12, paddingHorizontal: 16, paddingVertical: 3, minWidth: 44, alignItems: 'center' },
  matchBoxW: { backgroundColor: 'white' },
  matchBoxY: { backgroundColor: '#d9a404' },
  matchNum: { color: '#000', fontSize: 20, fontWeight: '900' },
  matchLabel: { color: 'white', fontSize: 12, fontWeight: '900', letterSpacing: 2 },
  matchLogo: { width: 20, height: 20, marginLeft: 4 },

  display: { backgroundColor: '#000', borderRadius: 12, width: '100%', height: 34, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  displayTxt: { color: '#2D736C', fontSize: 20, fontWeight: '900' },
  displayTxtNeg: { color: '#ef4444' },

  keypadWrap: { width: '100%', alignItems: 'center', flex: 1, justifyContent: 'center' },
  keypad: { width: '100%', gap: 4 },
  keyRow: { flexDirection: 'row', gap: 4 },
  key: { flex: 1, aspectRatio: 1.5, maxHeight: 56, backgroundColor: 'white', borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  keyActive: { backgroundColor: '#fbbf24' },
  keyTxt: { color: '#1C2623', fontSize: 27, fontWeight: '900' },

  eloToggle: { width: '100%', backgroundColor: '#1a1a1a', borderRadius: 8, paddingVertical: 6, alignItems: 'center', marginTop: 4, borderWidth: 1, borderColor: '#333' },
  eloToggleOn: { backgroundColor: '#052e16', borderColor: '#22c55e' },
  eloToggleTxt: { color: '#a3a3a3', fontSize: 8, fontWeight: '900' },
  eloToggleTxtOff: { color: '#525252' },

  rmtRowCenter: { flexDirection: 'row', gap: 5, justifyContent: 'center', alignItems: 'center' },
  rmtWrap: { flex: 1, justifyContent: 'flex-end', gap: 6 },
  rmtRow: { flexDirection: 'row', gap: 5, justifyContent: 'flex-end', alignItems: 'center' },
  btnR: { width: 64, height: 45, borderRadius: 12, backgroundColor: '#950E0E', alignItems: 'center', justifyContent: 'center' },
  btnM: { width: 64, height: 45, borderRadius: 12, backgroundColor: '#3ba7e8', alignItems: 'center', justifyContent: 'center' },
  btnT: { width: 64, height: 45, borderRadius: 12, backgroundColor: '#2D736C', alignItems: 'center', justifyContent: 'center' },
  btnActive: { borderWidth: 3, borderColor: 'white' },
  rmtTxt: { color: 'white', fontSize: 26, fontWeight: '900' },
  btnExit: { width: 48, height: 40, borderRadius: 10, backgroundColor: '#4a7ba8', alignItems: 'center', justifyContent: 'center' },
  btnExitIconImg: { width: 16, height: 16 },
  btnExitTxt: { color: 'white', fontSize: 22, fontWeight: '900' },

  finishBtn: { backgroundColor: '#dc2626', borderRadius: 8, paddingVertical: 8, alignItems: 'center' },
  finishBtnTxt: { color: 'white', fontSize: 9, fontWeight: '900' },

  clubLogoBox: { height: 40, backgroundColor: '#111', borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  clubLogoImg: { width: '80%', height: '80%' },
  clubLogoPlaceholder: { fontSize: 16, opacity: 0.3 },

  resetModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center' },
  resetModalBox: { backgroundColor: '#dc2626', borderRadius: 20, padding: 24, width: '70%', alignItems: 'center' },
  resetModalIcon: { fontSize: 32 },
  resetModalTitle: { color: 'white', fontSize: 22, fontWeight: '900' },
  resetModalMsg: { color: 'white', fontSize: 14, fontWeight: '700', textAlign: 'center', marginVertical: 12 },
  resetModalButtons: { flexDirection: 'row', gap: 10, width: '100%' },
  resetModalCancel: { flex: 1, paddingVertical: 12, borderRadius: 10, borderWidth: 2, borderColor: 'white', alignItems: 'center' },
  resetModalCancelTxt: { color: 'white', fontSize: 12, fontWeight: '900' },
  resetModalConfirm: { flex: 1, paddingVertical: 12, borderRadius: 10, backgroundColor: 'white', alignItems: 'center' },
  resetModalConfirmTxt: { color: '#dc2626', fontSize: 12, fontWeight: '900' },

  finishModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', alignItems: 'center', justifyContent: 'center' },
  finishModalBox: { backgroundColor: '#0e0f16', borderWidth: 1, borderColor: '#262626', borderRadius: 16, padding: 22, width: '75%', alignItems: 'center' },
  finishModalTitle: { color: 'white', fontSize: 16, fontWeight: '900', letterSpacing: 2, marginBottom: 8 },
  finishModalMsg: { color: '#0ea5e9', fontSize: 14, fontWeight: '900', marginBottom: 8, textAlign: 'center' },
  finishNameWhite: { color: 'white', fontSize: 14, fontWeight: '900' },
  finishNameYellow: { color: '#f5a623', fontSize: 14, fontWeight: '900' },
  finishModalSub: { color: '#737373', fontSize: 10, fontWeight: '600', textAlign: 'center', lineHeight: 15, marginBottom: 16 },
  finishModalButtons: { flexDirection: 'row', gap: 10, width: '100%' },
  finishModalCancel: { flex: 1, paddingVertical: 11, backgroundColor: '#171717', borderRadius: 10, alignItems: 'center', borderWidth: 1, borderColor: '#262626' },
  finishModalCancelTxt: { color: '#737373', fontWeight: '900', fontSize: 10 },
  finishModalConfirm: { flex: 1, paddingVertical: 11, backgroundColor: '#0ea5e9', borderRadius: 10, alignItems: 'center' },
  finishModalConfirmTxt: { color: '#000', fontWeight: '900', fontSize: 10 },

  exitNoSaveBtn: { width: '100%', marginTop: 10, paddingVertical: 12, backgroundColor: '#1a0505', borderWidth: 2, borderColor: '#000', borderRadius: 10, alignItems: 'center' },
  exitNoSaveBtnTxt: { color: 'white', fontWeight: '900', fontSize: 10 },

  nameInput: { width: '100%', backgroundColor: '#171717', borderWidth: 1, borderColor: '#262626', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, color: 'white', fontSize: 14, fontWeight: '900', textAlign: 'center', marginBottom: 16 },

  pickerBox: {
    backgroundColor: '#0ea5e9', borderRadius: 18, padding: 12,
    width: '92%', maxHeight: '82%', gap: 8,
  },
  pickerTitle: { color: 'white', fontSize: 12, fontWeight: '900', letterSpacing: 1, textAlign: 'center' },
  pickerSearch: { backgroundColor: '#d1d5db', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 7 },
  pickerSearchInput: { color: '#111827', fontSize: 12, fontWeight: '700' },
  pickerListRow: { flexDirection: 'row', gap: 6, flexShrink: 1, flexGrow: 1 },
  pickerList: { flex: 1 },
  pickerEmpty: { color: 'white', textAlign: 'center', paddingVertical: 16, fontSize: 11, opacity: 0.7 },
  memberRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingVertical: 9, paddingHorizontal: 10, marginBottom: 5,
    backgroundColor: 'white', borderRadius: 10,
  },
  memberName: { color: '#111827', fontSize: 12, fontWeight: '800', flexShrink: 1 },
  memberCategory: { color: '#6b7280', fontSize: 10, fontWeight: '700' },
  memberElo: { color: '#0369a1', fontSize: 11, fontWeight: '900', marginLeft: 6 },
  scrollBar: { width: 38, flexDirection: 'column', gap: 4 },
  scrollBtn: { width: 38, height: 38, borderRadius: 8, backgroundColor: '#0284c7', alignItems: 'center', justifyContent: 'center' },
  scrollBtnTxt: { color: 'white', fontSize: 16, fontWeight: '900', lineHeight: 20 },
  scrollTrack: { flex: 1, backgroundColor: 'rgba(0,0,0,0.15)', borderRadius: 8 },
  pickerCloseBtn: { width: '100%', paddingVertical: 10, borderRadius: 10, alignItems: 'center', backgroundColor: '#4b5563' },
  pickerCloseTxt: { color: '#e5e7eb', fontSize: 11, fontWeight: '900', letterSpacing: 1 },
});
