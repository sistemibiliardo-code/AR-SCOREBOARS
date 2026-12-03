import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, Alert } from 'react-native';
import { createMatch, updateScore, finishMatch } from '../db/matchesRepository';
import { isOnline, syncPendingItems } from '../services/syncService';
import { Match } from '../types';

export default function ScoreboardScreen() {
  const [match, setMatch] = useState<Match | null>(null);
  const [online, setOnline] = useState(true);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    pollRef.current = setInterval(async () => {
      setOnline(await isOnline());
    }, 5000);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  function handleNewMatch() {
    const m = createMatch('Giocatore 1', 'Giocatore 2');
    setMatch(m);
  }

  function handlePoint(player: 'player1' | 'player2') {
    if (!match) return;
    const score1 = player === 'player1' ? match.score1 + 1 : match.score1;
    const score2 = player === 'player2' ? match.score2 + 1 : match.score2;
    updateScore(match.local_id, score1, score2);
    setMatch({ ...match, score1, score2 });
  }

  async function handleFinishMatch() {
    if (!match) return;
    finishMatch(match.local_id);
    setMatch(null);

    const result = await syncPendingItems();
    if (result.synced > 0) {
      Alert.alert('Partita salvata', 'Inviata alla VPS con successo.');
    } else {
      Alert.alert('Partita salvata in locale', 'Verrà inviata alla VPS appena disponibile la connessione.');
    }
  }

  return (
    <View style={styles.container}>
      <View style={[styles.badge, online ? styles.online : styles.offline]}>
        <Text style={styles.badgeText}>{online ? 'ONLINE' : 'OFFLINE'}</Text>
      </View>

      {!match ? (
        <Pressable style={styles.primaryButton} onPress={handleNewMatch}>
          <Text style={styles.primaryButtonText}>Nuova Partita</Text>
        </Pressable>
      ) : (
        <View style={styles.scoreRow}>
          <Pressable style={styles.scoreBox} onPress={() => handlePoint('player1')}>
            <Text style={styles.playerName}>{match.player1_name}</Text>
            <Text style={styles.score}>{match.score1}</Text>
          </Pressable>

          <Pressable style={styles.scoreBox} onPress={() => handlePoint('player2')}>
            <Text style={styles.playerName}>{match.player2_name}</Text>
            <Text style={styles.score}>{match.score2}</Text>
          </Pressable>
        </View>
      )}

      {match && (
        <Pressable style={styles.finishButton} onPress={handleFinishMatch}>
          <Text style={styles.finishButtonText}>Termina Partita</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0a0a0a', alignItems: 'center', justifyContent: 'center', padding: 24 },
  badge: { position: 'absolute', top: 16, right: 16, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  online: { backgroundColor: '#16a34a' },
  offline: { backgroundColor: '#dc2626' },
  badgeText: { color: 'white', fontWeight: '900', fontSize: 12, letterSpacing: 1 },
  primaryButton: { backgroundColor: '#0ea5e9', paddingHorizontal: 32, paddingVertical: 18, borderRadius: 12 },
  primaryButtonText: { color: 'white', fontSize: 20, fontWeight: '900', textTransform: 'uppercase' },
  scoreRow: { flexDirection: 'row', gap: 24, width: '100%', justifyContent: 'center' },
  scoreBox: { flex: 1, maxWidth: 320, backgroundColor: '#171717', borderRadius: 16, padding: 32, alignItems: 'center' },
  playerName: { color: '#a3a3a3', fontSize: 16, fontWeight: '700', textTransform: 'uppercase', marginBottom: 12 },
  score: { color: 'white', fontSize: 96, fontWeight: '900' },
  finishButton: { marginTop: 32, backgroundColor: '#262626', paddingHorizontal: 24, paddingVertical: 14, borderRadius: 10 },
  finishButtonText: { color: 'white', fontSize: 16, fontWeight: '700' },
});