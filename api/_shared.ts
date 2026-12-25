// Lo que comparten las funciones de servidor. El guion bajo evita que Vercel lo publique como ruta.
import Anthropic from '@anthropic-ai/sdk';
import type { Gate, Kind, Wire } from '../src/engine.js';

export const fail = (error: string, status = 400) => Response.json({ error }, { status });
export const NO_KEY = 'Falta configurar ANTHROPIC_API_KEY en el servidor.';

const KINDS: Kind[] = ['switch', 'and', 'or', 'not', 'nand', 'nor', 'xor', 'led', 'chip'];
/** Revisa un circuito que llega del navegador, incluido el interior de los chips. */
export function validBoard(gates: Gate[], wires: Wire[], depth = 0): boolean {
  return depth < 6 && Array.isArray(gates) && Array.isArray(wires) && gates.length <= 40 && wires.length <= 80 && wires.every(Boolean)
    && gates.every(g => g && KINDS.includes(g.kind) && (g.kind !== 'chip' ? !g.chip
      : !!g.chip && Array.isArray(g.chip.inputs) && Array.isArray(g.chip.outputs) && validBoard(g.chip.gates, g.chip.wires, depth + 1)));
}

/** Freno sencillo por visitante. Vive en la memoria de cada instancia, así que no sustituye a un límite de gasto en la cuenta. */
export function limiter(limit: number, window = 10 * 60_000) {
  const recent = new Map<string, number[]>();
  return (request: Request) => {
    const who = request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'local', now = Date.now();
    for (const [k, times] of recent) if (now - times[times.length - 1] > window) recent.delete(k);
    const times = (recent.get(who) ?? []).filter(t => now - t < window);
    if (times.length >= limit) return true;
    recent.set(who, [...times, now]);
    return false;
  };
}

/** Partes de un esquema JSON para las respuestas del modelo. */
export const text = (description: string) => ({ type: 'string', description });
export const object = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

/** Un error cuyo mensaje se le puede mostrar al usuario. */
class Shown extends Error {}
type Source = ReturnType<Anthropic['beta']['messages']['stream']>;

async function* textOf(source: Source) {
  for await (const event of source) if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') yield event.delta.text;
  const { stop_reason, model, usage } = await source.finalMessage();
  console.log('uso', JSON.stringify({ model, entrada: usage.input_tokens, salida: usage.output_tokens })); // para seguir el costo en los registros de Vercel
  if (stop_reason === 'refusal') throw new Shown('La IA no puede ayudar con esa petición.');
  if (stop_reason !== 'end_turn') throw new Error(`Respuesta incompleta: ${stop_reason}`);
}

/** Reenvía al navegador, un mensaje por línea, lo que `run` va sacando de la respuesta del modelo. */
export function relay<E>(request: Request, source: Source, broken: string, run: (chunks: AsyncIterable<string>, send: (e: E | { type: 'error'; error: string }) => void) => Promise<void>) {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: unknown) => controller.enqueue(encoder.encode(JSON.stringify(e) + '\n'));
      try {
        await run(textOf(source), send);
      } catch (e) {
        if (request.signal.aborted || source.aborted) return;
        console.error(e);
        const error = e instanceof Shown ? e.message
          : e instanceof Anthropic.AuthenticationError ? 'La clave de API del servidor no es válida.'
          : e instanceof Anthropic.RateLimitError ? 'Hay demasiadas peticiones ahora mismo. Intenta de nuevo en un minuto.'
          : e instanceof Anthropic.APIError ? 'La IA no está disponible ahora. Intenta de nuevo.'
          : broken;
        send({ type: 'error', error });
      } finally {
        try { controller.close(); } catch { /* el navegador ya cerró la conexión */ }
      }
    },
    cancel() { source.abort(); }, // si el usuario cancela, dejamos de generar
  });
  return new Response(body, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' } });
}
