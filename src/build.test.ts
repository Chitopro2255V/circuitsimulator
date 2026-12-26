import { beforeEach, describe, expect, it, vi } from 'vitest';
import { framesOf, layout, PART, readBits, runTests, stepReader, validCircuit, validStep, wiresOf, type BuildEvent, type PartKind, type Step } from './build';

const step = (id: string, kind: PartKind, a = '', b = ''): Step => ({ id, kind, a, b, stage: '', why: '' });
const adder = [
  ...[0, 1, 2, 3].flatMap(i => [step(`A${i}`, 'switch'), step(`B${i}`, 'switch')]),
  step('x0', 'xor', 'A0', 'B0'), step('c0', 'and', 'A0', 'B0'),
  ...[1, 2, 3].flatMap(i => [step(`x${i}`, 'xor', `A${i}`, `B${i}`), step(`s${i}`, 'xor', `x${i}`, `c${i - 1}`),
    step(`g${i}`, 'and', `A${i}`, `B${i}`), step(`p${i}`, 'and', `x${i}`, `c${i - 1}`), step(`c${i}`, 'or', `g${i}`, `p${i}`)]),
  step('S0', 'led', 'x0'), step('S1', 'led', 's1'), step('S2', 'led', 's2'), step('S3', 'led', 's3'), step('Cout', 'led', 'c3'),
];
const latch = [step('S', 'switch'), step('R', 'switch'), step('q', 'nor', 'R', 'n'), step('n', 'nor', 'S', 'q'), step('Q', 'led', 'q')];
const bits = (n: number, size: number) => Array.from({ length: size }, (_, i) => (n >> i) & 1).join('');

describe('circuitos de la IA', () => {
  it('prueba un sumador de 4 bits con todas las sumas', () => {
    const tests = Array.from({ length: 256 }, (_, n) => {
      const a = n & 15, b = n >> 4;
      return { in: [0, 1, 2, 3].map(i => `${(a >> i) & 1}${(b >> i) & 1}`).join(''), out: bits(a + b, 5) };
    });
    expect(validCircuit(adder)).toBe(true);
    expect(runTests(adder, tests).every(t => t.ok)).toBe(true);
    expect(runTests(adder, [{ in: '10000000', out: '00000' }])[0]).toMatchObject({ ok: false, got: '10000' });
  });

  it('un latch conserva su estado entre pruebas', () => {
    const tests = [['01', '0'], ['00', '0'], ['10', '1'], ['00', '1']].map(([i, out]) => ({ in: i, out }));
    expect(runTests(latch, tests).map(t => t.ok)).toEqual([true, true, true, true]);
  });

  it('rechaza pasos y circuitos inválidos', () => {
    expect(validStep(step('A', 'switch'), [step('A', 'switch')])).toBe(false);
    expect(validStep(step('g', 'and', 'A'), [])).toBe(false);
    expect(validStep(step('a/b', 'switch'), [])).toBe(false);
    expect(validStep(step('c', 'chip' as PartKind), [])).toBe(false);
    expect(validCircuit([step('A', 'switch'), step('Q', 'led', 'nada')])).toBe(false);
    expect(validCircuit([step('A', 'switch'), step('Q', 'led', 'A'), step('P', 'led', 'Q')])).toBe(false);
  });

  it('distribuye las piezas sin encimarlas y conserva el orden de entradas y salidas', () => {
    for (const steps of [adder, latch]) for (let n = 1; n <= steps.length; n++) {
      const { at, lanes } = layout(steps.slice(0, n));
      const parts = steps.slice(0, n).map(s => at[s.id]);
      for (const [i, p] of parts.entries()) for (const q of parts.slice(i + 1))
        expect(p.x !== q.x || Math.abs(p.y - q.y) >= PART.h).toBe(true);
      expect(Object.values(lanes).flat().every(l => at[l])).toBe(true);
      for (const kind of ['switch', 'led']) {
        const ys = steps.slice(0, n).filter(s => s.kind === kind).map(s => at[s.id].y);
        expect(ys).toEqual([...ys].sort((a, b) => a - b));
      }
    }
  });

  // Contador de 2 bits: q0 cambia siempre y q1 cuando q0 vale 1.
  const counter = [step('CLK', 'clock'), step('q0', 'dff', 'n0', 'CLK'), step('q1', 'dff', 'x1', 'CLK'), step('n0', 'not', 'q0'), step('x1', 'xor', 'q1', 'q0'),
    step('Q0', 'led', 'q0'), step('Q1', 'led', 'q1')];

  it('comprueba un circuito con reloj por su secuencia de estados', () => {
    expect(validCircuit(counter)).toBe(true);
    expect(validCircuit([step('D', 'switch'), step('q', 'dff', 'D', 'D'), step('Q', 'led', 'q')])).toBe(false); // sin reloj
    const states = ['10', '01', '11', '00', '10'].map(out => ({ in: '1', out })); // 1, 2, 3, 0, 1
    expect(runTests(counter, states).every(t => t.ok)).toBe(true);
    expect(runTests(counter, [{ in: '1', out: '10' }, { in: '1', out: '11' }]).map(t => t.ok)).toEqual([true, false]);
    // También se entiende un caso por nivel: subir y bajar el reloj por separado.
    expect(runTests(counter, [{ in: '1', out: '10' }, { in: '0', out: '10' }, { in: '1', out: '01' }]).every(t => t.ok)).toBe(true);
    expect(framesOf(counter, '1')).toEqual(['0', '1']);
    expect(framesOf(adder, '11111111')).toHaveLength(1);
  });

  it('muestra los bits agrupados por número', () => {
    expect(readBits(['A0', 'B0', 'A1', 'B1', 'Cin'], '10011')).toBe('A=01 B=10 Cin=1');
    expect(readBits(['S', 'Q1'], '01')).toBe('S=0 Q1=1');
  });

  it('conecta un cable solo cuando existen sus dos extremos', () => {
    expect(wiresOf(latch.slice(0, 3)).map(w => w.source)).toEqual(['R']);
    expect(wiresOf(latch)).toHaveLength(5);
  });
});

const reply = { problem: '', title: 'Llaves "raras" } y [', summary: 'Prueba \\', steps: latch.map(s => ({ ...s, why: 'Usa "{" y \\ sin romperse' })), tests: [{ in: '01', out: '0' }, { in: '1', out: '0' }] };

it('lee los pasos aunque la respuesta llegue cortada en cualquier punto', () => {
  const json = JSON.stringify(reply);
  for (const size of [1, 7, json.length]) {
    const reader = stepReader(), steps: Step[] = [];
    let title;
    for (let i = 0; i < json.length; i += size) {
      const r = reader.push(json.slice(i, i + size));
      title ??= r.head?.title;
      steps.push(...r.steps);
    }
    expect([title, steps]).toEqual([reply.title, reply.steps]);
  }
});

describe('POST /api/build', () => {
  const sse = (json: string, stop_reason = 'end_turn') => {
    const events = [
      { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      ...(json.match(/[^]{1,40}/g) ?? []).map(text => ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } })),
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 9 } },
      { type: 'message_stop' },
    ];
    return new Response(events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
  };
  const call = async (body: unknown, response?: Response) => {
    const { POST } = await import('../api/build');
    const fake = vi.fn(async (..._: unknown[]) => response!);
    vi.stubGlobal('fetch', fake);
    const r = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }));
    const lines = (await r.text()).trim().split('\n').map(l => JSON.parse(l));
    return { status: r.status, lines: lines as BuildEvent[], fake };
  };
  beforeEach(() => { vi.resetModules(); vi.stubEnv('ANTHROPIC_API_KEY', 'clave-secreta'); vi.spyOn(console, 'error').mockImplementation(() => {}); });

  it('envía el plan, cada paso y solo las pruebas bien formadas', async () => {
    const { lines, fake } = await call({ prompt: 'un latch SR' }, sse(JSON.stringify(reply)));
    expect(lines.map(l => l.type)).toEqual(['plan', ...latch.map(() => 'step'), 'done']);
    expect(lines.at(-1)).toEqual({ type: 'done', tests: [{ in: '01', out: '0' }] });
    expect(JSON.stringify(lines)).not.toContain('clave-secreta');
    expect(String((fake.mock.calls[0][1] as RequestInit).body)).toContain('un latch SR');
  });

  it('manda idénticas las instrucciones que se guardan en caché, y al final lo que cambia', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const sent = [];
    for (const prompt of ['un latch SR', 'un sumador']) {
      const { fake } = await call({ prompt }, sse(JSON.stringify(reply)));
      sent.push(JSON.parse(String((fake.mock.calls[0][1] as RequestInit).body)));
    }
    const [a, b] = sent;
    expect(a.system).toHaveLength(1);
    expect(a.system[0].cache_control).toEqual({ type: 'ephemeral' });
    expect({ ...a, messages: 0 }).toEqual({ ...b, messages: 0 });
    expect(a.messages).toEqual([{ role: 'user', content: 'un latch SR' }]);
    expect(log.mock.calls.filter(c => c[0] === 'uso').map(c => JSON.parse(c[1]))).toEqual(Array(2).fill({ task: 'build', model: 'x', entrada: 1, guardado: 0, leido: 0, salida: 9 }));
    log.mockRestore();
  });

  it('no gasta llamadas en peticiones inválidas', async () => {
    for (const prompt of [undefined, '', 'x'.repeat(301), { a: 1 }]) {
      const { status, fake } = await call({ prompt });
      expect([status, fake.mock.calls.length]).toEqual([400, 0]);
    }
  });

  it('explica por qué no pudo construir el circuito', async () => {
    const empty = { problem: 'No cabe; prueba con 4 bits.', title: '', summary: '', steps: [], tests: [] };
    expect((await call({ prompt: 'una CPU' }, sse(JSON.stringify(empty)))).lines).toEqual([{ type: 'error', error: empty.problem }]);
    for (const r of [sse('{"problem":"","ti', 'max_tokens'), sse('', 'refusal'), sse(JSON.stringify({ ...reply, steps: latch.slice(0, 3) })),
      Response.json({ type: 'error', error: { type: 'authentication_error', message: 'no' } }, { status: 401 })])
      expect((await call({ prompt: 'un latch' }, r)).lines.at(-1)?.type).toBe('error');
  });

  it('frena a quien construye demasiado seguido', async () => {
    const codes = [];
    for (let i = 0; i < 9; i++) codes.push((await call({ prompt: 'un latch' }, sse(JSON.stringify(reply)))).status);
    expect(codes).toEqual([...Array(8).fill(200), 429]);
  });

  it('limita los circuitos por visitante y por día, sin guardar lo que escribió', async () => {
    const store = new Map<string, unknown>(), ttl: number[] = [];
    vi.doMock('@vercel/functions', async original => ({ ...await original<object>(), getCache: (o: { namespace: string }) => ({
      get: async (k: string) => store.get(o.namespace + k) ?? null,
      set: async (k: string, v: unknown, x: { ttl: number }) => { store.set(o.namespace + k, v); ttl.push(x.ttl); } }) }));
    vi.stubEnv('LIMIT_BUILD', '2');
    const from = async (ip: string) => {
      const { POST } = await import('../api/build');
      const fake = vi.fn(async (..._: unknown[]) => sse(JSON.stringify(reply)));
      vi.stubGlobal('fetch', fake);
      const r = await POST(new Request('http://x', { method: 'POST', headers: { 'x-forwarded-for': ip }, body: JSON.stringify({ prompt: 'mi latch secreto' }) }));
      const text = await r.text();
      return [r.status, fake.mock.calls.length, text] as const;
    };
    const seen = [];
    for (let i = 0; i < 3; i++) { vi.resetModules(); seen.push(await from('1.1.1.1')); } // cada vez es otra instancia: el conteo es compartido
    expect(seen.map(s => s.slice(0, 2))).toEqual([[200, 1], [200, 1], [429, 0]]);
    expect(JSON.parse(seen[2][2]).error).toMatch(/máximo de 2 construcciones con IA por día.*24 horas/);
    expect((await from('2.2.2.2'))[0]).toBe(200);
    expect(JSON.stringify([...store])).not.toMatch(/secreto/);
    expect(Math.max(...ttl)).toBeLessThanOrEqual(86400);

    vi.resetModules(); // varias a la vez: cada una cuenta
    const burst = await Promise.all([1, 2, 3, 4].map(() => from('3.3.3.3')));
    expect(burst.map(r => r[0]).sort()).toEqual([200, 200, 429, 429]);

    vi.setSystemTime(Date.now() + 25 * 3600_000); // al día siguiente vuelve a empezar
    vi.resetModules();
    expect((await from('1.1.1.1'))[0]).toBe(200);
    vi.useRealTimers();
    vi.doUnmock('@vercel/functions');
  });
});
