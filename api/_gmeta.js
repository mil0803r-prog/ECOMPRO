// Pauta Meta del Panel Golden: gasto, compras, valor de compras, conversaciones, presupuesto diario y saldo por cuenta publicitaria,
// y la separación landing (destino web) contra WhatsApp (destino mensajes). Usa META_ACCESS_TOKEN (nunca sale al navegador).
// También: consumo de conversaciones de WhatsApp Business (WABA_ID / WABA_ID_<n>) y una revisión de conexiones (salud) sin dinero ni tokens.
const GV = "v21.0";
const MTOKEN = () => process.env.META_ACCESS_TOKEN;
const CUENTAS = () => (process.env.META_ACCOUNTS || "1345913420795708,27517283797940921,1533623667776634,24945736065120551,1226449025709907,1426099046336722").split(",").map((s) => s.trim()).filter((s) => /^\d{5,20}$/.test(s));
const OFFSET1 = new Set(["CLP", "JPY", "KRW", "VND", "ISK", "HUF", "PYG", "TWD", "UGX", "XAF", "XOF", "CRC"]);
const minor = (cur, v) => (parseFloat(v) || 0) / (OFFSET1.has(cur) ? 1 : 100);
const num = (x) => { const n = parseFloat(x); return isFinite(n) ? n : 0; };

async function graph(path, params, tok, sinLimit) {
  const out = [];
  const base = { access_token: tok || MTOKEN() }; if (!sinLimit) base.limit = "500";
  let url = "https://graph.facebook.com/" + GV + "/" + path + "?" + new URLSearchParams(Object.assign(base, params)).toString();
  for (let i = 0; i < 20 && url; i++) {
    const r = await fetch(url, { signal: AbortSignal.timeout(25000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) { const er = j.error || {}; const e = new Error((er.error_user_msg || er.message || "Meta respondió HTTP " + r.status) + (er.error_subcode ? " [sub " + er.error_subcode + "]" : "")); e.code = (j.error && j.error.code) || r.status; throw e; }
    if (Array.isArray(j.data)) out.push(...j.data); else return j;
    url = j.paging && j.paging.next;
  }
  return out;
}
const accion = (L, re) => (Array.isArray(L) ? L : []).filter((a) => re.test(a.action_type || "")).reduce((s, a) => Math.max(s, num(a.value)), 0);
const RE_COMPRA = /^(omni_purchase|purchase|offsite_conversion\.fb_pixel_purchase)$/;
const RE_CHAT = /messaging_conversation_started_7d/;
const RE_LPV = /^landing_page_view$/, RE_VC = /^(omni_view_content|view_content|offsite_conversion\.fb_pixel_view_content)$/, RE_ATC = /^(omni_add_to_cart|add_to_cart|offsite_conversion\.fb_pixel_add_to_cart)$/, RE_IC = /^(omni_initiated_checkout|initiate_checkout|offsite_conversion\.fb_pixel_initiate_checkout)$/;
// Todos los estados (activo, pausado, archivado, con problemas…) para que no falte ningún anuncio, conjunto ni campaña.
const TODOS = JSON.stringify(["ACTIVE", "PAUSED", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "ARCHIVED", "PENDING_REVIEW", "DISAPPROVED", "PREAPPROVED", "PENDING_BILLING_INFO", "IN_PROCESS", "WITH_ISSUES"]);
const CAMPOS = "spend,impressions,clicks,inline_link_clicks,actions,action_values";
// Una fila de insights → las cifras que usan los embudos y las tablas.
const fila = (x) => ({ gasto: num(x.spend), imp: num(x.impressions), clics: num(x.inline_link_clicks) || num(x.clicks), compras: accion(x.actions, RE_COMPRA), valor: accion(x.action_values, RE_COMPRA), conv: accion(x.actions, RE_CHAT), lpv: accion(x.actions, RE_LPV), vc: accion(x.actions, RE_VC), atc: accion(x.actions, RE_ATC), ic: accion(x.actions, RE_IC) });
const suma = (a, b) => { Object.keys(b).forEach((k) => { a[k] = (a[k] || 0) + b[k]; }); return a; };

async function cuenta(id, desde, hasta) {
  const act = "act_" + id, rango = JSON.stringify({ since: desde, until: hasta });
  const info = await graph(act, { fields: "name,currency,account_status,balance,amount_spent,spend_cap" });
  const cur = info.currency || "USD";
  const [sets, camps, ins, dias, anuns, anunIns, regs] = await Promise.all([
    graph(act + "/adsets", { fields: "id,name,campaign_id,destination_type,daily_budget,effective_status", effective_status: TODOS }).catch(() => []),
    graph(act + "/campaigns", { fields: "id,name,objective,daily_budget,effective_status", effective_status: TODOS }).catch(() => []),
    graph(act + "/insights", { level: "adset", fields: "adset_id,adset_name,campaign_id,campaign_name," + CAMPOS, time_range: rango }).catch(() => []),
    graph(act + "/insights", { level: "account", fields: CAMPOS, time_increment: "1", time_range: rango }).catch(() => []),
    graph(act + "/ads", { fields: "id,name,adset_id,effective_status,status", effective_status: TODOS, limit: "300" }).catch(() => []),
    graph(act + "/insights", { level: "ad", fields: "ad_id,ad_name,adset_id," + CAMPOS, time_range: rango, limit: "300" }).catch(() => []),
    graph(act + "/insights", { level: "account", breakdowns: "region", fields: CAMPOS, time_range: rango, limit: "200" }).catch(() => []),
  ]);
  const S = {}; sets.forEach((s) => (S[s.id] = s));
  const K = {}; camps.forEach((c) => (K[c.id] = c));
  const C = {}, J = {}, T = { landing: { gasto: 0, compras: 0, valor: 0, imp: 0, clics: 0, lpv: 0, vc: 0, atc: 0, ic: 0 }, whatsapp: { gasto: 0, conv: 0, imp: 0, clics: 0, compras: 0 }, otros: { gasto: 0 } };
  const destDe = (adsetId) => { const d = String((S[adsetId] || {}).destination_type || ""); return /WHATSAPP|MESSAGING|MESSENGER/i.test(d) ? "WhatsApp" : "Landing"; };
  ins.forEach((x) => {
    const f = fila(x), s = S[x.adset_id] || {}, wa = destDe(x.adset_id) === "WhatsApp";
    J[x.adset_id] = Object.assign({ id: x.adset_id, nombre: x.adset_name || s.name || x.adset_id, campId: x.campaign_id, estado: s.effective_status || "", destino: wa ? "WhatsApp" : "Landing" }, f);
    const k = C[x.campaign_id] = C[x.campaign_id] || { id: x.campaign_id, nombre: x.campaign_name || (K[x.campaign_id] || {}).name || x.campaign_id, estado: (K[x.campaign_id] || {}).effective_status || "", gasto: 0, imp: 0, clics: 0, compras: 0, valor: 0, conv: 0, lpv: 0, vc: 0, atc: 0, ic: 0 };
    suma(k, f);
    if (wa) { T.whatsapp.gasto += f.gasto; T.whatsapp.conv += f.conv; T.whatsapp.imp += f.imp; T.whatsapp.clics += f.clics; T.whatsapp.compras += f.compras; }
    else { T.landing.gasto += f.gasto; T.landing.compras += f.compras; T.landing.valor += f.valor; T.landing.imp += f.imp; T.landing.clics += f.clics; T.landing.lpv += f.lpv; T.landing.vc += f.vc; T.landing.atc += f.atc; T.landing.ic += f.ic; }
  });
  const AS = {}; anuns.forEach((a) => (AS[a.id] = a));
  const visto = new Set();
  const anun = anunIns.map((x) => { visto.add(x.ad_id); const a = AS[x.ad_id] || {}; return Object.assign({ id: x.ad_id, nombre: x.ad_name || a.name || x.ad_id, estado: a.effective_status || "", propio: a.status || "", cid: id, conjId: x.adset_id, conjunto: (J[x.adset_id] || {}).nombre || (S[x.adset_id] || {}).name || "", destino: destDe(x.adset_id) }, fila(x)); });
  // Los anuncios sin gasto en estas fechas (pausados, archivados, sin entrega) también salen, con ceros.
  anuns.forEach((a) => { if (!visto.has(a.id)) anun.push(Object.assign({ id: a.id, nombre: a.name || a.id, estado: a.effective_status || "", propio: a.status || "", cid: id, conjId: a.adset_id, conjunto: (S[a.adset_id] || {}).name || "", destino: destDe(a.adset_id) }, fila({}))); });
  anun.sort((a, b) => b.gasto - a.gasto || String(a.nombre).localeCompare(String(b.nombre)));
  // Lo mismo para conjuntos y campañas sin gasto en el rango.
  sets.forEach((s) => { if (!J[s.id]) J[s.id] = Object.assign({ id: s.id, nombre: s.name || s.id, campId: s.campaign_id, estado: s.effective_status || "", destino: destDe(s.id) }, fila({})); });
  camps.forEach((c) => { if (!C[c.id]) C[c.id] = Object.assign({ id: c.id, nombre: c.name || c.id, estado: c.effective_status || "" }, fila({})); });
  const dia = dias.map((x) => Object.assign({ d: x.date_start }, fila(x))).sort((a, b) => (a.d < b.d ? -1 : 1));
  const reg = regs.map((x) => Object.assign({ region: x.region || "—" }, fila(x))).sort((a, b) => b.gasto - a.gasto).slice(0, 40);
  // presupuesto diario: el de las campañas activas con presupuesto propio y, si no, el de sus conjuntos activos
  let pres = 0; const conPres = new Set();
  camps.forEach((c) => { if (c.effective_status === "ACTIVE" && num(c.daily_budget) > 0) { pres += minor(cur, c.daily_budget); conPres.add(c.id); } });
  sets.forEach((s) => { if (s.effective_status === "ACTIVE" && !conPres.has(s.campaign_id) && num(s.daily_budget) > 0) pres += minor(cur, s.daily_budget); });
  const g = Object.values(J).reduce((a, x) => a + x.gasto, 0), pu = Object.values(J).reduce((a, x) => a + x.compras, 0), va = Object.values(J).reduce((a, x) => a + x.valor, 0), cv = Object.values(J).reduce((a, x) => a + x.conv, 0);
  return { id, nombre: info.name || id, moneda: cur, estado: info.account_status, presupuestoDia: pres, saldo: minor(cur, info.balance), gasto: g, compras: pu, valor: va, conv: cv, destinos: T,
    camp: Object.values(C).sort((a, b) => b.gasto - a.gasto).slice(0, 1000), conj: Object.values(J).sort((a, b) => b.gasto - a.gasto).slice(0, 1500), anun: anun.slice(0, 3000), dia, reg };
}
const CACHE = new Map();
async function resumen(desde, hasta, forzar) {
  if (!MTOKEN()) return { sinToken: true, cuentas: [] };
  const key = desde + "|" + hasta, hit = CACHE.get(key);
  if (hit && Date.now() - hit.t < (forzar ? 30 * 1000 : 5 * 60 * 1000)) return hit.v;
  const cuentas = [], fallas = {};
  await Promise.all(CUENTAS().map(async (id) => { try { cuentas.push(await cuenta(id, desde, hasta)); } catch (e) { fallas[id] = String(e.message || e).slice(0, 160); } }));
  const v = { cuentas: cuentas.filter((c) => c.gasto > 0 || c.presupuestoDia > 0 || c.saldo > 0), fallas, desde, hasta, ts: Date.now() };
  CACHE.set(key, { t: Date.now(), v }); if (CACHE.size > 20) CACHE.delete(CACHE.keys().next().value);
  return v;
}
// Consumo de conversaciones de WhatsApp Business (Cloud API): cuántas y cuánto costaron, por categoría.
async function waba(n, desde, hasta) {
  const id = process.env[n === 1 ? "WABA_ID" : "WABA_ID_" + n] || process.env.WABA_ID;
  const tk = process.env[n === 1 ? "WABA_TOKEN" : "WABA_TOKEN_" + n] || process.env.WABA_TOKEN || MTOKEN();
  if (!tk || !id) return { sinConfig: true, motivo: "Falta " + (tk ? (n === 1 ? "WABA_ID" : "WABA_ID_" + n) : "WABA_TOKEN (o META_ACCESS_TOKEN)") + " en Vercel." };
  const ts = (d) => Math.floor(Date.parse(d + "T00:00:00Z") / 1000);
  const hoyTs = Math.floor(Date.now() / 86400000) * 86400;           // hoy 00:00 UTC
  let fin = Math.min(ts(hasta) + 86400, hoyTs), ini = Math.min(ts(desde), fin - 86400);   // el fin nunca en el futuro: Meta lo rechaza
  if (fin - ini > 90 * 86400) ini = fin - 90 * 86400;                  // Meta acepta hasta 90 dias con DAILY
  const cat = {}; let conv = 0, costo = 0, via = "";
  const suma1 = (c, v, k) => { const m = cat[c] = cat[c] || { conv: 0, costo: 0 }; m.conv += num(v); m.costo += num(k); conv += num(v); costo += num(k); };
  // Variantes en orden: metodo vigente (cobro por mensaje) y el viejo, con y sin los filtros vacios que Meta documenta.
  const rango = "start(" + ini + ").end(" + fin + ").granularity(DAILY)";
  const vars = [
    ["pricing_analytics", "pricing_analytics." + rango + ".phone_numbers([]).dimensions([\"PRICING_CATEGORY\"])", "pricing_category", "volume"],
    ["pricing_analytics", "pricing_analytics." + rango + ".dimensions([\"PRICING_CATEGORY\"])", "pricing_category", "volume"],
    ["pricing_analytics", "pricing_analytics." + rango + ".phone_numbers([])", "pricing_category", "volume"],
    ["conversation_analytics", "conversation_analytics." + rango + ".phone_numbers([]).dimensions([\"CONVERSATION_CATEGORY\"])", "conversation_category", "conversation"],
  ];
  const errs = [];
  for (const v of vars) {
    try {
      const j = await graph(id, { fields: v[1] }, tk, true);
      const pts = ((((j || {})[v[0]] || {}).data || [])[0] || {}).data_points || [];
      pts.forEach((p) => suma1(String(p[v[2]] || "OTRA"), p[v[3]], p.cost));
      via = v[0]; break;
    } catch (e) { errs.push(String((e && e.message) || e).slice(0, 160)); if (e && (e.code === 190 || e.code === 10 || e.code === 200)) break; }
  }
  if (!via) throw new Error(errs.filter((x, i, A) => A.indexOf(x) === i).join(" | "));
  return { conv, costo, categorias: cat, via, desde: new Date(ini * 1000).toISOString().slice(0, 10), hasta: new Date((fin - 86400) * 1000).toISOString().slice(0, 10) };
}
// Revisión de conexiones: dice qué responde y qué no, sin devolver dinero, tokens ni datos de clientes.
async function salud(chequeos) {
  const r = Object.assign({}, chequeos);
  r.meta = { token: !!MTOKEN() };
  if (MTOKEN()) { try { const L = await graph("me/adaccounts", { fields: "id", limit: "1" }); r.meta.ok = Array.isArray(L); } catch (e) { r.meta.ok = false; r.meta.motivo = String(e.message || e).slice(0, 120); } }
  // ¿El token puede pausar y activar anuncios? Pide a Meta la lista de permisos concedidos (solo los nombres, nunca el token).
  if (r.meta.ok) { try { const P = await graph("me/permissions", {}, MTOKEN(), true); const lista = Array.isArray(P) ? P : (P && P.data) || []; r.meta.permisos = lista.filter((x) => x && x.status === "granted").map((x) => x.permission); r.meta.puedeCambiar = r.meta.permisos.includes("ads_management"); } catch (e) { r.meta.puedeCambiar = null; r.meta.permisosMotivo = String(e.message || e).slice(0, 120); } }
  r.blob = { token: !!process.env.BLOB_READ_WRITE_TOKEN };
  r.iaKey = { token: !!process.env.GOLDEN_IA_KEY };
  r.waba = { id: !!process.env.WABA_ID, token: !!(process.env.WABA_TOKEN || MTOKEN()) };
  if (r.waba.id && r.waba.token) { try { const w = await graph(process.env.WABA_ID, { fields: "name" }, process.env.WABA_TOKEN || MTOKEN(), true); r.waba.ok = !!(w && w.name !== undefined ? true : w && w.id); r.waba.nombre = String((w && w.name) || "").slice(0, 40); } catch (e) { r.waba.ok = false; r.waba.motivo = String(e.message || e).slice(0, 120); } }
  return r;
}
// Activar o pausar UN anuncio en Meta (el interruptor de las tablas). Solo anuncios de las cuentas configuradas.
async function cambiarEstado(adId, activar) {
  const tok = MTOKEN();
  if (!tok) throw Object.assign(new Error("Falta conectar Meta (META_ACCESS_TOKEN)."), { corto: true });
  adId = String(adId || "");
  if (!/^\d{5,25}$/.test(adId)) throw Object.assign(new Error("Anuncio no válido."), { corto: true });
  const info = await graph(adId, { fields: "account_id,name,status,effective_status" }, tok, true);
  if (!info || !CUENTAS().includes(String(info.account_id || ""))) throw Object.assign(new Error("Ese anuncio no es de una de tus cuentas de Meta."), { corto: true });
  const nuevo = activar ? "ACTIVE" : "PAUSED";
  const r = await fetch("https://graph.facebook.com/" + GV + "/" + adId, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ status: nuevo, access_token: tok }).toString(), signal: AbortSignal.timeout(25000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const er = j.error || {}, c = er.code;
    const m = (c === 200 || c === 10 || c === 3 || c === 294) ? "El token de Meta no tiene permiso para cambiar anuncios (necesita ads_management y la cuenta asignada al usuario del sistema). Meta dice: " + String(er.message || "").slice(0, 120) : String(er.error_user_msg || er.message || "Meta respondió HTTP " + r.status).slice(0, 200);
    throw Object.assign(new Error(m), { corto: true });
  }
  const dsp = await graph(adId, { fields: "status,effective_status" }, tok, true).catch(() => ({}));
  CACHE.clear();
  return { ok: true, id: adId, nombre: info.name || "", status: dsp.status || nuevo, estado: dsp.effective_status || nuevo };
}
module.exports = { resumen, waba, salud, cambiarEstado };
