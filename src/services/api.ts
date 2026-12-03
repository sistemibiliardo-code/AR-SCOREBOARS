import { getApiBaseUrl, getConfigValue } from './deviceService';
import { ScoreboardSession, Game } from '../types';

interface ApiResponse<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<ApiResponse<T>> {
  const baseUrl = getApiBaseUrl();
  // Se non c'è login personale, usa il token di servizio salvato quando
  // l'admin ha configurato il tablet per questo circolo — permette a
  // Ufficiale/Live di leggere soci e registrare gare senza che ogni
  // giocatore debba loggarsi personalmente sul dispositivo.
  const token = getConfigValue('auth_token') || getConfigValue('tablet_service_token');

  try {
    const res = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers ?? {}),
      },
    });

    const text = await res.text();
    const data = text ? JSON.parse(text) : null;

    if (!res.ok) {
      return { ok: false, status: res.status, data: null, error: data?.error ?? `HTTP ${res.status}` };
    }

    return { ok: true, status: res.status, data, error: null };
  } catch (err: any) {
    return { ok: false, status: 0, data: null, error: err?.message ?? 'Network error' };
  }
}

// ─── BILLIARDS ───────────────────────────────────────────

export async function fetchBilliards(): Promise<ApiResponse<any[]>> {
  return request<any[]>('/api/billiards');
}

// ─── SESSIONS ────────────────────────────────────────────

export async function fetchActiveSession(billiardCode: string): Promise<ApiResponse<ScoreboardSession & { games: Game[] }>> {
  return request(`/api/scoreboard/session/active/${billiardCode}`);
}

export async function patchSession(sessionId: string, updates: object): Promise<ApiResponse<any>> {
  return request(`/api/scoreboard/session/${sessionId}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
}

export async function postGame(sessionId: string, player1Score: number, player2Score: number, winnerId: 1 | 2 | null, timerSeconds: number): Promise<ApiResponse<Game>> {
  return request<Game>('/api/scoreboard/game', {
    method: 'POST',
    body: JSON.stringify({
      session_id: sessionId,
      player1_score: player1Score,
      player2_score: player2Score,
      winner_id: winnerId,
      timer_seconds: timerSeconds,
    }),
  });
}

export async function finishSession(sessionId: string): Promise<ApiResponse<any>> {
  return request(`/api/scoreboard/session/${sessionId}`, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'finished' }),
  });
}

export async function pingServer(): Promise<boolean> {
  const res = await request('/api/health');
  return res.ok;
}

// ─── PROFILO UTENTE ────────────────────────────────────────

export async function fetchMyProfile(): Promise<ApiResponse<{ id: string; username: string; nickname: string; category: string; photo?: string }>> {
  return request('/api/users/me');
}
// ─── CONFIGURAZIONE CIRCOLO DEL TABLET ────────────────────

export async function fetchMyAdminClubs(): Promise<ApiResponse<any[]>> {
  // GET /api/clubs restituisce tutti i circoli dell'utente con member_role.
  // Filtriamo lato client quelli dove è admin.
  return request('/api/clubs');
}
// ─── CIRCOLO / PARTITE UFFICIALI ──────────────────────────

export async function fetchMyClubs(): Promise<ApiResponse<any[]>> {
  return request<any[]>('/api/clubs');
}

export async function fetchClubRanking(clubId: string): Promise<ApiResponse<{ ranking: any[]; my_role: string }>> {
  return request(`/api/clubs/${clubId}/ranking`);
}

export async function fetchClubMatches(clubId: string): Promise<ApiResponse<{ matches: any[] }>> {
  return request(`/api/clubs/${clubId}/matches`);
}

export async function postClubMatch(
  clubId: string,
  opponentId: string,
  myScore: number,
  opponentScore: number,
  gameType: string = 'standard'
): Promise<ApiResponse<{ success: boolean; match: any; pending: boolean }>> {
  return request(`/api/clubs/${clubId}/matches`, {
    method: 'POST',
    body: JSON.stringify({
      opponent_id: opponentId,
      my_score: myScore,
      opponent_score: opponentScore,
      game_type: gameType,
    }),
  });
}
// ─── LIVE SCOREBOARD / OVERLAY OBS ────────────────────────

export async function createLiveMatch(
  billiardId: string,
  player1Name: string,
  player2Name: string,
  gameType: string = 'standard',
  targetPoints: number = 0
): Promise<ApiResponse<{ id: string }>> {
  return request<{ id: string }>(`/api/billiards/${billiardId}/matches`, {
    method: 'POST',
    body: JSON.stringify({
      player1_name: player1Name,
      player2_name: player2Name,
      game_type: gameType,
      target_points: targetPoints,
    }),
  });
}

export async function updateLiveMatchScore(
  matchId: string,
  player1Score: number,
  player2Score: number
): Promise<ApiResponse<any>> {
  return request(`/api/billiards/matches/${matchId}`, {
    method: 'PATCH',
    body: JSON.stringify({
      player1_score: player1Score,
      player2_score: player2Score,
    }),
  });
}

export async function closeLiveMatch(
  matchId: string,
  player1Score: number,
  player2Score: number,
  winnerId: 1 | 2
): Promise<ApiResponse<any>> {
  return request(`/api/billiards/matches/${matchId}`, {
    method: 'PATCH',
    body: JSON.stringify({
      player1_score: player1Score,
      player2_score: player2Score,
      winner_id: winnerId,
    }),
  });
}
// ─── SESSIONE LIVE (scoreboard_sessions + WebSocket realtime) ────

export async function createScoreboardSession(
  billiardId: string,
  player1Name: string,
  player2Name: string,
  targetMatches: number = 5,
  gameType: string = 'GORIZIANA'
): Promise<ApiResponse<{ id: string; matchCode: string }>> {
  return request('/api/scoreboard/session', {
    method: 'POST',
    body: JSON.stringify({
      billiard_id: billiardId,
      player1_name: player1Name,
      player2_name: player2Name,
      target_matches: targetMatches,
      white_player: 1,
      game_type: gameType,
      status: 'active',
    }),
  });
}

export async function patchScoreboardSession(
  sessionId: string,
  updates: Record<string, any>
): Promise<ApiResponse<any>> {
  return request(`/api/scoreboard/session/${sessionId}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
}
// ─── SPONSOR / PUBBLICITÀ ──────────────────────────────────

export async function fetchActiveSponsors(): Promise<ApiResponse<any[]>> {
  return request('/api/sponsors/active');
}

export async function postSponsorImpression(sponsorId: string, deviceId: string): Promise<ApiResponse<any>> {
  return request(`/api/sponsors/${sponsorId}/impression`, {
    method: 'POST',
    body: JSON.stringify({ device_id: deviceId, device_type: 'android' }),
  });
}
// ─── REGISTRAZIONE NUOVO UTENTE ────────────────────────────

export async function registerUser(
  password: string,
  nickname: string,
  category: string,
  email: string
): Promise<ApiResponse<any>> {
  return request('/api/register', {
    method: 'POST',
    body: JSON.stringify({ password, nickname, category, email }),
  });
}

export async function joinClubWithCode(code: string): Promise<ApiResponse<any>> {
  return request('/api/clubs/join', {
    method: 'POST',
    body: JSON.stringify({ invite_code: code }),
  });
}

export async function joinClubWithToken(inviteCode: string, token: string): Promise<ApiResponse<any>> {
  const baseUrl = getApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/api/clubs/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ invite_code: inviteCode }),
    });
    const data = await res.json();
    return { ok: res.ok, status: res.status, data: res.ok ? data : null, error: res.ok ? undefined : (data?.error ?? 'Errore') };
  } catch (e: any) {
    return { ok: false, status: 0, data: null, error: e.message };
  }
}

export async function joinTournamentWithToken(tournamentId: string, token: string): Promise<ApiResponse<any>> {
  const baseUrl = getApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/api/tournaments/${tournamentId}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    return { ok: res.ok, status: res.status, data: res.ok ? data : null, error: res.ok ? undefined : (data?.error ?? 'Errore') };
  } catch (e: any) {
    return { ok: false, status: 0, data: null, error: e.message };
  }
}
// ─── REGISTRAZIONE GARA CON DUE GIOCATORI ESPLICITI ────────
// A differenza di postClubMatch (che deduce "chi sono io" dal login),
// questa specifica esplicitamente entrambi i giocatori — necessaria da
// quando Ufficiale/Live scelgono entrambi i partecipanti dal circolo
// senza richiedere login personale. Richiede supporto lato server.
export async function postClubMatchExplicit(
  clubId: string,
  player1Id: string,
  player2Id: string,
  player1Score: number,
  player2Score: number,
  gameType: string = 'standard'
): Promise<ApiResponse<any>> {
  return request(`/api/clubs/${clubId}/matches`, {
    method: 'POST',
    body: JSON.stringify({
      player1_id: player1Id,
      player2_id: player2Id,
      player1_score: player1Score,
      player2_score: player2Score,
      game_type: gameType,
    }),
  });
}
// ─── LOGIN ─────────────────────────────────────────────────

export async function loginUser(username: string, password: string): Promise<ApiResponse<{ token: string; user: any }>> {
  return request('/api/user-login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

// ─── TORNEI ────────────────────────────────────────────────

export async function fetchTournaments(clubId: string): Promise<ApiResponse<any[]>> {
  return request<any[]>(`/api/tournaments?club_id=${clubId}`);
}

export async function fetchTournamentDetail(tournamentId: string): Promise<ApiResponse<any>> {
  return request(`/api/tournaments/${tournamentId}`);
}

export async function fetchTournamentMatches(tournamentId: string): Promise<ApiResponse<{ matches: any[] }>> {
  return request(`/api/tournaments/${tournamentId}/matches`);
}

export async function patchTournamentMatch(
  matchId: string,
  player1Score: number,
  player2Score: number,
  winnerId: string
): Promise<ApiResponse<any>> {
  return request(`/api/tournaments/matches/${matchId}`, {
    method: 'PATCH',
    body: JSON.stringify({
      player1_score: player1Score,
      player2_score: player2Score,
      winner_id: winnerId,
      status: 'completed',
    }),
  });
}
