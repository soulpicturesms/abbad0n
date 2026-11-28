import React, { useEffect, useRef, useState } from 'react';

// Mapa de los cofres del gremio (foto del juego + grilla 8×8) con el cofre indicado resaltado.
// Coordenadas medidas sobre la imagen original de 2024×1077.
const MAP_SRC = '/reequip/mapa-cofres.jpg';
const K = 1.012; // las medidas se tomaron a 2000px de ancho
const LETTERS = 'ABCDEFGH';
// Recuadros de letra (filas de cofres) y número (posición en la fila) dibujados en la foto
const LETTER_BADGES = [[178, 311], [281, 257], [375, 208], [459, 160], [538, 117], [610, 78], [675, 42], [738, 16]];
const NUMBER_BADGES = [[120, 366], [182, 435], [257, 514], [333, 607], [424, 706], [529, 820], [642, 941], [770, 1042]];
const ORIGIN = [108, 312];
// Grilla esquemática de la derecha
const GRID_X = [1558, 1616, 1675, 1733, 1792, 1850, 1908, 1966];
const GRID_Y = [321, 378, 435, 491, 548, 605, 662, 719];
const PHOTO = { right: 1429, bottom: 826 };

export const CHEST_CODES = [...LETTERS].flatMap(l => [1, 2, 3, 4, 5, 6, 7, 8].map(n => `${l}-${n}`));

function parseCode(code) {
  const m = /^([A-H])-([1-8])$/.exec(code || '');
  return m ? { c: LETTERS.indexOf(m[1]), r: Number(m[2]) - 1 } : null;
}

function glowRect(ctx, cx, cy, w, h, color) {
  ctx.save();
  ctx.shadowColor = color; ctx.shadowBlur = 24;
  ctx.strokeStyle = color; ctx.lineWidth = 5;
  ctx.strokeRect((cx - w / 2) * K, (cy - h / 2) * K, w * K, h * K);
  ctx.restore();
}

function draw(ctx, img, code, playerName) {
  const W = img.naturalWidth, H = img.naturalHeight;
  ctx.drawImage(img, 0, 0, W, H);
  const pos = parseCode(code);
  if (!pos) return;
  const { c, r } = pos;
  const color = '#00e5ff';

  // Posición estimada del cofre en la foto (cruce de su letra y su número)
  const mx = (LETTER_BADGES[c][0] + NUMBER_BADGES[r][0] - ORIGIN[0]) * K;
  const my = (LETTER_BADGES[c][1] + NUMBER_BADGES[r][1] - ORIGIN[1]) * K;
  const inPhoto = mx < PHOTO.right * K && my < PHOTO.bottom * K;

  // Oscurece la foto salvo alrededor del cofre
  if (inPhoto) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, PHOTO.right * K, PHOTO.bottom * K);
    ctx.arc(mx, my, 75, 0, Math.PI * 2, true);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fill('evenodd');
    ctx.restore();
  }

  // Líneas guía desde la letra y el número hasta el cofre
  ctx.save();
  ctx.setLineDash([10, 8]); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,229,255,0.75)';
  ctx.beginPath();
  ctx.moveTo(LETTER_BADGES[c][0] * K, LETTER_BADGES[c][1] * K); ctx.lineTo(mx, my);
  ctx.moveTo(NUMBER_BADGES[r][0] * K, NUMBER_BADGES[r][1] * K); ctx.lineTo(mx, my);
  ctx.stroke();
  ctx.restore();

  // Letra y número resaltados
  glowRect(ctx, ...LETTER_BADGES[c], 50, 50, color);
  glowRect(ctx, ...NUMBER_BADGES[r], 50, 50, color);

  // Marcador sobre el cofre
  ctx.save();
  ctx.shadowColor = color; ctx.shadowBlur = 30;
  ctx.strokeStyle = color; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(mx, my, 34, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(mx, my, 50, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();

  // Etiqueta junto al marcador
  const label = `COFRE ${code}`;
  ctx.save();
  ctx.font = 'bold 30px Arial, sans-serif';
  const tw = ctx.measureText(label).width;
  const fitsRight = mx + 60 + tw + 28 < PHOTO.right * K;
  const lx = fitsRight ? mx + 60 : mx - 60 - tw - 28, ly = Math.max(10, my - 70);
  ctx.fillStyle = 'rgba(5,10,20,0.88)'; ctx.strokeStyle = color; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(lx, ly, tw + 28, 46, 8); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.fillText(label, lx + 14, ly + 33);
  ctx.restore();

  // Casilla en la grilla 8×8
  glowRect(ctx, GRID_X[c], GRID_Y[r], 56, 56, color);
  ctx.save();
  ctx.fillStyle = 'rgba(0,229,255,0.18)';
  ctx.fillRect((GRID_X[c] - 28) * K, (GRID_Y[r] - 28) * K, 56 * K, 56 * K);
  ctx.restore();

  // Título sobre la grilla
  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = color; ctx.font = 'bold 64px Arial, sans-serif';
  ctx.shadowColor = color; ctx.shadowBlur = 18;
  ctx.fillText(code, 1762 * K, 165 * K);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#e6e6f0'; ctx.font = 'bold 26px Arial, sans-serif';
  ctx.fillText(playerName ? `Reequipo de ${playerName}` : 'Tu reequipo está acá', 1762 * K, 212 * K);
  ctx.restore();
}

export default function ChestMap({ code, playerName, maxWidth = 900 }) {
  const canvasRef = useRef(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
      draw(canvas.getContext('2d'), img, code, playerName);
    };
    img.onerror = () => setError(true);
    img.src = MAP_SRC;
  }, [code, playerName]);

  const download = () => {
    canvasRef.current?.toBlob(blob => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `reequipo-cofre-${code}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }, 'image/png');
  };

  if (error) return <div className="alert alert-error">No se pudo cargar el mapa de cofres.</div>;
  return (
    <div style={{ maxWidth }}>
      <canvas ref={canvasRef} style={{ width: '100%', height: 'auto', display: 'block', borderRadius: 8, border: '1px solid #1e1e30' }} />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.72rem', color: '#5a5a7a' }}>La letra marca la fila de cofres y el número la posición dentro de la fila.</span>
        <button className="btn btn-secondary btn-sm" onClick={download}>⬇️ Descargar imagen</button>
      </div>
    </div>
  );
}
