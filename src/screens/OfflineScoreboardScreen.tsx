import React, { useState, useEffect, useRef } from 'react';
import { View, Text, Pressable, Animated, StyleSheet, Modal, ScrollView, Alert, useWindowDimensions, Image, TextInput, Platform } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useAudioPlayer } from 'expo-audio';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getConfigValue } from '../services/deviceService';
import AdBanner from '../components/AdBanner';
import { designerScore } from '../services/designerParams';
import { isCompactTabletScreen } from '../services/deviceProfile';
import db from '../db/database';

type Mode = 'score' | 'match' | 'tiro';
interface TiroRecord { player: 1 | 2; value: number; }
interface MatchRecord { id: number; score1: number; score2: number; match1: number; match2: number; saved_at: string; }
interface Props { onExit: () => void; }

export default function OfflineScoreboardScreen({ onExit }: Props) {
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

  // Suono leggero alla pressione dei tasti del tastierino
  const clickPlayer = useAudioPlayer(require('../../assets/click.wav'));
  function keyClick() {
    try { clickPlayer.volume = 0.3; clickPlayer.seekTo(0); clickPlayer.play(); } catch {}
  }

  const clubLogo = getConfigValue('tablet_club_logo');

  const [score1, setScore1] = useState(designerScore(1, 0));
  const [score2, setScore2] = useState(designerScore(2, 0));
  const [match1, setMatch1] = useState(0);
  const [match2, setMatch2] = useState(0);
  const [input, setInput] = useState('');
  const [negative, setNegative] = useState(false);
  const [lastTiro1, setLastTiro1] = useState(0);
  const [lastTiro2, setLastTiro2] = useState(0);
  const [mode, setMode] = useState<Mode>('score');
  const [tiroIndex, setTiroIndex] = useState(0);
  const [tiroHistory, setTiroHistory] = useState<TiroRecord[]>([]);
  const [showStorico, setShowStorico] = useState(false);
  const [storico, setStorico] = useState<MatchRecord[]>([]);
  const [showResetModal, setShowResetModal] = useState(false);
  const [showExitModal, setShowExitModal] = useState(false);
  const [nome1, setNome1] = useState('GIOCATORE 1');
  const [nome2, setNome2] = useState('GIOCATORE 2');
  const [editingNome, setEditingNome] = useState<1 | 2 | null>(null);
  const tiroTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateLoaded = useRef(false);

  interface Snapshot {
    score1: number; score2: number; match1: number; match2: number;
    lastTiro1: number; lastTiro2: number; tiroHistory: TiroRecord[];
  }
  const [actionHistory, setActionHistory] = useState<Snapshot[]>([]);

  // Carica lo stato salvato — skip su web (no SQLite)
  useEffect(() => {
    if (Platform.OS === 'web') { stateLoaded.current = true; return; }
    const row = db.getFirstSync<any>(`SELECT * FROM offline_state WHERE id = 1`);
    if (row) {
      setScore1(row.score1 ?? 0);
      setScore2(row.score2 ?? 0);
      setMatch1(row.match1 ?? 0);
      setMatch2(row.match2 ?? 0);
      setLastTiro1(row.last_tiro1 ?? 0);
      setLastTiro2(row.last_tiro2 ?? 0);
      try {
        setTiroHistory(JSON.parse(row.tiro_history || '[]'));
      } catch {
        setTiroHistory([]);
      }
    }
    stateLoaded.current = true;
  }, []);

  // Salva automaticamente lo stato — skip su web
  useEffect(() => {
    if (Platform.OS === 'web') return;
    if (!stateLoaded.current) return;
    db.runSync(
      `INSERT INTO offline_state (id, score1, score2, match1, match2, last_tiro1, last_tiro2, tiro_history, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         score1 = excluded.score1, score2 = excluded.score2,
         match1 = excluded.match1, match2 = excluded.match2,
         last_tiro1 = excluded.last_tiro1, last_tiro2 = excluded.last_tiro2,
         tiro_history = excluded.tiro_history, updated_at = excluded.updated_at`,
      [score1, score2, match1, match2, lastTiro1, lastTiro2, JSON.stringify(tiroHistory), new Date().toISOString()]
    );
  }, [score1, score2, match1, match2, lastTiro1, lastTiro2, tiroHistory]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    db.execSync(`CREATE TABLE IF NOT EXISTS offline_matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      score1 INTEGER, score2 INTEGER,
      match1 INTEGER, match2 INTEGER,
      saved_at TEXT
    );`);
  }, []);

  function resetTiroTimer() {
    if (tiroTimer.current) clearTimeout(tiroTimer.current);
    tiroTimer.current = setTimeout(() => { setMode('score'); setTiroIndex(0); }, 3000);
  }
  function pressNum(n: string) {
    if (mode === 'tiro') { resetTiroTimer(); return; }
    if (!keyAllowed(n)) return;
    keyClick();
    setInput(prev => (prev + n).slice(-4));
  }
  function pressMinus() {
    if (mode === 'tiro') { resetTiroTimer(); return; }
    if (!keyAllowed('-')) return;
    keyClick();
    setNegative(p => !p);
  }
  function pressC() {
    if (mode === 'tiro') { resetTiroTimer(); return; }
    keyClick();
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
      if (player === 1) { setScore1(p => p + val); setLastTiro1(val); }
      else { setScore2(p => p + val); setLastTiro2(val); }
      setTiroHistory(p => [{ player, value: val }, ...p]);
    } else {
      if (player === 1) setMatch1(p => Math.max(0, p + val));
      else setMatch2(p => Math.max(0, p + val));
    }
    setInput(''); setNegative(false);
  }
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
    if (isTablet) {
      setShowResetModal(true);
      return;
    }
    Alert.alert('RESET', mode === 'match' ? 'Azzera i match vinti?' : 'Azzera il punteggio?', [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Azzera', style: 'destructive', onPress: () => {
        if (mode === 'match') { setMatch1(0); setMatch2(0); }
        else { setScore1(0); setScore2(0); setLastTiro1(0); setLastTiro2(0); setTiroHistory([]); }
        setInput(''); setNegative(false);
      }}
    ]);
  }
  function doResetConfirmed() {
    if (mode === 'match') { setMatch1(0); setMatch2(0); }
    else { setScore1(0); setScore2(0); setLastTiro1(0); setLastTiro2(0); setTiroHistory([]); }
    setInput(''); setNegative(false);
    setShowResetModal(false);
  }
  function pressExit() {
    if (isTablet) {
      setShowExitModal(true);
      return;
    }
    Alert.alert(
      'PARTITA LIBERA',
      'Vuoi davvero uscire dal contatore di Partita Libera?',
      [
        { text: 'Annulla', style: 'cancel' },
        { text: 'Esci', style: 'destructive', onPress: onExit },
      ]
    );
  }
  function confirmExit() {
    setShowExitModal(false);
    onExit();
  }
  function loadStorico() {
    if (Platform.OS === 'web') { setShowStorico(true); return; }
    const rows = db.getAllSync<MatchRecord>(`SELECT * FROM offline_matches ORDER BY saved_at DESC LIMIT 50`);
    setStorico(rows); setShowStorico(true);
  }
  function formatDate(iso: string) {
    const d = new Date(iso);
    return `${d.getDate()}/${d.getMonth()+1} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
  }

  const tiro = mode === 'tiro' ? tiroHistory[tiroIndex] : null;
  const big1 = mode === 'match' ? match1 : tiro ? (tiro.player === 1 ? tiro.value : null) : score1;
  const big2 = mode === 'match' ? match2 : tiro ? (tiro.player === 2 ? tiro.value : null) : score2;
  const inputDisplay = (negative && input ? '−' : '') + (input || '');

  // Effetto "pop" sul punteggio che cambia (solo grafica, nessun audio)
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

  const topSafe = Math.max(insets.top, 12);
  const bottomSafe = Math.max(insets.bottom, 12);
  const rightSafe = Math.max(insets.right, 8);
  const leftSafe = Math.max(insets.left, 8);

  return (
    <View style={[s.root, { paddingLeft: leftSafe, paddingRight: rightSafe }]}>

      {/* STORICO MODAL */}
      <Modal visible={showStorico} transparent animationType="fade">
        <View style={s.modalBg}>
          <View style={s.modalBox}>
            <Text style={s.modalTitle}>STORICO PARTITE</Text>
            <ScrollView style={{ flex: 1 }}>
              {storico.length === 0
                ? <Text style={s.emptyText}>Nessuna partita salvata</Text>
                : storico.map(r => (
                  <View key={r.id} style={s.storicoRow}>
                    <Text style={s.storicoDate}>{formatDate(r.saved_at)}</Text>
                    <View style={s.storicoScores}>
                      <Text style={s.storicoS1}>{r.score1}</Text>
                      <Text style={s.storicoVs}>—</Text>
                      <Text style={s.storicoS2}>{r.score2}</Text>
                    </View>
                    <Text style={s.storicoMatch}>Match {r.match1} · {r.match2}</Text>
                  </View>
                ))
              }
            </ScrollView>
            <Btn style={s.modalCloseBtn} onPress={() => setShowStorico(false)}>
              <Text style={s.modalCloseTxt}>CHIUDI</Text>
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

      {/* EXIT MODAL */}
      <Modal visible={showExitModal} transparent animationType="fade">
        <View style={s.exitModalBg}>
          <View style={s.exitModalBox}>
            <Text style={s.exitModalIcon}>⚠️</Text>
            <Text style={s.exitModalTitle}>PARTITA LIBERA</Text>
            <Text style={s.exitModalMsg}>
              Vuoi davvero uscire dal contatore di Partita Libera?
            </Text>
            <View style={s.exitModalButtons}>
              <Btn style={s.exitModalCancel} onPress={() => setShowExitModal(false)}>
                <Text style={s.exitModalCancelTxt}>ANNULLA</Text>
              </Btn>
              <Btn style={s.exitModalConfirm} onPress={confirmExit}>
                <Text style={s.exitModalConfirmTxt}>ESCI</Text>
              </Btn>
            </View>
          </View>
        </View>
      </Modal>

      {/* ======= LAYOUT TABLET ======= */}
      {isTablet ? (
        <>
          {/* COLONNA SINISTRA — BIANCA */}
          <View style={[s.colSide, { paddingTop: topSafe, paddingBottom: bottomSafe }]}>
            <View style={s.nameMatchRow}>
              {editingNome === 1
                ? <TextInput
                    style={s.nameInput}
                    value={nome1}
                    onChangeText={setNome1}
                    onBlur={() => setEditingNome(null)}
                    autoFocus
                    selectTextOnFocus
                    maxLength={16}
                    returnKeyType="done"
                    onSubmitEditing={() => setEditingNome(null)}
                  />
                : <Btn style={s.namePressable} onPress={() => setEditingNome(1)}>
                    <Text style={s.nameTxt} numberOfLines={1}>{nome1}</Text>
                  </Btn>
              }
            </View>
            <Animated.View style={[s.scoreCard, s.scoreCardW, { transform: [{ scale: pulse1 }] }]}>
              <View style={s.matchBadgeRow}>
                <Btn style={s.matchAdjBtn} onPress={() => setMatch1(m => Math.max(0, m - 1))}>
                  <Text style={s.matchAdjTxt}>−</Text>
                </Btn>
                <View style={[s.miniMatchBadge, s.miniMatchBadgeW]}>
                  <Text style={s.miniMatchBadgeTxt}>{match1}</Text>
                </View>
                <Btn style={s.matchAdjBtn} onPress={() => setMatch1(m => m + 1)}>
                  <Text style={s.matchAdjTxt}>+</Text>
                </Btn>
              </View>
              {big1 !== null
                ? <Text style={[s.scoreW, mode === 'match' && matchNum.blue]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.3}>{big1}</Text>
                : <Text style={s.scoreEmpty}>—</Text>}
              <View style={s.ultimoTiroInner}>
                <Text style={s.ultimoTiroLabel}>ULTIMO TIRO</Text>
                <Text style={s.ultimoTiroVal}>{lastTiro1}</Text>
              </View>
            </Animated.View>
            <Btn style={s.assegnaBtnW} onPress={() => addTo(1)}>
              <GlossyOverlay radius={14} />
              <Text style={s.assegnaPlusW}>+</Text>
              <Text style={s.assegnaBtnWTxt}>ASSEGNA PUNTI A BIANCA</Text>
            </Btn>
            <AdBanner style={s.adFrame} />
          </View>

          {/* COLONNA CENTRALE */}
          <View style={[s.colCenterNew, { paddingTop: topSafe, paddingBottom: bottomSafe }]}>
            <Text style={s.gameTitle}>PARTITA LIBERA</Text>
            <Image source={require('../../assets/logo_orizzontale.png')} style={s.centerLogo} resizeMode="contain" />

            <View style={s.puntiBox}>
              <Text style={s.puntiLabel}>PUNTI DA ASSEGNARE:</Text>
              <Text style={[s.puntiVal, negative && s.puntiValNeg]}>{inputDisplay || '0'}</Text>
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
                <Btn style={s.keyFlex} onPress={pressC} onLongPress={loadStorico}>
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
          </View>

          {/* COLONNA DESTRA — GIALLA */}
          <View style={[s.colSide, { paddingTop: topSafe, paddingBottom: bottomSafe }]}>
            <View style={s.nameMatchRow}>
              {editingNome === 2
                ? <TextInput
                    style={[s.nameInput, s.nameInputY]}
                    value={nome2}
                    onChangeText={setNome2}
                    onBlur={() => setEditingNome(null)}
                    autoFocus
                    selectTextOnFocus
                    maxLength={16}
                    returnKeyType="done"
                    onSubmitEditing={() => setEditingNome(null)}
                  />
                : <Btn style={[s.namePressable, s.namePressableY]} onPress={() => setEditingNome(2)}>
                    <Text style={[s.nameTxt, s.nameTxtY]} numberOfLines={1}>{nome2}</Text>
                  </Btn>
              }
            </View>
            <Animated.View style={[s.scoreCard, s.scoreCardY, { transform: [{ scale: pulse2 }] }]}>
              <View style={s.matchBadgeRow}>
                <Btn style={[s.matchAdjBtn, s.matchAdjBtnY]} onPress={() => setMatch2(m => Math.max(0, m - 1))}>
                  <Text style={[s.matchAdjTxt, s.matchAdjTxtY]}>−</Text>
                </Btn>
                <View style={[s.miniMatchBadge, s.miniMatchBadgeY]}>
                  <Text style={s.miniMatchBadgeTxt}>{match2}</Text>
                </View>
                <Btn style={[s.matchAdjBtn, s.matchAdjBtnY]} onPress={() => setMatch2(m => m + 1)}>
                  <Text style={[s.matchAdjTxt, s.matchAdjTxtY]}>+</Text>
                </Btn>
              </View>
              {big2 !== null
                ? <Text style={[s.scoreY, mode === 'match' && matchNum.blue]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.3}>{big2}</Text>
                : <Text style={s.scoreEmpty}>—</Text>}
              <View style={s.ultimoTiroInner}>
                <Text style={[s.ultimoTiroLabel, s.ultimoTiroLabelY]}>ULTIMO TIRO</Text>
                <Text style={[s.ultimoTiroVal, s.ultimoTiroValY]}>{lastTiro2}</Text>
              </View>
            </Animated.View>
            <Btn style={s.assegnaBtnY} onPress={() => addTo(2)}>
              <GlossyOverlay radius={14} />
              <Text style={s.assegnaPlusY}>+</Text>
              <Text style={s.assegnaBtnYTxt}>ASSEGNA PUNTI A GIALLA</Text>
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
            <Btn style={s.terminaBtn} onPress={pressExit}>
              <GlossyOverlay radius={12} />
              <Text style={s.terminaBtnTxt}>TERMINA PARTITA</Text>
            </Btn>
          </View>
        </>
      ) : (
      <>
      {/* ======= COLONNA SINISTRA (TELEFONO) ======= */}
      <View style={[s.colSide, { paddingTop: topSafe, paddingBottom: bottomSafe }]}>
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
              <Btn style={s.key} onPress={pressC} onLongPress={loadStorico}>
                <Text style={s.keyTxt}>C</Text>
              </Btn>
            </View>
          </View>
        </View>
      </View>

      {/* ======= COLONNA DESTRA (TELEFONO) ======= */}
      <View style={[s.colSide, { paddingTop: topSafe, paddingBottom: bottomSafe }]}>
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
            <Btn style={s.btnExit} onPress={pressExit}>
              <Text style={s.btnExitTxt}>➜</Text>
            </Btn>
          </View>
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

// "Pop" del riquadro punteggio quando il valore cambia.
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

const tabletStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#1C2623', flexDirection: 'row', paddingHorizontal: 12, gap: 12 },

  colSide: { flex: 1.58, gap: 8 },
  colCenter: { flex: 1, gap: 6, alignItems: 'center' },
  colCenterNew: { flex: 1, gap: 6, alignItems: 'center', justifyContent: 'flex-start' },

  scoreCard: {
    height: '55%',
    borderRadius: 24,
    backgroundColor: '#1c2623',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    position: 'relative',
    paddingHorizontal: 8,
    paddingTop: 6,
    width: '99%',
    alignSelf: 'center',
  },
  scoreCardW: { borderColor: 'white' },
  scoreCardY: { borderColor: '#D9A404' },

  nameSpacer: { height: 28 },

  matchBadgeRow: {
    position: 'absolute',
    top: 8,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    zIndex: 10,
  },
  miniMatchBadge: {
    minWidth: 60,
    paddingHorizontal: 29,
    paddingVertical: 11,
    borderRadius: 14,
    alignItems: 'center',
  },
  miniMatchBadgeW: { backgroundColor: 'white' },
  miniMatchBadgeY: { backgroundColor: '#D9A404' },
  miniMatchBadgeTxt: { color: '#1C2623', fontSize: 53, fontWeight: '900', textAlign: 'center' },

  ultimoTiroInner: {
    position: 'absolute',
    bottom: 10,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.15)',
    paddingTop: 12,
  },
  ultimoTiroLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 13, fontWeight: '800', letterSpacing: 1 },
  ultimoTiroLabelY: { color: '#D9A404' },
  ultimoTiroVal: { color: 'white', fontSize: 34, fontWeight: '900' },
  ultimoTiroValY: { color: '#D9A404' },

  assegnaBtnW: {
    height: 100, borderRadius: 14, backgroundColor: '#f0f0f0', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.14)',
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.32, shadowRadius: 6,
  },
  assegnaPlusW: { color: '#000', fontSize: 48, fontWeight: '900', lineHeight: 48 },
  assegnaBtnWTxt: { color: '#000', fontSize: 28, fontWeight: '900', letterSpacing: 0.5 },
  assegnaBtnY: {
    height: 100, borderRadius: 14, backgroundColor: '#D9A404', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)',
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 6,
  },
  assegnaPlusY: { color: '#000', fontSize: 48, fontWeight: '900', lineHeight: 48 },
  assegnaBtnYTxt: { color: '#000', fontSize: 28, fontWeight: '900', letterSpacing: 0.5 },

  nameMatchRow: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 56 },
  matchAdjBtn: {
    width: 59, height: 60, borderRadius: 12, backgroundColor: '#1C2623',
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: 'white',
  },
  matchAdjBtnY: { borderColor: '#D9A404' },
  matchAdjTxt: { color: 'white', fontSize: 47, fontWeight: '900', lineHeight: 50 },
  matchAdjTxtY: { color: '#c19408' },
  namePressable: {
    flex: 1, height: 48, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: 'rgba(255,255,255,0.4)', borderStyle: 'dashed',
  },
  namePressableY: { backgroundColor: '#3e4644', borderColor: '#D9A404' },
  nameTxt: { color: 'white', fontSize: 22, fontWeight: '900', letterSpacing: 1 },
  nameTxtY: { color: '#D9A404' },
  nameInput: {
    flex: 1, height: 48, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.9)',
    color: '#000', fontSize: 22, fontWeight: '900', textAlign: 'center',
    borderWidth: 2, borderColor: 'white', paddingHorizontal: 8,
  },
  nameInputY: { backgroundColor: 'rgba(255,220,100,0.95)', borderColor: '#f5a623' },

  adFrame: {
    flex: 1,
    minHeight: 78,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.25)',
    overflow: 'hidden',
    backgroundColor: '#1c2623',
  },
  adBannerFill: { flex: 1, borderRadius: 14 },

  clubLogoSlot: { height: 98 },
  clubLogoSlotTall: { flex: 1, minHeight: 98 },
  clubLogoImgNew: { flex: 1, width: '100%', borderRadius: 16, backgroundColor: 'white' },
  clubLogoPlaceholderBox: { flex: 1, borderRadius: 16, backgroundColor: '#1c2623', borderWidth: 2, borderColor: 'rgba(255,255,255,0.15)', borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  clubLogoPlaceholderTxt: { fontSize: 32, opacity: 0.3 },

  terminaBtn: {
    width: '100%',
    height: 56,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: '#950e0e',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.25)',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
  },
  terminaBtnTxt: { color: 'white', fontSize: 15, fontWeight: '900', letterSpacing: 4.5 },
  terminaBtnIcon: { fontSize: 24, fontWeight: '900' },

  gameTitle: { color: 'white', fontSize: 22, fontWeight: '900', letterSpacing: 3, marginTop: 0, transform: [{ scaleX: 1.06 }] },
  centerLogo: { width: '90%', height: 72, marginBottom: 2 },

  puntiBox: {
    width: '100%',
    borderRadius: 14,
    borderWidth: 3,
    borderColor: '#2D736C',
    backgroundColor: '#1C2623',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 16,
  },
  puntiLabel: { color: 'white', fontSize: 24, fontWeight: '800', letterSpacing: 0.5 },
  puntiVal: { color: '#ffffff', fontSize: 52, fontWeight: '900' },
  puntiValNeg: { color: '#ef4444' },

  keypadFlex: { width: '100%', flex: 1, gap: 7 },
  keyRowFlex: { flex: 1, flexDirection: 'row', gap: 7 },
  keyFlex: {
    flex: 1,
    backgroundColor: '#dedede',
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.12)',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.32,
    shadowRadius: 6,
  },
  keyFlexTxt: { color: '#000', fontSize: 60, fontWeight: '900' },
  keyActive: { backgroundColor: '#fbbf24' },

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
    width: '100%', height: 56, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    backgroundColor: '#666666',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)',
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 6,
  },
  undoBtnTxt: { color: 'white', fontSize: 15, fontWeight: '900', letterSpacing: 3.5 },
  undoBtnIcon: { fontSize: 24, fontWeight: '900' },
  undoBtnTxtDisabled: { color: 'rgba(255,255,255,0.5)' },

  scoreBox: { height: '55%', borderRadius: 16, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', paddingHorizontal: 8, borderWidth: 3, width: '99%', alignSelf: 'center' },
  scoreBoxBlack: { backgroundColor: '#1c2623' },
  scoreW: { color: 'white', fontSize: 460, fontFamily: 'BebasNeue', lineHeight: 460, includeFontPadding: false, letterSpacing: 2, marginBottom: 10, top: -30, position: 'relative' },
  scoreY: { color: '#D9A404', fontSize: 460, fontFamily: 'BebasNeue', lineHeight: 460, includeFontPadding: false, letterSpacing: 2, top: -30, position: 'relative' },
  scoreEmpty: { color: '#333', fontSize: 60, fontWeight: '900' },
  scoreBorderW: { borderColor: 'white' },
  scoreBorderY: { borderColor: '#D9A404' },

  under: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 70 },
  lastCol: { flex: 1, minWidth: 0 },
  lastLabel: { color: 'white', fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  lastLabelY: { color: '#f5a623' },
  lastVal: { color: 'white', fontSize: 26, fontWeight: '900' },
  lastValY: { color: '#f5a623' },
  circleW: { width: 152, height: '100%', borderRadius: 14, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderWidth: 3, borderColor: '#000' },
  circleY: { width: 152, height: '100%', borderRadius: 14, backgroundColor: '#f5a623', alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderWidth: 3, borderColor: '#000' },
  circleTxt: { color: '#000', fontSize: 32, fontWeight: '900' },

  clubLogoBox: {
    height: 90,
    backgroundColor: 'white',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.15)',
    overflow: 'hidden',
  },
  clubLogoImg: { width: '85%', height: '85%' },
  clubLogoPlaceholder: { fontSize: 34, opacity: 0.3 },

  adBanner: {
    flex: 1,
    backgroundColor: '#12304d',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.2)',
    borderStyle: 'dashed',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  adIcon: { fontSize: 19 },
  adText: { color: 'rgba(255,255,255,0.4)', fontSize: 9, fontWeight: '700', letterSpacing: 2 },

  matchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  matchBox: { borderRadius: 18, paddingHorizontal: 24, paddingVertical: 6, minWidth: 84, alignItems: 'center', borderWidth: 3, borderColor: '#000' },
  matchBoxW: { backgroundColor: 'white' },
  matchBoxY: { backgroundColor: '#f5a623' },
  matchNum: { color: '#000', fontSize: 64, fontWeight: '900' },
  matchLabel: { color: 'white', fontSize: 13, fontWeight: '900', letterSpacing: 2 },
  matchLogo: { width: 80, height: 80, marginHorizontal: 2 },

  display: { backgroundColor: '#000', borderRadius: 12, width: '100%', height: 40, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  displayTxt: { color: '#22c55e', fontSize: 24, fontWeight: '900', letterSpacing: 1 },
  displayTxtNeg: { color: '#ef4444' },

  keypadWrap: { width: '100%', alignItems: 'center' },
  keypad: { width: '100%', gap: 7 },
  keyRow: { flexDirection: 'row', gap: 7 },
  key: { flex: 1, aspectRatio: 0.95, maxHeight: 86, backgroundColor: 'white', borderRadius: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  keyTxt: { color: '#000', fontSize: 60, fontWeight: '900' },

  rmtRowCenter: { flexDirection: 'row', gap: 10, justifyContent: 'center', alignItems: 'center', marginTop: 4 },
  rmtWrap: { flex: 1, justifyContent: 'flex-end' },
  rmtRow: { flexDirection: 'row', gap: 10, justifyContent: 'flex-end', alignItems: 'center' },
  btnR: { width: 116, height: 116, borderRadius: 20, backgroundColor: '#950E0E', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  btnM: { width: 116, height: 116, borderRadius: 20, backgroundColor: '#3ba7e8', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  btnT: { width: 116, height: 116, borderRadius: 20, backgroundColor: '#2D736C', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  btnActive: { borderWidth: 4, borderColor: 'white' },
  rmtTxt: { color: 'white', fontSize: 27, fontWeight: '900' },
  btnExit: { width: 60, height: 60, borderRadius: 14, backgroundColor: '#4a7ba8', alignItems: 'center', justifyContent: 'center' },
  btnExitTxt: { color: 'white', fontSize: 26, fontWeight: '900' },

  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', alignItems: 'center', justifyContent: 'center' },
  modalBox: { backgroundColor: '#0e0f16', borderWidth: 1, borderColor: '#262626', borderRadius: 16, padding: 24, width: '65%', maxWidth: 480, maxHeight: '80%' },
  modalTitle: { color: 'white', fontSize: 14, fontWeight: '900', letterSpacing: 4, textAlign: 'center', marginBottom: 16 },
  emptyText: { color: '#525252', textAlign: 'center', fontSize: 12, marginTop: 20 },
  storicoRow: { borderBottomWidth: 1, borderBottomColor: '#1a1a1a', paddingVertical: 10 },
  storicoDate: { color: '#525252', fontSize: 10, fontWeight: '700', letterSpacing: 2 },
  storicoScores: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 4 },
  storicoS1: { color: 'white', fontSize: 28, fontWeight: '900' },
  storicoVs: { color: '#525252', fontSize: 14 },
  storicoS2: { color: '#f5a623', fontSize: 28, fontWeight: '900' },
  storicoMatch: { color: '#525252', fontSize: 10, fontWeight: '700' },
  modalCloseBtn: { backgroundColor: '#0ea5e9', borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 16 },
  modalCloseTxt: { color: '#000', fontWeight: '900', fontSize: 13, letterSpacing: 2 },

  resetModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center' },
  resetModalBox: {
    backgroundColor: '#dc2626',
    borderRadius: 28,
    paddingVertical: 36,
    paddingHorizontal: 40,
    width: '55%',
    maxWidth: 520,
    alignItems: 'center',
    borderWidth: 4,
    borderColor: '#fca5a5',
  },
  resetModalIcon: { fontSize: 56, marginBottom: 8 },
  resetModalTitle: { color: 'white', fontSize: 40, fontWeight: '900', letterSpacing: 4, marginBottom: 12 },
  resetModalMsg: { color: 'white', fontSize: 22, fontWeight: '800', textAlign: 'center', marginBottom: 28, lineHeight: 30 },
  resetModalButtons: { flexDirection: 'row', gap: 16, width: '100%' },
  resetModalCancel: { flex: 1, paddingVertical: 18, borderRadius: 16, borderWidth: 3, borderColor: 'white', alignItems: 'center' },
  resetModalCancelTxt: { color: 'white', fontSize: 18, fontWeight: '900', letterSpacing: 2 },
  resetModalConfirm: { flex: 1, paddingVertical: 18, borderRadius: 16, backgroundColor: 'white', alignItems: 'center' },
  resetModalConfirmTxt: { color: '#dc2626', fontSize: 18, fontWeight: '900', letterSpacing: 2 },

  exitModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center' },
  exitModalBox: {
    backgroundColor: '#dc2626',
    borderRadius: 28,
    paddingVertical: 36,
    paddingHorizontal: 40,
    width: '55%',
    maxWidth: 520,
    alignItems: 'center',
    borderWidth: 4,
    borderColor: '#fca5a5',
  },
  exitModalIcon: { fontSize: 56, marginBottom: 8 },
  exitModalTitle: { color: 'white', fontSize: 40, fontWeight: '900', letterSpacing: 4, marginBottom: 12 },
  exitModalMsg: { color: 'white', fontSize: 22, fontWeight: '800', textAlign: 'center', marginBottom: 28, lineHeight: 30 },
  exitModalButtons: { flexDirection: 'row', gap: 16, width: '100%' },
  exitModalCancel: { flex: 1, paddingVertical: 18, borderRadius: 16, borderWidth: 3, borderColor: 'white', alignItems: 'center' },
  exitModalCancelTxt: { color: 'white', fontSize: 18, fontWeight: '900', letterSpacing: 2 },
  exitModalConfirm: { flex: 1, paddingVertical: 18, borderRadius: 16, backgroundColor: 'white', alignItems: 'center' },
  exitModalConfirmTxt: { color: '#dc2626', fontSize: 18, fontWeight: '900', letterSpacing: 2 },
});

// ── TABLET COMPATTO ── usato quando il lato corto dello schermo è < COMPACT_TABLET_MAX_PX pixel fisici (src/services/deviceProfile.ts).
// Parte come copia di tabletStyles: si modifica con lo Style Designer (profilo "Tablet compatto").
const tabletCompactStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#1C2623', flexDirection: 'row', paddingHorizontal: 12, gap: 12 },

  colSide: { flex: 1.58, gap: 8 },
  colCenter: { flex: 1, gap: 6, alignItems: 'center' },
  colCenterNew: { flex: 1, gap: 6, alignItems: 'center', justifyContent: 'flex-start' },

  scoreCard: {
    height: '52%',
    borderRadius: 24,
    backgroundColor: '#1c2623',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    position: 'relative',
    paddingHorizontal: 8,
    paddingTop: 6,
    width: '99%',
    alignSelf: 'center',
  },
  scoreCardW: { borderColor: 'white' },
  scoreCardY: { borderColor: '#D9A404' },

  nameSpacer: { height: 28 },

  matchBadgeRow: {
    position: 'absolute',
    top: 8,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    zIndex: 10,
  },
  miniMatchBadge: {
    minWidth: 60,
    paddingHorizontal: 29,
    paddingVertical: 11,
    borderRadius: 14,
    alignItems: 'center',
  },
  miniMatchBadgeW: { backgroundColor: 'white' },
  miniMatchBadgeY: { backgroundColor: '#D9A404' },
  miniMatchBadgeTxt: { color: '#1C2623', fontSize: 40, fontWeight: '900', textAlign: 'center' },

  ultimoTiroInner: {
    position: 'absolute',
    bottom: 10,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.15)',
    paddingTop: 12,
  },
  ultimoTiroLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 13, fontWeight: '800', letterSpacing: 1 },
  ultimoTiroLabelY: { color: '#D9A404' },
  ultimoTiroVal: { color: 'white', fontSize: 34, fontWeight: '900' },
  ultimoTiroValY: { color: '#D9A404' },

  assegnaBtnW: {
    height: 90, borderRadius: 14, backgroundColor: '#f0f0f0', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.14)',
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.32, shadowRadius: 6,
  },
  assegnaPlusW: { color: '#000', fontSize: 48, fontWeight: '900', lineHeight: 48 },
  assegnaBtnWTxt: { color: '#000', fontSize: 20, fontWeight: '900', letterSpacing: 0.5 },
  assegnaBtnY: {
    height: 90, borderRadius: 14, backgroundColor: '#D9A404', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)',
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 6,
  },
  assegnaPlusY: { color: '#000', fontSize: 48, fontWeight: '900', lineHeight: 48 },
  assegnaBtnYTxt: { color: '#000', fontSize: 20, fontWeight: '900', letterSpacing: 0.5 },

  nameMatchRow: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 48 },
  matchAdjBtn: {
    width: 59, height: 60, borderRadius: 12, backgroundColor: '#1C2623',
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: 'white',
  },
  matchAdjBtnY: { borderColor: '#D9A404' },
  matchAdjTxt: { color: 'white', fontSize: 47, fontWeight: '900', lineHeight: 50 },
  matchAdjTxtY: { color: '#c19408' },
  namePressable: {
    flex: 1, height: 48, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: 'rgba(255,255,255,0.4)', borderStyle: 'dashed',
  },
  namePressableY: { backgroundColor: '#3e4644', borderColor: '#D9A404' },
  nameTxt: { color: 'white', fontSize: 22, fontWeight: '900', letterSpacing: 1 },
  nameTxtY: { color: '#D9A404' },
  nameInput: {
    flex: 1, height: 48, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.9)',
    color: '#000', fontSize: 22, fontWeight: '900', textAlign: 'center',
    borderWidth: 2, borderColor: 'white', paddingHorizontal: 8,
  },
  nameInputY: { backgroundColor: 'rgba(255,220,100,0.95)', borderColor: '#f5a623' },

  adFrame: {
    flex: 1,
    minHeight: 78,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.25)',
    overflow: 'hidden',
    backgroundColor: '#1c2623',
  },
  adBannerFill: { flex: 1, borderRadius: 14 },

  clubLogoSlot: { height: 98 },
  clubLogoSlotTall: { flex: 1, minHeight: 98 },
  clubLogoImgNew: { flex: 1, width: '100%', borderRadius: 16, backgroundColor: 'white' },
  clubLogoPlaceholderBox: { flex: 1, borderRadius: 16, backgroundColor: '#1c2623', borderWidth: 2, borderColor: 'rgba(255,255,255,0.15)', borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  clubLogoPlaceholderTxt: { fontSize: 32, opacity: 0.3 },

  terminaBtn: {
    width: '100%',
    height: 56,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: '#950e0e',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.25)',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
  },
  terminaBtnTxt: { color: 'white', fontSize: 14, fontWeight: '900', letterSpacing: 1.5 },
  terminaBtnIcon: { fontSize: 24, fontWeight: '900' },

  gameTitle: { color: 'white', fontSize: 22, fontWeight: '900', letterSpacing: 3, marginTop: 0, transform: [{ scaleX: 1.06 }] },
  centerLogo: { width: '90%', height: 72, marginBottom: 2 },

  puntiBox: {
    width: '100%',
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#2D736C',
    backgroundColor: '#1C2623',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 16,
  },
  puntiLabel: { color: 'white', fontSize: 15, fontWeight: '800', letterSpacing: 0.5 },
  puntiVal: { color: '#ffffff', fontSize: 35, fontWeight: '900' },
  puntiValNeg: { color: '#ef4444' },

  keypadFlex: { width: '100%', flex: 1, gap: 7 },
  keyRowFlex: { flex: 1, flexDirection: 'row', gap: 7 },
  keyFlex: {
    flex: 1,
    backgroundColor: '#dedede',
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.12)',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.32,
    shadowRadius: 6,
  },
  keyFlexTxt: { color: '#000', fontSize: 60, fontWeight: '900' },
  keyActive: { backgroundColor: '#fbbf24' },

  rmtRowFull: { width: '100%', flexDirection: 'row', gap: 8, height: 104 },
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
  rmtBtnTxt: { color: 'white', fontSize: 19, fontWeight: '900', letterSpacing: 1, textShadowColor: 'rgba(0,0,0,0.35)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },

  undoBtn: {
    width: '100%', height: 56, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    backgroundColor: '#666666',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)',
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 6,
  },
  undoBtnTxt: { color: 'white', fontSize: 13, fontWeight: '900', letterSpacing: 0.5 },
  undoBtnIcon: { fontSize: 24, fontWeight: '900' },
  undoBtnTxtDisabled: { color: 'rgba(255,255,255,0.5)' },

  scoreBox: { height: '52%', borderRadius: 16, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', paddingHorizontal: 8, borderWidth: 3, width: '99%', alignSelf: 'center' },
  scoreBoxBlack: { backgroundColor: '#1c2623' },
  scoreW: { color: 'white', fontSize: 291, fontFamily: 'BebasNeue', lineHeight: 291, includeFontPadding: false, top: 20, position: 'relative' },
  scoreY: { color: '#D9A404', fontSize: 291, fontFamily: 'BebasNeue', lineHeight: 291, includeFontPadding: false, top: 20, position: 'relative' },
  scoreEmpty: { color: '#333', fontSize: 60, fontWeight: '900' },
  scoreBorderW: { borderColor: 'white' },
  scoreBorderY: { borderColor: '#D9A404' },

  under: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 70 },
  lastCol: { flex: 1, minWidth: 0 },
  lastLabel: { color: 'white', fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  lastLabelY: { color: '#f5a623' },
  lastVal: { color: 'white', fontSize: 26, fontWeight: '900' },
  lastValY: { color: '#f5a623' },
  circleW: { width: 152, height: '100%', borderRadius: 14, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderWidth: 3, borderColor: '#000' },
  circleY: { width: 152, height: '100%', borderRadius: 14, backgroundColor: '#f5a623', alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderWidth: 3, borderColor: '#000' },
  circleTxt: { color: '#000', fontSize: 32, fontWeight: '900' },

  clubLogoBox: {
    height: 90,
    backgroundColor: 'white',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.15)',
    overflow: 'hidden',
  },
  clubLogoImg: { width: '85%', height: '85%' },
  clubLogoPlaceholder: { fontSize: 34, opacity: 0.3 },

  adBanner: {
    flex: 1,
    backgroundColor: '#12304d',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.2)',
    borderStyle: 'dashed',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  adIcon: { fontSize: 19 },
  adText: { color: 'rgba(255,255,255,0.4)', fontSize: 9, fontWeight: '700', letterSpacing: 2 },

  matchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  matchBox: { borderRadius: 18, paddingHorizontal: 24, paddingVertical: 6, minWidth: 84, alignItems: 'center', borderWidth: 3, borderColor: '#000' },
  matchBoxW: { backgroundColor: 'white' },
  matchBoxY: { backgroundColor: '#f5a623' },
  matchNum: { color: '#000', fontSize: 64, fontWeight: '900' },
  matchLabel: { color: 'white', fontSize: 13, fontWeight: '900', letterSpacing: 2 },
  matchLogo: { width: 80, height: 80, marginHorizontal: 2 },

  display: { backgroundColor: '#000', borderRadius: 12, width: '100%', height: 40, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  displayTxt: { color: '#22c55e', fontSize: 24, fontWeight: '900', letterSpacing: 1 },
  displayTxtNeg: { color: '#ef4444' },

  keypadWrap: { width: '100%', alignItems: 'center' },
  keypad: { width: '100%', gap: 7 },
  keyRow: { flexDirection: 'row', gap: 7 },
  key: { flex: 1, aspectRatio: 0.95, maxHeight: 86, backgroundColor: 'white', borderRadius: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  keyTxt: { color: '#000', fontSize: 60, fontWeight: '900' },

  rmtRowCenter: { flexDirection: 'row', gap: 10, justifyContent: 'center', alignItems: 'center', marginTop: 4 },
  rmtWrap: { flex: 1, justifyContent: 'flex-end' },
  rmtRow: { flexDirection: 'row', gap: 10, justifyContent: 'flex-end', alignItems: 'center' },
  btnR: { width: 116, height: 116, borderRadius: 20, backgroundColor: '#950E0E', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  btnM: { width: 116, height: 116, borderRadius: 20, backgroundColor: '#3ba7e8', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  btnT: { width: 116, height: 116, borderRadius: 20, backgroundColor: '#2D736C', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  btnActive: { borderWidth: 4, borderColor: 'white' },
  rmtTxt: { color: 'white', fontSize: 19, fontWeight: '900' },
  btnExit: { width: 60, height: 60, borderRadius: 14, backgroundColor: '#4a7ba8', alignItems: 'center', justifyContent: 'center' },
  btnExitTxt: { color: 'white', fontSize: 26, fontWeight: '900' },

  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', alignItems: 'center', justifyContent: 'center' },
  modalBox: { backgroundColor: '#0e0f16', borderWidth: 1, borderColor: '#262626', borderRadius: 16, padding: 24, width: '65%', maxWidth: 480, maxHeight: '80%' },
  modalTitle: { color: 'white', fontSize: 14, fontWeight: '900', letterSpacing: 4, textAlign: 'center', marginBottom: 16 },
  emptyText: { color: '#525252', textAlign: 'center', fontSize: 12, marginTop: 20 },
  storicoRow: { borderBottomWidth: 1, borderBottomColor: '#1a1a1a', paddingVertical: 10 },
  storicoDate: { color: '#525252', fontSize: 10, fontWeight: '700', letterSpacing: 2 },
  storicoScores: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 4 },
  storicoS1: { color: 'white', fontSize: 28, fontWeight: '900' },
  storicoVs: { color: '#525252', fontSize: 14 },
  storicoS2: { color: '#f5a623', fontSize: 28, fontWeight: '900' },
  storicoMatch: { color: '#525252', fontSize: 10, fontWeight: '700' },
  modalCloseBtn: { backgroundColor: '#0ea5e9', borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 16 },
  modalCloseTxt: { color: '#000', fontWeight: '900', fontSize: 13, letterSpacing: 2 },

  resetModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center' },
  resetModalBox: {
    backgroundColor: '#dc2626',
    borderRadius: 28,
    paddingVertical: 36,
    paddingHorizontal: 40,
    width: '55%',
    maxWidth: 520,
    alignItems: 'center',
    borderWidth: 4,
    borderColor: '#fca5a5',
  },
  resetModalIcon: { fontSize: 56, marginBottom: 8 },
  resetModalTitle: { color: 'white', fontSize: 40, fontWeight: '900', letterSpacing: 4, marginBottom: 12 },
  resetModalMsg: { color: 'white', fontSize: 22, fontWeight: '800', textAlign: 'center', marginBottom: 28, lineHeight: 30 },
  resetModalButtons: { flexDirection: 'row', gap: 16, width: '100%' },
  resetModalCancel: { flex: 1, paddingVertical: 18, borderRadius: 16, borderWidth: 3, borderColor: 'white', alignItems: 'center' },
  resetModalCancelTxt: { color: 'white', fontSize: 18, fontWeight: '900', letterSpacing: 2 },
  resetModalConfirm: { flex: 1, paddingVertical: 18, borderRadius: 16, backgroundColor: 'white', alignItems: 'center' },
  resetModalConfirmTxt: { color: '#dc2626', fontSize: 18, fontWeight: '900', letterSpacing: 2 },

  exitModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center' },
  exitModalBox: {
    backgroundColor: '#dc2626',
    borderRadius: 28,
    paddingVertical: 36,
    paddingHorizontal: 40,
    width: '55%',
    maxWidth: 520,
    alignItems: 'center',
    borderWidth: 4,
    borderColor: '#fca5a5',
  },
  exitModalIcon: { fontSize: 56, marginBottom: 8 },
  exitModalTitle: { color: 'white', fontSize: 40, fontWeight: '900', letterSpacing: 4, marginBottom: 12 },
  exitModalMsg: { color: 'white', fontSize: 22, fontWeight: '800', textAlign: 'center', marginBottom: 28, lineHeight: 30 },
  exitModalButtons: { flexDirection: 'row', gap: 16, width: '100%' },
  exitModalCancel: { flex: 1, paddingVertical: 18, borderRadius: 16, borderWidth: 3, borderColor: 'white', alignItems: 'center' },
  exitModalCancelTxt: { color: 'white', fontSize: 18, fontWeight: '900', letterSpacing: 2 },
  exitModalConfirm: { flex: 1, paddingVertical: 18, borderRadius: 16, backgroundColor: 'white', alignItems: 'center' },
  exitModalConfirmTxt: { color: '#dc2626', fontSize: 18, fontWeight: '900', letterSpacing: 2 },
});


const phoneStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#1C2623', flexDirection: 'row', paddingHorizontal: 10, gap: 10 },

  colSide: { flex: 1, gap: 8 },
  colCenter: { width: 250, gap: 6, alignItems: 'center' },

  scoreBox: { height: '48%', borderRadius: 18, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', paddingHorizontal: 8, borderColor: '#ffffff' },
  scoreBoxBlack: { backgroundColor: '#1c2623', borderWidth: 2 },
  scoreW: { color: 'white', fontSize: 157, fontFamily: 'BebasNeue', lineHeight: 157, includeFontPadding: false },
  scoreY: { color: '#d9a404', fontSize: 130, fontFamily: 'BebasNeue', lineHeight: 130, includeFontPadding: false },
  scoreEmpty: { color: '#333', fontSize: 70, fontWeight: '900' },

  under: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 64 },
  lastCol: { flex: 1, minWidth: 0 },
  lastLabel: { color: 'white', fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  lastLabelY: { color: '#d9a404' },
  lastVal: { color: 'white', fontSize: 32, fontWeight: '900' },
  lastValY: { color: '#d9a404' },
  circleW: { width: 90, height: '100%', borderRadius: 14, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  circleY: { width: 90, height: '100%', borderRadius: 14, backgroundColor: '#D9A404', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  circleTxt: { color: '#000', fontSize: 34, fontWeight: '900' },

  adBanner: {
    flex: 1,
    backgroundColor: '#1c2623',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.2)',
    borderStyle: 'dashed',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  adIcon: { fontSize: 22 },
  adText: { color: 'rgba(255,255,255,0.4)', fontSize: 10, fontWeight: '700', letterSpacing: 2 },

  matchRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  matchBox: { borderRadius: 12, paddingHorizontal: 16, paddingVertical: 3, minWidth: 44, alignItems: 'center' },
  matchBoxW: { backgroundColor: 'white' },
  matchBoxY: { backgroundColor: '#d9a404' },
  matchNum: { color: '#000', fontSize: 20, fontWeight: '900' },
  matchLabel: { color: 'white', fontSize: 12, fontWeight: '900', letterSpacing: 2 },
  matchLogo: { width: 40, height: 40, marginHorizontal: 2 },

  display: { backgroundColor: '#000', borderRadius: 12, width: '100%', height: 34, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  displayTxt: { color: '#2D736C', fontSize: 20, fontWeight: '900' },
  displayTxtNeg: { color: '#ef4444' },

  keypadWrap: { width: '100%', alignItems: 'center', flex: 1, justifyContent: 'center' },
  keypad: { width: '100%', gap: 5 },
  keyRow: { flexDirection: 'row', gap: 5 },
  key: { flex: 1, aspectRatio: 1.5, maxHeight: 56, backgroundColor: 'white', borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  keyActive: { backgroundColor: '#fbbf24' },
  keyTxt: { color: '#1C2623', fontSize: 27, fontWeight: '900' },

  rmtWrap: { flex: 1, justifyContent: 'flex-end' },
  rmtRow: { flexDirection: 'row', gap: 6, justifyContent: 'flex-end', alignItems: 'center', transform: [{ translateX: 10 }] },
  btnR: { width: 64, height: 64, borderRadius: 12, backgroundColor: '#950E0E', alignItems: 'center', justifyContent: 'center' },
  btnM: { width: 64, height: 64, borderRadius: 12, backgroundColor: '#3ba7e8', alignItems: 'center', justifyContent: 'center' },
  btnT: { width: 64, height: 64, borderRadius: 12, backgroundColor: '#2D736C', alignItems: 'center', justifyContent: 'center' },
  btnActive: { borderWidth: 3, borderColor: 'white' },
  rmtTxt: { color: 'white', fontSize: 26, fontWeight: '900' },
  btnExit: { width: 48, height: 48, borderRadius: 10, backgroundColor: '#4a7ba8', alignItems: 'center', justifyContent: 'center' },
  btnExitTxt: { color: 'white', fontSize: 22, fontWeight: '900' },

  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', alignItems: 'center', justifyContent: 'center' },
  modalBox: { backgroundColor: '#0e0f16', borderWidth: 1, borderColor: '#262626', borderRadius: 16, padding: 24, width: '65%', maxWidth: 480, maxHeight: '80%' },
  modalTitle: { color: 'white', fontSize: 14, fontWeight: '900', letterSpacing: 4, textAlign: 'center', marginBottom: 16 },
  emptyText: { color: '#525252', textAlign: 'center', fontSize: 12, marginTop: 20 },
  storicoRow: { borderBottomWidth: 1, borderBottomColor: '#1a1a1a', paddingVertical: 10 },
  storicoDate: { color: '#525252', fontSize: 10, fontWeight: '700', letterSpacing: 2 },
  storicoScores: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 4 },
  storicoS1: { color: 'white', fontSize: 28, fontWeight: '900' },
  storicoVs: { color: '#525252', fontSize: 14 },
  storicoS2: { color: '#f5a623', fontSize: 28, fontWeight: '900' },
  storicoMatch: { color: '#525252', fontSize: 10, fontWeight: '700' },
  modalCloseBtn: { backgroundColor: '#0ea5e9', borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 16 },
  modalCloseTxt: { color: '#000', fontWeight: '900', fontSize: 13, letterSpacing: 2 },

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

  exitModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center' },
  exitModalBox: { backgroundColor: '#0ea5e9', borderRadius: 20, padding: 24, width: '70%', alignItems: 'center' },
  exitModalIcon: { fontSize: 32 },
  exitModalTitle: { color: 'white', fontSize: 22, fontWeight: '900' },
  exitModalMsg: { color: 'white', fontSize: 14, fontWeight: '700', textAlign: 'center', marginVertical: 12 },
  exitModalButtons: { flexDirection: 'row', gap: 10, width: '100%' },
  exitModalCancel: { flex: 1, paddingVertical: 12, borderRadius: 10, borderWidth: 2, borderColor: 'white', alignItems: 'center' },
  exitModalCancelTxt: { color: 'white', fontSize: 12, fontWeight: '900' },
  exitModalConfirm: { flex: 1, paddingVertical: 12, borderRadius: 10, backgroundColor: 'white', alignItems: 'center' },
  exitModalConfirmTxt: { color: '#0ea5e9', fontSize: 12, fontWeight: '900' },

  // Stili non usati su telefono ma necessari per compatibilità tipi
  colCenterNew: { flex: 1, gap: 6, alignItems: 'center' },
  scoreCard: { height: '48%', borderRadius: 24, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', borderWidth: 3, position: 'relative', paddingHorizontal: 8, paddingTop: 6 },
  scoreCardW: { borderColor: 'white' },
  scoreCardY: { borderColor: '#f5a623' },
  nameSpacer: { height: 28 },
  matchBadgeRow: { position: 'absolute', top: 8, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, zIndex: 10 },
  miniMatchBadge: { minWidth: 60, paddingHorizontal: 18, paddingVertical: 8, borderRadius: 14, alignItems: 'center' },
  miniMatchBadgeW: { backgroundColor: 'white' },
  miniMatchBadgeY: { backgroundColor: '#f5a623' },
  miniMatchBadgeTxt: { color: '#000', fontSize: 34, fontWeight: '900', textAlign: 'center' },
  ultimoTiroInner: { position: 'absolute', bottom: 10, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.15)', paddingTop: 12 },
  ultimoTiroLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 13, fontWeight: '800', letterSpacing: 1 },
  ultimoTiroLabelY: { color: 'rgba(245,166,35,0.8)' },
  ultimoTiroVal: { color: 'white', fontSize: 34, fontWeight: '900' },
  ultimoTiroValY: { color: '#f5a623' },
  assegnaBtnW: { height: 90, borderRadius: 14, backgroundColor: '#f0f0f0', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden' },
  assegnaPlusW: { color: '#000', fontSize: 36, fontWeight: '900', lineHeight: 36 },
  assegnaBtnWTxt: { color: '#000', fontSize: 20, fontWeight: '900' },
  assegnaBtnY: { height: 90, borderRadius: 14, backgroundColor: '#f5a623', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden' },
  assegnaPlusY: { color: '#000', fontSize: 36, fontWeight: '900', lineHeight: 36 },
  assegnaBtnYTxt: { color: '#000', fontSize: 20, fontWeight: '900' },
  nameMatchRow: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 56 },
  matchAdjBtn: { width: 48, height: 48, borderRadius: 12, backgroundColor: '#111', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'white' },
  matchAdjBtnY: { borderColor: '#f5a623' },
  matchAdjTxt: { color: 'white', fontSize: 28, fontWeight: '900', lineHeight: 30 },
  matchAdjTxtY: { color: '#f5a623' },
  namePressable: { flex: 1, height: 48, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'rgba(255,255,255,0.4)', borderStyle: 'dashed' },
  namePressableY: { backgroundColor: 'rgba(245,166,35,0.2)', borderColor: 'rgba(245,166,35,0.6)' },
  nameTxt: { color: 'white', fontSize: 22, fontWeight: '900', letterSpacing: 1 },
  nameTxtY: { color: '#f5a623' },
  nameInput: { flex: 1, height: 48, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.9)', color: '#000', fontSize: 22, fontWeight: '900', textAlign: 'center', borderWidth: 2, borderColor: 'white', paddingHorizontal: 8 },
  nameInputY: { backgroundColor: 'rgba(255,220,100,0.95)', borderColor: '#f5a623' },
  adFrame: { flex: 1, minHeight: 78, borderRadius: 16, borderWidth: 2, borderColor: 'rgba(255,255,255,0.25)', overflow: 'hidden', backgroundColor: '#0d2038' },
  adBannerFill: { flex: 1, borderRadius: 14 },
  clubLogoSlot: { height: 98 },
  clubLogoSlotTall: { flex: 1, minHeight: 98 },
  clubLogoImgNew: { flex: 1, width: '100%', borderRadius: 16, backgroundColor: 'white' },
  clubLogoPlaceholderBox: { flex: 1, borderRadius: 16, backgroundColor: '#0d2038', borderWidth: 2, borderColor: 'rgba(255,255,255,0.15)', borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  clubLogoPlaceholderTxt: { fontSize: 32, opacity: 0.3 },
  terminaBtn: { width: '100%', height: 56, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: '#dc2626' },
  terminaBtnTxt: { color: 'white', fontSize: 14, fontWeight: '900', letterSpacing: 1.5 },
  terminaBtnIcon: { fontSize: 24, fontWeight: '900' },
  gameTitle: { color: 'white', fontSize: 22, fontWeight: '900', letterSpacing: 3 },
  centerLogo: { width: '90%', height: 72, marginBottom: 2 },
  puntiBox: { width: '100%', borderRadius: 14, borderWidth: 2, borderColor: '#22d3ee', backgroundColor: '#08131f', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 16 },
  puntiLabel: { color: 'white', fontSize: 16, fontWeight: '800' },
  puntiVal: { color: '#22d3ee', fontSize: 32, fontWeight: '900' },
  puntiValNeg: { color: '#ef4444' },
  keypadFlex: { width: '100%', flex: 1, gap: 7 },
  keyRowFlex: { flex: 1, flexDirection: 'row', gap: 7 },
  keyFlex: { flex: 1, backgroundColor: '#dedede', borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  keyFlexTxt: { color: '#000', fontSize: 48, fontWeight: '900' },
  rmtRowFull: { width: '100%', flexDirection: 'row', gap: 8, height: 100 },
  rmtBtnR: { flex: 1, backgroundColor: '#e8433a', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  rmtBtnM: { flex: 1, backgroundColor: '#3ba7e8', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  rmtBtnT: { flex: 1, backgroundColor: '#1ea55f', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  rmtBtnActive: { borderWidth: 3, borderColor: 'white' },
  rmtBtnTxt: { color: 'white', fontSize: 16, fontWeight: '900', letterSpacing: 1 },
  undoBtn: { width: '100%', height: 56, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: '#4b5563' },
  undoBtnTxt: { color: 'white', fontSize: 13, fontWeight: '900' },
  undoBtnIcon: { fontSize: 24, fontWeight: '900' },
  undoBtnTxtDisabled: { color: 'rgba(255,255,255,0.5)' },
  scoreBorderW: { borderColor: 'white' },
  scoreBorderY: { borderColor: '#f5a623' },
  clubLogoBox: { height: 90, backgroundColor: 'white', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  clubLogoImg: { width: '85%', height: '85%' },
  clubLogoPlaceholder: { fontSize: 34, opacity: 0.3 },
  rmtRowCenter: { flexDirection: 'row', gap: 10, justifyContent: 'center', alignItems: 'center' },
  btnExit: { width: 48, height: 48, borderRadius: 10, backgroundColor: '#4a7ba8', alignItems: 'center', justifyContent: 'center' },
  btnExitTxt: { color: 'white', fontSize: 22, fontWeight: '900' },
});
