// Chatea Pro por cuenta de Dropi: cada cuenta (c=1..4) usa su propio token (CHATEA_TOKEN, CHATEA_TOKEN_2, CHATEA_TOKEN_3, CHATEA_TOKEN_4).
// Base: https://chateapro.app/api (se cambia con CHATEA_API_URL). Los rutas salen del servidor MCP comunitario de Chatea Pro (no es documentación oficial):
//   GET /me · POST /whatsapp-template/list · GET /subscribers?phone= · POST /subscriber/send-text · POST /subscriber/send-whatsapp-template-by-user-id
// El token nunca llega al navegador. Cada envío es de uno en uno; el ritmo antibaneo lo controla el panel.
const BASE = (process.env.CHATEA_API_URL || "https://chateapro.app/api").replace(/\/+$/, "");
// El token sale de la variable de Vercel o, si no hay, del que se enlazó desde el panel (guardado en la base, nunca se devuelve al navegador).
const RURL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, RTOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const HKEY = "golden_chateatok";
let TK = {}, TKT = 0;
async function rd(cmd) { const r = await fetch(RURL, { method: "POST", headers: { Authorization: "Bearer " + RTOK, "Content-Type": "application/json" }, body: JSON.stringify(cmd), signal: AbortSignal.timeout(8000) }); const j = await r.json(); if (j.error) throw new Error(j.error); return j.result; }
async function cargar(force) {
  if (!RURL || !RTOK) return;
  if (!force && Date.now() - TKT < 30000) return;
  try { const f = (await rd(["HGETALL", HKEY])) || [], o = {}; for (let i = 0; i + 1 < f.length; i += 2) o[f[i]] = f[i + 1]; TK = o; TKT = Date.now(); } catch (e) {}
}
const tokenDe = (n) => process.env[n === 1 ? "CHATEA_TOKEN" : "CHATEA_TOKEN_" + n] || TK[String(n)] || "";
const digits = (s) => String(s || "").replace(/\D/g, "");
const corto = (x) => { try { return (typeof x === "string" ? x : JSON.stringify(x)).slice(0, 300); } catch (e) { return ""; } };

async function llamar(n, method, path, query, body) {
  const t = tokenDe(n);
  if (!t) { const e = new Error("Falta la variable " + (n === 1 ? "CHATEA_TOKEN" : "CHATEA_TOKEN_" + n) + " en Vercel."); e.code = 503; throw e; }
  const u = new URL(BASE + path);
  Object.entries(query || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== "") u.searchParams.set(k, String(v)); });
  const r = await fetch(u, { method, headers: { Authorization: "Bearer " + t, "Content-Type": "application/json", Accept: "application/json" }, body: body && method !== "GET" ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
  const txt = await r.text();
  let j = null; try { j = JSON.parse(txt); } catch (e) {}
  if (!r.ok) { const e = new Error("Chatea Pro respondió HTTP " + r.status + (j && (j.message || j.error) ? ": " + corto(j.message || j.error) : "")); e.code = 502; throw e; }
  return j == null ? { texto: txt.slice(0, 300) } : j;
}
const lista = (j) => (Array.isArray(j) ? j : Array.isArray(j && j.data) ? j.data : Array.isArray(j && j.data && j.data.data) ? j.data.data : Array.isArray(j && j.items) ? j.items : []);

async function handle(req, send, n) {
  const u = new URL(req.url, "http://x"), op = u.searchParams.get("op") || "estado";
  try {
    await cargar(op === "estado");
    if (op === "enlazar" && req.method === "POST") {
      if (!RURL || !RTOK) return send(503, { error: "Falta conectar la base (Upstash Redis)." });
      const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      if (b.quitar) { await rd(["HDEL", HKEY, String(n)]); delete TK[String(n)]; return send(200, { ok: true }); }
      const t = String(b.token || "").trim().replace(/^Bearer\s+/i, "");
      if (t.length < 10 || t.length > 400 || /\s/.test(t)) return send(400, { error: "Ese token no parece válido." });
      const ant = TK[String(n)]; TK[String(n)] = t;
      try { await llamar(n, "GET", "/me"); } catch (e) { if (ant) TK[String(n)] = ant; else delete TK[String(n)]; return send(200, { ok: false, error: "Chatea Pro no aceptó ese token: " + e.message }); }
      await rd(["HSET", HKEY, String(n), t]); TKT = Date.now();
      return send(200, { ok: true });
    }
    if (op === "estado") {
      if (!tokenDe(n)) return send(200, { conectado: false, motivo: "Falta " + (n === 1 ? "CHATEA_TOKEN" : "CHATEA_TOKEN_" + n) + " en Vercel." });
      try { const j = await llamar(n, "GET", "/me"); const d = (j && (j.data || j)) || {}; return send(200, { conectado: true, nombre: String(d.name || d.full_name || d.email || "").slice(0, 60) }); }
      catch (e) { return send(200, { conectado: false, motivo: String(e.message).slice(0, 160) }); }
    }
    if (op === "plantillas") {
      const j = await llamar(n, "POST", "/whatsapp-template/list", { limit: 100, page: 1 });
      const out = lista(j).map((t) => {
        const comp = Array.isArray(t.components) ? t.components : [];
        const cuerpo = (comp.find((c) => /body/i.test(c.type || "")) || {}).text || t.body || t.text || t.content || "";
        const estado = String(t.status || t.state || "");
        const nv = Math.max(0, ...[...String(cuerpo).matchAll(/\{\{(\d+)\}\}/g)].map((m) => +m[1]));
        return { name: String(t.name || ""), language: String(t.language || t.lang || t.locale || "es"), status: estado, category: String(t.category || ""), body: String(cuerpo).slice(0, 1000), nvars: nv };
      }).filter((t) => t.name && (!t.status || /approved|aprob/i.test(t.status)));
      return send(200, { items: out, total: out.length });
    }
    if (req.method !== "POST") return send(405, { error: "método" });
    const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const tel = digits(b.phone);
    if (tel.length < 8 || tel.length > 15) return send(400, { error: "Teléfono inválido." });
    if (op === "texto") {
      const texto = String(b.texto || "").slice(0, 1000);
      if (!texto.trim()) return send(400, { error: "Texto vacío." });
      const s = lista(await llamar(n, "GET", "/subscribers", { phone: tel, limit: 1 }))[0];
      const ns = s && (s.user_ns || s.ns);
      if (!ns) return send(200, { ok: false, motivo: "Este cliente no ha escrito a tu línea de Chatea Pro: un mensaje suelto no puede llegar. Usa una plantilla." });
      const r = await llamar(n, "POST", "/subscriber/send-text", null, { user_ns: ns, content: texto });
      return send(200, { ok: !(r && (r.status === "error" || r.error)), respuesta: corto(r) });
    }
    if (op === "plantilla") {
      const name = String(b.name || "").slice(0, 120);
      if (!name) return send(400, { error: "Falta el nombre de la plantilla." });
      const vars = (Array.isArray(b.vars) ? b.vars : []).slice(0, 10).map((v) => String(v == null ? "" : v).slice(0, 200));
      const content = { name, language: String(b.idioma || "es").slice(0, 10), components: vars.length ? [{ type: "body", parameters: vars.map((text) => ({ type: "text", text })) }] : [] };
      const r = await llamar(n, "POST", "/subscriber/send-whatsapp-template-by-user-id", null, { user_id: tel, create_if_not_found: "yes", content, contact: { first_name: String(b.nombre || "").slice(0, 60), phone: tel } });
      return send(200, { ok: !(r && (r.status === "error" || r.error)), respuesta: corto(r) });
    }
    return send(400, { error: "operación inválida" });
  } catch (e) {
    return send(e && e.code === 503 ? 503 : 502, { error: String((e && e.message) || e).slice(0, 220) });
  }
}
// Estado de la conexión de una cuenta (para la revisión de conexiones del panel).
async function estado(n) {
  await cargar();
  if (!tokenDe(n)) return { token: false };
  try { await llamar(n, "GET", "/me"); return { token: true, ok: true }; } catch (e) { return { token: true, ok: false, motivo: String(e.message).slice(0, 120) }; }
}
module.exports = { handle, tokenDe, estado };
