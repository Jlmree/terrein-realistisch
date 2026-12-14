// Stap 5: loopmodus op ooghoogte, met touch-joystick, muis en WASD/pijltjestoetsen.
import * as THREE from 'three';

const OOG = 1.7;

export class Lopen {
  constructor(viewer, joystick, knuppel) {
    this.viewer = viewer;
    this.joystick = joystick;
    this.knuppel = knuppel;
    this.actief = false;
    this.toetsen = new Set();
    this.stick = { x: 0, y: 0 };
    this.kijk = null;
    this.yaw = this.pitch = 0;
    this.stap = dt => this.werkBij(dt);

    addEventListener('keydown', e => {
      if (this.actief && !/INPUT|SELECT/.test(e.target.tagName)) this.toetsen.add(e.code);
    });
    addEventListener('keyup', e => this.toetsen.delete(e.code));
    addEventListener('blur', () => this.toetsen.clear());

    const canvas = viewer.canvas;
    canvas.addEventListener('pointerdown', e => {
      if (!this.actief || this.kijk) return;
      this.kijk = { id: e.pointerId, x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
      if (!this.actief || this.kijk?.id !== e.pointerId) return;
      this.yaw -= (e.clientX - this.kijk.x) * 0.004;
      this.pitch = THREE.MathUtils.clamp(this.pitch - (e.clientY - this.kijk.y) * 0.004, -1.4, 1.4);
      this.kijk.x = e.clientX;
      this.kijk.y = e.clientY;
    });
    for (const soort of ['pointerup', 'pointercancel']) {
      canvas.addEventListener(soort, e => { if (this.kijk?.id === e.pointerId) this.kijk = null; });
    }

    const beweeg = e => {
      const r = joystick.getBoundingClientRect();
      let x = (e.clientX - r.left - r.width / 2) / (r.width / 2);
      let y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
      const l = Math.hypot(x, y);
      if (l > 1) { x /= l; y /= l; }
      this.stick = { x, y };
      knuppel.style.transform = `translate(${x * 36}px, ${y * 36}px)`;
    };
    const los = () => {
      this.stick = { x: 0, y: 0 };
      knuppel.style.transform = '';
    };
    joystick.addEventListener('pointerdown', e => { joystick.setPointerCapture(e.pointerId); beweeg(e); });
    joystick.addEventListener('pointermove', e => { if (joystick.hasPointerCapture(e.pointerId)) beweeg(e); });
    joystick.addEventListener('pointerup', los);
    joystick.addEventListener('pointercancel', los);
  }

  zet(aan) {
    if (aan === this.actief) return;
    const { camera, controls, velden } = this.viewer;
    this.actief = aan;
    this.joystick.hidden = !aan;
    this.toetsen.clear();
    this.stick = { x: 0, y: 0 };
    this.knuppel.style.transform = '';
    this.kijk = null;
    controls.enabled = !aan;
    if (aan) {
      this.terug = { pos: camera.position.clone(), doel: controls.target.clone() };
      const richting = controls.target.clone().sub(camera.position);
      this.yaw = Math.atan2(-richting.x, -richting.z);
      this.pitch = 0;
      const start = this.vrijePlek(controls.target.x, controls.target.z);
      camera.position.set(start.x, velden.hoogteOp(start.x, start.z) + OOG, start.z);
      camera.near = 0.2;
      camera.fov = 68;
      this.viewer.bijTekenen.add(this.stap);
    } else {
      camera.position.copy(this.terug.pos);
      controls.target.copy(this.terug.doel);
      camera.near = 1;
      camera.fov = 50;
      this.viewer.bijTekenen.delete(this.stap);
      controls.update();
    }
    camera.updateProjectionMatrix();
  }

  // dichtstbijzijnde plek buiten een gebouw en niet in het water
  vrijePlek(x, z) {
    for (let r = 0; r < 60; r += 2) {
      for (let h = 0; h < 6.28; h += 0.5) {
        const p = { x: x + Math.cos(h) * r, z: z + Math.sin(h) * r };
        if (!this.viewer.geblokkeerd(p.x, p.z)) return p;
      }
    }
    return { x, z };
  }

  werkBij(dt) {
    const { camera, velden } = this.viewer;
    const t = k => (this.toetsen.has(k) ? 1 : 0);
    let vooruit = t('KeyW') + t('ArrowUp') - t('KeyS') - t('ArrowDown') - this.stick.y;
    let opzij = t('KeyD') + t('ArrowRight') - t('KeyA') - t('ArrowLeft') + this.stick.x;
    const l = Math.max(1, Math.hypot(vooruit, opzij));
    const snelheid = (this.toetsen.has('ShiftLeft') || this.toetsen.has('ShiftRight') ? 14 : 4.5) * dt / l;
    vooruit *= snelheid;
    opzij *= snelheid;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const h = velden.maat / 2 - 0.5;
    const nx = THREE.MathUtils.clamp(camera.position.x - sin * vooruit + cos * opzij, -h, h);
    const nz = THREE.MathUtils.clamp(camera.position.z - cos * vooruit - sin * opzij, -h, h);
    // per as controleren, zodat je langs een muur kunt schuiven
    if (!this.viewer.geblokkeerd(nx, camera.position.z)) camera.position.x = nx;
    if (!this.viewer.geblokkeerd(camera.position.x, nz)) camera.position.z = nz;
    const doel = velden.hoogteOp(camera.position.x, camera.position.z) + OOG;
    camera.position.y += (doel - camera.position.y) * Math.min(1, dt * 12);
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}
