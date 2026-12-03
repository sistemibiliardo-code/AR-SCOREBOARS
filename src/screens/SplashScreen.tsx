import React, { useEffect, useRef } from 'react';
import { View, Image, StyleSheet, Animated, useWindowDimensions } from 'react-native';

interface Props {
  onFinish: () => void;
}

// URL del logo della sala — per ora vuoto. In futuro verrà caricato dinamicamente
// da un endpoint tipo GET /api/clubs/:id/logo, gestito da una pagina admin
// nella webapp dove ogni circolo potrà caricare il proprio logo.
const CLUB_LOGO_URL: string | null = null;

export default function SplashScreen({ onFinish }: Props) {
  const { height } = useWindowDimensions();
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(opacity, {
      toValue: 1,
      duration: 500,
      useNativeDriver: true,
    }).start();

    const timer = setTimeout(() => {
      Animated.timing(opacity, {
        toValue: 0,
        duration: 300,
        useNativeDriver: true,
      }).start(() => onFinish());
    }, 4000);

    return () => clearTimeout(timer);
  }, []);

  // Il logo AR Billiards occupa il 20% dell'altezza schermo
  const logoHeight = height * 0.2;

  return (
    <View style={styles.container}>
      <Animated.View style={[styles.content, { opacity }]}>
        <Image
          source={require('../../assets/arbilliards-logo.png')}
          style={{ height: logoHeight, width: logoHeight * 4.1 }}
          resizeMode="contain"
        />

        {/* Placeholder per il logo della sala — verrà popolato quando
            l'admin della sala carica il proprio logo dalla webapp */}
        <View style={styles.clubLogoWrap}>
          {CLUB_LOGO_URL ? (
            <Image
              source={{ uri: CLUB_LOGO_URL }}
              style={styles.clubLogo}
              resizeMode="contain"
            />
          ) : (
            <View style={styles.clubLogoPlaceholder} />
          )}
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    alignItems: 'center',
    gap: 28,
  },
  clubLogoWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 60,
  },
  clubLogo: {
    height: 60,
    width: 200,
  },
  clubLogoPlaceholder: {
    // Vuoto finché non esiste il logo della sala — nessun placeholder visibile
    height: 0,
    width: 0,
  },
});