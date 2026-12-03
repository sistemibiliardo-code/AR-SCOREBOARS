import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, Pressable, StyleSheet, Alert,
  TextInput, ScrollView, Modal
} from 'react-native';
import { fetchActiveSession, patchSession, postGame, finishSession } from '../services/api';
import { saveSession, getActiveSessionForBilliard, updateSessionLocal, enqueuePendingSync } from '../db/sessionRepository';
import { isOnline, syncPendingItems } from '../services/syncService';
import { Game } from '../types';

interface Props {
  billiard: any;
  onBack: () => void;
}

export default function LiveScoreboardScreen({ billiard, onBack }: Props) {
  const [session, setSession] = useState<any>(null);
  const [timerRunning, setTimerRunning] = useState(false);
  const [displayInput, setDisplayInput] = useState('');
  const [online, setOnline] = useState(true);
  const [pendingSync, setPendingSync] = useState(false);
  const [loading, setLoading] = useState(true);
  const [editingP1, setEditingP1] = useState(false);
  const [editingP2, setEditingP2] = useState(false);
  const [editName1, setEditName1] = useState('');
  const [editName2, setEditName2] = useState('');
  const [confirmModal, setConfirmModal] = useState<{
    show: boolean; message: string; onConfirm: () => void;
  }>({ show: false, message: '', onConfirm: () => {} });

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const syncTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    loadSession();
    const poll = setInterval(async () => {
      setOnline(await isOnline());
    }, 5000);
    return () => clearInterval(poll);
  }, []);

  useEffect(() => {
    if (timerRunning) {
      timerRef.current = setInterval(() => {
        setSession((prev: any) => {
          if (!prev) return prev;
          const newSeconds = (prev.timer_seconds || 0) + 1;
          updateSessionLocal(prev.id, { timer_seconds: newSeconds });
          return { ...prev, timer_seconds: newSeconds };
        });
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [timerRunning]);

  useEffect(() => {
    syncTimerRef.current = setInterval(async () => {
      if (session?.id) {
        const now = await isOnline();
        if (now && pendingSync) {
          await syncPendingItems();
          setPendingSync(false);
        }
      }
    }, 30000);
    return () => { if (syncTimerRef.current) clearInterval(syncTimerRef.current); };
  }, [session, pendingSync]);

  async function loadSession() {
    setLoading(true);
    const onlineNow = await isOnline();
    setOnline(onlineNow);

    if (onlineNow) {
      const res = await fetchActiveSession(billiard.code);
      if (res.ok && res.data) {
        saveSession(res.data, billiard.name, billiard.code);
        setSession(res.data);
        setTimerRunning(res.data.status === 'active');
      } else {
        const local = getActiveSessionForBilliard(billiard.id);
        if (local) {
          setSession(local);
          setPendingSync(local.pending_sync === 1);
        } else {
          Alert.alert('Nessuna sessione', 'Nessuna partita attiva su questo biliardo.', [
            { text: 'OK', onPress: onBack }
          ]);
        }
      }
    } else {
      const local = getActiveSessionForBilliard(billiard.id);
      if (local) {
        setSession(local);
        setPendingSync(local.pending_sync === 1);
      } else {
        Alert.alert('Offline', 'Nessuna sessione in cache per questo biliardo.', [
          { text: 'OK', onPress: onBack }
        ]);
      }
    }
    setLoading(false);
  }

  function changePoints(player: 1 | 2, delta: number) {
    const value = parseInt(displayInput) || 0;
    if (value === 0) return;
    const amount = value * delta;

    setSession((prev: any) => {
      if (!prev) return prev;
      const field = player === 1 ? 'player1_score' : 'player2_score';
      const nextVal = Math.max(0, (prev[field] || 0) + amount);
      const updated = { ...prev, [field]: nextVal };
      updateSessionLocal(prev.id, { [field]: nextVal, pending_sync: 1 });
      syncScore(prev.id, player, nextVal);
      return updated;
    });
    setDisplayInput('');
  }

  async function syncScore(id: string, player: 1 | 2, value: number) {
    const field = player === 1 ? 'player1_score' : 'player2_score';
    const onlineNow = await isOnline();
    if (onlineNow) {
      patchSession(id, { [field]: value });
    } else {
      enqueuePendingSync('session_update', id, { [field]: value });
      setPendingSync(true);
    }
  }

  function handleFinePartita() {
    if (!session?.id) return;
    setConfirmModal({
      show: true,
      message: 'Confermare la fine della PARTITA attuale?',
      onConfirm: eseguiFinePartita,
    });
  }

  async function eseguiFinePartita() {
    if (!session) return;
    const p1 = session.player1_score || 0;
    const p2 = session.player2_score || 0;
    const winner_id: 1 | 2 | null = p1 > p2 ? 1 : p2 > p1 ? 2 : null;
    const timerSec = session.timer_seconds || 0;

    const newGame: Game = {
      id: Date.now().toString(),
      session_id: session.id,
      player1_score: p1,
      player2_score: p2,
      winner_id,
      timer_seconds: timerSec,
      created_at: new Date().toISOString(),
    };

    const newM1 = winner_id === 1 ? (session.player1_matches || 0) + 1 : (session.player1_matches || 0);
    const newM2 = winner_id === 2 ? (session.player2_matches || 0) + 1 : (session.player2_matches || 0);
    const newGames = [newGame, ...(session.games || [])];

    const updated = {
      ...session,
      player1_score: 0,
      player2_score: 0,
      player1_matches: newM1,
      player2_matches: newM2,
      timer_seconds: 0,
      games: newGames,
    };

    setSession(updated);
    setTimerRunning(false);
    setDisplayInput('');

    updateSessionLocal(session.id, {
      player1_score: 0,
      player2_score: 0,
      player1_matches: newM1,
      player2_matches: newM2,
      timer_seconds: 0,
      games: newGames,
      pending_sync: 1,
    });

    const onlineNow = await isOnline();
    if (onlineNow) {
      postGame(session.id, p1, p2, winner_id, timerSec);
    } else {
      enqueuePendingSync('game', session.id, {
        session_id: session.id,
        player1_score: p1,
        player2_score: p2,
        winner_id,
        timer_seconds: timerSec,
      });
      setPendingSync(true);
    }
  }

  function handleFineMatch() {
    if (!session?.id) return;
    setConfirmModal({
      show: true,
      message: 'Terminare DEFINITIVAMENTE il match?',
      onConfirm: eseguiFineMatch,
    });
  }

  async function eseguiFineMatch() {
    if (!session) return;
    updateSessionLocal(session.id, { status: 'finished', finished_at: new Date().toISOString(), pending_sync: 1 });
    const onlineNow = await isOnline();
    if (onlineNow) {
      await finishSession(session.id);
    } else {
      enqueuePendingSync('session_finish', session.id, { status: 'finished' });
      setPendingSync(true);
    }
    onBack();
  }

  async function handleManualSync() {
    const result = await syncPendingItems();
    if (result.synced > 0) {
      setPendingSync(false);
      Alert.alert('Sync completato', `${result.synced} operazioni sincronizzate.`);
    } else {
      Alert.alert('Sync', online ? 'Nessun dato in attesa.' : 'Sei offline.');
    }
  }

  function formatTimer(seconds: number) {
    const s = seconds || 0;
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }

  if (loading) return (
    <View style={styles.center}>
      <Text style={styles.loadingText}>CARICAMENTO...</Text>
    </View>
  );

  if (!session) return null;

  return (
    <View style={styles.container}>

      <Modal visible={confirmModal.show} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalMessage}>{confirmModal.message}</Text>
            <View style={styles.modalButtons}>
              <Pressable
                style={styles.modalCancel}
                onPress={() => setConfirmModal(p => ({ ...p, show: false }))}
              >
                <Text style={styles.modalCancelText}>ANNULLA</Text>
              </Pressable>
              <Pressable
                style={styles.modalConfirm}
                onPress={() => {
                  setConfirmModal(p => ({ ...p, show: false }));
                  confirmModal.onConfirm();
                }}
              >
                <Text style={styles.modalConfirmText}>CONFERMA</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <View style={styles.layout}>

        {/* COLONNA SINISTRA: G1 */}
        <View style={styles.colSide}>
          <Pressable onPress={() => { setEditName1(session.player1_name); setEditingP1(true); }}>
            {editingP1 ? (
              <TextInput
                autoFocus
                style={styles.nameInput}
                value={editName1}
                onChangeText={t => setEditName1(t.toUpperCase())}
                onBlur={() => {
                  updateSessionLocal(session.id, { player1_name: editName1 });
                  setSession((p: any) => ({ ...p, player1_name: editName1 }));
                  setEditingP1(false);
                }}
                onSubmitEditing={() => {
                  updateSessionLocal(session.id, { player1_name: editName1 });
                  setSession((p: any) => ({ ...p, player1_name: editName1 }));
                  setEditingP1(false);
                }}
              />
            ) : (
              <Text style={styles.playerNameWhite}>{session.player1_name}</Text>
            )}
          </Pressable>
          <View style={[styles.scoreBox, styles.scoreBoxWhite]}>
            <Text style={styles.scoreWhite}>{session.player1_score || 0}</Text>
          </View>
        </View>

        {/* COLONNA CENTRALE */}
        <View style={styles.colCenter}>

          <View style={styles.centerHeader}>
            <Pressable onPress={onBack}>
              <Text style={styles.backBtn}>←</Text>
            </Pressable>
            <View style={styles.centerHeaderInfo}>
              <Text style={styles.billiardName}>{billiard.name}</Text>
              <Text style={styles.billiardCode}>{billiard.code}</Text>
            </View>
            <View style={[styles.badgeSmall, online ? styles.badgeOnline : styles.badgeOffline]}>
              <Text style={styles.badgeSmallText}>{online ? '●' : '○'}</Text>
            </View>
          </View>

          <View style={styles.displayBox}>
            <Text style={styles.displayText}>{displayInput || '0'}</Text>
          </View>

          <View style={styles.keypad}>
            {[['1','2','3'],['4','5','6'],['7','8','9'],['G1','0','G2']].map((row, ri) => (
              <View key={ri} style={styles.keypadRow}>
                {row.map(key => {
                  if (key === 'G1') return (
                    <View key={key} style={styles.keypadGCol}>
                      <Pressable style={[styles.keyG, styles.keyG1]} onPress={() => changePoints(1, 1)}>
                        <Text style={styles.keyGText}>G1 +</Text>
                      </Pressable>
                      <Pressable style={[styles.keyG, styles.keyGMinus]} onPress={() => changePoints(1, -1)}>
                        <Text style={styles.keyGMinusText}>−</Text>
                      </Pressable>
                    </View>
                  );
                  if (key === 'G2') return (
                    <View key={key} style={styles.keypadGCol}>
                      <Pressable style={[styles.keyG, styles.keyG2]} onPress={() => changePoints(2, 1)}>
                        <Text style={styles.keyGText}>G2 +</Text>
                      </Pressable>
                      <Pressable style={[styles.keyG, styles.keyGMinus]} onPress={() => changePoints(2, -1)}>
                        <Text style={styles.keyGMinusText}>−</Text>
                      </Pressable>
                    </View>
                  );
                  return (
                    <Pressable
                      key={key}
                      style={styles.keyNum}
                      onPress={() => setDisplayInput(prev => (prev + key).slice(-3))}
                    >
                      <Text style={styles.keyNumText}>{key}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>

          <View style={styles.timerRow}>
            <Pressable
              style={styles.timerReset}
              onPress={() => {
                setTimerRunning(false);
                updateSessionLocal(session.id, { timer_seconds: 0, timer_running: 0 });
                setSession((p: any) => ({ ...p, timer_seconds: 0 }));
              }}
            >
              <Text style={styles.timerResetText}>RESET</Text>
            </Pressable>
            <Pressable
              style={[styles.timerStart, timerRunning ? styles.timerStop : styles.timerGo]}
              onPress={() => setTimerRunning(r => !r)}
            >
              <Text style={[styles.timerStartText, timerRunning ? styles.timerStopText : styles.timerGoText]}>
                {timerRunning ? 'STOP' : 'START'}
              </Text>
            </Pressable>
          </View>
          <View style={styles.timerDisplay}>
            <Text style={styles.timerText}>{formatTimer(session.timer_seconds)}</Text>
          </View>

        </View>

        {/* COLONNA DESTRA: G2 */}
        <View style={styles.colSide}>
          <Pressable onPress={() => { setEditName2(session.player2_name); setEditingP2(true); }}>
            {editingP2 ? (
              <TextInput
                autoFocus
                style={[styles.nameInput, styles.nameInputYellow]}
                value={editName2}
                onChangeText={t => setEditName2(t.toUpperCase())}
                onBlur={() => {
                  updateSessionLocal(session.id, { player2_name: editName2 });
                  setSession((p: any) => ({ ...p, player2_name: editName2 }));
                  setEditingP2(false);
                }}
                onSubmitEditing={() => {
                  updateSessionLocal(session.id, { player2_name: editName2 });
                  setSession((p: any) => ({ ...p, player2_name: editName2 }));
                  setEditingP2(false);
                }}
              />
            ) : (
              <Text style={styles.playerNameYellow}>{session.player2_name}</Text>
            )}
          </Pressable>
          <View style={[styles.scoreBox, styles.scoreBoxYellow]}>
            <Text style={styles.scoreYellow}>{session.player2_score || 0}</Text>
          </View>

          <View style={styles.matchesRow}>
            <View style={styles.matchesBox}>
              <Text style={styles.matchesLabel}>PARTITE</Text>
              <Text style={[styles.matchesScore, { color: 'white' }]}>{session.player1_matches || 0}</Text>
              <View style={styles.matchesBtns}>
                <Pressable style={styles.matchBtn} onPress={() => {
                  const v = Math.max(0, (session.player1_matches || 0) - 1);
                  setSession((p: any) => ({ ...p, player1_matches: v }));
                  updateSessionLocal(session.id, { player1_matches: v });
                }}>
                  <Text style={styles.matchBtnText}>−</Text>
                </Pressable>
                <Pressable style={[styles.matchBtn, styles.matchBtnPlus]} onPress={() => {
                  const v = (session.player1_matches || 0) + 1;
                  setSession((p: any) => ({ ...p, player1_matches: v }));
                  updateSessionLocal(session.id, { player1_matches: v });
                }}>
                  <Text style={[styles.matchBtnText, { color: '#000' }]}>+</Text>
                </Pressable>
              </View>
            </View>
            <View style={[styles.matchesBox, styles.matchesBoxYellow]}>
              <Text style={styles.matchesLabel}>PARTITE</Text>
              <Text style={[styles.matchesScore, { color: '#ffc107' }]}>{session.player2_matches || 0}</Text>
              <View style={styles.matchesBtns}>
                <Pressable style={[styles.matchBtn, styles.matchBtnYellow]} onPress={() => {
                  const v = Math.max(0, (session.player2_matches || 0) - 1);
                  setSession((p: any) => ({ ...p, player2_matches: v }));
                  updateSessionLocal(session.id, { player2_matches: v });
                }}>
                  <Text style={[styles.matchBtnText, { color: '#ffc107' }]}>−</Text>
                </Pressable>
                <Pressable style={[styles.matchBtn, styles.matchBtnPlusYellow]} onPress={() => {
                  const v = (session.player2_matches || 0) + 1;
                  setSession((p: any) => ({ ...p, player2_matches: v }));
                  updateSessionLocal(session.id, { player2_matches: v });
                }}>
                  <Text style={[styles.matchBtnText, { color: '#000' }]}>+</Text>
                </Pressable>
              </View>
            </View>
          </View>

          <View style={styles.historyBox}>
            <View style={styles.historyHeader}>
              <Text style={styles.historyTitle}>CRONOLOGIA</Text>
              <Text style={styles.historyBO}>BO{session.target_matches || 1}</Text>
            </View>
            <ScrollView style={styles.historyList}>
              {(session.games || []).length === 0 ? (
                <Text style={styles.historyEmpty}>NESSUN REGISTRO</Text>
              ) : (
                (session.games || []).map((g: Game, i: number) => (
                  <View key={g.id} style={styles.historyItem}>
                    <Text style={styles.historyIndex}>G{(session.games || []).length - i}</Text>
                    <Text style={[styles.historyScore, g.winner_id === 1 ? styles.historyWinWhite : styles.historyLose]}>
                      {g.player1_score}
                    </Text>
                    <View style={styles.historySep} />
                    <Text style={[styles.historyScore, g.winner_id === 2 ? styles.historyWinYellow : styles.historyLose]}>
                      {g.player2_score}
                    </Text>
                  </View>
                ))
              )}
            </ScrollView>
          </View>

          <View style={styles.actionRow}>
            <Pressable style={styles.syncBtn} onPress={handleManualSync}>
              <Text style={styles.syncText}>SYNC{pendingSync ? ' ●' : ''}</Text>
            </Pressable>
            <Pressable style={styles.fineSfidaBtn} onPress={handleFinePartita}>
              <Text style={styles.fineSfidaText}>FINE SFIDA</Text>
            </Pressable>
            <Pressable style={styles.fineMatchBtn} onPress={handleFineMatch}>
              <Text style={styles.fineMatchText}>FINE MATCH</Text>
            </Pressable>
          </View>
        </View>

      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#07080a' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#07080a' },
  loadingText: { color: '#0ea5e9', fontSize: 16, fontWeight: '900', letterSpacing: 4 },

  layout: { flex: 1, flexDirection: 'row', padding: 6, gap: 6 },
  colSide: { flex: 1, flexDirection: 'column', gap: 6 },
  colCenter: { width: 200, flexDirection: 'column', gap: 4 },

  playerNameWhite: { color: 'white', fontSize: 11, fontWeight: '900', letterSpacing: 3, textAlign: 'center' },
  playerNameYellow: { color: '#ffc107', fontSize: 11, fontWeight: '900', letterSpacing: 3, textAlign: 'center' },
  nameInput: { borderWidth: 1, borderColor: 'white', borderRadius: 8, padding: 4, color: 'white', fontSize: 11, fontWeight: '900', textAlign: 'center', backgroundColor: '#000' },
  nameInputYellow: { borderColor: '#ffc107', color: '#ffc107' },

  scoreBox: { flex: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  scoreBoxWhite: { backgroundColor: '#0d0f12', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  scoreBoxYellow: { backgroundColor: '#11100d', borderWidth: 1, borderColor: '#ffd005' },
  scoreWhite: { color: 'white', fontSize: 96, fontWeight: '900', lineHeight: 110 },
  scoreYellow: { color: '#ffc107', fontSize: 96, fontWeight: '900', lineHeight: 110 },

  centerHeader: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  backBtn: { color: '#737373', fontSize: 20, fontWeight: '900', paddingHorizontal: 4 },
  centerHeaderInfo: { flex: 1 },
  billiardName: { color: 'white', fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  billiardCode: { color: '#0ea5e9', fontSize: 8, fontWeight: '700', letterSpacing: 2 },
  badgeSmall: { width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  badgeOnline: { backgroundColor: '#16a34a' },
  badgeOffline: { backgroundColor: '#dc2626' },
  badgeSmallText: { color: 'white', fontSize: 7 },

  displayBox: { backgroundColor: '#111', borderRadius: 8, padding: 6, alignItems: 'center' },
  displayText: { color: '#0ea5e9', fontSize: 24, fontWeight: '900' },

  keypad: { gap: 3 },
  keypadRow: { flexDirection: 'row', gap: 3, height: 44 },
  keyNum: { flex: 1, backgroundColor: '#121316', borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  keyNumText: { color: 'white', fontSize: 16, fontWeight: '900' },
  keypadGCol: { flex: 1, gap: 3 },
  keyG: { flex: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  keyG1: { backgroundColor: 'white' },
  keyG2: { backgroundColor: '#ffd005' },
  keyGMinus: { backgroundColor: '#1a1a1a', borderWidth: 1, borderColor: '#333' },
  keyGText: { color: '#000', fontSize: 11, fontWeight: '900' },
  keyGMinusText: { color: '#888', fontSize: 16, fontWeight: '900' },

  timerRow: { flexDirection: 'row', gap: 4 },
  timerReset: { flex: 1, backgroundColor: '#121316', borderWidth: 1, borderColor: '#333', borderRadius: 8, paddingVertical: 6, alignItems: 'center' },
  timerResetText: { color: '#737373', fontSize: 10, fontWeight: '900' },
  timerStart: { flex: 1.5, borderRadius: 8, paddingVertical: 6, alignItems: 'center', borderWidth: 1 },
  timerGo: { backgroundColor: 'rgba(16,185,129,0.1)', borderColor: 'rgba(16,185,129,0.5)' },
  timerStop: { backgroundColor: 'rgba(239,68,68,0.1)', borderColor: 'rgba(239,68,68,0.5)' },
  timerStartText: { fontSize: 10, fontWeight: '900' },
  timerGoText: { color: '#34d399' },
  timerStopText: { color: '#f87171' },
  timerDisplay: { backgroundColor: '#07080a', borderRadius: 8, paddingVertical: 4, alignItems: 'center', borderWidth: 1, borderColor: '#111' },
  timerText: { color: '#00d4ff', fontSize: 16, fontWeight: '900', letterSpacing: 2 },

  matchesRow: { flexDirection: 'row', gap: 6 },
  matchesBox: { flex: 1, backgroundColor: '#0d0f12', borderRadius: 10, padding: 6, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  matchesBoxYellow: { backgroundColor: '#11100d', borderColor: '#ffd005' },
  matchesLabel: { color: '#525252', fontSize: 8, fontWeight: '700', letterSpacing: 2 },
  matchesScore: { fontSize: 28, fontWeight: '900', marginVertical: 2 },
  matchesBtns: { flexDirection: 'row', gap: 4, width: '100%' },
  matchBtn: { flex: 1, backgroundColor: '#121316', borderRadius: 6, paddingVertical: 4, alignItems: 'center', borderWidth: 2, borderColor: 'white' },
  matchBtnPlus: { backgroundColor: 'white' },
  matchBtnYellow: { borderColor: '#ffd005', borderWidth: 2 },
  matchBtnPlusYellow: { backgroundColor: '#ffd005', borderColor: '#ffd005' },
  matchBtnText: { color: 'white', fontSize: 13, fontWeight: '900' },

  historyBox: { flex: 1, backgroundColor: '#08080a', borderRadius: 10, borderWidth: 1, borderColor: '#111', overflow: 'hidden' },
  historyHeader: { flexDirection: 'row', justifyContent: 'space-between', padding: 6, borderBottomWidth: 1, borderBottomColor: '#111' },
  historyTitle: { color: '#525252', fontSize: 8, fontWeight: '700', letterSpacing: 2 },
  historyBO: { color: '#0ea5e9', fontSize: 8, fontWeight: '700', letterSpacing: 2 },
  historyList: { flex: 1, padding: 4 },
  historyEmpty: { color: '#333', fontSize: 8, fontWeight: '700', letterSpacing: 2, textAlign: 'center', marginTop: 8 },
  historyItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'rgba(17,17,19,0.8)', padding: 6, borderRadius: 8, marginBottom: 4 },
  historyIndex: { color: '#525252', fontSize: 9, fontWeight: '700' },
  historyScore: { fontSize: 13, fontWeight: '900' },
  historyWinWhite: { color: 'white' },
  historyWinYellow: { color: '#ffc107' },
  historyLose: { color: '#525252' },
  historySep: { width: 1, height: 14, backgroundColor: '#333' },

  actionRow: { flexDirection: 'row', gap: 4 },
  syncBtn: { paddingHorizontal: 8, paddingVertical: 10, backgroundColor: '#0f172a', borderWidth: 1, borderColor: 'rgba(14,165,233,0.5)', borderRadius: 8 },
  syncText: { color: '#38bdf8', fontSize: 8, fontWeight: '900' },
  fineSfidaBtn: { flex: 1, backgroundColor: '#064e3b', borderWidth: 1, borderColor: 'rgba(16,185,129,0.5)', borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingVertical: 10 },
  fineSfidaText: { color: '#6ee7b7', fontSize: 10, fontWeight: '900' },
  fineMatchBtn: { flex: 1, backgroundColor: '#7f1d1d', borderWidth: 1, borderColor: 'rgba(239,68,68,0.5)', borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingVertical: 10 },
  fineMatchText: { color: '#fca5a5', fontSize: 10, fontWeight: '900' },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', alignItems: 'center', justifyContent: 'center' },
  modalCard: { backgroundColor: '#0e0f16', borderWidth: 1, borderColor: '#262626', borderRadius: 14, padding: 32, width: '80%', maxWidth: 400, alignItems: 'center' },
  modalMessage: { color: 'white', fontSize: 13, fontWeight: '700', textAlign: 'center', letterSpacing: 1, marginBottom: 24 },
  modalButtons: { flexDirection: 'row', gap: 12, width: '100%' },
  modalCancel: { flex: 1, paddingVertical: 14, backgroundColor: '#111', borderWidth: 1, borderColor: '#262626', borderRadius: 12, alignItems: 'center' },
  modalCancelText: { color: '#737373', fontWeight: '900', fontSize: 12, letterSpacing: 2 },
  modalConfirm: { flex: 1, paddingVertical: 14, backgroundColor: '#ef4444', borderRadius: 12, alignItems: 'center' },
  modalConfirmText: { color: 'white', fontWeight: '900', fontSize: 12, letterSpacing: 2 },
});
