// Trae las métricas de Meta Ads directo de la Marketing API y las guarda en la base (ec:metalive).
// Token: variable de entorno META_ACCESS_TOKEN (usuario del sistema con permiso ads_read). Nunca va en el repo.
// GET  -> devuelve lo guardado.  GET ?refresh=1 -> vuelve a consultar Meta (máx. 1 vez cada 5 min); ?refresh=1&force=1 (botón manual) -> máx. 1 vez cada 30 s.
// Guarda una cuenta por campo (c:<id>) y va ACUMULANDO los días: cada consulta trae los últimos 5 y conserva los anteriores.
// Cron de Vercel: llega con Authorization: Bearer CRON_SECRET.
const crypto = require("crypto");
const { session } = require("./_auth");
const push = require("./_push");

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const MTOKEN = process.env.META_ACCESS_TOKEN;
const GV = "v21.0";
const CUENTAS = (process.env.META_ACCOUNTS || "1345913420795708,27517283797940921,1533623667776634,24945736065120551,1226449025709907,1426099046336722").split(",").map((s) => s.trim()).filter((s) => /^\d{5,20}$/.test(s));
const DIAS = 5;
const BASE = "2026-10-28"; // último día de los datos fijos del tablero: la primera consulta de cada cuenta arranca aquí
const MAX_DIAS = 120; // historia en vivo que se conserva por cuenta
const MIN_MS = 5 * 60 * 1000; // consulta automática: como mucho una vez cada 5 minutos
const FORCE_MS = 30 * 1000; // el botón «Actualizar ahora» salta los 5 minutos, pero nunca más de una vez cada 30 s

async function redis(cmd) {
  const r = await fetch(URL_, { method: "POST", headers: { Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(j.error || "redis " + r.status);
  return j.result;
}

function igual(a, b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

async function graph(path, params) {
  const out = [];
  let url = "https://graph.facebook.com/" + GV + "/" + path + "?" + new URLSearchParams(Object.assign({ access_token: MTOKEN, limit: "500" }, params)).toString();
  for (let i = 0; i < 20 && url; i++) {
    let r, j;
    for (let n = 0; ; n++) {
      r = await fetch(url, { signal: AbortSignal.timeout(25000) });
      j = await r.json().catch(() => ({}));
      const c = j.error && j.error.code;
      // 1, 2: fallo pasajero de Meta · 4, 17, 341, 80000, 80004: demasiadas consultas
      if (j.error && n < 2 && (c === 1 || c === 2 || j.error.is_transient)) { await new Promise((ok) => setTimeout(ok, 1500 * (n + 1))); continue; }
      break;
    }
    if (!r.ok || j.error) { const e = new Error(explica(j.error) || "meta " + r.status); e.code = j.error && j.error.code; throw e; }
    (j.data || []).forEach((x) => out.push(x));
    url = j.paging && j.paging.next ? j.paging.next : null;
  }
  return out;
}

// Traduce el error de Meta a qué pasa y qué hacer.
function explica(e) {
  if (!e) return "";
  const c = e.code, sub = e.error_subcode, m = String(e.message || "");
  if (c === 190) return sub === 463 || /expired/i.test(m) ? "El token venció: genera uno nuevo y cámbialo en Vercel (META_ACCESS_TOKEN)." : "El token no es válido (" + m.slice(0, 90) + "): genera uno nuevo y cámbialo en Vercel.";
  if (/API access blocked/i.test(m)) return "Meta tiene bloqueada la app que creó el token (API access blocked): en developers.facebook.com revisa los avisos de la app o crea el token con otra app.";
  if (c === 200 || c === 10 || c === 3 || c === 294) return "Al token le falta permiso para esta cuenta (necesita ads_read y la cuenta asignada al usuario del sistema). Meta dice: " + m.slice(0, 110);
  if (c === 100 && /does not exist|missing permissions|cannot be loaded/i.test(m)) return "El token no ve esta cuenta: asígnala al usuario del sistema en Configuración del negocio.";
  if (c === 4 || c === 17 || c === 341 || c === 80000 || c === 80004 || c === 613) return "Meta pide esperar: demasiadas consultas seguidas. Se reintenta solo.";
  if (c === 368) return "Meta bloqueó temporalmente la acción por sus políticas.";
  if (c === 2635) return "La versión de la API ya no existe: hay que actualizar el tablero.";
  return m.slice(0, 180) + (c ? " (código " + c + ")" : "");
}

// Prueba de conexión: dice si el token sirve, qué permisos tiene y si ve cada cuenta. Nunca devuelve el token.
async function diagnostico() {
  const out = { token: !!MTOKEN, cuentas: [] };
  if (!MTOKEN) { out.problema = "Falta la variable META_ACCESS_TOKEN en Vercel (o falta Redeploy después de crearla)."; return out; }
  const get = async (path, params) => {
    const r = await fetch("https://graph.facebook.com/" + GV + "/" + path + "?" + new URLSearchParams(Object.assign({ access_token: MTOKEN }, params)).toString(), { signal: AbortSignal.timeout(15000) });
    return r.json().catch(() => ({}));
  };
  try {
    const d = await get("debug_token", { input_token: MTOKEN });
    const x = d.data || {};
    if (d.error) out.problema = explica(d.error);
    else {
      out.valido = !!x.is_valid; out.app = x.application || ""; out.tipo = x.type || "";
      out.vence = x.expires_at ? new Date(x.expires_at * 1000).toISOString().slice(0, 10) : "no vence";
      out.permisos = x.scopes || [];
      if (!x.is_valid) out.problema = explica(x.error) || "El token ya no es válido: genera uno nuevo.";
      else if (out.permisos.indexOf("ads_read") < 0 && out.permisos.indexOf("ads_management") < 0) out.problema = "Al token le falta el permiso ads_read: vuelve a generarlo marcando ads_read.";
    }
  } catch (e) { out.problema = "No se pudo hablar con Meta: " + String(e.message || e).slice(0, 120); }
  await Promise.all(CUENTAS.map(async (id) => {
    try {
      const a = await get("act_" + id, { fields: "name,account_status,currency,disable_reason" });
      if (a.error) return out.cuentas.push({ id, ok: false, motivo: explica(a.error) });
      const i = await get("act_" + id + "/insights", { date_preset: "today", fields: "spend" });
      const st = { 1: "activa", 2: "deshabilitada", 3: "con pago pendiente", 7: "en revisión", 9: "en periodo de gracia", 101: "cerrada" }[a.account_status] || "estado " + a.account_status;
      out.cuentas.push({ id, ok: !i.error, nombre: a.name || "", estado: st, moneda: a.currency || "", motivo: i.error ? explica(i.error) : "" });
    } catch (e) { out.cuentas.push({ id, ok: false, motivo: String(e.message || e).slice(0, 120) }); }
  }));
  out.cuentas.sort((a, b) => (a.id < b.id ? -1 : 1));
  return out;
}

const num = (v) => Math.round((parseFloat(v) || 0) * 100) / 100;
function acc(list, tipos) {
  let t = 0;
  (list || []).forEach((a) => { if (tipos.indexOf(a.action_type) > -1) t += parseFloat(a.value) || 0; });
  return Math.round(t);
}

function fila(x, idKey) {
  const d = String(x.date_start || "").slice(5);
  const cv = acc(x.actions, ["onsite_conversion.messaging_conversation_started_7d"]);
  const pu = acc(x.actions, ["omni_purchase", "purchase"]);
  return [d, x[idKey], num(x.spend), parseInt(x.impressions, 10) || 0, parseInt(x.inline_link_clicks, 10) || 0, cv, pu];
}

// Todos los estados, incluidos archivados, para que no falte ningún anuncio, conjunto ni campaña en las tablas.
const TODOS_ESTADOS = JSON.stringify(["ACTIVE", "PAUSED", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "ARCHIVED", "PENDING_REVIEW", "DISAPPROVED", "PREAPPROVED", "PENDING_BILLING_INFO", "IN_PROCESS", "WITH_ISSUES"]);

async function cuenta(id, since, until) {
  const act = "act_" + id;
  const tr = JSON.stringify({ since, until });
  const ins = (level, idKey) =>
    graph(act + "/insights", { level, time_increment: "1", time_range: tr, fields: "date_start,spend,impressions,inline_link_clicks,actions," + idKey }).then((l) => l.map((x) => fila(x, idKey)).filter((r) => r[2] || r[3] || r[5] || r[6]));
  const [camp, conj, anun, fc, fj, fa, ac] = await Promise.all([
    graph(act + "/campaigns", { fields: "id,name,effective_status", effective_status: TODOS_ESTADOS }),
    graph(act + "/adsets", { fields: "id,name,effective_status,campaign_id", effective_status: TODOS_ESTADOS }),
    graph(act + "/ads", { fields: "id,name,effective_status,adset_id", effective_status: TODOS_ESTADOS }),
    ins("campaign", "campaign_id"),
    ins("adset", "adset_id"),
    ins("ad", "ad_id"),
    graph(act + "/insights", { level: "ad", date_preset: "maximum", fields: "ad_id,spend,impressions,inline_link_clicks,actions", filtering: JSON.stringify([{ field: "ad.effective_status", operator: "IN", value: ["ACTIVE"] }]) }).catch(() => []),
  ]);
  return {
    campanas: camp.map((x) => ({ id: x.id, nombre: x.name, estado: x.effective_status })),
    conjuntos: conj.map((x) => ({ id: x.id, nombre: x.name, campId: x.campaign_id, estado: x.effective_status })),
    anuncios: anun.map((x) => ({ id: x.id, nombre: x.name, conjId: x.adset_id, estado: x.effective_status })),
    filasCamp: fc, filasConj: fj, filasAnun: fa,
    acum: ac.map((x) => ({ id: x.ad_id, sp: num(x.spend), im: parseInt(x.impressions, 10) || 0, ck: parseInt(x.inline_link_clicks, 10) || 0, cv: acc(x.actions, ["onsite_conversion.messaging_conversation_started_7d"]), pu: acc(x.actions, ["omni_purchase", "purchase"]) })),
  };
}

function fechas() {
  // Día de hoy en hora de Perú/Colombia (UTC-5), la misma que usa la cuenta publicitaria.
  const hoy = new Date(Date.now() - 5 * 3600 * 1000);
  const ini = new Date(hoy.getTime() - (DIAS - 1) * 86400000);
  const f = (d) => d.toISOString().slice(0, 10);
  return { since: f(ini), until: f(hoy), corte: f(new Date(hoy.getTime() - MAX_DIAS * 86400000)) };
}

// Une lo nuevo con lo guardado: las entidades se actualizan por id y las filas anteriores a "since" se conservan.
function unir(old, nu, since, corte) {
  const sMD = since.slice(5), cMD = corte.slice(0, 4) === since.slice(0, 4) ? corte.slice(5) : "00-00";
  const ent = (k) => { const by = new Map(); ((old && old[k]) || []).forEach((x) => by.set(x.id, x)); nu[k].forEach((x) => by.set(x.id, x)); return [...by.values()]; };
  const fil = (k) => ((old && old[k]) || []).filter((r) => r[0] < sMD && r[0] >= cMD).concat(nu[k]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const desde = old && old.desde && old.desde < since ? old.desde : since;
  return { desde: desde < corte ? corte : desde, campanas: ent("campanas"), conjuntos: ent("conjuntos"), anuncios: ent("anuncios"), filasCamp: fil("filasCamp"), filasConj: fil("filasConj"), filasAnun: fil("filasAnun") };
}

// Lee todo lo guardado: { meta, cuentas }. Acepta el formato viejo (todo dentro de "cur"), que no trae historia.
async function leer() {
  const flat = (await redis(["HGETALL", "ec:metalive"])) || [];
  let meta = null; const cuentas = {};
  for (let i = 0; i < flat.length; i += 2) {
    try {
      if (flat[i] === "cur") meta = JSON.parse(flat[i + 1]);
      else if (flat[i].slice(0, 2) === "c:") cuentas[flat[i].slice(2)] = JSON.parse(flat[i + 1]);
    } catch (e) {}
  }
  if (meta && meta.cuentas) delete meta.cuentas;
  return { meta, cuentas };
}
function salida(meta, cuentas) {
  if (!meta && !Object.keys(cuentas).length) return null;
  const out = Object.assign({}, meta, { cuentas: {} });
  Object.keys(cuentas).forEach((k) => { const c = Object.assign({}, cuentas[k]); c.desde = String(c.desde || "").slice(5); out.cuentas[k] = c; });
  return out;
}

// Moneda real de la cuenta (por defecto quetzales) y tasa GTQ→PEN para mostrar el equivalente en soles junto a cada monto.
async function monedaCta(id) {
  try { const j = await (await fetch("https://graph.facebook.com/" + GV + "/act_" + id + "?fields=currency,name&access_token=" + MTOKEN, { signal: AbortSignal.timeout(8000) })).json(); return { cur: j.currency || "GTQ", nombre: j.name || "" }; } catch (e) { return { cur: "GTQ", nombre: "" }; }
}
async function tasaPEN() {
  try { const j = await (await fetch("https://open.er-api.com/v6/latest/GTQ", { signal: AbortSignal.timeout(6000) })).json(); if (j && j.rates && j.rates.PEN > 0) return j.rates.PEN; } catch (e) {}
  return 0.4504;
}
function dinero(v, cur, t) {
  const n = (+v || 0).toFixed(2);
  if (cur === "GTQ") return "Q " + n + " (≈ S/ " + (v * t).toFixed(2) + ")";
  if (cur === "PEN") return "S/ " + n + " (≈ Q " + (v / t).toFixed(2) + ")";
  return cur + " " + n;
}
// Alertas al celular (montos en la moneda de la cuenta, con su equivalente en soles/quetzales): anuncio ACTIVO con 8 gastados y 0 compras, costo por conversación mayor a 1 y CTR bajo.
const LIM_APAGAR_Q = 30; // aviso aparte: anuncio ACTIVO que ya gastó 30 quetzales desde que se activó, para decidir si se apaga
const LIM_GASTO = 8, LIM_CONV = 1, LIM_CTR = 0.8, MIN_IMP = 1000; // CTR de enlace por debajo de 0,8 % con al menos 1.000 impresiones
async function alertar(cuentas) {
  const visto = {};
  const flat = (await redis(["HGETALL", "ec:metaalert"])) || [];
  for (let i = 0; i < flat.length; i += 2) visto[flat[i]] = parseFloat(flat[i + 1]) || 0;
  const upd = [], B = {};
  const t = await tasaPEN(), MON = {};
  await Promise.all(Object.keys(cuentas).map(async (cid) => { MON[cid] = await monedaCta(cid); }));
  Object.keys(cuentas).forEach((cid) => {
    const L = cuentas[cid], cur = (MON[cid] && MON[cid].cur) || "GTQ";
    const b = B[cid] = { A: [], AA: [], C: [], CA: [], R: [], RA: [], P: [], PA: [] };
    const limP = cur === "GTQ" ? LIM_APAGAR_Q : cur === "PEN" ? LIM_APAGAR_Q * t : 0;
    const activo = {};
    L.anuncios.forEach((a) => { if (a.estado === "ACTIVE") activo[a.id] = a.nombre; });
    (L.acum || []).forEach((x) => {
      const nom = activo[x.id];
      if (!nom) return;
      if (limP > 0 && x.sp >= limP) {
        const k = "P:" + x.id;
        if (visto[k] === undefined || x.sp >= visto[k] + limP) { b.P.push("«" + nom + "»: gastó " + dinero(x.sp, cur, t) + " desde que se activó · " + (x.pu || 0) + (x.pu === 1 ? " compra" : " compras") + " · ¿lo apagas?"); b.PA.push({ id: x.id, cid }); upd.push(k, x.sp); }
      }
      if (x.pu === 0 && x.sp >= LIM_GASTO) {
        const k = "A:" + x.id;
        if (visto[k] === undefined || x.sp >= visto[k] + 4) { b.A.push("«" + nom + "»: " + dinero(x.sp, cur, t) + " gastados, 0 compras"); b.AA.push({ id: x.id, cid }); upd.push(k, x.sp); }
      }
      if (x.cv >= 1 && x.sp >= 2 && x.sp / x.cv > LIM_CONV) {
        const c = x.sp / x.cv, k = "C:" + x.id;
        if (visto[k] === undefined || c >= visto[k] + 0.5) { b.C.push("«" + nom + "»: " + dinero(c, cur, t) + " por conversación (" + x.cv + " conv., gastó " + dinero(x.sp, cur, t) + ")"); b.CA.push({ id: x.id, cid }); upd.push(k, c.toFixed(2)); }
      }
      if ((x.im || 0) >= MIN_IMP) {
        const ctr = (x.ck || 0) / x.im * 100, k = "R:" + x.id;
        if (ctr < LIM_CTR && (visto[k] === undefined || ctr <= visto[k] - 0.2)) { b.R.push("«" + nom + "»: CTR " + ctr.toFixed(2) + "% (" + x.im + " impr., " + (x.ck || 0) + " clics, gastó " + dinero(x.sp, cur, t) + ")"); b.RA.push({ id: x.id, cid }); upd.push(k, ctr.toFixed(2)); }
      }
    });
  });
  const avisos = [];
  Object.keys(B).forEach((cid) => {
    const b = B[cid], cuenta = (MON[cid] && MON[cid].nombre) || ("Cuenta " + cid);
    if (b.P.length) avisos.push({ kind: "apagar", cuenta, titulo: "Apaga: " + b.P.length + (b.P.length === 1 ? " anuncio ya gastó" : " anuncios ya gastaron") + " Q " + LIM_APAGAR_Q + " activos", lineas: b.P, ads: b.PA });
    if (b.A.length) avisos.push({ kind: "gasto", cuenta, titulo: "Meta: gasto sin ventas (" + b.A.length + ")", lineas: b.A, ads: b.AA });
    if (b.C.length) avisos.push({ kind: "conv", cuenta, titulo: "Meta: costo por conversación alto (" + b.C.length + ")", lineas: b.C, ads: b.CA });
    if (b.R.length) avisos.push({ kind: "ctr", cuenta, titulo: "Meta: CTR bajo, menos de 0,8 % (" + b.R.length + ")", lineas: b.R, ads: b.RA });
  });
  for (const av of avisos) {
    const ts = Date.now();
    const id = "m" + ts.toString(36) + crypto.randomBytes(2).toString("hex");
    const doc = { ts, tipo: "alerta", kind: av.kind, cuenta: av.cuenta, titulo: av.titulo, texto: (av.cuenta + " — " + av.lineas.slice(0, 3).join(" · ")).slice(0, 400), lineas: av.lineas.slice(0, 40), ads: (av.ads || []).slice(0, 40) };
    await redis(["HSET", "ec:alertas", id, JSON.stringify(doc)]);
    try { await Promise.race([push.enviar({ id, ...doc }), new Promise((r) => setTimeout(r, 8000))]); } catch (e) {}
  }
  for (let i = 0; i < upd.length; i += 2) await redis(["HSET", "ec:metaalert", upd[i], String(upd[i + 1])]);
  return avisos.length;
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  const send = (code, obj) => { res.statusCode = code; res.end(JSON.stringify(obj)); };
  const bearer = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const cron = !!process.env.CRON_SECRET && igual(bearer, process.env.CRON_SECRET);
  if (!cron) {
    let s = null;
    try { s = session(req); } catch (e) { return send(500, { error: "config" }); }
    if (!s) return send(401, { error: "auth" });
  }
  if (!URL_ || !TOKEN) return send(503, { error: "Falta conectar la base (Upstash Redis) en Vercel." });
  const q = req.query || Object.fromEntries(new URL(req.url, "http://x").searchParams);
  if (q.diag === "1") { try { return send(200, { ok: true, diag: await diagnostico() }); } catch (e) { return send(200, { ok: false, error: "diag", detalle: String(e.message || e).slice(0, 200) }); } }
  try {
    const g = await leer();
    const cur = salida(g.meta, g.cuentas);
    const quiere = cron || q.refresh === "1";
    if (!quiere || (!cron && g.meta && Object.keys(g.cuentas).length && Date.now() - g.meta.ts < (q.force === "1" ? FORCE_MS : MIN_MS))) return send(200, { ok: true, cur, sin_token: !MTOKEN });
    if (!MTOKEN) return send(200, { ok: false, error: "Falta META_ACCESS_TOKEN en Vercel.", cur, sin_token: true });
    const { since, until, corte } = fechas();
    const nuevas = {}, fallas = {};
    // Todas las cuentas a la vez. La que aún no tiene historia arranca desde BASE para no dejar días sin datos.
    await Promise.all(CUENTAS.map(async (id) => {
      const old = g.cuentas[id];
      const desde = old && old.desde ? since : (BASE > corte ? BASE : corte);
      try { nuevas[id] = { desde, datos: await cuenta(id, desde, until) }; } catch (e) { fallas[id] = String(e.message || e).slice(0, 200); }
    }));
    if (!Object.keys(nuevas).length) {
      const motivo = Object.keys(fallas).map((k) => fallas[k]).join(" | ").slice(0, 300);
      return send(200, { ok: false, error: "meta", detalle: motivo || "Meta no devolvió datos", cur });
    }
    const paraAlertas = {};
    for (const id of Object.keys(nuevas)) {
      const n = nuevas[id];
      paraAlertas[id] = n.datos;
      const u = unir(g.cuentas[id], n.datos, n.desde, corte);
      g.cuentas[id] = u;
      await redis(["HSET", "ec:metalive", "c:" + id, JSON.stringify(u)]);
    }
    const meta = { ts: Date.now(), since: since.slice(5), until, fallas };
    await redis(["HSET", "ec:metalive", "cur", JSON.stringify(meta)]);
    let avisos = 0;
    try { avisos = await alertar(paraAlertas); } catch (e) {}
    return send(200, { ok: true, cur: salida(meta, g.cuentas), avisos });
  } catch (e) {
    let cur = null;
    try { const g2 = await leer(); cur = salida(g2.meta, g2.cuentas); } catch (e2) {}
    return send(200, { ok: false, error: "meta", detalle: String(e.message || e).slice(0, 200), cur });
  }
};
