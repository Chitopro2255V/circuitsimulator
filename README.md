# Laboratorio lógico

Simulador de circuitos lógicos en el navegador, con retos, chips reutilizables y un tutor con IA.

**[Probar la demo]([https://TU-PROYECTO.vercel.app](https://circuitsimulator-gamma.vercel.app/))**

![Demostración]([docs/demo.gif](https://circuitsimulator-gamma.vercel.app/#JTdCJTIybm9kZXMlMjIlM0ElNUIlN0IlMjJpZCUyMiUzQSUyMnMxJTIyJTJDJTIydHlwZSUyMiUzQSUyMnN3aXRjaCUyMiUyQyUyMnBvc2l0aW9uJTIyJTNBJTdCJTIyeCUyMiUzQTAlMkMlMjJ5JTIyJTNBMCU3RCUyQyUyMmRhdGElMjIlM0ElN0IlN0QlN0QlMkMlN0IlMjJpZCUyMiUzQSUyMnMyJTIyJTJDJTIydHlwZSUyMiUzQSUyMnN3aXRjaCUyMiUyQyUyMnBvc2l0aW9uJTIyJTNBJTdCJTIyeCUyMiUzQTAlMkMlMjJ5JTIyJTNBMTMwJTdEJTJDJTIyZGF0YSUyMiUzQSU3QiU3RCU3RCUyQyU3QiUyMmlkJTIyJTNBJTIyZyUyMiUyQyUyMnR5cGUlMjIlM0ElMjJhbmQlMjIlMkMlMjJwb3NpdGlvbiUyMiUzQSU3QiUyMnglMjIlM0EyMjAlMkMlMjJ5JTIyJTNBNjUlN0QlMkMlMjJkYXRhJTIyJTNBJTdCJTdEJTdEJTJDJTdCJTIyaWQlMjIlM0ElMjJsJTIyJTJDJTIydHlwZSUyMiUzQSUyMmxlZCUyMiUyQyUyMnBvc2l0aW9uJTIyJTNBJTdCJTIyeCUyMiUzQTQ0MCUyQyUyMnklMjIlM0E2OCU3RCUyQyUyMmRhdGElMjIlM0ElN0IlN0QlN0QlNUQlMkMlMjJlZGdlcyUyMiUzQSU1QiU3QiUyMmlkJTIyJTNBJTIyczEtZy1hJTIyJTJDJTIyc291cmNlJTIyJTNBJTIyczElMjIlMkMlMjJ0YXJnZXQlMjIlM0ElMjJnJTIyJTJDJTIydGFyZ2V0SGFuZGxlJTIyJTNBJTIyYSUyMiU3RCUyQyU3QiUyMmlkJTIyJTNBJTIyczItZy1iJTIyJTJDJTIyc291cmNlJTIyJTNBJTIyczIlMjIlMkMlMjJ0YXJnZXQlMjIlM0ElMjJnJTIyJTJDJTIydGFyZ2V0SGFuZGxlJTIyJTNBJTIyYiUyMiU3RCUyQyU3QiUyMmlkJTIyJTNBJTIyZy1sLWElMjIlMkMlMjJzb3VyY2UlMjIlM0ElMjJnJTIyJTJDJTIydGFyZ2V0JTIyJTNBJTIybCUyMiUyQyUyMnRhcmdldEhhbmRsZSUyMiUzQSUyMmElMjIlN0QlNUQlN0Q=))

## Qué puedes hacer

- Armar circuitos con interruptores, LEDs y compuertas AND, OR, NOT, NAND, NOR y XOR.
- Ver la señal fluir por los cables y la tabla de verdad en vivo (hasta 4 entradas).
- Guardar un circuito como **chip** y usarlo dentro de otros, por ejemplo para construir un sumador de 4 bits.
- Resolver **9 retos** con verificación automática, desde un NOT con una NAND hasta un sumador completo.
- Pedir una pista o una explicación al tutor con IA.
- Compartir un circuito con un enlace.

## Tecnologías

React, TypeScript, Vite, React Flow, Vitest, funciones de Vercel y la API de Claude (Haiku 5.5).

## Cómo funciona

**Motor de simulación** (`src/engine.ts`). Es lógica pura, separada de la interfaz. Propaga las señales en pasadas sucesivas hasta que ningún valor cambia. Si no se estabiliza tras un límite de pasadas, avisa que el circuito oscila. Conserva los valores anteriores, por lo que puede simular circuitos con memoria.

**Chips.** Cada chip guarda su propio circuito. Antes de simular, `flatten()` reemplaza los chips por sus compuertas internas de forma recursiva, así el motor no necesita un caso especial para chips anidados.

**Retos** (`src/challenges.ts`). Cada reto define una función con la respuesta esperada. El circuito se prueba con todas las combinaciones de entrada y se compara fila por fila.

**Tutor con IA** (`api/explain.ts`). La clave de API vive solo en el servidor. El servidor valida el circuito y construye el mensaje él mismo, en lugar de aceptar texto libre del navegador.

## Ejecutarlo en tu computadora

```bash
npm install
npm run dev       # simulador, sin el tutor
npm test          # pruebas
```

Para usar el tutor, crea un archivo `.env.local` con `ANTHROPIC_API_KEY=tu_clave` y ejecuta `npx vercel dev`. No subas ese archivo al repositorio.

## Limitaciones y próximos pasos

- Los chips y el avance de los retos se guardan solo en el navegador.
- El tutor todavía no limita las peticiones por usuario.
- Idea siguiente: correr los circuitos en un ESP32 con botones y LEDs reales.
