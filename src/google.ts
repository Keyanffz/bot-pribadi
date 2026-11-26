let cache: { token: string; habis: number } | undefined;

export function googleSiap(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REFRESH_TOKEN);
}

async function accessToken(): Promise<string> {
  if (cache && cache.habis > Date.now() + 60_000) return cache.token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      refresh_token: process.env.GOOGLE_REFRESH_TOKEN ?? "",
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json()) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !data.access_token) throw new Error(`Google token: ${data.error ?? res.status}`);
  cache = { token: data.access_token, habis: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return cache.token;
}

type Opsi = { method?: string; json?: unknown; body?: BodyInit; contentType?: string };

export async function google<T>(url: string, opsi: Opsi = {}): Promise<T> {
  const headers: Record<string, string> = { authorization: `Bearer ${await accessToken()}` };
  let body = opsi.body;
  if (opsi.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opsi.json);
  } else if (opsi.contentType) {
    headers["content-type"] = opsi.contentType;
  }
  const res = await fetch(url, { method: opsi.method ?? "GET", headers, body, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Google ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}
