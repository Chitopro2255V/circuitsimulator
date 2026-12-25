export const OFFLINE = 'No se pudo contactar a la IA. Revisa tu conexión e intenta de nuevo.';

/** Pide algo al servidor y entrega cada línea de la respuesta en cuanto llega. Si algo falla, el último mensaje es de tipo `error`. */
export async function readEvents<E>(url: string, body: unknown, signal: AbortSignal, receive: (e: E) => void) {
  const r = await fetch(url, { method: 'POST', body: JSON.stringify(body), signal });
  if (!r.ok) return receive({ type: 'error', error: (await r.json()).error } as E);
  const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
  let ended = false;
  for (let text = ''; ;) {
    const { value, done } = await reader.read();
    if (done) { if (!ended) receive({ type: 'error', error: 'Se cortó la conexión antes de terminar. Intenta de nuevo.' } as E); return; }
    const lines = (text + value).split('\n');
    text = lines.pop()!;
    for (const line of lines) {
      const e = JSON.parse(line) as E & { type: string };
      ended ||= e.type === 'done' || e.type === 'error';
      receive(e);
    }
  }
}
