// Función de servidor (Vercel): la clave de API nunca llega al navegador.
import { CHALLENGES } from '../src/challenges.js';
import { isClocked, isInput, labelParts, truthTable, type Gate, type Wire } from '../src/engine.js';
import { modelFor, quick } from './_models.js';
import { fail, limiter, NO_KEY, spentToday, validBoard } from './_shared.js';

const bits = (b: boolean[]) => b.map(Number).join('');
const tooMany = limiter(15);

export async function POST(request: Request) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return fail(NO_KEY, 500);

  let body: { gates?: Gate[]; wires?: Wire[]; challenge?: string };
  try {
    const raw = await request.text();
    if (raw.length > 40000) return fail('El circuito es demasiado grande.');
    body = JSON.parse(raw);
  } catch { return fail('Petición inválida.'); }

  const { gates, wires, challenge } = body ?? {};
  if (!gates || !wires || !validBoard(gates, wires) || !gates.length) return fail('Circuito inválido o demasiado grande.');

  if (tooMany(request)) return fail('Has hecho varias preguntas seguidas. Espera unos minutos y vuelve a intentarlo.', 429);
  const spent = await spentToday(request, 'explain', 'preguntas al tutor');
  if (spent) return fail(spent, 429);

  // Del cliente solo se aceptan etiquetas cortas como A0 o Cout_1: nada de texto libre llega al modelo.
  const named = gates.map(g => ({ ...g, name: /^[A-Za-z]\w{0,11}$/.test(g.name ?? '') ? g.name : undefined }));
  const labels = labelParts(named);
  let count = 0;
  const name = new Map(named.map(g => [g.id, labels[g.id] ?? g.name ?? `G${++count}`]));
  const circuit = gates.filter(g => !isInput(g)).map(g => {
    const from = wires.filter(w => w.target === g.id).map(w => (g.kind === 'dff' ? (w.targetHandle === 'b' ? 'reloj ' : 'D ') : '') + (name.get(w.source) ?? '?') + (w.sourceHandle ? ` salida ${Number(w.sourceHandle.slice(1)) + 1}` : ''));
    return `${name.get(g.id)} (${g.kind}) recibe: ${from.join(', ') || 'nada'}`;
  }).join('\n');

  const inputs = gates.filter(isInput).map(g => g.id);
  const outputs = gates.filter(g => g.kind === 'led').map(g => g.id);
  const clocked = isClocked(gates);
  const rows = !clocked && inputs.length && inputs.length <= 4 && outputs.length ? truthTable(gates, wires, inputs, outputs) : [];
  const goal = CHALLENGES.find(c => c.title === challenge);

  let prompt = `Circuito:\n${circuit}\n` + (clocked ? 'Tiene flip-flops D (dff), que guardan D cuando su reloj sube y empiezan en 0: no hay tabla de verdad, importa la secuencia.'
    : `Tabla actual (entradas>salidas): ${rows.map(r => `${bits(r.in)}>${bits(r.out)}`).join(' ')}`);
  if (goal) prompt += `\nReto: ${goal.title}. ${goal.goal} Piezas permitidas: ${goal.allowed.join(', ')}.`
    + (goal.play ? `\nSecuencia esperada (CLK y entradas>salida): ${goal.play.map(p => p.join('>')).join(' ')}` : `\nTabla esperada: ${truthTable(inputs.slice(0, goal.inputs).map(id => ({ id, kind: 'switch' as const })), [], inputs.slice(0, goal.inputs), [])
      .map(r => `${bits(r.in)}>${bits(goal.solve(r.in))}`).join(' ')}`);

  const model = modelFor('explain');
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      max_tokens: 2000,
      ...quick(model),
      system: 'Eres un tutor de lógica digital. Responde en español, en texto plano y en máximo 4 frases. '
        + (goal ? 'Da una sola pista que acerque al estudiante; no des la solución completa.' : 'Explica qué hace el circuito.'),
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (!response.ok) return fail('El tutor no está disponible ahora.', 502);
  const data = await response.json() as { content: { type: string; text?: string }[] };
  return Response.json({ text: data.content.filter(b => b.type === 'text').map(b => b.text).join('') });
}
