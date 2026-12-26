// Lo que comparten las funciones de servidor. El guion bajo evita que Vercel lo publique como ruta.
import Anthropic from '@anthropic-ai/sdk';
import { getCache } from '@vercel/functions';
import type { Gate, Kind, Wire } from '../src/engine.js';

export const fail = (error: string, status = 400) => Response.json({ error }, { status });
export const NO_KEY = 'Falta configurar ANTHROPIC_API_KEY en el servidor.';

const KINDS: Kind[] = ['switch', 'and', 'or', 'not', 'nand', 'nor', 'xor', 'led', 'chip', 'clock', 'dff'];
/** Revisa un circuito que llega del navegador, incluido el interior de los chips. */
export function validBoard(gates: Gate[], wires: Wire[], depth = 0): boolean {
  return depth < 6 && Array.isArray(gates) && Array.isArray(wires) && gates.length <= 40 && wires.length <= 80 && wires.every(Boolean)
    && gates.every(g => g && KINDS.includes(g.kind) && (g.kind !== 'chip' ? !g.chip
      : !!g.chip && Array.isArray(g.chip.inputs) && Array.isArray(g.chip.outputs) && validBoard(g.chip.gates, g.chip.wires, depth + 1)));
}

const visitor = (request: Request) => request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'local';

/** Freno por visitante contra ráfagas. Vive en la memoria de cada instancia. */
export function limiter(limit: number, window = 10 * 60_000) {
  const recent = new Map<string, number[]>();
  return (request: Request) => {
    const who = visitor(request), now = Date.now();
    for (const [k, times] of recent) if (now - times[times.length - 1] > window) recent.delete(k);
    const times = (recent.get(who) ?? []).filter(t => now - t < window);
    if (times.length >= limit) return true;
    recent.set(who, [...times, now]);
    return false;
  };
}

/** Usos por visitante cada 24 horas. Se cambian en Vercel con estas variables de entorno. */
const DAILY = { build: ['LIMIT_BUILD', 20], verilog: ['LIMIT_VERILOG', 30], explain: ['LIMIT_EXPLAIN', 40] } as const;
export function dailyLimit(task: keyof typeof DAILY) {
  const [name, usual] = DAILY[task], n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : usual;
}

const DAY = 24 * 60 * 60_000;
interface Use { n: number; until: number }
const counted = new Map<string, Use>(); // lo contado en esta instancia: sin esto, varias peticiones a la vez leerían el mismo número
/**
 * Cuenta un uso y devuelve un aviso si el visitante ya gastó los de hoy.
 * El conteo está en la caché de Vercel, que comparten todas las instancias y sobrevive a cada publicación.
 * Solo se guarda un número y su hora de vencimiento, bajo un hash de la IP; nunca lo que escribió el usuario.
 */
export async function spentToday(request: Request, task: keyof typeof DAILY, what: string) {
  const limit = dailyLimit(task), now = Date.now();
  const key = `${task}:${visitor(request)}`, broken = (e: unknown) => { console.error('límite diario', e); }; // sin caché queda el conteo de esta instancia
  const cache = getCache({ namespace: 'uso' });
  const shared = await cache.get(key).catch(broken) as Use | null | undefined;
  for (const [k, u] of counted) if (u.until <= now) counted.delete(k);
  // Desde aquí hasta guardar en `counted` no hay esperas: dos peticiones no pueden tomar el mismo número.
  const use = [shared, counted.get(key)].reduce<Use>((a, b) => (b && b.until > now && b.n > a.n ? b : a), { n: 0, until: now + DAY });
  if (use.n >= limit) {
    const hours = Math.ceil((use.until - now) / 3_600_000);
    return `Llegaste al máximo de ${limit} ${what} por día. Podrás pedir más en ${hours === 1 ? 'una hora' : `${hours} horas`}. Mientras tanto puedes seguir armando circuitos, resolviendo retos y dibujando Verilog.`;
  }
  const next = { n: use.n + 1, until: use.until };
  counted.set(key, next);
  console.log('visitante', JSON.stringify({ task, hoy: next.n, limit })); // sin IP ni texto: para ver en los registros si alguien abusa
  await cache.set(key, next, { ttl: Math.ceil((next.until - now) / 1000) }).catch(broken);
}

/** Partes de un esquema JSON para las respuestas del modelo. */
export const text = (description: string) => ({ type: 'string', description });
export const object = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

/**
 * Las instrucciones fijas de una petición, marcadas para que la API las guarde 5 minutos: releerlas cuesta
 * 0.05 (Sonnet) o 0.1 (Haiku) veces lo normal, y guardarlas 1.25. Lo que cambia en cada petición va en `messages`, que se lee después.
 * Con menos de 512 tokens la API ignora la marca, sin error ni costo extra.
 */
export const fixed = (text: string) => [{ type: 'text' as const, text, cache_control: { type: 'ephemeral' as const } }];

interface Usage { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null }
/** Para seguir el costo en los registros de Vercel. `entrada` no incluye lo guardado en caché ni lo leído de ella. */
export const logUse = (task: string, model: string, u: Usage) => console.log('uso', JSON.stringify({
  task, model, entrada: u.input_tokens, guardado: u.cache_creation_input_tokens ?? 0, leido: u.cache_read_input_tokens ?? 0, salida: u.output_tokens,
}));

/** Un error cuyo mensaje se le puede mostrar al usuario. */
class Shown extends Error {}
type Source = ReturnType<Anthropic['beta']['messages']['stream']>;

async function* textOf(source: Source, task: string) {
  for await (const event of source) if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') yield event.delta.text;
  const { stop_reason, model, usage } = await source.finalMessage();
  logUse(task, model, usage);
  if (stop_reason === 'refusal') throw new Shown('La IA no puede ayudar con esa petición.');
  if (stop_reason !== 'end_turn') throw new Error(`Respuesta incompleta: ${stop_reason}`);
}

/** Reenvía al navegador, un mensaje por línea, lo que `run` va sacando de la respuesta del modelo. */
export function relay<E>(request: Request, task: string, source: Source, broken: string, run: (chunks: AsyncIterable<string>, send: (e: E | { type: 'error'; error: string }) => void) => Promise<void>) {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: unknown) => controller.enqueue(encoder.encode(JSON.stringify(e) + '\n'));
      try {
        await run(textOf(source, task), send);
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
