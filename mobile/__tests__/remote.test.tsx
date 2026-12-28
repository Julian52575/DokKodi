import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import RemoteScreen from '../app/remote';
import { getConnection, removeConnection } from '@/storage/auth';

jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default
);
jest.mock('@/storage/auth');

const connection = { host: '192.168.1.5', port: 4242, accessToken: 'secret' };
const fetchMock = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  globalThis.fetch = fetchMock;
  jest.mocked(getConnection).mockResolvedValue(connection);
});

it('sends the command with the access token', async () => {
  fetchMock.mockResolvedValue({ ok: true, status: 204 });
  await render(<RemoteScreen />);
  await fireEvent.press(screen.getByLabelText('Haut'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('http://192.168.1.5:4242/api/v1/remote/command');
  expect(init.headers.Authorization).toBe('Bearer secret');
  expect(init.body).toBe('{"command":"up"}');
});

it('pairs again when the desktop no longer knows the phone', async () => {
  fetchMock.mockResolvedValue({ ok: false, status: 401 });
  await render(<RemoteScreen />);
  await fireEvent.press(screen.getByLabelText('Valider'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/pairing'));
  expect(removeConnection).toHaveBeenCalled();
});

it('says when the desktop cannot be reached', async () => {
  fetchMock.mockRejectedValue(new TypeError('offline'));
  await render(<RemoteScreen />);
  await fireEvent.press(screen.getByLabelText('Retour'));
  expect(await screen.findByText(/injoignable/)).toBeTruthy();
});
