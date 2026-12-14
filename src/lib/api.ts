export async function api<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${url}`, {
    ...init,
    headers: {
      ...(init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...init.headers,
    },
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && url !== '/login') {
      window.dispatchEvent(new Event('clara-session-expired'));
    }
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

export function post<T>(url: string, body: unknown = {}) {
  return api<T>(url, { method: 'POST', body: JSON.stringify(body) });
}

export const number = (value: number | null | undefined, digits = 1) =>
  value == null
    ? '—'
    : value.toLocaleString('en-GB', {
        maximumFractionDigits: digits,
        minimumFractionDigits: digits,
      });

export const time = (value: string | null | undefined, full = false) =>
  value
    ? new Date(value).toLocaleString(
        'en-GB',
        full
          ? { dateStyle: 'medium', timeStyle: 'short' }
          : { hour: '2-digit', minute: '2-digit', second: '2-digit' },
      )
    : 'No data';

export const sourceName = (source: string) =>
  ({ simulator: 'Simulation', device: 'ESP32 hardware', import: 'Imported data' })[source] || source;
