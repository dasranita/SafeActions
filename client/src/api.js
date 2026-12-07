// fetch wrapper. The chosen demo user goes on every request; the SERVER
// decides what that user may do.
let userId = Number(localStorage.getItem('safe-actions.user')) || 2;

export const getUserId = () => userId;
export function setUserId(id) {
  userId = Number(id);
  localStorage.setItem('safe-actions.user', String(id));
}

async function request(method, url, body) {
  const res = await fetch(`/api${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-User-Id': String(userId) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body) => request('POST', url, body ?? {}),
};

export const inr = (n) => (n == null ? '—' : `₹${(n / 100000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} L`);
export const days = (n) => (n == null ? '—' : n === 0 ? 'Immediate' : `${n} days`);
