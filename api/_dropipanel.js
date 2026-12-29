// Lógica del panel "Dropi" (portada de panel_server.py). Solo la usa api/dropi.js (GET ?a=data | ?a=prov).
// El token vive en DROPI_TOKEN (variable de Vercel) y nunca sale al navegador.
// Los datos de clientes se piden a Dropi en cada consulta y NO se guardan; solo se guarda el directorio de proveedores.
const BASE = (process.env.DROPI_API_BASE || "https://api.dropi.gt").replace(/\/+$/, "");
const RURL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const RTOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

const DELIVERED = ["ENTREGADO"];
const RETURNED = ["DEVOLUCION", "DEVOLUCION RECIBIDA", "DEVOLUCION_RECIBIDA", "DEVUELTO"];
const CANCELLED = ["CANCELADO", "ANULADO"];
const CACHE_TTL = 90 * 1000;
const PAGE = 100, MAX_PAGES = 40; // hasta 4.000 pedidos
const WH_TTL = 6 * 3600 * 1000;
// Dos cuentas de Dropi: cada una con su token (DROPI_TOKEN y DROPI_TOKEN_2), su caché y sus ajustes guardados aparte.
const { AsyncLocalStorage } = require("async_hooks");
const ALS = new AsyncLocalStorage();
const RQ = new AsyncLocalStorage();   // cuántas llamadas a Dropi hace cada petición del panel
// Cuenta cada llamada real a Dropi (por petición y por minuto) y guarda el límite que Dropi informe en sus cabeceras.
function tick(r) {
  try {
    const q = RQ.getStore(); if (q) q.n++;
    const st = S(), t = Date.now();
    st.LOG = (st.LOG || []).filter((x) => t - x < 60000); st.LOG.push(t);
    const h = r && r.headers && typeof r.headers.get === "function" ? r.headers : null;
    if (h) { const lim = h.get("x-ratelimit-limit"), rem = h.get("x-ratelimit-remaining"); if (lim != null || rem != null) st.RL = { lim: parseInt(lim) || null, rem: rem != null ? parseInt(rem) : null, t }; }
    if (r && r.status === 429) st.R429 = t;
  } catch (e) {}
}
const mk = (n) => ({ n, suf: n === 1 ? "" : String(n), env: n === 1 ? "DROPI_TOKEN" : "DROPI_TOKEN_" + n,
  base: (process.env[n === 1 ? "DROPI_API_BASE" : "DROPI_API_BASE_" + n] || (n === 3 ? "https://api.dropi.co" : n === 5 ? "https://api.dropi.pa" : BASE)).replace(/\/+$/, ""),
  RAW: { t: 0, orders: null }, WH: new Map(), TELC: new Map(), FAVC: null });
const CTAS = { 1: mk(1), 2: mk(2), 3: mk(3), 4: mk(4), 5: mk(5) }; // 3 = Dropi Colombia (DROPI_TOKEN_3, api.dropi.co); 4 = cuarta cuenta (DROPI_TOKEN_4); 5 = Dropi Panamá (DROPI_TOKEN_5, api.dropi.pa por defecto; se cambia con DROPI_API_BASE_5)
const esCO = () => { try { return new URL(S().base).hostname.endsWith(".co"); } catch (e) { return false; } };
const S = () => ALS.getStore() || CTAS[1];

const num = (x) => { const n = parseFloat(x); return isFinite(n) ? n : 0; };
const r2 = (n) => Math.round(n * 100) / 100;
const r1 = (n) => Math.round(n * 10) / 10;

// Huella del cliente: historial de TODOS los pedidos que vienen del mismo teléfono (últimos 100 de la cuenta de Dropi).
const phoneKey = (p) => { const d = String(p || "").replace(/\D/g, ""); return d.length >= 8 ? d.slice(-8) : ""; };

function groupOf(status) {
  const s = String(status || "").toUpperCase();
  if (DELIVERED.includes(s)) return "entregado";
  if (RETURNED.includes(s)) return "devolucion";
  // Colombia: las transportadoras usan más variantes de estado (devolución en tránsito, rechazado, etc.).
  if (esCO() && (/^DEVOLUC/.test(s) || s === "RECHAZADO" || s === "REHUSADO")) return "devolucion";
  if (esCO() && (s === "GUIA_ANULADA" || s === "ANULADA" || s === "ERROR_GENERANDO_GUIA")) return "cancelado";
  if (CANCELLED.includes(s)) return "cancelado";
  if (s.includes("INCIDENCIA") || s.includes("NOVEDAD")) return "novedad";
  return "proceso";
}

async function dropi(path, timeoutMs, noWait) {
  const token = process.env[S().env];
  if (!token) { const e = new Error("Falta la variable " + S().env + " en Vercel."); e.code = 503; throw e; }
  const heads = [{ Authorization: "Bearer " + token }, { "dropi-integration-key": token }];
  let last = 0;
  { const st0 = S(), falta = st0.R429 ? 8000 - (Date.now() - st0.R429) : 0; // Dropi acaba de limitar: no gastar más consultas hasta que pase un rato
    if (falta > 0) { const e = new Error("Dropi limita a 50 consultas por minuto. Espera " + Math.ceil(falta / 1000) + " s y vuelve a intentar."); e.code = 429; e.retry = Math.ceil(falta / 1000); throw e; } }
  for (const h of heads) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs || 15000);
    try {
      const r = await fetch(S().base + path, { headers: Object.assign({ Accept: "application/json" }, h), signal: ctl.signal }); tick(r);
      last = r.status;
      if (r.status === 429) {
        const w = Math.min(8, parseInt(r.headers.get("retry-after")) || 4);
        if (!noWait) { await new Promise((ok) => setTimeout(ok, w * 1000)); const r2 = await fetch(S().base + path, { headers: Object.assign({ Accept: "application/json" }, h), signal: AbortSignal.timeout(timeoutMs || 15000) }); tick(r2); if (r2.ok) return await r2.json(); }
        const e = new Error("Dropi limita a 50 consultas por minuto. Espera " + w + " s y vuelve a intentar."); e.code = 429; e.retry = w; throw e;
      }
      if (r.status === 401 || r.status === 403) continue;
      if (!r.ok) { const e = new Error("Dropi respondió HTTP " + r.status); e.code = 502; throw e; }
      return await r.json();
    } finally { clearTimeout(t); }
  }
  const e = new Error("Dropi rechazó el token (HTTP " + last + ")."); e.code = 502; throw e;
}

// Igual que dropi() pero con POST y cuerpo JSON (catálogo de productos de la API de integraciones).
async function dropiPost(path, body, timeoutMs, noWait) {
  const token = process.env[S().env];
  if (!token) { const e = new Error("Falta la variable " + S().env + " en Vercel."); e.code = 503; throw e; }
  const heads = [{ "dropi-integration-key": token }, { Authorization: "Bearer " + token }];
  let last = 0;
  for (const h of heads) {
    let r;
    // Dropi limita las consultas por minuto (HTTP 429): se espera el tiempo que pide y se reintenta hasta 3 veces
    for (let i = 0; i < 4; i++) {
      r = await fetch(S().base + path, { method: "POST", headers: Object.assign({ Accept: "application/json", "Content-Type": "application/json" }, h), body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs || 15000) }); tick(r);
      if (r.status !== 429) break;
      if (i < 3 && !noWait) await new Promise((ok) => setTimeout(ok, Math.min(4, parseInt(r.headers.get("retry-after")) || (i + 1)) * 1000)); else if (noWait) break;
    }
    last = r.status;
    if (r.status === 401 || r.status === 403) continue;
    if (r.status === 429) { const e = new Error("Dropi está limitando las consultas (muchas en un minuto). Espera unos segundos y vuelve a buscar."); e.code = 429; e.retry = 8; throw e; }
    if (!r.ok) { const e = new Error("Dropi respondió HTTP " + r.status + " al pedir los productos."); e.code = 502; throw e; }
    return await r.json();
  }
  const e = new Error("Dropi no deja leer los productos con este token (HTTP " + last + ")."); e.code = 502; throw e;
}

// Productos FAVORITOS de la cuenta: catálogo de Dropi filtrado con favorite=true. Si Dropi ignora el filtro (devuelve lo mismo
// que sin él) no se muestra nada, para no hacer pasar por favoritos productos que no lo son.
// Busca el teléfono del PROVEEDOR dentro de un producto: en su usuario, su bodega o su tienda (nunca datos de compradores).
const TEL_K = /^(phone|cellphone|cell_phone|mobile|whatsapp|whatsapp_number|telefono|celular|phone_number|contact_phone)$/i;
function telProv(r) {
  const limpio = (v) => { const d = String(v == null ? "" : v).replace(/[^\d+]/g, ""); return d.replace(/\D/g, "").length >= 8 ? d.slice(0, 20) : ""; };
  const mira = (o, d) => {
    if (!o || typeof o !== "object" || d > 3) return "";
    for (const k of Object.keys(o)) { if (TEL_K.test(k)) { const t = limpio(o[k]); if (t) return t; } }
    for (const k of Object.keys(o)) { const v = o[k]; if (v && typeof v === "object") { const t = mira(Array.isArray(v) ? v[0] : v, d + 1); if (t) return t; } }
    return "";
  };
  for (const k of ["user", "supplier", "provider", "store", "warehouse", "warehouses", "warehouse_product", "user_warehouse"]) {
    const v = r && r[k]; if (!v) continue;
    const t = mira(Array.isArray(v) ? v[0] : v, 0); if (t) return t;
  }
  return "";
}
// Nombres del proveedor de un producto: primero el del usuario proveedor ("Provider" en Dropi) y después tienda o marca.
function nomProv(r, u) {
  const out = [];
  const add = (v) => { v = String(v == null ? "" : v).trim().slice(0, 80); if (v && v.length > 1 && !/^\d+$/.test(v) && out.map((x) => x.toLowerCase()).indexOf(v.toLowerCase()) < 0) out.push(v); };
  [u.name, u.store_name, u.business_name, u.company, u.company_name, u.username, r.supplier_name, r.provider_name, r.provider, r.store_name, r.brand && (r.brand.name || r.brand), r.private_label && (r.private_label.name || r.private_label)].forEach((v) => { if (typeof v === "string" || typeof v === "number") add(v); });
  return out.length ? out : [""];
}

async function favoritos(lite) {
  const st = S(), TELC = st.TELC;
  if (st.FAVC && Date.now() - st.FAVC.t < 5 * 60 * 1000 && (lite || !st.FAVC.lite)) return st.FAVC.v;
  const base = { pageSize: 50, startData: 0, no_count: true, order_by: "id", order_type: "desc", keywords: "", privated_product: false, userVerified: false };
  const filas = (j) => { const o = j && (j.objects || j.data || j.products); return Array.isArray(o) ? o : (o && Array.isArray(o.data) ? o.data : []); };
  const out = [], vistos = new Set();
  let primera = null;
  for (let p = 0; p < 10; p++) {
    const L = filas(await dropiPost("/integrations/products/index", Object.assign({}, base, { favorite: true, startData: p * 50 })));
    if (p === 0) primera = L.map((x) => x && x.id).join(",");
    let nuevos = 0;
    for (const r of L) {
      if (!r || r.id == null || !r.name || vistos.has(r.id)) continue;
      vistos.add(r.id); nuevos++;
      const u = (r.user && typeof r.user === "object" ? r.user : null) || {};
      const cat = Array.isArray(r.categories) && r.categories[0] ? r.categories[0].name || "" : "";
      const st = Array.isArray(r.warehouse_product) ? r.warehouse_product.reduce((a, w) => a + (num(w.stock) || 0), 0) : r.stock;
      out.push({ id: String(r.id), n: String(r.name).slice(0, 120), prov: nomProv(r, u)[0], alt: nomProv(r, u).slice(1).join(" · ").slice(0, 120), sid: String(u.id != null ? u.id : r.user_id != null ? r.user_id : ""), tel: telProv(r), cat: String(cat).slice(0, 40), costo: num(r.sale_price), sug: num(r.suggested_price), stock: st == null ? null : num(st), pr: mapProd(r) });
    }
    if (L.length < 50 || !nuevos) break;
  }
  // A los que no traen teléfono en la lista se les mira el detalle del producto (máx. 60, de 6 en 6, con caché).
  // Un mismo proveedor comparte número: lo que se encuentra en un producto sirve para los demás del mismo proveedor.
  const porProv = new Map();
  out.forEach((f) => { if (f.tel && f.sid) porProv.set(f.sid, f.tel); });
  const faltan = lite ? [] : out.filter((f) => !f.tel && !(f.sid && porProv.has(f.sid)) && !TELC.has(f.id)).slice(0, 60);
  for (let i = 0; i < faltan.length; i += 6) {
    await Promise.all(faltan.slice(i, i + 6).map(async (f) => {
      if (f.sid && porProv.has(f.sid)) return;
      try {
        const j = await dropi("/integrations/products/" + encodeURIComponent(f.id), 8000);
        const t = telProv((j && (j.objects || j.data || j.product)) || j || {});
        TELC.set(f.id, t); if (t && f.sid) porProv.set(f.sid, t);
      } catch (e) { TELC.set(f.id, ""); }
    }));
  }
  out.forEach((f) => { if (!f.tel) f.tel = (f.sid && porProv.get(f.sid)) || TELC.get(f.id) || ""; });
  let v = { ok: true, favs: out, conTel: out.filter((f) => f.tel).length };
  if (out.length) {
    const sin = filas(await dropiPost("/integrations/products/index", Object.assign({}, base, { favorite: false }))).map((x) => x && x.id).join(",");
    if (sin && sin === primera) v = { ok: false, favs: [], motivo: "Dropi no filtra los favoritos con este token: devuelve el catálogo completo." };
  }
  st.FAVC = { t: Date.now(), v, lite: !!lite };
  return v;
}

// Trae TODOS los pedidos de la cuenta: pide de 100 en 100 con start=0,100,200... y se detiene cuando ya no llegan pedidos nuevos
// (si Dropi ignorara "start", la segunda página repite los mismos pedidos y ahí se corta: quedan los últimos 100).
async function getRaw() {
  const now = Date.now();
  const st = S();
  if (st.RAW.orders && now - st.RAW.t < CACHE_TTL) return st.RAW.orders;
  const all = [], seen = new Set();
  let pages = 0;
  for (let i = 0; i < MAX_PAGES; i++) {
    const j = await dropi("/integrations/orders/myorders?result_number=" + PAGE + (i ? "&start=" + i * PAGE : ""), 20000);
    const objs = (j && j.objects) || [];
    let nuevos = 0;
    for (const x of objs) { const k = String(x.id); if (!seen.has(k)) { seen.add(k); all.push(x); nuevos++; } }
    pages++;
    if (!nuevos || objs.length < PAGE) break;
  }
  st.RAW = { t: now, orders: all, pages };
  return st.RAW.orders;
}

async function warehouseInfo(wid, sampleOrderId) {
  const now = Date.now();
  const WH = S().WH;
  const c = WH.get(wid);
  if (c && now - c.t < WH_TTL) return c;
  let out;
  try {
    const j = await dropi("/integrations/orders/myorders/" + encodeURIComponent(sampleOrderId), 8000);
    const wh = (j && j.objects && j.objects.warehouse) || {};
    const city = wh.city && typeof wh.city === "object" ? wh.city.name : "";
    out = { name: wh.name || "", phone: String(wh.phone || ""), city: city || "", t: now };
  } catch (e) {
    out = c || { name: "", phone: "", city: "", t: now - WH_TTL + 300000 }; // reintenta en 5 min
  }
  WH.set(wid, out);
  return out;
}

function orderCost(x) {
  let c = 0;
  for (const d of x.orderdetails || []) {
    const p = d.product || {};
    c += num(p.sale_price) * (num(d.quantity) || 1);
  }
  return c;
}
const orderUtil = (x) => num(x.total_order) - orderCost(x) - num(x.shipping_amount);

function ts(s) {
  const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
}
function ddays(a, b) {
  const x = ts(a), y = ts(b);
  return x == null || y == null ? null : Math.floor((y - x) / 86400000);
}
// Canal del pedido: formulario web (Shopify), bot de Chatea Pro o manual. Dropi no trae un campo único: se busca en los textos cortos del pedido.
function canalDe(x) {
  let ch = x.shop_order_number ? "SHOPIFY" : "";
  for (const k of Object.keys(x)) {
    const v = x[k];
    if (typeof v !== "string" || v.length > 80) continue;
    if (/chatea/i.test(v)) return "CHATEA";
    if (!ch && /shopify/i.test(v)) ch = "SHOPIFY";
  }
  return ch;
}
function orderMovs(x) {
  const out = [];
  // Cada transportadora trae sus movimientos en su propio campo (servientrega_movements, coordinadora_movements, ...).
  for (const k of Object.keys(x)) {
    if (!/_movements$/.test(k) || !Array.isArray(x[k])) continue;
    for (const m of x[k]) if (m && typeof m === "object") out.push({ n: m.nom_mov || m.name || m.description || m.status || "—", d: m.created_at || m.date || "" });
  }
  out.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  return out;
}
const dOf = (x) => String(x.created_at || "").slice(0, 10);
const avg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const cnt = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]);

async function build(dFrom, dTo) {
  const t0 = Date.now();
  const raw = await getRaw();
  const dates = raw.map(dOf).filter(Boolean).sort();
  const dmin = dates[0] || "", dmax = dates[dates.length - 1] || "";
  let f, t, o;
  if (dFrom || dTo) {
    f = dFrom || dmin; t = dTo || dmax;
    o = raw.filter((x) => dOf(x) && f <= dOf(x) && dOf(x) <= t);
  } else { f = dmin; t = dmax; o = raw.slice(); }

  const orders = [], carriers = new Map(), crev = new Map(), cutil = new Map(), cdias = new Map();
  const statusCt = new Map(), deptCt = new Map(), prodQty = new Map(), prodOrd = new Map(), gCt = new Map();
  const zones = new Map(), trend = new Map(), diasAll = [];
  let revenue = 0, utilEnt = 0, ventaEnt = 0, costoEnt = 0, porCobrar = 0, enTransito = 0, perdidaDevol = 0;

  for (const x of o) {
    const st = x.status || "—";
    const g = groupOf(st);
    const dc = x.distribution_company;
    const carrier = (dc && typeof dc === "object" ? dc.name : null) || x.shipping_company || "—";
    const dept = typeof x.state === "string" && x.state ? x.state : "—";
    const tot = num(x.total_order);
    const util = r2(orderUtil(x));
    const dia = g === "entregado" ? ddays(x.created_at, x.updated_at) : null;
    revenue += tot; cnt(gCt, g); cnt(statusCt, st); cnt(deptCt, dept);
    if (!carriers.has(carrier)) carriers.set(carrier, { total: 0, entregado: 0, devolucion: 0, cancelado: 0, novedad: 0, proceso: 0 });
    const c = carriers.get(carrier); c[g]++; c.total++;
    crev.set(carrier, (crev.get(carrier) || 0) + tot);
    if (g === "entregado") {
      utilEnt += util; ventaEnt += tot; costoEnt += orderCost(x);
      cutil.set(carrier, (cutil.get(carrier) || 0) + util);
      if (dia != null && dia >= 0) { if (!cdias.has(carrier)) cdias.set(carrier, []); cdias.get(carrier).push(dia); diasAll.push(dia); }
    }
    if (g === "proceso") { porCobrar += tot; enTransito++; }
    if (g === "devolucion") perdidaDevol += num(x.shipping_amount);
    if (!zones.has(dept)) zones.set(dept, { total: 0, entregado: 0, devolucion: 0, cancelado: 0, novedad: 0, proceso: 0, revenue: 0, util: 0, dias: [] });
    const z = zones.get(dept); z.total++; z[g]++; z.revenue += tot;
    if (g === "entregado") z.util += util;
    if (dia != null && dia >= 0) z.dias.push(dia);
    const day = dOf(x);
    if (day) {
      if (!trend.has(day)) trend.set(day, { pedidos: 0, recaudo: 0, utilidad: 0 });
      const tr = trend.get(day); tr.pedidos++; tr.recaudo += tot; tr.utilidad += g === "entregado" ? util : 0;
    }
    const seen = new Set();
    for (const det of x.orderdetails || []) {
      const p = det.product || {};
      const pname = (p && p.name) || "Producto";
      cnt(prodQty, pname, parseInt(num(det.quantity)) || 1);
      if (!seen.has(pname)) { cnt(prodOrd, pname); seen.add(pname); }
    }
    orders.push({
      id: x.id, status: st, group: g, carrier,
      name: ((x.name || "") + " " + (x.surname || "")).trim(),
      city: x.city, dept, total: tot, date: x.created_at,
      guia: x.shipping_guide || "", guiaPath: x.guia_urls3 || "",
      supplierId: x.supplier_id, warehouseId: x.warehouse_id,
      clientPhone: x.phone || "", dir: String(x.dir || x.address || x.direccion || x.direction || x.client_address || "").replace(/\s+/g, " ").trim().slice(0, 200), hk: phoneKey(x.phone), prod: (x.orderdetails || []).slice(0, 2).map((d) => (d.product && d.product.name) || "Producto").join(" + "), pid: (x.orderdetails || []).map((d) => String(d.product_id != null ? d.product_id : (d.product && d.product.id) != null ? d.product.id : "")).filter(Boolean).join(","), pnames: (x.orderdetails || []).map((d) => (d.product && d.product.name) || "").filter(Boolean).join(" | ").slice(0, 200), upd: x.updated_at || "", inv: x.invoiced == null ? null : !!x.invoiced, util, dias: dia, mov: orderMovs(x),
      fl: r2(num(x.shipping_amount)), rt: String(x.rate_type || ""), so: String(x.shop_order_number || ""), ch: canalDe(x), car: carrier,
    });
  }

  const total = o.length || 1;
  const carList = [];
  for (const [name, c] of carriers) {
    const fin = c.entregado + c.devolucion + c.cancelado;
    const eff = fin ? Math.round((c.entregado / fin) * 100) : 0;
    const light = fin && eff >= 85 ? "green" : !fin || eff >= 70 ? "yellow" : "red";
    const d = cdias.get(name) || [];
    carList.push({
      name, total: c.total, entregado: c.entregado, devolucion: c.devolucion, cancelado: c.cancelado,
      novedad: c.novedad, proceso: c.proceso, devcan: c.devolucion + c.cancelado,
      revenue: r2(crev.get(name) || 0), utilidad: r2(cutil.get(name) || 0),
      entregaDias: d.length ? r1(avg(d)) : null, effectiveness: eff, light,
    });
  }
  carList.sort((a, b) => b.total - a.total);

  const statusList = top(statusCt).map(([k, v]) => ({ name: k, count: v, pct: r1((v / total) * 100), group: groupOf(k) }));
  const depts = top(deptCt).slice(0, 12).map(([k, v]) => ({ name: k, count: v }));
  const products = top(prodQty).slice(0, 10).map(([k, v]) => ({ name: k, qty: v, orders: prodOrd.get(k) || 0 }));

  const G = (k) => gCt.get(k) || 0;
  const finG = G("entregado") + G("devolucion") + G("cancelado");
  const kpis = {
    total: o.length, revenue: r2(revenue), avg: r2(revenue / (o.length || 1)),
    entregado: G("entregado"), devolucion: G("devolucion"), cancelado: G("cancelado"),
    proceso: G("proceso"), novedad: G("novedad"),
    deliveryRate: finG ? Math.round((G("entregado") / finG) * 100) : 0,
    returnRate: finG ? Math.round((G("devolucion") / finG) * 100) : 0,
    utilidad: r2(utilEnt), costoEnt: r2(costoEnt), ventaEnt: r2(ventaEnt),
    utilidadMargin: ventaEnt ? Math.round((utilEnt / ventaEnt) * 100) : 0,
    utilidadAvg: G("entregado") ? r2(utilEnt / G("entregado")) : 0,
    porCobrar: r2(porCobrar), enTransito, perdidaDevol: r2(perdidaDevol),
    entregaAvg: diasAll.length ? r1(avg(diasAll)) : 0, entregaMax: diasAll.length ? Math.max(...diasAll) : 0,
  };

  const zoneList = [];
  for (const [name, z] of zones) {
    const fin = z.entregado + z.devolucion + z.cancelado;
    const eff = fin ? Math.round((z.entregado / fin) * 100) : 0;
    const devr = fin ? Math.round((z.devolucion / fin) * 100) : 0;
    const light = fin && devr < 15 ? "green" : !fin || devr <= 35 ? "yellow" : "red";
    zoneList.push({
      name, total: z.total, entregado: z.entregado, devolucion: z.devolucion, cancelado: z.cancelado,
      proceso: z.proceso, novedad: z.novedad, devRate: devr, effectiveness: eff, light,
      dias: z.dias.length ? r1(avg(z.dias)) : null, revenue: r2(z.revenue), util: r2(z.util),
    });
  }
  zoneList.sort((a, b) => b.devolucion - a.devolucion || b.total - a.total);
  const trendList = [...trend.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([d, v]) => ({ date: d, pedidos: v.pedidos, recaudo: r2(v.recaudo), utilidad: r2(v.utilidad) }));

  const suppCt = new Map();
  for (const od of orders) if (od.supplierId != null) cnt(suppCt, String(od.supplierId));
  const suppliers = top(suppCt).map(([id, n]) => ({ id, count: n }));

  // contacto por proveedor (bodega más usada), de TODOS los pedidos crudos
  const supWh = new Map(), whSample = new Map();
  for (const x of raw) {
    if (x.supplier_id == null || x.warehouse_id == null) continue;
    const sid = String(x.supplier_id);
    if (!supWh.has(sid)) supWh.set(sid, new Map());
    cnt(supWh.get(sid), x.warehouse_id);
    if (!whSample.has(x.warehouse_id)) whSample.set(x.warehouse_id, x.id);
  }
  await Promise.all([...whSample.keys()].map((w) => warehouseInfo(w, whSample.get(w))));
  const supplierInfo = {};
  for (const [sid, m] of supWh) {
    const whs = top(m).map(([wid, n]) => {
      const w = S().WH.get(wid) || {};
      return { id: wid, name: w.name || "", phone: w.phone || "", city: w.city || "", orders: n };
    });
    const mainW = whs[0] || {};
    supplierInfo[sid] = { name: mainW.name || "", phone: mainW.phone || "", city: mainW.city || "", warehouses: whs };
  }
  // catálogo: TODOS los productos de todos los pedidos (sin importar las fechas elegidas) con su proveedor más frecuente
  const cat = new Map();
  for (const x of raw) {
    for (const det of x.orderdetails || []) {
      const n = String((det && det.product && det.product.name) || "").trim();
      if (!n) continue;
      const c = cat.get(n) || { c: 0, s: new Map() };
      c.c++; if (x.supplier_id != null) cnt(c.s, String(x.supplier_id));
      cat.set(n, c);
    }
  }
  const catalogo = [...cat.entries()].map(([n, v]) => ({ n, c: v.c, sid: (top(v.s)[0] || [])[0] || "" })).sort((a, b) => b.c - a.c).slice(0, 400);
  const need = new Set(orders.map((x) => x.hk).filter(Boolean));
  const huella = {};
  for (const x of raw) {
    const k = phoneKey(x.phone);
    if (!k || !need.has(k)) continue;
    const h = huella[k] || (huella[k] = { n: 0, entregado: 0, devolucion: 0, cancelado: 0, proceso: 0, novedad: 0, total: 0, orders: [] });
    const g = groupOf(x.status);
    h.n++; h[g]++; h.total += num(x.total_order);
    const dc = x.distribution_company;
    h.orders.push({ id: x.id, d: String(x.created_at || "").slice(0, 10), st: x.status || "—", g, t: num(x.total_order), c: (dc && typeof dc === "object" ? dc.name : null) || x.shipping_company || "—", city: x.city || "" });
  }
  for (const k of Object.keys(huella)) { huella[k].total = r2(huella[k].total); huella[k].orders.sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0)); }
  return {
    huella, revisados: raw.length, paginas: S().RAW.pages || 1,
    updated: new Date().toISOString().slice(0, 19), ms: Date.now() - t0,
    range: { from: f, to: t, min: dmin, max: dmax, applied: !!(dFrom || dTo) },
    kpis, carriers: carList, statusList, depts, products, orders, suppliers, supplierInfo, catalogo, zones: zoneList, trend: trendList,
  };
}

async function redis(cmd) {
  const r = await fetch(RURL, { method: "POST", headers: { Authorization: "Bearer " + RTOK, "Content-Type": "application/json" }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(j.error || "redis " + r.status);
  return j.result;
}

const okDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : null);

// Huella digital de Dropi: lee el detalle del pedido y devuelve solo los campos que parezcan de huella/riesgo/historial del comprador
// (sin datos personales), más los nombres de campos que trae el pedido para poder ajustar la lectura.
const HUELLA_RE = /huella|finger|riesg|risk|recibe|reliab|score|comportam|buyer|comprador|historial|history|calific|etiqueta|label|nivel|level|frecuen/i;
const PII_RE = /phone|tel|name|surname|dir|address|email|mail|document|dni|nit|lat|lng|coord|notes|nota|comment/i;
function walk(o, path, out, keys, depth) {
  if (!o || typeof o !== "object" || depth > 4) return;
  for (const k of Object.keys(o)) {
    const v = o[k], p = path ? path + "." + k : k;
    if (depth <= 1) keys.push(p);
    if (HUELLA_RE.test(k) && !PII_RE.test(k)) {
      const t = JSON.stringify(v);
      if (t !== undefined && t.length < 600) { out.push({ campo: p, valor: v }); continue; }
    }
    if (v && typeof v === "object") walk(v, p, out, keys, depth + 1);
  }
}
async function huella(id) {
  const j = await dropi("/integrations/orders/myorders/" + encodeURIComponent(id), 15000);
  const ob = (j && j.objects) || {};
  const out = [], keys = [];
  walk(ob, "", out, keys, 0);
  return { campos: out.slice(0, 40), keys: keys.filter((k) => !PII_RE.test(k)).slice(0, 120) };
}

// Ganancia exacta por pedido (dropshipper_amount_to_win solo viene en el detalle) con la cuota de Dropi: 50 consultas por minuto por llave.
// Se guarda en la base (golden_gan) para no volver a pedirla. Devuelve lo que ya hay y cuántas faltan; el panel sigue pidiendo en tandas.
const walletNeto = (x) => (Array.isArray(x.history_wallet) ? x.history_wallet : []).reduce((a, w) => { const m = num(w.amount != null ? w.amount : w.value); const t = String(w.type || w.description || ""); return a + (/salida|retiro|egreso|debit|resta|descuento/i.test(t) ? -Math.abs(m) : m); }, 0);
async function golGanancia(ids, fin) {
  ids = [...new Set(ids.map(String).filter((x) => /^\d{1,12}$/.test(x)))].slice(0, 400);
  const key = "golden_gan" + S().suf, st = S();
  const vals = {};
  if (RURL && RTOK && ids.length) {
    const r = (await redis(["HMGET", key].concat(ids))) || [];
    r.forEach((v, i) => { if (v) { const p = String(v).split("|"); vals[ids[i]] = { g: num(p[0]), fl: num(p[1]), n: num(p[2]), t: num(p[3]) }; } });
  }
  const viejo = (id) => { const v = vals[id]; return !v || (!fin[id] && Date.now() - v.t > 6 * 3600 * 1000); };
  const falta = ids.filter(viejo);
  st.RATE = (st.RATE || []).filter((t) => Date.now() - t < 60000);
  let hechos = 0, retry = 0;
  const nuevos = [];
  for (const id of falta.slice(0, 40)) {
    if (st.RATE.length >= 45) { retry = Math.max(1, Math.ceil((60000 - (Date.now() - st.RATE[0])) / 1000)); break; }
    st.RATE.push(Date.now());
    try {
      const j = await dropi("/integrations/orders/myorders/" + id, 15000, true);
      const x = (j && (j.objects && !Array.isArray(j.objects) ? j.objects : Array.isArray(j.objects) ? j.objects[0] : j.object || j.data)) || j || {};
      const g = x.dropshipper_amount_to_win != null ? num(x.dropshipper_amount_to_win) : null;
      if (g == null) continue;
      const v = { g, fl: num(x.shipping_amount), n: walletNeto(x), t: Date.now() };
      vals[id] = v; nuevos.push(id, [v.g, v.fl, v.n, v.t].join("|")); hechos++;
    } catch (e) { if (e && e.code === 429) { retry = e.retry || 5; break; } }
  }
  if (nuevos.length && RURL && RTOK) { try { await redis(["HSET", key].concat(nuevos)); } catch (e) {} }
  const out = {}; ids.forEach((id) => { if (vals[id]) out[id] = [vals[id].g, vals[id].fl, vals[id].n]; });
  return { vals: out, faltan: ids.filter((id) => !vals[id]).length, retry };
}
// TRM del día (datos abiertos de Colombia), con caché de 6 horas.
let TRMC = null;
async function trm() {
  if (TRMC && Date.now() - TRMC.t < 6 * 3600 * 1000) return TRMC.v;
  try {
    const r = await fetch("https://www.datos.gov.co/resource/32sa-8pi3.json?$limit=1&$order=vigenciadesde%20DESC", { signal: AbortSignal.timeout(8000) });
    const j = await r.json();
    const v = { trm: num(j && j[0] && j[0].valor), desde: String((j && j[0] && j[0].vigenciadesde) || "").slice(0, 10) };
    if (v.trm > 0) { TRMC = { t: Date.now(), v }; return v; }
  } catch (e) {}
  return { trm: 0, desde: "", error: "No se pudo leer la TRM." };
}

// Detalle de un pedido para la trazabilidad del Panel Golden: guía, PDF, recorrido, historial de estados, bodega y dinero.
const GDET = new Map();
async function golDetalle(id) {
  const ck = S().n + ":" + id, hit = GDET.get(ck);
  if (hit && Date.now() - hit.t < 10 * 60 * 1000) return hit.v;
  const j = await dropi("/integrations/orders/myorders/" + id, 15000);
  const x = (j && (j.objects && !Array.isArray(j.objects) ? j.objects : Array.isArray(j.objects) ? j.objects[0] : j.object || j.data)) || j || {};
  const link = guiaLink(x);
  const movs = [];
  for (const k of Object.keys(x)) {
    if (!/_movements$/.test(k) || !Array.isArray(x[k])) continue;
    for (const m of x[k]) if (m && typeof m === "object") movs.push({ f: m.created_at || m.date || "", c: m.nom_mov || m.name || m.description || m.status || "—", e: m.evidence || m.evidencia || m.url || "" });
  }
  movs.sort((a, b) => (a.f < b.f ? -1 : 1));
  const hist = (Array.isArray(x.history) ? x.history : []).map((h) => ({ f: h.created_at || h.date || "", e: h.status || h.state || "", n: String(h.notes || h.note || h.observation || "").slice(0, 300), u: h.user_name || (h.user && (h.user.name || h.user.email_name)) || "", c: !!(h.chat_center || h.from_chat_center) })).sort((a, b) => (a.f < b.f ? -1 : 1));
  const bg = x.warehouse || x.bodega || {};
  const wallet = (Array.isArray(x.history_wallet) ? x.history_wallet : []).map((w) => ({ f: w.created_at || w.date || "", m: num(w.amount), t: String(w.type || w.description || "").slice(0, 80) }));
  const v = {
    id, guia: x.shipping_guide || "", transportadora: (x.distribution_company && x.distribution_company.name) || x.shipping_company || "",
    pdf: link || "", estado: x.status || "", recaudo: String(x.rate_type || ""), factura: x.invoiced == null ? null : !!x.invoiced,
    movs, hist, wallet,
    bodega: { n: bg.name || "", c: bg.city || bg.city_name || "", d: bg.address || "", t: bg.phone || bg.cellphone || "" },
    dinero: { total: num(x.total_order), flete: num(x.shipping_amount), ganancia: x.dropshipper_amount_to_win != null ? num(x.dropshipper_amount_to_win) : null, recaudo: num(x.amount_to_collect != null ? x.amount_to_collect : x.collected_amount) },
    faltan: ["mensajero", "código de trabajador"],
  };
  GDET.set(ck, { t: Date.now(), v });
  if (GDET.size > 300) GDET.delete(GDET.keys().next().value);
  return v;
}

// Responde GET ?a=data|prov|huella y POST ?a=prov. El login ya fue verificado por api/dropi.js.
// Nombres que el dueño le pone a cada cuenta y si su token ya está en Vercel (nunca se devuelve el token).
async function cuentas(req, send) {
  const def = { 1: "Dropi 1", 2: "Dropi 2", 3: "Dropi Colombia", 4: "Dropi 4", 5: "Dropi Panamá" };
  let names = {}, hide = null;
  if (RURL && RTOK) { try { names = JSON.parse((await redis(["HGET", "ec:settings", "dropinames"])) || "{}") || {}; } catch (e) {} }
  if (req.method === "POST") {
    if (!RURL || !RTOK) return send(503, { error: "Falta conectar la base (Upstash Redis)." });
    const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    if (b && Array.isArray(b.ocultas)) hide = b.ocultas.map((x) => parseInt(x)).filter((x) => x >= 1 && x <= 5);
    [1, 2, 3, 4, 5].forEach((n) => { if (b && typeof b[n] === "string") { const v = b[n].replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, 30); if (v) names[n] = v; else delete names[n]; } });
    await redis(["HSET", "ec:settings", "dropinames", JSON.stringify(names)]);
    if (hide) await redis(["HSET", "ec:settings", "dropihide", JSON.stringify([...new Set(hide)])]);
  }
  let ocultas = [];
  if (RURL && RTOK) { try { ocultas = JSON.parse((await redis(["HGET", "ec:settings", "dropihide"])) || "[]") || []; } catch (e) {} }
  const pais = {}; [1, 2, 3, 4, 5].forEach((n) => { try { { const hn = new URL(CTAS[n].base).hostname; pais[n] = hn.endsWith(".co") ? "CO" : hn.endsWith(".pa") ? "PA" : "GT"; } } catch (e) { pais[n] = "GT"; } });
  return send(200, { nombres: { 1: names[1] || def[1], 2: names[2] || def[2], 3: names[3] || def[3], 4: names[4] || def[4], 5: names[5] || def[5] }, conectada: { 1: !!process.env.DROPI_TOKEN, 2: !!process.env.DROPI_TOKEN_2, 3: !!process.env.DROPI_TOKEN_3, 4: !!process.env.DROPI_TOKEN_4, 5: !!process.env.DROPI_TOKEN_5 }, ocultas, pais });
}
// Enlace del archivo de la guía (PDF o imagen) que Dropi guarda en el pedido. Devuelve null si el pedido no trae ninguno.
const GUIA_KEYS = ["guia_urls3", "guia_url", "guia_urls", "guia_urls2", "guide_url", "shipping_guide_url", "label_url", "label", "sticker_url", "sticker", "guia_pdf", "pdf_guide"];
function guiaLink(x) {
  const pick = (v) => (Array.isArray(v) ? v.find((y) => typeof y === "string" && y.trim()) : typeof v === "string" ? v : "");
  let v = "";
  for (const k of GUIA_KEYS) { v = String(pick(x[k]) || "").trim(); if (v) break; }
  if (!v) for (const k of Object.keys(x)) { if (/(guia|guide|label|sticker).*(url|path|pdf)|(url|path|pdf).*(guia|guide|label|sticker)/i.test(k)) { v = String(pick(x[k]) || "").trim(); if (v) break; } }
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) return v;
  if (v.startsWith("//")) return "https:" + v;
  return "https://d39ru7awumhhs2.cloudfront.net/" + v.replace(/^\/+/, "");
}
const HOST_PRIV = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i;
// Baja el archivo de la guía desde Dropi y lo entrega al navegador (el token solo viaja a la propia API de Dropi).
async function guiaArchivo(req, send, res, id) {
  const raw = await getRaw();
  const x = raw.find((o) => String(o.id) === id);
  if (!x) return send(404, { error: "Pedido no encontrado en las últimas consultas." });
  const link = guiaLink(x);
  if (!link) {
    // Para saber dónde la guarda Dropi: solo nombres de campos relacionados y la forma del valor (nada de datos del cliente).
    const campos = Object.keys(x).filter((k) => /guia|guide|label|sticker|url|pdf|file|image|archivo/i.test(k)).slice(0, 25).map((k) => { const v = x[k]; return k + ": " + (v == null || v === "" ? "vacío" : Array.isArray(v) ? "lista de " + v.length : typeof v === "object" ? "objeto" : typeof v === "string" && /^https?:/i.test(v) ? "enlace" : typeof v); });
    return send(404, { error: "sin_guia_url", guia: x.shipping_guide || "", transportadora: (x.distribution_company && x.distribution_company.name) || x.shipping_company || "", campos });
  }
  let u;
  try { u = new URL(link); } catch (e) { return send(502, { error: "El enlace de la guía no es válido." }); }
  if (u.protocol !== "https:" || HOST_PRIV.test(u.hostname)) return send(502, { error: "El enlace de la guía no es seguro." });
  const hs = { Accept: "application/pdf,image/*,*/*" };
  const own = new URL(S().base).hostname === u.hostname;
  const token = process.env[S().env];
  if (own && token) hs.Authorization = "Bearer " + token;
  const r = await fetch(u, { headers: hs, signal: AbortSignal.timeout(15000) });
  if (!r.ok) return send(502, { error: "Dropi respondió HTTP " + r.status + " al pedir la guía." });
  if (HOST_PRIV.test(new URL(r.url || link).hostname)) return send(502, { error: "El enlace de la guía no es seguro." });
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > 8 * 1024 * 1024) return send(502, { error: "El archivo de la guía es demasiado grande." });
  const h4 = buf.subarray(0, 4);
  const ct = h4.toString("latin1") === "%PDF" ? "application/pdf" : h4[0] === 0x89 && h4[1] === 0x50 ? "image/png" : h4[0] === 0xff && h4[1] === 0xd8 ? "image/jpeg" : "";
  if (!ct) return send(502, { error: "Dropi no devolvió un PDF ni una imagen para esta guía." });
  const ext = ct === "application/pdf" ? "pdf" : ct === "image/png" ? "png" : "jpg";
  res.statusCode = 200;
  res.setHeader("Content-Type", ct);
  res.setHeader("Content-Disposition", 'inline; filename="guia-' + String(x.shipping_guide || id).replace(/[^\w-]/g, "") + "." + ext + '"');
  res.setHeader("Cache-Control", "no-store");
  res.end(buf);
}

// ---------- Subir pedidos a Dropi (pestaña "Subir pedidos" del Panel Golden) ----------
// Transportadoras y departamentos de Dropi Colombia (lista guardada: se usa si la API no devuelve la suya).
const CARR_CO = [[6, "VELOCES"], [2, "ENVIA"], [3, "INTERRAPIDISIMO"], [5, "COORDINADORA"], [7, "99MINUTOS"], [10, "TCC"], [13, "JAMV-DRIVE"], [17, "WIILOG"], [14, "DEROCHA-EXPRESS"]];
let st_ciu = null;
const CIU_OBJ = new Map();
const DEPT_CO = [{ id: 81, nombre: "AMAZONAS" }, { id: 13, nombre: "ANTIOQUIA" }, { id: 39, nombre: "ARAUCA" }, { id: 91, nombre: "ARCHIPIELAGO DE SAN ANDRES" }, { id: 22, nombre: "ATLANTICO" }, { id: 18, nombre: "BOLIVAR" }, { id: 15, nombre: "BOYACA" }, { id: 5, nombre: "CALDAS" }, { id: 38, nombre: "CAQUETA" }, { id: 7, nombre: "CASANARE" }, { id: 28, nombre: "CAUCA" }, { id: 4, nombre: "CESAR" }, { id: 54, nombre: "CHOCO" }, { id: 20, nombre: "CORDOBA" }, { id: 3, nombre: "CUNDINAMARCA" }, { id: 92, nombre: "GUAINIA" }, { id: 51, nombre: "GUAVIARE" }, { id: 49, nombre: "HUILA" }, { id: 9, nombre: "LA GUAJIRA" }, { id: 16, nombre: "MAGDALENA" }, { id: 1, nombre: "META" }, { id: 40, nombre: "NARIÑO" }, { id: 17, nombre: "NORTE DE SANTANDER" }, { id: 67, nombre: "PUTUMAYO" }, { id: 19, nombre: "QUINDIO" }, { id: 21, nombre: "RISARALDA" }, { id: 8, nombre: "SANTANDER" }, { id: 34, nombre: "SUCRE" }, { id: 11, nombre: "TOLIMA" }, { id: 12, nombre: "VALLE" }, { id: 64, nombre: "VAUPES" }, { id: 70, nombre: "VICHADA" }];
const spLimpia = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, n);
// Departamentos de la cuenta: Colombia usa la lista guardada; las demás (Guatemala, Panamá...) los leen de Dropi y los guardan 12 h.
async function deptList() {
  if (esCO()) return DEPT_CO;
  const st = S();
  if (st.DEPS && Date.now() - st.DEPS.t < 12 * 3600 * 1000) return st.DEPS.v;
  for (const path of ["/integrations/department", "/integrations/departments", "/integrations/department/index"]) {
    try {
      const j = await dropi(path, 9000, true);
      const o = Array.isArray(j) ? j : j && (j.objects || j.data || j.departments || j.items);
      const L = (Array.isArray(o) ? o : o && Array.isArray(o.data) ? o.data : []).map((x) => ({ id: parseInt(x && x.id) || 0, nombre: spLimpia(x && (x.name || x.nombre), 60).toUpperCase() })).filter((x) => x.id && x.nombre);
      if (L.length) { L.sort((a, b) => a.nombre.localeCompare(b.nombre, "es")); st.DEPS = { t: Date.now(), v: L }; return L; }
    } catch (e) {}
  }
  return (st.DEPS && st.DEPS.v) || [];
}
const SP_VISTOS = new Map(); // evita subir dos veces el mismo pedido por un doble toque
// Nombre legible de una variación (COLOR: DORADO, TALLA: M...): Dropi lo manda en distintos campos según la cuenta.
function varAttrs(v) {
  const out = [];
  const pone = (n, val) => { n = spLimpia(n, 30); val = spLimpia(val, 40); if (val) out.push((n ? n + ": " : "") + val); };
  const lee = (a) => {
    if (a == null) return;
    if (typeof a === "string" || typeof a === "number") { pone("", a); return; }
    if (Array.isArray(a)) { a.forEach(lee); return; }
    if (typeof a !== "object") return;
    const at = a.attribute && typeof a.attribute === "object" ? a.attribute : null;
    const nom = a.name || a.attribute_name || a.key || a.label_name || (at && (at.name || at.label)) || (typeof a.attribute === "string" ? a.attribute : "");
    const val = a.value != null && typeof a.value !== "object" ? a.value : (a.value_name || a.label || (a.attribute_value && (a.attribute_value.value || a.attribute_value.name)) || (a.value && typeof a.value === "object" ? (a.value.value || a.value.name) : ""));
    if (val) pone(nom && String(nom) !== String(val) ? nom : "", val); else if (nom && !a.name) pone("", nom);
  };
  for (const k of ["attributes_values", "attributes", "attribute_values", "attributesValues", "attributeValues", "values", "options", "properties"]) { if (v && v[k] != null) lee(v[k]); if (out.length) break; }
  if (!out.length && v) { for (const k of ["color", "size", "talla"]) if (v[k]) pone(k.toUpperCase(), v[k]); }
  return out.join(" / ");
}
function fotoUrl(x) {
  const g = Array.isArray(x.gallery) && x.gallery[0] ? x.gallery[0] : null;
  let u = (g && (g.urlS3 || g.url || g.path || g.image || (typeof g === "string" ? g : ""))) || x.image || x.photo || x.main_image || x.img || "";
  u = String(u || "").trim();
  if (u && !/^https?:\/\//i.test(u)) u = u.startsWith("//") ? "https:" + u : "https://d39ru7awumhhs2.cloudfront.net/" + u.replace(/^\/+/, "");
  return u.slice(0, 300);
}
function mapProd(x) {
  const vs = Array.isArray(x.variations) ? x.variations : [];
  const sumaStock = vs.reduce((a, v) => a + (v && v.stock != null ? num(v.stock) || 0 : 0), 0);
  const stock = x.stock != null && num(x.stock) > 0 ? num(x.stock) : (vs.some((v) => v && v.stock != null) ? sumaStock : (x.stock != null ? num(x.stock) : null));
  return { id: x.id, nombre: spLimpia(x.name, 90), precio: num(x.sale_price), sugerido: num(x.suggested_price), stock, foto: fotoUrl(x), prov: spLimpia(nomProv(x, (x.user && typeof x.user === "object" ? x.user : {}))[0], 60),
    variaciones: vs.slice(0, 40).map((v) => ({ id: v.id, nombre: spLimpia(varAttrs(v) || v.name || "", 80), sku: spLimpia(v.sku || "", 30), precio: v.sale_price != null ? num(v.sale_price) : null, sugerido: v.suggested_price != null ? num(v.suggested_price) : null, stock: v.stock != null ? num(v.stock) : null })) };
}
// Valida los datos de un pedido y arma el cuerpo que se manda a Dropi (lo usan crear y editar).
function cuerpoPedido(b) {
    const f = (k, n) => spLimpia(b[k], n);
    const err = [];
    const ped = { name: f("nombre", 60), surname: f("apellido", 60), phone: f("telefono", 20).replace(/[^\d+]/g, ""), dir: f("direccion", 200), state: f("departamento", 60).toUpperCase(), city: f("ciudad", 60).toUpperCase(), rate_type: b.pago === "SIN RECAUDO" ? "SIN RECAUDO" : "CON RECAUDO" };
    if (!ped.name) err.push("falta el nombre"); if (!ped.surname) err.push("falta el apellido"); if (ped.phone.replace(/\D/g, "").length < 7) err.push("teléfono no válido");
    if (!ped.dir) err.push("falta la dirección"); if (!ped.state) err.push("falta el departamento"); if (!ped.city) err.push("falta la ciudad");
    const prods = (Array.isArray(b.productos) ? b.productos : []).slice(0, 20).map((x) => ({ id: parseInt(x.id), price: num(x.precio), quantity: parseInt(x.cantidad) || 0, variation_id: x.variacion ? parseInt(x.variacion) || null : null }));
    if (!prods.length) err.push("agrega al menos un producto");
    prods.forEach((x, i) => { if (!(x.id > 0)) err.push("producto " + (i + 1) + ": ID no válido"); if (!(x.quantity >= 1)) err.push("producto " + (i + 1) + ": cantidad no válida"); if (!(x.price >= 0)) err.push("producto " + (i + 1) + ": precio no válido"); });
    const email = f("email", 80), dni = f("cedula", 20), col = f("barrio", 80), cp = f("cp", 10), notas = f("notas", 300), tienda = f("pedidoTienda", 40), numTienda = f("numeroTienda", 40);
    const carr = parseInt(b.transportadora); 
    const total = prods.reduce((a, x) => a + x.price * x.quantity, 0);
    const cuerpo = Object.assign({ type: "FINAL_ORDER", type_service: "normal", total_order: total, payment_method_id: 1, notes: notas, country: esCO() ? "COLOMBIA" : undefined, products: prods }, ped,
      email ? { client_email: email } : {}, dni ? { dni } : {}, col ? { colonia: col } : {}, cp ? { zip_code: cp } : {}, carr > 0 ? { distribution_company_id: carr } : {}, tienda ? { shop_order_id: tienda } : {}, numTienda ? { shop_order_number: numTienda } : {});
  return { err, ped, prods, total, cuerpo };
}
async function subir(req, send, u) {
  const op = u.searchParams.get("op");
  if (op === "cat") {
    let carr = null;
    for (const path of ["/integrations/distribution_companies", "/integrations/distribution-companies", "/integrations/carriers"]) {
      try { const j = await dropi(path, 6000, true); const L = j && (j.objects || j.data || j.items || (Array.isArray(j) ? j : null)); if (Array.isArray(L) && L.length && L[0] && (L[0].name || L[0].nombre)) { carr = L.map((x) => [x.id, x.name || x.nombre]).filter((x) => x[0] && x[1]); break; } } catch (e) {}
    }
    const deps = await deptList();
    return send(200, { transportadoras: (carr || (esCO() ? CARR_CO : [])).map((x) => ({ id: x[0], nombre: x[1] })), deLaApi: !!carr, departamentos: deps, pais: esCO() ? "CO" : "OTRO", sinDeptos: !deps.length });
  }
  if (op === "huella") {
    // Huella digital del COMPRADOR (4 datos, sin datos personales). NO es en vivo: se actualiza solo cuando el dueño pide "actualiza las huellas" (se leen con el MCP de Dropi y se guardan en private/huellas.json, con el teléfono convertido en un código que no se puede revertir a número).
    const tel = String(u.searchParams.get("tel") || "").replace(/\D/g, "");
    if (tel.length < 7 || tel.length > 15) return send(200, { ok: false, motivo: "Escribe el teléfono (7 a 15 dígitos)." });
    let arch = null;
    try { arch = JSON.parse(require("fs").readFileSync(require("path").join(process.cwd(), "private", "huellas.json"), "utf8")); } catch (e) {}
    if (!arch || !arch.huellas) return send(200, { ok: false, motivo: "Aún no hay huellas guardadas. Pídele a Claude que las actualice." });
    const clave = require("crypto").createHash("sha256").update(tel.slice(-8)).digest("hex").slice(0, 32);
    const h = arch.huellas[clave], fecha = arch.actualizado || "";
    if (!h) return send(200, { ok: false, motivo: "Este teléfono no estaba en la última actualización (" + fecha + ")." });
    if (h.nofound) return send(200, { ok: false, motivo: "Dropi no tiene huella de este teléfono (actualizado " + fecha + ")." });
    const sin = !(h.entrega > 0 || h.devolucion > 0);
    return send(200, { ok: true, buyer_type: h.buyer_type || "", risk_label: h.risk_label || "", entrega: h.entrega == null ? null : h.entrega, devolucion: h.devolucion == null ? null : h.devolucion, sinDatos: sin, actualizado: fecha });
  }
  if (op === "ciu") {
    // Municipios de un departamento (para el desplegable). Si Dropi no responde, el panel deja escribir la ciudad.
    const dep = parseInt(u.searchParams.get("dep")) || 0;
    if (!(await deptList()).some((d) => d.id === dep)) return send(400, { error: "Departamento no válido." });
    // Colombia: lista fija con los municipios que Dropi tiene (api/_ciudades_co.js). Otros países: se leen de Dropi.
    const fija = esCO() ? require("./_ciudades_co.js").POR_DEP[String(dep)] : null;
    if (fija && fija.length) { const dm0 = {}; fija.forEach((c) => { dm0[c.n] = c.d; }); return send(200, { ciudades: fija.map((c) => c.n), dane: dm0 }); }
    st_ciu = st_ciu || new Map();
    const kc = S().n + ":" + dep;
    if (st_ciu.has(kc) && Date.now() - st_ciu.get(kc).t < 6 * 3600 * 1000) return send(200, { ciudades: st_ciu.get(kc).v, dane: st_ciu.get(kc).d || {} });
    let lista = null, motivo = "";
    // Según la documentación de Dropi: POST /trajectory/bycity { rate_type, department_id } (ciudades con cobertura). Respaldo: GET /department/{id}/cities.
    const nomC = (x) => spLimpia(x && (x.name || x.nombre || x.city_name || (x.city && (x.city.name || x.city)) || x.destination_city), 80).toUpperCase();
    const daneC = (x) => String((x && (x.cod_dane != null ? x.cod_dane : x.dane_code != null ? x.dane_code : x.city && x.city.cod_dane)) || "");
    const intentos = [
      () => dropiPost("/integrations/trajectory/bycity", { rate_type: u.searchParams.get("rate") === "SIN RECAUDO" ? "SIN RECAUDO" : "CON RECAUDO", department_id: dep }, 12000),
      () => dropi("/integrations/department/" + dep + "/cities", 9000),
    ];
    for (const ir of intentos) {
      try {
        const j = await ir();
        const o = Array.isArray(j) ? j : j && (j.objects || j.data || j.cities || j.items);
        const L = Array.isArray(o) ? o : o && Array.isArray(o.cities) ? o.cities : o && Array.isArray(o.data) ? o.data : [];
        const nombres = [...new Set(L.map(nomC).filter(Boolean))].sort((x, y) => x.localeCompare(y, "es"));
        if (nombres.length) { lista = nombres; CIU_OBJ.set(S().n + ":" + dep, L.filter((x) => nomC(x)).map((x) => ({ id: x.id != null ? x.id : x.city_id, n: nomC(x), dane: daneC(x), zip: x.zip_code != null ? String(x.zip_code) : "" }))); break; }
      } catch (e) { motivo = String(e.message || e).slice(0, 120); }
    }
    if (!lista) return send(200, { ciudades: [], motivo: motivo || "Dropi no devolvió los municipios de este departamento." });
    const dm = {}; (CIU_OBJ.get(S().n + ":" + dep) || []).forEach((c) => { if (c.dane) dm[c.n] = c.dane; });
    st_ciu.set(kc, { t: Date.now(), v: lista, d: dm });
    return send(200, { ciudades: lista, dane: dm });
  }
  if (op === "cotiza" && req.method === "POST") {
    // Cotiza el envío por transportadora como el formulario de Dropi. Si Dropi no deja cotizar, se devuelve la lista sin precios.
    const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const dep = (await deptList()).find((d) => d.nombre === spLimpia(b.departamento, 60).toUpperCase());
    const ciudad = spLimpia(b.ciudad, 80).toUpperCase();
    const prods = (Array.isArray(b.productos) ? b.productos : []).slice(0, 20).map((x) => ({ id: parseInt(x.id), type: x.variacion ? "VARIABLE" : "SIMPLE", quantity: parseInt(x.cantidad) || 1, price: num(x.precio), variation_id: x.variacion ? parseInt(x.variacion) || null : undefined }));
    const sinPrecio = (motivo) => send(200, { ok: false, motivo, carriers: (esCO() ? CARR_CO : []).map((x) => ({ id: x[0], nombre: x[1], costo: null, error: null })) });
    if (!dep || !ciudad || !prods.length) return sinPrecio("Faltan departamento, ciudad o productos.");
    const fijaC = esCO() ? (require("./_ciudades_co.js").POR_DEP[String(dep.id)] || []).find((c) => c.n === ciudad) : null;
    const ciu = (CIU_OBJ.get(S().n + ":" + dep.id) || []).find((c) => c.n === ciudad) || (fijaC ? { id: null, n: ciudad, dane: fijaC.d, zip: "" } : null) || (b.dane ? { id: null, n: ciudad, dane: String(b.dane), zip: "" } : null);
    if (!ciu) return sinPrecio("No tengo el código de esa ciudad para cotizar.");
    const cod = b.pago !== "SIN RECAUDO";
    const danne = (t) => String(parseInt(String(t || "").replace(/\D/g, "")) || "");
    // Primero la cotización con los productos (como la herramienta de Dropi: producto, variación y precio declarado); si no da precios, la de ciudad origen/destino.
    const intentos = [
      ["/integrations/orders/quote", { cash_on_delivery: cod, destination_city: { id: ciu.id, dane_code: ciu.dane || undefined, zip_code: ciu.zip || null }, products: prods }],
      ["/integrations/orders/cotizaEnvioTransportadoraV2", { EnvioConCobro: cod, amount: prods.reduce((a, x) => a + x.price * x.quantity, 0), ciudad_destino: { cod_dane: danne(ciu.dane) }, ciudad_remitente: { cod_dane: String(b.origenDane || "11001000") } }],
    ];
    let motivo = "";
    const unido = new Map();   // transportadora -> mejor resultado (el que trae precio gana)
    const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    for (const [ruta, cuerpo] of intentos) {
      try {
        const j = await dropiPost(ruta, cuerpo, 15000);
        const o = (j && (j.carriers || j.objects || j.data || j.options)) || (Array.isArray(j) ? j : []);
        const L = Array.isArray(o) ? o : Array.isArray(o && o.carriers) ? o.carriers : [];
        const out = L.map((x) => {
          const nom = String((x && (x.carrier || x.transportadora || x.name || x.nombre || (x.distribution_company && x.distribution_company.name))) || "").toUpperCase();
          const ref = CARR_CO.find((c) => norm(c[1]) === norm(nom));
          const costo = x && [x.shipping_cost, x.price, x.precio, x.valor, x.flete, x.value, x.cost, x.total].find((v) => v != null && !isNaN(num(v)));
          return { id: ref ? ref[0] : (x && x.distribution_company_id) || null, nombre: nom, costo: costo == null ? null : num(costo), seguro: x && x.insurance != null ? num(x.insurance) : null, error: x && x.error ? spLimpia(x.error, 200) : null };
        }).filter((x) => x.nombre);
        out.forEach((x) => { const k = norm(x.nombre), v = unido.get(k); if (!v || (v.costo == null && x.costo != null)) unido.set(k, x); });
        if (out.some((x) => x.costo != null)) break;
      } catch (e) { motivo = String(e.message || e).slice(0, 140); }
    }
    if (unido.size) return send(200, { ok: true, carriers: Array.from(unido.values()) });
    return sinPrecio(motivo || "Dropi no devolvió la cotización.");
  }
  if (op === "prod") {
    const pid = parseInt(u.searchParams.get("id")) || 0;
    if (pid > 0) {
      // Dropi no deja pedir un producto suelto por ID en todas las cuentas (HTTP 400): se prueban varias vías hasta dar con él.
      const base = { pageSize: 50, startData: 0, no_count: true, order_by: "id", order_type: "desc", keywords: "", privated_product: false, userVerified: false };
      const filas = (j) => { const o = j && (j.objects || j.data || j.products || j.product); const L = Array.isArray(o) ? o : (o && Array.isArray(o.data) ? o.data : (o && o.id != null ? [o] : [])); return L; };
      const es = (L) => (L || []).find((r) => r && String(r.id) === String(pid));
      let o = null, lim = false;
      const prueba = (fn) => Promise.resolve().then(fn).then((L) => { const r = es(L); if (r && !o) o = r; }).catch((e) => { if (e && e.code === 429) lim = true; });
      await Promise.all([
        prueba(async () => filas(await dropi("/integrations/products/" + pid, 9000, true))),
        prueba(async () => filas(await dropiPost("/integrations/products/index", Object.assign({}, base, { keywords: String(pid) }), 9000, true))),
        prueba(async () => filas(await dropiPost("/integrations/products/index", Object.assign({}, base, { id: pid }), 9000, true)))
      ]);
      if (!o) {
        // Si es uno de tus favoritos, se busca por su nombre y se toma el que tenga ese ID
        try {
          const fv = await favoritos(true); const f = (fv.favs || []).find((x) => String(x.id) === String(pid));
          if (f && f.n) {
            for (const kw of [f.n.slice(0, 40), f.n.split(" ").slice(0, 3).join(" ")]) { await prueba(async () => filas(await dropiPost("/integrations/products/index", Object.assign({}, base, { keywords: kw })))); if (o) break; }
          }
        } catch (e) { if (e && e.code === 429) lim = true; }
      }
      if (!o) return send(200, { items: [], motivo: lim ? "Dropi está limitando las consultas. Espera unos segundos y vuelve a intentar." : "No encontré ese ID en Dropi. Revisa el número, o búscalo por nombre en el Catálogo." });
      return send(200, { items: [mapProd(o)] });
    }
    const q = spLimpia(u.searchParams.get("q"), 60), fav = u.searchParams.get("fav") === "1";
    if (q.length < 2 && !fav) return send(200, { items: [] });
    const j = await dropiPost("/integrations/products/index", Object.assign({ pageSize: fav ? 50 : 12, startData: 0, no_count: true, order_by: "id", order_type: "desc", keywords: fav ? "" : q, privated_product: false, userVerified: false }, fav ? { favorite: true } : {}));
    const o = j && (j.objects || j.data || j.products), L = Array.isArray(o) ? o : (o && Array.isArray(o.data) ? o.data : []);
    return send(200, { favoritos: fav, items: L.slice(0, fav ? 50 : 12).map(mapProd) });
  }
  if (op === "crear" && req.method === "POST") {
    const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const CP = cuerpoPedido(b);
    if (CP.err.length) return send(400, { error: "Revisa: " + CP.err.join("; ") + "." });
    const { ped, prods, total, cuerpo } = CP;
    if (b.soloRevisar) return send(200, { ok: true, revision: true, total, envio: cuerpo });
    if (b.confirmo !== true) return send(400, { error: "Falta confirmar el pedido." });
    const huella = ped.phone + "|" + prods.map((x) => x.id + "x" + x.quantity).join(",") + "|" + total + "|" + S().n;
    const antes = SP_VISTOS.get(huella);
    if (antes && Date.now() - antes < 120000 && !b.forzar) return send(409, { error: "Este mismo pedido (mismo teléfono y productos) se subió hace menos de 2 minutos. Si de verdad quieres otro igual, confírmalo de nuevo." });
    SP_VISTOS.set(huella, Date.now());
    if (SP_VISTOS.size > 200) SP_VISTOS.delete(SP_VISTOS.keys().next().value);
    const token = process.env[S().env];
    if (!token) return send(503, { error: "Falta la variable " + S().env + " en Vercel." });
    let r, txt = "", j = null;
    for (const h of [{ "dropi-integration-key": token }, { Authorization: "Bearer " + token }]) {
      r = await fetch(S().base + "/integrations/orders/myorders", { method: "POST", headers: Object.assign({ Accept: "application/json", "Content-Type": "application/json" }, h), body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(25000) }); tick(r);
      if (r.status === 401 || r.status === 403) continue;
      break;
    }
    txt = await r.text(); try { j = JSON.parse(txt); } catch (e) {}
    const ok = r.ok && j && j.isSuccess !== false;
    if (!ok) { SP_VISTOS.delete(huella); return send(502, { error: "Dropi no creó el pedido (HTTP " + r.status + "): " + spLimpia((j && (j.message || j.error || (j.errors && JSON.stringify(j.errors)))) || txt, 280) }); }
    const o = (j && (j.objects || j.data)) || {};
    const nuevoId = (o && (o.id || o.order_id)) || null;
    { const st1 = S(); st1.PEDX = Date.now(); st1.PEDC = null; }
    if (nuevoId && RURL && RTOK) { try { await redis(["HSET", "sp_plat" + S().suf, String(nuevoId), String(Date.now())]); await redis(["EXPIRE", "sp_plat" + S().suf, "7776000"]); } catch (e) {} }
    return send(200, { ok: true, id: nuevoId, mensaje: spLimpia(j && j.message, 160), total });
  }
  // ---- Pedidos en vivo de Dropi: lista, editar, confirmar y cancelar ----
  if (op === "pedidos") {
    const n = Math.min(60, Math.max(5, parseInt(u.searchParams.get("n")) || 30));
    const st = S(), now = Date.now();
    let objs = null, edad = 0, viejo = false, espera = 0;
    // 1) Sin gastar consultas: la lista completa que ya trajo el panel (si es posterior al último cambio) o la última lista de esta pantalla (25 s)
    if (st.RAW && st.RAW.orders && now - st.RAW.t < 60000 && st.RAW.t > (st.PEDX || 0)) { objs = st.RAW.orders.slice(0, n); edad = now - st.RAW.t; }
    else if (st.PEDC && now - st.PEDC.t < 25000 && st.PEDC.t > (st.PEDX || 0)) { objs = st.PEDC.objs; edad = now - st.PEDC.t; }
    else {
      // 2) Una sola consulta a Dropi; si Dropi está limitando se devuelve lo último que se tenía en vez de un error
      try {
        const j = await dropi("/integrations/orders/myorders?result_number=" + n + "&start=0", 12000, true);
        const L = (j && (j.objects || j.data || (Array.isArray(j) ? j : null))) || [];
        objs = (Array.isArray(L) ? L : []).slice(0, n); st.PEDC = { t: Date.now(), objs };
      } catch (e) {
        if (e && e.code === 429 && st.PEDC) { objs = st.PEDC.objs; edad = now - st.PEDC.t; viejo = true; espera = e.retry || 8; }
        else throw e;
      }
    }
    let plat = {};
    if (RURL && RTOK) { try { const h = await redis(["HGETALL", "sp_plat" + S().suf]); for (let i = 0; i + 1 < (h || []).length; i += 2) plat[h[i]] = Number(h[i + 1]) || 1; } catch (e) {} }
    const items = objs.map((o) => {
      const dc = o.distribution_company && typeof o.distribution_company === "object" ? o.distribution_company : null;
      return {
        id: o.id, estado: spLimpia(o.status, 40), fecha: String(o.created_at || "").slice(0, 19),
        nombre: spLimpia(o.name, 60), apellido: spLimpia(o.surname, 60), tel: spLimpia(o.phone, 20), email: spLimpia(o.client_email || o.email, 80), cedula: spLimpia(o.dni, 20),
        depto: spLimpia(o.state, 60), ciudad: spLimpia(o.city, 60), dir: spLimpia(o.dir || o.address, 200), barrio: spLimpia(o.colonia, 80), notas: spLimpia(o.notes, 300),
        pago: o.rate_type === "SIN RECAUDO" ? "SIN RECAUDO" : "CON RECAUDO", total: num(o.total_order), envio: num(o.shipping_amount),
        transp: spLimpia((dc && dc.name) || o.shipping_company || "", 40), transpId: parseInt(o.distribution_company_id || (dc && dc.id)) || null,
        guia: spLimpia(o.shipping_guide, 40), tienda: spLimpia(o.shop_order_number || o.shop_order_id, 40), plataforma: !!plat[String(o.id)],
        prods: (Array.isArray(o.orderdetails) ? o.orderdetails : []).slice(0, 20).map((d) => {
          const pr = d.product && typeof d.product === "object" ? d.product : {};
          const vr = d.variation && typeof d.variation === "object" ? d.variation : (d.product_variation && typeof d.product_variation === "object" ? d.product_variation : {});
          return { id: parseInt(pr.id || d.product_id) || null, nombre: spLimpia(pr.name || d.product_name || d.name, 90), cant: parseInt(d.quantity) || 1, precio: num(d.price), varId: parseInt(d.variation_id || vr.id) || null, var: spLimpia(varAttrs(vr) || vr.name || "", 80) };
        }),
      };
    });
    return send(200, { items, plataformaMarcados: Object.keys(plat).length, edad: Math.round(edad / 1000), viejo, espera });
  }
  if ((op === "estado" || op === "editar") && req.method === "POST") {
    const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const id = String(b.id || "");
    if (!/^\d{1,12}$/.test(id)) return send(400, { error: "Número de pedido no válido." });
    if (b.confirmo !== true) return send(400, { error: "Falta confirmar la acción." });
    let cuerpo, acc;
    if (op === "estado") {
      acc = b.accion === "cancelar" ? "cancelar" : b.accion === "confirmar" ? "confirmar" : "";
      if (!acc) return send(400, { error: "Acción no válida." });
      cuerpo = { status: acc === "confirmar" ? "PENDIENTE" : "CANCELADO" };
    } else {
      const CP = cuerpoPedido(b);
      if (CP.err.length) return send(400, { error: "Revisa: " + CP.err.join("; ") + "." });
      cuerpo = CP.cuerpo; acc = "editar";
    }
    const token = process.env[S().env];
    if (!token) return send(503, { error: "Falta la variable " + S().env + " en Vercel." });
    let r, txt = "", j = null;
    for (const h of [{ "dropi-integration-key": token }, { Authorization: "Bearer " + token }]) {
      r = await fetch(S().base + "/integrations/orders/myorders/" + id, { method: "PUT", headers: Object.assign({ Accept: "application/json", "Content-Type": "application/json" }, h), body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(20000) });
      tick(r);
      if (r.status === 401 || r.status === 403) continue;
      break;
    }
    txt = await r.text(); try { j = JSON.parse(txt); } catch (e) {}
    const st0 = S();
    const ok = r.ok && !(j && j.isSuccess === false);
    const que = { confirmar: "confirmar", cancelar: "cancelar", editar: "editar" }[acc];
    if (!ok) return send(502, { error: "Dropi no dejó " + que + " el pedido " + id + " (HTTP " + r.status + "): " + spLimpia((j && (j.message || j.error || (j.errors && JSON.stringify(j.errors)))) || txt, 280) });
    st0.PEDX = Date.now(); st0.PEDC = null;
    return send(200, { ok: true, id, accion: acc, mensaje: spLimpia(j && j.message, 160) });
  }
  return send(404, { error: "op" });
}
function handle(req, send0, res) {
  const u = new URL(req.url, "http://x");
  const q = { n: 0 };
  // En Subir pedidos cada respuesta dice cuántas llamadas hizo a Dropi y cuántas lleva en el último minuto
  const send = ["sp", "favs"].includes(u.searchParams.get("a")) ? (c, b) => {
    try {
      if (b && typeof b === "object" && !Array.isArray(b)) {
        const st = S(), t = Date.now(), n60 = (st.LOG || []).filter((x) => t - x < 60000).length, rl = st.RL && t - st.RL.t < 120000 ? st.RL : null;
        b._dropi = { op: u.searchParams.get("op") || "", esta: q.n, minuto: n60, limite: (rl && rl.lim) || 50, restan: rl ? rl.rem : null, oficial: !!(rl && rl.lim), hace429: st.R429 && t - st.R429 < 60000 ? Math.round((t - st.R429) / 1000) : null };
      }
    } catch (e) {}
    return send0(c, b);
  } : send0;
  if (u.searchParams.get("a") === "cuentas") return cuentas(req, send).catch((e) => send(500, { error: String(e.message || e).slice(0, 160) }));
  return RQ.run(q, () => ALS.run(CTAS[{ 2: 2, 3: 3, 4: 4, 5: 5 }[u.searchParams.get("c")] || 1], () => handle0(req, send, res)));
}
async function handle0(req, send, res) {
  const u = new URL(req.url, "http://x");
  const a = u.searchParams.get("a");
  try {
    if (a === "data" && req.method === "GET") {
      return send(200, await build(okDate(u.searchParams.get("from")), okDate(u.searchParams.get("to"))));
    }
    if (a === "sp") return await subir(req, send, u);
    if (a === "gganancia" && req.method === "POST") {
      const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      return send(200, await golGanancia(Array.isArray(b.ids) ? b.ids : [], b.fin || {}));
    }
    if (a === "ghist") {
      if (!RURL || !RTOK) return send(req.method === "GET" ? 200 : 503, req.method === "GET" ? { items: [] } : { error: "Falta conectar la base (Upstash Redis)." });
      const key = "golden_hist" + S().suf;
      if (req.method === "POST") {
        const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
        const L = (Array.isArray(b.items) ? b.items : []).slice(0, 400).filter((x) => Array.isArray(x) && /^\d{1,12}$/.test(String(x[0])));
        if (!L.length) return send(200, { ok: true, n: 0 });
        const flat = []; L.forEach((x) => { flat.push(String(x[0]), JSON.stringify(x.slice(1)).slice(0, 600)); });
        await redis(["HSET", key].concat(flat));
        return send(200, { ok: true, n: L.length });
      }
      const flat = (await redis(["HGETALL", key])) || [], out = [];
      for (let i = 0; i + 1 < flat.length; i += 2) { try { out.push([flat[i]].concat(JSON.parse(flat[i + 1]))); } catch (e) {} }
      return send(200, { items: out });
    }
    if (a === "trm" && req.method === "GET") return send(200, await trm());
    if (a === "gmeta" && req.method === "POST") {
      const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      try {
        const r = await require("./_gmeta").cambiarEstado(b.id, b.activar === true);
        if (RURL && RTOK) { try { await redis(["DEL", "golden_gmeta"]); } catch (e) {} }
        return send(200, r);
      } catch (e) { return send(200, { ok: false, error: String((e && e.message) || e).slice(0, 300) }); }
    }
    if (a === "gmeta" && req.method === "GET") {
      const f = okDate(u.searchParams.get("from")) || new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10), t = okDate(u.searchParams.get("to")) || new Date().toISOString().slice(0, 10);
      // solo=1: lee lo último guardado SIN consultar a Meta (así recargar la página no gasta consultas).
      const kk = f + "|" + t, HK = "golden_gmeta";
      if (u.searchParams.get("solo") === "1") {
        if (!RURL || !RTOK) return send(200, { vacio: true });
        try { const g = await redis(["HGET", HK, kk]); if (g) { const v = JSON.parse(g); return send(200, Object.assign(v, { guardado: true })); } } catch (e) {}
        return send(200, { vacio: true });
      }
      const v = await require("./_gmeta").resumen(f, t, u.searchParams.get("f") === "1");
      if (RURL && RTOK && v && Array.isArray(v.cuentas) && v.cuentas.length) {
        try { const sv = Object.assign({}, v, { ts: v.ts || Date.now() }); const txt = JSON.stringify(sv); if (txt.length < 900000) { if (((await redis(["HLEN", HK])) || 0) > 12) await redis(["DEL", HK]); await redis(["HSET", HK, kk, txt]); } } catch (e) {}
      }
      return send(200, v);
    }
    if (a === "gwaba" && req.method === "GET") {
      const f = okDate(u.searchParams.get("from")) || new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10), t = okDate(u.searchParams.get("to")) || new Date().toISOString().slice(0, 10);
      try { return send(200, await require("./_gmeta").waba(S().n, f, t)); } catch (e) { return send(200, { error: String((e && e.message) || e).slice(0, 200) }); }
    }
    if (a === "gsalud" && req.method === "GET") {
      const out = { dropi: {}, chatea: {}, base: {} };
      try { await redis(["PING"]); out.base.ok = true; } catch (e) { out.base.ok = false; out.base.motivo = String(e.message || e).slice(0, 100); }
      for (const n of [1, 2, 3, 4, 5]) {
        const env = CTAS[n].env;
        if (!process.env[env]) { out.dropi[n] = { token: false }; }
        else { try { await ALS.run(CTAS[n], () => dropi("/integrations/orders/myorders?result_number=1&start=0", 10000, true)); out.dropi[n] = { token: true, ok: true }; } catch (e) { out.dropi[n] = { token: true, ok: false, motivo: String(e.message || e).slice(0, 100) }; } }
        try { out.chatea[n] = await require("./_chatea").estado(n); } catch (e) { out.chatea[n] = { token: false }; }
      }
      return send(200, await require("./_gmeta").salud(out));
    }
    if (a === "gtorre") {
      if (!RURL || !RTOK) return send(req.method === "GET" ? 200 : 503, req.method === "GET" ? { deps: {}, meta: null } : { error: "Falta conectar la base (Upstash Redis)." });
      const key = "golden_torre" + (esCO() ? "co" : "gt");
      if (req.method === "POST") {
        const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
        if (b.reset) { await redis(["DEL", key]); return send(200, { ok: true }); }
        if (b.meta) { await redis(["HSET", key, "_meta", JSON.stringify({ ts: Date.now(), filas: +b.meta.filas || 0, fuente: String(b.meta.fuente || "").slice(0, 80) })]); return send(200, { ok: true }); }
        const dep = String(b.dep || "").slice(0, 60), rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 3000);
        if (!dep) return send(400, { error: "Falta el departamento." });
        const txt = JSON.stringify(rows);
        if (txt.length > 600000) return send(413, { error: "Ese departamento trae demasiadas filas." });
        await redis(["HSET", key, dep, txt]);
        return send(200, { ok: true, n: rows.length });
      }
      const flat = (await redis(["HGETALL", key])) || [], deps = {};
      let meta = null;
      for (let i = 0; i + 1 < flat.length; i += 2) { try { if (flat[i] === "_meta") meta = JSON.parse(flat[i + 1]); else deps[flat[i]] = JSON.parse(flat[i + 1]); } catch (e) {} }
      return send(200, { deps, meta });
    }
    if (a === "gadj" && req.method === "POST") {
      const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      const tok = process.env.BLOB_READ_WRITE_TOKEN;
      if (!tok) return send(200, { error: "sin_blob", motivo: "Falta BLOB_READ_WRITE_TOKEN en Vercel (crea un Blob store y conéctalo al proyecto)." });
      const tipo = String(b.type || "");
      if (!/^(image\/(jpeg|png|webp)|application\/pdf|audio\/(mpeg|ogg|mp4|aac|amr|x-m4a)|video\/mp4)$/.test(tipo)) return send(400, { error: "Formato no permitido (JPG, PNG, WEBP, PDF, MP3, OGG, M4A, AAC, AMR o MP4)." });
      const buf = Buffer.from(String(b.data || ""), "base64");
      if (!buf.length || buf.length > 3.2 * 1024 * 1024) return send(400, { error: "El archivo debe pesar menos de 3 MB." });
      const nm = String(b.name || "archivo").replace(/[^\w.-]/g, "_").slice(0, 60) || "archivo";
      const r = await fetch("https://blob.vercel-storage.com/panel-adjuntos/" + nm, { method: "PUT", headers: { authorization: "Bearer " + tok, "x-api-version": "7", "x-content-type": tipo, "x-add-random-suffix": "1", "x-cache-control-max-age": "31536000" }, body: buf, signal: AbortSignal.timeout(25000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.url) return send(502, { error: "No se pudo subir el archivo (HTTP " + r.status + ")." });
      return send(200, { url: j.url });
    }
    if (a === "gdetalle" && req.method === "GET") {
      const id = String(u.searchParams.get("id") || "");
      if (!/^\d{1,12}$/.test(id)) return send(400, { error: "id inválido" });
      return send(200, await golDetalle(id));
    }
    if (a === "gkv") {
      const k = String(u.searchParams.get("k") || "");
      if (!/^(dec|cli|ia|env|ads|shot|pago)$/.test(k)) return send(400, { error: "colección inválida" });
      if (!RURL || !RTOK) return send(req.method === "GET" ? 200 : 503, req.method === "GET" ? { items: [] } : { error: "Falta conectar la base (Upstash Redis)." });
      const key = "golden_" + k + S().suf;
      if (req.method === "POST") {
        const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
        const L = (Array.isArray(b.items) ? b.items : []).slice(0, 600);
        const txt = JSON.stringify(L);
        if (txt.length > 400000) return send(413, { error: "Demasiados datos guardados." });
        await redis(["HSET", "ec:settings", key, txt]);
        return send(200, { ok: true, n: L.length });
      }
      const cur = await redis(["HGET", "ec:settings", key]);
      return send(200, { items: cur ? JSON.parse(cur) : [] });
    }
    if (a === "guia" && req.method === "GET") {
      const gid = String(u.searchParams.get("id") || "");
      if (!/^\d{1,12}$/.test(gid)) return send(400, { error: "id inválido" });
      if (!res) return send(500, { error: "Sin respuesta binaria" });
      return await guiaArchivo(req, send, res, gid);
    }
    if (a === "huella" && req.method === "GET") {
      const id = String(u.searchParams.get("id") || "");
      if (!/^\d{1,12}$/.test(id)) return send(400, { error: "id inválido" });
      const hk = String(u.searchParams.get("hk") || "").replace(/\D/g, "").slice(-8);
      const out = await huella(id).catch((e) => ({ campos: [], keys: [], error: String((e && e.message) || e).slice(0, 120) }));
      if (hk.length === 8 && RURL && RTOK) {
        try { const g = await redis(["HGET", "ec:huella", hk]); if (g) out.guardada = JSON.parse(g); } catch (e) {}
      }
      return send(200, out);
    }
    if (a === "favs" && req.method === "GET") {
      try { return send(200, await favoritos(u.searchParams.get("lite") === "1")); } catch (e) { return send(200, { ok: false, favs: [], motivo: String(e.message || e).slice(0, 160) }); }
    }
    if (a === "gest") {
      if (!RURL || !RTOK) return send(req.method === "GET" ? 200 : 503, req.method === "GET" ? {} : { error: "Falta conectar la base (Upstash Redis)." });
      if (req.method === "GET") { const cur = await redis(["HGET", "ec:settings", "dropigest" + S().suf]); return send(200, cur ? JSON.parse(cur) : {}); }
      if (req.method === "POST") {
        const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
        const t = JSON.stringify(b);
        if (!b || typeof b !== "object" || Array.isArray(b) || t.length > 60000) return send(400, { error: "datos inválidos" });
        await redis(["HSET", "ec:settings", "dropigest" + S().suf, t]);
        return send(200, { ok: true });
      }
    }
    if (a === "prov") {
      if (!RURL || !RTOK) return send(req.method === "GET" ? 200 : 503, req.method === "GET" ? {} : { error: "Falta conectar la base (Upstash Redis)." });
      if (req.method === "GET") {
        const cur = await redis(["HGET", "ec:settings", "dropiprov" + S().suf]);
        return send(200, cur ? JSON.parse(cur) : {});
      }
      if (req.method === "POST") {
        const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
        const s = JSON.stringify(b);
        if (!b || typeof b !== "object" || Array.isArray(b) || s.length > 120000) return send(400, { error: "datos inválidos" });
        await redis(["HSET", "ec:settings", "dropiprov" + S().suf, s]);
        return send(200, { ok: true });
      }
    }
    return send(405, { error: "method" });
  } catch (e) {
    return send(e && e.code === 503 ? 503 : 502, { error: String((e && e.message) || e).slice(0, 200) });
  }
}

// Registro de acciones de la IA desde fuera del navegador (un script o una skill): solo con la llave GOLDEN_IA_KEY. Pedidos que Claude creó, canceló, modificó o reenvió.
async function iaRegistro(req, send) {
  const key = process.env.GOLDEN_IA_KEY, got = String(req.headers["x-golden-key"] || "");
  if (!key || got.length !== key.length || !require("crypto").timingSafeEqual(Buffer.from(got), Buffer.from(key))) return send(401, { error: "llave" });
  if (!RURL || !RTOK) return send(503, { error: "Falta conectar la base (Upstash Redis)." });
  const u = new URL(req.url, "http://x"), c = parseInt(u.searchParams.get("c")), kk = "golden_ia" + (c >= 2 && c <= 5 ? String(c) : "");
  const cur = (() => { try { return redis(["HGET", "ec:settings", kk]); } catch (e) { return null; } })();
  let L = []; try { L = JSON.parse((await cur) || "[]") || []; } catch (e) {}
  if (req.method === "GET") { const oid = u.searchParams.get("order_id"); return send(200, { items: L.filter((x) => !oid || String(x.order_id) === oid).slice(-50) }); }
  if (req.method !== "POST") return send(405, { error: "método" });
  const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  if (!/^\d{1,12}$/.test(String(b.order_id || "")) || !/^(creo|cancelo|modifico|reenvio)$/.test(String(b.accion || ""))) return send(400, { error: "order_id y accion (creo, cancelo, modifico, reenvio) son obligatorios" });
  L.push({ order_id: String(b.order_id), accion: b.accion, chat: String(b.chat || "").slice(0, 60), motivo: String(b.motivo || "").slice(0, 160), fecha: new Date().toISOString() });
  L = L.slice(-600);
  await redis(["HSET", "ec:settings", kk, JSON.stringify(L)]);
  return send(200, { ok: true, n: L.length });
}
// Pagos de la tienda en línea (pasarela, total, recibido, pendiente por pedido) escritos desde fuera con la llave GOLDEN_IA_KEY (por ejemplo, Claude con el conector de Shopify).
async function pagoRegistro(req, send) {
  const key = process.env.GOLDEN_IA_KEY, got = String(req.headers["x-golden-key"] || "");
  if (!key || got.length !== key.length || !require("crypto").timingSafeEqual(Buffer.from(got), Buffer.from(key))) return send(401, { error: "llave" });
  if (!RURL || !RTOK) return send(503, { error: "Falta conectar la base (Upstash Redis)." });
  const u = new URL(req.url, "http://x"), c = parseInt(u.searchParams.get("c")), kk = "golden_pago" + (c >= 2 && c <= 5 ? String(c) : "");
  let L = []; try { L = JSON.parse((await redis(["HGET", "ec:settings", kk])) || "[]") || []; } catch (e) {}
  if (req.method === "GET") return send(200, { items: L.slice(-50), n: L.length });
  if (req.method !== "POST") return send(405, { error: "método" });
  const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const nuevos = (Array.isArray(b.items) ? b.items : []).slice(0, 200).map((x) => ({ pedido: String((x && x.pedido) || "").replace(/[^\w#-]/g, "").slice(0, 30), telefono: String((x && x.telefono) || "").replace(/\D/g, "").slice(-10), pasarela: String((x && x.pasarela) || "").slice(0, 40), total: num(x && x.total), recibido: num(x && x.recibido), pendiente: num(x && x.pendiente), fecha: String((x && x.fecha) || "").slice(0, 10) })).filter((x) => x.pedido);
  const M = new Map(L.map((x) => [x.pedido, x])); nuevos.forEach((x) => M.set(x.pedido, x));
  L = [...M.values()].slice(-600);
  await redis(["HSET", "ec:settings", kk, JSON.stringify(L)]);
  return send(200, { ok: true, n: L.length });
}
module.exports = { handle, iaRegistro, pagoRegistro };
