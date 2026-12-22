export interface ApiEndpoint {
  url: string;
  timeoutMs: number;
}

const UPDATE_PATH = '/api/v1/latest-version';

/** The TieZ server's addresses in the order to try them. Both reach the same server. */
export function apiEndpoints(path: string): ApiEndpoint[] {
  return [
    { url: 'https://api.tiezapp.com' + path, timeoutMs: 5_000 },
    { url: 'https://tiez.name666.top' + path, timeoutMs: 7_000 },
  ];
}

/** A build pointed at another update server, such as a test one, only asks that server. */
export function updateEndpoints(configured?: string): ApiEndpoint[] {
  const endpoints = apiEndpoints(UPDATE_PATH);
  const custom = configured?.trim();
  return custom && custom !== endpoints[0].url ? [{ url: custom, timeoutMs: 12_000 }] : endpoints;
}

export class ApiTimeoutError extends Error {}

async function ask<T>(
  { url, timeoutMs }: ApiEndpoint,
  read: (response: Response) => Promise<T>,
  init: RequestInit,
  fetchImpl: typeof fetch,
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    // The answer is read inside the limit too, so a stalled body also times out.
    return await read(await fetchImpl(url, { ...init, signal: controller.signal }));
  } catch (error) {
    throw timedOut ? new ApiTimeoutError() : error;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * The first usable answer. `read` throws on an answer it can't use, which
 * moves on to the next address.
 */
export async function requestFirst<T>(
  endpoints: ApiEndpoint[],
  read: (response: Response) => Promise<T>,
  init: RequestInit = { headers: { Accept: 'application/json' } },
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  let lastError: unknown;
  for (const endpoint of endpoints) {
    try {
      return await ask(endpoint, read, init, fetchImpl);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}
