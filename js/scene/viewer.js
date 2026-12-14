// Renderer, camera, post-processing en opbouw van de 3D-wereld.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { KWALITEIT, isMobiel, huidigeWind, huidigeVersterking } from '../kwaliteit.js';
import { maakRasters, ID } from './klassen.js';
import { bewerkHoogte, verfGrond } from './grond.js';
import { maakWater } from './water.js';
import { maakBomen, maakRiet, maakGras } from './vegetatie.js';
import { zoekPalen, maakStraatverlichting } from './straat.js';
import { Licht } from './licht.js';
import { maakHoogtevelden, maakTerrein, maakMaquetteblok, versterkFactor, versterkHoogtes, zetLijnHoogte } from './terrein.js';
import { maakGebouwen } from './gebouwen.js';
import { maakBruggen } from './bruggen.js';
import { Artillerie } from './artillerie.js';

const adem = () => new Promise(ok => setTimeout(ok, 30));

// Kleine kopie van de luchtfoto om kleuren uit te lezen.
async function fotoLezer(data) {
  const s = 1024;
  const c = new OffscreenCanvas(s, s);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(await createImageBitmap(data.foto), 0, 0, s, s);
  const px = g.getImageData(0, 0, s, s).data;
  return (x, z) => {
    const i = THREE.MathUtils.clamp(Math.floor((x / data.maat + 0.5) * s), 0, s - 1);
    const j = THREE.MathUtils.clamp(Math.floor((z / data.maat + 0.5) * s), 0, s - 1);
    const o = (j * s + i) * 4;
    return [px[o] / 255, px[o + 1] / 255, px[o + 2] / 255];
  };
}

export class Viewer {
  constructor(canvas, kwaliteit) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 1, 30000);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.screenSpacePanning = false;
    this.licht = new Licht(this.renderer, this.scene);
    this.wereld = new THREE.Group();
    this.scene.add(this.wereld);
    this.opties = { maquette: true, dof: false };
    this.lijnen = { value: 0 };
    this.bijTekenen = new Set();
    this.klok = new THREE.Timer();
    this.artillerie = new Artillerie(this);
    this.artillerie.waterId = ID.water;

    this.zetKwaliteit(kwaliteit);
    addEventListener('resize', () => this.pasMaat());
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      alert('De 3D-weergave is gestopt (te weinig geheugen). Kies een kleiner gebied of een lagere kwaliteit.');
    });
  }

  zetKwaliteit(naam) {
    this.kwaliteitNaam = naam;
    this.q = KWALITEIT[naam];
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.q.pixelRatio));
    this.licht.zetSchaduwResolutie(Math.min(this.q.schaduw, this.renderer.capabilities.maxTextureSize));
    this.bouwComposer();
  }

  bouwComposer() {
    this.composer?.dispose();
    for (const p of this.composer?.passes ?? []) p.dispose?.();
    const doel = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: this.q.msaa });
    this.composer = new EffectComposer(this.renderer, doel);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.ao = null;
    // op telefoons is de extra AO-pass alleen bij "hoog" de moeite waard
    if (this.q.ao && (!isMobiel() || this.kwaliteitNaam === 'hoog')) {
      this.ao = new GTAOPass(this.scene, this.camera, 1, 1);
      this.ao.updateGtaoMaterial({ radius: 2.5, distanceExponent: 1.5, thickness: 2, scale: 1.1, samples: this.kwaliteitNaam === 'hoog' ? 16 : 8 });
      this.ao.blendIntensity = 0.9;
      // lucht en sterren niet in de diepte/normalen-pass meenemen
      const render = this.ao.render.bind(this.ao);
      this.ao.render = (...args) => {
        const zicht = [this.licht.lucht.visible, this.licht.sterren.visible];
        this.licht.lucht.visible = this.licht.sterren.visible = false;
        const nat = this.water?.groep;
        if (nat) nat.visible = false;
        this.artillerie.groep.visible = false;
        render(...args);
        this.artillerie.groep.visible = true;
        if (nat) nat.visible = true;
        [this.licht.lucht.visible, this.licht.sterren.visible] = zicht;
      };
      this.composer.addPass(this.ao);
    }
    this.dofPass = new BokehPass(this.scene, this.camera, { focus: 100, aperture: 0.00004, maxblur: 0.006 });
    this.dofPass.enabled = this.opties?.dof ?? false;
    this.composer.addPass(this.dofPass);
    this.bloom = null;
    if (this.q.bloom) {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.15, 0.5, 1.4);
      this.composer.addPass(this.bloom);
    }
    this.composer.addPass(new OutputPass());
    this.pasMaat();
  }

  pasMaat() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  wis() {
    this.wereld.traverse(o => {
      o.geometry?.dispose();
      for (const m of [o.material].flat()) {
        if (!m) continue;
        for (const t of [m.map, m.normalMap, ...(m.userData.texturen ?? [])]) t?.dispose();
        m.dispose();
      }
      o.isInstancedMesh && o.dispose();
    });
    this.wereld.clear();
    this.artillerie.wis();
    this.water?.spiegel?.dispose();
    this.water = null;
    this.bijTekenen.clear();
  }

  // data: resultaat van stap 2
  async bouw(data, meld) {
    this.wis();
    const factor = this.factor = versterkFactor(data, huidigeVersterking());
    data = this.data = versterkHoogtes(data, factor);
    meld('terrein', 'bezig');
    await adem();
    const rasters = this.rasters = maakRasters(data);
    const ruw = maakHoogtevelden(data);
    const { dtm, water } = bewerkHoogte(data, rasters, ruw);
    // vanaf hier geldt het bewerkte maaiveld (vlakke wegen, uitgediept water)
    const velden = this.velden = maakHoogtevelden({ ...data, dtm });
    const beeld = await createImageBitmap(data.foto, { imageOrientation: 'flipY' });
    const textuur = new THREE.Texture(beeld);
    textuur.flipY = false;
    textuur.colorSpace = THREE.SRGBColorSpace;
    textuur.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    textuur.needsUpdate = true;
    const segmenten = Math.min(this.q.segmenten, Math.ceil(data.maat * 2));
    this.terrein = maakTerrein(velden, segmenten, textuur);
    zetLijnHoogte(this.terrein.geometry, velden, data);
    const bereik = velden.bereik / factor;
    this.lijnAfstand = bereik < 8 ? 1 : bereik < 45 ? 2.5 : bereik < 200 ? 10 : 25;
    verfGrond(this.terrein.material, rasters, data.maat, {
      lijnAan: this.lijnen, basis: velden.basis, factor, afstand: this.lijnAfstand, schade: this.artillerie.schade
    });
    this.blok = maakMaquetteblok(velden, Math.min(256, segmenten));
    this.blok.visible = this.opties.maquette;
    this.wereld.add(this.terrein, this.blok);
    this.wereld.add(maakGebouwen(data, velden));
    this.wereld.add(maakBruggen(data, velden, rasters, factor, textuur));
    meld('terrein', 'klaar');

    meld('objecten', 'bezig', 'water en bomen');
    await adem();
    const w = this.water = maakWater(water, rasters, velden, {
      wind: huidigeWind(), kwaliteit: this.kwaliteitNaam, spiegelen: this.kwaliteitNaam === 'hoog' && !isMobiel()
    });
    this.wereld.add(w.groep);
    if (w.rand) {
      w.rand.visible = this.opties.maquette;
      this.wereld.add(w.rand);
    }
    if (w.animeer) this.bijTekenen.add(w.animeer);
    const bomen = maakBomen(data, velden, rasters, this.kwaliteitNaam);
    this.wereld.add(bomen);
    this.bomen = bomen;
    meld('objecten', 'bezig', `${bomen.userData.aantal} bomen`);
    await adem();
    this.wereld.add(maakRiet(data, velden, rasters, water, this.q.objecten));
    const straat = maakStraatverlichting(zoekPalen(data, rasters, velden), { laag: 0, middel: 4, hoog: 10 }[this.kwaliteitNaam]);
    this.wereld.add(straat.groep);
    this.gras = null;
    if (this.q.gras) {
      this.gras = maakGras(velden, rasters, await fotoLezer(data), this.q.gras);
      this.wereld.add(this.gras.groep);
    }
    this.straat = straat;
    this.artillerie.begin(velden, rasters);
    meld('objecten', 'klaar');

    const m = data.maat;
    this.camera.position.set(m * 0.55, velden.hoogteOp(0, 0) + Math.max(m * 0.42 + 20, velden.bereik - velden.hoogteOp(0, 0) + m * 0.25), m * 0.7);
    this.controls.target.set(0, velden.hoogteOp(0, 0), 0);
    this.controls.minDistance = 8;
    this.controls.maxDistance = m * 3 + 200;
    this.controls.update();
  }

  // Het punt op terrein, gebouw of brug onder een schermpositie.
  richtpunt(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const straal = new THREE.Raycaster();
    straal.setFromCamera(new THREE.Vector2((clientX - r.left) / r.width * 2 - 1, 1 - (clientY - r.top) / r.height * 2), this.camera);
    const { origin: o, direction: d } = straal.ray;
    const h = this.data.maat / 2, p = new THREE.Vector3();
    let beste = null, afstand = Infinity;
    // het terrein door langs de straal te stappen (veel sneller dan alle driehoeken)
    for (let t = 0; t < this.data.maat * 5; t += 0.7) {
      p.copy(d).multiplyScalar(t).add(o);
      if (Math.abs(p.x) <= h && Math.abs(p.z) <= h && p.y <= this.artillerie.oppervlak(p.x, p.z).y) {
        beste = p.clone();
        afstand = t;
        break;
      }
    }
    const vast = ['Gebouwen', 'Bruggen'].map(n => this.wereld.getObjectByName(n)).filter(Boolean);
    const raak = straal.intersectObjects(vast, true)[0];
    if (raak && raak.distance < afstand) beste = raak.point;
    return beste;
  }

  // loopmodus: niet door gebouwen of het water lopen
  geblokkeerd(x, z) {
    // op zee mag je over het droge deel van het strand
    const nat = this.rasters.golvenOp(x, z) === 2
      ? this.velden.hoogteOp(x, z) + this.velden.basis < 0.1
      : this.rasters.klasseOp(x, z) === ID.water;
    return this.rasters.bebouwd(x, z) || nat;
  }

  zetMaquette(aan) {
    this.opties.maquette = aan;
    if (this.blok) this.blok.visible = aan;
    if (this.water?.rand) this.water.rand.visible = aan;
  }

  zetDof(aan) {
    this.opties.dof = aan;
    this.dofPass.enabled = aan;
  }

  teken() {
    this.klok.update();
    const dt = this.stil ? 0 : Math.min(this.klok.getDelta(), 0.1);
    if (this.controls.enabled) this.controls.update();
    for (const f of this.bijTekenen) f(dt, this.klok.getElapsed());
    this.artillerie.werkBij(dt, this.camera);
    if (this.bloom) {
      // overdag nauwelijks gloed (de lucht zou alles overstralen), 's nachts om lampen en ramen
      const nacht = this.licht.nacht ?? 0;
      this.bloom.enabled = nacht > 0.05;
      this.bloom.strength = 0.45 * nacht;
      this.bloom.threshold = 0.9;
      // gloed rond explosies, alleen in het donker (overdag overstraalt de lucht alles)
      if (this.artillerie.gloed > 0 && nacht > 0.5) {
        this.bloom.enabled = true;
        this.bloom.strength = 0.7;
      }
    }
    const doel = this.controls.enabled ? this.controls.target : this.camera.position;
    const afstand = this.camera.position.distanceTo(doel);
    this.licht.volg(doel, this.controls.enabled ? afstand : 60, this.data.maat);
    const nacht = this.licht.nacht ?? 0;
    this.straat?.werkBij?.(doel, nacht);
    this.bomen?.userData.werkBij(this.camera.position);
    if (this.gras) {
      // gras alleen als de camera dicht bij de grond is
      const c = this.camera.position;
      const hoog = c.y - this.velden.hoogteOp(c.x, c.z);
      const midden = this.controls.enabled && afstand > 30 ? this.controls.target : c;
      this.gras.werkBij(midden.x, midden.z, hoog < 45 && (!this.controls.enabled || afstand < 90));
    }
    if (this.controls.enabled) {
      // niet onder het maaiveld duiken
      const c = this.camera.position;
      c.y = Math.max(c.y, this.velden.hoogteOp(c.x, c.z) + 1.5);
    }
    if (this.dofPass.enabled) this.dofPass.uniforms.focus.value = this.controls.enabled ? afstand : 15;
    this.water?.spiegel?.teken(this.renderer, this.scene, this.camera,
      [this.water.groep, ...(this.gras ? [this.gras.groep] : [])]);
    const schok = this.artillerie.trilling();
    if (schok) this.camera.position.add(schok);
    this.composer.render(dt);
    if (schok) this.camera.position.sub(schok);
  }

  start() {
    this.renderer.setAnimationLoop(() => this.teken());
  }

  stop() {
    this.renderer.setAnimationLoop(null);
  }

  // Tekent een vers beeld en geeft het als PNG terug.
  screenshot() {
    this.teken();
    return new Promise(ok => this.canvas.toBlob(ok, 'image/png'));
  }
}
