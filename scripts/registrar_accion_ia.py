#!/usr/bin/env python3
"""Anota en el Panel Golden una acción de la IA (creo, cancelo, modifico o reenvio) y la relee.
Sale con código 0 SOLO si la acción quedó guardada. Toda skill o chat que cree o cancele un pedido en Dropi lo llama justo después.

Uso:
  PANEL_URL=https://ecompro-iota.vercel.app GOLDEN_IA_KEY=... python3 scripts/registrar_accion_ia.py PEDIDO ACCION "chat o skill" "motivo" [cuenta 1-4]
La llave GOLDEN_IA_KEY es la misma variable de Vercel (Sensitive). Nunca va dentro del código.
"""
import json, os, sys, urllib.request

def main():
    if len(sys.argv) < 3:
        print(__doc__); return 2
    url = os.environ.get("PANEL_URL", "").rstrip("/"); key = os.environ.get("GOLDEN_IA_KEY", "")
    if not url or not key:
        print("Faltan PANEL_URL y GOLDEN_IA_KEY"); return 2
    pedido, accion = sys.argv[1], sys.argv[2]
    chat = sys.argv[3] if len(sys.argv) > 3 else ""; motivo = sys.argv[4] if len(sys.argv) > 4 else ""
    cta = sys.argv[5] if len(sys.argv) > 5 else "1"
    q = "/api/dropi?a=gia" + ("" if cta == "1" else "&c=" + cta)
    def llama(metodo, ruta, cuerpo=None):
        req = urllib.request.Request(url + ruta, method=metodo, data=json.dumps(cuerpo).encode() if cuerpo else None,
                                     headers={"x-golden-key": key, "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.loads(r.read().decode())
    try:
        r = llama("POST", q, {"order_id": pedido, "accion": accion, "chat": chat, "motivo": motivo})
        if not r.get("ok"): print("No se guardó:", r); return 1
        rel = llama("GET", q + "&order_id=" + pedido)
        ok = any(x.get("order_id") == pedido and x.get("accion") == accion for x in rel.get("items", []))
        print("Guardada y releída." if ok else "Se guardó pero no se pudo releer."); return 0 if ok else 1
    except Exception as e:
        print("Error:", e); return 1

if __name__ == "__main__":
    sys.exit(main())
