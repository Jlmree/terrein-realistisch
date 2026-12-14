// Stap 4: fysische lucht, zon op de echte positie, omgevingslicht, schaduwen en hoogtenevel.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { nachtUniform } from './gebouwen.js';
import { toeval } from './texturen.js';

// Hoogtenevel: de standaard mist van Three.js, dunner naarmate een punt hoger ligt.
THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG
  varying float vFogDepth;
  varying float vMistHoogte;
#endif`;
THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vMistHoogte = (transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz)).y;
#endif`;
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogDensity;
  uniform float fogNear;
  uniform float fogFar;
  varying float vFogDepth;
  varying float vMistHoogte;
#endif`;
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
  float mistDikte = fogDensity * (0.35 + 0.65 * exp(-max(vMistHoogte, 0.0) / 30.0));
  float fogFactor = 1.0 - exp(-mistDikte * mistDikte * vFogDepth * vFogDepth);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
#endif`;

const kleur = hex => new THREE.Color(hex);
const meng = (a, b, t) => a.clone().lerp(b, THREE.MathUtils.clamp(t, 0, 1));

export class Licht {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;

    this.lucht = new Sky();
    this.lucht.scale.setScalar(20000);
    this.lucht.name = 'Lucht';
    scene.add(this.lucht);

    this.omgevingScene = new THREE.Scene();
    this.omgevingLucht = new Sky();
    this.omgevingLucht.scale.setScalar(20000);
    this.omgevingScene.add(this.omgevingLucht);
    const grond = new THREE.Mesh(new THREE.CircleGeometry(900, 32), new THREE.MeshBasicMaterial({ color: '#4d4a3c' }));
    grond.rotation.x = -Math.PI / 2;
    grond.position.y = -20;
    this.omgevingGrond = grond;
    this.omgevingScene.add(grond);
    this.pmrem = new THREE.PMREMGenerator(renderer);

    this.zon = new THREE.DirectionalLight(0xffffff, 3);
    this.zon.castShadow = true;
    this.zon.shadow.bias = -0.0002;
    this.zon.shadow.normalBias = 0.05;
    this.zon.shadow.radius = 3;
    scene.add(this.zon, this.zon.target);

    this.hemel = new THREE.HemisphereLight(0x8fa6d8, 0x2a2a22, 0);
    scene.add(this.hemel);

    this.sterren = maakSterren();
    scene.add(this.sterren);

    scene.fog = new THREE.FogExp2(0xbcd0e0, 0.0002);
    this.mistAan = true;
    this.richting = new THREE.Vector3(0, 1, 0);
  }

  zetSchaduwResolutie(px) {
    this.zon.shadow.mapSize.set(px, px);
    this.zon.shadow.map?.dispose();
    this.zon.shadow.map = null;
  }

  // hoogte en azimut in radialen; azimut t.o.v. RD-noord (-z)
  zetZon(hoogte, azimut) {
    const graden = THREE.MathUtils.radToDeg(hoogte);
    this.richting.set(Math.sin(azimut) * Math.cos(hoogte), Math.sin(hoogte), -Math.cos(azimut) * Math.cos(hoogte));

    const dag = THREE.MathUtils.smoothstep(graden, -6, 8);
    const laag = THREE.MathUtils.smoothstep(graden, 0, 30);
    const nacht = 1 - THREE.MathUtils.smoothstep(graden, -5, 3);
    nachtUniform.value = nacht;
    this.nacht = nacht;

    for (const lucht of [this.lucht, this.omgevingLucht]) {
      const u = lucht.material.uniforms;
      u.sunPosition.value.copy(this.richting);
      u.turbidity.value = 2.5;
      u.rayleigh.value = THREE.MathUtils.lerp(3, 1.8, laag);
      u.mieCoefficient.value = 0.004;
      u.mieDirectionalG.value = 0.8;
      if (u.cloudCoverage) u.cloudCoverage.value = 0.2;
      if (u.cloudDensity) u.cloudDensity.value = 0.25;
    }
    if (this.omgevingLucht.material.uniforms.showSunDisc) this.omgevingLucht.material.uniforms.showSunDisc.value = 0;

    // zon (of 's nachts zwak maanlicht)
    const zonKleur = meng(kleur('#ff8a3d'), kleur('#fff3e2'), laag);
    if (graden > -1) {
      this.zon.color.copy(zonKleur);
      this.zon.intensity = 4.6 * THREE.MathUtils.smoothstep(graden, -1, 10);
      this.lichtRichting = this.richting.clone().setY(Math.max(this.richting.y, 0.05)).normalize();
    } else {
      this.zon.color.set('#9fb4e8');
      this.zon.intensity = 0.25 * nacht;
      this.lichtRichting = new THREE.Vector3(-0.4, 0.75, 0.5).normalize();
    }
    this.hemel.intensity = 0.3 * nacht + 0.05;

    const nevel = meng(meng(kleur('#c98d6a'), kleur('#b9cfe2'), laag), kleur('#0a0f1c'), 1 - dag);
    this.scene.fog.color.copy(nevel);
    this.omgevingGrond.material.color.copy(meng(kleur('#05060a'), kleur('#575240'), dag));
    this.sterren.material.opacity = nacht * 0.9;
    this.sterren.visible = nacht > 0.02;

    this.omgevingDoel?.dispose();
    this.omgevingDoel = this.pmrem.fromScene(this.omgevingScene, 0, 1, 30000);
    this.scene.environment = this.omgevingDoel.texture;
    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.25, 0.6, dag);
    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(1.15, 0.52, THREE.MathUtils.smoothstep(graden, -4, 35));
  }

  zetMist(aan) {
    this.mistAan = aan;
  }

  // Schaduwcamera passend rond het kijkpunt, uitgelijnd op texels om flikkeren te voorkomen.
  volg(doel, afstand, maat) {
    const half = THREE.MathUtils.clamp(afstand * 0.8, 45, maat * 0.75);
    const cam = this.zon.shadow.camera;
    if (Math.abs(cam.right - half) > half * 0.04) {
      cam.left = cam.bottom = -half;
      cam.right = cam.top = half;
      cam.near = 1;
      cam.far = half * 6 + 600;
      cam.updateProjectionMatrix();
    }
    const stap = (cam.right * 2) / this.zon.shadow.mapSize.x;
    const q = new THREE.Quaternion().setFromUnitVectors(this.lichtRichting, new THREE.Vector3(0, 0, 1));
    const p = doel.clone().applyQuaternion(q);
    p.x = Math.round(p.x / stap) * stap;
    p.y = Math.round(p.y / stap) * stap;
    p.applyQuaternion(q.invert());
    this.zon.target.position.copy(p);
    this.zon.position.copy(p).addScaledVector(this.lichtRichting, half * 3 + 300);
    this.zon.shadow.normalBias = stap * 1.2;
    // mist schaalt mee met de gebiedsgrootte en de kijkafstand
    this.scene.fog.density = this.mistAan ? 0.33 / (maat + afstand * 2 + 400) : 0;
  }
}

function maakSterren() {
  const r = toeval(12);
  const pos = [];
  for (let i = 0; i < 1800; i++) {
    const az = r() * Math.PI * 2, y = r() * 0.95 + 0.05, s = Math.sqrt(1 - y * y);
    pos.push(Math.cos(az) * s * 9000, y * 9000, Math.sin(az) * s * 9000);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xcfd8ff, size: 1.6, sizeAttenuation: false, transparent: true, fog: false, depthWrite: false }));
  p.name = 'Sterren';
  return p;
}
