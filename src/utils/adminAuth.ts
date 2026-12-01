let memoryAdminToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function getAdminToken(): string | null {
  return memoryAdminToken;
}

export function setAdminToken(token: string | null): void {
  memoryAdminToken = token;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export async function adminFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const headers = new Headers(
    init?.headers ??
      (typeof Request !== 'undefined' && input instanceof Request
        ? input.headers
        : undefined)
  );
  if (memoryAdminToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memoryAdminToken}`);
  }

  const response = await fetch(input, { ...init, headers });
  if (response.status === 401 && unauthorizedHandler) {
    memoryAdminToken = null;
    unauthorizedHandler();
  }
  return response;
}
