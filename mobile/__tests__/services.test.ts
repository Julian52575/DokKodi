import * as SecureStore from 'expo-secure-store';

import { pairWithDesktop } from '@/services/api/pairing';
import { getConnection, removeConnection, saveConnection } from '@/storage/auth';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: async (k: string, v: string) => void store.set(k, v),
    getItemAsync: async (k: string) => store.get(k) ?? null,
    deleteItemAsync: async (k: string) => void store.delete(k),
  };
});

const connection = { host: '192.168.1.5', port: 4242, accessToken: 'secret' };

describe('storage', () => {
  it('saves, reads and removes the connection', async () => {
    await saveConnection(connection);
    expect(await getConnection()).toEqual(connection);
    await removeConnection();
    expect(await getConnection()).toBeNull();
  });

  it('drops a corrupted connection', async () => {
    await SecureStore.setItemAsync('epikodi_connection', '{broken');
    expect(await getConnection()).toBeNull();
    expect(await SecureStore.getItemAsync('epikodi_connection')).toBeNull();
  });
});

describe('pairWithDesktop', () => {
  const payload = { type: 'epikodi_pairing', version: 1, host: 'h', port: 1, token: 't' } as const;
  const realFetch = globalThis.fetch;
  const answer = (response: object) => {
    globalThis.fetch = jest.fn().mockResolvedValue(response);
  };
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('sends the one-time token to the desktop', async () => {
    answer({ ok: true, json: async () => ({ success: true, access_token: 'a' }) });
    expect(await pairWithDesktop(payload)).toEqual({ success: true, access_token: 'a' });
    expect(fetch).toHaveBeenCalledWith(
      'http://h:1/api/v1/pairing/confirm',
      expect.objectContaining({ method: 'POST', body: '{"token":"t"}' })
    );
  });

  it.each([
    [401, 'QR code expiré ou invalide.'],
    [500, 'Impossible de contacter EpiKodi Desktop.'],
  ])('explains a %i answer', async (status, message) => {
    answer({ ok: false, status });
    await expect(pairWithDesktop(payload)).rejects.toThrow(message);
  });
});
