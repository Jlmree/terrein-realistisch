// Procedurele texturen (canvas), zodat er geen externe afbeeldingen nodig zijn.
import * as THREE from 'three';

export function toeval(zaad) {
  let a = zaad >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function textuur(breedte, hoogte, teken, meterX, meterY) {
  const c = document.createElement('canvas');
  c.width = breedte;
  c.height = hoogte;
  teken(c.getContext('2d'), breedte, hoogte, toeval(breedte * 31 + hoogte));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.repeat.set(1 / meterX, 1 / meterY); // UV's zijn in meters
  return t;
}

// Lichte baksteen; de kleur komt per pand uit de vertexkleur.
export const baksteen = () => textuur(256, 256, (g, w, h, r) => {
  g.fillStyle = '#cfc8bd';
  g.fillRect(0, 0, w, h);
  const rh = h / 16, bw = w / 6;
  for (let y = 0; y < 16; y++) {
    for (let x = -1; x < 6; x++) {
      const v = 190 + r() * 65;
      g.fillStyle = `rgb(${v},${v * (0.93 + r() * 0.05)},${v * (0.9 + r() * 0.06)})`;
      g.fillRect(x * bw + (y % 2) * bw / 2 + 1.5, y * rh + 1.5, bw - 3, rh - 3);
    }
  }
}, 1.3, 1.1);

export const dakpannen = () => textuur(256, 256, (g, w, h, r) => {
  const rijen = 8, kol = 8, rh = h / rijen, kw = w / kol;
  for (let y = 0; y < rijen; y++) {
    for (let x = 0; x < kol; x++) {
      const v = 170 + r() * 70;
      const vul = g.createLinearGradient(x * kw, 0, (x + 1) * kw, 0);
      vul.addColorStop(0, `rgb(${v * 0.6},${v * 0.6},${v * 0.6})`);
      vul.addColorStop(0.45, `rgb(${v},${v},${v})`);
      vul.addColorStop(1, `rgb(${v * 0.72},${v * 0.72},${v * 0.72})`);
      g.fillStyle = vul;
      g.fillRect(x * kw, y * rh, kw, rh);
      g.fillStyle = 'rgba(0,0,0,.35)';
      g.fillRect(x * kw, (y + 1) * rh - 4, kw, 4);
    }
  }
}, 2.4, 2.6);

export const platdak = () => textuur(256, 256, (g, w, h, r) => {
  g.fillStyle = '#b4b4b2';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 5000; i++) {
    const v = 120 + r() * 120;
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(r() * w, r() * h, 2, 2);
  }
}, 4, 4);
