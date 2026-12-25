import { CONFIG } from '../config.js';

export class Camera {
  constructor() {
    this.viewWidth = CONFIG.VIEW.width;
    this.viewHeight = CONFIG.VIEW.height;
    this.x = (CONFIG.WORLD.width - this.viewWidth) / 2;
    this.y = (CONFIG.WORLD.height - this.viewHeight) / 2;
    this.lerp = 0.12;
    this.shakeTime = 0;
    this.shakeIntensity = 0;
    this.offsetX = 0;
    this.offsetY = 0;
  }

  snapTo(targetX, targetY) {
    this.x = this.clamp(targetX - this.viewWidth / 2, 0, CONFIG.WORLD.width - this.viewWidth);
    this.y = this.clamp(targetY - this.viewHeight / 2, 0, CONFIG.WORLD.height - this.viewHeight);
  }

  triggerShake(intensity = 8, duration = 0.22) {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTime = Math.max(this.shakeTime, duration);
  }

  follow(targetX, targetY, leadX = 0, leadY = 0, dt = 1 / 60) {
    const desiredX = targetX + leadX - this.viewWidth / 2;
    const desiredY = targetY + leadY - this.viewHeight / 2;
    const factor = 1 - Math.pow(1 - this.lerp, dt * 60);

    this.x += (desiredX - this.x) * factor;
    this.y += (desiredY - this.y) * factor;

    this.x = this.clamp(this.x, 0, CONFIG.WORLD.width - this.viewWidth);
    this.y = this.clamp(this.y, 0, CONFIG.WORLD.height - this.viewHeight);

    if (this.shakeTime > 0) {
      this.shakeTime -= dt;
      this.offsetX = (Math.random() * 2 - 1) * this.shakeIntensity;
      this.offsetY = (Math.random() * 2 - 1) * this.shakeIntensity;
      if (this.shakeTime <= 0) {
        this.shakeIntensity = 0;
        this.offsetX = 0;
        this.offsetY = 0;
      }
    }
  }

  get renderX() { return this.x + this.offsetX; }
  get renderY() { return this.y + this.offsetY; }

  clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }
}