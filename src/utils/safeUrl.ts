/**
 * Validates that an external link uses strictly HTTP or HTTPS to block
 * scriptable URI schemes (javascript:, data:, vbscript:, file:).
 */
export function safeExternalHref(url?: string | null): string | undefined {
  if (!url || typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * Safely parses a Fetch JSON response without throwing raw SyntaxError ("Unexpected token < ... is not valid JSON")
 * when a proxy/server error returns HTML or truncated text.
 */
export async function safeReadJsonResponse<T>(res: Response): Promise<T> {
  const raw = await res.text();
  const trimmed = raw.trim();
  if (!trimmed) {
    if (!res.ok) {
      throw new Error(`Erreur serveur HTTP ${res.status} (réponse vide).`);
    }
    return {} as T;
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    if (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html') || trimmed.startsWith('<')) {
      throw new Error(
        `Le serveur a renvoyé une réponse HTML (HTTP ${res.status}) au lieu de JSON. Réessayez ou vérifiez la route API.`
      );
    }
    throw new Error(
      `Réponse JSON invalide reçue du serveur (HTTP ${res.status}).`
    );
  }
}
