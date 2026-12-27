import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, Pressable, Animated, StyleSheet, Modal, Alert, TextInput,
  useWindowDimensions, ActivityIndicator, Image
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useAudioPlayer } from 'expo-audio';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { patchTournamentMatch, patchScoreboardSession, createScoreboardSession } from '../services/api';
import { connectLive, disconnectLive, sendScoreUpdate, endLiveSession } from '../services/liveSocket';
import { isOnline } from '../services/syncService';
import { getConfigValue } from '../services/deviceService';
import AdBanner from '../components/AdBanner';
import { designerScore } from '../services/designerParams';
import { isCompactTabletScreen } from '../services/deviceProfile';
import { categoryLabel, handicapPoints, normCategory } from '../services/handicap';

type Mode = 'score' | 'match' | 'tiro';
type GameType = 'ITALIANA' | 'GORIZIANA' | 'TUTTI DOPPI';

// Formula partita del torneo: gare da giocare (specialità e punti) più l'eventuale bella
function parseFormula(tournament: any): any[] {
  try { const list = JSON.parse(tournament?.match_formula || '[]'); return Array.isArray(list) ? list : []; } catch { return []; }
}
const hasBella = (tournament: any) => parseFormula(tournament).some(g => g?.when === 'tie');
const typeOf = (game: string): GameType => game === 'goriziana' ? 'GORIZIANA' : game === 'tutti_doppi' ? 'TUTTI DOPPI' : 'ITALIANA';
const mainGames = (tournament: any): { type: GameType; points: number }[] =>
  parseFormula(tournament).filter(g => g?.when !== 'tie').map(g => ({ type: typeOf(g?.game), points: Number(g?.points) || 0 }));

// Gara numero `index` (da 0); oltre le gare previste si propone l'ultima
function formulaGame(tournament: any, index: number): { type: GameType; points: number } {
  const list = mainGames(tournament);
  const g = list[Math.min(index, list.length - 1)];
  const fallback = Number(tournament?.default_target_points ?? tournament?.target_points) || 100;
  return { type: g?.type ?? 'ITALIANA', points: g?.points || fallback };
}
// Punti previsti per una specialità (se non è nella formula, quelli della gara in corso)
function pointsFor(tournament: any, type: GameType, index: number): number {
  const current = formulaGame(tournament, index);
  if (current.type === type) return current.points;
  return mainGames(tournament).find(g => g.type === type)?.points || current.points;
}
interface TiroRecord { player: 1 | 2; value: number; }

interface Props {
  match: any;       // tournament_match con player1, player2 già popolati
  tournament: any;  // il torneo padre
  onBack: () => void;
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

// Tempo minimo tra due pressioni della stessa cifra (ms): evita il doppio inserimento per rimbalzo del touch.
const KEY_DEBOUNCE_MS = 120;

function GlossyOverlay({ radius }: { radius: number }) {
  return (
    <>
      <LinearGradient
        colors={['rgba(255,255,255,0.7)', 'rgba(255,255,255,0.18)', 'rgba(255,255,255,0)']}
        locations={[0, 0.55, 1]}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '58%', borderTopLeftRadius: radius, borderTopRightRadius: radius }}
        pointerEvents="none"
      />
      <LinearGradient
        colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.22)']}
        style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: '42%', borderBottomLeftRadius: radius, borderBottomRightRadius: radius }}
        pointerEvents="none"
      />
    </>
  );
}

function resolvePlayerName(player: any): string {
  if (!player) return 'BYE';
  return player.users?.nickname || player.users?.username || player.name || 'Giocatore';
}

export default function TournamentMatchScreen({ match, tournament, onBack }: Props) {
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

  const billiardId = getConfigValue('tablet_billiard_id');
  const billiardCode = getConfigValue('tablet_billiard_code');
  const billiardName = getConfigValue('tablet_billiard_name') || 'TAVOLO';
  const clubLogo = getConfigValue('tablet_club_logo');

  const player = useAudioPlayer(require('../../assets/click.wav'));
  async function playClick(style: 'light' | 'medium' | 'heavy' = 'light') {
    try { await Haptics.impactAsync(style === 'heavy' ? Haptics.ImpactFeedbackStyle.Heavy : style === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light); } catch {}
    try { player.seekTo(0); player.play(); } catch {}
  }
  async function playWarning() {
    try { await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning); } catch {}
    try { player.seekTo(0); player.play(); } catch {}
  }

  const player1Name = resolvePlayerName(match.player1).toUpperCase();
  const player2Name = resolvePlayerName(match.player2).toUpperCase();
  const catName = (c: any) => normCategory(c) ? categoryLabel(c) : (c || '');
  const player1Cat = catName(match.player1?.category);
  const player2Cat = catName(match.player2?.category);
  // Gli ID sono quelli di tournament_players (non di users) — servono per winner_id
  const player1TpId = match.player1_id;
  const player2TpId = match.player2_id;

  const roundLabel = tournament?.round_label || '';
  // Stesso numero della webapp e dei fogli stampati
  const matchNumber = match.global_match_number ?? match.progressive_number ?? match.match_number;
  const matchLabel = matchNumber ? `P${matchNumber}` : '';

  // Sessione live per overlay OBS
  const [sessionId, setSessionId] = useState<string | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const sessionCreateRetry = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => { sessionIdRef.current = sessionId; }, [sessionId]);

  // Gara in corso: specialità e punti da raggiungere (determinano l'handicap)
  const [gameType, setGameType] = useState<GameType>(() => formulaGame(tournament, 0).type);
  const [gamePoints, setGamePoints] = useState(() => formulaGame(tournament, 0).points);

  // Handicap: il più forte parte sotto zero di una percentuale dei punti della gara, uguale per tutte le specialità
  const handicapFor = (points: number): [number, number] => {
    if (tournament?.handicap_enabled === false) return [0, 0];
    const { p1, p2 } = handicapPoints(match.player1?.category, match.player2?.category, points);
    return [p1, p2];
  };
  const [hc1, hc2] = handicapFor(gamePoints);
  const [score1, setScore1] = useState(designerScore(1, hc1));
  const [score2, setScore2] = useState(designerScore(2, hc2));

  // Bella: specialità e punti li scelgono i giocatori al tavolo
  const [showBella, setShowBella] = useState(false);
  const [bellaType, setBellaType] = useState<GameType>('ITALIANA');
  const [bellaPoints, setBellaPoints] = useState('');

  function applyGame(type: GameType, points: number) {
    const [n1, n2] = handicapFor(points);
    setGameType(type); setGamePoints(points); setScore1(n1); setScore2(n2);
  }
  // Prepara la gara numero `index` (da 0); con le gare in parità si apre la scelta della bella
  function prepareGame(index: number, tied = false) {
    const { type, points } = formulaGame(tournament, index);
    applyGame(type, points);
    if (tied && hasBella(tournament) && index >= mainGames(tournament).length) openBella(index);
  }
  function openBella(index = savedGames.length) {
    const { type, points } = formulaGame(tournament, index);
    setBellaType(type); setBellaPoints(String(points)); setShowBella(true);
  }
  function confirmBella() {
    const points = parseInt(bellaPoints) || pointsFor(tournament, bellaType, savedGames.length);
    applyGame(bellaType, points);
    setLastTiro1(0); setLastTiro2(0); setTiroHistory([]); setInput(''); setNegative(false); setMode('score');
    setShowBella(false);
  }
  function changeGameType(t: GameType) {
    if (t === gameType) return;
    const points = pointsFor(tournament, t, savedGames.length);
    const [n1, n2] = handicapFor(points);
    const apply = () => { applyGame(t, points); setLastTiro1(0); setLastTiro2(0); setTiroHistory([]); setInput(''); setNegative(false); setMode('score'); };
    if (score1 === hc1 && score2 === hc2) { apply(); return; }
    Alert.alert('Cambio tipo gara', `Handicap: ${n1 || n2 || 0}. Azzerare il punteggio della gara in corso?`, [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Cambia e azzera', style: 'destructive', onPress: apply },
    ]);
  }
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
  const [resultModal, setResultModal] = useState<{ ok: boolean; title: string; msg: string } | null>(null);
  const tiroTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Gare multiple
  const [savedGames, setSavedGames] = useState<any[]>([]);
  const [savingGame, setSavingGame] = useState(false);
  const [showTieModal, setShowTieModal] = useState(false);

  // Carica gare già salvate all'avvio
  useEffect(() => {
    async function loadGames() {
      try {
        const token = getConfigValue('auth_token') || getConfigValue('tablet_service_token') || '';
        const base = (await import('../services/deviceService')).getApiBaseUrl();
        const r = await fetch(`${base}/api/tournaments/matches/${match.id}/games`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (r.ok) {
          const data = await r.json();
          const games = data.games ?? data ?? [];
          setSavedGames(games);
          // Aggiorna contatori match in base alle gare già salvate
          const w1 = games.filter((g: any) => g.winner === 1 || g.winner === '1').length;
          const w2 = games.filter((g: any) => g.winner === 2 || g.winner === '2').length;
          if (games.length > 0) prepareGame(games.length, w1 === w2);
          setMatch1(w1);
          setMatch2(w2);
        }
      } catch {}
    }
    loadGames();
  }, [match.id]);

  interface Snapshot { score1: number; score2: number; match1: number; match2: number; lastTiro1: number; lastTiro2: number; tiroHistory: TiroRecord[]; }
  const [actionHistory, setActionHistory] = useState<Snapshot[]>([]);

  // Sessione live OBS
  useEffect(() => {
    let cancelled = false;
    async function tryCreate() {
      if (!billiardId || cancelled || sessionIdRef.current) return;
      const online = await isOnline();
      if (!online) return;
      const p1DisplayName = player1Cat ? `${player1Name} (${player1Cat})` : player1Name;
      const p2DisplayName = player2Cat ? `${player2Name} (${player2Cat})` : player2Name;
      const res = await createScoreboardSession(billiardId, p1DisplayName, p2DisplayName, 1, 'TORNEO');
      if (cancelled) return;
      if (res.ok && res.data?.id) {
        setSessionId(res.data.id);
        if (billiardCode) connectLive(billiardCode);
        if (sessionCreateRetry.current) { clearInterval(sessionCreateRetry.current); sessionCreateRetry.current = null; }
      }
    }
    tryCreate();
    sessionCreateRetry.current = setInterval(() => { if (!sessionIdRef.current) tryCreate(); }, 3000);
    return () => { cancelled = true; if (sessionCreateRetry.current) clearInterval(sessionCreateRetry.current); disconnectLive(); };
  }, [billiardId]);

  // Sync punteggio via WebSocket
  useEffect(() => {
    if (!sessionIdRef.current) return;
    sendScoreUpdate({
      player1_name: player1Cat ? `${player1Name} (${player1Cat})` : player1Name,
      player2_name: player2Cat ? `${player2Name} (${player2Cat})` : player2Name,
      score1, score2, matches1: match1, matches2: match2
    });
    if (sessionIdRef.current) patchScoreboardSession(sessionIdRef.current, { player1_score: score1, player2_score: score2, player1_matches: match1, player2_matches: match2 });
  }, [score1, score2, match1, match2]);

  function pressUndo() {
    setActionHistory(prev => {
      if (prev.length === 0) return prev;
      const [last, ...rest] = prev;
      setScore1(last.score1); setScore2(last.score2);
      setMatch1(last.match1); setMatch2(last.match2);
      setLastTiro1(last.lastTiro1); setLastTiro2(last.lastTiro2);
      setTiroHistory(last.tiroHistory);
      return rest;
    });
  }

  function resetTiroTimer() {
    if (tiroTimer.current) clearTimeout(tiroTimer.current);
    tiroTimer.current = setTimeout(() => { setMode('score'); setTiroIndex(0); }, 3000);
  }
  function pressNum(n: string) { if (mode === 'tiro') { resetTiroTimer(); return; } if (!keyAllowed(n)) return; playClick('light'); setInput(prev => (prev + n).slice(-3)); }
  function pressMinus() { if (mode === 'tiro') { resetTiroTimer(); return; } if (!keyAllowed('-')) return; playClick('light'); setNegative(p => !p); }
  function pressC() { if (mode === 'tiro') { resetTiroTimer(); return; } playClick('light'); setInput(''); setNegative(false); }
  function getVal() { const n = parseInt(input) || 0; return negative ? -n : n; }

  function addTo(player: 1 | 2) {
    if (mode === 'tiro') { resetTiroTimer(); return; }
    const val = getVal();
    if (val === 0) return;
    playClick('heavy');
    setActionHistory(prev => [{ score1, score2, match1, match2, lastTiro1, lastTiro2, tiroHistory }, ...prev].slice(0, 30));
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

  function pressT() {
    playClick('light');
    if (mode === 'tiro') {
      const next = tiroIndex + 1;
      if (next >= tiroHistory.length) { setMode('score'); setTiroIndex(0); }
      else { setTiroIndex(next); resetTiroTimer(); }
    } else { if (tiroHistory.length === 0) return; setMode('tiro'); setTiroIndex(0); resetTiroTimer(); }
  }
  function pressM() { playClick('medium'); setMode(p => p === 'match' ? 'score' : 'match'); setInput(''); setNegative(false); }
  function pressReset() {
    playWarning();
    if (isTablet) { setShowResetModal(true); return; }
    Alert.alert('RESET', mode === 'match' ? 'Azzera i match vinti?' : 'Azzera il punteggio?', [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Reset Partita', style: 'destructive', onPress: () => doResetConfirmed('score') },
      { text: 'Reset Tutto', style: 'destructive', onPress: () => doResetConfirmed('all') },
    ]);
  }
  function doResetConfirmed(type: 'score' | 'all') {
    if (type === 'all') {
      setScore1(hc1); setScore2(hc2); setMatch1(0); setMatch2(0);
      setLastTiro1(0); setLastTiro2(0); setTiroHistory([]);
    } else {
      setScore1(hc1); setScore2(hc2); setLastTiro1(0); setLastTiro2(0); setTiroHistory([]);
    }
    setInput(''); setNegative(false); setMode('score'); setShowResetModal(false);
  }
  // La gara è giocata solo se i punti sono diversi da quelli di partenza (handicap)
  const currentPlayed = score1 !== hc1 || score2 !== hc2;

  async function saveGame(isFinal: boolean): Promise<boolean> {
    if (!isFinal && !currentPlayed) return false;
    if (currentPlayed && score1 === score2) { setShowTieModal(true); return false; }
    setSavingGame(true);
    try {
      const token = getConfigValue('auth_token') || getConfigValue('tablet_service_token') || '';
      const { getApiBaseUrl } = await import('../services/deviceService');
      const base = getApiBaseUrl();
      const endpoint = isFinal
        ? `${base}/api/tournaments/matches/${match.id}/games/finish`
        : `${base}/api/tournaments/matches/${match.id}/games`;
      const r = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(currentPlayed
          ? { player1_score: score1, player2_score: score2, game_type: gameType }
          : { game_type: gameType }),
      });
      if (r.ok) {
        const data = await r.json();
        if (currentPlayed) {
          const game = data.game ?? data;
          const winner = score1 > score2 ? 1 : 2;
          setSavedGames(prev => [...prev, { ...game, player1_score: score1, player2_score: score2, game_type: gameType, winner }]);
          if (winner === 1) setMatch1(p => p + 1); else setMatch2(p => p + 1);
        }
        if (currentPlayed && !isFinal) {
          const [w1, w2] = finalCount();
          prepareGame(savedGames.length + 1, w1 === w2);
        }
        setLastTiro1(0); setLastTiro2(0);
        setTiroHistory([]); setInput(''); setNegative(false); setMode('score');
        playClick('heavy');
        if (isFinal) onBack();
        setSavingGame(false);
        return true;
      }
      const err = await r.json().catch(() => null);
      Alert.alert('Errore', err?.error ?? 'Impossibile salvare la gara. Riprova.');
    } catch {
      Alert.alert('Errore', 'Errore di connessione.');
    }
    setSavingGame(false);
    return false;
  }

  function pressFinish() { setShowFinishModal(true); }

  function skipFinish() {
    setShowFinishModal(false);
    // Cancella tutte le gare salvate per questo match
    if (savedGames.length > 0) {
      const token = getConfigValue('auth_token') || getConfigValue('tablet_service_token') || '';
      import('../services/deviceService').then(({ getApiBaseUrl }) => {
        const base = getApiBaseUrl();
        fetch(`${base}/api/tournaments/matches/${match.id}/games`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => {});
      });
    }
    setSavedGames([]);
    setMatch1(0); setMatch2(0);
    endLiveSession();
    if (sessionIdRef.current) patchScoreboardSession(sessionIdRef.current, { status: 'finished', player1_score: 0, player2_score: 0 });
    disconnectLive();
    onBack();
  }

  // Gare vinte: quelle salvate più quella in corso, se giocata
  function finalCount(): [number, number] {
    const won = (n: number) => savedGames.filter((g: any) => Number(g.winner) === n).length;
    let w1 = won(1);
    let w2 = won(2);
    if (currentPlayed && score1 > score2) w1++;
    if (currentPlayed && score2 > score1) w2++;
    // Nessuna gara registrata: vale il contatore dei match impostato a mano
    return savedGames.length === 0 && !currentPlayed ? [match1, match2] : [w1, w2];
  }

  // Chiusura incontro: con gare in parità il vincitore si sceglie a mano
  async function confirmFinish() {
    if (currentPlayed && score1 === score2) { setShowTieModal(true); return; }
    const [w1, w2] = finalCount();
    const noGames = savedGames.length === 0 && !currentPlayed;
    if (w1 !== w2 && !noGames) { saveGame(true); return; }

    const close = async (winnerId: string) => {
      if (currentPlayed && !(await saveGame(false))) return;
      doConfirmFinish(winnerId, w1, w2);
    };
    if (w1 !== w2) { close(w1 > w2 ? player1TpId : player2TpId); return; }
    const chooseWinner = () => Alert.alert('Parità', 'Le gare sono in parità. Chi ha vinto l\'incontro?', [
      { text: player1Name, onPress: () => close(player1TpId) },
      { text: player2Name, onPress: () => close(player2TpId) },
      { text: 'Annulla', style: 'cancel' },
    ]);
    if (!hasBella(tournament) || noGames) { chooseWinner(); return; }
    const playBella = async () => {
      setShowFinishModal(false);
      if (currentPlayed) await saveGame(false);
      else openBella();
    };
    Alert.alert('Parità', 'Le gare sono in parità: si gioca la bella.', [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Scegli il vincitore', onPress: chooseWinner },
      { text: 'Gioca la bella', onPress: playBella },
    ]);
  }

  async function doConfirmFinish(winnerId: string, won1: number, won2: number) {
    setSubmitting(true);
    setShowFinishModal(false);

    // Chiudi sessione live
    endLiveSession();
    if (sessionIdRef.current) patchScoreboardSession(sessionIdRef.current, { status: 'finished', player1_score: score1, player2_score: score2 });
    disconnectLive();

    const res = await patchTournamentMatch(match.id, won1, won2, winnerId);

    setSubmitting(false);

    const winnerName = winnerId === player1TpId ? player1Name : player2Name;
    if (res.ok) {
      setResultModal({
        ok: true,
        title: 'PARTITA COMPLETATA',
        msg: `🏆 ${winnerName} avanza al turno successivo!\n\nGare: ${player1Name} ${won1} — ${won2} ${player2Name}`,
      });
    } else {
      setResultModal({
        ok: false,
        title: 'ERRORE INVIO',
        msg: `Risultato non registrato: ${res.error ?? 'errore di rete'}. Riprova o contatta l'admin.`,
      });
    }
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

      {/* RESULT MODAL */}
      <Modal visible={resultModal !== null} transparent animationType="fade">
        <View style={s.finishModalBg}>
          <View style={[s.resultModalBox, resultModal?.ok ? s.resultModalOk : s.resultModalErr]}>
            <Text style={s.resultModalTitle}>{resultModal?.title}</Text>
            <Text style={s.resultModalMsg}>{resultModal?.msg}</Text>
            <Pressable
              style={[s.resultModalBtn, resultModal?.ok ? s.resultModalBtnOk : s.resultModalBtnErr]}
              onPress={() => { setResultModal(null); onBack(); }}
            >
              <Text style={s.resultModalBtnTxt}>OK</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* RESET MODAL */}
      {/* MODAL PAREGGIO */}
      <Modal visible={showTieModal} transparent animationType="fade">
        <View style={s.resetModalBg}>
          <View style={[s.resetModalBox, { borderColor: '#f5a623' }]}>
            <Text style={s.resetModalIcon}>⚠️</Text>
            <Text style={s.resetModalTitle}>PAREGGIO</Text>
            <Text style={s.resetModalMsg}>Non è possibile salvare una gara in pareggio. Modifica il punteggio di uno dei due giocatori.</Text>
            <Pressable style={[s.resetModalScore, { backgroundColor: '#1a1200' }]} onPress={() => setShowTieModal(false)}>
              <Text style={[s.resetModalScoreTxt, { color: '#f5a623' }]}>OK, MODIFICO</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal visible={showBella} transparent animationType="fade" onRequestClose={() => setShowBella(false)}>
        <View style={s.resetModalBg}>
          <View style={[s.resetModalBox, { borderColor: '#f5a623' }]}>
            <Text style={s.resetModalTitle}>BELLA</Text>
            <Text style={s.resetModalMsg}>Che gioco e a quanti punti?</Text>
            <View style={{ flexDirection: 'row', gap: 8, width: '100%' }}>
              {(['ITALIANA', 'GORIZIANA', 'TUTTI DOPPI'] as GameType[]).map(t => (
                <Pressable key={t} style={{ flex: 1, paddingVertical: 12, borderRadius: 10, borderWidth: 1, borderColor: '#f5a623', alignItems: 'center', backgroundColor: bellaType === t ? '#f5a623' : 'transparent' }}
                  onPress={() => { setBellaType(t); setBellaPoints(String(pointsFor(tournament, t, savedGames.length))); }}>
                  <Text style={{ color: bellaType === t ? '#1a1200' : 'white', fontSize: 12, fontWeight: '900', textAlign: 'center' }}>{t}</Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              value={bellaPoints} onChangeText={v => setBellaPoints(v.replace(/[^0-9]/g, ''))}
              keyboardType="number-pad" maxLength={4} selectTextOnFocus
              style={{ width: '100%', borderWidth: 1, borderColor: '#f5a623', borderRadius: 10, color: 'white', fontSize: 24, fontWeight: '900', textAlign: 'center', paddingVertical: 8, marginVertical: 12 }}
            />
            <Pressable style={[s.resetModalScore, { backgroundColor: '#1a1200' }]} onPress={confirmBella}>
              <Text style={[s.resetModalScoreTxt, { color: '#f5a623' }]}>INIZIA LA BELLA</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal visible={showResetModal} transparent animationType="fade">
        <View style={s.resetModalBg}>
          <View style={s.resetModalBox}>
            <Text style={s.resetModalIcon}>⚠️</Text>
            <Text style={s.resetModalTitle}>RESET</Text>
            <Text style={s.resetModalMsg}>Cosa vuoi azzerare?</Text>
            <View style={s.resetModalButtons}>
              <Pressable style={s.resetModalScore} onPress={() => doResetConfirmed('score')}>
                <Text style={s.resetModalScoreTxt}>RESET PARTITA</Text>
              </Pressable>
              <Pressable style={s.resetModalAll} onPress={() => doResetConfirmed('all')}>
                <Text style={s.resetModalAllTxt}>RESET TUTTO</Text>
              </Pressable>
              <Pressable style={s.resetModalCancel} onPress={() => setShowResetModal(false)}>
                <Text style={s.resetModalCancelTxt}>ANNULLA</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* FINISH MODAL */}
      <Modal visible={showFinishModal} transparent animationType="fade">
        <View style={s.finishModalBg}>
          <View style={s.finishModalBox}>
            <Text style={s.finishModalTitle}>FINE INCONTRO</Text>
            {!!(roundLabel || matchLabel) && (
              <Text style={s.finishMatchLabel}>{[roundLabel, matchLabel].filter(Boolean).join(' — ')}</Text>
            )}

            {/* Punteggio match finale (include la gara corrente) */}
            {(() => {
              const w = !currentPlayed ? 0 : score1 > score2 ? 1 : score2 > score1 ? 2 : 0;
              const m1final = match1 + (w === 1 ? 1 : 0);
              const m2final = match2 + (w === 2 ? 1 : 0);
              return (
                <>
                  <Text style={s.finishModalMsg}>
                    <Text style={leftIsWhite ? s.finishNameW : s.finishNameY}>{player1Name}</Text>
                    <Text style={s.finishModalMsg}>  {m1final} — {m2final}  </Text>
                    <Text style={leftIsWhite ? s.finishNameY : s.finishNameW}>{player2Name}</Text>
                  </Text>
                  {m1final !== m2final && (
                    <Text style={s.finishWinnerTxt}>
                      🏆 Vince {m1final > m2final ? player1Name : player2Name}
                    </Text>
                  )}
                </>
              );
            })()}

            {/* Riepilogo gare — sempre visibile, include la gara corrente */}
            <View style={s.finishGamesBox}>
              <Text style={s.finishGamesTitle}>RIEPILOGO GARE</Text>
              {savedGames.map((g: any, i: number) => {
                const isP1 = g.winner === 1 || g.winner === '1';
                const w = isP1 ? player1Name : player2Name;
                const winColor = isP1
                  ? (leftIsWhite ? '#ffffff' : '#f5a623')
                  : (leftIsWhite ? '#f5a623' : '#ffffff');
                return (
                  <View key={i} style={s.finishGameRow}>
                    <Text style={s.finishGameNum}>G{g.game_number ?? i + 1}</Text>
                    <Text style={s.finishGameScore}>{g.player1_score} — {g.player2_score}</Text>
                    <Text style={s.finishGameType}>{g.game_type ?? ''}</Text>
                    <Text style={[s.finishGameWinner, { color: winColor }]} numberOfLines={1}>→ {w}</Text>
                  </View>
                );
              })}
              {/* Gara corrente in arancione */}
              {(score1 !== hc1 || score2 !== hc2) && (
                <View style={[s.finishGameRow, { borderBottomWidth: 0 }]}>
                  <Text style={s.finishGameNum}>G{savedGames.length + 1}</Text>
                  <Text style={s.finishGameScore}>{score1} — {score2}</Text>
                  <Text style={s.finishGameType}>{gameType}</Text>
                  <Text style={[s.finishGameWinner, { color: score1 > score2 ? (leftIsWhite ? '#ffffff' : '#f5a623') : (leftIsWhite ? '#f5a623' : '#ffffff') }]} numberOfLines={1}>
                    → {score1 > score2 ? player1Name : player2Name}
                  </Text>
                </View>
              )}
              {savedGames.length === 0 && score1 === hc1 && score2 === hc2 && (
                <Text style={s.savedGamesEmpty}>Nessuna gara</Text>
              )}
            </View>

            <Text style={s.finishModalSub}>
              {(() => {
                const w = !currentPlayed ? 0 : score1 > score2 ? 1 : score2 > score1 ? 2 : 0;
                const m1 = match1 + (w === 1 ? 1 : 0);
                const m2 = match2 + (w === 2 ? 1 : 0);
                return m1 === m2
                  ? '⚠️ Pareggio gare — ti verrà chiesto di selezionare il vincitore.'
                  : 'Il vincitore avanza automaticamente al turno successivo.';
              })()}
            </Text>

            <View style={s.finishModalButtons}>
              <Pressable style={s.finishModalCancel} onPress={() => setShowFinishModal(false)} disabled={submitting || savingGame}>
                <Text style={s.finishModalCancelTxt}>ANNULLA</Text>
              </Pressable>
              <Pressable style={s.finishModalConfirm} onPress={() => { setShowFinishModal(false); confirmFinish(); }} disabled={submitting || savingGame}>
                {(submitting || savingGame) ? <ActivityIndicator color="#000" /> : <Text style={s.finishModalConfirmTxt}>CONFERMA</Text>}
              </Pressable>
            </View>
            <Pressable style={s.exitNoSaveBtn} onPress={() => { setShowFinishModal(false); skipFinish(); }} disabled={submitting || savingGame}>
              <Text style={s.exitNoSaveBtnTxt}>ESCI SENZA REGISTRARE</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {isTablet ? (
        <>
          {/* COLONNA SINISTRA */}
          <View style={[s.colSide, { paddingTop: topSafe, paddingBottom: bottomSafe }]}>
            <Text style={s.nameLabel} numberOfLines={1}>{player1Name}{player1Cat ? <Text style={s.nameCatInline}> ({player1Cat})</Text> : ''}</Text>
            <Animated.View style={[s.scoreCard, leftIsWhite ? s.scoreCardW : s.scoreCardY, mode === 'match' && s.scoreCardMatch, { transform: [{ scale: pulse1 }] }]}>
              <View style={s.matchControlRow}>
                <Pressable style={[s.matchMinusBtn, leftIsWhite ? s.matchBtnBorderW : s.matchBtnBorderY]} onPress={() => setMatch1(p => Math.max(0, p - 1))}>
                  <Text style={leftIsWhite ? s.matchBtnTxtW : s.matchBtnTxt}>−</Text>
                </Pressable>
                <View style={[s.miniMatchBadge, leftIsWhite ? s.miniMatchBadgeW : s.miniMatchBadgeY]}>
                  <Text style={s.miniMatchBadgeTxt}>{match1}</Text>
                </View>
                <Pressable style={[s.matchPlusBtn, leftIsWhite ? s.matchBtnBorderW : s.matchBtnBorderY]} onPress={() => setMatch1(p => p + 1)}>
                  <Text style={leftIsWhite ? s.matchBtnTxtW : s.matchBtnTxt}>+</Text>
                </Pressable>
              </View>
              {big1 !== null
                ? <Text style={mode === 'match' ? s.scoreMatch : (leftIsWhite ? s.scoreW : s.scoreY)} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.3}>{big1}</Text>
                : <Text style={s.scoreEmpty}>—</Text>}
              <View style={s.ultimoTiroInner}>
                <Text style={[s.ultimoTiroLabel, !leftIsWhite && s.ultimoTiroLabelY]}>ULTIMO TIRO</Text>
                <Text style={[s.ultimoTiroVal, !leftIsWhite && s.ultimoTiroValY]}>{lastTiro1}</Text>
              </View>
            </Animated.View>
            <Pressable style={({ pressed }) => [leftIsWhite ? s.assegnaBtnW : s.assegnaBtnY, pressed && s.btnPressed]} onPress={() => addTo(1)}>
              <GlossyOverlay radius={14} />
              <Text style={leftIsWhite ? s.assegnaPlusW : s.assegnaPlusY}>+</Text>
              <Text style={leftIsWhite ? s.assegnaBtnWTxt : s.assegnaBtnYTxt} numberOfLines={1}>ASSEGNA PUNTI A {player1Name}</Text>
            </Pressable>
            <AdBanner style={s.adFrame} />
          </View>

          {/* COLONNA CENTRALE */}
          <View style={[s.colCenterNew, { paddingTop: topSafe, paddingBottom: bottomSafe }]}>
            <Text style={s.gameTitle}>TORNEO</Text>
            <Text style={s.tournamentName} numberOfLines={1}>{tournament.name}</Text>
            <View style={s.tableInfoNew}>
              <Text style={s.tableNameNew}>{billiardName}</Text>
            </View>

            <View style={s.puntiRow}>
              <View style={[s.puntiBox, { flex: 1 }]}>
                <Text style={s.puntiLabel}>PUNTI DA ASSEGNARE:</Text>
                <Text style={[s.puntiVal, negative && s.puntiValNeg]}>{inputDisplay || '0'}</Text>
              </View>
              <Pressable style={({ pressed }) => [s.invertBtn, pressed && s.btnPressed]} onPress={() => setWhitePlayer(p => p === 1 ? 2 : 1)}>
                <Text style={s.invertBtnTxt}>INVERTI</Text>
              </Pressable>
            </View>

            <View style={s.keypadFlex}>
              {[['1','2','3'],['4','5','6'],['7','8','9']].map((row, ri) => (
                <View key={ri} style={s.keyRowFlex}>
                  {row.map(k => (
                    <Pressable key={k} style={({ pressed }) => [s.keyFlex, pressed && s.keyPressed]} onPress={() => pressNum(k)}>
                      <GlossyOverlay radius={12} />
                      <Text style={s.keyFlexTxt}>{k}</Text>
                    </Pressable>
                  ))}
                </View>
              ))}
              <View style={s.keyRowFlex}>
                <Pressable style={({ pressed }) => [s.keyFlex, negative && s.keyActive, pressed && s.keyPressed]} onPress={pressMinus}>
                  <GlossyOverlay radius={12} /><Text style={s.keyFlexTxt}>-</Text>
                </Pressable>
                <Pressable style={({ pressed }) => [s.keyFlex, pressed && s.keyPressed]} onPress={() => pressNum('0')}>
                  <GlossyOverlay radius={12} /><Text style={s.keyFlexTxt}>0</Text>
                </Pressable>
                <Pressable style={({ pressed }) => [s.keyFlex, pressed && s.keyPressed]} onPress={pressC}>
                  <GlossyOverlay radius={12} /><Text style={s.keyFlexTxt}>C</Text>
                </Pressable>
              </View>
            </View>

            <View style={s.rmtRowFull}>
              <Pressable style={({ pressed }) => [s.rmtBtnR, pressed && s.btnPressed]} onPress={pressReset}>
                <GlossyOverlay radius={14} /><Text style={s.rmtBtnTxt}>RESET</Text>
              </Pressable>
              <Pressable style={({ pressed }) => [s.rmtBtnT, mode === 'tiro' && s.rmtBtnActive, pressed && s.btnPressed]} onPress={pressT}>
                <GlossyOverlay radius={14} /><Text style={s.rmtBtnTxt}>MEMORIA</Text>
              </Pressable>
            </View>

            <Pressable style={({ pressed }) => [s.undoBtn, pressed && s.btnPressed]} onPress={pressUndo} disabled={actionHistory.length === 0}>
              <GlossyOverlay radius={12} />
              <Text style={[s.undoBtnTxt, actionHistory.length === 0 && s.undoBtnTxtDisabled]}>
                <Text style={[s.undoBtnIcon, actionHistory.length === 0 && s.undoBtnTxtDisabled]}>↺</Text>
                {' '}ANNULLA ULTIMA AZIONE
              </Text>
            </Pressable>
          </View>

          {/* COLONNA DESTRA */}
          <View style={[s.colSide, { paddingTop: topSafe, paddingBottom: bottomSafe }]}>
            <Text style={[s.nameLabel, leftIsWhite && s.nameLabelY]} numberOfLines={1}>{player2Name}{player2Cat ? <Text style={s.nameCatInline}> ({player2Cat})</Text> : ''}</Text>
            <Animated.View style={[s.scoreCard, leftIsWhite ? s.scoreCardY : s.scoreCardW, mode === 'match' && s.scoreCardMatch, { transform: [{ scale: pulse2 }] }]}>
              <View style={s.matchControlRow}>
                <Pressable style={[s.matchMinusBtn, leftIsWhite ? s.matchBtnBorderY : s.matchBtnBorderW]} onPress={() => setMatch2(p => Math.max(0, p - 1))}>
                  <Text style={leftIsWhite ? s.matchBtnTxt : s.matchBtnTxtW}>−</Text>
                </Pressable>
                <View style={[s.miniMatchBadge, leftIsWhite ? s.miniMatchBadgeY : s.miniMatchBadgeW]}>
                  <Text style={s.miniMatchBadgeTxt}>{match2}</Text>
                </View>
                <Pressable style={[s.matchPlusBtn, leftIsWhite ? s.matchBtnBorderY : s.matchBtnBorderW]} onPress={() => setMatch2(p => p + 1)}>
                  <Text style={leftIsWhite ? s.matchBtnTxt : s.matchBtnTxtW}>+</Text>
                </Pressable>
              </View>
              {big2 !== null
                ? <Text style={mode === 'match' ? s.scoreMatch : (leftIsWhite ? s.scoreY : s.scoreW)} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.3}>{big2}</Text>
                : <Text style={s.scoreEmpty}>—</Text>}
              <View style={s.ultimoTiroInner}>
                <Text style={[s.ultimoTiroLabel, leftIsWhite && s.ultimoTiroLabelY]}>ULTIMO TIRO</Text>
                <Text style={[s.ultimoTiroVal, leftIsWhite && s.ultimoTiroValY]}>{lastTiro2}</Text>
              </View>
            </Animated.View>
            <Pressable style={({ pressed }) => [leftIsWhite ? s.assegnaBtnY : s.assegnaBtnW, pressed && s.btnPressed]} onPress={() => addTo(2)}>
              <GlossyOverlay radius={14} />
              <Text style={leftIsWhite ? s.assegnaPlusY : s.assegnaPlusW}>+</Text>
              <Text style={leftIsWhite ? s.assegnaBtnYTxt : s.assegnaBtnWTxt} numberOfLines={1}>ASSEGNA PUNTI A {player2Name}</Text>
            </Pressable>
            {/* LISTA GARE SALVATE al posto del logo */}
            <View style={s.savedGamesBox}>
              <Text style={s.savedGamesTitle}>GARE GIOCATE</Text>
              {savedGames.length === 0
                ? <Text style={s.savedGamesEmpty}>Nessuna gara salvata</Text>
                : savedGames.map((g: any, i: number) => {
                    const isP1 = g.winner === 1 || g.winner === '1';
                    const w = isP1 ? player1Name : player2Name;
                    const winColor = isP1
                      ? (leftIsWhite ? '#ffffff' : '#f5a623')
                      : (leftIsWhite ? '#f5a623' : '#ffffff');
                    return (
                      <View key={i} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 3, borderBottomWidth: 0.5, borderBottomColor: '#1f2937', gap: 3 }}>
                        <Text style={{ color: '#6b7280', fontSize: 9, fontWeight: '900', width: 20 }}>G{g.game_number ?? i+1}</Text>
                        <Text style={{ color: winColor, fontSize: 9, fontWeight: '900', width: 48 }} numberOfLines={1}>{g.player1_score}–{g.player2_score}</Text>
                        <Text style={{ color: '#7dd3fc', fontSize: 8, fontWeight: '700', width: 58 }} numberOfLines={1}>{g.game_type ?? ''}</Text>
                        <Text style={{ color: winColor, fontSize: 8, fontWeight: '700', flex: 1 }} numberOfLines={1}>→ {w}</Text>
                      </View>
                    );
                  })
              }
            </View>

            {/* TIPO DI GIOCO toggle */}
            <Text style={s.gameTypeTxt}>
              {hasBella(tournament) && savedGames.length >= mainGames(tournament).length ? 'BELLA' : `GARA ${savedGames.length + 1}`} · {gamePoints} PUNTI
            </Text>
            <View style={s.gameTypeRow}>
              <Pressable style={[s.gameTypeBtn, gameType === 'ITALIANA' && s.gameTypeBtnActive]} onPress={() => changeGameType('ITALIANA')}>
                <Text style={[s.gameTypeTxt, gameType === 'ITALIANA' && s.gameTypeTxtActive]}>ITALIANA</Text>
              </Pressable>
              <Pressable style={[s.gameTypeBtn, gameType === 'GORIZIANA' && s.gameTypeBtnActive]} onPress={() => changeGameType('GORIZIANA')}>
                <Text style={[s.gameTypeTxt, gameType === 'GORIZIANA' && s.gameTypeTxtActive]}>GORIZIANA</Text>
              </Pressable>
              <Pressable style={[s.gameTypeBtn, gameType === 'TUTTI DOPPI' && s.gameTypeBtnActive]} onPress={() => changeGameType('TUTTI DOPPI')}>
                <Text style={[s.gameTypeTxt, gameType === 'TUTTI DOPPI' && s.gameTypeTxtActive]}>TUTTI DOPPI</Text>
              </Pressable>
            </View>

            {/* SALVA+ e FINE INCONTRO */}
            <View style={s.gameActionsRow}>
              <Pressable
                style={[s.saveGameBtn, savingGame && s.btnDisabled]}
                disabled={savingGame}
                onPress={() => saveGame(false)}
              >
                {savingGame ? <ActivityIndicator color="white" size="small" /> : <Text style={s.saveGameTxt}>SALVA +</Text>}
              </Pressable>
              <Pressable
                style={[s.finishGameBtn, savingGame && s.btnDisabled]}
                disabled={savingGame}
                onPress={() => {
                  if (score1 === hc1 && score2 === hc2 && savedGames.length === 0) { skipFinish(); return; }
                  setShowFinishModal(true);
                }}
              >
                {savingGame ? <ActivityIndicator color="white" size="small" /> : <Text style={s.finishGameTxt}>FINE INCONTRO</Text>}
              </Pressable>
            </View>
          </View>
        </>
      ) : (
        /* ======= PHONE ======= */
        <>
        <View style={[s.colSide, { paddingTop: topSafe, paddingBottom: bottomSafe }]}>
          <Text style={s.playerName} numberOfLines={1}>{player1Name}{player1Cat ? <Text style={s.playerNameCat}> ({player1Cat})</Text> : ''}</Text>
          <Animated.View style={[s.scoreBox, s.scoreBoxBlack, s.scoreBorderW, mode === 'match' && s.scoreBoxMatch, { transform: [{ scale: pulse1 }] }]}>
            {big1 !== null ? <Text style={mode === 'match' ? s.scoreMatch : s.scoreW} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.3}>{big1}</Text> : <Text style={s.scoreEmpty}>—</Text>}
          </Animated.View>
          <View style={s.under}>
            <View style={s.lastCol}>
              <Text style={s.lastLabel}>ULTIMO TIRO</Text>
              <Text style={s.lastVal}>{lastTiro1}</Text>
            </View>
            <Pressable style={({ pressed }) => [s.circleW, pressed && s.btnPressed]} onPress={() => addTo(1)}><Text style={s.circleTxt}>+</Text></Pressable>
          </View>
          <AdBanner style={s.adBanner} />
        </View>

        <View style={[s.colCenter, { paddingTop: topSafe, paddingBottom: bottomSafe }]}>
          <View style={s.matchRow}>
            <View style={[s.matchBox, s.matchBoxW]}><Text style={s.matchNum}>{match1}</Text></View>
            <Text style={s.matchVs}>VS</Text>
            <View style={[s.matchBox, s.matchBoxY]}><Text style={s.matchNum}>{match2}</Text></View>
          </View>
          <View style={s.display}>
            <Text style={[s.displayTxt, negative && s.displayTxtNeg]}>{inputDisplay || ' '}</Text>
          </View>
          <View style={s.keypadWrap}>
            <View style={s.keypad}>
              {[['1','2','3'],['4','5','6'],['7','8','9']].map((row, ri) => (
                <View key={ri} style={s.keyRow}>
                  {row.map(k => (<Pressable key={k} style={({ pressed }) => [s.key, pressed && s.keyPressed]} onPress={() => pressNum(k)}><Text style={s.keyTxt}>{k}</Text></Pressable>))}
                </View>
              ))}
              <View style={s.keyRow}>
                <Pressable style={({ pressed }) => [s.key, negative && s.keyActive, pressed && s.keyPressed]} onPress={pressMinus}><Text style={s.keyTxt}>-</Text></Pressable>
                <Pressable style={({ pressed }) => [s.key, pressed && s.keyPressed]} onPress={() => pressNum('0')}><Text style={s.keyTxt}>0</Text></Pressable>
                <Pressable style={({ pressed }) => [s.key, pressed && s.keyPressed]} onPress={pressC}><Text style={s.keyTxt}>C</Text></Pressable>
              </View>
            </View>
          </View>
        </View>

        <View style={[s.colSide, { paddingTop: topSafe, paddingBottom: bottomSafe }]}>
          <Text style={[s.playerName, s.playerNameY]} numberOfLines={1}>{player2Name}{player2Cat ? <Text style={s.playerNameCat}> ({player2Cat})</Text> : ''}</Text>
          <Animated.View style={[s.scoreBox, s.scoreBoxBlack, s.scoreBorderY, mode === 'match' && s.scoreBoxMatch, { transform: [{ scale: pulse2 }] }]}>
            {big2 !== null ? <Text style={mode === 'match' ? s.scoreMatch : s.scoreY} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.3}>{big2}</Text> : <Text style={s.scoreEmpty}>—</Text>}
          </Animated.View>
          <View style={s.under}>
            <Pressable style={({ pressed }) => [s.circleY, pressed && s.btnPressed]} onPress={() => addTo(2)}><Text style={s.circleTxt}>+</Text></Pressable>
            <View style={[s.lastCol, { alignItems: 'flex-end' }]}>
              <Text style={[s.lastLabel, s.lastLabelY]}>ULTIMO TIRO</Text>
              <Text style={[s.lastVal, s.lastValY]}>{lastTiro2}</Text>
            </View>
          </View>
          <View style={s.rmtWrap}>
            <View style={s.rmtRow}>
              <Pressable style={({ pressed }) => [s.btnR, pressed && s.btnPressed]} onPress={pressReset}><Text style={s.rmtTxt}>R</Text></Pressable>
              <Pressable style={({ pressed }) => [s.btnM, mode === 'match' && s.btnActive, pressed && s.btnPressed]} onPress={pressM}><Text style={s.rmtTxt}>M</Text></Pressable>
              <Pressable style={({ pressed }) => [s.btnT, mode === 'tiro' && s.rmtBtnActive, pressed && s.btnPressed]} onPress={pressT}><Text style={s.rmtTxt}>T</Text></Pressable>
            </View>
            <Pressable style={({ pressed }) => [s.finishBtn, pressed && s.btnPressed]} onPress={pressFinish}><Text style={s.finishBtnTxt}>FINE PARTITA TORNEO</Text></Pressable>
          </View>
        </View>
        </>
      )}
    </View>
  );
}

// ═══════════════════════════════════════════════════════════
// STILI TABLET — identici a LiveMatchScreen con accenti viola
// ═══════════════════════════════════════════════════════════
const tabletStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#1C2623', flexDirection: 'row', paddingHorizontal: 12, gap: 12 },
  colSide: { flex: 1.58, gap: 8 },
  colCenterNew: { flex: 1, gap: 6, alignItems: 'center', justifyContent: 'flex-start' },
  nameLabel: { color: 'white', fontSize: 25, fontWeight: '900', letterSpacing: 1, textAlign: 'center', height: 28 },
  nameLabelY: { color: '#D9A404' },
  nameCatInline: { color: '#83a5a2', fontSize: 15, fontWeight: '700' },
  tournamentName: { color: 'white', fontSize: 18, fontWeight: '700', letterSpacing: 1, textAlign: 'center', marginTop: -2 },
  gameTitle: { color: 'white', fontSize: 27, fontWeight: '900', letterSpacing: 3, textAlign: 'center', marginTop: 0, transform: [{ scaleX: 1.06 }] },
  tableInfoNew: { alignItems: 'center', marginTop: 0 },
  tableNameNew: { color: '#6b7280', fontSize: 18, fontWeight: '700', letterSpacing: 2 },
  scoreCard: { height: '55%', borderRadius: 24, backgroundColor: '#1c2623', alignItems: 'center', justifyContent: 'center', borderWidth: 3, position: 'relative', paddingHorizontal: 8, paddingTop: 6, width: '99%', alignSelf: 'center' },
  scoreCardW: { borderColor: 'white' },
  scoreCardY: { borderColor: '#D9A404' },
  scoreCardMatch: { backgroundColor: '#082030', borderColor: '#0ea5e9', borderWidth: 4 },
  miniMatchBadge: { minWidth: 60, paddingHorizontal: 29, paddingVertical: 11, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  miniMatchBadgeW: { backgroundColor: 'white' },
  miniMatchBadgeY: { backgroundColor: '#D9A404' },
  miniMatchBadgeTxt: { color: '#1C2623', fontSize: 53, fontWeight: '900', textAlign: 'center' },
  matchControlRow: { position: 'absolute', top: 8, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, zIndex: 10 },
  matchMinusBtn: { width: 59, height: 60, borderRadius: 14, backgroundColor: '#1C2623', alignItems: 'center', justifyContent: 'center', borderWidth: 2, elevation: 10, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.9, shadowRadius: 8 },
  matchPlusBtn: { width: 59, height: 60, borderRadius: 14, backgroundColor: '#1C2623', alignItems: 'center', justifyContent: 'center', borderWidth: 2, elevation: 10, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.9, shadowRadius: 8 },
  matchBtnBorderW: { borderColor: 'white' },
  matchBtnBorderY: { borderColor: '#D9A404' },
  matchBtnTxt: { color: '#d9a404', fontSize: 47, fontWeight: '900', lineHeight: 50 },
  matchBtnTxtW: { color: 'white', fontSize: 47, fontWeight: '900', lineHeight: 50 },
  scoreW: { color: 'white', fontSize: 446, fontFamily: 'BebasNeue', lineHeight: 446, includeFontPadding: false, marginBottom: 36, top: 50, position: 'relative' },
  scoreY: { color: '#D9A404', fontSize: 446, fontFamily: 'BebasNeue', lineHeight: 446, includeFontPadding: false, marginBottom: 36, top: 50, position: 'relative' },
  scoreMatch: { color: '#3ba7e8', fontSize: 475, fontFamily: 'BebasNeue', lineHeight: 475, includeFontPadding: false, marginBottom: 36, top: 50, position: 'relative' },
  scoreEmpty: { color: '#333', fontSize: 60, fontWeight: '900', marginBottom: 36 },
  keyPressed: { transform: [{ scale: 0.91 }], opacity: 0.75 },
  btnPressed: { transform: [{ scale: 0.94 }], opacity: 0.8 },
  ultimoTiroInner: { position: 'absolute', bottom: 8, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.15)', paddingTop: 6 },
  ultimoTiroLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  ultimoTiroLabelY: { color: '#D9A404' },
  ultimoTiroVal: { color: 'white', fontSize: 28, fontWeight: '900' },
  ultimoTiroValY: { color: '#D9A404' },
  assegnaBtnW: { height: 100, borderRadius: 14, backgroundColor: '#f0f0f0', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.14)', paddingHorizontal: 8, elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.32, shadowRadius: 6 },
  assegnaPlusW: { color: '#1C2623', fontSize: 48, fontWeight: '900', lineHeight: 48 },
  assegnaBtnWTxt: { color: '#1C2623', fontSize: 24, fontWeight: '900', letterSpacing: 0.3, flexShrink: 1 },
  assegnaBtnY: { height: 100, borderRadius: 14, backgroundColor: '#D9A404', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)', paddingHorizontal: 8, elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 6 },
  assegnaPlusY: { color: '#1C2623', fontSize: 48, fontWeight: '900', lineHeight: 48 },
  assegnaBtnYTxt: { color: '#1C2623', fontSize: 24, fontWeight: '900', letterSpacing: 0.3, flexShrink: 1 },
  adFrame: { flex: 1, borderRadius: 16, borderWidth: 2, borderColor: 'rgba(255,255,255,0.25)', overflow: 'hidden', backgroundColor: '#1c2623' },
  clubLogoSlotTall: { flex: 1 },
  clubLogoImgNew: { flex: 1, width: '100%', borderRadius: 16, backgroundColor: 'white' },
  clubLogoPlaceholderBox: { flex: 1, borderRadius: 16, backgroundColor: '#1c2623', borderWidth: 2, borderColor: 'rgba(255,255,255,0.15)', borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  clubLogoPlaceholderTxt: { fontSize: 32, opacity: 0.3 },
  terminaBtn: { width: '100%', height: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: '#950e0e', borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)', elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.5, shadowRadius: 6 },
  terminaBtnTxt: { color: 'white', fontSize: 13, fontWeight: '900', letterSpacing: 1 },
  savedGamesBox: { flex: 1, backgroundColor: '#0d0d14', borderRadius: 12, borderWidth: 1, borderColor: '#2a2a3a', padding: 10, overflow: 'hidden' },
  savedGamesTitle: { color: '#D9A404', fontSize: 11, fontWeight: '900', letterSpacing: 2, marginBottom: 6 },
  savedGamesEmpty: { color: '#4b5563', fontSize: 11, fontStyle: 'italic', textAlign: 'center', marginTop: 8 },
  savedGameRow: { color: '#e5e7eb', fontSize: 9, fontWeight: '800', paddingVertical: 3, borderBottomWidth: 0.5, borderBottomColor: '#1f2937' },
  gameTypeRow: { flexDirection: 'row', gap: 8, width: '100%', marginTop: 4 },
  gameTypeBtn: { flex: 1, paddingVertical: 8, borderRadius: 10, backgroundColor: '#1f2937', borderWidth: 1, borderColor: '#2D736C', alignItems: 'center' },
  gameTypeBtnActive: { backgroundColor: '#2D736C', borderColor: '#2D736C' },
  gameTypeTxt: { color: '#cccccc', fontSize: 15, fontWeight: '900' },
  gameTypeTxtActive: { color: 'white' },
  gameActionsRow: { flexDirection: 'row', gap: 8, width: '100%', marginTop: 4 },
  saveGameBtn: { flex: 1, paddingVertical: 14, borderRadius: 12, backgroundColor: '#1f2937', borderWidth: 2, borderColor: '#e5e7eb', alignItems: 'center' },
  saveGameTxt: { color: 'white', fontSize: 15, fontWeight: '900', letterSpacing: 1 },
  finishGameBtn: { flex: 1, paddingVertical: 14, borderRadius: 12, backgroundColor: '#950E0E', borderBottomWidth: 4, borderBottomColor: '#950E0E', alignItems: 'center' },
  finishGameTxt: { color: 'white', fontSize: 14, fontWeight: '900', letterSpacing: 1 },
  btnDisabled: { opacity: 0.35 },
  puntiRow: { width: '100%', flexDirection: 'row', gap: 8 },
  puntiBox: { borderRadius: 14, borderWidth: 2, borderColor: '#2D736C', backgroundColor: '#1C2623', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 14 },
  puntiLabel: { color: 'white', fontSize: 19, fontWeight: '800', letterSpacing: 0.3 },
  puntiVal: { color: '#ffffff', fontSize: 52, fontWeight: '900' },
  puntiValNeg: { color: '#ef4444' },
  invertBtn: { width: 72, borderRadius: 14, backgroundColor: '#4b5563', borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)', alignItems: 'center', justifyContent: 'center', elevation: 4, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, shadowRadius: 4 },
  invertBtnTxt: { color: 'white', fontSize: 11, fontWeight: '900', letterSpacing: 0.5 },
  keypadFlex: { width: '100%', flex: 1, gap: 6 },
  keyRowFlex: { flex: 1, flexDirection: 'row', gap: 6 },
  keyFlex: { flex: 1, backgroundColor: '#dedede', borderRadius: 19, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.12)', elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.32, shadowRadius: 6 },
  keyActive: { backgroundColor: '#fbbf24' },
  keyFlexTxt: { color: '#000', fontSize: 60, fontWeight: '900' },
  rmtRowFull: { width: '100%', flexDirection: 'row', gap: 8, height: 144 },
  rmtBtnR: { flex: 1, backgroundColor: '#950e0e', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)', elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 6 },
  rmtBtnM: { flex: 1, backgroundColor: '#2b7341', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)', elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 6 },
  rmtBtnT: { flex: 1, backgroundColor: '#2d736c', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)', elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 6 },
  rmtBtnActive: { borderWidth: 3, borderColor: 'white' },
  rmtBtnTxt: { color: 'white', fontSize: 27, fontWeight: '900', letterSpacing: 1, textShadowColor: 'rgba(0,0,0,0.35)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },
  undoBtn: { width: '100%', height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: '#666666', borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)', elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 6 },
  undoBtnTxt: { color: 'white', fontSize: 13, fontWeight: '900', letterSpacing: 0.5 },
  undoBtnIcon: { fontSize: 18, fontWeight: '900' },
  undoBtnTxtDisabled: { color: 'rgba(255,255,255,0.5)' },
  resetModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center' },
  resetModalBox: { backgroundColor: '#950E0E', borderRadius: 28, paddingVertical: 36, paddingHorizontal: 40, width: '55%', maxWidth: 520, alignItems: 'center', borderWidth: 4, borderColor: '#fca5a5' },
  resetModalIcon: { fontSize: 56, marginBottom: 8 },
  resetModalTitle: { color: 'white', fontSize: 40, fontWeight: '900', letterSpacing: 4, marginBottom: 12 },
  resetModalMsg: { color: 'white', fontSize: 22, fontWeight: '800', textAlign: 'center', marginBottom: 28, lineHeight: 30 },
  resetModalButtons: { flexDirection: 'column', gap: 12, width: '100%' },
  resetModalScore: { paddingVertical: 18, borderRadius: 16, backgroundColor: '#7a1414', alignItems: 'center', borderBottomWidth: 3, borderBottomColor: '#450a0a' },
  resetModalScoreTxt: { color: 'white', fontSize: 18, fontWeight: '900', letterSpacing: 2 },
  resetModalAll: { paddingVertical: 18, borderRadius: 16, backgroundColor: '#5a0e0e', alignItems: 'center', borderBottomWidth: 3, borderBottomColor: '#2d0606' },
  resetModalAllTxt: { color: 'white', fontSize: 18, fontWeight: '900', letterSpacing: 2 },
  resetModalCancel: { paddingVertical: 18, borderRadius: 16, borderWidth: 3, borderColor: 'white', alignItems: 'center' },
  resetModalCancelTxt: { color: 'white', fontSize: 18, fontWeight: '900', letterSpacing: 2 },
  resetModalConfirm: { flex: 1, paddingVertical: 18, borderRadius: 16, backgroundColor: 'white', alignItems: 'center' },
  resetModalConfirmTxt: { color: '#950E0E', fontSize: 18, fontWeight: '900', letterSpacing: 2 },
  finishModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', alignItems: 'center', justifyContent: 'center' },
  finishModalBox: { backgroundColor: '#2e1065', borderWidth: 4, borderColor: '#a78bfa', borderRadius: 20, padding: 32, width: '55%', maxWidth: 520, alignItems: 'center' },
  finishModalTitle: { color: 'white', fontSize: 22, fontWeight: '900', letterSpacing: 3, marginBottom: 12 },
  finishModalMsg: { color: 'white', fontSize: 20, fontWeight: '900', marginBottom: 12, textAlign: 'center' },
  finishNameW: { color: 'white', fontSize: 20, fontWeight: '900' },
  finishNameY: { color: '#f5a623', fontSize: 20, fontWeight: '900' },
  finishModalSub: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '600', textAlign: 'center', lineHeight: 19, marginBottom: 24 },
  finishWinnerTxt: { color: '#4ade80', fontSize: 18, fontWeight: '900', textAlign: 'center', marginBottom: 12 },
  finishMatchLabel: { color: '#f5a623', fontSize: 11, fontWeight: '900', letterSpacing: 1, textAlign: 'center', marginBottom: 10 },
  finishGamesBox: { width: '100%', backgroundColor: '#0d0d14', borderRadius: 12, borderWidth: 1, borderColor: '#2a2a3a', padding: 12, marginBottom: 16, maxHeight: 200 },
  finishGamesTitle: { color: '#f5a623', fontSize: 9, fontWeight: '900', letterSpacing: 2, marginBottom: 8 },
  finishGameRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 5, borderBottomWidth: 0.5, borderBottomColor: '#1f2937', gap: 8 },
  finishGameNum: { color: '#6b7280', fontSize: 11, fontWeight: '900', width: 28 },
  finishGameScore: { color: 'white', fontSize: 13, fontWeight: '900', width: 100, textAlign: 'center' },
  finishGameType: { color: '#7dd3fc', fontSize: 10, fontWeight: '700', flex: 1 },
  finishGameWinner: { color: '#4ade80', fontSize: 11, fontWeight: '700', flexShrink: 1 },
  finishModalButtons: { flexDirection: 'row', gap: 14, width: '100%' },
  finishModalCancel: { flex: 1, paddingVertical: 16, backgroundColor: 'rgba(0,0,0,0.25)', borderRadius: 14, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
  finishModalCancelTxt: { color: 'white', fontWeight: '900', fontSize: 13, letterSpacing: 1 },
  finishModalConfirm: { flex: 1, paddingVertical: 16, backgroundColor: 'white', borderRadius: 14, alignItems: 'center' },
  finishModalConfirmTxt: { color: '#2e1065', fontWeight: '900', fontSize: 13, letterSpacing: 1 },
  exitNoSaveBtn: { width: '100%', marginTop: 14, paddingVertical: 16, backgroundColor: '#1a0505', borderWidth: 2, borderColor: '#000', borderRadius: 14, alignItems: 'center' },
  exitNoSaveBtnTxt: { color: 'white', fontWeight: '900', fontSize: 13, letterSpacing: 1 },
  resultModalBox: { borderRadius: 20, padding: 32, width: '55%', maxWidth: 520, alignItems: 'center', borderWidth: 4 },
  resultModalOk: { backgroundColor: '#1a0a3e', borderColor: '#7c3aed' },
  resultModalErr: { backgroundColor: '#1c1c1c', borderColor: '#4b5563' },
  resultModalTitle: { color: 'white', fontSize: 22, fontWeight: '900', letterSpacing: 3, marginBottom: 14, textAlign: 'center' },
  resultModalMsg: { color: 'rgba(255,255,255,0.85)', fontSize: 15, fontWeight: '700', textAlign: 'center', lineHeight: 24, marginBottom: 28 },
  resultModalBtn: { width: '60%', paddingVertical: 16, borderRadius: 14, alignItems: 'center' },
  resultModalBtnOk: { backgroundColor: '#7c3aed' },
  resultModalBtnErr: { backgroundColor: '#4b5563' },
  resultModalBtnTxt: { color: 'white', fontSize: 15, fontWeight: '900', letterSpacing: 1 },
  // Phone stubs in tablet stylesheet (non usati)
  playerName: { color: 'white', fontSize: 25, fontWeight: '900', letterSpacing: 1, textAlign: 'center' },
  playerNameY: { color: '#f5a623' },
  playerNameCat: { color: '#0ea5e9', fontSize: 10, fontWeight: '700' },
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
  adBanner: { flex: 1, backgroundColor: '#12304d', borderWidth: 2, borderColor: 'rgba(255,255,255,0.2)', borderStyle: 'dashed', borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 2 },
  colCenter: { flex: 1, gap: 6, alignItems: 'center' },
  matchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  matchBox: { borderRadius: 16, paddingHorizontal: 20, paddingVertical: 5, minWidth: 68, alignItems: 'center', borderWidth: 3, borderColor: '#000' },
  matchBoxW: { backgroundColor: 'white' },
  matchBoxY: { backgroundColor: '#f5a623' },
  matchNum: { color: '#000', fontSize: 50, fontWeight: '900' },
  matchVs: { color: '#525252', fontSize: 14, fontWeight: '900' },
  display: { backgroundColor: '#000', borderRadius: 10, width: '100%', height: 34, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  displayTxt: { color: '#22c55e', fontSize: 20, fontWeight: '900', letterSpacing: 1 },
  displayTxtNeg: { color: '#ef4444' },
  keypadWrap: { width: '100%', alignItems: 'center' },
  keypad: { width: '100%', gap: 6 },
  keyRow: { flexDirection: 'row', gap: 6 },
  key: { flex: 1, aspectRatio: 1.3, maxHeight: 66, backgroundColor: 'white', borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  keyTxt: { color: '#000', fontSize: 26, fontWeight: '900' },
  rmtWrap: { flex: 1, justifyContent: 'flex-end', gap: 8 },
  rmtRow: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end', alignItems: 'center' },
  btnR: { width: 90, height: 90, borderRadius: 16, backgroundColor: '#950E0E', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  btnM: { width: 90, height: 90, borderRadius: 16, backgroundColor: '#3ba7e8', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  btnT: { width: 90, height: 90, borderRadius: 16, backgroundColor: '#2D736C', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  btnActive: { borderWidth: 4, borderColor: 'white' },
  rmtTxt: { color: 'white', fontSize: 36, fontWeight: '900' },
  finishBtn: { backgroundColor: '#7c3aed', borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  finishBtnTxt: { color: 'white', fontSize: 13, fontWeight: '900', letterSpacing: 1 },
});

// ── TABLET COMPATTO ── usato quando il lato corto dello schermo è < COMPACT_TABLET_MAX_PX pixel fisici (src/services/deviceProfile.ts).
// Parte come copia di tabletStyles: si modifica con lo Style Designer (profilo "Tablet compatto").
const tabletCompactStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#1C2623', flexDirection: 'row', paddingHorizontal: 12, gap: 12 },
  colSide: { flex: 1.58, gap: 8 },
  colCenterNew: { flex: 1, gap: 6, alignItems: 'center', justifyContent: 'flex-start' },
  nameLabel: { color: 'white', fontSize: 20, fontWeight: '900', letterSpacing: 1, textAlign: 'center', height: 28 },
  nameLabelY: { color: '#d9a404' },
  nameCatInline: { color: '#0ea5e9', fontSize: 12, fontWeight: '700' },
  tournamentName: { color: 'white', fontSize: 18, fontWeight: '700', letterSpacing: 1, textAlign: 'center', marginTop: -2 },
  gameTitle: { color: 'white', fontSize: 22, fontWeight: '900', letterSpacing: 3, textAlign: 'center', marginTop: 0, transform: [{ scaleX: 0.9 }] },
  tableInfoNew: { alignItems: 'center', marginTop: 0 },
  tableNameNew: { color: '#6b7280', fontSize: 18, fontWeight: '700', letterSpacing: 2 },
  scoreCard: { height: '54%', borderRadius: 24, backgroundColor: '#1c2623', alignItems: 'center', justifyContent: 'center', borderWidth: 3, position: 'relative', paddingHorizontal: 8, paddingTop: 6, width: '99%', alignSelf: 'center' },
  scoreCardW: { borderColor: 'white' },
  scoreCardY: { borderColor: '#D9A404' },
  scoreCardMatch: { backgroundColor: '#082030', borderColor: '#0ea5e9', borderWidth: 4 },
  miniMatchBadge: { minWidth: 60, paddingHorizontal: 29, paddingVertical: 11, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  miniMatchBadgeW: { backgroundColor: 'white' },
  miniMatchBadgeY: { backgroundColor: '#D9A404' },
  miniMatchBadgeTxt: { color: '#1C2623', fontSize: 35, fontWeight: '900', textAlign: 'center' },
  matchControlRow: { position: 'absolute', top: 8, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, zIndex: 10 },
  matchMinusBtn: { width: 59, height: 60, borderRadius: 14, backgroundColor: '#1c2623', alignItems: 'center', justifyContent: 'center', borderWidth: 2, elevation: 10, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.9, shadowRadius: 8 },
  matchPlusBtn: { width: 59, height: 60, borderRadius: 14, backgroundColor: '#1c2623', alignItems: 'center', justifyContent: 'center', borderWidth: 2, elevation: 10, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.9, shadowRadius: 8 },
  matchBtnBorderW: { borderColor: 'white' },
  matchBtnBorderY: { borderColor: '#d9a404' },
  matchBtnTxt: { color: '#d9a404', fontSize: 47, fontWeight: '900', lineHeight: 50 },
  matchBtnTxtW: { color: 'white', fontSize: 47, fontWeight: '900', lineHeight: 50 },
  scoreW: { color: 'white', fontSize: 310, fontFamily: 'BebasNeue', lineHeight: 310, includeFontPadding: false, marginBottom: 36, top: 45, position: 'relative' },
  scoreY: { color: '#D9A404', fontSize: 310, fontFamily: 'BebasNeue', lineHeight: 310, includeFontPadding: false, marginBottom: 36, top: 45, position: 'relative' },
  scoreMatch: { color: '#3ba7e8', fontSize: 475, fontFamily: 'BebasNeue', lineHeight: 475, includeFontPadding: false, marginBottom: 36, top: 45, position: 'relative' },
  scoreEmpty: { color: '#333', fontSize: 60, fontWeight: '900', marginBottom: 36 },
  keyPressed: { transform: [{ scale: 0.91 }], opacity: 0.75 },
  btnPressed: { transform: [{ scale: 0.94 }], opacity: 0.8 },
  ultimoTiroInner: { position: 'absolute', bottom: 8, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.15)', paddingTop: 6 },
  ultimoTiroLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  ultimoTiroLabelY: { color: '#D9A404' },
  ultimoTiroVal: { color: 'white', fontSize: 28, fontWeight: '900' },
  ultimoTiroValY: { color: '#D9A404' },
  assegnaBtnW: { height: 94, borderRadius: 14, backgroundColor: '#f0f0f0', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.14)', paddingHorizontal: 8, elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.32, shadowRadius: 6 },
  assegnaPlusW: { color: '#000', fontSize: 48, fontWeight: '900', lineHeight: 48 },
  assegnaBtnWTxt: { color: '#000', fontSize: 18, fontWeight: '900', letterSpacing: 0.3, flexShrink: 1 },
  assegnaBtnY: { height: 94, borderRadius: 14, backgroundColor: '#D9A404', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)', paddingHorizontal: 8, elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 6 },
  assegnaPlusY: { color: '#000', fontSize: 48, fontWeight: '900', lineHeight: 48 },
  assegnaBtnYTxt: { color: '#000', fontSize: 18, fontWeight: '900', letterSpacing: 0.3, flexShrink: 1 },
  adFrame: { flex: 1, borderRadius: 16, borderWidth: 2, borderColor: 'rgba(255,255,255,0.25)', overflow: 'hidden', backgroundColor: '#1c2623' },
  clubLogoSlotTall: { flex: 1 },
  clubLogoImgNew: { flex: 1, width: '100%', borderRadius: 16, backgroundColor: 'white' },
  clubLogoPlaceholderBox: { flex: 1, borderRadius: 16, backgroundColor: '#1c2623', borderWidth: 2, borderColor: 'rgba(255,255,255,0.15)', borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  clubLogoPlaceholderTxt: { fontSize: 32, opacity: 0.3 },
  terminaBtn: { width: '100%', height: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: '#950e0e', borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)', elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.5, shadowRadius: 6 },
  terminaBtnTxt: { color: 'white', fontSize: 13, fontWeight: '900', letterSpacing: 1 },
  savedGamesBox: { flex: 1, backgroundColor: '#0d0d14', borderRadius: 12, borderWidth: 1, borderColor: '#2a2a3a', padding: 10, overflow: 'hidden' },
  savedGamesTitle: { color: '#d9a404', fontSize: 9, fontWeight: '900', letterSpacing: 2, marginBottom: 6 },
  savedGamesEmpty: { color: '#4b5563', fontSize: 11, fontStyle: 'italic', textAlign: 'center', marginTop: 8 },
  savedGameRow: { color: '#e5e7eb', fontSize: 9, fontWeight: '700', paddingVertical: 3, borderBottomWidth: 0.5, borderBottomColor: '#1f2937' },
  gameTypeRow: { flexDirection: 'row', gap: 8, width: '100%', marginTop: 4 },
  gameTypeBtn: { flex: 1, paddingVertical: 8, borderRadius: 10, backgroundColor: '#1f2937', borderWidth: 1, borderColor: '#374151', alignItems: 'center' },
  gameTypeBtnActive: { backgroundColor: '#0ea5e9', borderColor: '#0284c7' },
  gameTypeTxt: { color: '#6b7280', fontSize: 11, fontWeight: '900' },
  gameTypeTxtActive: { color: 'white' },
  gameActionsRow: { flexDirection: 'row', gap: 8, width: '100%', marginTop: 4 },
  saveGameBtn: { flex: 1, paddingVertical: 14, borderRadius: 12, backgroundColor: '#1f2937', borderWidth: 2, borderColor: '#e5e7eb', alignItems: 'center' },
  saveGameTxt: { color: 'white', fontSize: 13, fontWeight: '900', letterSpacing: 1 },
  finishGameBtn: { flex: 1, paddingVertical: 14, borderRadius: 12, backgroundColor: '#dc2626', borderBottomWidth: 4, borderBottomColor: '#991b1b', alignItems: 'center' },
  finishGameTxt: { color: 'white', fontSize: 12, fontWeight: '900', letterSpacing: 1 },
  btnDisabled: { opacity: 0.35 },
  puntiRow: { width: '100%', flexDirection: 'row', gap: 8 },
  puntiBox: { borderRadius: 14, borderWidth: 2, borderColor: '#2D736C', backgroundColor: '#1C2623', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 14 },
  puntiLabel: { color: 'white', fontSize: 11, fontWeight: '800', letterSpacing: 0.3 },
  puntiVal: { color: '#ffffff', fontSize: 32, fontWeight: '900' },
  puntiValNeg: { color: '#ef4444' },
  invertBtn: { width: 72, borderRadius: 14, backgroundColor: '#4b5563', borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)', alignItems: 'center', justifyContent: 'center', elevation: 4, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, shadowRadius: 4 },
  invertBtnTxt: { color: 'white', fontSize: 9, fontWeight: '900', letterSpacing: 0.5 },
  keypadFlex: { width: '100%', flex: 1, gap: 6 },
  keyRowFlex: { flex: 1, flexDirection: 'row', gap: 6 },
  keyFlex: { flex: 1, backgroundColor: '#dedede', borderRadius: 19, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.12)', elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.32, shadowRadius: 6 },
  keyActive: { backgroundColor: '#fbbf24' },
  keyFlexTxt: { color: '#000', fontSize: 60, fontWeight: '900' },
  rmtRowFull: { width: '100%', flexDirection: 'row', gap: 8, height: 106 },
  rmtBtnR: { flex: 1, backgroundColor: '#950e0e', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)', elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 6 },
  rmtBtnM: { flex: 1, backgroundColor: '#2b7341', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)', elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 6 },
  rmtBtnT: { flex: 1, backgroundColor: '#2d736c', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)', elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 6 },
  rmtBtnActive: { borderWidth: 3, borderColor: 'white' },
  rmtBtnTxt: { color: 'white', fontSize: 21, fontWeight: '900', letterSpacing: 1, textShadowColor: 'rgba(0,0,0,0.35)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },
  undoBtn: { width: '100%', height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: '#666666', borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)', elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 6 },
  undoBtnTxt: { color: 'white', fontSize: 11, fontWeight: '900', letterSpacing: 0.5 },
  undoBtnIcon: { fontSize: 18, fontWeight: '900' },
  undoBtnTxtDisabled: { color: 'rgba(255,255,255,0.5)' },
  resetModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center' },
  resetModalBox: { backgroundColor: '#dc2626', borderRadius: 28, paddingVertical: 36, paddingHorizontal: 40, width: '55%', maxWidth: 520, alignItems: 'center', borderWidth: 4, borderColor: '#fca5a5' },
  resetModalIcon: { fontSize: 56, marginBottom: 8 },
  resetModalTitle: { color: 'white', fontSize: 40, fontWeight: '900', letterSpacing: 4, marginBottom: 12 },
  resetModalMsg: { color: 'white', fontSize: 22, fontWeight: '800', textAlign: 'center', marginBottom: 28, lineHeight: 30 },
  resetModalButtons: { flexDirection: 'column', gap: 12, width: '100%' },
  resetModalScore: { paddingVertical: 18, borderRadius: 16, backgroundColor: '#7a1414', alignItems: 'center', borderBottomWidth: 3, borderBottomColor: '#450a0a' },
  resetModalScoreTxt: { color: 'white', fontSize: 18, fontWeight: '900', letterSpacing: 2 },
  resetModalAll: { paddingVertical: 18, borderRadius: 16, backgroundColor: '#5a0e0e', alignItems: 'center', borderBottomWidth: 3, borderBottomColor: '#2d0606' },
  resetModalAllTxt: { color: 'white', fontSize: 18, fontWeight: '900', letterSpacing: 2 },
  resetModalCancel: { paddingVertical: 18, borderRadius: 16, borderWidth: 3, borderColor: 'white', alignItems: 'center' },
  resetModalCancelTxt: { color: 'white', fontSize: 18, fontWeight: '900', letterSpacing: 2 },
  resetModalConfirm: { flex: 1, paddingVertical: 18, borderRadius: 16, backgroundColor: 'white', alignItems: 'center' },
  resetModalConfirmTxt: { color: '#dc2626', fontSize: 18, fontWeight: '900', letterSpacing: 2 },
  finishModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', alignItems: 'center', justifyContent: 'center' },
  finishModalBox: { backgroundColor: '#2e1065', borderWidth: 4, borderColor: '#a78bfa', borderRadius: 20, padding: 32, width: '55%', maxWidth: 520, alignItems: 'center' },
  finishModalTitle: { color: 'white', fontSize: 22, fontWeight: '900', letterSpacing: 3, marginBottom: 12 },
  finishModalMsg: { color: 'white', fontSize: 20, fontWeight: '900', marginBottom: 12, textAlign: 'center' },
  finishNameW: { color: 'white', fontSize: 20, fontWeight: '900' },
  finishNameY: { color: '#f5a623', fontSize: 20, fontWeight: '900' },
  finishModalSub: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '600', textAlign: 'center', lineHeight: 19, marginBottom: 24 },
  finishWinnerTxt: { color: '#4ade80', fontSize: 18, fontWeight: '900', textAlign: 'center', marginBottom: 12 },
  finishMatchLabel: { color: '#f5a623', fontSize: 11, fontWeight: '900', letterSpacing: 1, textAlign: 'center', marginBottom: 10 },
  finishGamesBox: { width: '100%', backgroundColor: '#0d0d14', borderRadius: 12, borderWidth: 1, borderColor: '#2a2a3a', padding: 12, marginBottom: 16, maxHeight: 200 },
  finishGamesTitle: { color: '#f5a623', fontSize: 9, fontWeight: '900', letterSpacing: 2, marginBottom: 8 },
  finishGameRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 5, borderBottomWidth: 0.5, borderBottomColor: '#1f2937', gap: 8 },
  finishGameNum: { color: '#6b7280', fontSize: 11, fontWeight: '900', width: 28 },
  finishGameScore: { color: 'white', fontSize: 13, fontWeight: '900', width: 100, textAlign: 'center' },
  finishGameType: { color: '#7dd3fc', fontSize: 10, fontWeight: '700', flex: 1 },
  finishGameWinner: { color: '#4ade80', fontSize: 11, fontWeight: '700', flexShrink: 1 },
  finishModalButtons: { flexDirection: 'row', gap: 14, width: '100%' },
  finishModalCancel: { flex: 1, paddingVertical: 16, backgroundColor: 'rgba(0,0,0,0.25)', borderRadius: 14, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
  finishModalCancelTxt: { color: 'white', fontWeight: '900', fontSize: 13, letterSpacing: 1 },
  finishModalConfirm: { flex: 1, paddingVertical: 16, backgroundColor: 'white', borderRadius: 14, alignItems: 'center' },
  finishModalConfirmTxt: { color: '#2e1065', fontWeight: '900', fontSize: 13, letterSpacing: 1 },
  exitNoSaveBtn: { width: '100%', marginTop: 14, paddingVertical: 16, backgroundColor: '#1a0505', borderWidth: 2, borderColor: '#000', borderRadius: 14, alignItems: 'center' },
  exitNoSaveBtnTxt: { color: 'white', fontWeight: '900', fontSize: 13, letterSpacing: 1 },
  resultModalBox: { borderRadius: 20, padding: 32, width: '55%', maxWidth: 520, alignItems: 'center', borderWidth: 4 },
  resultModalOk: { backgroundColor: '#1a0a3e', borderColor: '#7c3aed' },
  resultModalErr: { backgroundColor: '#1c1c1c', borderColor: '#4b5563' },
  resultModalTitle: { color: 'white', fontSize: 22, fontWeight: '900', letterSpacing: 3, marginBottom: 14, textAlign: 'center' },
  resultModalMsg: { color: 'rgba(255,255,255,0.85)', fontSize: 15, fontWeight: '700', textAlign: 'center', lineHeight: 24, marginBottom: 28 },
  resultModalBtn: { width: '60%', paddingVertical: 16, borderRadius: 14, alignItems: 'center' },
  resultModalBtnOk: { backgroundColor: '#7c3aed' },
  resultModalBtnErr: { backgroundColor: '#4b5563' },
  resultModalBtnTxt: { color: 'white', fontSize: 15, fontWeight: '900', letterSpacing: 1 },
  // Phone stubs in tablet stylesheet (non usati)
  playerName: { color: 'white', fontSize: 20, fontWeight: '900', letterSpacing: 1, textAlign: 'center' },
  playerNameY: { color: '#f5a623' },
  playerNameCat: { color: '#0ea5e9', fontSize: 10, fontWeight: '700' },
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
  adBanner: { flex: 1, backgroundColor: '#12304d', borderWidth: 2, borderColor: 'rgba(255,255,255,0.2)', borderStyle: 'dashed', borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 2 },
  colCenter: { flex: 1, gap: 6, alignItems: 'center' },
  matchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  matchBox: { borderRadius: 16, paddingHorizontal: 20, paddingVertical: 5, minWidth: 68, alignItems: 'center', borderWidth: 3, borderColor: '#000' },
  matchBoxW: { backgroundColor: 'white' },
  matchBoxY: { backgroundColor: '#f5a623' },
  matchNum: { color: '#000', fontSize: 50, fontWeight: '900' },
  matchVs: { color: '#525252', fontSize: 14, fontWeight: '900' },
  display: { backgroundColor: '#000', borderRadius: 10, width: '100%', height: 34, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  displayTxt: { color: '#22c55e', fontSize: 20, fontWeight: '900', letterSpacing: 1 },
  displayTxtNeg: { color: '#ef4444' },
  keypadWrap: { width: '100%', alignItems: 'center' },
  keypad: { width: '100%', gap: 6 },
  keyRow: { flexDirection: 'row', gap: 6 },
  key: { flex: 1, aspectRatio: 1.3, maxHeight: 66, backgroundColor: 'white', borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  keyTxt: { color: '#000', fontSize: 26, fontWeight: '900' },
  rmtWrap: { flex: 1, justifyContent: 'flex-end', gap: 8 },
  rmtRow: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end', alignItems: 'center' },
  btnR: { width: 90, height: 90, borderRadius: 16, backgroundColor: '#950E0E', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  btnM: { width: 90, height: 90, borderRadius: 16, backgroundColor: '#3ba7e8', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  btnT: { width: 90, height: 90, borderRadius: 16, backgroundColor: '#2D736C', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#000' },
  btnActive: { borderWidth: 4, borderColor: 'white' },
  rmtTxt: { color: 'white', fontSize: 21, fontWeight: '900' },
  finishBtn: { backgroundColor: '#7c3aed', borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  finishBtnTxt: { color: 'white', fontSize: 13, fontWeight: '900', letterSpacing: 1 },
});


const phoneStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#1C2623', flexDirection: 'row', paddingHorizontal: 10, gap: 10 },
  colSide: { flex: 1, gap: 8 },
  colCenter: { width: 240, gap: 6, alignItems: 'center' },
  playerName: { color: 'white', fontSize: 11, fontWeight: '900', letterSpacing: 1, textAlign: 'center' },
  playerNameY: { color: '#f5a623' },
  playerNameCat: { color: '#0ea5e9', fontSize: 10, fontWeight: '700' },
  scoreBox: { height: '48%', borderRadius: 18, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', paddingHorizontal: 8, borderColor: '#ffffff' },
  scoreBoxBlack: { backgroundColor: '#1c2623', borderWidth: 2 },
  scoreBoxMatch: { backgroundColor: '#082030', borderColor: '#0ea5e9' },
  scoreW: { color: 'white', fontSize: 100, fontFamily: 'BebasNeue', lineHeight: 100, includeFontPadding: false, textAlign: 'center' },
  scoreY: { color: '#f5a623', fontSize: 100, fontFamily: 'BebasNeue', lineHeight: 100, includeFontPadding: false, textAlign: 'center' },
  scoreMatch: { color: '#3ba7e8', fontSize: 120, fontFamily: 'BebasNeue', lineHeight: 120, includeFontPadding: false, textAlign: 'center' },
  scoreEmpty: { color: '#333', fontSize: 70, fontWeight: '900' },
  scoreBorderW: { borderColor: 'white' },
  scoreBorderY: { borderColor: '#f5a623' },
  under: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 64 },
  lastCol: { flex: 1, minWidth: 0 },
  lastLabel: { color: 'white', fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  lastLabelY: { color: '#d9a404' },
  lastVal: { color: 'white', fontSize: 32, fontWeight: '900' },
  lastValY: { color: '#d9a404' },
  circleW: { width: 89, height: '100%', borderRadius: 14, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  circleY: { width: 90, height: '100%', borderRadius: 14, backgroundColor: '#D9A404', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  circleTxt: { color: '#000', fontSize: 34, fontWeight: '900' },
  adBanner: { flex: 1, backgroundColor: '#1c2623', borderWidth: 2, borderColor: 'rgba(255,255,255,0.2)', borderStyle: 'dashed', borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 2 },
  matchRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  matchBox: { borderRadius: 12, paddingHorizontal: 16, paddingVertical: 3, minWidth: 44, alignItems: 'center' },
  matchBoxW: { backgroundColor: 'white' },
  matchBoxY: { backgroundColor: '#d9a404' },
  matchNum: { color: '#000', fontSize: 20, fontWeight: '900' },
  matchVs: { color: '#525252', fontSize: 11, fontWeight: '900' },
  display: { backgroundColor: '#000', borderRadius: 12, width: '100%', height: 34, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  displayTxt: { color: '#2D736C', fontSize: 20, fontWeight: '900' },
  displayTxtNeg: { color: '#ef4444' },
  keypadWrap: { width: '100%', alignItems: 'center', flex: 1, justifyContent: 'center' },
  keypad: { width: '100%', gap: 4 },
  keyRow: { flexDirection: 'row', gap: 4 },
  key: { flex: 1, aspectRatio: 1.5, maxHeight: 56, backgroundColor: 'white', borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  keyActive: { backgroundColor: '#fbbf24' },
  keyPressed: { transform: [{ scale: 0.91 }], opacity: 0.75 },
  btnPressed: { transform: [{ scale: 0.94 }], opacity: 0.8 },
  keyTxt: { color: '#1C2623', fontSize: 27, fontWeight: '900' },
  rmtWrap: { flex: 1, justifyContent: 'flex-end', gap: 6 },
  rmtRow: { flexDirection: 'row', gap: 5, justifyContent: 'flex-end', alignItems: 'center' },
  btnR: { width: 64, height: 45, borderRadius: 12, backgroundColor: '#950E0E', alignItems: 'center', justifyContent: 'center' },
  btnM: { width: 64, height: 45, borderRadius: 12, backgroundColor: '#3ba7e8', alignItems: 'center', justifyContent: 'center' },
  btnT: { width: 64, height: 45, borderRadius: 12, backgroundColor: '#2D736C', alignItems: 'center', justifyContent: 'center' },
  btnActive: { borderWidth: 3, borderColor: 'white' },
  rmtBtnActive: { borderWidth: 2, borderColor: 'white' },
  rmtTxt: { color: 'white', fontSize: 26, fontWeight: '900' },
  finishBtn: { backgroundColor: '#7c3aed', borderRadius: 8, paddingVertical: 8, alignItems: 'center' },
  finishBtnTxt: { color: 'white', fontSize: 9, fontWeight: '900' },
  finishModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', alignItems: 'center', justifyContent: 'center' },
  finishModalBox: { backgroundColor: '#2e1065', borderWidth: 3, borderColor: '#a78bfa', borderRadius: 16, padding: 22, width: '75%', alignItems: 'center' },
  finishModalTitle: { color: 'white', fontSize: 16, fontWeight: '900', letterSpacing: 2, marginBottom: 8 },
  finishModalMsg: { color: 'white', fontSize: 14, fontWeight: '900', marginBottom: 8, textAlign: 'center' },
  finishNameW: { color: 'white', fontSize: 14, fontWeight: '900' },
  finishNameY: { color: '#f5a623', fontSize: 14, fontWeight: '900' },
  finishModalSub: { color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: '600', textAlign: 'center', lineHeight: 15, marginBottom: 16 },
  finishModalButtons: { flexDirection: 'row', gap: 10, width: '100%' },
  finishModalCancel: { flex: 1, paddingVertical: 11, backgroundColor: 'rgba(0,0,0,0.25)', borderRadius: 10, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
  finishModalCancelTxt: { color: 'white', fontWeight: '900', fontSize: 10 },
  finishModalConfirm: { flex: 1, paddingVertical: 11, backgroundColor: 'white', borderRadius: 10, alignItems: 'center' },
  finishModalConfirmTxt: { color: '#2e1065', fontWeight: '900', fontSize: 10 },
  exitNoSaveBtn: { width: '100%', marginTop: 10, paddingVertical: 12, backgroundColor: '#1a0505', borderWidth: 2, borderColor: '#000', borderRadius: 10, alignItems: 'center' },
  exitNoSaveBtnTxt: { color: 'white', fontWeight: '900', fontSize: 10 },
  resetModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center' },
  resetModalBox: { backgroundColor: '#1a0505', borderRadius: 20, padding: 24, width: '70%', alignItems: 'center', borderWidth: 2, borderColor: '#dc2626' },
  resetModalIcon: { fontSize: 32 },
  resetModalTitle: { color: 'white', fontSize: 22, fontWeight: '900' },
  resetModalMsg: { color: 'white', fontSize: 14, fontWeight: '700', textAlign: 'center', marginVertical: 12 },
  resetModalButtons: { flexDirection: 'column', gap: 8, width: '100%' },
  resetModalScore: { paddingVertical: 12, borderRadius: 10, backgroundColor: '#7a1414', alignItems: 'center' },
  resetModalScoreTxt: { color: 'white', fontSize: 13, fontWeight: '900' },
  resetModalAll: { paddingVertical: 12, borderRadius: 10, backgroundColor: '#5a0e0e', alignItems: 'center' },
  resetModalAllTxt: { color: 'white', fontSize: 13, fontWeight: '900' },
  resetModalCancel: { paddingVertical: 12, borderRadius: 10, borderWidth: 2, borderColor: 'rgba(255,255,255,0.3)', alignItems: 'center' },
  resetModalCancelTxt: { color: '#9ca3af', fontSize: 12, fontWeight: '900' },
  resetModalConfirm: { flex: 1, paddingVertical: 12, borderRadius: 10, backgroundColor: 'white', alignItems: 'center' },
  resetModalConfirmTxt: { color: '#dc2626', fontSize: 12, fontWeight: '900' },
  resultModalBox: { borderRadius: 16, padding: 22, width: '75%', alignItems: 'center', borderWidth: 3 },
  resultModalOk: { backgroundColor: '#1a0a3e', borderColor: '#7c3aed' },
  resultModalErr: { backgroundColor: '#1c1c1c', borderColor: '#4b5563' },
  resultModalTitle: { color: 'white', fontSize: 14, fontWeight: '900', letterSpacing: 2, marginBottom: 10, textAlign: 'center' },
  resultModalMsg: { color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: '700', textAlign: 'center', lineHeight: 17, marginBottom: 18 },
  resultModalBtn: { width: '60%', paddingVertical: 11, borderRadius: 10, alignItems: 'center' },
  resultModalBtnOk: { backgroundColor: '#7c3aed' },
  resultModalBtnErr: { backgroundColor: '#4b5563' },
  resultModalBtnTxt: { color: 'white', fontSize: 12, fontWeight: '900', letterSpacing: 1 },
  // Tablet stubs
  nameLabel: { color: 'white', fontSize: 15, fontWeight: '900', letterSpacing: 1, textAlign: 'center', height: 28 },
  nameLabelY: { color: '#f5a623' },
  gameTitle: { color: '#a78bfa', fontSize: 16, fontWeight: '900', letterSpacing: 3 },
  tournamentName: { color: 'white', fontSize: 12, fontWeight: '700' },
  tableInfoNew: { alignItems: 'center' },
  tableNameNew: { color: '#6b7280', fontSize: 10, fontWeight: '700' },
  scoreCard: { height: '46%', borderRadius: 24, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', borderWidth: 3, overflow: 'hidden', paddingHorizontal: 8, paddingTop: 6 },
  scoreCardW: { borderColor: 'white' },
  scoreCardY: { borderColor: '#f5a623' },
  miniMatchBadge: { position: 'absolute', top: 8, alignSelf: 'center', minWidth: 60, paddingHorizontal: 18, paddingVertical: 8, borderRadius: 14 },
  miniMatchBadgeW: { backgroundColor: 'white' },
  miniMatchBadgeY: { backgroundColor: '#f5a623' },
  miniMatchBadgeTxt: { color: '#000', fontSize: 34, fontWeight: '900', textAlign: 'center' },
  scoreW: { color: 'white', fontSize: 157, fontFamily: 'BebasNeue', lineHeight: 157, includeFontPadding: false, textAlign: 'center' },
  scoreY: { color: '#d9a404', fontSize: 130, fontFamily: 'BebasNeue', lineHeight: 130, includeFontPadding: false, textAlign: 'center' },
  ultimoTiroInner: { position: 'absolute', bottom: 10, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.15)', paddingTop: 12 },
  ultimoTiroLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 13, fontWeight: '800', letterSpacing: 1 },
  ultimoTiroLabelY: { color: 'rgba(245,166,35,0.8)' },
  ultimoTiroVal: { color: 'white', fontSize: 34, fontWeight: '900' },
  ultimoTiroValY: { color: '#f5a623' },
  assegnaBtnW: { height: 62, borderRadius: 14, backgroundColor: '#f0f0f0', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.14)', paddingHorizontal: 8, elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.32, shadowRadius: 6 },
  assegnaPlusW: { color: '#000', fontSize: 24, fontWeight: '900', lineHeight: 24 },
  assegnaBtnWTxt: { color: '#000', fontSize: 11, fontWeight: '900', letterSpacing: 0.3, flexShrink: 1 },
  assegnaBtnY: { height: 62, borderRadius: 14, backgroundColor: '#f5a623', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)', paddingHorizontal: 8, elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 6 },
  assegnaPlusY: { color: '#000', fontSize: 24, fontWeight: '900', lineHeight: 24 },
  assegnaBtnYTxt: { color: '#000', fontSize: 11, fontWeight: '900', letterSpacing: 0.3, flexShrink: 1 },
  adFrame: { flex: 1, minHeight: 70, borderRadius: 16, borderWidth: 2, borderColor: 'rgba(255,255,255,0.25)', overflow: 'hidden', backgroundColor: '#0d2038' },
  clubLogoSlotTall: { flex: 1, minHeight: 84 },
  clubLogoImgNew: { flex: 1, width: '100%', borderRadius: 16, backgroundColor: 'white' },
  clubLogoPlaceholderBox: { flex: 1, borderRadius: 16, backgroundColor: '#0d2038', borderWidth: 2, borderColor: 'rgba(255,255,255,0.15)', borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  clubLogoPlaceholderTxt: { fontSize: 32, opacity: 0.3 },
  terminaBtn: { width: '100%', height: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: '#7c3aed', borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)', elevation: 6, shadowColor: '#7c3aed', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.5, shadowRadius: 6 },
  terminaBtnTxt: { color: 'white', fontSize: 13, fontWeight: '900', letterSpacing: 1 },
  puntiRow: { width: '100%', flexDirection: 'row', gap: 8 },
  puntiBox: { borderRadius: 14, borderWidth: 2, borderColor: '#a78bfa', backgroundColor: '#08131f', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 8 },
  puntiLabel: { color: 'white', fontSize: 10, fontWeight: '800', letterSpacing: 0.3 },
  puntiVal: { color: '#a78bfa', fontSize: 20, fontWeight: '900' },
  puntiValNeg: { color: '#ef4444' },
  invertBtn: { width: 72, borderRadius: 14, backgroundColor: '#4b5563', borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)', alignItems: 'center', justifyContent: 'center', elevation: 4, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, shadowRadius: 4 },
  invertBtnTxt: { color: 'white', fontSize: 9, fontWeight: '900', letterSpacing: 0.5 },
  keypadFlex: { width: '100%', flex: 1, gap: 6 },
  keyRowFlex: { flex: 1, flexDirection: 'row', gap: 6 },
  keyFlex: { flex: 1, backgroundColor: '#dedede', borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.12)', elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.32, shadowRadius: 6 },
  colCenterNew: { flex: 0.92, gap: 8, alignItems: 'center' },
  rmtRowFull: { width: '100%', flexDirection: 'row', gap: 8, height: 64 },
  rmtBtnR: { flex: 1, backgroundColor: '#e8433a', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)', elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 6 },
  rmtBtnM: { flex: 1, backgroundColor: '#3ba7e8', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)', elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 6 },
  rmtBtnT: { flex: 1, backgroundColor: '#1ea55f', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)', elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 6 },
  rmtBtnActive: { borderWidth: 3, borderColor: 'white' },
  rmtBtnTxt: { color: 'white', fontSize: 14, fontWeight: '900', letterSpacing: 1, textShadowColor: 'rgba(0,0,0,0.35)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },
  undoBtn: { width: '100%', height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: '#4b5563', borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)', elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 6 },
  undoBtnTxt: { color: 'white', fontSize: 11, fontWeight: '900', letterSpacing: 0.5 },
  undoBtnIcon: { fontSize: 18, fontWeight: '900' },
  undoBtnTxtDisabled: { color: 'rgba(255,255,255,0.5)' },
});
