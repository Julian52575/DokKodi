import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import RootLayout from '../app/_layout';
import HomeScreen from '../app/index';
import PairingScreen from '../app/pairing';
import SettingsScreen from '../app/settings';
import { getConnection, removeConnection } from '@/storage/auth';

jest.mock('expo-router', () => {
  const Stack = ({ children }: { children: React.ReactNode }) => children;
  Stack.Screen = ({ name }: { name: string }) => {
    const { Text } = jest.requireActual('react-native');
    return <Text>{name}</Text>;
  };
  return { router: { push: jest.fn(), replace: jest.fn() }, Stack };
});
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default
);
jest.mock('@/storage/auth');
jest.mock('@/components/pairing/QRScanner', () => () => null);

const connection = { host: '192.168.1.5', port: 4242, accessToken: 'secret' };

beforeEach(() => jest.clearAllMocks());

it('declares every screen', async () => {
  await render(<RootLayout />);
  for (const name of ['index', 'pairing', 'remote', 'settings'])
    expect(screen.getByText(name)).toBeTruthy();
});

it('offers to pair when no desktop is known', async () => {
  jest.mocked(getConnection).mockResolvedValue(null);
  await render(<HomeScreen />);
  await fireEvent.press(await screen.findByText('Connecter un appareil'));
  expect(router.push).toHaveBeenCalledWith('/pairing');
});

it('opens the settings when a desktop is paired', async () => {
  jest.mocked(getConnection).mockResolvedValue(connection);
  await render(<HomeScreen />);
  await fireEvent.press(await screen.findByText('Paramètres'));
  expect(router.push).toHaveBeenCalledWith('/settings');
});

it('offers to pair when the storage cannot be read', async () => {
  jest.mocked(getConnection).mockRejectedValue(new Error('keystore'));
  await render(<HomeScreen />);
  expect(await screen.findByText('Connecter un appareil')).toBeTruthy();
});

it('forgets the desktop, then goes home', async () => {
  jest.mocked(removeConnection).mockResolvedValue();
  await render(<SettingsScreen />);
  await fireEvent.press(screen.getByText('Déconnecter le Media Center'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
  expect(removeConnection).toHaveBeenCalled();
});

it('renders no stray text outside a <Text> on the pairing screen', async () => {
  await render(<PairingScreen />);
  expect(JSON.stringify(screen.toJSON())).not.toContain('";"');
});
