import React, { useEffect, useRef } from 'react';

// Fondo animado: rayos azules que caen cada pocos segundos detrás del contenido.
function makeBolt(x1, y1, x2, y2, spread, depth, out) {
  if (depth === 0) { out.push([x1, y1, x2, y2]); return; }
  const mx = (x1 + x2) / 2 + (Math.random() - 0.5) * spread;
  const my = (y1 + y2) / 2 + (Math.random() - 0.5) * spread * 0.3;
  makeBolt(x1, y1, mx, my, spread / 2, depth - 1, out);
  makeBolt(mx, my, x2, y2, spread / 2, depth - 1, out);
  // Ramificaciones ocasionales
  if (depth > 3 && Math.random() < 0.35) {
    const ang = Math.atan2(y2 - y1, x2 - x1) + (Math.random() - 0.5) * 1.4;
    const len = Math.hypot(x2 - x1, y2 - y1) * (0.4 + Math.random() * 0.4);
    makeBolt(mx, my, mx + Math.cos(ang) * len, my + Math.sin(ang) * len, spread / 3, depth - 2, out);
  }
}

export default function Lightning() {
  const ref = useRef(null);

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const canvas = ref.current;
    const ctx = canvas.getContext('2d');
    let bolts = [];
    let raf, timer;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const strike = () => {
      const w = canvas.width, h = canvas.height;
      // Rayos sobre todo en los costados, para no tapar el centro
      const side = Math.random() < 0.5 ? 0.05 + Math.random() * 0.25 : 0.7 + Math.random() * 0.25;
      const x = w * side;
      const segs = [];
      makeBolt(x, -10, x + (Math.random() - 0.5) * w * 0.25, h * (0.45 + Math.random() * 0.5), w * 0.12, 7, segs);
      bolts.push({ segs, born: performance.now(), life: 650 });
      if (Math.random() < 0.4) setTimeout(() => bolts.push({ segs, born: performance.now(), life: 350 }), 110);
      timer = setTimeout(strike, 1200 + Math.random() * 2800);
    };
    timer = setTimeout(strike, 1200);

    const draw = (now) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      bolts = bolts.filter(b => now - b.born < b.life);
      for (const b of bolts) {
        const t = 1 - (now - b.born) / b.life;
        const flick = t * (0.75 + Math.random() * 0.25);
        // Brillo localizado donde cae el rayo (el resto de la página sigue negra)
        const [sx] = b.segs[0];
        const g = ctx.createRadialGradient(sx, 0, 0, sx, 0, canvas.height * 0.6);
        g.addColorStop(0, `rgba(0, 140, 255, ${0.10 * flick})`);
        g.addColorStop(1, 'rgba(0, 140, 255, 0)');
        ctx.shadowBlur = 0;
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.lineCap = 'round';
        for (const [width, color, blur] of [[6, `rgba(0,150,255,${0.25 * flick})`, 30], [2, `rgba(120,220,255,${0.9 * flick})`, 14], [0.8, `rgba(255,255,255,${flick})`, 0]]) {
          ctx.strokeStyle = color; ctx.lineWidth = width;
          ctx.shadowColor = '#00aaff'; ctx.shadowBlur = blur;
          ctx.beginPath();
          for (const [a, b2, c, d] of b.segs) { ctx.moveTo(a, b2); ctx.lineTo(c, d); }
          ctx.stroke();
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    return () => { cancelAnimationFrame(raf); clearTimeout(timer); window.removeEventListener('resize', resize); };
  }, []);

  return <canvas ref={ref} aria-hidden="true" style={{ position: 'fixed', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: -1 }} />;
}
