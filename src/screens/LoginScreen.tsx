import React, { useState } from 'react';
import {
  View, Text, TextInput, Pressable, StyleSheet, Image, Modal,
  ActivityIndicator, KeyboardAvoidingView, Platform, useWindowDimensions,
  ScrollView
} from 'react-native';
import { setConfigValue, getConfigValue, getApiBaseUrl } from '../services/deviceService';
import { fetchMyProfile, fetchMyAdminClubs } from '../services/api';

interface Props {
  onLoginSuccess: (token: string) => void;
  onBack: () => void;
  onGoToRegister: () => void;
}

export default function LoginScreen({ onLoginSuccess, onBack, onGoToRegister }: Props) {
  const { height } = useWindowDimensions();
  // Logo leggermente piu grande di prima, sempre compatto
  const logoHeight = Math.min(height * 0.15, 78);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notInClub, setNotInClub] = useState(false);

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
        body: JSON.stringify({
          username: username.trim().toUpperCase(),
          password,
        }),
      });

      const text = await res.text();
      const data = JSON.parse(text);

      if (!res.ok) {
        setError(data?.error ?? 'Login fallito');
        return;
      }

      const token = data.token;
      if (!token) {
        setError('Token non ricevuto');
        return;
      }

      setConfigValue('auth_token', token);
      if (data.user?.id) setConfigValue('user_id', data.user.id);
      if (data.user?.username) setConfigValue('username', data.user.username);
      if (data.user?.role) setConfigValue('user_role', data.user.role);

      // Il login non restituisce nickname/categoria, li recuperiamo separatamente.
      // La risposta potrebbe avere i campi diretti o annidati sotto "user" —
      // proviamo entrambe le forme per sicurezza.
      const profileRes = await fetchMyProfile();
      if (profileRes.ok && profileRes.data) {
        const p: any = (profileRes.data as any).user ?? profileRes.data;
        if (p.nickname) setConfigValue('nickname', p.nickname);
        const cat = p.category ?? p.player_category ?? p.categoria ?? null;
        if (cat) setConfigValue('user_category', String(cat));
      }

      // Verifica se l'utente è admin di almeno un circolo
      const clubsRes = await fetchMyAdminClubs();
      if (clubsRes.ok && clubsRes.data) {
        const isAdmin = clubsRes.data.some((c: any) => c.member_role === 'admin');
        setConfigValue('is_club_admin', isAdmin ? '1' : '0');
      } else {
        setConfigValue('is_club_admin', '0');
      }

      // Verifica che l'utente sia membro del circolo associato a questo tablet
      const tabletClubId = getConfigValue('tablet_club_id');
      if (tabletClubId) {
        const baseUrl = getApiBaseUrl();
        const memberRes = await fetch(`${baseUrl}/api/clubs/${tabletClubId}/members`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (memberRes.ok) {
          const memberData = await memberRes.json();
          const members: any[] = Array.isArray(memberData) ? memberData : (memberData.members ?? []);
          const userId = data.user?.id;
          const isMember = members.some((m: any) => m.user_id === userId || m.id === userId);
          if (!isMember) {
            // Non è membro — pulisco e mostro popup
            setConfigValue('auth_token', '');
            setConfigValue('user_id', '');
            setConfigValue('username', '');
            setConfigValue('user_role', '');
            setConfigValue('nickname', '');
            setConfigValue('user_category', '');
            setConfigValue('is_club_admin', '0');
            setNotInClub(true);
            setLoading(false);
            return;
          }
        }
      }

      onLoginSuccess(token);
    } catch (err: any) {
      setError('Errore: ' + err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Modal visible={notInClub} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <Text style={styles.modalIcon}>🚫</Text>
            <Text style={styles.modalTitle}>ACCESSO NEGATO</Text>
            <Text style={styles.modalMsg}>
              L'utente <Text style={styles.modalUser}>{username.toUpperCase()}</Text> non è membro di questo circolo.
            </Text>
            <Text style={styles.modalSub}>Contatta l'amministratore del circolo per essere aggiunto.</Text>
            <Pressable style={styles.modalBtn} onPress={() => setNotInClub(false)}>
              <Text style={styles.modalBtnTxt}>CHIUDI</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topRow}>
          <Pressable style={styles.backBtn} onPress={onBack}>
            <Text style={styles.backText}>← INDIETRO</Text>
          </Pressable>
        </View>

        <View style={styles.card}>
          <Image
            source={require('../../assets/arbilliards-logo.png')}
            style={{ height: logoHeight, width: logoHeight * 4.1, marginBottom: 4 }}
            resizeMode="contain"
          />
          <Text style={styles.logoSub}>MODALITÀ ONLINE</Text>

          <TextInput
            style={styles.input}
            placeholder="USERNAME  (es. SB000001)"
            placeholderTextColor="#525252"
            value={username}
            onChangeText={t => setUsername(t.toUpperCase())}
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="next"
          />
          <TextInput
            style={styles.input}
            placeholder="PASSWORD"
            placeholderTextColor="#525252"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            returnKeyType="done"
            onSubmitEditing={handleLogin}
          />

          {error && (
            <Text style={styles.error}>{error}</Text>
          )}

          <Pressable
            style={[styles.button, loading && styles.buttonDisabled]}
            onPress={handleLogin}
            disabled={loading}
          >
            {loading
              ? <ActivityIndicator color="#000" />
              : <Text style={styles.buttonText}>ACCEDI</Text>
            }
          </Pressable>

          <Pressable style={styles.registerLink} onPress={onGoToRegister}>
            <Text style={styles.registerLinkText}>Non hai un account? ISCRIVITI</Text>
          </Pressable>

          <Text style={styles.offlineNote}>
            Per accedere devi essere iscritto alla webapp AR Billiards
          </Text>
          <Text style={styles.offlineNote}>
            ed essere membro di un circolo affiliato
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0a0a0a',
  },
  scrollContent: {
    flexGrow: 1,
    paddingTop: 12,
    paddingHorizontal: 20,
    // Nessun centraggio verticale: il contenuto parte dall'alto,
    // così quando la tastiera si apre il form non viene spinto giù.
    alignItems: 'center',
  },
  topRow: {
    width: '100%',
    maxWidth: 340,
    marginBottom: 14,
    marginTop: 34,
    alignItems: 'flex-start',
  },
  backBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 6,
    paddingHorizontal: 12,
    backgroundColor: '#171717',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#262626',
  },
  backText: {
    color: '#737373',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 2,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
  },
  logoSub: {
    color: '#0ea5e9',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 5,
    marginBottom: 18,
  },
  input: {
    width: '100%',
    backgroundColor: '#171717',
    borderWidth: 1,
    borderColor: '#262626',
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 11,
    color: 'white',
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 10,
  },
  error: {
    color: '#ef4444',
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 10,
    textAlign: 'center',
  },
  button: {
    width: '100%',
    backgroundColor: '#0ea5e9',
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 4,
    marginBottom: 12,
  },
  buttonDisabled: { opacity: 0.5 },
  buttonText: {
    color: '#000',
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 2,
  },
  registerLink: { paddingVertical: 8, marginBottom: 8 },
  registerLinkText: { color: '#0ea5e9', fontSize: 12, fontWeight: '800', textAlign: 'center' },
  offlineNote: {
    color: '#8a8a8a',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    textAlign: 'center',
    lineHeight: 17,
  },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  modalBox: { backgroundColor: '#1a0505', borderRadius: 20, borderWidth: 2, borderColor: '#dc2626', padding: 28, alignItems: 'center', width: '100%', maxWidth: 340 },
  modalIcon: { fontSize: 48, marginBottom: 12 },
  modalTitle: { color: '#ef4444', fontSize: 18, fontWeight: '900', letterSpacing: 2, marginBottom: 14, textAlign: 'center' },
  modalMsg: { color: 'white', fontSize: 14, fontWeight: '700', textAlign: 'center', marginBottom: 10, lineHeight: 22 },
  modalUser: { color: '#f5a623', fontWeight: '900' },
  modalSub: { color: '#9ca3af', fontSize: 12, fontWeight: '600', textAlign: 'center', marginBottom: 24, lineHeight: 18 },
  modalBtn: { backgroundColor: '#dc2626', borderRadius: 12, paddingVertical: 14, paddingHorizontal: 40 },
  modalBtnTxt: { color: 'white', fontSize: 14, fontWeight: '900', letterSpacing: 2 },
});
