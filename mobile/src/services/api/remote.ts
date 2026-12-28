import type { DesktopConnection } from '@/storage/auth';

export type RemoteCommand = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back';

export class NotPairedError extends Error {}

export async function sendCommand(connection: DesktopConnection, command: RemoteCommand) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 3000);
  try {
    const response = await fetch(
      `http://${connection.host}:${connection.port}/api/v1/remote/command`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${connection.accessToken}`,
        },
        body: JSON.stringify({ command }),
        signal: abort.signal,
      }
    );
    if (response.status === 401) throw new NotPairedError();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  } finally {
    clearTimeout(timer);
  }
}
