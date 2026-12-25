// Función de servidor (Vercel): la clave de API nunca llega al navegador.
import { CHALLENGES } from '../src/challenges.js';
import { labelParts, truthTable, type Gate, type Kind, type Wire } from '../src/engine.js';

const KINDS: Kind[] = ['switch', 'and', 'or', 'not', 'nand', 'nor', 'xor', 'led', 'chip'];

// Valida también el interior de los chips.
function valid(gates: Gate[], wires: Wire[], depth = 0): boolean {
  return depth < 6 && Array.isArray(gates) && Array.isArray(wires) && gates.length <= 40 && wires.length <= 80 && wires.every(Boolean)
    && gates.every(g => g && KINDS.includes(g.kind) && (g.kind !== 'chip' ? !g.chip
      : !!g.chip && Array.isArray(g.chip.inputs) && Array.isArray(g.chip.outputs) && valid(g.chip.gates, g.chip.wires, depth + 1)));
}
const fail = (error: string, status = 400) => Response.json({ error }, { status });
const bits = (b: boolean[]) => b.map(Number).join('');

export async function POST(request: Request) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return fail('Falta configurar ANTHROPIC_API_KEY en el servidor.', 500);

  let body: { gates?: Gate[]; wires?: Wire[]; challenge?: string };
  try {
    const raw = await request.text();
    if (raw.length > 40000) return fail('El circuito es demasiado grande.');
    body = JSON.parse(raw);
  } catch { return fail('Petición inválida.'); }

  const { gates, wires, challenge } = body ?? {};
  if (!gates || !wires || !valid(gates, wires) || !gates.length) return fail('Circuito inválido o demasiado grande.');

  // Del cliente solo se aceptan etiquetas cortas como A0 o Cin: nada de texto libre llega al modelo.
  const named = gates.map(g => ({ ...g, name: /^[A-Za-z][A-Za-z0-9]{0,5}$/.test(g.name ?? '') ? g.name : undefined }));
  const labels = labelParts(named);
  let count = 0;
  const name = new Map(named.map(g => [g.id, labels[g.id] ?? g.name ?? `G${++count}`]));
  const circuit = gates.filter(g => g.kind !== 'switch').map(g => {
    const from = wires.filter(w => w.target === g.id).map(w => (name.get(w.source) ?? '?') + (w.sourceHandle ? ` salida ${Number(w.sourceHandle.slice(1)) + 1}` : ''));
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
