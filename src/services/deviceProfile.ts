import { Platform } from 'react-native';

// Soglia (dp, lato corto della finestra) sotto cui un tablet usa tabletCompactStyles.
// Galaxy Tab A11+ = 1280×800 dp (1920×1200 px, densità 1.5) → compatto; pannelli 1280×800 px (densità 1) → compatto.
// Tablet con lato corto >= 900 dp (es. 1920×1080 dp) → tabletStyles.
export const COMPACT_TABLET_MAX_DP = 900;

// true se il tablet va trattato come "compatto". `shortSide` è il lato corto in dp (useWindowDimensions).
// Solo nel web dello Style Designer, ?profile=tablet|tabletCompact|phone forza il profilo per l'anteprima.
export function isCompactTabletScreen(shortSide: number): boolean {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const forced = new URLSearchParams(window.location.search).get('profile');
    if (forced === 'tabletCompact') return true;
    if (forced === 'tablet' || forced === 'phone') return false;
  }
  return shortSide < COMPACT_TABLET_MAX_DP;
}
