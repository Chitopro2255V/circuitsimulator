// Función de servidor (Vercel): la clave de API nunca llega al navegador.
import { CHALLENGES } from '../src/challenges.js';
import { across, advance, compile, hazards, nameParts, PINS, REST, settle, showValue, validAnalog, VALUES, valueOf, type Link, type Part } from '../src/analog.js';
import { ANALOG_CHALLENGES } from '../src/analogBoards.js';
import { isClocked, isInput, labelParts, truthTable, type Gate, type Wire } from '../src/engine.js';
import { modelFor, quick } from './_models.js';
import { fail, fixed, limiter, logUse, NO_KEY, spentToday, validBoard } from './_shared.js';

const bits = (b: boolean[]) => b.map(Number).join('');
const tooMany = limiter(15);

/** Describe un circuito analógico con los números que calcula el motor: el modelo explica, no calcula. */
function analogPrompt(parts: Part[], links: Link[], title?: string) {
  const net = compile(parts, links), s = settle(parts, links), names = nameParts(parts), goal = ANALOG_CHALLENGES.find(c => c.title === title);
  const spot = (id: string, pin: string) => { const n = net.node.get(`${id}.${pin}`)!; return n < 0 ? 'tierra' : `nodo ${n + 1}`; };
  const lines = parts.filter(p => p.kind !== 'ground').map(p => {
    const unit = VALUES[p.kind]?.unit, state = p.kind === 'switch' ? (p.on ? ' cerrado' : ' abierto') : '';
    return `${names[p.id]} (${p.kind}${unit ? ` ${showValue(valueOf(p), unit)}` : ''}${state}) entre ${PINS[p.kind].map(pin => `${pin}=${spot(p.id, pin)}`).join(', ')}: ${showValue(across(s, p), 'V')}, ${showValue(s.amps[p.id], 'A')}`;
  });
  const early = parts.some(p => p.kind === 'capacitor') ? advance(net, REST, .001, 50) : undefined;
  return { goal, prompt: `Circuito analógico, con valores ya calculados en estado estable:\n${lines.join('\n')}\nVoltajes: ${[...new Map([...net.node].map(([pin, n]) => [n < 0 ? 'tierra' : `nodo ${n + 1}`, s.volts[pin]]))].map(([n, v]) => `${n} ${showValue(v, 'V')}`).join(', ')}.`
    + (early ? `\nA 1 ms de conectarlo, con los capacitores vacíos: ${parts.filter(p => p.kind === 'capacitor').map(p => `${names[p.id]} ${showValue(across(early, p), 'V')} y ${showValue(early.amps[p.id], 'A')}`).join(', ')}.` : '')
    + (parts.some(p => p.kind === 'ground') ? '' : '\nNo tiene tierra puesta.')
    + hazards(parts, s).map(h => `\nAviso: ${h.text}`).join('')
    + (goal ? `\nReto: ${goal.title}. ${goal.goal} Estado: ${goal.check(parts, links).note}` : '') };
}

export async function POST(request: Request) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return fail(NO_KEY, 500);

  let body: { gates?: Gate[]; wires?: Wire[]; challenge?: string; analog?: { parts: Part[]; links: Link[] } };
  try {
    const raw = await request.text();
    if (raw.length > 40000) return fail('El circuito es demasiado grande.');
    body = JSON.parse(raw);
  } catch { return fail('Petición inválida.'); }

  const { gates = [], wires = [], challenge, analog } = body ?? {};
  if (analog ? !validAnalog(analog.parts, analog.links) : !validBoard(gates, wires) || !gates.length) return fail('Circuito inválido o demasiado grande.');

  if (tooMany(request)) return fail('Has hecho varias preguntas seguidas. Espera unos minutos y vuelve a intentarlo.', 429);
  const spent = await spentToday(request, 'explain', 'preguntas al tutor');
  if (spent) return fail(spent, 429);

  if (analog) {
    const { prompt, goal } = analogPrompt(analog.parts, analog.links, challenge);
    return answer(key, prompt, 'electrónica', !!goal, 'Explica qué hace el circuito y por qué, usando los números que recibes; no inventes otros. No menciones números de nodo: el estudiante no los ve.');
  }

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

  return answer(key, prompt, 'lógica digital', !!goal, 'Explica qué hace el circuito.');
}

async function answer(key: string, prompt: string, subject: string, hint: boolean, task: string) {
  const model = modelFor('explain');
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      max_tokens: 2000,
      ...quick(model),
      system: fixed(`Eres un tutor de ${subject}. Responde en español, en texto plano y en máximo 4 frases. `
        + (hint ? 'Da una sola pista que acerque al estudiante; no des la solución completa.' : task)),
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (!response.ok) return fail('El tutor no está disponible ahora.', 502);
  const data = await response.json() as { content: { type: string; text?: string }[]; model: string; usage?: Parameters<typeof logUse>[2] };
  if (data.usage) logUse('explain', data.model, data.usage);
  return Response.json({ text: data.content.filter(b => b.type === 'text').map(b => b.text).join('') });
}
