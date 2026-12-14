// Blijvende schade: uitgegraven kraters, ingestorte huizen, kapotte bomen en branden.
import * as THREE from 'three';
import { baksteen } from './texturen.js';

const tussen = (a, b) => a + Math.random() * (b - a);
const hak = (a, b, c = 0) => Math.abs(Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453) % 1;

function binnen(x, z, ring) {
  let in_ = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[j];
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) in_ = !in_;
  }
  return in_;
}

function afstandTotRing(x, z, ring) {
  let d = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
    const dx = bx - ax, dz = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return d;
}

// Voorraad losse stukken die blijven liggen (puin, stammen, stronken).
function voorraad(groep, geo, materiaal, max) {
  const mesh = new THREE.InstancedMesh(geo, materiaal, max);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.count = 0;
  groep.add(mesh);
  let volgende = 0;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const p = new THREE.Vector3(), s = new THREE.Vector3();
  return {
    mesh,
    voeg(x, y, z, sx, sy, sz, rx, ry, rz, kleur) {
      const i = volgende++ % max;
      mesh.setMatrixAt(i, m.compose(p.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), s.set(sx, sy, sz)));
      mesh.setColorAt(i, kleur);
      mesh.count = Math.max(mesh.count, i + 1);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    },
    wis() { volgende = 0; mesh.count = 0; }
  };
}

export class Verwoesting {
  constructor(viewer, groep, zwak) {
    this.viewer = viewer;
    this.groep = groep;
    this.zwak = zwak; // telefoon: minder stukken
    const mat = o => new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true, ...o });
    this.puin = voorraad(groep, new THREE.BoxGeometry(1, 1, 1), mat(), zwak ? 3500 : 7000);
    this.kluiten = voorraad(groep, new THREE.DodecahedronGeometry(1, 0), mat(), zwak ? 1500 : 3000);
    this.stammen = voorraad(groep, new THREE.CylinderGeometry(0.6, 1, 1, 6), mat(), zwak ? 500 : 1200);
    // afgeknapte stronk met splinters
    const stronk = new THREE.CylinderGeometry(0.75, 1, 1, 7, 1);
    const sp = stronk.attributes.position;
    for (let i = 0; i < sp.count; i++) if (sp.getY(i) > 0) sp.setY(i, 0.5 + hak(sp.getX(i), sp.getZ(i)) * 0.9 - 0.3);
    this.stronken = voorraad(groep, stronk, mat(), zwak ? 500 : 1200);

    this.wanden = new THREE.Group();
    this.kraters = new THREE.Group();
    groep.add(this.wanden, this.kraters);
    this.kraterMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 1, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });
    this.wandMat = new THREE.MeshStandardMaterial({ map: baksteen(), vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });

    this.doek = document.createElement('canvas');
    this.doek.width = this.doek.height = 2048;
    this.schade = new THREE.CanvasTexture(this.doek);
    this.branden = [];
  }

  begin(velden) {
    this.wis();
    this.velden = velden;
    this.origineel = velden.raster.slice();
    this.panden = null;
  }

  wis() {
    for (const groep of [this.wanden, this.kraters]) {
      for (const m of [...groep.children]) { m.removeFromParent(); m.geometry.dispose(); }
    }
    for (const v of [this.puin, this.kluiten, this.stammen, this.stronken]) v.wis();
    this.branden = [];
    this.gesloopt = new Set();
    this.gekapt = new Set();
    this.vuil = null;
    this.doek.getContext('2d').clearRect(0, 0, 2048, 2048);
    this.schade.needsUpdate = true;
  }

  brand(x, y, z, kracht, rookAlleen = false, duur = Infinity) {
    const max = this.zwak ? 7 : 14;
    if (this.branden.some(b => Math.hypot(b.p.x - x, b.p.z - z) < 4)) return;
    if (this.branden.length >= max) this.branden.shift();
    this.branden.push({ p: new THREE.Vector3(x, y, z), kracht, rookAlleen, duur, leeftijd: 0, klok: 0, rookKlok: 0 });
  }

  // --- kraters ---------------------------------------------------------------
  krater(cx, cz, R) {
    const v = this.velden, D = 0.32 * R, wal = Math.min(0.16 * R, 0.6 + 0.06 * R);
    const profiel = f => (f < 1 ? -D * (1 - f * f) + wal * f ** 6 : wal * Math.max(0, 1 - (f - 1) / 0.9) ** 2);

    // 1. het zichtbare oppervlak, op basis van de grond zoals die nu is
    const stralen = R > 6 ? 20 : 14, hoeken = R > 6 ? 56 : 36, pos = [], kleur = [], index = [];
    const rand = Array.from({ length: hoeken }, () => tussen(0.82, 1.18));
    const tint = new THREE.Color();
    for (let i = 0; i <= stralen; i++) {
      const f = i / stralen * 1.9;
      for (let j = 0; j < hoeken; j++) {
        const h = j / hoeken * 6.283, s = f * R * rand[j];
        const x = cx + Math.cos(h) * s, z = cz + Math.sin(h) * s;
        const ruw = i ? (hak(x, z) - 0.5) * 0.09 * R : 0;
        pos.push(x, v.hoogteOp(x, z) + profiel(f) + 0.07 + ruw, z);
        tint.set(f < 0.45 ? '#120c08' : f < 0.85 ? '#35230f' : f < 1.2 ? '#5b4128' : '#4a3722').multiplyScalar(tussen(0.65, 1.3));
        kleur.push(tint.r, tint.g, tint.b, f < 1.25 ? 1 : Math.max(0, 1 - (f - 1.25) / 0.65));
      }
    }
    for (let i = 0; i < stralen; i++) {
      for (let j = 0; j < hoeken; j++) {
        const a = i * hoeken + j, b = i * hoeken + (j + 1) % hoeken;
        index.push(a, b, a + hoeken, b, b + hoeken, a + hoeken);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(kleur, 4));
    geo.setIndex(index);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, this.kraterMat);
    mesh.receiveShadow = true;
    this.kraters.add(mesh);

    // 2. het terrein eronder echt uitgraven
    const { raster, n, maat } = v, cel = maat / n;
    const bereik = R * 1.35;
    const index0 = w => Math.floor((w / maat + 0.5) * n - 0.5);
    for (let j = Math.max(0, index0(cz - bereik)); j <= Math.min(n - 1, index0(cz + bereik) + 1); j++) {
      for (let i = Math.max(0, index0(cx - bereik)); i <= Math.min(n - 1, index0(cx + bereik) + 1); i++) {
        const f = Math.hypot((i + 0.5) * cel - maat / 2 - cx, (j + 0.5) * cel - maat / 2 - cz) / R;
        if (f > 1.1) continue;
        const k = j * n + i;
        raster[k] = Math.max(this.origineel[k] - D * 1.4 - 0.5, raster[k] + Math.min(0, profiel(f)) - 0.3);
      }
    }
    this.vuil = this.vuil
      ? { x0: Math.min(this.vuil.x0, cx - bereik), x1: Math.max(this.vuil.x1, cx + bereik), z0: Math.min(this.vuil.z0, cz - bereik), z1: Math.max(this.vuil.z1, cz + bereik) }
      : { x0: cx - bereik, x1: cx + bereik, z0: cz - bereik, z1: cz + bereik };

    // uitgeworpen aardkluiten
    const aantal = Math.round(R * (this.zwak ? 9 : 16));
    for (let i = 0; i < aantal; i++) {
      const h = tussen(0, 6.283), f = 0.85 + Math.random() ** 2 * 2.2;
      const x = cx + Math.cos(h) * f * R, z = cz + Math.sin(h) * f * R;
      const s = tussen(0.08, 0.09 * R + 0.12) * (f > 1.8 ? 0.6 : 1);
      this.kluiten.voeg(x, v.hoogteOp(x, z) + (f < 1.3 ? wal * 0.6 : 0) + s * 0.3, z, s, s * tussen(0.5, 0.9), s,
        tussen(0, 6), tussen(0, 6), tussen(0, 6), tint.set('#4a3421').multiplyScalar(tussen(0.6, 1.4)));
    }
    this.schroei(cx, cz, R * 2.8);
  }

  // terreinmesh bijwerken, hooguit één keer per beeld
  werkTerreinBij() {
    if (!this.vuil) return;
    const { x0, x1, z0, z1 } = this.vuil;
    this.vuil = null;
    const geo = this.viewer.terrein.geometry, pos = geo.attributes.position;
    const s = Math.round(Math.sqrt(pos.count)) - 1, maat = this.velden.maat, rij = s + 1;
    const nr = w => Math.min(s, Math.max(0, Math.round((w / maat + 0.5) * s)));
    const marge = maat / s * 2;
    for (let j = nr(z0 - marge); j <= nr(z1 + marge); j++) {
      for (let i = nr(x0 - marge); i <= nr(x1 + marge); i++) {
        const k = j * rij + i;
        pos.setY(k, this.velden.hoogteOp(pos.getX(k), pos.getZ(k)));
      }
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  }

  // zwartgeblakerde en omgewoelde grond in de terreintextuur
  schroei(x, z, straal) {
    const g = this.doek.getContext('2d'), s = 2048 / this.velden.maat;
    const px = (x + this.velden.maat / 2) * s, py = (z + this.velden.maat / 2) * s;
    const vlek = (ax, ay, r, sterk) => {
      const v = g.createRadialGradient(ax, ay, 0, ax, ay, r);
      v.addColorStop(0, `rgba(14,10,6,${sterk})`);
      v.addColorStop(1, 'rgba(14,10,6,0)');
      g.fillStyle = v;
      g.fillRect(ax - r, ay - r, r * 2, r * 2);
    };
    vlek(px, py, straal * s * 0.8, 0.85);
    // uitwaaierende vegen
    for (let i = 0; i < 34; i++) {
      const h = tussen(0, 6.283), lang = tussen(0.5, 1.35) * straal * s;
      for (let k = 0.3; k < 1; k += 0.14) vlek(px + Math.cos(h) * lang * k, py + Math.sin(h) * lang * k, (1.1 - k) * straal * s * 0.2, 0.4);
    }
    for (let i = 0; i < 260; i++) {
      const h = tussen(0, 6.283), d = Math.sqrt(Math.random()) * straal * s * 1.25;
      vlek(px + Math.cos(h) * d, py + Math.sin(h) * d, tussen(0.3, 1.4) * s, 0.7);
    }
    this.schade.needsUpdate = true;
  }

  // --- gebouwen --------------------------------------------------------------
  leesPanden() {
    const data = this.viewer.data, { basis } = this.velden;
    const uit = [];
    for (const pand of data.gebouwen.lod22 ?? []) {
      const punt = i => [pand.verts[i * 3], pand.verts[i * 3 + 2] - basis, -pand.verts[i * 3 + 1]];
      const ringen = [], wanden = [];
      let grond = Infinity, top = -Infinity;
      for (let i = 0; i < pand.verts.length; i += 3) {
        grond = Math.min(grond, pand.verts[i + 2] - basis);
        top = Math.max(top, pand.verts[i + 2] - basis);
      }
      for (const vlak of pand.vlakken) {
        const punten = vlak.ringen[0].map(punt);
        if (vlak.dak) { ringen.push(punten.map(p => [p[0], p[2]])); continue; }
        punten.forEach((a, i) => {
          const b = punten[(i + 1) % punten.length];
          if (a[1] < grond + 0.8 && b[1] < grond + 0.8) wanden.push([a[0], a[2], b[0], b[2]]);
        });
      }
      uit.push({ ringen, wanden, grond, top });
    }
    for (const pand of data.gebouwen.footprints ?? []) {
      const ring = pand.ringen[0].map(([x, y]) => [x, -y]);
      const grond = Math.min(...ring.map(p => this.velden.hoogteOp(...p)));
      const wanden = ring.map((a, i) => [...a, ...ring[(i + 1) % ring.length]]);
      uit.push({ ringen: [ring], wanden, grond, top: grond + (pand.hoogte ?? 6) });
    }
    for (const p of uit) {
      const xs = p.ringen.flat().map(q => q[0]), zs = p.ringen.flat().map(q => q[1]);
      p.x0 = Math.min(...xs); p.x1 = Math.max(...xs); p.z0 = Math.min(...zs); p.z1 = Math.max(...zs);
      p.x = (p.x0 + p.x1) / 2; p.z = (p.z0 + p.z1) / 2;
    }
    return uit;
  }

  // Huizen binnen 'sloop' storten in; binnen 'schade' raken ze verzakt en geblakerd.
  gebouwen(plek, sloop, schade, brandKans) {
    this.panden ??= this.leesPanden();
    const om = [];
    for (const p of this.panden) {
      if (this.gesloopt.has(p) || !p.ringen.length) continue;
      const dx = Math.max(p.x0 - plek.x, 0, plek.x - p.x1), dz = Math.max(p.z0 - plek.z, 0, plek.z - p.z1);
      if (Math.hypot(dx, dz) < sloop) om.push(p);
    }
    const meshes = this.viewer.wereld.getObjectByName('Gebouwen')?.children ?? [];
    const kleuren = new Map();
    for (const mesh of meshes) {
      const geo = mesh.geometry, pos = geo.attributes.position, col = geo.attributes.color;
      let geraakt = false;
      for (let i = 0; i < pos.count; i += 3) {
        const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
        const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
        const p = om.find(q => x > q.x0 - 0.6 && x < q.x1 + 0.6 && z > q.z0 - 0.6 && z < q.z1 + 0.6 &&
          q.ringen.some(r => binnen(x, z, r) || afstandTotRing(x, z, r) < 0.45));
        if (!p) continue;
        if (mesh.name === 'Muren' && !kleuren.has(p)) kleuren.set(p, new THREE.Color(col.getX(i), col.getY(i), col.getZ(i)));
        for (let k = 1; k < 3; k++) pos.setXYZ(i + k, pos.getX(i), pos.getY(i), pos.getZ(i));
        geraakt = true;
      }
      // omliggende huizen: verzakt en geblakerd
      for (let i = 0; i < pos.count; i++) {
        const d = Math.hypot(pos.getX(i) - plek.x, pos.getZ(i) - plek.z);
        if (d > schade) continue;
        const grond = this.velden.hoogteOp(pos.getX(i), pos.getZ(i)), boven = pos.getY(i) - grond;
        if (boven < 0.6) continue;
        const ruis = hak(pos.getX(i), pos.getZ(i), pos.getY(i));
        const dichtbij = 1 - d / schade;
        pos.setY(i, grond + boven * (1 - dichtbij * (0.15 + 0.45 * ruis)));
        const f = 1 - dichtbij * 0.7;
        col.setXYZ(i, col.getX(i) * f, col.getY(i) * f * 0.97, col.getZ(i) * f * 0.94);
        geraakt = true;
      }
      if (!geraakt) continue;
      pos.needsUpdate = col.needsUpdate = true;
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
    }
    om.forEach((p, nr) => {
      this.gesloopt.add(p);
      this.ruine(p, plek, kleuren.get(p) ?? new THREE.Color('#8a5a44'));
      // het eerste ingestorte huis vliegt altijd in brand
      if (nr === 0 ? brandKans > 0 : Math.random() < brandKans) {
        this.brand(p.x + tussen(-1, 1), p.grond + tussen(0.8, 2), p.z + tussen(-1, 1), Math.min(2.4, 1 + (p.x1 - p.x0) / 14));
      }
    });
  }

  // Afgebrokkelde muren met een puinhoop erin en eromheen.
  ruine(p, plek, muurKleur) {
    const hoog = Math.min(9, p.top - p.grond);
    const pos = [], uv = [], kleur = [], k = new THREE.Color();
    for (const [ax, az, bx, bz] of p.wanden) {
      const lang = Math.hypot(bx - ax, bz - az);
      const n = Math.ceil(lang / 0.8);
      if (!n) continue;
      const hoogte = i => {
        const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n;
        // lage brokkelmuur, hier en daar een hoek die overeind bleef
        const grof = hak(Math.round(x / 2.7), Math.round(z / 2.7)), fijn = hak(x, z);
        const staat = grof > 0.82 ? 0.75 : grof * 0.38;
        const weg = Math.min(1, Math.hypot(x - plek.x, z - plek.z) / 14);
        return [x, z, Math.max(0.15, hoog * staat * (0.35 + 0.65 * weg) + (fijn - 0.4) * 0.9)];
      };
      for (let i = 0; i < n; i++) {
        const [x0, z0, h0] = hoogte(i), [x1, z1, h1] = hoogte(i + 1);
        const g0 = this.velden.hoogteOp(x0, z0) - 0.2, g1 = this.velden.hoogteOp(x1, z1) - 0.2;
        const hoeken = [[x0, g0, z0, 0, 0], [x1, g1, z1, 1, 0], [x1, p.grond + h1, z1, 1, h1], [x0, p.grond + h0, z0, 0, h0]];
        for (const j of [0, 1, 2, 0, 2, 3]) {
          const [x, y, z, u, v] = hoeken[j];
          pos.push(x, y, z);
          uv.push((i + u) * lang / n, v);
          k.copy(muurKleur).multiplyScalar(v > 0.5 ? 0.45 : 0.7);
          kleur.push(k.r, k.g, k.b);
        }
      }
    }
    if (pos.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(kleur, 3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, this.wandMat);
      mesh.castShadow = mesh.receiveShadow = true;
      this.wanden.add(mesh);
    }
    const opp = (p.x1 - p.x0) * (p.z1 - p.z0);
    const aantal = Math.min(this.zwak ? 220 : 420, Math.round(opp * (this.zwak ? 1.3 : 2.4)));
    const soorten = [muurKleur.getStyle(), muurKleur.getStyle(), '#8f8a80', '#4a3628', '#6b3327', '#2b2622'];
    for (let i = 0; i < aantal; i++) {
      const x = tussen(p.x0 - 1.5, p.x1 + 1.5), z = tussen(p.z0 - 1.5, p.z1 + 1.5);
      const midden = 1 - Math.min(1, Math.hypot((x - p.x) / (p.x1 - p.x0 + 3), (z - p.z) / (p.z1 - p.z0 + 3)) * 2);
      const y = this.velden.hoogteOp(x, z) + Math.random() * midden * Math.min(2.2, hoog * 0.35);
      const soort = Math.floor(Math.random() * soorten.length);
      const balk = soort === 3, plaat = soort === 4 || (soort === 2 && Math.random() < 0.4);
      const s = tussen(0.2, 0.75);
      this.puin.voeg(x, y, z,
        balk ? tussen(1.5, 3.5) : plaat ? s * 2.6 : s, balk ? 0.16 : plaat ? 0.14 : s * 0.55, balk ? 0.16 : plaat ? s * 2 : s * 0.8,
        tussen(-0.6, 0.6), tussen(0, 6.3), tussen(-0.6, 0.6), k.set(soorten[soort]).multiplyScalar(Math.random() < 0.25 ? tussen(0.08, 0.2) : tussen(0.3, 0.8)));
    }
  }

  // --- bomen -------------------------------------------------------------------
  // Dichtbij: stronk en weggeslagen stam. Verder: kaal, geblakerd en weggedrukt.
  bomen(x, z, weg, om, brandKans) {
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    const as = new THREE.Vector3(), kantel = new THREE.Quaternion(), kleur = new THREE.Color(), hout = new THREE.Color();
    this.viewer.bomen?.traverse(o => {
      if (!o.isInstancedMesh) return;
      let geraakt = false;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        const dx = m.elements[12] - x, dz = m.elements[14] - z, d = Math.hypot(dx, dz);
        if (d > om) continue;
        m.decompose(p, q, s);
        if (s.y < 0.01) continue;
        // alles hangt alleen van de boom af, zodat dichtbij- en veraf-model gelijk vallen
        const ruis = hak(p.x, p.z);
        const plek = `${p.x.toFixed(1)},${p.z.toFixed(1)}`;
        const nieuw = !this.gekapt.has(plek);
        if (d < weg) {
          if (nieuw) {
            const dik = 0.035 * s.y + 0.08, h = 0.5 + ruis * 1.1, hoek = Math.atan2(dz, dx) + (ruis - 0.5);
            const grond = this.velden.hoogteOp(p.x, p.z);
            this.stronken.voeg(p.x, grond + h / 2, p.z, dik * 1.3, h, dik * 1.3, 0, ruis * 6, 0, hout.set('#3a2a1c'));
            const ver = 1 + ruis * 4, lx = p.x + Math.cos(hoek) * ver, lz = p.z + Math.sin(hoek) * ver;
            this.stammen.voeg(lx, this.velden.hoogteOp(lx, lz) + dik, lz, dik, s.y * (0.35 + ruis * 0.4), dik,
              0, -hoek, Math.PI / 2 + (ruis - 0.5) * 0.3, hout.set('#2c2118'));
            if (ruis < brandKans) this.brand(lx, grond + 0.4, lz, 0.55, false, 90);
          }
          s.set(0, 0, 0);
        } else {
          const kracht = 1 - (d - weg) / (om - weg);
          if (nieuw) {
            as.set(dz, 0, -dx).normalize();
            q.premultiply(kantel.setFromAxisAngle(as, kracht * kracht * 1.1 + ruis * 0.15));
            // blad weg
            s.x *= 1 - 0.55 * kracht;
            s.z *= 1 - 0.55 * kracht;
          }
          if (o.instanceColor) {
            o.getColorAt(i, kleur);
            o.setColorAt(i, kleur.multiplyScalar(1 - 0.8 * kracht));
            o.instanceColor.needsUpdate = true;
          }
          if (nieuw && ruis < brandKans * kracht * 0.5) this.brand(p.x, p.y + s.y * 0.5, p.z, 0.6, false, 70);
        }
        o.setMatrixAt(i, m.compose(p, q, s));
        geraakt = true;
      }
      if (geraakt) o.instanceMatrix.needsUpdate = true;
    });
    // pas na alle detailniveaus als gedaan markeren
    this.viewer.bomen?.traverse(o => {
      if (!o.isInstancedMesh) return;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        if (Math.hypot(m.elements[12] - x, m.elements[14] - z) <= om) this.gekapt.add(`${m.elements[12].toFixed(1)},${m.elements[14].toFixed(1)}`);
      }
    });
  }
}
