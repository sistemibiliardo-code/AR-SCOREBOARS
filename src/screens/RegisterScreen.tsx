import React, { useState } from 'react';
import {
  View, Text, TextInput, Pressable, StyleSheet,
  ActivityIndicator, KeyboardAvoidingView, Platform,
  ScrollView, Modal, FlatList
} from 'react-native';
import { registerUser, joinClubWithCode } from '../services/api';
import { getApiBaseUrl, getConfigValue, setConfigValue } from '../services/deviceService';

interface Props {
  onRegisterSuccess: () => void;
  onBack: () => void;
}

// Stessi valori/etichette esatti usati nel form di registrazione della webapp
const CATEGORIES = [
  { value: 'PRO', label: 'Nazionale PRO' },
  { value: 'NAZ', label: 'Nazionali' },
  { value: 'MASTER', label: 'Master' },
  { value: '1', label: '1° Categoria' },
  { value: '2', label: '2° Categoria' },
  { value: '3', label: '3° Categoria' },
];

export default function RegisterScreen({ onRegisterSuccess, onBack }: Props) {
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [category, setCategory] = useState('3');
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Mostrato dopo la registrazione riuscita, così l'utente sa il proprio
  // codice per accedere le volte successive.
  const [successUsername, setSuccessUsername] = useState<string | null>(null);
  const [clubJoinWarning, setClubJoinWarning] = useState<string | null>(null);

  const clubName = getConfigValue('tablet_club_name');
  const inviteCode = getConfigValue('tablet_club_invite_code');

  const selectedCategoryLabel = CATEGORIES.find(c => c.value === category)?.label ?? 'Seleziona';

  async function handleRegister() {
    if (!nickname.trim()) {
      setError('Il nickname è obbligatorio');
      return;
    }
    if (!password.trim()) {
      setError('La password è obbligatoria');
      return;
    }
    setLoading(true);
    setError(null);

    try {
      const res = await registerUser(password, nickname.trim(), category, email.trim());

      if (!res.ok || !res.data) {
        setError(res.error ?? 'Registrazione fallita');
        setLoading(false);
        return;
      }

      // Il server genera automaticamente il codice utente (es. SB000123).
      // Proviamo le forme più probabili in cui potrebbe arrivare nella risposta.
      const data: any = res.data;
      const generatedUsername = data.user?.username ?? data.username ?? null;
      const token = data.token ?? data.user?.token ?? null;

      if (generatedUsername) setSuccessUsername(generatedUsername);

      // Iscrizione automatica al circolo configurato su questo tablet,
      // usando il codice invito salvato quando l'admin ha configurato il circolo.
      if (token && inviteCode) {
        setConfigValue('auth_token', token); // necessario per autorizzare la join
        const joinRes = await joinClubWithCode(inviteCode);
        if (!joinRes.ok) {
          setClubJoinWarning(
            `Account creato, ma l'iscrizione automatica al circolo "${clubName}" non è riuscita. ` +
            `Un admin potrà aggiungerti manualmente con il codice invito.`
          );
        }
        // Puliamo il token temporaneo: l'utente farà login normale dopo
        setConfigValue('auth_token', '');
      } else if (!inviteCode) {
        setClubJoinWarning(
          `Account creato. Nessun codice invito circolo configurato su questo tablet — ` +
          `chiedi a un admin di iscriverti manualmente al circolo.`
        );
      }

      setLoading(false);
    } catch (err: any) {
      setError('Errore: ' + err.message);
      setLoading(false);
    }
  }

  // Schermata di successo, mostrata dopo la registrazione
  if (successUsername) {
    return (
      <View style={styles.container}>
        <View style={styles.successCard}>
          <Text style={styles.successIcon}>✅</Text>
          <Text style={styles.successTitle}>ACCOUNT CREATO</Text>
          <Text style={styles.successDesc}>Il tuo codice di accesso è:</Text>
          <View style={styles.successCodeBox}>
            <Text style={styles.successCode}>{successUsername}</Text>
          </View>
          <Text style={styles.successNote}>
            Usa questo codice come username per accedere da ora in poi
          </Text>

          {clubJoinWarning && (
            <Text style={styles.warningText}>{clubJoinWarning}</Text>
          )}
          {!clubJoinWarning && inviteCode && (
            <Text style={styles.successClub}>Iscritto automaticamente a {clubName}</Text>
          )}

          <Pressable style={styles.primaryBtn} onPress={onRegisterSuccess}>
            <Text style={styles.primaryBtnText}>VAI AL LOGIN</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Modal selezione categoria */}
      <Modal visible={showCategoryPicker} transparent animationType="fade">
        <View style={styles.pickerBg}>
          <View style={styles.pickerBox}>
            <Text style={styles.pickerTitle}>CATEGORIA</Text>
            <FlatList
              data={CATEGORIES}
              keyExtractor={item => item.value}
              renderItem={({ item }) => (
                <Pressable
                  style={[styles.pickerRow, category === item.value && styles.pickerRowActive]}
                  onPress={() => { setCategory(item.value); setShowCategoryPicker(false); }}
                >
                  <Text style={[styles.pickerRowText, category === item.value && styles.pickerRowTextActive]}>
                    {item.label}
                  </Text>
                </Pressable>
              )}
            />
            <Pressable style={styles.pickerClose} onPress={() => setShowCategoryPicker(false)}>
              <Text style={styles.pickerCloseText}>CHIUDI</Text>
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
            <Text style={styles.backText}>‹ INDIETRO</Text>
          </Pressable>
        </View>

        <View style={styles.card}>
          <Text style={styles.title}>ISCRIZIONE</Text>
          {!!clubName && <Text style={styles.clubSub}>al circolo {clubName}</Text>}

          <TextInput
            style={styles.input}
            placeholder="NICKNAME *"
            placeholderTextColor="rgba(255,255,255,0.7)"
            value={nickname}
            onChangeText={setNickname}
            autoCapitalize="words"
            autoCorrect={false}
          />

          <TextInput
            style={styles.input}
            placeholder="PASSWORD *"
            placeholderTextColor="rgba(255,255,255,0.7)"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
          />

          <TextInput
            style={styles.input}
            placeholder="EMAIL (facoltativa)"
            placeholderTextColor="rgba(255,255,255,0.7)"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoCorrect={false}
          />

          <Pressable style={styles.selectInput} onPress={() => setShowCategoryPicker(true)}>
            <Text style={styles.selectLabel}>CATEGORIA</Text>
            <Text style={styles.selectValue}>{selectedCategoryLabel}</Text>
          </Pressable>

          {error && <Text style={styles.error}>{error}</Text>}

          <Pressable
            style={[styles.primaryBtn, loading && styles.disabled]}
            onPress={handleRegister}
            disabled={loading}
          >
            {loading
              ? <ActivityIndicator color="#000" />
              : <Text style={styles.primaryBtnText}>CREA ACCOUNT</Text>
            }
          </Pressable>

          <Text style={styles.note}>* campi obbligatori</Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1C2623' },
  scrollContent: { flexGrow: 1, paddingTop: 12, paddingHorizontal: 20, alignItems: 'center' },

  topRow: { width: '100%', maxWidth: 340, marginTop: 34, marginBottom: 14, alignItems: 'flex-start' },
  backBtn: { paddingVertical: 6, paddingHorizontal: 0 },
  backText: { color: '#ffffff', fontSize: 14, fontWeight: '900', letterSpacing: 1 },

  card: { width: '100%', maxWidth: 340, alignItems: 'center' },
  title: { color: '#D9A404', fontSize: 24, fontWeight: '900', letterSpacing: 2 },
  clubSub: { color: 'rgba(255,255,255,0.7)', fontSize: 11, fontWeight: '700', marginBottom: 18 },

  input: {
    width: '100%', backgroundColor: '#253c34', borderWidth: 1, borderColor: '#36554d',
    borderRadius: 10, paddingHorizontal: 16, paddingVertical: 11, color: 'white',
    fontSize: 13, fontWeight: '700', marginBottom: 10,
  },

  selectInput: {
    width: '100%', backgroundColor: '#253c34', borderWidth: 1, borderColor: '#36554d',
    borderRadius: 10, paddingHorizontal: 16, paddingVertical: 11, marginBottom: 10,
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
  },
  selectLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  selectValue: { color: 'white', fontSize: 13, fontWeight: '800' },

  error: { color: '#ef4444', fontSize: 11, fontWeight: '700', marginBottom: 10, textAlign: 'center' },

  primaryBtn: { width: '100%', backgroundColor: '#D9A404', borderRadius: 8, paddingVertical: 13, alignItems: 'center', marginTop: 4 },
  primaryBtnText: { color: '#1C2623', fontSize: 14, fontWeight: '900', letterSpacing: 2 },
  disabled: { opacity: 0.5 },

  note: { color: 'rgba(255,255,255,0.6)', fontSize: 9, fontWeight: '700', marginTop: 12 },

  // Picker categoria
  pickerBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', alignItems: 'center', justifyContent: 'center' },
  pickerBox: { backgroundColor: '#253c34', borderRadius: 20, padding: 20, width: '75%', maxWidth: 360, maxHeight: '70%', borderWidth: 1, borderColor: '#36554d' },
  pickerTitle: { color: 'white', fontSize: 14, fontWeight: '900', letterSpacing: 2, textAlign: 'center', marginBottom: 14 },
  pickerRow: { paddingVertical: 14, paddingHorizontal: 12, borderRadius: 10, marginBottom: 4 },
  pickerRowActive: { backgroundColor: '#253c34' },
  pickerRowText: { color: 'rgba(255,255,255,0.85)', fontSize: 14, fontWeight: '700' },
  pickerRowTextActive: { color: '#D9A404', fontWeight: '900' },
  pickerClose: { marginTop: 10, paddingVertical: 12, alignItems: 'center', backgroundColor: '#2D736C', borderRadius: 10 },
  pickerCloseText: { color: '#ffffff', fontSize: 11, fontWeight: '900', letterSpacing: 1 },

  // Schermata di successo
  successCard: { width: '85%', maxWidth: 380, backgroundColor: '#111', borderRadius: 24, padding: 32, alignItems: 'center', gap: 8 },
  successIcon: { fontSize: 48 },
  successTitle: { color: 'white', fontSize: 20, fontWeight: '900', letterSpacing: 2, marginTop: 4 },
  successDesc: { color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: '700', marginTop: 8 },
  successCodeBox: { backgroundColor: '#253c34', borderWidth: 2, borderColor: '#D9A404', borderRadius: 14, paddingVertical: 14, paddingHorizontal: 28, marginVertical: 6 },
  successCode: { color: '#D9A404', fontSize: 26, fontWeight: '900', letterSpacing: 3 },
  successNote: { color: 'rgba(255,255,255,0.8)', fontSize: 10, fontWeight: '700', textAlign: 'center', marginBottom: 8 },
  successClub: { color: '#4ade80', fontSize: 12, fontWeight: '800', marginTop: 4 },
  warningText: { color: '#fbbf24', fontSize: 11, fontWeight: '700', textAlign: 'center', marginTop: 4, lineHeight: 16 },
});
