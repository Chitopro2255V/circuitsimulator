// Qué modelo usa cada función de IA. Para cambiarlo, edita esta tabla o define la variable
// de entorno en Vercel (MODEL_BUILD, MODEL_EXPLAIN o MODEL_VERILOG), que tiene prioridad.
const MODELS = {
  build: 'claude-haiku-5-5',    // describe un circuito y lo diseña
  explain: 'claude-haiku-5-5',  // tutor: explicación o pista
  verilog: 'claude-haiku-5-5',  // explicación línea por línea
};

export const modelFor = (task: keyof typeof MODELS) => process.env[`MODEL_${task.toUpperCase()}`] || MODELS[task];

/** Estas tareas son cortas y no necesitan que el modelo piense antes. Solo Haiku permite apagarlo; los demás rechazan la opción. */
export const quick = (model: string) => (model.includes('haiku') ? { thinking: { type: 'disabled' as const } } : {});
