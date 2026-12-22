export type Load<T> = { data: T; message?: never } | { data?: never; message: string }

export async function load<T>(path: string, signal: AbortSignal, body?: unknown): Promise<Load<T>> {
  if (import.meta.env.MODE === 'pages') {
    try {
      const { loadFictional } = await import('./fictional-demo')
      return { data: await loadFictional(path, body, signal) as T }
    } catch (error) {
      return { message: error instanceof Error ? error.message : 'Could not load the fictional demo.' }
    }
  }
  try {
    const response = await fetch('/api/' + path, body === undefined ? { signal } : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    })
    if (!response.headers.get('content-type')?.includes('application/json')) {
      return { message: 'Start the local app with npm run dev or npm run preview.' }
    }
    const data = await response.json()
    return response.ok ? { data } : { message: data.error ?? 'The draft workspace could not load.' }
  } catch {
    return { message: 'Could not connect to the local draft server.' }
  }
}
