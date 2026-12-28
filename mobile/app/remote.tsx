import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { NotPairedError, sendCommand, type RemoteCommand } from '@/services/api/remote';
import { getConnection, removeConnection } from '@/storage/auth';

const COLORS = {
  background: '#121212',
  surface: '#1f1f1f',
  border: '#2e2e2e',
  accent: '#00b8b8',
  text: '#ffffff',
  error: '#ff8a80',
};

// A chevron is two borders of a square, turned towards its direction.
// x and y place the key on the ring: 0 is the left or top edge, 1 the right or bottom one.
const ARROWS = [
  { command: 'up', label: 'Haut', rotate: '-45deg', x: 0.5, y: 0 },
  { command: 'right', label: 'Droite', rotate: '45deg', x: 1, y: 0.5 },
  { command: 'down', label: 'Bas', rotate: '135deg', x: 0.5, y: 1 },
  { command: 'left', label: 'Gauche', rotate: '-135deg', x: 0, y: 0.5 },
] as const;

type KeyProps = {
  label: string;
  style: StyleProp<ViewStyle>;
  onPress: () => void;
  pressedStyle?: ViewStyle;
  children: ReactNode;
};

// The pressed look is kept in state: NativeWind drops a `style={({ pressed }) => ...}` function.
function Key({ label, style, onPress, pressedStyle, children }: Readonly<KeyProps>) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[style, pressed && styles.pressed, pressed && pressedStyle]}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      onPress={onPress}>
      {children}
    </Pressable>
  );
}

export default function RemoteScreen() {
  const [error, setError] = useState<string | null>(null);
  const { width } = useWindowDimensions();
  const ring = Math.min(width - 48, 340);
  const center = ring * 0.5;
  const key = ring * 0.24;

  async function send(command: RemoteCommand) {
    // A phone without a vibrator must still send the command.
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    try {
      const connection = await getConnection();
      if (!connection) return router.replace('/pairing');
      await sendCommand(connection, command);
      setError(null);
    } catch (e) {
      if (e instanceof NotPairedError) {
        await removeConnection();
        return router.replace('/pairing');
      }
      setError('Media center injoignable. Vérifiez le Wi-Fi.');
    }
  }

  async function disconnect() {
    await removeConnection();
    router.replace('/');
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Text style={styles.title}>Media center</Text>
        <Pressable accessibilityRole="button" style={styles.link} onPress={disconnect}>
          <Text style={styles.linkText}>Déconnecter</Text>
        </Pressable>
      </View>

      <View style={[styles.ring, { width: ring, height: ring, borderRadius: ring / 2 }]}>
        {ARROWS.map(({ command, label, rotate, x, y }) => (
          <Key
            key={command}
            label={label}
            style={[
              styles.arrow,
              { width: key, height: key, left: (ring - key) * x, top: (ring - key) * y },
            ]}
            pressedStyle={styles.arrowPressed}
            onPress={() => void send(command)}>
            <View style={[styles.chevron, { transform: [{ rotate }] }]} />
          </Key>
        ))}
        <Key
          label="Valider"
          style={[styles.ok, { width: center, height: center, borderRadius: center / 2 }]}
          onPress={() => void send('ok')}>
          <Text style={styles.okText}>OK</Text>
        </Key>
      </View>

      <View style={styles.footer}>
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
        <Key label="Retour" style={styles.back} onPress={() => void send('back')}>
          <Text style={styles.backText}>↩ Retour</Text>
        </Key>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 24,
    backgroundColor: COLORS.background,
  },
  header: { alignItems: 'center' },
  title: { color: COLORS.text, fontSize: 20, fontWeight: '700' },
  link: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16 },
  linkText: { color: COLORS.accent, fontSize: 16, fontWeight: '600' },
  ring: { backgroundColor: COLORS.accent, alignItems: 'center', justifyContent: 'center' },
  arrow: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
  },
  chevron: {
    width: 20,
    height: 20,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderColor: '#000000',
  },
  ok: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.background,
  },
  okText: { color: COLORS.accent, fontSize: 30, fontWeight: '700' },
  footer: { width: '100%', alignItems: 'center', gap: 12 },
  error: { minHeight: 20, color: COLORS.error, textAlign: 'center' },
  back: {
    width: '60%',
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  backText: { color: COLORS.text, fontSize: 18, fontWeight: '600' },
  pressed: { opacity: 0.7, transform: [{ scale: 0.88 }] },
  arrowPressed: { backgroundColor: 'rgba(0, 0, 0, 0.2)' },
});