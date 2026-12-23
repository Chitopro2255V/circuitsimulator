// Función de servidor (Vercel): la clave de API nunca llega al navegador.
import { CHALLENGES } from '../src/challenges.js';
import { truthTable, type Gate, type Kind, type Wire } from '../src/engine.js';

const KINDS: Kind[] = ['switch', 'and', 'or', 'not', 'nand', 'nor', 'xor', 'led'];
const fail = (error: string, status = 400) => Response.json({ error }, { status });
const bits = (b: boolean[]) => b.map(Number).join('');

export async function POST(request: Request) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return fail('Falta configurar ANTHROPIC_API_KEY en el servidor.', 500);

  let body: { gates?: Gate[]; wires?: Wire[]; challenge?: string };
  try {
    const raw = await request.text();
    if (raw.length > 20000) return fail('El circuito es demasiado grande.');
    body = JSON.parse(raw);
  } catch { return fail('Petición inválida.'); }

  const { gates, wires, challenge } = body ?? {};
  if (!Array.isArray(gates) || !Array.isArray(wires) || !gates.length || gates.length > 40 || wires.length > 80
    || !gates.every(g => g && KINDS.includes(g.kind)) || !wires.every(Boolean)) return fail('Circuito inválido o demasiado grande.');

  // Los nombres los pone el servidor: nada de texto libre del cliente llega al modelo.
  const count = { in: 0, out: 0, g: 0 };
  const name = new Map(gates.map(g => [g.id,
    g.kind === 'switch' ? String.fromCharCode(65 + count.in++) : g.kind === 'led' ? `Q${++count.out}` : `G${++count.g}`]));
  const circuit = gates.filter(g => g.kind !== 'switch').map(g => {
    const from = wires.filter(w => w.target === g.id).map(w => name.get(w.source) ?? '?');
    return `${name.get(g.id)} (${g.kind}) recibe: ${from.join(', ') || 'nada'}`;
  }).join('\n');

  const inputs = gates.filter(g => g.kind === 'switch').map(g => g.id);
  const outputs = gates.filter(g => g.kind === 'led').map(g => g.id);
  const rows = inputs.length && inputs.length <= 4 && outputs.length ? truthTable(gates, wires, inputs, outputs) : [];
  const goal = CHALLENGES.find(c => c.title === challenge);

  let prompt = `Circuito:\n${circuit}\nTabla actual (entradas>salidas): ${rows.map(r => `${bits(r.in)}>${bits(r.out)}`).join(' ')}`;
  if (goal) prompt += `\nReto: ${goal.title}. ${goal.goal} Compuertas permitidas: ${goal.allowed.join(', ')}.`
    + `\nTabla esperada: ${truthTable(inputs.slice(0, goal.inputs).map(id => ({ id, kind: 'switch' as const })), [], inputs.slice(0, goal.inputs), [])
      .map(r => `${bits(r.in)}>${bits(goal.solve(r.in))}`).join(' ')}`;

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'claude-haiku-5-5',
      max_tokens: 400,
      thinking: { type: 'disabled' },
      system: 'Eres un tutor de lógica digital. Responde en español, en texto plano y en máximo 4 frases. '
        + (goal ? 'Da una sola pista que acerque al estudiante; no des la solución completa.' : 'Explica qué hace el circuito.'),
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (!response.ok) return fail('El tutor no está disponible ahora.', 502);
  const data = await response.json() as { content: { type: string; text?: string }[] };
  return Response.json({ text: data.content.filter(b => b.type === 'text').map(b => b.text).join('') });
}
