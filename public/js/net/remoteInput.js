export class RemoteInput {
  constructor() {
    this.reset();
  }

  reset() {
    this.mx = 0;
    this.my = 0;
    this.down = { KeyZ: false, KeyX: false, KeyC: false, Space: false };
    this.pressed = new Set();
    this.released = new Set();
  }

  applyPacket(pkt) {
    if (!pkt) return;
    if (typeof pkt.mx === 'number') this.mx = Math.max(-1, Math.min(1, pkt.mx));
    if (typeof pkt.my === 'number') this.my = Math.max(-1, Math.min(1, pkt.my));

    if (pkt.keys) {
      for (const code of ['KeyZ', 'KeyX', 'KeyC', 'Space']) {
        const next = Boolean(pkt.keys[code]);
        const prev = Boolean(this.down[code]);
        if (next && !prev) this.pressed.add(code);
        if (!next && prev) this.released.add(code);
        this.down[code] = next;
      }
    }
    if (Array.isArray(pkt.p)) {
      for (const code of pkt.p) {
        this.pressed.add(code);
        this.down[code] = true;
      }
    }
    if (Array.isArray(pkt.r)) {
      for (const code of pkt.r) {
        this.released.add(code);
        this.down[code] = false;
      }
    }
  }

  getMoveVector() {
    const len = Math.hypot(this.mx, this.my);
    if (len > 1) return { x: this.mx / len, y: this.my / len };
    return { x: this.mx, y: this.my };
  }

  isDown(code) {
    return Boolean(this.down[code]);
  }

  wasPressed(code) {
    return this.pressed.has(code);
  }

  wasReleased(code) {
    return this.released.has(code);
  }

  endFrame() {
    this.pressed.clear();
    this.released.clear();
  }
}
