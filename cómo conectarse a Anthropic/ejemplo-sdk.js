// Mismo llamado con la librería oficial. Instala primero: npm install @anthropic-ai/sdk
// Uso: ANTHROPIC_API_KEY=sk-ant-... node "cómo conectarse a Anthropic/ejemplo-sdk.js"
const Anthropic = require("@anthropic-ai/sdk");

const client = new Anthropic(); // lee ANTHROPIC_API_KEY solo

async function main() {
  const msg = await client.messages.create({
    model: process.env.ASSISTANT_MODEL || "claude-sonnet-5-5",
    max_tokens: 1200,
    system: "Eres el asistente de ECOMPRO. Responde en español sencillo.",
    messages: [{ role: "user", content: "Dame 3 ideas para bajar las devoluciones." }],
  });
  console.log(msg.content.map((b) => b.text || "").join(""));
  console.log(msg.usage);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
