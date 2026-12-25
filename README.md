# Laboratorio lógico · Logic Lab

**Describe a digital circuit in plain words, watch AI build it gate by gate, then simulate it and read it as Verilog.**

[![Live demo](https://img.shields.io/badge/live%20demo-open-8098ff)](https://circuitsimulator-gamma.vercel.app/)
![TypeScript](https://img.shields.io/badge/TypeScript-19213a?logo=typescript)
![React](https://img.shields.io/badge/React-19213a?logo=react)
![Vite](https://img.shields.io/badge/Vite-19213a?logo=vite)
![Tested with Vitest](https://img.shields.io/badge/tested%20with-Vitest-19213a?logo=vitest)

**[Open the live demo](https://circuitsimulator-gamma.vercel.app/)** (runs in the browser, no sign-up) · [Leer en español](README.es.md)

<!-- DEMO VIDEO: record the 4-bit adder being built, save it as docs/demo.gif, and replace the image line below with:
![AI building a 4-bit adder, gate by gate](docs/demo.gif)
-->
![A 4-bit adder built by AI from the prompt "Un sumador de 4 bits", with all 7 of its tests passing](docs/adder.webp)

The interface is in Spanish: it is made for people learning digital logic in that language.

## What it does

- **Build with AI.** Type "a 4-bit adder" or "a 2-bit counter". The AI places each part and wire, explains why it is there, and the simulator then tests the result.
- **Circuit to Verilog, live.** The code updates with every change on the board. Point at a line to highlight its gate, or ask for a line-by-line explanation.
- **Verilog to circuit.** Paste a module and watch it being drawn, including buses, submodules, `+` and `always @(posedge clk)`.
- **Clocked logic.** Clock, D flip-flop and 4-bit register, with a timing diagram you can run, pause or advance one clock edge at a time.
- **Learn by doing.** 11 auto-graded challenges, from a NOT made of one NAND to a full adder, plus an AI tutor that gives hints instead of solutions.
- **The essentials.** Live truth table, reusable chips you can nest, and circuits you can share with a link.

| Timing diagram of a 2-bit counter | The same counter as Verilog |
|---|---|
| ![Clock, Q0 and Q1 drawn as waveforms under the circuit](docs/timing-diagram.webp) | ![Generated Verilog with one flip-flop highlighted in both the code and the board](docs/verilog.webp) |

## How it works

```mermaid
flowchart LR
  P[Prompt] --> S[Serverless function]
  S <--> C[Claude API]
  S -->|validated steps, streamed| B[Board]
  B <--> E[Simulation engine]
  B <--> V[Verilog writer and reader]
  E --> T[Truth table, waveforms, tests]
```

- **Simulation engine** ([`src/engine.ts`](src/engine.ts)). Pure TypeScript with no UI code. It propagates signals until they settle and reports circuits that oscillate. On a rising edge, all flip-flops sample their inputs together, so counters and shift registers behave as they do in hardware.
- **AI builder** ([`api/build.ts`](api/build.ts), [`src/build.ts`](src/build.ts)). The model only chooses parts and connections, in a fixed JSON schema. The server validates each step and streams it as it arrives. Placement and wire routing are computed by the app.
- **Verilog** ([`src/verilog.ts`](src/verilog.ts)). A hand-written generator, parser and elaborator. No AI is involved, so the same circuit always gives the same code.

### How AI output is checked

1. The server rejects unknown parts, duplicate names and missing connections.
2. The simulator runs the test cases and shows every pass or failure. Combinational circuits are checked input by input; clocked ones, by their sequence of states.
3. The AI proposes those test cases, so they catch mistakes but do not prove a design correct.

The simulator and the Verilog tools were also compared with [Icarus Verilog](https://github.com/steveicarus/iverilog) during development: 150 random clocked circuits and 9 hand-written programs gave the same outputs. Those comparison scripts are not part of this repository.

### Models and cost control

| Feature | Model | Limit per visitor, 24 hours | Variable |
|---|---|---|---|
| Build a circuit | Claude Sonnet 5.6 | 20 | `LIMIT_BUILD` |
| Explain Verilog | Claude Haiku 5.5 | 30 | `LIMIT_VERILOG` |
| Tutor | Claude Haiku 5.5 | 40 | `LIMIT_EXPLAIN` |

A second limit stops bursts within 10 minutes. The API key stays on the server, and the daily count stores no user text. These limits stop casual abuse; a spending cap on the API account is the real safeguard.

## Run it locally

You need Node.js.

```bash
git clone https://github.com/Chitopro2255V/circuitsimulator.git
cd circuitsimulator
npm install
npm run dev     # simulator, without the AI features
npm test        # test suite
npm run build   # type-check and production build
```

For the AI features, create `.env.local` (never commit it) and run `npx vercel dev`:

```bash
ANTHROPIC_API_KEY=your_key_here
# Optional: daily limits per visitor
LIMIT_BUILD=20
LIMIT_VERILOG=30
LIMIT_EXPLAIN=40
```

**Stack:** React, TypeScript, Vite, React Flow, Vitest, Vercel Functions and the Claude API.

## Current limits

- An AI-built circuit or a Verilog module can have up to 40 parts.
- The Verilog reader does not accept `case`, asynchronous reset, subtraction or comparisons. It names the line and the reason.
- All clocks on a board run together at the same frequency.

## Ideas for what comes next

- State machines with `case` in Verilog.
- Running circuits on an ESP32 with real buttons and LEDs.
- Exporting a design to [Tiny Tapeout](https://tinytapeout.com/), to have it made as a real chip.
- An analog mode with resistors, capacitors and sources.

## Author

Made by [@Chitopro2255V](https://github.com/Chitopro2255V).
