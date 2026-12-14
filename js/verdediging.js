// Spel: een aanval afslaan. Voertuigen rijden in golven over de wegen naar je stelling,
// jij schakelt ze uit met mortier, houwitser en vliegtuigbommen.
import * as THREE from 'three';
import { MUNITIE } from './scene/artillerie.js';
import { ID } from './scene/klassen.js';

const GOLVEN = 5;
const BEREIK = 320; // langste aanrijroute in meters, zodat een golf niet eindeloos duurt

// snel = rijsnelheid, vuur = schade aan de stelling, aantal = grootte van de golven,
// mik: 'voor' mikt vooruit op een aangetikt voertuig, 'bijna' doet dat onnauwkeurig
const NIVEAUS = {
  makkelijk: { snel: 0.75, vuur: 0.6, aantal: 0.75, mik: 'voor' },
  gemiddeld: { snel: 1, vuur: 1, aantal: 1, mik: 'bijna' },
  moeilijk: { snel: 1.2, vuur: 1.4, aantal: 1.3, mik: null }
};

const SOORTEN = {
  truck: { naam: 'Vrachtwagen', sterkte: 1, snel: 11, vuur: 2 },
  pantser: { naam: 'Pantserwagen', sterkte: 2, snel: 9, vuur: 3 },
  tank: { naam: 'Tank', sterkte: 3, snel: 7, vuur: 5 }
};

// herlaad in seconden; raak = [straal, schade] van binnen naar buiten; vlucht = tijd tot inslag
const WAPENS = {
  mortier: { naam: 'Mortier', m: MUNITIE.mortier, herlaad: 3, granaten: 1, vlucht: 2.6, raak: [[6, 2], [9, 1]] },
  houwitser: { naam: 'Houwitser', m: MUNITIE.houwitser, herlaad: 7, granaten: 2, vlucht: 2.4, raak: [[8, 3], [13, 1]] },
  bom: { naam: 'Bom', m: MUNITIE.mk83, herlaad: 8, granaten: 1, vlucht: 5.6, raak: [[24, 9], [36, 1]] }
};

const $ = id => document.getElementById(id);
const tussen = (a, b) => a + Math.random() * (b - a);

function bouw(delen) {
  const groep = new THREE.Group();
  for (const [geo, kleur, x, y, z] of delen) {
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: kleur, roughness: 0.8, metalness: 0.2 }));
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    groep.add(m);
  }
  return groep;
}

const doos = (b, h, d) => new THREE.BoxGeometry(b, h, d);
const wiel = () => new THREE.CylinderGeometry(0.55, 0.55, 0.4, 10).rotateZ(Math.PI / 2);

// voorkant wijst naar +z
function maakVoertuig(soort) {
  const groen = '#4f5535', donker = '#1c1d1b', zeil = '#6e6648';
  const wielen = zs => zs.flatMap(z => [-1.15, 1.15].map(x => [wiel(), donker, x, 0.55, z]));
  if (soort === 'truck') {
    return bouw([[doos(2.3, 0.4, 6.2), donker, 0, 0.9, 0], [doos(2.4, 1.6, 1.8), groen, 0, 1.9, 2.1],
      [doos(2.4, 1.9, 3.8), zeil, 0, 2.05, -1], ...wielen([2.2, -0.8, -2.2])]);
  }
  if (soort === 'pantser') {
    return bouw([[doos(2.5, 1.3, 5.4), groen, 0, 1.4, 0], [doos(1.5, 0.7, 1.8), groen, 0, 2.4, -0.3],
      [doos(0.14, 0.14, 2), donker, 0, 2.45, 1.4], ...wielen([1.9, 0.6, -0.7, -2])]);
  }
  return bouw([[doos(0.7, 1, 6.6), donker, -1.35, 0.6, 0], [doos(0.7, 1, 6.6), donker, 1.35, 0.6, 0],
    [doos(2.6, 1, 6.2), groen, 0, 1.45, 0], [doos(2.2, 0.9, 2.7), groen, 0, 2.4, -0.4],
    [new THREE.CylinderGeometry(0.14, 0.14, 4.2, 8).rotateX(Math.PI / 2), donker, 0, 2.45, 3]]);
}

function maakStelling() {
  const zak = '#9a8a62', tent = '#515a39';
  const delen = [[doos(4.5, 2, 3.5), tent, 0, 1, 0], [new THREE.CylinderGeometry(0.07, 0.07, 7, 6), '#cccccc', 3, 3.5, 2],
    [doos(2.2, 1.3, 0.05), '#1f5fbf', 4.1, 6.3, 2]];
  const groep = bouw(delen);
  for (let i = 0; i < 26; i++) {
    const h = i / 26 * Math.PI * 2;
    const z = bouw([[doos(1.7, 0.8, 0.8), zak, 0, 0.4, 0]]);
    z.position.set(Math.cos(h) * 6.5, 0, Math.sin(h) * 6.5);
    z.rotation.y = Math.PI / 2 - h;
    groep.add(z);
  }
  return groep;
}

const kegel = (straal, hoog, kleur) => {
  const k = new THREE.Mesh(new THREE.ConeGeometry(straal, hoog, 4).rotateX(Math.PI),
    new THREE.MeshBasicMaterial({ color: kleur, fog: false, depthTest: false, transparent: true }));
  k.renderOrder = 20;
  return k;
};

export class Verdediging {
  constructor(viewer) {
    this.viewer = viewer;
    this.actief = false;
    this.stap = dt => this.werkBij(dt);
  }

  // de dichtstbijzijnde droge plek buiten een gebouw; jij kiest, dus verder geen eisen
  vrijePlek(x, z) {
    const { rasters, velden } = this.viewer;
    const h = velden.maat / 2 - 8;
    const goed = (px, pz) => {
      if (Math.abs(px) > h || Math.abs(pz) > h) return false;
      return [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].every(([dx, dz]) =>
        !rasters.bebouwd(px + dx, pz + dz) && rasters.klasseOp(px + dx, pz + dz) !== ID.water);
    };
    for (let r = 0; r <= 60; r += 2) {
      for (let a = 0; a < 6.283; a += 2 / Math.max(r, 2)) {
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (goed(px, pz)) return new THREE.Vector3(px, velden.hoogteOp(px, pz), pz);
      }
    }
    return null;
  }

  // bomen rond de stelling weghalen
  maakVrij(plek, straal) {
    const m = new THREE.Matrix4();
    this.viewer.bomen?.traverse(o => {
      if (!o.isInstancedMesh) return;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        if (Math.hypot(m.elements[12] - plek.x, m.elements[14] - plek.z) < straal) o.setMatrixAt(i, m.makeScale(0, 0, 0));
      }
      o.instanceMatrix.needsUpdate = true;
    });
  }

  // --- routes ------------------------------------------------------------------
  // Kortste weg van elke cel naar de stelling (Dijkstra): wegen zijn goedkoop, huizen en water dicht.
  maakRoutes(post, dwars = false) {
    const { rasters, velden } = this.viewer;
    const maat = velden.maat, cel = Math.max(3, maat / 320), n = Math.ceil(maat / cel);
    const midden = i => (i + 0.5) * cel - maat / 2;
    const prijs = new Float32Array(n * n), brug = new Uint8Array(n * n);
    const snel = { [ID.asfalt]: 1, [ID.klinkers]: 1, [ID.grind]: 1.3, [ID.zandpad]: 1.3, [ID.loofbos]: 8, [ID.naaldbos]: 8,
      [ID.gemengdbos]: 8, [ID.struiken]: 7, [ID.boomteelt]: 7, [ID.riet]: 7, [ID.greppel]: 7 };
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = midden(i), z = midden(j), k = j * n + i;
        const r = Math.floor((z / maat + 0.5) * rasters.m) * rasters.m + Math.floor((x / maat + 0.5) * rasters.m);
        brug[k] = rasters.gebouw[r] === 2 ? 1 : 0;
        const klasse = rasters.klasseOp(x, z);
        if (brug[k]) prijs[k] = 1;
        else if (klasse === ID.water) prijs[k] = Infinity;
        // ingesloten basis: dan desnoods dwars door de bebouwing
        else if (rasters.gebouw[r] === 1) prijs[k] = dwars ? 15 : Infinity;
        else prijs[k] = snel[klasse] ?? 4;
      }
    }
    const kost = new Float64Array(n * n).fill(Infinity), lengte = new Float32Array(n * n), volgende = new Int32Array(n * n).fill(-1);
    const hoop = [];
    const erin = (w, k) => {
      let i = hoop.push([w, k]) - 1;
      while (i && hoop[(i - 1) >> 1][0] > w) { hoop[i] = hoop[(i - 1) >> 1]; i = (i - 1) >> 1; }
      hoop[i] = [w, k];
    };
    const eruit = () => {
      const top = hoop[0], laatst = hoop.pop();
      if (hoop.length) {
        let i = 0;
        for (;;) {
          let c = 2 * i + 1;
          if (c >= hoop.length) break;
          if (c + 1 < hoop.length && hoop[c + 1][0] < hoop[c][0]) c++;
          if (hoop[c][0] >= laatst[0]) break;
          hoop[i] = hoop[c];
          i = c;
        }
        hoop[i] = laatst;
      }
      return top;
    };
    const start = Math.floor((post.z + maat / 2) / cel) * n + Math.floor((post.x + maat / 2) / cel);
    kost[start] = 0;
    erin(0, start);
    while (hoop.length) {
      const [w, k] = eruit();
      if (w > kost[k]) continue;
      const x = k % n, y = (k - x) / n;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const a = x + dx, b = y + dy;
          if ((!dx && !dy) || a < 0 || b < 0 || a >= n || b >= n) continue;
          const q = b * n + a;
          // niet schuin langs een hoek van een huis snijden
          if (prijs[q] === Infinity || (dx && dy && (prijs[y * n + a] === Infinity || prijs[b * n + x] === Infinity))) continue;
          const d = (dx && dy ? 1.414 : 1) * cel;
          const nieuw = kost[k] + d * prijs[q];
          if (nieuw >= kost[q]) continue;
          kost[q] = nieuw;
          lengte[q] = lengte[k] + d;
          volgende[q] = k;
          erin(nieuw, q);
        }
      }
    }
    return { n, cel, midden, prijs, brug, kost, lengte, volgende };
  }

  // beginpunten van de aanval: ver genoeg weg, liefst op een weg aan de kaartrand
  zoekIngangen(routes, post, ruim = false) {
    const { n, midden, prijs, kost, lengte } = routes;
    const maat = this.viewer.velden.maat, min = Math.min(200, maat * 0.4) * (ruim ? 0.4 : 1);
    const max = ruim ? Infinity : Math.max(BEREIK, min * 2);
    const punten = [];
    for (let k = 0; k < n * n; k++) {
      const x = midden(k % n), z = midden(Math.floor(k / n));
      if (kost[k] === Infinity || Math.hypot(x - post.x, z - post.z) < min || lengte[k] > max) continue;
      const rand = Math.max(Math.abs(x), Math.abs(z)) > maat / 2 - 12;
      punten.push({ k, x, z, punten: (rand ? 2 : 0) + (prijs[k] === 1 ? 3 : 0) + Math.random() });
    }
    punten.sort((a, b) => b.punten - a.punten);
    const keuze = [];
    for (const p of punten) {
      if (keuze.every(q => Math.hypot(p.x - q.x, p.z - q.z) > min * 0.6)) keuze.push(p);
      if (keuze.length === 3) break;
    }
    return keuze;
  }

  // route als lijn met afstanden, iets gladgestreken
  pad(k) {
    const { n, midden, brug, volgende } = this.routes;
    const ruw = [];
    for (; k >= 0; k = volgende[k]) ruw.push({ x: midden(k % n), z: midden(Math.floor(k / n)), brug: brug[k] });
    let s = 0;
    return ruw.map((p, i) => {
      const buurt = ruw.slice(Math.max(0, i - 2), i + 3);
      const punt = { x: buurt.reduce((a, b) => a + b.x, 0) / buurt.length, z: buurt.reduce((a, b) => a + b.z, 0) / buurt.length, brug: p.brug };
      if (i) s += Math.hypot(p.x - ruw[i - 1].x, p.z - ruw[i - 1].z);
      punt.s = s;
      return punt;
    });
  }

  opPad(pad, s) {
    let i = 1;
    while (i < pad.length - 1 && pad[i].s < s) i++;
    const a = pad[i - 1], b = pad[i];
    const t = THREE.MathUtils.clamp((s - a.s) / (b.s - a.s || 1), 0, 1);
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, brug: a.brug || b.brug };
  }

  hoogte(p) {
    if (p.brug) {
      const dek = this.viewer.wereld.getObjectByName('Bruggen');
      if (dek) {
        this.straal.set(new THREE.Vector3(p.x, 500, p.z), new THREE.Vector3(0, -1, 0));
        const raak = this.straal.intersectObject(dek, true)[0];
        if (raak) return raak.point.y;
      }
    }
    return this.viewer.velden.hoogteOp(p.x, p.z);
  }

  // --- basis kiezen ------------------------------------------------------------
  // eerste stap: van bovenaf de plek voor de basis aantikken
  kiesPlek(niveau) {
    this.stop();
    const { velden } = this.viewer;
    this.actief = true;
    this.fase = 'plek';
    this.niveau = NIVEAUS[niveau] ?? NIVEAUS.gemiddeld;
    this.straal = new THREE.Raycaster();
    this.post = null;
    this.groep = new THREE.Group();
    this.groep.name = 'Spel';
    this.viewer.scene.add(this.groep);
    const h = velden.hoogteOp(0, 0), m = velden.maat;
    this.naarBeeld = { pos: new THREE.Vector3(0, h + m * 0.95 + 60, m * 0.6), doel: new THREE.Vector3(0, h, 0), t: 0 };
    this.viewer.bijTekenen.add(this.stap);
    this.schuiven(true);
  }

  schuiven(aan) {
    const c = this.viewer.controls;
    c.screenSpacePanning = !aan;
    c.touches.ONE = aan ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
    c.mouseButtons.LEFT = aan ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
  }

  // geeft een foutmelding terug als het hier niet kan
  zetBasis(doel) {
    const plek = this.vrijePlek(doel.x, doel.z);
    if (!plek) return 'Dit is water. Tik op het land.';
    let routes, ingangen = [];
    // eerst over de wegen; lukt dat niet, dan ruimer zoeken
    for (const [dwars, ruim] of [[false, false], [false, true], [true, true]]) {
      routes = this.maakRoutes(plek, dwars);
      ingangen = this.zoekIngangen(routes, plek, ruim);
      if (ingangen.length) break;
    }
    if (!ingangen.length) return 'Hier kan de vijand niet komen (een eiland?). Kies een andere plek.';
    this.routes = routes;
    this.ingangen = ingangen;
    this.post = plek;
    this.opruimen(this.basis);
    this.basis = new THREE.Group();
    const stelling = maakStelling();
    stelling.scale.setScalar(1.4);
    this.merk = kegel(2.4, 5.5, new THREE.Color(0.1, 0.7, 2.8));
    this.merk.position.y = 18;
    this.merk.scale.setScalar(Math.max(1.5, this.viewer.velden.maat / 160)); // van bovenaf goed te zien
    this.basis.add(stelling, this.merk);
    this.basis.position.copy(plek);
    this.groep.add(this.basis);
    return null;
  }

  wisBasis() {
    this.opruimen(this.basis);
    this.basis = this.post = null;
  }

  opruimen(ding) {
    ding?.removeFromParent();
    ding?.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); });
  }

  // --- spelverloop -------------------------------------------------------------
  start(niveau) {
    if (this.fase !== 'plek' || !this.post) return false;
    this.niveau = NIVEAUS[niveau] ?? NIVEAUS.gemiddeld;
    this.fase = 'spel';
    this.schuiven(false);
    this.maakVrij(this.post, 14);
    this.merk.scale.setScalar(1);
    this.mikringen = [];
    this.sporen = [];
    this.vijanden = [];
    this.leven = 100;
    this.uitgeschakeld = 0;
    this.golf = 0;
    this.bommen = 2;
    this.herlaad = { mortier: 0, houwitser: 0, bom: 0 };
    this.wapen = 'houwitser';
    this.klaar = false;
    this.gemeld = false;
    this.hoog = false;
    this.pauze = 4.5;
    this.naarBeeld = null;
    this.intro = 0;
    $('spelBericht').textContent = '';
    this.titel('Verdedig je basis', 'De vijand komt eraan');
    this.viewer.artillerie.bijInslag = (plek, m) => this.inslag(plek, m);
    this.toon();
    return true;
  }

  stop() {
    if (!this.actief) return;
    this.actief = false;
    this.fase = 'uit';
    this.schuiven(false);
    const art = this.viewer.artillerie;
    art.bijInslag = null;
    art.wachtrij = [];
    this.viewer.stil = false;
    this.viewer.bijTekenen.delete(this.stap);
    this.opruimen(this.groep);
    this.basis = null;
    for (const pijl of $('hudPijlen').children) pijl.hidden = true;
    $('hudTitel').className = '';
  }

  pauzeer(aan) {
    this.viewer.stil = aan;
  }

  // richting van de basis naar de eerste aanval
  front() {
    return new THREE.Vector3(this.ingangen[0].x - this.post.x, 0, this.ingangen[0].z - this.post.z).normalize();
  }

  // camerastand vlak achter de basis, of hoog erboven voor het overzicht
  beeld(d, hoog) {
    const afstand = Math.min(320, Math.max(150, this.viewer.velden.maat * 0.4));
    const pos = this.post.clone().addScaledVector(d, hoog ? -afstand * 0.35 : -75);
    pos.y += hoog ? afstand * 1.5 : 85;
    return { pos, doel: this.post.clone().addScaledVector(d, hoog ? afstand * 0.15 : 60), t: 0 };
  }

  wisselZicht() {
    this.hoog = !this.hoog;
    this.intro = null;
    this.naarBeeld = this.beeld(this.front(), this.hoog);
  }

  // draai rond de basis tot dit voertuig in beeld is
  kijkNaar(v) {
    this.intro = null;
    this.naarBeeld = this.beeld(v.groep.position.clone().sub(this.post).setY(0).normalize(), this.hoog);
  }

  titel(groot, klein = '') {
    const el = $('hudTitel');
    el.replaceChildren(Object.assign(document.createElement('strong'), { textContent: groot }),
      Object.assign(document.createElement('span'), { textContent: klein }));
    el.className = '';
    void el.offsetWidth; // animatie opnieuw starten
    el.className = 'toon';
  }

  nieuweGolf() {
    this.golf++;
    if (this.golf > 1) this.bommen++;
    const aantal = Math.round((3 + this.golf * 2) * this.niveau.aantal);
    const kanten = Math.min(this.ingangen.length, this.golf < 2 ? 1 : this.golf < 4 ? 2 : 3);
    for (let i = 0; i < aantal; i++) {
      let soort = 'truck';
      if (this.golf > 1 && i % 3 === 1) soort = 'pantser';
      if (this.golf > 2 && i % 4 === 0) soort = 'tank';
      const ingang = this.ingangen[i % kanten];
      this.vijanden.push({
        soort, kant: i % kanten, ...SOORTEN[soort], pad: this.pad(ingang.k), s: 0, na: Math.floor(i / kanten) * 3.5 + tussen(0, 1.5), klok: tussen(0, 1),
        halt: tussen(16, 40), schade: 0, groep: null, dood: false
      });
    }
    this.titel(`Golf ${this.golf}`, `${aantal} voertuigen${kanten > 1 ? ` uit ${kanten} richtingen` : ''}${this.golf > 1 ? ' · +1 bom' : ''}`);
  }

  verschijn(v) {
    v.groep = new THREE.Group();
    v.wagen = maakVoertuig(v.soort);
    v.wagen.scale.setScalar(1.7);
    v.merk = kegel(1.4, 3, new THREE.Color(2.8, 0.15, 0.1));
    v.merk.position.y = 10;
    v.groep.add(v.wagen, v.merk);
    this.groep.add(v.groep);
    this.zetNeer(v);
  }

  zetNeer(v) {
    const eind = v.pad.at(-1).s;
    const p = this.opPad(v.pad, v.s), voor = this.opPad(v.pad, Math.min(eind, v.s + 4));
    const y = this.hoogte(p);
    v.groep.position.set(p.x, y, p.z);
    if (Math.hypot(voor.x - p.x, voor.z - p.z) > 0.5) v.wagen.lookAt(voor.x, this.hoogte(voor), voor.z);
  }

  // --- vuren -------------------------------------------------------------------
  kies(wapen) {
    this.wapen = wapen;
    this.toon();
  }

  // tik op het scherm: een voertuig vlakbij de vinger krijgt voorrang
  tik(clientX, clientY) {
    if (this.fase !== 'spel' || this.klaar || this.viewer.stil) return;
    if (this.intro !== null) return;
    const w = WAPENS[this.wapen];
    if (this.herlaad[this.wapen] > 0 || (this.wapen === 'bom' && !this.bommen)) return;
    const r = this.viewer.canvas.getBoundingClientRect();
    let gekozen = null, dichtst = 36;
    if (this.niveau.mik) {
      for (const v of this.vijanden) {
        if (v.dood || !v.groep) continue;
        const p = v.groep.position.clone().add(new THREE.Vector3(0, 3, 0)).project(this.viewer.camera);
        const d = Math.hypot((p.x + 1) / 2 * r.width + r.left - clientX, (1 - p.y) / 2 * r.height + r.top - clientY);
        if (p.z < 1 && d < dichtst) { dichtst = d; gekozen = v; }
      }
    }
    let doel;
    if (gekozen) {
      const eind = gekozen.pad.at(-1).s - gekozen.halt;
      const snel = gekozen.snel * this.niveau.snel;
      const p = this.opPad(gekozen.pad, Math.max(gekozen.s, Math.min(eind, gekozen.s + snel * w.vlucht)));
      doel = new THREE.Vector3(p.x, this.hoogte(p), p.z);
      if (this.niveau.mik === 'bijna') doel.add(new THREE.Vector3(tussen(-6, 6), 0, tussen(-6, 6)));
    } else {
      doel = this.viewer.richtpunt(clientX, clientY);
    }
    if (!doel) return;

    const art = this.viewer.artillerie;
    art.geluid.klaar();
    if (w.m.bom) {
      this.bommen--;
      art.bombardement(doel, w.m, 1);
    } else {
      for (let i = 0; i < w.granaten; i++) {
        const p = doel.clone();
        if (i) p.add(new THREE.Vector3(tussen(-9, 9), 0, tussen(-9, 9))).setY(art.oppervlak(p.x, p.z).y);
        art.wachtrij.push({ na: art.tijd + i * 0.35, doel: p, m: w.m });
      }
    }
    this.herlaad[this.wapen] = w.herlaad;

    const ring = new THREE.Mesh(new THREE.RingGeometry(w.raak[0][0] - 0.8, w.raak[0][0], 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#ffe14d', fog: false, depthTest: false, transparent: true, opacity: 0.85 }));
    ring.position.copy(doel).y += 0.6;
    ring.renderOrder = 19;
    this.groep.add(ring);
    this.mikringen.push({ mesh: ring, t: w.vlucht });
    this.toon();
  }

  inslag(plek, m) {
    const wapen = Object.values(WAPENS).find(w => w.m === m);
    if (!wapen || this.klaar) return;
    const schadeOp = p => {
      const d = Math.hypot(p.x - plek.x, p.z - plek.z);
      return wapen.raak.find(([straal]) => d < straal)?.[1] ?? 0;
    };
    let raak = 0;
    for (const v of this.vijanden) {
      if (v.dood || !v.groep) continue;
      v.schade += schadeOp(v.groep.position);
      if (v.schade >= v.sterkte) { this.vernietig(v); raak++; }
    }
    if (raak) this.meld(raak === 1 ? 'Voertuig uitgeschakeld!' : `${raak} voertuigen in één klap!`);
    // eigen vuur vlak bij de stelling doet ook pijn
    const eigen = schadeOp(this.post);
    if (eigen) {
      this.raakStelling(eigen * 8);
      this.meld('Pas op: je eigen vuur raakt de stelling!');
    }
    this.toon();
  }

  vernietig(v) {
    v.dood = true;
    this.uitgeschakeld++;
    v.merk.visible = false;
    v.wagen.traverse(o => o.material?.color.multiplyScalar(0.18));
    v.wagen.rotateZ(tussen(-0.35, 0.35));
    v.wagen.rotateY(tussen(-0.5, 0.5));
    const p = v.groep.position;
    this.viewer.artillerie.verwoesting.brand(p.x, p.y + 1.5, p.z, v.soort === 'tank' ? 1.3 : 0.9, false, 30);
  }

  raakStelling(schade) {
    this.leven = Math.max(0, this.leven - schade);
    if (this.leven > 0 || this.klaar) return;
    this.klaar = true;
    this.viewer.artillerie.verwoesting.brand(this.post.x, this.post.y + 2, this.post.z, 1.8);
  }

  // vijandelijk vuur op de stelling: lichtspoor en mondingsvlam
  schiet(v) {
    const van = v.groep.position.clone().add(new THREE.Vector3(0, 3.6, 0));
    const naar = this.post.clone().add(new THREE.Vector3(tussen(-4, 4), tussen(0.5, 3), tussen(-4, 4)));
    const lijn = new THREE.Line(new THREE.BufferGeometry().setFromPoints([van, naar]),
      new THREE.LineBasicMaterial({ color: new THREE.Color(5, 2.2, 0.5), transparent: true, fog: false }));
    this.groep.add(lijn);
    this.sporen.push({ mesh: lijn, t: 0.18 });
    this.viewer.artillerie.rook.voeg({ p: naar, v: new THREE.Vector3(0, 2, 0), grond: this.post.y, duur: 1.2, van: 0.6, tot: 3, dekking: 0.6, kleur: new THREE.Color('#8a755a'), hitte: 1, koel: 6 });
    this.raakStelling(v.vuur * this.niveau.vuur * 0.5);
  }

  meld(tekst) {
    const el = $('spelBericht');
    el.textContent = tekst;
    el.className = '';
    void el.offsetWidth;
    el.className = 'toon';
  }

  werkBij(dt) {
    const { camera, controls } = this.viewer;
    this.klok = (this.klok ?? 0) + dt;
    if (this.merk && this.basis) this.merk.position.y = 18 + Math.sin(this.klok * 3);
    // openingsbeeld: een boog om de basis heen, daarna erachter
    if (this.fase === 'spel' && this.intro !== null) {
      this.intro += dt;
      const f = Math.min(1, this.intro / 3.8), g = f * f * (3 - 2 * f);
      const eind = this.beeld(this.front(), false), d = this.front();
      const hoek = Math.atan2(-d.x, -d.z) + (1 - g) * 2.6;
      const straal = 45 + 30 * g;
      camera.position.set(this.post.x + Math.sin(hoek) * straal, this.post.y + 38 + 47 * g, this.post.z + Math.cos(hoek) * straal);
      controls.target.copy(this.post).lerp(eind.doel, g);
      if (f === 1) this.intro = null;
    } else if (this.naarBeeld) {
      const b = this.naarBeeld;
      b.t += dt;
      camera.position.lerp(b.pos, Math.min(1, dt * 3));
      controls.target.lerp(b.doel, Math.min(1, dt * 3));
      if (b.t > 1.4) this.naarBeeld = null;
    }
    if (this.fase !== 'spel') return;

    for (const w of Object.keys(this.herlaad)) this.herlaad[w] = Math.max(0, this.herlaad[w] - dt);
    const vervaag = lijst => lijst.filter(o => {
      o.t -= dt;
      if (o.t > 0) return true;
      o.mesh.removeFromParent();
      o.mesh.geometry.dispose();
      o.mesh.material.dispose();
      return false;
    });
    this.mikringen = vervaag(this.mikringen);
    this.sporen = vervaag(this.sporen);
    if (this.klaar) {
      if (!this.gemeld) this.einde(false);
      return this.toon();
    }

    for (const v of this.vijanden) {
      if (v.dood) continue;
      if (!v.groep) {
        v.na -= dt;
        if (v.na <= 0) this.verschijn(v);
        continue;
      }
      const eind = v.pad.at(-1).s - v.halt;
      // niet door de voorganger heen rijden
      let grens = eind;
      for (const a of this.vijanden) {
        if (a !== v && !a.dood && a.groep && a.pad[0].x === v.pad[0].x && a.pad[0].z === v.pad[0].z && a.s > v.s) grens = Math.min(grens, a.s - 11);
      }
      if (v.s < grens) {
        v.s = Math.min(grens, v.s + v.snel * this.niveau.snel * dt);
        this.zetNeer(v);
      } else if (v.s >= eind - 30) {
        v.klok += dt;
        if (v.klok > 1) { v.klok = 0; this.schiet(v); }
      }
    }

    if (!this.vijanden.some(v => !v.dood)) {
      if (this.golf >= GOLVEN) {
        this.klaar = true;
        this.einde(true);
      } else {
        if (this.pauze === null && this.golf) {
          this.pauze = 6;
          this.meld(`Golf ${this.golf} afgeslagen. De volgende komt eraan…`);
        }
        this.pauze -= dt;
        if (this.pauze <= 0) {
          this.pauze = null;
          this.nieuweGolf();
        }
      }
    } else this.pauze = null;
    this.wijs();
    this.toon();
  }

  // rode pijlen aan de schermrand voor aanvallers die buiten beeld zijn
  wijs() {
    const { camera, canvas } = this.viewer;
    const b = canvas.clientWidth, h = canvas.clientHeight;
    [...$('hudPijlen').children].forEach((pijl, kant) => {
      const v = this.vijanden.filter(v => !v.dood && v.groep && v.kant === kant).sort((a, c) => c.s - a.s)[0];
      pijl.hidden = true;
      if (!v) return;
      const q = v.groep.position.clone().applyMatrix4(camera.matrixWorldInverse);
      const p = v.groep.position.clone().project(camera);
      if (q.z < 0 && Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.9) return;
      const hoek = Math.atan2(q.x, q.y || -1e-3);
      const sx = Math.sin(hoek), sy = -Math.cos(hoek);
      const t = Math.min((b / 2 - 30) / Math.abs(sx || 1e-6), (h / 2 - 110) / Math.abs(sy || 1e-6));
      pijl.style.transform = `translate(${b / 2 + sx * t - 22}px, ${h / 2 + sy * t - 22}px) rotate(${hoek}rad)`;
      pijl.hidden = false;
      pijl.onclick = () => this.kijkNaar(v);
    });
  }

  einde(gewonnen) {
    this.gemeld = true;
    for (const pijl of $('hudPijlen').children) pijl.hidden = true;
    this.bijEinde?.(gewonnen ? 'Aanval afgeslagen! 🏆' : 'Je basis is gevallen',
      `${this.uitgeschakeld} voertuigen uitgeschakeld · ${gewonnen ? `basis op ${Math.round(this.leven)}%` : `in golf ${this.golf}`}`);
  }

  toon() {
    $('levenIk').value = this.leven;
    $('golfTekst').textContent = `Golf ${Math.max(1, this.golf)}/${GOLVEN}`;
    $('vijandTekst').textContent = this.vijanden.filter(v => !v.dood).length;
    for (const knop of document.querySelectorAll('[data-wapen]')) {
      const naam = knop.dataset.wapen, w = WAPENS[naam], rest = this.herlaad[naam];
      const tekst = rest > 0 ? `${Math.ceil(rest)} s` : naam === 'bom' ? `${this.bommen}×` : 'klaar';
      const veld = knop.lastElementChild;
      if (veld.textContent !== tekst) veld.textContent = tekst;
      knop.style.setProperty('--laad', rest / w.herlaad);
      knop.classList.toggle('actief', naam === this.wapen);
      knop.classList.toggle('leeg', naam === 'bom' && !this.bommen);
    }
  }
}
