// Función de servidor (Vercel): la clave de API nunca llega al navegador.
// Convierte una descripción en un circuito y envía cada paso en cuanto el modelo lo escribe.
import Anthropic from '@anthropic-ai/sdk';
import { MAX_PARTS, PART_KINDS, stepReader, validCircuit, validStep, type BuildEvent, type Step, type Test } from '../src/build.js';
import { modelFor } from './_models.js';
import { fail, limiter, NO_KEY, object, relay, text } from './_shared.js';

const MAX_TEXT = 300;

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
- Los id de interruptores y LEDs son las etiquetas que verá el estudiante: A, B, A0, Cin, S0, Q. El índice 0 es el bit menos significativo. Ningún id se repite: si el LED se llama Y, la compuerta que lo alimenta necesita otro nombre.
- En "why", habla del papel de la pieza en este circuito y no de la definición general de la compuerta. Usa los id para referirte a otras piezas. Escribe en español claro y en texto plano.
- En "tests", da entre 4 y 8 casos que comprueben que el circuito cumple lo pedido, incluidos los extremos. Calcula cada salida a partir de lo que pidió el usuario, no de tus compuertas. Se ejecutan en orden y un circuito con memoria conserva su estado entre uno y otro, así que el primero debe dejarlo en un estado conocido.`;

const tooMany = limiter(8);

export async function POST(request: Request) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return fail(NO_KEY, 500);

  let prompt: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 4000) return fail('La descripción es demasiado larga.');
    prompt = JSON.parse(raw)?.prompt;
  } catch { return fail('Petición inválida.'); }
  if (typeof prompt !== 'string' || prompt.trim().length < 3) return fail('Describe el circuito que quieres construir.');
  if (prompt.length > MAX_TEXT) return fail(`Usa como máximo ${MAX_TEXT} caracteres.`);
  if (tooMany(request)) return fail('Has construido varios circuitos seguidos. Espera unos minutos y vuelve a intentarlo.', 429);

  const model = modelFor('build');
  const stream = new Anthropic({ apiKey }).beta.messages.stream({
    model,
    max_tokens: 32000,
    // Si un filtro de seguridad rechaza la petición por error, la API la reintenta con otro modelo. Haiku no lo admite.
    ...(!model.includes('haiku') && { betas: ['server-side-fallback-2026-07-01' as const], fallbacks: 'default' as const }),
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: prompt.trim() }],
  });

  return relay<BuildEvent>(request, stream, 'La IA dejó el circuito a medias. Intenta de nuevo.', async (chunks, send) => {
    const reader = stepReader(), steps: Step[] = [];
    for await (const chunk of chunks) {
      const { head, steps: fresh } = reader.push(chunk);
      if (head && !head.problem) send({ type: 'plan', title: head.title, summary: head.summary });
      for (const step of fresh) {
        if (!validStep(step, steps)) throw new Error(`Paso inválido: ${JSON.stringify(step)}`);
        steps.push(step);
        send({ type: 'step', step });
      }
    }
    const { problem, tests } = JSON.parse(reader.text) as { problem: string; tests: Test[] };
    if (problem) return send({ type: 'error', error: problem });
    if (!validCircuit(steps)) throw new Error('Circuito incompleto');
    const count = (kind: string) => steps.filter(s => s.kind === kind).length;
    const bits = (s: string, n: number) => s.length === n && /^[01]+$/.test(s);
    send({ type: 'done', tests: tests.filter(t => bits(t.in, count('switch')) && bits(t.out, count('led'))) });
  });
}
