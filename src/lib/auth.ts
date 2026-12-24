import { type ClientMiddleware, Metadata } from 'nice-grpc-common';

const TOKEN_KEY = 'jobworkerp-auth-token';
const AUTH_HEADER = 'jobworkerp-auth';

/** Kept for this browser tab only, so that the token does not outlive the session. */
export function getAuthToken(): string {
  return sessionStorage.getItem(TOKEN_KEY) ?? '';
}

export function setAuthToken(token: string) {
  if (token) {
    sessionStorage.setItem(TOKEN_KEY, token);
  } else {
    sessionStorage.removeItem(TOKEN_KEY);
  }
}

/** Sends the token that the server expects when its `AUTH_TOKEN` is set. */
export const authMiddleware: ClientMiddleware = (call, options) => {
  const token = getAuthToken();
  return call.next(
    call.request,
    token ? { ...options, metadata: Metadata(options.metadata).set(AUTH_HEADER, token) } : options,
  );
};
