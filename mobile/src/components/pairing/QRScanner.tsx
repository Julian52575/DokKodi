import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';

import { pairWithDesktop } from '@/services/api/pairing';
import { saveConnection } from '@/storage/auth';

import type { PairingPayload } from '@/services/api/types';

type Frame = { left: number; top: number; width: number; height: number };

const FRAME_SIZE = 240;
const MARGIN = 12;

/**
 * The square around a detected code, in the camera view's coordinates. Built from the corners:
 * on Android, expo-camera converts them to the view but not `bounds`.
 */
export function frameAround(points: { x: number; y: number }[] = []): Frame | null {
  if (points.length < 3) return null;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const width = Math.max(...xs) - Math.min(...xs);
  const height = Math.max(...ys) - Math.min(...ys);
  if (!(width > 0 && height > 0)) return null;
  return {
    left: Math.min(...xs) - MARGIN,
    top: Math.min(...ys) - MARGIN,
    width: width + 2 * MARGIN,
    height: height + 2 * MARGIN,
  };
}

const toFrame = ({
  x,
  y,
  width,
  height,
}: {
  x: number;
  y: number;
  width: number;
  height: number;
}) => ({ left: x, top: y, width, height }) satisfies Frame;

/** Four corners that wait in the middle of the camera, then slide onto the detected code. */
function ScanFrame({ area, target }: Readonly<{ area: Frame; target: Frame | null }>) {
  const { left, top, width, height } = target ?? {
    left: (area.width - FRAME_SIZE) / 2,
    top: (area.height - FRAME_SIZE) / 2,
    width: FRAME_SIZE,
    height: FRAME_SIZE,
  };
  const [frame] = useState(() => ({
    left: new Animated.Value(left),
    top: new Animated.Value(top),
    width: new Animated.Value(width),
    height: new Animated.Value(height),
  }));

  useEffect(() => {
    async function move() {
      // People who turned animations off on their phone get an instant jump.
      const reduce = await AccessibilityInfo.isReduceMotionEnabled();
      const to = (value: Animated.Value, toValue: number) =>
        Animated.timing(value, { toValue, duration: reduce ? 0 : 250, useNativeDriver: false });
      Animated.parallel([
        to(frame.left, left),
        to(frame.top, top),
        to(frame.width, width),
        to(frame.height, height),
      ]).start();
    }
    void move();
  }, [frame, left, top, width, height]);

  const color = { borderColor: target ? '#00d1d1' : '#ffffff' };

  return (
    <Animated.View pointerEvents="none" style={[styles.frame, frame]}>
      <View style={[styles.corner, styles.topLeft, color]} />
      <View style={[styles.corner, styles.topRight, color]} />
      <View style={[styles.corner, styles.bottomLeft, color]} />
      <View style={[styles.corner, styles.bottomRight, color]} />
    </Animated.View>
  );
}

export default function QRScanner() {
  const [permission, requestPermission] = useCameraPermissions();

  const [scanned, setScanned] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [area, setArea] = useState<Frame | null>(null);
  const [target, setTarget] = useState<Frame | null>(null);

  // Empêche plusieurs requêtes simultanées.
  const processing = useRef(false);

  async function handleScan(result: BarcodeScanningResult) {
    if (processing.current) return;

    processing.current = true;
    setScanned(true);
    setLoading(true);
    setError(null);

    try {
      const payload = JSON.parse(result.data) as PairingPayload;

      // Validation du QR code.
      if (
        (payload.type && payload.type !== 'epikodi_pairing') ||
        payload.version !== 1 ||
        typeof payload.host !== 'string' ||
        typeof payload.port !== 'number' ||
        typeof payload.token !== 'string' ||
        !Number.isInteger(payload.port) ||
        payload.port < 1 ||
        payload.port > 65535 ||
        !/^(?:\d{1,3}\.){3}\d{1,3}$/.test(payload.host)
      ) {
        throw new Error('QR code EpiKodi invalide.');
      }

      // Le cadre rejoint le QR code, et on le laisse voir avant de continuer.
      const found = frameAround(result.cornerPoints);
      if (found) {
        setTarget(found);
        await new Promise((resolve) => setTimeout(resolve, 600));
      }

      // Connexion au desktop.
      const response = await pairWithDesktop(payload);

      if (!response.success || !response.access_token) {
        throw new Error("L'appairage a échoué.");
      }

      // Sauvegarde sécurisée.
      await saveConnection({
        host: payload.host,
        port: payload.port,
        accessToken: response.access_token,
      });

      setConnected(true);
      router.replace('/remote');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Une erreur est survenue.');

      processing.current = false;
      setScanned(false);
      setTarget(null);
    } finally {
      setLoading(false);
    }
  }

  function retry() {
    setError(null);
    setScanned(false);
    processing.current = false;
  }

  if (!permission) {
    return <ActivityIndicator />;
  }

  if (!permission.granted) {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-black">
        <Text>Autorisation caméra nécessaire.</Text>

        <Pressable className="rounded-lg bg-white p-4" onPress={requestPermission}>
          <Text className="font-bold text-black">Autoriser la caméra</Text>
        </Pressable>
      </View>
    );
  }

  if (connected) {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-black">
        <Text className="font-bold text-green-500">EpiKodi Desktop connecté !</Text>
      </View>
    );
  }

  return (
    <View className="flex-1" onLayout={(event) => setArea(toFrame(event.nativeEvent.layout))}>
      <CameraView
        style={{ flex: 1 }}
        facing="back"
        barcodeScannerSettings={{
          barcodeTypes: ['qr'],
        }}
        onBarcodeScanned={scanned ? undefined : handleScan}
      />

      {area && <ScanFrame area={area} target={target} />}

      <View className="absolute bottom-0 w-full gap-3 bg-black/75 p-6">
        <Text className="text-lg font-bold text-white">Connecter EpiKodi</Text>

        <Text className="text-white">Scannez le QR code affiché sur votre ordinateur.</Text>

        {loading && <ActivityIndicator size="large" />}

        {error && (
          <>
            <Text className="text-red-500">{error}</Text>

            <Pressable className="rounded-lg bg-white p-4" onPress={retry}>
              <Text className="font-bold text-black">Réessayer</Text>
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { position: 'absolute' },
  corner: { position: 'absolute', width: 32, height: 32 },
  topLeft: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 12 },
  topRight: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 12 },
  bottomLeft: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: 12,
  },
  bottomRight: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: 12,
  },
});