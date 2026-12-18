export async function api(path, method = 'GET', data) {
  const response = await fetch('/api' + path, {
    method,
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-KT-Request': '1' },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const error = new Error(result?.error || '无法连接皮肤服务，请稍后重试');
    error.status = response.status;
    throw error;
  }
  return result;
}
