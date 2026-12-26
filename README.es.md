# Laboratorio lógico

[English](README.md) · **Español**

Simulador de circuitos digitales y analógicos en el navegador, con retos, chips reutilizables y un tutor con IA.

**[Probar la demo](https://circuitsimulator-gamma.vercel.app/)**

![Un sumador de 4 bits construido por la IA, con sus 7 pruebas correctas](docs/adder.webp)

## Qué puedes hacer

- **Describir un circuito en palabras** ("un sumador de 4 bits") y ver cómo la IA coloca cada compuerta y cada cable, con su explicación.
- Ver tu circuito escrito en **Verilog**, actualizado en vivo, con una explicación línea por línea de la IA. Y al revés: pegar Verilog y verlo dibujarse en el tablero.
- Armar circuitos con interruptores, LEDs y compuertas AND, OR, NOT, NAND, NOR y XOR.
- Agregar un **reloj**, flip-flops D y un registro de 4 bits, y ver en un **diagrama de tiempo** cómo cambia cada señal, corriendo solo o un flanco a la vez.
- Ver la señal fluir por los cables y la tabla de verdad en vivo (hasta 4 entradas).
- Guardar un circuito como **chip** y usarlo dentro de otros, por ejemplo para construir un sumador de 4 bits.
- Abrir una compuerta NOT o NAND con **«Ver por dentro»** y ver qué transistores conducen y el voltaje en cada punto.
- Cambiar al **modo analógico**: fuentes, resistencias, capacitores, LEDs, interruptores, medidores y MOSFET, con la corriente en movimiento, gráficas de voltaje y corriente, y avisos cuando una pieza se quemaría.
- Resolver **14 retos** con verificación automática: 11 digitales, desde un NOT con una NAND hasta un sumador completo, y 3 analógicos, como elegir la resistencia de un LED.
- Pedir una pista o una explicación al tutor con IA.
- Compartir un circuito con un enlace.

| Carga de un capacitor | Una NAND por dentro |
|---|---|
| ![Circuito RC con su voltaje y su corriente en el tiempo](docs/analog.webp) | ![Los cuatro transistores de una NAND](docs/inside-nand.webp) |

## Tecnologías

React, TypeScript, Vite, React Flow, Vitest, funciones de Vercel y la API de Claude (Sonnet 5.6 para construir circuitos y Haiku 5.5 para el tutor y las explicaciones de Verilog).

## Cómo funciona

**Motor de simulación** (`src/engine.ts`). Es lógica pura, separada de la interfaz. Propaga las señales en pasadas sucesivas hasta que ningún valor cambia. Si no se estabiliza tras un límite de pasadas, avisa que el circuito oscila. Conserva los valores anteriores, por lo que puede simular circuitos con memoria.

**Reloj y flip-flops.** Un flip-flop D guarda su entrada cuando el reloj sube. El motor primero deja que la lógica se asiente; luego todos los flip-flops que vieron la subida leen su entrada a la vez, como en un circuito real. Por eso funcionan los contadores y los registros de desplazamiento.

**Diagrama de tiempo** (`src/waves.ts` y `src/WavesPanel.tsx`). Cada casilla es medio ciclo del reloj. Sin reloj, cada cambio de un interruptor avanza una casilla, así que también sirve para estudiar un latch.

**Modo analógico** (`src/analog.ts`). El motor usa análisis nodal modificado: plantea una ecuación por cada nodo y las resuelve todas juntas.

- Los LEDs y los MOSFET no son lineales, así que se aproximan por rectas y se repite el cálculo hasta que nada cambia (método de Newton). Los MOSFET usan el modelo de nivel 1, con un umbral de 1 V.
- Los capacitores avanzan en pasos de tiempo cortos (Euler implícito). La simulación descansa cuando ya nada cambia.
- Las pruebas lo comparan con soluciones exactas: divisor de voltaje, carga y descarga RC, corriente de un LED y tablas de verdad CMOS. Durante el desarrollo se comparó también con ngspice en 310 circuitos al azar: 309 coincidieron con menos de 1 mV de diferencia y el otro difirió en 2 mV.
- `src/useAnalog.ts` lo hace correr con el reloj real, `src/Scope.tsx` dibuja las gráficas y `src/Inside.tsx`, las compuertas por dentro. El tutor recibe los números ya calculados: explica, no calcula.

**Chips.** Cada chip guarda su propio circuito. Antes de simular, `flatten()` reemplaza los chips por sus compuertas internas de forma recursiva, así el motor no necesita un caso especial para chips anidados.

**Retos** (`src/challenges.ts`). Cada reto define una función con la respuesta esperada. El circuito se prueba con todas las combinaciones de entrada y se compara fila por fila. Los retos con reloj se comprueban con una secuencia de momentos, porque su salida depende de lo que pasó antes.

**Tutor con IA** (`api/explain.ts`). La clave de API vive solo en el servidor. El servidor valida el circuito y construye el mensaje él mismo, en lugar de aceptar texto libre del navegador.

**Construir con IA** (`api/build.ts`). El navegador envía solo la descripción. El servidor pide a Claude una lista de pasos con un esquema JSON fijo, valida cada paso y lo reenvía en cuanto llega, así la construcción empieza antes de que termine la respuesta.

- `src/build.ts` tiene la lógica pura: validación, lectura del JSON mientras llega y distribución automática. La IA decide qué piezas usar y cómo conectarlas; las posiciones las calcula el código, ordenando el circuito por columnas y reservando carriles para los cables largos.
- `src/useBuilder.ts` reproduce los pasos (pausa, velocidad, avanzar y retroceder) y `src/Builder.tsx` los dibuja.
- Al terminar, el simulador corre los casos de prueba que propuso la IA y muestra cuáles pasan. Un circuito que falla se ve como fallido. Si hay flip-flops, cada caso es una subida del reloj y se compara la secuencia de estados.

Un circuito construido con IA admite hasta 40 piezas, contando entradas y LEDs.

**Límites de uso** (`api/_shared.ts`). Cada visitante tiene un máximo por día y otro cada 10 minutos. El conteo diario vive en la caché de Vercel, que comparten todas las instancias. Solo guarda un número y su hora de vencimiento, bajo un hash de la IP; nunca el texto del usuario.

| Función | Cada 10 minutos | Cada 24 horas | Variable para cambiar el diario |
|---|---|---|---|
| Construir con IA | 8 | 20 | `LIMIT_BUILD` |
| Explicar Verilog | 15 | 30 | `LIMIT_VERILOG` |
| Tutor | 15 | 40 | `LIMIT_EXPLAIN` |

**Caché de instrucciones** (`fixed()` en `api/_shared.ts`). Las instrucciones fijas de Construir con IA y de Explicar Verilog se guardan 5 minutos en la API de Claude. Releerlas cuesta 0.05 (Sonnet) o 0.1 (Haiku) veces el precio normal de entrada; guardarlas, 1.25 veces. El tutor no llega al mínimo de 512 tokens, así que no usa caché. Cada petición deja su consumo en los registros de Vercel, en una línea `uso`: `entrada` (a precio normal), `guardado`, `leido` y `salida`.

**Verilog** (`src/verilog.ts`). `toVerilog()` escribe el circuito y `fromVerilog()` lo lee. Ambos son código propio y determinista, sin IA, y las pruebas comparan la tabla de verdad antes y después de ir y volver. Cada línea guarda qué piezas describe, por eso el panel puede señalarlas en el tablero. Para explicar el código (`api/verilog.ts`), el navegador envía el circuito y el servidor genera el Verilog por su cuenta.

Lo que puede dibujar:

- Módulos con puertos `input` y `output`, en estilo moderno o antiguo, y `wire`.
- Buses de hasta 16 bits (`[3:0]`), bits y rangos sueltos, y concatenación con `{ }`.
- `assign` con `~ ! & && | || ^ ~^ ?:`, reducciones como `&a`, paréntesis y constantes como `1'b0`.
- Compuertas `and or not nand nor xor xnor buf` y módulos dentro de módulos, que se vuelven chips.
- Realimentación con compuertas, como en un latch SR.
- Sumas con `+`, que guardan el acarreo si hay espacio.
- `reg` y bloques `always @(posedge clk)` o `negedge`, con `<=`, `if`/`else` y `begin`/`end`. Cada bit guardado es un flip-flop D que empieza en 0.

No admite `initial`, `case`, reinicio asíncrono, parámetros, restas ni comparaciones. Si aparece algo así, indica la línea y el motivo. Cada módulo admite hasta 40 piezas.

## Ejecutarlo en tu computadora

```bash
npm install
npm run dev       # simulador, sin las funciones de IA
npm test          # pruebas
```

Para usar las funciones de IA, crea un archivo `.env.local` con `ANTHROPIC_API_KEY=tu_clave` y ejecuta `npx vercel dev`. No subas ese archivo al repositorio.

## Limitaciones y próximos pasos

- Los chips y el avance de los retos se guardan solo en el navegador.
- Los límites por visitante frenan el abuso casual, pero no son exactos: Vercel puede vaciar su caché y quien cambie de red empieza de cero. El tope real es el límite de gasto en la consola de Claude.
- El modo analógico todavía no tiene bobinas, corriente alterna ni transistores bipolares, y «Construir con IA» solo arma circuitos digitales. Los transistores cambian al instante porque el modelo no incluye su capacitancia.
- Todos los relojes de un tablero laten juntos y a la misma frecuencia.
- Las pruebas de un circuito construido con IA las propone la misma IA: ayudan a detectar errores, no garantizan que el diseño sea correcto.
- Ideas siguientes: máquinas de estados con `case` y correr los circuitos en un ESP32 con botones y LEDs reales.
