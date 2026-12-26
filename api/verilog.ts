// Función de servidor (Vercel): la clave de API nunca llega al navegador.
// Explica línea por línea el Verilog de un circuito. El código lo genera el servidor a partir
// del circuito: el navegador no puede enviar texto libre al modelo.
import Anthropic from '@anthropic-ai/sdk';
import { stepReader } from '../src/build.js';
import { isInput, type Gate, type Wire } from '../src/engine.js';
import { toVerilog, type NoteEvent } from '../src/verilog.js';
import { modelFor, quick } from './_models.js';
import { fail, fixed, limiter, NO_KEY, object, relay, spentToday, text, validBoard } from './_shared.js';

const MAX_LINES = 120;
const SCHEMA = object({
  intro: text('Una o dos frases: qué hace este circuito y cómo está organizado el código.'),
  steps: { type: 'array', items: object({ n: { type: 'integer', description: 'Número de la línea.' }, text: text('Explicación de esa línea.') }) },
});
const SYSTEM = `Enseñas Verilog a alguien que nunca lo ha visto, pero que ya sabe armar circuitos con compuertas en un tablero visual. Recibes el código de su circuito con las líneas numeradas y explicas cada una.

- Explica todas las líneas numeradas, en orden (salvo las que solo dicen ");"), con una o dos frases cortas cada una. Usa español claro y texto plano.
- Relaciona el código con el tablero: input es un interruptor (o un reloj, si aparece en un posedge), output es un LED, wire es un cable interno, cada assign es una compuerta y cada copia de un módulo es un chip. Cada always @(posedge …) es un flip-flop D, que guarda el valor de la derecha justo cuando el reloj sube, y reg es una señal que recuerda y empieza en 0.
- La primera vez que aparezca algo nuevo (module, input, output, wire, reg, assign, always, posedge, <=, endmodule, los operadores & | ^ ~, 1'b0, la copia de un módulo, un comentario //), explica qué significa. Cuando se repita, di solo qué hace en este circuito, sin volver a definirlo.
- Habla de las señales por su nombre y di para qué sirven en este circuito.`;
const tooMany = limiter(15);

export async function POST(request: Request) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return fail(NO_KEY, 500);

  let code: string[];
  try {
    const raw = await request.text();
    if (raw.length > 40000) return fail('El circuito es demasiado grande para explicarlo.');
    const { gates, wires, title } = JSON.parse(raw) as { gates: Gate[]; wires: Wire[]; title?: string };
    if (!validBoard(gates, wires)) return fail('Circuito inválido o demasiado grande.');
    const inputs = gates.filter(isInput).map(g => g.id), outputs = gates.filter(g => g.kind === 'led').map(g => g.id);
    if (!inputs.length || !outputs.length) return fail('Agrega al menos una entrada y un LED.');
    code = toVerilog({ gates, wires, inputs, outputs }, title ? String(title) : undefined).lines.map(l => l.text);
  } catch { return fail('Petición inválida.'); }
  if (code.length > MAX_LINES) return fail(`El código pasa de ${MAX_LINES} líneas. Prueba con un circuito más pequeño.`);
  if (tooMany(request)) return fail('Has pedido varias explicaciones seguidas. Espera unos minutos y vuelve a intentarlo.', 429);
  const spent = await spentToday(request, 'verilog', 'explicaciones de Verilog');
  if (spent) return fail(spent, 429);

  const model = modelFor('verilog');
  const stream = new Anthropic({ apiKey }).beta.messages.stream({
    model,
    max_tokens: 12000,
    ...quick(model),
    output_config: { format: { type: 'json_schema', schema: SCHEMA } },
    system: fixed(SYSTEM),
    messages: [{ role: 'user', content: code.flatMap((line, i) => (line ? `${i + 1}: ${line}` : [])).join('\n') }],
  });
  return relay<NoteEvent>(request, 'verilog', stream, 'La explicación quedó a medias. Intenta de nuevo.', async (chunks, send) => {
    const reader = stepReader<{ n: number; text: string }>();
    for await (const chunk of chunks) {
      const { head, steps } = reader.push(chunk);
      if (head) send({ type: 'intro', text: head.intro });
      for (const { n, text } of steps) if (code[n - 1]) send({ type: 'note', n, text });
    }
    send({ type: 'done' });
  });
}
