import React, { useState } from 'react';
import {
  View, Text, Pressable, StyleSheet, TextInput,
  ActivityIndicator, FlatList, Image, Modal, BackHandler, Platform
} from 'react-native';
import { getApiBaseUrl, getConfigValue, setConfigValue } from '../services/deviceService';

// PIN fisso per uscire dall'app — stesso su tutti i tablet.
// Solo chi conosce questo numero può chiudere l'app dal tablet in sala.
const EXIT_PIN = '2580';

interface Props {
  onBack: () => void;
}

export default function ClubConfigScreen({ onBack }: Props) {
  const currentClubName = getConfigValue('tablet_club_name');
  const currentClubId = getConfigValue('tablet_club_id');
  const currentBilliardName = getConfigValue('tablet_billiard_name');

  // Se già loggato come admin, usiamo il token esistente
  const existingToken = getConfigValue('auth_token');

  const [step, setStep] = useState<'info' | 'login' | 'selectClub' | 'selectBilliard'>('info');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adminClubs, setAdminClubs] = useState<any[]>([]);
  const [billiards, setBilliards] = useState<any[]>([]);
  const [tempToken, setTempToken] = useState<string | null>(existingToken || null);
  const [selectedClub, setSelectedClub] = useState<any>(null);

  const [showExitPin, setShowExitPin] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);

  // Se già loggato, carica subito i circoli admin saltando il login
  async function loadClubsWithToken(token: string) {
    setLoading(true);
    setError(null);
    try {
      const baseUrl = getApiBaseUrl();
      const clubsRes = await fetch(`${baseUrl}/api/clubs`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!clubsRes.ok) { setError('Impossibile recuperare i circoli'); setLoading(false); return; }
      const clubs = await clubsRes.json();
      const asAdmin = (clubs || []).filter((c: any) => c.member_role === 'admin');
      if (asAdmin.length === 0) { setError('Questo account non è admin di nessun circolo'); setLoading(false); return; }
      setAdminClubs(asAdmin);
      setStep('selectClub');
    } catch (err: any) {
      setError('Errore: ' + err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin() {
    if (!username.trim() || !password.trim()) {
      setError('Inserisci username e password');
      return;
    }
    setLoading(true);
    setError(null);

    try {
      const baseUrl = getApiBaseUrl();
      const res = await fetch(`${baseUrl}/api/user-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim().toUpperCase(), password }),
      });
      const data = await res.json();

      if (!res.ok || !data.token) {
        setError(data?.error ?? 'Login fallito');
        setLoading(false);
        return;
      }

      // Token temporaneo, usato solo per questa configurazione — non tocca
      // il token di sessione principale dell'app (auth_token).
      const token = data.token;
      setTempToken(token);

      const clubsRes = await fetch(`${baseUrl}/api/clubs`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!clubsRes.ok) {
        setError('Impossibile recuperare i circoli');
        setLoading(false);
        return;
      }

      const clubs = await clubsRes.json();
      const asAdmin = (clubs || []).filter((c: any) => c.member_role === 'admin');

      if (asAdmin.length === 0) {
        setError('Questo account non è admin di nessun circolo');
        setLoading(false);
        return;
      }

      setAdminClubs(asAdmin);
      setStep('selectClub');
    } catch (err: any) {
      setError('Errore: ' + err.message);
    } finally {
      setLoading(false);
    }
  }

  async function selectClub(club: any) {
    setConfigValue('tablet_club_id', club.id);
    setConfigValue('tablet_club_name', club.name);
    setConfigValue('tablet_club_logo', club.logo_url || '');
    // Il codice invito serve per iscrivere automaticamente i nuovi utenti
    // registrati dal tablet a questo circolo — proviamo i nomi campo più
    // probabili, dato che non abbiamo la certezza di quale usi il server.
    const inviteCode = club.invite_code || club.join_code || club.club_code || club.code || '';
    setConfigValue('tablet_club_invite_code', inviteCode);
    // Token dell'admin che ha configurato il tablet — salvato in modo
    // persistente per permettere a Ufficiale/Live di funzionare senza che
    // ogni giocatore debba loggarsi personalmente. Va usato SOLO per
    // leggere l'elenco soci e registrare partite, mai per azioni sensibili
    // sull'account admin stesso.
    if (tempToken) setConfigValue('tablet_service_token', tempToken);
    // Cambiando circolo, il vecchio tavolo configurato non ha più senso
    setConfigValue('tablet_billiard_id', '');
    setConfigValue('tablet_billiard_name', '');
    setConfigValue('tablet_billiard_code', '');

    setSelectedClub(club);
    setLoading(true);
    setError(null);

    try {
      const baseUrl = getApiBaseUrl();
      const clubId = club.id; // usa club.id direttamente, non selectedClub che non è ancora aggiornato
      const res = await fetch(`${baseUrl}/api/billiards`, {
        headers: { Authorization: `Bearer ${tempToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        const filtered = (data || []).filter((b: any) => b.club_id === clubId);
        setBilliards(filtered);
      } else {
        setBilliards([]);
      }
    } catch {
      setBilliards([]);
    } finally {
      setLoading(false);
      setStep('selectBilliard');
    }
  }

  function selectBilliard(b: any) {
    setConfigValue('tablet_billiard_id', b.id);
    setConfigValue('tablet_billiard_name', b.name);
    setConfigValue('tablet_billiard_code', b.code || '');
    onBack();
  }

  function skipBilliard() {
    onBack();
  }

  function clearConfig() {
    setConfigValue('tablet_club_id', '');
    setConfigValue('tablet_club_name', '');
    setConfigValue('tablet_club_logo', '');
    setConfigValue('tablet_club_invite_code', '');
    setConfigValue('tablet_service_token', '');
    setConfigValue('tablet_billiard_id', '');
    setConfigValue('tablet_billiard_name', '');
    setConfigValue('tablet_billiard_code', '');
    onBack();
  }

  // ─── Uscita dall'app protetta da PIN ──────────────────────
  function pressPinDigit(d: string) {
    setPinError(false);
    const next = (pinInput + d).slice(0, 4);
    setPinInput(next);
    if (next.length === 4) {
      if (next === EXIT_PIN) {
        if (Platform.OS === 'android') {
          BackHandler.exitApp();
        }
      } else {
        setPinError(true);
        setTimeout(() => setPinInput(''), 400);
      }
    }
  }
  function pressPinClear() {
    setPinInput('');
    setPinError(false);
  }
  function closeExitModal() {
    setShowExitPin(false);
    setPinInput('');
    setPinError(false);
  }

  return (
    <View style={s.container}>

      {/* MODAL PIN USCITA APP */}
      <Modal visible={showExitPin} transparent animationType="fade">
        <View style={s.pinModalBg}>
          <View style={s.pinModalBox}>
            <Text style={s.pinModalTitle}>ESCI DALL'APP</Text>
            <Text style={s.pinModalSub}>Inserisci il PIN per chiudere l'applicazione</Text>

            <View style={s.pinDotsRow}>
              {[0, 1, 2, 3].map(i => (
                <View key={i} style={[s.pinDot, pinInput.length > i && s.pinDotFilled, pinError && s.pinDotError]} />
              ))}
            </View>
            {pinError && <Text style={s.pinErrorText}>PIN errato</Text>}

            <View style={s.pinKeypad}>
              {[['1','2','3'],['4','5','6'],['7','8','9']].map((row, ri) => (
                <View key={ri} style={s.pinKeyRow}>
                  {row.map(k => (
                    <Pressable key={k} style={s.pinKey} onPress={() => pressPinDigit(k)}>
                      <Text style={s.pinKeyTxt}>{k}</Text>
                    </Pressable>
                  ))}
                </View>
              ))}
              <View style={s.pinKeyRow}>
                <Pressable style={s.pinKey} onPress={pressPinClear}>
                  <Text style={s.pinKeyTxt}>C</Text>
                </Pressable>
                <Pressable style={s.pinKey} onPress={() => pressPinDigit('0')}>
                  <Text style={s.pinKeyTxt}>0</Text>
                </Pressable>
                <Pressable style={s.pinKey} onPress={closeExitModal}>
                  <Text style={s.pinKeyTxt}>✕</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </View>
      </Modal>

      <View style={s.header}>
        <Pressable style={s.backBtnScoreboard} onPress={onBack}>
          <Text style={s.backBtnScoreboardTxt}>➜</Text>
        </Pressable>
        <Text style={s.title}>CONFIGURAZIONE CIRCOLO</Text>
        <Pressable style={s.exitBtn} onPress={() => setShowExitPin(true)}>
          <Image source={require('../../assets/door-open.png')} style={s.exitIconImg} resizeMode="contain" />
        </Pressable>
      </View>

      {step === 'info' && (
        <View style={s.body}>
          <View style={s.currentBox}>
            <Text style={s.currentLabel}>CIRCOLO ATTUALE DEL TABLET</Text>
            {currentClubId ? (
              <>
                <Text style={s.currentName}>{currentClubName}</Text>
                <Text style={s.currentSub}>
                  {currentBilliardName ? `Tavolo: ${currentBilliardName}` : 'Nessun tavolo assegnato — LIVE nascosto'}
                </Text>
                <Pressable style={s.clearBtn} onPress={clearConfig}>
                  <Text style={s.clearBtnText}>RIMUOVI ASSOCIAZIONE</Text>
                </Pressable>
              </>
            ) : (
              <Text style={s.currentNone}>Nessun circolo configurato</Text>
            )}
          </View>

          <Text style={s.desc}>
            Per mostrare il logo del circolo e abilitare la modalità LIVE su un tavolo
            specifico, effettua l'accesso con un account amministratore del circolo.
          </Text>

          <Pressable style={s.primaryBtn} onPress={() => {
            if (existingToken) {
              loadClubsWithToken(existingToken);
            } else {
              setStep('login');
            }
          }}>
            <Text style={s.primaryBtnText}>
              {currentClubId ? 'CAMBIA CIRCOLO / TAVOLO' : 'CONFIGURA CIRCOLO'}
            </Text>
          </Pressable>
        </View>
      )}

      {step === 'login' && (
        <View style={s.body}>
          <Text style={s.desc}>Accedi con un account amministratore del circolo</Text>

          <TextInput
            style={s.input}
            placeholder="USERNAME  (es. SB000001)"
            placeholderTextColor="rgba(255,255,254,0.7)"
            value={username}
            onChangeText={t => setUsername(t.toUpperCase())}
            autoCapitalize="characters"
            autoCorrect={false}
          />
          <TextInput
            style={s.input}
            placeholder="PASSWORD"
            placeholderTextColor="rgba(255,255,254,0.7)"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
          />

          {error && <Text style={s.error}>{error}</Text>}

          <Pressable style={[s.primaryBtn, loading && s.disabled]} onPress={handleLogin} disabled={loading}>
            {loading ? <ActivityIndicator color="#1C2623" /> : <Text style={s.primaryBtnText}>ACCEDI</Text>}
          </Pressable>
        </View>
      )}

      {step === 'selectClub' && (
        <View style={s.body}>
          <Text style={s.desc}>Seleziona il circolo da associare a questo tablet</Text>

          <FlatList
            data={adminClubs}
            keyExtractor={item => item.id}
            style={{ width: '100%' }}
            renderItem={({ item }) => (
              <Pressable style={s.clubRow} onPress={() => selectClub(item)}>
                <View style={s.clubLogoWrap}>
                  {item.logo_url ? (
                    <Image source={{ uri: item.logo_url }} style={s.clubLogoImg} resizeMode="contain" />
                  ) : (
                    <Text style={s.clubLogoPlaceholder}>🏆</Text>
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.clubName}>{item.name}</Text>
                  {!!item.city && <Text style={s.clubCity}>{item.city}</Text>}
                </View>
                <Text style={s.arrow}>›</Text>
              </Pressable>
            )}
          />
        </View>
      )}

      {step === 'selectBilliard' && (
        <View style={s.body}>
          <Text style={s.desc}>
            Seleziona il tavolo di questo tablet.{'\n'}
            Senza un tavolo assegnato, la modalità LIVE resterà nascosta.
          </Text>

          {loading ? (
            <ActivityIndicator color="#D9A404" size="large" />
          ) : billiards.length === 0 ? (
            <Text style={s.currentNone}>Nessun tavolo trovato per questo circolo</Text>
          ) : (
            <FlatList
              data={billiards}
              keyExtractor={item => item.id}
              style={{ width: '100%' }}
              renderItem={({ item }) => (
                <Pressable style={s.clubRow} onPress={() => selectBilliard(item)}>
                  <View style={s.clubLogoWrap}>
                    <Text style={s.clubLogoPlaceholder}>🎱</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.clubName}>{item.name}</Text>
                    {!!item.code && <Text style={s.clubCity}>{item.code}</Text>}
                  </View>
                  <Text style={s.arrow}>›</Text>
                </Pressable>
              )}
            />
          )}

          <Pressable style={s.skipBtn} onPress={skipBilliard}>
            <Text style={s.skipBtnText}>SALTA — CONFIGURA SOLO IL CIRCOLO</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1C2623' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 20, paddingTop: 34 },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFE', alignItems: 'center', justifyContent: 'center' },
  backIconImg: { width: 22, height: 22 },
  // Stesso stile del tasto EXIT degli scoreboard (box azzurro arrotondato), freccia a sinistra
  backBtnScoreboard: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#2D736C', alignItems: 'center', justifyContent: 'center' },
  backBtnScoreboardTxt: { color: 'white', fontSize: 24, fontWeight: '900', transform: [{ scaleX: -1 }] },
  title: { color: '#FFFFFE', fontSize: 15, fontWeight: '900', letterSpacing: 2 },

  body: { flex: 1, padding: 24, alignItems: 'center', gap: 16 },

  currentBox: { width: '100%', maxWidth: 400, backgroundColor: '#253c34', borderWidth: 1, borderColor: '#36554d', borderRadius: 12, padding: 20, alignItems: 'center', gap: 6 },
  currentLabel: { color: 'rgba(255,255,254,0.7)', fontSize: 10, fontWeight: '900', letterSpacing: 2 },
  currentName: { color: '#D9A404', fontSize: 20, fontWeight: '900' },
  currentSub: { color: 'rgba(255,255,254,0.85)', fontSize: 11, fontWeight: '700' },
  currentNone: { color: 'rgba(255,255,254,0.7)', fontSize: 14, fontWeight: '700' },
  clearBtn: { marginTop: 8, paddingVertical: 8, paddingHorizontal: 16, backgroundColor: '#950E0E', borderRadius: 8 },
  clearBtnText: { color: '#FFFFFE', fontSize: 10, fontWeight: '900', letterSpacing: 1 },

  desc: { color: 'rgba(255,255,254,0.85)', fontSize: 13, fontWeight: '700', textAlign: 'center', maxWidth: 400, lineHeight: 19 },

  input: {
    width: '100%', maxWidth: 340, backgroundColor: '#253c34', borderWidth: 1, borderColor: '#36554d',
    borderRadius: 8, paddingHorizontal: 16, paddingVertical: 12, color: '#FFFFFE', fontSize: 13, fontWeight: '700',
  },
  error: { color: '#ef4444', fontSize: 12, fontWeight: '700', textAlign: 'center' },

  primaryBtn: { width: '100%', maxWidth: 340, backgroundColor: '#D9A404', borderRadius: 8, paddingVertical: 14, alignItems: 'center' },
  primaryBtnText: { color: '#1C2623', fontSize: 13, fontWeight: '900', letterSpacing: 1 },
  disabled: { opacity: 0.5 },

  clubRow: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    backgroundColor: '#253c34', borderWidth: 1, borderColor: '#36554d', borderRadius: 12, padding: 16, marginBottom: 10,
  },
  clubLogoWrap: { width: 44, height: 44, borderRadius: 10, backgroundColor: '#FFFFFE', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  clubLogoImg: { width: '100%', height: '100%' },
  clubLogoPlaceholder: { fontSize: 20 },
  clubName: { color: '#FFFFFE', fontSize: 15, fontWeight: '900' },
  clubCity: { color: 'rgba(255,255,254,0.7)', fontSize: 11, fontWeight: '700', marginTop: 2 },
  arrow: { color: '#D9A404', fontSize: 24, fontWeight: '900' },

  skipBtn: { paddingVertical: 12, paddingHorizontal: 20 },
  skipBtnText: { color: 'rgba(255,255,254,0.85)', fontSize: 11, fontWeight: '900', letterSpacing: 1 },

  // Tasto EXIT nell'header
  exitBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#950E0E', alignItems: 'center', justifyContent: 'center' },
  exitIconImg: { width: 20, height: 20, tintColor: '#FFFFFE' },

  // Modal PIN uscita
  pinModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', alignItems: 'center', justifyContent: 'center' },
  pinModalBox: { backgroundColor: '#253c34', borderRadius: 12, padding: 32, width: '80%', maxWidth: 380, alignItems: 'center', borderWidth: 1, borderColor: '#36554d' },
  pinModalTitle: { color: '#D9A404', fontSize: 18, fontWeight: '900', letterSpacing: 2, marginBottom: 6 },
  pinModalSub: { color: 'rgba(255,255,254,0.85)', fontSize: 11, fontWeight: '700', textAlign: 'center', marginBottom: 20 },
  pinDotsRow: { flexDirection: 'row', gap: 14, marginBottom: 8 },
  pinDot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: '#FFFFFE' },
  pinDotFilled: { backgroundColor: '#D9A404', borderColor: '#D9A404' },
  pinDotError: { backgroundColor: '#950E0E', borderColor: '#950E0E' },
  pinErrorText: { color: '#ef4444', fontSize: 11, fontWeight: '900', marginBottom: 8 },
  pinKeypad: { width: '100%', gap: 10, marginTop: 16 },
  pinKeyRow: { flexDirection: 'row', gap: 10 },
  pinKey: { flex: 1, aspectRatio: 1.4, backgroundColor: '#1C2623', borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#36554d' },
  pinKeyTxt: { color: '#FFFFFE', fontSize: 22, fontWeight: '900' },
});
