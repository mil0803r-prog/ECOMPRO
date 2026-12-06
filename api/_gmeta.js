// Pauta Meta del Panel Golden: gasto, compras, valor de compras, conversaciones, presupuesto diario y saldo por cuenta publicitaria,
// y la separación landing (destino web) contra WhatsApp (destino mensajes). Usa META_ACCESS_TOKEN (nunca sale al navegador).
// También: consumo de conversaciones de WhatsApp Business (WABA_ID / WABA_ID_<n>) y una revisión de conexiones (salud) sin dinero ni tokens.
const GV = "v21.0";
const MTOKEN = () => process.env.META_ACCESS_TOKEN;
const CUENTAS = () => (process.env.META_ACCOUNTS || "1345913420795708,27517283797940921,1533623667776634,24945736065120551,1226449025709907,1426099046336722").split(",").map((s) => s.trim()).filter((s) => /^\d{5,20}$/.test(s));
const OFFSET1 = new Set(["CLP", "JPY", "KRW", "VND", "ISK", "HUF", "PYG", "TWD", "UGX", "XAF", "XOF", "CRC"]);
const minor = (cur, v) => (parseFloat(v) || 0) / (OFFSET1.has(cur) ? 1 : 100);
const num = (x) => { const n = parseFloat(x); return isFinite(n) ? n : 0; };

async function graph(path, params) {
  const out = [];
  let url = "https://graph.facebook.com/" + GV + "/" + path + "?" + new URLSearchParams(Object.assign({ access_token: MTOKEN(), limit: "500" }, params)).toString();
  for (let i = 0; i < 6 && url; i++) {
    const r = await fetch(url, { signal: AbortSignal.timeout(25000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) { const e = new Error((j.error && j.error.message) || "Meta respondió HTTP " + r.status); e.code = (j.error && j.error.code) || r.status; throw e; }
    if (Array.isArray(j.data)) out.push(...j.data); else return j;
    url = j.paging && j.paging.next;
  }
  return out;
}
const accion = (L, re) => (Array.isArray(L) ? L : []).filter((a) => re.test(a.action_type || "")).reduce((s, a) => Math.max(s, num(a.value)), 0);
const RE_COMPRA = /^(omni_purchase|purchase|offsite_conversion\.fb_pixel_purchase)$/;
const RE_CHAT = /messaging_conversation_started_7d/;

async function cuenta(id, desde, hasta) {
  const act = "act_" + id, rango = JSON.stringify({ since: desde, until: hasta });
  const info = await graph(act, { fields: "name,currency,account_status,balance,amount_spent,spend_cap" });
  const cur = info.currency || "USD";
  const [sets, camps, ins] = await Promise.all([
    graph(act + "/adsets", { fields: "id,name,campaign_id,destination_type,daily_budget,effective_status" }).catch(() => []),
    graph(act + "/campaigns", { fields: "id,name,objective,daily_budget,effective_status" }).catch(() => []),
    graph(act + "/insights", { level: "adset", fields: "adset_id,adset_name,campaign_id,campaign_name,spend,actions,action_values", time_range: rango }).catch(() => []),
  ]);
  const S = {}; sets.forEach((s) => (S[s.id] = s));
  const K = {}; camps.forEach((c) => (K[c.id] = c));
  const C = {}, J = {}, T = { landing: { gasto: 0, compras: 0, valor: 0 }, whatsapp: { gasto: 0, conv: 0 }, otros: { gasto: 0 } };
  ins.forEach((x) => {
    const sp = num(x.spend), pu = accion(x.actions, RE_COMPRA), va = accion(x.action_values, RE_COMPRA), cv = accion(x.actions, RE_CHAT);
    const s = S[x.adset_id] || {}, dest = String(s.destination_type || "");
    const web = /WEBSITE|^$/.test(dest) && !/MESSAG|WHATSAPP/i.test(dest), wa = /WHATSAPP|MESSAGING|MESSENGER/i.test(dest);
    const j = J[x.adset_id] = { id: x.adset_id, nombre: x.adset_name || s.name || x.adset_id, campId: x.campaign_id, estado: s.effective_status || "", destino: wa ? "WhatsApp" : "Landing", gasto: sp, compras: pu, valor: va, conv: cv };
    const k = C[x.campaign_id] = C[x.campaign_id] || { id: x.campaign_id, nombre: x.campaign_name || (K[x.campaign_id] || {}).name || x.campaign_id, estado: (K[x.campaign_id] || {}).effective_status || "", gasto: 0, compras: 0, valor: 0, conv: 0 };
    k.gasto += sp; k.compras += pu; k.valor += va; k.conv += cv;
    if (wa) { T.whatsapp.gasto += sp; T.whatsapp.conv += cv } else if (web) { T.landing.gasto += sp; T.landing.compras += pu; T.landing.valor += va } else T.otros.gasto += sp;
  });
  // presupuesto diario: el de las campañas activas con presupuesto propio y, si no, el de sus conjuntos activos
  let pres = 0; const conPres = new Set();
  camps.forEach((c) => { if (c.effective_status === "ACTIVE" && num(c.daily_budget) > 0) { pres += minor(cur, c.daily_budget); conPres.add(c.id); } });
  sets.forEach((s) => { if (s.effective_status === "ACTIVE" && !conPres.has(s.campaign_id) && num(s.daily_budget) > 0) pres += minor(cur, s.daily_budget); });
  const g = Object.values(J).reduce((a, x) => a + x.gasto, 0), pu = Object.values(J).reduce((a, x) => a + x.compras, 0), va = Object.values(J).reduce((a, x) => a + x.valor, 0), cv = Object.values(J).reduce((a, x) => a + x.conv, 0);
  return { id, nombre: info.name || id, moneda: cur, estado: info.account_status, presupuestoDia: pres, saldo: minor(cur, info.balance), gasto: g, compras: pu, valor: va, conv: cv, destinos: T,
    camp: Object.values(C).sort((a, b) => b.gasto - a.gasto).slice(0, 60), conj: Object.values(J).sort((a, b) => b.gasto - a.gasto).slice(0, 80) };
}
const CACHE = new Map();
async function resumen(desde, hasta, forzar) {
  if (!MTOKEN()) return { sinToken: true, cuentas: [] };
  const key = desde + "|" + hasta, hit = CACHE.get(key);
  if (hit && Date.now() - hit.t < (forzar ? 30 * 1000 : 5 * 60 * 1000)) return hit.v;
  const cuentas = [], fallas = {};
  await Promise.all(CUENTAS().map(async (id) => { try { cuentas.push(await cuenta(id, desde, hasta)); } catch (e) { fallas[id] = String(e.message || e).slice(0, 160); } }));
  const v = { cuentas: cuentas.filter((c) => c.gasto > 0 || c.presupuestoDia > 0 || c.saldo > 0), fallas, desde, hasta };
  CACHE.set(key, { t: Date.now(), v }); if (CACHE.size > 20) CACHE.delete(CACHE.keys().next().value);
  return v;
}
// Consumo de conversaciones de WhatsApp Business (Cloud API): cuántas y cuánto costaron, por categoría.
async function waba(n, desde, hasta) {
  const id = process.env[n === 1 ? "WABA_ID" : "WABA_ID_" + n] || process.env.WABA_ID;
  if (!MTOKEN() || !id) return { sinConfig: true, motivo: "Falta " + (MTOKEN() ? (n === 1 ? "WABA_ID" : "WABA_ID_" + n) : "META_ACCESS_TOKEN") + " en Vercel." };
  const ts = (d) => Math.floor(Date.parse(d + "T00:00:00Z") / 1000);
  const f = "conversation_analytics.start(" + ts(desde) + ").end(" + (ts(hasta) + 86400) + ").granularity(MONTHLY).dimensions([\"CONVERSATION_CATEGORY\"])";
  const j = await graph(id, { fields: f });
  const pts = ((((j || {}).conversation_analytics || {}).data || [])[0] || {}).data_points || [];
  const cat = {}; let conv = 0, costo = 0;
  pts.forEach((p) => { const c = String(p.conversation_category || "OTRA"); const m = cat[c] = cat[c] || { conv: 0, costo: 0 }; m.conv += num(p.conversation); m.costo += num(p.cost); conv += num(p.conversation); costo += num(p.cost); });
  return { conv, costo, categorias: cat };
}
// Revisión de conexiones: dice qué responde y qué no, sin devolver dinero, tokens ni datos de clientes.
async function salud(chequeos) {
  const r = Object.assign({}, chequeos);
  r.meta = { token: !!MTOKEN() };
  if (MTOKEN()) { try { const L = await graph("me/adaccounts", { fields: "id", limit: "1" }); r.meta.ok = Array.isArray(L); } catch (e) { r.meta.ok = false; r.meta.motivo = String(e.message || e).slice(0, 120); } }
  r.blob = { token: !!process.env.BLOB_READ_WRITE_TOKEN };
  r.iaKey = { token: !!process.env.GOLDEN_IA_KEY };
  r.waba = { id: !!process.env.WABA_ID };
  return r;
}
module.exports = { resumen, waba, salud };
