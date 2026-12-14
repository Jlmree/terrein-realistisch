// Terreinmesh uit het AHN met de luchtfoto, plus het maquetteblok eromheen.
import * as THREE from 'three';

export function maakHoogtevelden(data) {
  const { n, maat } = data;
  const dtm = data.dtm;
  let min = Infinity, max = -Infinity;
  for (const v of dtm) { if (v < min) min = v; if (v > max) max = v; }
  const basis = min;

  // x = oost, z = zuid (dus -z = noord), y = NAP - basis
  const bemonster = (raster, x, z) => {
    const fx = THREE.MathUtils.clamp((x / maat + 0.5) * n - 0.5, 0, n - 1.001);
    const fy = THREE.MathUtils.clamp((z / maat + 0.5) * n - 0.5, 0, n - 1.001);
    const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
    const a = raster[j * n + i], b = raster[j * n + i + 1], c = raster[(j + 1) * n + i], d = raster[(j + 1) * n + i + 1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  };

  return {
    maat, basis, bereik: max - min, raster: dtm, n,
    hoogteOp: (x, z) => bemonster(dtm, x, z) - basis,
    bemonster
  };
}

export function maakTerrein(velden, segmenten, textuur, aanpassing) {
  const { maat } = velden;
  const s = segmenten;
  const pos = new Float32Array((s + 1) * (s + 1) * 3);
  const uv = new Float32Array((s + 1) * (s + 1) * 2);
  for (let j = 0; j <= s; j++) {
    for (let i = 0; i <= s; i++) {
      const k = j * (s + 1) + i;
      const x = (i / s - 0.5) * maat, z = (j / s - 0.5) * maat;
      pos[k * 3] = x;
      pos[k * 3 + 1] = velden.hoogteOp(x, z) + (aanpassing?.(x, z) ?? 0);
      pos[k * 3 + 2] = z;
      uv[k * 2] = i / s;
      uv[k * 2 + 1] = 1 - j / s;
    }
  }
  const index = new Uint32Array(s * s * 6);
  let t = 0;
  for (let j = 0; j < s; j++) {
    for (let i = 0; i < s; i++) {
      const a = j * (s + 1) + i, b = a + 1, c = a + s + 1, d = c + 1;
      index[t++] = a; index[t++] = c; index[t++] = b;
      index[t++] = b; index[t++] = c; index[t++] = d;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeVertexNormals();
  const materiaal = new THREE.MeshStandardMaterial({ map: textuur, roughness: 0.96, metalness: 0 });
  const mesh = new THREE.Mesh(geo, materiaal);
  mesh.name = 'Terrein';
  mesh.receiveShadow = true;
  mesh.castShadow = velden.bereik > 2;
  return mesh;
}

// Grondlagen aan de zijkant: graszode, teelaarde, zand, keileem.
export function maakMaquetteblok(velden, segmenten) {
  const { maat } = velden;
  const h = maat / 2;
  const diepte = Math.max(6, maat * 0.04);
  const bodem = -diepte;
  const lagen = [
    { tot: 0.25, kleur: '#4a5a2c' },
    { tot: 1.1, kleur: '#3b2a1c' },
    { tot: diepte * 0.45, kleur: '#a8875a' },
    { tot: diepte * 0.7, kleur: '#8a6b47' },
    { tot: Infinity, kleur: '#6e5b4c' }
  ].map(l => ({ tot: l.tot, kleur: new THREE.Color(l.kleur) }));

  const pos = [], kleur = [], normaal = [];
  const zijden = [
    { p: t => [-h + t * maat, h], n: [0, 0, 1] },
    { p: t => [h, h - t * maat], n: [1, 0, 0] },
    { p: t => [h - t * maat, -h], n: [0, 0, -1] },
    { p: t => [-h, -h + t * maat], n: [-1, 0, 0] }
  ];
  const vlak = (punten, k, n) => {
    for (const i of [0, 1, 2, 2, 1, 3]) {
      pos.push(...punten[i]);
      kleur.push(k.r, k.g, k.b);
      normaal.push(...n);
    }
  };
  for (const zijde of zijden) {
    for (let i = 0; i < segmenten; i++) {
      const [x0, z0] = zijde.p(i / segmenten);
      const [x1, z1] = zijde.p((i + 1) / segmenten);
      const top0 = velden.hoogteOp(x0, z0), top1 = velden.hoogteOp(x1, z1);
      let van = 0;
      lagen.forEach((laag, li) => {
        // lichte golving in de laaggrenzen
        const golf = x => (li < 1 ? 0 : Math.sin(x * 0.07) * 0.25 + Math.sin(x * 0.021) * 0.5);
        const onder0 = Math.max(bodem, top0 - laag.tot + golf(x0 + z0));
        const onder1 = Math.max(bodem, top1 - laag.tot + golf(x1 + z1));
        const boven0 = li === 0 ? top0 : van[0];
        const boven1 = li === 0 ? top1 : van[1];
        vlak([[x0, boven0, z0], [x0, onder0, z0], [x1, boven1, z1], [x1, onder1, z1]], laag.kleur, zijde.n);
        van = [onder0, onder1];
      });
    }
  }
  const k = lagen.at(-1).kleur;
  vlak([[-h, bodem, -h], [h, bodem, -h], [-h, bodem, h], [h, bodem, h]], k, [0, -1, 0]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normaal, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(kleur, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }));
  mesh.name = 'Maquetteblok';
  mesh.receiveShadow = true;
  return mesh;
}

// Hoogteversterking: Nederland is op ware schaal nauwelijks als reliëf te zien.
export function versterkFactor(data, keuze) {
  if (keuze !== 'auto') return Number(keuze);
  // buiten Nederland is de hoogtedata grof; versterken blaast vooral de meetruis op
  if (data.bron === 'europa') return 1;
  const v = [];
  for (let i = 0; i < data.dtm.length; i += 7) v.push(data.dtm[i]);
  v.sort((a, b) => a - b);
  const reliëf = (v[Math.floor(v.length * 0.98)] - v[Math.floor(v.length * 0.02)]) / data.maat;
  return reliëf < 0.02 ? 3 : reliëf < 0.05 ? 2 : reliëf < 0.09 ? 1.4 : 1;
}

// Geeft een kopie van de data met versterkte maaiveldhoogtes (t.o.v. NAP 0).
// Gebouwen en objecten behouden hun eigen afmetingen en schuiven mee omhoog of omlaag.
export function versterkHoogtes(data, f) {
  if (f === 1) return data;
  const dtm = data.dtm.map(v => v * f);
  const dsm = data.dsm.map((v, i) => dtm[i] + (v - data.dtm[i]));
  const lod22 = data.gebouwen.lod22?.map(pand => {
    let maaiveld = pand.maaiveld;
    if (maaiveld == null) {
      maaiveld = Infinity;
      for (let i = 2; i < pand.verts.length; i += 3) maaiveld = Math.min(maaiveld, pand.verts[i]);
    }
    const verts = Float32Array.from(pand.verts);
    for (let i = 2; i < verts.length; i += 3) verts[i] += maaiveld * (f - 1);
    return { ...pand, verts, maaiveld: maaiveld * f };
  }) ?? null;
  return { ...data, dtm, dsm, gebouwen: { ...data.gebouwen, lod22 } };
}

// Gladgestreken maaiveld per hoekpunt, zodat hoogtelijnen rustig lopen zoals op een topokaart.
export function zetLijnHoogte(geometrie, velden, data, straal = 9) {
  const { n, maat, dtm } = data;
  const r = Math.max(1, Math.round(straal / (maat / n)));
  const veeg = (bron, stap, over) => {
    const uit = new Float32Array(bron.length);
    for (let a = 0; a < n; a++) {
      for (let b = 0; b < n; b++) {
        let som = 0;
        for (let k = -r; k <= r; k++) som += bron[a * over + Math.min(n - 1, Math.max(0, b + k)) * stap];
        uit[a * over + b * stap] = som / (2 * r + 1);
      }
    }
    return uit;
  };
  let glad = dtm;
  for (let i = 0; i < 2; i++) glad = veeg(veeg(glad, 1, n), n, 1);
  const pos = geometrie.attributes.position;
  const h = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) h[i] = velden.bemonster(glad, pos.getX(i), pos.getZ(i)) - velden.basis;
  geometrie.setAttribute('lijnH', new THREE.BufferAttribute(h, 1));
}
