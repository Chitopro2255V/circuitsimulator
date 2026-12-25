# Laboratorio lógico

Simulador de circuitos lógicos en el navegador, con retos, chips reutilizables y un tutor con IA.

**[Probar la demo](https://circuitsimulator-gamma.vercel.app/)**

## Qué puedes hacer

- **Describir un circuito en palabras** ("un sumador de 4 bits") y ver cómo la IA coloca cada compuerta y cada cable, con su explicación.
- Ver tu circuito escrito en **Verilog**, actualizado en vivo, con una explicación línea por línea de la IA. Y al revés: pegar Verilog y verlo dibujarse en el tablero.
- Armar circuitos con interruptores, LEDs y compuertas AND, OR, NOT, NAND, NOR y XOR.
- Ver la señal fluir por los cables y la tabla de verdad en vivo (hasta 4 entradas).
- Guardar un circuito como **chip** y usarlo dentro de otros, por ejemplo para construir un sumador de 4 bits.
- Resolver **9 retos** con verificación automática, desde un NOT con una NAND hasta un sumador completo.
- Pedir una pista o una explicación al tutor con IA.
- Compartir un circuito con un enlace.

## Tecnologías

React, TypeScript, Vite, React Flow, Vitest, funciones de Vercel y la API de Claude (Sonnet 5.6 para construir circuitos y Haiku 5.5 para el tutor y las explicaciones de Verilog).

## Cómo funciona

**Motor de simulación** (`src/engine.ts`). Es lógica pura, separada de la interfaz. Propaga las señales en pasadas sucesivas hasta que ningún valor cambia. Si no se estabiliza tras un límite de pasadas, avisa que el circuito oscila. Conserva los valores anteriores, por lo que puede simular circuitos con memoria.

**Chips.** Cada chip guarda su propio circuito. Antes de simular, `flatten()` reemplaza los chips por sus compuertas internas de forma recursiva, así el motor no necesita un caso especial para chips anidados.

**Retos** (`src/challenges.ts`). Cada reto define una función con la respuesta esperada. El circuito se prueba con todas las combinaciones de entrada y se compara fila por fila.

**Tutor con IA** (`api/explain.ts`). La clave de API vive solo en el servidor. El servidor valida el circuito y construye el mensaje él mismo, en lugar de aceptar texto libre del navegador.

**Construir con IA** (`api/build.ts`). El navegador envía solo la descripción. El servidor pide a Claude una lista de pasos con un esquema JSON fijo, valida cada paso y lo reenvía en cuanto llega, así la construcción empieza antes de que termine la respuesta.

- `src/build.ts` tiene la lógica pura: validación, lectura del JSON mientras llega y distribución automática. La IA decide qué piezas usar y cómo conectarlas; las posiciones las calcula el código, ordenando el circuito por columnas y reservando carriles para los cables largos.
- `src/useBuilder.ts` reproduce los pasos (pausa, velocidad, avanzar y retroceder) y `src/Builder.tsx` los dibuja.
- Al terminar, el simulador corre los casos de prueba que propuso la IA y muestra cuáles pasan. Un circuito que falla se ve como fallido.

Un circuito construido con IA admite hasta 40 piezas, contando interruptores y LEDs.

**Verilog** (`src/verilog.ts`). `toVerilog()` escribe el circuito y `fromVerilog()` lo lee. Ambos son código propio y determinista, sin IA, y las pruebas comparan la tabla de verdad antes y después de ir y volver. Cada línea guarda qué piezas describe, por eso el panel puede señalarlas en el tablero. Para explicar el código (`api/verilog.ts`), el navegador envía el circuito y el servidor genera el Verilog por su cuenta.

Lo que puede dibujar:

- Módulos con puertos `input` y `output`, en estilo moderno o antiguo, y `wire`.
- Buses de hasta 16 bits (`[3:0]`), bits y rangos sueltos, y concatenación con `{ }`.
- `assign` con `~ ! & && | || ^ ~^ ?:`, reducciones como `&a`, paréntesis y constantes como `1'b0`.
- Compuertas `and or not nand nor xor xnor buf` y módulos dentro de módulos, que se vuelven chips.
- Realimentación con compuertas, como en un latch SR.

No admite `always`, `initial`, `reg`, parámetros, aritmética ni comparaciones. Si aparece algo así, indica la línea y el motivo. Cada módulo admite hasta 40 piezas.

## Ejecutarlo en tu computadora

```bash
npm install
npm run dev       # simulador, sin las funciones de IA
npm test          # pruebas
```

Para usar las funciones de IA, crea un archivo `.env.local` con `ANTHROPIC_API_KEY=tu_clave` y ejecuta `npx vercel dev`. No subas ese archivo al repositorio.

## Limitaciones y próximos pasos

- Los chips y el avance de los retos se guardan solo en el navegador.
- El tutor todavía no limita las peticiones por usuario. La construcción con IA permite 8 circuitos cada 10 minutos por visitante y las explicaciones de Verilog 15, pero el conteo vive en la memoria de cada instancia: conviene fijar también un límite de gasto en la consola de Claude.
- Las pruebas de un circuito construido con IA las propone la misma IA: ayudan a detectar errores, no garantizan que el diseño sea correcto.
- Ideas siguientes: Verilog con reloj (`always @(posedge clk)`) y correr los circuitos en un ESP32 con botones y LEDs reales.
