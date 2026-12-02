// Llamado a Anthropic con fetch (Node 18+), sin librerías: igual que api/asistente.js.
// Uso: ANTHROPIC_API_KEY=sk-ant-... node "cómo conectarse a Anthropic/ejemplo-node.js"
const key = process.env.ANTHROPIC_API_KEY;
const model = process.env.ASSISTANT_MODEL || "claude-sonnet-5-5";
if (!key) {
  console.error("Falta ANTHROPIC_API_KEY");
  process.exit(1);
}

async function preguntar(pregunta, contexto) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: 1200,
      system: [
        { type: "text", text: "Eres el asistente de ECOMPRO. Responde en español sencillo y con cifras exactas del contexto." },
        // El contexto que se repite va con cache_control para que salga más barato.
        { type: "text", text: "CONTEXTO:\n" + contexto, cache_control: { type: "ephemeral" } },
      ],
      messages: [{ role: "user", content: pregunta }],
    }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error("Anthropic " + r.status + ": " + ((j.error && j.error.message) || ""));
  return { texto: j.content.map((b) => b.text || "").join("").trim(), uso: j.usage };
}

preguntar("¿Cuál es mi tasa de entrega?", "Entregados: 249. Devueltos: 149.")
  .then((x) => console.log(x.texto, "\n", x.uso))
  .catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
