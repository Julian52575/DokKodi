import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useCameraPermissions } from 'expo-camera';

import QRScanner from '@/components/pairing/QRScanner';
import { pairWithDesktop } from '@/services/api/pairing';
import { saveConnection } from '@/storage/auth';

let mockScan: ((result: { data: string }) => Promise<void>) | undefined;
jest.mock('expo-camera', () => ({
  useCameraPermissions: jest.fn(),
  CameraView: (props: { onBarcodeScanned?: typeof mockScan }) => {
    mockScan = props.onBarcodeScanned;
    return null;
  },
}));
jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));
jest.mock('@/services/api/pairing');
jest.mock('@/storage/auth');

const payload = {
  type: 'epikodi_pairing',
  version: 1,
  host: '192.168.1.5',
  port: 4242,
  token: 'one-time',
};
const requestPermission = jest.fn();
const permission = (value: { granted: boolean } | null) =>
  jest
    .mocked(useCameraPermissions)
    .mockReturnValue([value, requestPermission, jest.fn()] as unknown as ReturnType<
      typeof useCameraPermissions
    >);
const scan = (data: unknown) =>
  act(async () => {
    await mockScan!({ data: typeof data === 'string' ? data : JSON.stringify(data) });
  });

beforeEach(() => {
  jest.clearAllMocks();
  permission({ granted: true });
});

it('shows no camera while the permission is unknown', async () => {
  permission(null);
  await render(<QRScanner />);
  expect(screen.queryByText('Connecter EpiKodi')).toBeNull();
});

it('asks for the camera permission', async () => {
  permission({ granted: false });
  await render(<QRScanner />);
  await fireEvent.press(screen.getByText('Autoriser la caméra'));
  expect(requestPermission).toHaveBeenCalled();
});

it('pairs and saves the connection without logging the access token', async () => {
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.mocked(pairWithDesktop).mockResolvedValue({ success: true, access_token: 'secret' });
  await render(<QRScanner />);
  await scan(payload);

  expect(screen.getByText('EpiKodi Desktop connecté !')).toBeTruthy();
  expect(saveConnection).toHaveBeenCalledWith({
    host: '192.168.1.5',
    port: 4242,
    accessToken: 'secret',
  });
  expect(log).not.toHaveBeenCalled();
  log.mockRestore();
});

it.each([
  ['another type', { ...payload, type: 'other' }],
  ['another version', { ...payload, version: 2 }],
  ['no version', { ...payload, version: undefined }],
  ['a text version', { ...payload, version: '1' }],
  ['a host name', { ...payload, host: 'evil.example.com' }],
  ['a missing host', { ...payload, host: undefined }],
  ['a text port', { ...payload, port: '4242' }],
  ['a port out of range', { ...payload, port: 70000 }],
  ['port zero', { ...payload, port: 0 }],
  ['a fractional port', { ...payload, port: 1.5 }],
  ['no token', { ...payload, token: undefined }],
])('refuses a QR code with %s', async (_label, data) => {
  await render(<QRScanner />);
  await scan(data);
  expect(screen.getByText('QR code EpiKodi invalide.')).toBeTruthy();
  expect(pairWithDesktop).not.toHaveBeenCalled();
});

it('can retry after the desktop refused', async () => {
  jest.mocked(pairWithDesktop).mockResolvedValue({ success: false, access_token: '' });
  await render(<QRScanner />);
  await scan(payload);
  expect(screen.getByText("L'appairage a échoué.")).toBeTruthy();
  expect(saveConnection).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByText('Réessayer'));
  expect(screen.queryByText("L'appairage a échoué.")).toBeNull();
});

it('explains an error that is not an Error', async () => {
  jest.mocked(pairWithDesktop).mockRejectedValue('boom');
  await render(<QRScanner />);
  await scan(payload);
  expect(screen.getByText('Une erreur est survenue.')).toBeTruthy();
});
