import { router } from 'expo-router';
import { Text, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { removeConnection } from '@/storage/auth';

async function disconnect() {
  await removeConnection();
  router.replace('/');
}

export default function SettingsScreen() {
  return (
    <SafeAreaView className="flex-1 items-center justify-center gap-4">
      <Text className="text-2xl font-bold">Paramètres</Text>

      <Pressable onPress={disconnect}>
        <Text>Déconnecter le Media Center</Text>
      </Pressable>
    </SafeAreaView>
  );
}
