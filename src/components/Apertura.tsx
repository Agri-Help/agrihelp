"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Animazione di apertura AgriDiag (circa 2 secondi, poi dissolvenza).
 * Sfera a rete che ruota, archi blu e tacche arancio attorno, scritta AGRIDIAG in Orbitron.
 * Disegnata a mano su canvas, senza librerie. Compare una volta per sessione:
 * se l'utente l'ha già vista in questa scheda, lo script nel layout aggiunge la classe
 * "senza-apertura" a <html> e la schermata non si vede proprio.
 */
const CHIAVE = "agridiag-apertura";
const DURATA = 2200; // ms prima della dissolvenza
const DISSOLVENZA = 450;

export function Apertura() {
  const [stato, setStato] = useState<"visibile" | "esce" | "finita">("visibile");
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (document.documentElement.classList.contains("senza-apertura")) {
      setStato("finita");
      return;
    }
    try { sessionStorage.setItem(CHIAVE, "1"); } catch {}

    const ferma = disegna(canvasRef.current);
    const t1 = setTimeout(() => setStato("esce"), DURATA);
    const t2 = setTimeout(() => { setStato("finita"); ferma(); }, DURATA + DISSOLVENZA);
    return () => { clearTimeout(t1); clearTimeout(t2); ferma(); };
  }, []);

  if (stato === "finita") return null;

  return (
    <div id="apertura" aria-hidden="true" className={stato === "esce" ? "esce" : undefined}>
      <canvas ref={canvasRef} width={600} height={600} />
      <div className="scritta">AGRI<span>DIAG</span></div>
      <div className="riga" />
    </div>
  );
}

/** Avvia l'animazione sul canvas; restituisce la funzione che la ferma. */
function disegna(cv: HTMLCanvasElement | null): () => void {
  const ctx = cv?.getContext("2d");
  if (!ctx) return () => {};
  const W = 600, C = W / 2;

  // Icosaedro suddiviso una volta = sfera a rete
  const t = (1 + Math.sqrt(5)) / 2;
  const norm = (p: number[]) => { const l = Math.hypot(p[0], p[1], p[2]); return [p[0] / l, p[1] / l, p[2] / l]; };
  const v: number[][] = [[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(norm);
  const f = [[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
  const cache: Record<string, number> = {};
  const mid = (a: number, b: number) => {
    const k = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (cache[k] != null) return cache[k];
    v.push(norm([(v[a][0] + v[b][0]) / 2, (v[a][1] + v[b][1]) / 2, (v[a][2] + v[b][2]) / 2]));
    return (cache[k] = v.length - 1);
  };
  const f2: number[][] = [];
  f.forEach((q) => {
    const a = mid(q[0], q[1]), b = mid(q[1], q[2]), c = mid(q[2], q[0]);
    f2.push([q[0], a, c], [q[1], b, a], [q[2], c, b], [a, b, c]);
  });
  const viste = new Set<string>();
  const E: number[][] = [];
  f2.forEach((q) => [[q[0], q[1]], [q[1], q[2]], [q[2], q[0]]].forEach((e) => {
    const k = e[0] < e[1] ? `${e[0]}-${e[1]}` : `${e[1]}-${e[0]}`;
    if (!viste.has(k)) { viste.add(k); E.push(e); }
  }));

  // Colori del tema chiaro: blu del logo per archi e rete, arancio per le tacche
  const arco = (r: number, a0: number, a1: number, w: number, col: string, blur: number) => {
    ctx.beginPath(); ctx.arc(C, C, r, a0, a1); ctx.lineWidth = w; ctx.strokeStyle = col;
    ctx.shadowColor = col; ctx.shadowBlur = blur; ctx.stroke();
  };
  const tacche = (r: number, n: number, a0: number, span: number, len: number, w: number, col: string, rot: number) => {
    ctx.lineWidth = w; ctx.strokeStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 6;
    for (let i = 0; i < n; i++) {
      const a = a0 + rot + (span * i) / n;
      ctx.beginPath();
      ctx.moveTo(C + Math.cos(a) * r, C + Math.sin(a) * r);
      ctx.lineTo(C + Math.cos(a) * (r + len), C + Math.sin(a) * (r + len));
      ctx.stroke();
    }
  };

  const ridotto = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const start = performance.now();
  let fermo = false;
  let id = 0;

  const frame = (now: number) => {
    if (fermo) return;
    const s = ridotto ? 1 : (now - start) / 1000;
    const e = 1 - Math.pow(1 - Math.min(1, s / 0.7), 3);
    ctx.clearRect(0, 0, W, W);
    ctx.globalAlpha = e;

    const k = 0.7 + 0.3 * e;
    arco(250 * k, s * 1.1, s * 1.1 + 1.9, 10, "rgba(30,110,220,0.9)", 14);
    arco(250 * k, s * 1.1 + 2.4, s * 1.1 + 3.1, 10, "rgba(30,110,220,0.55)", 10);
    arco(226 * k, -s * 0.8 + 0.6, -s * 0.8 + 2.9, 3, "rgba(20,41,74,0.75)", 6);
    arco(226 * k, -s * 0.8 + 3.6, -s * 0.8 + 4.4, 3, "rgba(20,41,74,0.5)", 6);
    tacche(268 * k, 60, 0, Math.PI * 1.3, 9, 3, "rgba(245,140,30,0.95)", s * 0.6);
    tacche(196 * k, 48, Math.PI, Math.PI * 1.1, 12, 4, "rgba(240,120,20,0.9)", -s * 1.4);
    arco(206 * k, s * 2 + 4, s * 2 + 4.9, 2, "rgba(13,110,98,0.8)", 6);

    // Sfera a rete
    const R = 150 * (0.6 + 0.4 * e), ay = s * 0.9, ax = 0.45 + Math.sin(s * 0.7) * 0.15;
    const cy = Math.cos(ay), sy = Math.sin(ay), cx = Math.cos(ax), sx = Math.sin(ax);
    const P = v.map((p) => {
      const x = p[0] * cy + p[2] * sy, z = -p[0] * sy + p[2] * cy, y = p[1];
      return [C + x * R, C + (y * cx - z * sx) * R, y * sx + z * cx];
    });
    const g = ctx.createRadialGradient(C, C, R * 0.2, C, C, R * 1.25);
    g.addColorStop(0, "rgba(30,110,220,0.16)"); g.addColorStop(1, "rgba(30,110,220,0)");
    ctx.shadowBlur = 0; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(C, C, R * 1.25, 0, 7); ctx.fill();
    ctx.lineWidth = 2;
    E.forEach((ed) => {
      const a = P[ed[0]], b = P[ed[1]];
      const al = 0.15 + 0.85 * (((a[2] + b[2]) / 2 + 1) / 2);
      ctx.strokeStyle = `rgba(20,70,150,${al.toFixed(2)})`;
      ctx.shadowColor = "rgba(40,140,255,0.9)"; ctx.shadowBlur = 8 * al;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    });
    ctx.fillStyle = "#1e6edc";
    P.forEach((p) => {
      if (p[2] > -0.2) {
        ctx.shadowBlur = 10; ctx.shadowColor = "#4aa3ff";
        ctx.beginPath(); ctx.arc(p[0], p[1], 3, 0, 7); ctx.fill();
      }
    });
    ctx.globalAlpha = 1;
    if (!ridotto) id = requestAnimationFrame(frame);
  };
  id = requestAnimationFrame(frame);
  return () => { fermo = true; cancelAnimationFrame(id); };
}
