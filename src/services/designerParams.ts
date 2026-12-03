import { Platform } from 'react-native';

// Solo web + Style Designer (?designer=...): permette di provare un punteggio diverso da zero
// con ?s1=123&s2=7. In tutti gli altri casi restituisce il valore di default.
export function designerScore(player: 1 | 2, fallback: number): number {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return fallback;
  try {
    const p = new URLSearchParams(window.location.search);
    if (!p.get('designer')) return fallback;
    const raw = p.get(player === 1 ? 's1' : 's2');
    if (raw === null || raw === '') return fallback;
    const n = parseInt(raw, 10);
    return Number.isFinite(n) ? n : fallback;
  } catch { return fallback; }
}
