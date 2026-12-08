import React, { useState } from 'react';
import { View, Text, Pressable, Image, StyleSheet, useWindowDimensions, Modal, TextInput, ActivityIndicator, FlatList } from 'react-native';
import { getConfigValue, setConfigValue, getApiBaseUrl } from '../services/deviceService';
import { isOnline } from '../services/syncService';
import { registerUser, joinClubWithCode, fetchTournaments } from '../services/api';

interface Props {
  onOffline: () => void;
  onOnline: () => void;
  onOfficialMatch: () => void;
  onHistory: () => void;
  onGoToLogin: () => void;
  onOpenSettings: () => void;
  onRegister: () => void;
  onTournament: () => void;
}

const CATEGORIES = [
  { value: 'NP', label: 'Nazionale PRO' },
  { value: 'N', label: 'Nazionale' },
  { value: 'M', label: 'Master' },
  { value: '1', label: '1ª Categoria' },
  { value: '2', label: '2ª Categoria' },
  { value: '3', label: '3ª Categoria' },
];

// ── Icone a linea del menu (disegnate con View: nessun asset, colore e spessore dal tema) ──
type IconKind = 'user' | 'podium' | 'camera' | 'trophy' | 'bars' | 'userPlus';
function LineIcon({ kind, size, color }: { kind: IconKind; size: number; color: string }) {
  const s = size;
  const w = Math.max(1.5, s / 22);
  const box = { width: s * 1.1, height: s, alignItems: 'center' as const, justifyContent: 'center' as const };
  const person = (k: number) => (
    <View style={{ width: s * k, height: s * k, alignItems: 'center' }}>
      <View style={{ width: s * k * 0.38, height: s * k * 0.38, borderRadius: s * k * 0.19, borderWidth: w, borderColor: color, marginTop: s * k * 0.04 }} />
      <View style={{ position: 'absolute', bottom: s * k * 0.04, width: s * k * 0.74, height: s * k * 0.36, borderTopLeftRadius: s * k * 0.37, borderTopRightRadius: s * k * 0.37, borderWidth: w, borderBottomWidth: 0, borderColor: color }} />
    </View>
  );
  if (kind === 'user') return <View style={box}>{person(1)}</View>;
  if (kind === 'userPlus') {
    const p = s * 0.3;
    return (
      <View style={[box, { flexDirection: 'row' }]}>
        {person(0.82)}
        <View style={{ width: p, height: p, marginLeft: s * 0.04, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ position: 'absolute', width: p, height: w, backgroundColor: color, borderRadius: w }} />
          <View style={{ position: 'absolute', width: w, height: p, backgroundColor: color, borderRadius: w }} />
        </View>
      </View>
    );
  }
  if (kind === 'podium') {
    const bw = s * 0.34;
    const col = (h: number, label: string, fs: number, ml: number) => (
      <View style={{ width: bw, height: h, borderWidth: w, borderColor: color, marginLeft: ml, alignItems: 'center', justifyContent: 'flex-start', paddingTop: s * 0.03 }}>
        <Text style={{ color, fontSize: fs, fontWeight: '600', lineHeight: fs * 1.15 }}>{label}</Text>
      </View>
    );
    return (
      <View style={[box, { flexDirection: 'row', alignItems: 'flex-end', paddingBottom: s * 0.1 }]}>
        {col(s * 0.34, '2', s * 0.2, 0)}
        {col(s * 0.56, '1', s * 0.3, -w)}
        {col(s * 0.26, '3', s * 0.18, -w)}
      </View>
    );
  }
  if (kind === 'camera') {
    return (
      <View style={[box, { flexDirection: 'row' }]}>
        <View style={{ width: s * 0.62, height: s * 0.5, borderRadius: s * 0.12, borderWidth: w, borderColor: color }} />
        <View style={{ width: 0, height: 0, marginLeft: s * 0.04, borderTopWidth: s * 0.14, borderBottomWidth: s * 0.14, borderRightWidth: s * 0.22, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderRightColor: color }} />
      </View>
    );
  }
  if (kind === 'trophy') {
    return (
      <View style={box}>
        <View style={{ width: s * 0.9, height: s * 0.82, alignItems: 'center' }}>
          <View style={{ position: 'absolute', left: s * 0.1, top: s * 0.08, width: s * 0.22, height: s * 0.24, borderWidth: w, borderRightWidth: 0, borderColor: color, borderTopLeftRadius: s * 0.11, borderBottomLeftRadius: s * 0.11 }} />
          <View style={{ position: 'absolute', right: s * 0.1, top: s * 0.08, width: s * 0.22, height: s * 0.24, borderWidth: w, borderLeftWidth: 0, borderColor: color, borderTopRightRadius: s * 0.11, borderBottomRightRadius: s * 0.11 }} />
          <View style={{ width: s * 0.44, height: s * 0.44, borderWidth: w, borderColor: color, borderBottomLeftRadius: s * 0.22, borderBottomRightRadius: s * 0.22 }} />
          <View style={{ width: w, height: s * 0.16, backgroundColor: color }} />
          <View style={{ width: s * 0.32, height: w, backgroundColor: color, borderRadius: w }} />
        </View>
      </View>
    );
  }
  // bars
  const bar = (h: number, ml: number) => <View style={{ width: s * 0.15, height: h, borderWidth: w, borderColor: color, marginLeft: ml, borderTopLeftRadius: 1, borderTopRightRadius: 1 }} />;
  return (
    <View style={[box, { flexDirection: 'row', alignItems: 'flex-end', paddingBottom: s * 0.1 }]}>
      {bar(s * 0.3, 0)}{bar(s * 0.5, s * 0.1)}{bar(s * 0.7, s * 0.1)}
    </View>
  );
}

const MENU = {
  bg: '#1c2623',
  teal: '#2d736c',
  gold: '#c19408',
  red: '#950e0e',
};

export default function HomeScreen({ onOffline, onOnline, onOfficialMatch, onHistory, onGoToLogin, onOpenSettings, onRegister, onTournament }: Props) {
  const { width, height } = useWindowDimensions();
  const logoHeight = height < 500 ? 56 : Math.min(height * 0.28, 176);   // logo raddoppiato (su telefono basso 56 per far stare le card)
  const [, forceRefresh] = React.useState(0);
  const [connected, setConnected] = React.useState(true);
  const [hasTournaments, setHasTournaments] = React.useState(false);

  const isLoggedIn = !!getConfigValue('auth_token');
  const isClubAdmin = getConfigValue('is_club_admin') === '1';
  const displayName = getConfigValue('nickname') || getConfigValue('username');
  const hasBilliard = !!getConfigValue('tablet_billiard_id');
  const clubName = getConfigValue('tablet_club_name');
  const inviteCode = getConfigValue('tablet_club_invite_code');

  // ── Griglia menu: 3 colonne (2 su schermi stretti), le card si adattano all'altezza disponibile ──
  const compactH = height < 500;
  const cols = width >= 520 ? 3 : 2;
  const rows = Math.ceil(6 / cols);
  const gapG = compactH ? 8 : 14;
  const gapV = compactH ? 6 : 16;
  const gridW = Math.min(width - 48, 1400);
  const cardW = (gridW - gapG * (cols - 1)) / cols;
  const reserved = 72 + 12 + logoHeight + 13 + 12 + 4 * gapV;   // barra utente, logo, scritte, margini
  const cardH = Math.max(60, Math.min(260, cardW / 2, (height - reserved - gapG * (rows - 1)) / rows));
  const u = cardH / 146;                                         // unità di scala (146 = card di riferimento)

  // Stato popup registrazione
  const [showRegister, setShowRegister] = useState(false);
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [category, setCategory] = useState('3');
  const [showPass, setShowPass] = useState(false);
  const [showCatPicker, setShowCatPicker] = useState(false);
  const [regLoading, setRegLoading] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [successData, setSuccessData] = useState<{ username: string; warning?: string } | null>(null);

  const selectedCatLabel = CATEGORIES.find(c => c.value === category)?.label ?? 'Seleziona';

  React.useEffect(() => {
    let mounted = true;
    async function check() {
      const online = await isOnline();
      if (mounted) setConnected(online);
      if (online) {
        let cid = getConfigValue('tablet_club_id');
        // Se club_id mancante ma abbiamo il codice invito, recuperiamolo
        if (!cid) {
          const code = getConfigValue('tablet_club_invite_code');
          if (code) {
            try {
              const base = getApiBaseUrl();
              const token = getConfigValue('auth_token') || getConfigValue('tablet_service_token') || '';
              const r = await fetch(`${base}/api/clubs/lookup?invite_code=${encodeURIComponent(code)}`, {
                headers: { Authorization: `Bearer ${token}` },
              });
              if (r.ok) {
                const d = await r.json();
                if (d?.club_id) {
                  setConfigValue('tablet_club_id', d.club_id);
                  if (d.club_name) setConfigValue('tablet_club_name', d.club_name);
                  cid = d.club_id;
                }
              }
            } catch {}
          }
        }
        if (cid) {
          const res = await fetchTournaments(cid);
          if (mounted && res.ok && res.data) {
            setHasTournaments((res.data as any[]).some(t => t.status === 'open' || t.status === 'active'));
          }
        }
      }
    }
    check();
    const interval = setInterval(check, 15000);
    return () => { mounted = false; clearInterval(interval); };
  }, []);

  function handleLogout() {
    setConfigValue('auth_token', '');
    setConfigValue('nickname', '');
    setConfigValue('username', '');
    setConfigValue('user_category', '');
    setConfigValue('user_role', '');
    setConfigValue('user_id', '');
    setConfigValue('is_club_admin', '');
    forceRefresh(n => n + 1);
  }

  function openRegister() {
    setNickname(''); setPassword(''); setEmail(''); setCategory('3');
    setShowPass(false); setRegError(null); setSuccessData(null);
    setShowRegister(true);
  }

  async function handleRegister() {
    if (!nickname.trim()) { setRegError('Il nickname è obbligatorio'); return; }
    if (!password.trim()) { setRegError('La password è obbligatoria'); return; }
    setRegLoading(true); setRegError(null);
    try {
      const res = await registerUser(password, nickname.trim(), category, email.trim());
      if (!res.ok || !res.data) {
        setRegError(res.error ?? 'Registrazione fallita');
        setRegLoading(false); return;
      }
      const data: any = res.data;
      const generatedUsername = data.user?.username ?? data.username ?? null;
      const token = data.token ?? data.user?.token ?? null;
      let warning: string | undefined;

      if (token && inviteCode) {
        setConfigValue('auth_token', token);
        const joinRes = await joinClubWithCode(inviteCode);
        if (!joinRes.ok) {
          warning = `Account creato, ma l'iscrizione automatica al circolo "${clubName}" non è riuscita. Un admin potrà aggiungerti manualmente.`;
        }
        setConfigValue('auth_token', '');
      } else if (!inviteCode) {
        warning = `Account creato. Nessun codice invito circolo configurato — chiedi a un admin di iscriverti.`;
      }

      setRegLoading(false);
      setSuccessData({ username: generatedUsername, warning });
    } catch (err: any) {
      setRegError('Errore: ' + err.message);
      setRegLoading(false);
    }
  }

  return (
    <View style={[styles.container, { gap: gapV }]}>

      {/* POPUP REGISTRAZIONE */}
      <Modal visible={showRegister} transparent animationType="fade">
        <View style={styles.regBg}>

          {/* Picker categoria */}
          {showCatPicker && (
            <View style={styles.catPickerBox}>
              <Text style={styles.catPickerTitle}>CATEGORIA</Text>
              <FlatList
                data={CATEGORIES}
                keyExtractor={item => item.value}
                renderItem={({ item }) => (
                  <Pressable
                    style={[styles.catRow, category === item.value && styles.catRowActive]}
                    onPress={() => { setCategory(item.value); setShowCatPicker(false); }}
                  >
                    <Text style={[styles.catRowTxt, category === item.value && styles.catRowTxtActive]}>
                      {item.label}
                    </Text>
                  </Pressable>
                )}
              />
              <Pressable style={styles.catClose} onPress={() => setShowCatPicker(false)}>
                <Text style={styles.catCloseTxt}>CHIUDI</Text>
              </Pressable>
            </View>
          )}

          {!showCatPicker && (
            <View style={styles.regBox}>

              {successData ? (
                /* SCHERMATA SUCCESSO */
                <>
                  <Text style={styles.regSuccessIcon}>✅</Text>
                  <Text style={styles.regTitle}>ACCOUNT CREATO</Text>
                  <Text style={styles.regSuccessDesc}>Il tuo codice di accesso è:</Text>
                  <View style={styles.regCodeBox}>
                    <Text style={styles.regCode}>{successData.username}</Text>
                  </View>
                  <Text style={styles.regSuccessNote}>
                    Ricordati la password che hai scelto — non è recuperabile senza email.
                  </Text>
                  {successData.warning ? (
                    <Text style={styles.regWarning}>{successData.warning}</Text>
                  ) : (
                    <Text style={styles.regSuccessClub}>✓ Iscritto automaticamente a {clubName}</Text>
                  )}
                  <Pressable style={styles.regDoneBtn} onPress={() => setShowRegister(false)}>
                    <Text style={styles.regDoneTxt}>FINE</Text>
                  </Pressable>
                </>
              ) : (
                /* FORM REGISTRAZIONE */
                <>
                  <Text style={styles.regTitle}>NUOVO MEMBRO</Text>
                  {!!clubName && <Text style={styles.regSub}>Iscrizione al circolo {clubName}</Text>}

                  <TextInput
                    style={styles.regInput}
                    placeholder="NICKNAME *"
                    placeholderTextColor="rgba(255,255,255,0.7)"
                    value={nickname}
                    onChangeText={setNickname}
                    autoCapitalize="words"
                    autoCorrect={false}
                  />

                  {/* PASSWORD con occhio */}
                  <View style={styles.regPassRow}>
                    <TextInput
                      style={styles.regPassInput}
                      placeholder="PASSWORD *"
                      placeholderTextColor="rgba(255,255,255,0.7)"
                      value={password}
                      onChangeText={setPassword}
                      secureTextEntry={!showPass}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                    <Pressable style={styles.eyeBtn} onPress={() => setShowPass(v => !v)}>
                      <Text style={styles.eyeIcon}>{showPass ? '🙈' : '👁'}</Text>
                    </Pressable>
                  </View>

                  <TextInput
                    style={styles.regInput}
                    placeholder="EMAIL (facoltativa)"
                    placeholderTextColor="rgba(255,255,255,0.7)"
                    value={email}
                    onChangeText={setEmail}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    autoCorrect={false}
                  />

                  <Pressable style={styles.regCatBtn} onPress={() => setShowCatPicker(true)}>
                    <Text style={styles.regCatLabel}>CATEGORIA</Text>
                    <Text style={styles.regCatValue}>{selectedCatLabel} ▾</Text>
                  </Pressable>

                  {regError && <Text style={styles.regError}>{regError}</Text>}

                  <View style={styles.regBtnRow}>
                    <Pressable style={styles.regCancelBtn} onPress={() => setShowRegister(false)} disabled={regLoading}>
                      <Text style={styles.regCancelTxt}>ANNULLA</Text>
                    </Pressable>
                    <Pressable style={[styles.regConfirmBtn, regLoading && { opacity: 0.6 }]} onPress={handleRegister} disabled={regLoading}>
                      {regLoading
                        ? <ActivityIndicator color="#1c2623" />
                        : <Text style={styles.regConfirmTxt}>CREA ACCOUNT</Text>}
                    </Pressable>
                  </View>

                  <Text style={styles.regNote}>* campi obbligatori</Text>
                </>
              )}
            </View>
          )}
        </View>
      </Modal>

      {/* Barra utente in alto */}
      <View style={styles.userBar}>
        <View style={styles.userInfo}>
          {isLoggedIn && isClubAdmin && (
            <Pressable style={styles.settingsBtn} onPress={onOpenSettings}>
              <Image source={require('../../assets/settings.png')} style={{ width: 40, height: 40 }} resizeMode="contain" />
            </Pressable>
          )}
          {isLoggedIn && (
            <>
              <View style={[styles.userDot, styles.userDotOn]} />
              <Text style={styles.userText}>{displayName}</Text>
            </>
          )}
        </View>

        {/* Scritta centrata circolo + tavolo */}
        <View style={styles.tabletInfoCenter}>
          {(clubName || getConfigValue('tablet_billiard_name')) ? (
            <Text style={styles.tabletInfoTxt} numberOfLines={1}>
              {!!clubName && <Text style={styles.tabletInfoClub}>{clubName}</Text>}
              {!!(clubName && getConfigValue('tablet_billiard_name')) && <Text style={styles.tabletInfoSep}> — </Text>}
              {!!getConfigValue('tablet_billiard_name') && <Text style={styles.tabletInfoBilliard}>{getConfigValue('tablet_billiard_name')}</Text>}
            </Text>
          ) : (
            <Text style={styles.tabletInfoNotConfigured}>⚠ SCOREBOARD NON CONFIGURATO</Text>
          )}
        </View>

        <Pressable
          style={[styles.authBtn, isLoggedIn ? styles.logoutBtn : styles.loginBtn]}
          onPress={isLoggedIn ? handleLogout : onGoToLogin}
        >
          <Text style={[styles.authBtnText, isLoggedIn ? styles.logoutBtnText : styles.loginBtnText]}>
            {isLoggedIn ? 'LOGOUT' : 'LOGIN'}
          </Text>
        </Pressable>
      </View>

      <Image
        source={require('../../assets/arbilliards-logo.png')}
        style={{ height: logoHeight, width: logoHeight * 2.33 }}
        resizeMode="contain"
      />
      <Text style={styles.sub2}>SCEGLI LA MODALITÀ</Text>

      {!connected && (
        <Text style={styles.offlineWarning}>
          ⚠ NESSUNA CONNESSIONE — solo PARTITA LIBERA disponibile
        </Text>
      )}

      <View style={[styles.grid, { width: gridW, gap: gapG }]}>
        {([
          { key: 'free',   fill: MENU.teal, border: MENU.teal, icon: 'user' as IconKind,     iconColor: '#ffffff', title: 'PARTITA LIBERA',          desc: 'Scoreboard locale senza connessione',      enabled: true,                       onPress: onOffline },
          { key: 'rank',   fill: 'transparent', border: MENU.gold, icon: 'podium' as IconKind,   iconColor: MENU.gold, title: 'PARTITA RANKING',         desc: 'Partita che assegna punti ELO al circolo',   enabled: hasBilliard && connected,   onPress: onOfficialMatch },
          { key: 'live',   fill: MENU.red,  border: MENU.red,  icon: 'camera' as IconKind,   iconColor: '#ffffff', title: 'LIVE STREAMING',          desc: 'Partita in diretta con overlay streaming', enabled: hasBilliard && connected,   onPress: onOnline },
          { key: 'tourn',  fill: 'transparent', border: MENU.teal, icon: 'trophy' as IconKind,   iconColor: MENU.gold, title: 'TORNEI ATTIVI',           desc: 'Partecipa alle sfide del circolo',          enabled: hasTournaments && connected, onPress: onTournament },
          { key: 'hist',   fill: 'transparent', border: MENU.teal, icon: 'bars' as IconKind,     iconColor: MENU.teal, title: 'CLASSIFICA E STORICO',    desc: '',                                         enabled: hasBilliard && connected,   onPress: onHistory },
          { key: 'reg',    fill: 'transparent', border: MENU.teal, icon: 'userPlus' as IconKind, iconColor: '#ffffff', title: 'REGISTRA NUOVO MEMBRO',   desc: '',                                         enabled: hasBilliard,                onPress: openRegister },
        ]).map(c => (
          <Pressable
            key={c.key}
            disabled={!c.enabled}
            onPress={c.onPress}
            style={({ pressed }) => [
              styles.card,
              { width: cardW, height: cardH, borderRadius: 20 * u, backgroundColor: c.fill, borderColor: c.border, paddingHorizontal: 10 * u, gap: 5 * u },
              !c.enabled && styles.cardDisabled,
              pressed && c.enabled && { opacity: 0.78, transform: [{ scale: 0.98 }] },
            ]}
          >
            <LineIcon kind={c.icon} size={Math.round(cardH * 0.32)} color={c.iconColor} />
            <Text style={[styles.cardTitle, { fontSize: Math.max(11, 22 * u), lineHeight: Math.max(13, 25 * u) }]} numberOfLines={2}>{c.title}</Text>
            {!!c.desc && <Text style={[styles.cardDesc, { fontSize: Math.max(8, 9.5 * u), lineHeight: Math.max(10, 12 * u) }]} numberOfLines={2}>{c.desc}</Text>}
          </Pressable>
        ))}
      </View>

      <Text style={styles.note}>Per ranking e dirette è necessaria l'iscrizione al circolo.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1c2623', alignItems: 'center', justifyContent: 'center', gap: 16, paddingTop: 72, paddingBottom: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  card: { borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  cardDisabled: { opacity: 0.35 },
  cardTitle: { color: '#ffffff', fontWeight: '900', letterSpacing: 0.5, textAlign: 'center', textTransform: 'uppercase' },
  cardDesc: { color: '#ffffff', fontWeight: '700', textAlign: 'center' },
  sub2: { color: '#ffffff', fontSize: 11, fontWeight: '700', letterSpacing: 4, textTransform: 'uppercase', marginTop: -6 },
  offlineWarning: { color: '#ff6b6b', fontSize: 12, fontWeight: '900', letterSpacing: 0.5, marginTop: -4, textAlign: 'center', paddingHorizontal: 20 },

  userBar: { position: 'absolute', top: 34, left: 20, right: 20, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  userInfo: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  settingsBtn: { padding: 4 },
  userDot: { width: 9, height: 9, borderRadius: 5 },
  userDotOn: { backgroundColor: '#22c55e' },
  userDotOff: { backgroundColor: '#525252' },
  userText: { color: '#a3a3a3', fontSize: 13, fontWeight: '800' },
  clubNameText: { color: '#0ea5e9', fontSize: 10, fontWeight: '700', letterSpacing: 0.5 },
  tabletInfoCenter: { position: 'absolute', left: 0, right: 0, alignItems: 'center', pointerEvents: 'none' },
  tabletInfoTxt: { fontSize: 14, fontWeight: '900', letterSpacing: 1 },
  tabletInfoClub: { color: '#0ea5e9', fontSize: 14, fontWeight: '900' },
  tabletInfoSep: { color: '#6b7280', fontSize: 14, fontWeight: '700' },
  tabletInfoBilliard: { color: 'white', fontSize: 14, fontWeight: '900' },
  tabletInfoNotConfigured: { color: '#dc2626', fontSize: 13, fontWeight: '900', letterSpacing: 1 },

  authBtn: { paddingVertical: 8, paddingHorizontal: 16, borderRadius: 8 },
  loginBtn: { backgroundColor: '#2D736C' },
  logoutBtn: { backgroundColor: '#950E0E' },
  authBtnText: { fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  loginBtnText: { color: '#FFFFFE' },
  logoutBtnText: { color: '#FFFFFE' },

  btnRow: { flexDirection: 'row', gap: 14 },
  btnOffline: { width: 176, borderRadius: 20, borderWidth: 2, borderColor: '#dc2626', borderBottomColor: '#7f1d1d', borderBottomWidth: 5, backgroundColor: '#3b0f0f', paddingVertical: 18, paddingHorizontal: 14, alignItems: 'center', gap: 5, overflow: 'hidden', elevation: 10, shadowColor: '#dc2626', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.45, shadowRadius: 10 },
  btnOfficial: { width: 176, borderRadius: 20, borderWidth: 2, borderColor: '#f59e0b', borderBottomColor: '#92400e', borderBottomWidth: 5, backgroundColor: '#3b220a', paddingVertical: 18, paddingHorizontal: 14, alignItems: 'center', gap: 5, overflow: 'hidden', elevation: 10, shadowColor: '#f59e0b', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.4, shadowRadius: 10 },
  btnOnline: { width: 176, borderRadius: 20, borderWidth: 2, borderColor: '#0ea5e9', borderBottomColor: '#075985', borderBottomWidth: 5, backgroundColor: '#071e30', paddingVertical: 18, paddingHorizontal: 14, alignItems: 'center', gap: 5, overflow: 'hidden', elevation: 10, shadowColor: '#0ea5e9', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.4, shadowRadius: 10 },
  btnDisabled: { backgroundColor: '#161616', borderColor: '#333', borderBottomColor: '#222', borderBottomWidth: 5, elevation: 0, shadowOpacity: 0 },
  iconDisabled: { opacity: 0.3 },
  textDisabled: { color: '#525252' },
  btnIconImg: { width: 34, height: 34, marginBottom: 2 },
  btnTitle: { color: 'white', fontSize: 15, fontWeight: '900', letterSpacing: 0.5, textAlign: 'center', lineHeight: 18 },
  btnDesc: { color: '#a3a3a3', fontSize: 10, fontWeight: '700', textAlign: 'center', lineHeight: 14 },

  btnTournament: {
    width: 176, borderRadius: 20, borderWidth: 2, borderColor: '#7c3aed', borderBottomColor: '#4c1d95', borderBottomWidth: 5,
    backgroundColor: '#150a2e',
    paddingVertical: 18, paddingHorizontal: 14, alignItems: 'center', gap: 5,
    overflow: 'hidden',
    elevation: 10, shadowColor: '#7c3aed', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.45, shadowRadius: 10,
  },

  bottomRow: { flexDirection: 'row', gap: 14, width: 556, alignItems: 'stretch' },
  historyLink: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 22, paddingHorizontal: 20, backgroundColor: '#062312', borderRadius: 14, borderWidth: 2, borderColor: '#22c55e', borderBottomColor: '#14532d', borderBottomWidth: 5, overflow: 'hidden', elevation: 10, shadowColor: '#22c55e', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.35, shadowRadius: 8 },
  historyLinkDisabled: { backgroundColor: '#161616', borderColor: '#333', borderBottomColor: '#222', borderBottomWidth: 5, elevation: 0, shadowOpacity: 0 },
  historyIcon: { width: 22, height: 22 },
  historyLinkText: { color: '#4ade80', fontSize: 13, fontWeight: '900', letterSpacing: 1 },
  registerBtn: { width: 176, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 22, paddingHorizontal: 14, backgroundColor: '#1c1f26', borderRadius: 14, borderWidth: 2, borderColor: '#6b7280', borderBottomColor: '#374151', borderBottomWidth: 5, overflow: 'hidden', elevation: 10, shadowColor: '#000', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.4, shadowRadius: 8 },
  registerBtnText: { color: '#d1d5db', fontSize: 12, fontWeight: '900', letterSpacing: 0.5, textAlign: 'center', lineHeight: 16 },

  note: { color: '#ffffff', fontSize: 10, fontWeight: '700', textAlign: 'center', lineHeight: 15, paddingHorizontal: 20 },

  // ── Popup registrazione ─────────────────────────────────
  regBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.82)', alignItems: 'center', justifyContent: 'center' },
  regBox: {
    width: 480, borderRadius: 12, padding: 28,
    backgroundColor: '#253c34',
    borderWidth: 1, borderColor: '#36554d',
    alignItems: 'center', gap: 10,
  },
  regTitle: { color: 'white', fontSize: 20, fontWeight: '900', letterSpacing: 3, textAlign: 'center' },
  regSub: { color: '#d9a404', fontSize: 11, fontWeight: '700', marginTop: -4 },
  regInput: { width: '100%', backgroundColor: '#1c2623', borderWidth: 1, borderColor: '#36554d', borderRadius: 8, paddingHorizontal: 16, paddingVertical: 12, color: 'white', fontSize: 14, fontWeight: '700' },
  regPassRow: { width: '100%', flexDirection: 'row', alignItems: 'center', backgroundColor: '#1c2623', borderWidth: 1, borderColor: '#36554d', borderRadius: 8, paddingRight: 8 },
  regPassInput: { flex: 1, paddingHorizontal: 16, paddingVertical: 12, color: 'white', fontSize: 14, fontWeight: '700' },
  eyeBtn: { padding: 8 },
  eyeIcon: { fontSize: 18 },
  regCatBtn: { width: '100%', backgroundColor: '#1c2623', borderWidth: 1, borderColor: '#36554d', borderRadius: 8, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  regCatLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  regCatValue: { color: 'white', fontSize: 14, fontWeight: '800' },
  regError: { color: '#ef4444', fontSize: 11, fontWeight: '700', textAlign: 'center' },
  regBtnRow: { width: '100%', flexDirection: 'row', gap: 12, marginTop: 4 },
  regCancelBtn: { flex: 1, paddingVertical: 14, borderRadius: 8, backgroundColor: 'transparent', borderWidth: 1, borderColor: '#ffffff', alignItems: 'center' },
  regCancelTxt: { color: '#ffffff', fontSize: 13, fontWeight: '900', letterSpacing: 1 },
  regConfirmBtn: { flex: 1, paddingVertical: 14, borderRadius: 8, backgroundColor: '#d9a404', alignItems: 'center' },
  regConfirmTxt: { color: '#1c2623', fontSize: 13, fontWeight: '900', letterSpacing: 1 },
  regNote: { color: 'rgba(255,255,255,0.7)', fontSize: 9, fontWeight: '700', marginTop: -4 },

  // Picker categoria (dentro il modal)
  catPickerBox: { width: 380, backgroundColor: '#253c34', borderRadius: 12, padding: 20, borderWidth: 1, borderColor: '#36554d', maxHeight: '70%' },
  catPickerTitle: { color: 'white', fontSize: 14, fontWeight: '900', letterSpacing: 2, textAlign: 'center', marginBottom: 12 },
  catRow: { paddingVertical: 14, paddingHorizontal: 12, borderRadius: 8, marginBottom: 4 },
  catRowActive: { backgroundColor: '#2d736c' },
  catRowTxt: { color: 'rgba(255,255,255,0.85)', fontSize: 14, fontWeight: '700' },
  catRowTxtActive: { color: 'white', fontWeight: '900' },
  catClose: { marginTop: 10, paddingVertical: 12, alignItems: 'center', backgroundColor: '#2d736c', borderRadius: 8 },
  catCloseTxt: { color: '#ffffff', fontSize: 11, fontWeight: '900', letterSpacing: 1 },

  // Schermata successo
  regSuccessIcon: { fontSize: 44, marginBottom: 4 },
  regSuccessDesc: { color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: '700' },
  regCodeBox: { backgroundColor: '#1c2623', borderWidth: 2, borderColor: '#d9a404', borderRadius: 10, paddingVertical: 14, paddingHorizontal: 28 },
  regCode: { color: 'white', fontSize: 26, fontWeight: '900', letterSpacing: 3 },
  regSuccessNote: { color: '#d9a404', fontSize: 11, fontWeight: '700', textAlign: 'center', lineHeight: 16 },
  regSuccessClub: { color: '#4ade80', fontSize: 12, fontWeight: '800' },
  regWarning: { color: '#d9a404', fontSize: 11, fontWeight: '700', textAlign: 'center', lineHeight: 16 },
  regDoneBtn: { width: '60%', marginTop: 8, paddingVertical: 14, borderRadius: 8, backgroundColor: '#d9a404', alignItems: 'center' },
  regDoneTxt: { color: '#1c2623', fontSize: 14, fontWeight: '900', letterSpacing: 2 },
});
