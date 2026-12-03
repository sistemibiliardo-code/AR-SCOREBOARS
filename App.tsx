import React, { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Platform } from 'react-native';
import { useFonts } from 'expo-font';
import * as NavigationBar from 'expo-navigation-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { initDatabase } from './src/db/database';
import { startAutoSync } from './src/services/syncService';
import { getConfigValue } from './src/services/deviceService';
import SplashScreen from './src/screens/SplashScreen';
import HomeScreen from './src/screens/HomeScreen';
import OfflineScoreboardScreen from './src/screens/OfflineScoreboardScreen';
import LoginScreen from './src/screens/LoginScreen';
import RegisterScreen from './src/screens/RegisterScreen';
import LiveMatchScreen from './src/screens/LiveMatchScreen';
import OfficialMatchScreen from './src/screens/OfficialMatchScreen';
import ClubHistoryScreen from './src/screens/ClubHistoryScreen';
import ClubConfigScreen from './src/screens/ClubConfigScreen';
import TournamentScreen from './src/screens/TournamentScreen';
import TournamentBracketScreen from './src/screens/TournamentBracketScreen';
import TournamentMatchScreen from './src/screens/TournamentMatchScreen';

type Screen =
  | 'splash'
  | 'home'
  | 'offline'
  | 'login'
  | 'register'
  | 'live'
  | 'officialMatch'
  | 'clubHistory'
  | 'clubConfig'
  | 'tournament'
  | 'tournamentBracket'
  | 'tournamentMatch';

type LoginIntent = 'live' | 'official' | 'home';

// ── Style Designer: SOLO web. Con ?designer=offline|live|official|tournament apre
// direttamente la schermata scelta con dati finti, senza login e senza sync.
// Senza il parametro l'app si comporta come sempre.
const DESIGNER_SCREEN: string | null =
  Platform.OS === 'web' && typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('designer')
    : null;
const DESIGNER_START: Record<string, Screen> = {
  offline: 'offline',
  live: 'live',
  official: 'officialMatch',
  tournament: 'tournamentMatch',
};
const DESIGNER_ON = !!(DESIGNER_SCREEN && DESIGNER_START[DESIGNER_SCREEN]);
const DESIGNER_MOCK_TOURNAMENT = { id: 'designer-t', name: 'TORNEO DESIGNER', round_label: 'SEMIFINALE' };
const DESIGNER_MOCK_MATCH = {
  id: 'designer-m',
  match_number: 1,
  player1: { id: 'p1', name: 'GIOCATORE 1', category: '1ª Categoria' },
  player2: { id: 'p2', name: 'GIOCATORE 2', category: '2ª Categoria' },
};

export default function App() {
  const [ready, setReady] = useState(false);
  // Font per i numeri dei punteggi (stile 'contatore'): usare fontFamily: 'BebasNeue'
  const [fontsLoaded, fontError] = useFonts({
    BebasNeue: require('./assets/fonts/BebasNeue-Regular.ttf'),
  });
  const [screen, setScreen] = useState<Screen>(DESIGNER_ON ? DESIGNER_START[DESIGNER_SCREEN as string] : 'splash');
  const [loginIntent, setLoginIntent] = useState<LoginIntent>('live');

  // Stato torneo selezionato — passa da TournamentScreen → Bracket → Match
  const [selectedTournament, setSelectedTournament] = useState<any>(
    DESIGNER_SCREEN === 'tournament' ? DESIGNER_MOCK_TOURNAMENT : null,
  );
  const [selectedMatch, setSelectedMatch] = useState<any>(
    DESIGNER_SCREEN === 'tournament' ? DESIGNER_MOCK_MATCH : null,
  );

  useEffect(() => {
    initDatabase();
    if (!DESIGNER_ON) startAutoSync(30_000);
    if (Platform.OS === 'android') {
      NavigationBar.setVisibilityAsync('hidden');
      NavigationBar.setBehaviorAsync('inset-swipe');
    }
    setReady(true);
  }, []);

  if (!ready || (!fontsLoaded && !fontError)) return null;

  function isLoggedIn(): boolean { return !!getConfigValue('auth_token'); }
  function tabletHasClub(): boolean { return !!getConfigValue('tablet_club_id'); }

  function handleOnline() {
    if (tabletHasClub() || isLoggedIn()) { setScreen('live'); }
    else { setLoginIntent('live'); setScreen('login'); }
  }

  function handleOfficialMatch() {
    if (tabletHasClub() || isLoggedIn()) { setScreen('officialMatch'); }
    else { setLoginIntent('official'); setScreen('login'); }
  }

  function handleLoginSuccess() {
    if (loginIntent === 'official') setScreen('officialMatch');
    else if (loginIntent === 'home') setScreen('home');
    else setScreen('live');
  }

  function handleSelectTournament(tournament: any) {
    setSelectedTournament(tournament);
    setScreen('tournamentBracket');
  }

  function handleSelectMatch(match: any, tournament: any) {
    setSelectedMatch(match);
    setSelectedTournament(tournament);
    setScreen('tournamentMatch');
  }

  return (
    <SafeAreaProvider>
      <StatusBar hidden style="light" />

      {screen === 'splash' && (
        <SplashScreen onFinish={() => setScreen('offline')} />
      )}

      {screen === 'home' && (
        <HomeScreen
          onOffline={() => setScreen('offline')}
          onOnline={handleOnline}
          onOfficialMatch={handleOfficialMatch}
          onHistory={() => setScreen('clubHistory')}
          onGoToLogin={() => { setLoginIntent('home'); setScreen('login'); }}
          onOpenSettings={() => setScreen('clubConfig')}
          onRegister={() => {}}
          onTournament={() => setScreen('tournament')}
        />
      )}

      {screen === 'clubConfig' && (
        <ClubConfigScreen onBack={() => setScreen('home')} />
      )}

      {screen === 'offline' && (
        <OfflineScoreboardScreen onExit={() => setScreen('home')} />
      )}

      {screen === 'login' && (
        <LoginScreen
          onLoginSuccess={handleLoginSuccess}
          onBack={() => setScreen('home')}
          onGoToRegister={() => setScreen('register')}
        />
      )}

      {screen === 'register' && (
        <RegisterScreen
          onRegisterSuccess={() => setScreen('login')}
          onBack={() => setScreen('login')}
        />
      )}

      {screen === 'live' && (
        <LiveMatchScreen onBack={() => setScreen('home')} />
      )}

      {screen === 'officialMatch' && (
        <OfficialMatchScreen
          onDone={() => setScreen('home')}
          onBack={() => setScreen('home')}
        />
      )}

      {screen === 'clubHistory' && (
        <ClubHistoryScreen onBack={() => setScreen('home')} />
      )}

      {screen === 'tournament' && (
        <TournamentScreen
          onBack={() => setScreen('home')}
          onSelectTournament={handleSelectTournament}
        />
      )}

      {screen === 'tournamentBracket' && selectedTournament && (
        <TournamentBracketScreen
          tournament={selectedTournament}
          onBack={() => setScreen('tournament')}
          onSelectMatch={handleSelectMatch}
        />
      )}

      {screen === 'tournamentMatch' && selectedMatch && selectedTournament && (
        <TournamentMatchScreen
          match={selectedMatch}
          tournament={selectedTournament}
          onBack={() => setScreen('tournamentBracket')}
        />
      )}

    </SafeAreaProvider>
  );
}
