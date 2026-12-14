// Lantaarnpalen langs bebouwde wegen, met 's nachts licht op straat.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ID } from './klassen.js';

export function zoekPalen(data, rasters, velden) {
  const h = data.maat / 2;
  const palen = [];
  const vrij = (x, z) => palen.every(p => Math.hypot(p.x - x, p.z - z) > 27);
  const isWeg = k => k === ID.asfalt || k === ID.klinkers;
  for (const t of data.typen ?? []) {
    if (t.laag !== 'wegdeel' || !/rijbaan|woonerf|fietspad/.test(t.functie) || (t.klasse !== 'asfalt' && t.klasse !== 'klinkers')) continue;
    const ring = t.ringen[0];
    for (let i = 0; i < ring.length - 1; i++) {
      const a = ring[i], b = ring[i + 1];
      const dx = b[0] - a[0], dz = a[1] - b[1];
      const lengte = Math.hypot(dx, dz);
      if (lengte < 0.5) continue;
      for (let s = 0; s < lengte; s += 6) {
        const x = a[0] + dx * s / lengte, z = -a[1] + dz * s / lengte;
        // net naast de weg, aan de kant die geen weg is
        for (const kant of [1, -1]) {
          const nx = -dz / lengte * kant, nz = dx / lengte * kant;
          const px = x + nx * 0.7, pz = z + nz * 0.7;
          if (Math.abs(px) > h - 1 || Math.abs(pz) > h - 1) continue;
          const k = rasters.klasseOp(px, pz);
          if (isWeg(k) || k === ID.water || !isWeg(rasters.klasseOp(x - nx, z - nz))) continue;
          if (!vrij(px, pz) || rasters.bebouwd(px, pz, 1) || !rasters.bebouwd(px, pz, 28)) continue;
          palen.push({ x: px, z: pz, y: velden.hoogteOp(px, pz), draai: Math.atan2(nz, -nx) });
        }
      }
    }
  }
  return palen.slice(0, 1500);
}

function gloedTextuur() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const v = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  v.addColorStop(0, 'rgba(255,255,255,1)');
  v.addColorStop(0.35, 'rgba(255,255,255,.45)');
  v.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = v;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export function maakStraatverlichting(palen, aantalLampen) {
  const groep = new THREE.Group();
  groep.name = 'Lantaarnpalen';
  if (!palen.length) return { groep, werkBij: null };

  const mast = new THREE.CylinderGeometry(0.05, 0.09, 4.6, 6).translate(0, 2.3, 0);
  const arm = new THREE.BoxGeometry(0.7, 0.07, 0.07).translate(0.33, 4.56, 0);
  const paalGeo = mergeGeometries([mast, arm]);
  const paalMat = new THREE.MeshStandardMaterial({ color: '#4a5055', roughness: 0.5, metalness: 0.7 });
  const kapGeo = new THREE.BoxGeometry(0.42, 0.12, 0.22).translate(0.72, 4.5, 0);
  const kapMat = new THREE.MeshStandardMaterial({ color: '#d8d8d0', emissive: '#ffb45a', emissiveIntensity: 0, name: 'Lamp' });
  const vlekGeo = new THREE.PlaneGeometry(15, 15).rotateX(-Math.PI / 2).translate(0.9, 0.12, 0);
  const vlekMat = new THREE.MeshBasicMaterial({
    color: '#ff9e45', map: gloedTextuur(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
    depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2
  });

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), as = new THREE.Vector3(0, 1, 0), een = new THREE.Vector3(1, 1, 1);
  const meshes = [[paalGeo, paalMat], [kapGeo, kapMat], [vlekGeo, vlekMat]].map(([g, mat]) => new THREE.InstancedMesh(g, mat, palen.length));
  palen.forEach((p, i) => {
    q.setFromAxisAngle(as, p.draai);
    m.compose(new THREE.Vector3(p.x, p.y, p.z), q, een);
    for (const mesh of meshes) mesh.setMatrixAt(i, m);
  });
  meshes[0].castShadow = true;
  meshes[2].userData.nietExporteren = true;
  for (const mesh of meshes) mesh.computeBoundingSphere();
  groep.add(...meshes);

  // alleen de dichtstbijzijnde palen krijgen een echte lamp
  const lampen = Array.from({ length: Math.min(aantalLampen, palen.length) }, () => {
    const l = new THREE.PointLight('#ffb45a', 0, 22, 1.6);
    l.userData.nietExporteren = true;
    groep.add(l);
    return l;
  });
  let laatst = new THREE.Vector3(Infinity, 0, 0);

  function werkBij(doel, nacht) {
    kapMat.emissiveIntensity = nacht * 9;
    vlekMat.opacity = nacht * 0.22;
    meshes[2].visible = nacht > 0.02;
    for (const l of lampen) l.intensity = nacht * 45;
    if (laatst.distanceTo(doel) < 8) return;
    laatst = doel.clone();
    const dichtbij = [...palen].sort((a, b) => (a.x - doel.x) ** 2 + (a.z - doel.z) ** 2 - (b.x - doel.x) ** 2 - (b.z - doel.z) ** 2);
    lampen.forEach((l, i) => {
      const p = dichtbij[i];
      l.position.set(p.x + Math.cos(p.draai) * 0.72, p.y + 4.3, p.z - Math.sin(p.draai) * 0.72);
    });
  }
  return { groep, werkBij };
}
