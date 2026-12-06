const fs = require("fs");
const path = require("path");
const { session } = require("./_auth");
const shim = require("./_shim");

const ICONS = '<link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="icon" type="image/png" sizes="48x48" href="/favicon-48.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#edf4f8"><meta name="color-scheme" content="light">';

const LOGIN = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>ECOMPRO</title>${ICONS}
<style>
@import url("https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@1&display=swap");
*{box-sizing:border-box}html,body{height:100%}
body{margin:0;font-family:Inter,system-ui,-apple-system,Segoe UI,sans-serif;background:#030c13;color:#e9fcff;overflow:hidden;display:grid;place-items:center;min-height:100vh}
.bg{position:fixed;inset:0;overflow:hidden;z-index:0}
.bg i{position:absolute;border-radius:50%;filter:blur(80px);opacity:.55;animation:fl 16s ease-in-out infinite alternate}
.bg i:nth-child(1){width:46vmax;height:46vmax;background:#1e6bff;left:-12vmax;top:-14vmax}
.bg i:nth-child(2){width:40vmax;height:40vmax;background:#18d6c4;right:-10vmax;bottom:-14vmax;animation-delay:-5s;opacity:.4}
.bg i:nth-child(3){width:30vmax;height:30vmax;background:#7a5cff;right:12vmax;top:-8vmax;animation-delay:-9s;opacity:.35}
@keyframes fl{to{transform:translate(6vmax,5vmax) scale(1.15)}}
.grid{position:fixed;inset:0;z-index:0;background-image:linear-gradient(rgba(120,200,255,.07) 1px,transparent 1px),linear-gradient(90deg,rgba(120,200,255,.07) 1px,transparent 1px);background-size:44px 44px;-webkit-mask-image:radial-gradient(ellipse at center,#000 20%,transparent 75%);mask-image:radial-gradient(ellipse at center,#000 20%,transparent 75%);animation:gm 30s linear infinite}
@keyframes gm{to{background-position:44px 44px}}
.dots{position:fixed;inset:0;z-index:0;pointer-events:none}
.dots b{position:absolute;bottom:-10px;width:5px;height:5px;border-radius:50%;background:#5df0ff;opacity:0;animation:up linear infinite}
@keyframes up{10%{opacity:.8}to{transform:translateY(-110vh);opacity:0}}
main{position:relative;z-index:1;width:min(420px,calc(100% - 32px));padding:34px 28px 28px;text-align:center;border-radius:28px;background:linear-gradient(160deg,rgba(255,255,255,.10),rgba(255,255,255,.03));border:1px solid rgba(160,220,255,.22);backdrop-filter:blur(22px);-webkit-backdrop-filter:blur(22px);box-shadow:0 30px 80px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.18);animation:in .9s cubic-bezier(.2,.9,.25,1) both}
@keyframes in{from{opacity:0;transform:translateY(26px) scale(.96)}}
.logo{width:116px;height:116px;margin:0 auto 14px;display:block;filter:drop-shadow(0 12px 28px rgba(38,181,255,.45));animation:bob 5s ease-in-out infinite}
@keyframes bob{50%{transform:translateY(-6px)}}
.logo .b{transform-box:fill-box;transform-origin:bottom;animation:grow .9s cubic-bezier(.2,.9,.25,1) both}
.logo .b:nth-of-type(2){animation-delay:.15s}.logo .b:nth-of-type(3){animation-delay:.3s}
@keyframes grow{from{transform:scaleY(0)}}
.logo .ln{stroke-dasharray:420;stroke-dashoffset:420;animation:dr 1.1s .6s ease-out forwards}
.logo .hd{stroke-dasharray:130;stroke-dashoffset:130;animation:dr .5s 1.5s ease-out forwards}
@keyframes dr{to{stroke-dashoffset:0}}
h1{margin:0;font-size:30px;letter-spacing:.14em;font-weight:800;background:linear-gradient(90deg,#fff,#8fe9ff 50%,#fff);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:sh 4s linear infinite}
@keyframes sh{to{background-position:-200% 0}}
.sub{margin:10px 0 4px;font-size:20px;color:#e9fcff}.sub b{font-weight:800}.sub em{font-family:'Instrument Serif',Georgia,serif;font-size:1.35em;font-weight:400;background:linear-gradient(135deg,#26b5ff,#5df0ff);-webkit-background-clip:text;background-clip:text;color:transparent;padding-right:2px}.acc{margin:0 0 18px;color:#6f98a8;font-size:12px;letter-spacing:.14em;text-transform:uppercase}
.sem{display:flex;gap:8px;justify-content:center;margin:0 0 22px}
.sem span{width:11px;height:11px;border-radius:50%;animation:pu 1.8s ease-in-out infinite}
.sem span:nth-child(1){background:#ff4d5a;box-shadow:0 0 10px #ff4d5a}
.sem span:nth-child(2){background:#ffc93c;box-shadow:0 0 10px #ffc93c;animation-delay:.3s}
.sem span:nth-child(3){background:#2ee6a0;box-shadow:0 0 10px #2ee6a0;animation-delay:.6s}
@keyframes pu{50%{opacity:.3;transform:scale(.8)}}
.btn{position:relative;display:flex;align-items:center;justify-content:center;gap:10px;overflow:hidden;color:#04202c;text-decoration:none;padding:14px 22px;border-radius:14px;font-weight:700;font-size:15px;background:linear-gradient(90deg,#38c6f4,#5df0ff);box-shadow:0 10px 30px rgba(56,198,244,.4);transition:transform .2s,box-shadow .2s}
.btn:hover{transform:translateY(-2px);box-shadow:0 16px 38px rgba(56,198,244,.55)}
.btn:active{transform:scale(.98)}
.btn:after{content:"";position:absolute;top:0;left:-60%;width:40%;height:100%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.7),transparent);transform:skewX(-20deg);animation:sw 3.2s ease-in-out infinite}
@keyframes sw{60%,100%{left:130%}}
.btn svg{width:20px;height:20px;flex:none}
.btn.ld{pointer-events:none;opacity:.85}.btn.ld .t:after{content:"…"}
.lock{margin:16px 0 0;font-size:12px;color:#6f98a8}
@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important}.logo .ln,.logo .hd{stroke-dashoffset:0}}
</style>
<body>
<div class="bg"><i></i><i></i><i></i></div><div class="grid"></div><div class="dots" id="d"></div>
<main>
<svg class="logo" viewBox="0 0 512 512" role="img" aria-label="ECOMPRO"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0f2f45"/><stop offset="1" stop-color="#041018"/></linearGradient><linearGradient id="g" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#1e6bff"/><stop offset=".55" stop-color="#26b5ff"/><stop offset="1" stop-color="#5df0ff"/></linearGradient></defs><rect width="512" height="512" rx="116" fill="url(#bg)"/><rect class="b" x="120" y="290" width="70" height="110" rx="16" fill="url(#g)" opacity=".55"/><rect class="b" x="221" y="220" width="70" height="180" rx="16" fill="url(#g)" opacity=".8"/><rect class="b" x="322" y="140" width="70" height="260" rx="16" fill="url(#g)"/><path class="ln" d="M130 250 L250 170 L300 200 L400 100" fill="none" stroke="#fff" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/><path class="hd" d="M350 98 L408 92 L402 150" fill="none" stroke="#fff" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/></svg>
<h1>ECOMPRO</h1>
<p class="sub"><b>Tu operación COD,</b> <em>al mando</em></p><p class="acc">acceso privado</p>
<div class="sem"><span></span><span></span><span></span></div>
<a class="btn" id="go" href="/login"><svg viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 010-9.4l-7.9-6.1a24 24 0 000 21.6l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg><span class="t">Iniciar sesión con Google</span></a>
<p class="lock">🔒 Conexión segura · solo cuentas autorizadas</p>
</main>
<script>(function(){var d=document.getElementById("d"),h="";for(var i=0;i<22;i++)h+='<b style="left:'+(Math.random()*100).toFixed(1)+'%;animation-duration:'+(9+Math.random()*12).toFixed(1)+'s;animation-delay:-'+(Math.random()*18).toFixed(1)+'s"></b>';d.innerHTML=h;document.getElementById("go").addEventListener("click",function(){this.classList.add("ld")})})()</script>
</body></html>`;

module.exports = (req, res) => {
  let s = null;
  try {
    s = session(req);
  } catch (e) {
    res.statusCode = 500;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    return res.end("Falta SESSION_SECRET en las variables de entorno de Vercel.");
  }
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  if (!s) {
    res.statusCode = 401;
    return res.end(LOGIN);
  }
  if (/[?&]v=dropi(&|$)/.test(req.url || "")) {
    // Panel de pedidos Dropi (se muestra dentro de la sección "Dropi" del tablero)
    res.statusCode = 200;
    return res.end(fs.readFileSync(path.join(process.cwd(), "private", "panel-dropi.html"), "utf8"));
  }
  if (/[?&]v=golden(&|$)/.test(req.url || "")) {
    // Panel Golden (se muestra dentro de la sección "Panel Golden" del tablero)
    res.statusCode = 200;
    return res.end(fs.readFileSync(path.join(process.cwd(), "private", "panel-golden.html"), "utf8"));
  }
  const html = fs.readFileSync(path.join(process.cwd(), "private", "ecompro.html"), "utf8");
  res.statusCode = 200;
  res.end('<!doctype html><html lang="es" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' + ICONS + '<script>try{var t=localStorage.getItem("ec_theme");if(t==="dark"||t==="light")document.documentElement.setAttribute("data-theme",t);var q=localStorage.getItem("ec_pal");if(/^(celeste|esmeralda|violeta|coral|dorado|rosa|grafito)$/.test(q))document.documentElement.setAttribute("data-pal",q)}catch(e){}</script><script>' + shim + "</script></head><body>" + html + "</body></html>");
};
