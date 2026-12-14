// Screenshot en glTF-export (.glb).
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

export function download(blob, naam) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = naam;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export async function exporteerGlb(viewer, naam) {
  // Eigen shaders kent glTF niet: die objecten krijgen een standaardmateriaal of vallen weg.
  const kopie = viewer.wereld.clone(true);
  const weg = [];
  kopie.traverse(o => {
    if (!o.visible || o.userData.nietExporteren) { weg.push(o); return; }
    if (o.material?.isShaderMaterial) {
      o.material = new THREE.MeshStandardMaterial({ color: '#35505a', roughness: 0.15, name: 'Water' });
    }
  });
  for (const o of weg) o.removeFromParent();
  const luchtfoto = viewer.terrein.material.map;
  // De luchtfoto is omgekeerd ingelezen; voor de export als gewone canvas aanbieden.
  const c = document.createElement('canvas');
  c.width = luchtfoto.image.width;
  c.height = luchtfoto.image.height;
  const g = c.getContext('2d');
  g.translate(0, c.height);
  g.scale(1, -1);
  g.drawImage(luchtfoto.image, 0, 0);
  const terrein = kopie.getObjectByName('Terrein');
  const materiaal = terrein.material.clone();
  materiaal.map = new THREE.CanvasTexture(c);
  materiaal.map.colorSpace = THREE.SRGBColorSpace;
  terrein.material = materiaal;

  const resultaat = await new GLTFExporter().parseAsync(kopie, { binary: true, onlyVisible: true });
  download(new Blob([resultaat], { type: 'model/gltf-binary' }), naam);
}
