import React, { useState, useEffect, useRef } from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import {
  syncSponsorsCache,
  getCachedSponsors,
  pickWeightedSponsor,
  recordImpression,
  flushPendingImpressions,
  Sponsor,
} from '../services/sponsorService';
import { getApiBaseUrl } from '../services/deviceService';

interface Props {
  style?: any; // permette al genitore di controllare dimensioni/posizione, come il vecchio placeholder
}

/**
 * L'API restituisce image_url come percorso relativo (es. "sponsors/xxx.png"),
 * non come URL completo. Va composto con dominio + prefisso /upload_ai/,
 * lo stesso bucket usato per logo circolo e preview dei template overlay
 * (es. https://arbilliardsapp.com/upload_ai/sponsors/xxx.png).
 */
function resolveImageUrl(path: string): string {
  if (!path) return '';
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  const base = getApiBaseUrl().replace(/\/$/, '');
  const cleanPath = path.replace(/^\//, '');
  return `${base}/upload_ai/${cleanPath}`;
}

export default function AdBanner({ style }: Props) {
  const [current, setCurrent] = useState<Sponsor | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  const rotateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const lastSponsorId = useRef<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    mounted.current = true;

    // Avvio una sola volta: mostra subito dalla cache esistente.
    if (!started.current) {
      started.current = true;
      showNextSponsor();

      // Se la cache era vuota al primissimo avvio (prima sync mai fatta),
      // aggiorniamola dalla rete e mostriamo il risultato appena arriva —
      // senza aspettare fino a 60s per il primo sponsor visibile.
      if (getCachedSponsors().length === 0) {
        syncSponsorsCache().then(() => {
          if (mounted.current && getCachedSponsors().length > 0) {
            showNextSponsor();
          }
        });
      } else {
        syncSponsorsCache(); // aggiorna in background, senza forzare un nuovo giro visivo
      }
    }
    flushPendingImpressions();

    return () => {
      mounted.current = false;
      if (rotateTimer.current) clearTimeout(rotateTimer.current);
    };
  }, []);

  function scheduleNext() {
    if (rotateTimer.current) clearTimeout(rotateTimer.current);
    // Rotazione ogni 30-60 secondi, randomizzata per non sincronizzare
    // tutti i tablet della sala sullo stesso identico timing
    const delay = 30_000 + Math.random() * 30_000;
    rotateTimer.current = setTimeout(showNextSponsor, delay);
  }

  function showNextSponsor() {
    if (!mounted.current) return;
    const sponsors = getCachedSponsors();

    // Evita di ripetere lo stesso sponsor due volte di fila quando ce ne
    // sono almeno 2 disponibili — altrimenti con poche pubblicità sembra
    // che "non cambi mai" per pura coincidenza statistica.
    let picked = pickWeightedSponsor(sponsors);
    if (sponsors.length > 1 && picked?.id === lastSponsorId.current) {
      const alternatives = sponsors.filter(s => s.id !== lastSponsorId.current);
      picked = pickWeightedSponsor(alternatives) || picked;
    }

    setImageFailed(false);
    setCurrent(picked);
    lastSponsorId.current = picked?.id ?? null;
    if (picked) recordImpression(picked.id);
    scheduleNext();
  }

  const hasImage = !!current?.image_url && !imageFailed;

  return (
    <View style={[styles.box, hasImage ? styles.boxImage : styles.boxFallback, style]}>
      {hasImage ? (
        <Image
          source={{ uri: resolveImageUrl(current!.image_url) }}
          style={styles.image}
          resizeMode="contain"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <>
          <Text style={styles.icon}>📢</Text>
          <Text style={styles.text}>SPAZIO PUBBLICITÀ</Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  // Con immagine reale: nessuno sfondo/bordo, l'immagine riempie da sola lo spazio
  boxImage: {
    backgroundColor: 'transparent',
  },
  // Fallback (nessuno sponsor o immagine non caricata): sfondo tratteggiato visibile
  boxFallback: {
    backgroundColor: '#12304d',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.2)',
    borderStyle: 'dashed',
  },
  image: { width: '100%', height: '100%' },
  icon: { fontSize: 20 },
  text: { color: 'rgba(255,255,255,0.4)', fontSize: 10, fontWeight: '700', letterSpacing: 2 },
});
