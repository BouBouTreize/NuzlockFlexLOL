let onUnauthorized = () => {};
export const setUnauthorizedHandler = (handler) => { onUnauthorized = handler; };

export async function api(path, data) {
  const res = await fetch(`/api${path}`, data && {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const json = await res.json();
  if (res.status === 401) onUnauthorized();
  if (!res.ok) throw new Error(json.error);
  return json;
}
