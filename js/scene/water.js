// Water met bewegende golfjes; de lucht spiegelt via de omgevingsbelichting.
import * as THREE from 'three';

function golfNormalen() {
  const s = 256, d = new Uint8Array(s * s * 4);
  // som van golven met gehele aantallen periodes, zodat de textuur naadloos herhaalt
  const golven = [[3, 1, 1], [-2, 4, 0.7], [7, -3, 0.35], [5, 9, 0.25], [-11, -6, 0.18], [13, 4, 0.14]];
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      let dx = 0, dy = 0;
      for (const [a, b, amp] of golven) {
        const c = Math.cos((a * x + b * y) / s * Math.PI * 2) * amp / Math.hypot(a, b);
        dx += c * a;
        dy += c * b;
      }
      const n = new THREE.Vector3(-dx * 0.14, -dy * 0.14, 1).normalize();
      d.set([n.x * 127 + 128, n.y * 127 + 128, n.z * 127 + 128, 255], (y * s + x) * 4);
    }
  }
  const t = new THREE.DataTexture(d, s, s);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  t.repeat.set(1 / 7, 1 / 7);
  return t;
}

export function maakWater(water, basis) {
  const groep = new THREE.Group();
  groep.name = 'Water';
  if (!water.length) return { groep, animeer: null };
  const normalen = golfNormalen();
  const materiaal = new THREE.MeshPhysicalMaterial({
    color: '#0d1f1c', roughness: 0.06, metalness: 0, ior: 1.33, specularIntensity: 1,
    normalMap: normalen, normalScale: new THREE.Vector2(0.55, 0.55),
    transparent: true, opacity: 0.93, name: 'Water'
  });
  for (const w of water) {
    const [buiten, ...gaten] = w.ringen.map(r => r.map(([x, y]) => new THREE.Vector2(x, y)));
    const vorm = new THREE.Shape(buiten);
    vorm.holes = gaten.map(g => new THREE.Path(g));
    const geo = new THREE.ShapeGeometry(vorm);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, materiaal);
    mesh.position.y = w.peil - basis;
    mesh.receiveShadow = true;
    groep.add(mesh);
  }
  return {
    groep,
    animeer: (dt) => { normalen.offset.x += dt * 0.012; normalen.offset.y += dt * 0.007; }
  };
}
