import { afterEach, describe, expect, it } from 'vitest';
import type { CallOptions, ClientMiddlewareCall } from 'nice-grpc-common';
import { authMiddleware, getAuthToken, setAuthToken } from './auth';

async function sentToken(): Promise<string | undefined> {
  let sent: CallOptions | undefined;
  const call = {
    request: {},
    // eslint-disable-next-line require-yield
    async *next(_request: unknown, options: CallOptions) {
      sent = options;
      return {};
    },
  } as unknown as ClientMiddlewareCall<unknown, unknown>;
  await authMiddleware(call, {}).next();
  return sent?.metadata && new Map(sent.metadata).get('jobworkerp-auth')?.toString();
}

describe('auth token', () => {
  afterEach(() => sessionStorage.clear());

  it('is sent only when it is set', async () => {
    expect(await sentToken()).toBeUndefined();
    setAuthToken('secret');
    expect(await sentToken()).toBe('secret');
    setAuthToken('');
    expect(getAuthToken()).toBe('');
    expect(await sentToken()).toBeUndefined();
  });
});
