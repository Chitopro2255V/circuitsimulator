// Función de servidor (Vercel): la clave de API nunca llega al navegador.
// Convierte una descripción en un circuito y envía cada paso en cuanto el modelo lo escribe.
import Anthropic from '@anthropic-ai/sdk';
import { MAX_PARTS, PART_KINDS, stepReader, validCircuit, validStep, type BuildEvent, type Step, type Test } from '../src/build.js';

const MODEL = 'claude-opus-5-6';
const MAX_TEXT = 300;

const text = (description: string) => ({ type: 'string', description });
const object = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const SCHEMA = object({
  problem: text('Vacío si puedes construirlo. Si no, una frase para el usuario que explique por qué y sugiera una versión que sí cabe.'),
  title: text('Nombre corto del circuito.'),
  summary: text('Una o dos frases: qué hace el circuito y cómo se leen sus entradas y salidas.'),
  steps: { type: 'array', items: object({
    id: text('Identificador único: una letra seguida de hasta 5 letras o números.'),
    kind: { type: 'string', enum: PART_KINDS },
    a: text('id de la pieza conectada a la primera entrada. Vacío en switch.'),
    b: text('id de la pieza conectada a la segunda entrada. Vacío en switch, not y led.'),
    stage: text('Nombre corto de la etapa a la que pertenece, por ejemplo "Bit 0".'),
    why: text('Por qué se coloca esta pieza, en una frase de unas 15 palabras.'),
  }) },
  tests: { type: 'array', items: object({
    in: text('Un 0 o 1 por interruptor, en el orden en que los declaraste.'),
    out: text('Un 0 o 1 por LED, en el orden en que los declaraste.'),
  }) },
});

const SYSTEM = `Diseñas circuitos lógicos para un simulador educativo. El usuario describe un circuito y tú lo entregas como una lista de pasos. Cada paso coloca una pieza en el tablero y conecta sus entradas; el simulador lo dibuja y le muestra tu explicación a un estudiante.

Piezas: switch (entrada, sin conexiones), and, or, nand, nor, xor (dos entradas exactas: a y b), not (una entrada: a) y led (salida: a). No hay compuertas de tres entradas ni constantes: combina compuertas de dos.

Reglas:
- Usa como máximo ${MAX_PARTS} piezas en total, contando interruptores y LEDs, y prefiere el diseño más pequeño que siga siendo claro. Si el circuito no cabe o la petición no describe un circuito digital, explícalo en "problem" y deja vacíos title, summary, steps y tests.
- Coloca primero todos los interruptores, en el orden vertical en que conviene dibujarlos. En un sumador, intercala los bits: A0, B0, A1, B1.
- Después coloca las compuertas siguiendo la señal, etapa por etapa, y al final los LEDs. Una pieza solo puede apuntar a otra posterior cuando el circuito necesita realimentación, como en un latch.
- Los id de interruptores y LEDs son las etiquetas que verá el estudiante: A, B, A0, Cin, S0, Q. El índice 0 es el bit menos significativo.
- En "why", habla del papel de la pieza en este circuito y no de la definición general de la compuerta. Usa los id para referirte a otras piezas. Escribe en español claro y en texto plano.
- En "tests", da entre 4 y 8 casos que comprueben que el circuito cumple lo pedido, incluidos los extremos. Calcula cada salida a partir de lo que pidió el usuario, no de tus compuertas. Se ejecutan en orden y un circuito con memoria conserva su estado entre uno y otro, así que el primero debe dejarlo en un estado conocido.`;

const fail = (error: string, status = 400) => Response.json({ error }, { status });

// Freno sencillo por visitante. Vive en la memoria de cada instancia, así que no sustituye a un límite de gasto en la cuenta.
const WINDOW = 10 * 60_000, LIMIT = 8;
const recent = new Map<string, number[]>();
function tooMany(who: string) {
  const now = Date.now();
  for (const [k, times] of recent) if (now - times[times.length - 1] > WINDOW) recent.delete(k);
  const times = (recent.get(who) ?? []).filter(t => now - t < WINDOW);
  if (times.length >= LIMIT) return true;
  recent.set(who, [...times, now]);
  return false;
}

export async function POST(request: Request) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return fail('Falta configurar ANTHROPIC_API_KEY en el servidor.', 500);

  let prompt: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 4000) return fail('La descripción es demasiado larga.');
    prompt = JSON.parse(raw)?.prompt;
  } catch { return fail('Petición inválida.'); }
  if (typeof prompt !== 'string' || prompt.trim().length < 3) return fail('Describe el circuito que quieres construir.');
  if (prompt.length > MAX_TEXT) return fail(`Usa como máximo ${MAX_TEXT} caracteres.`);
  if (tooMany(request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'local')) return fail('Has construido varios circuitos seguidos. Espera unos minutos y vuelve a intentarlo.', 429);

  const stream = new Anthropic({ apiKey }).beta.messages.stream({
    model: MODEL,
    max_tokens: 32000,
    // Si un filtro de seguridad rechaza la petición por error, la API la reintenta con otro modelo.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: prompt.trim() }],
  });

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: BuildEvent) => controller.enqueue(encoder.encode(JSON.stringify(e) + '\n'));
      const reader = stepReader(), steps: Step[] = [];
      try {
        for await (const event of stream) {
          if (event.type !== 'content_block_delta' || event.delta.type !== 'text_delta') continue;
          const { head, steps: fresh } = reader.push(event.delta.text);
          if (head && !head.problem) send({ type: 'plan', title: head.title, summary: head.summary });
          for (const step of fresh) {
            if (!validStep(step, steps)) throw new Error(`Paso inválido: ${JSON.stringify(step)}`);
            steps.push(step);
            send({ type: 'step', step });
          }
        }
        const { stop_reason } = await stream.finalMessage();
        if (stop_reason === 'refusal') return send({ type: 'error', error: 'La IA no puede ayudar con esa petición. Describe otro circuito.' });
        if (stop_reason !== 'end_turn') throw new Error(`Respuesta incompleta: ${stop_reason}`);
        const { problem, tests } = JSON.parse(reader.text) as { problem: string; tests: Test[] };
        if (problem) return send({ type: 'error', error: problem });
        if (!validCircuit(steps)) throw new Error('Circuito incompleto');
        const count = (kind: string) => steps.filter(s => s.kind === kind).length;
        const bits = (s: string, n: number) => s.length === n && /^[01]+$/.test(s);
        send({ type: 'done', tests: tests.filter(t => bits(t.in, count('switch')) && bits(t.out, count('led'))) });
      } catch (e) {
        if (request.signal.aborted || stream.aborted) return;
        console.error('build:', e);
        const error = e instanceof Anthropic.AuthenticationError ? 'La clave de API del servidor no es válida.'
          : e instanceof Anthropic.RateLimitError ? 'Hay demasiadas peticiones ahora mismo. Intenta de nuevo en un minuto.'
          : e instanceof Anthropic.APIError ? 'La IA no está disponible ahora. Intenta de nuevo.'
          : 'La IA dejó el circuito a medias. Intenta de nuevo.';
        send({ type: 'error', error });
      } finally {
        try { controller.close(); } catch { /* el navegador ya cerró la conexión */ }
      }
    },
    cancel() { stream.abort(); }, // si el usuario cancela, dejamos de generar
  });
  return new Response(body, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' } });
}
