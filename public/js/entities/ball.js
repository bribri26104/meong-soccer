import { CONFIG } from '../config.js';

export class Ball {
  constructor() {
    this.radius = CONFIG.BALL.radius;
    this.reset();
  }

  reset() {
    this.x = CONFIG.PITCH.centerX;
    this.y = CONFIG.PITCH.centerY;
    this.z = 0;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.spin = 0;
    this.rollX = 0;
    this.rollY = 0;
    this.owner = null;
    this.lastTouchTeam = null;
    this.lastKickerId = null;
    this.kickerLockTimer = 0;
    this.globalLockTimer = 0;
    this.inGoalSide = null;
    this.isPowerShot = false;
    this.shotType = 'pass';
    this.shotAge = 99;
    this.special = null;
    this.trail = [];
  }

  updateTimers(dt) {
    if (this.kickerLockTimer > 0) this.kickerLockTimer -= dt;
    if (this.globalLockTimer > 0) this.globalLockTimer -= dt;
    this.shotAge += dt;

    // 3D 구면 굴림 오프셋 누적
    if (!this.owner) {
      this.rollX += this.vx * dt * 0.22;
      this.rollY += this.vy * dt * 0.22;
    } else if (this.owner.role !== 'GK') {
      this.rollX += this.owner.vx * dt * 0.16;
      this.rollY += this.owner.vy * dt * 0.16;
    }

    const speed = Math.hypot(this.vx, this.vy);
    if (speed < 360) this.isPowerShot = false;

    if (speed > 400 || this.z > 24 || this.isPowerShot) {
      this.trail.push({ x: this.x, y: this.y, z: this.z, power: this.isPowerShot });
      if (this.trail.length > (this.isPowerShot ? 13 : 9)) this.trail.shift();
    } else if (this.trail.length > 0) {
      this.trail.shift();
    }
  }

  syncWithOwner() {
    if (!this.owner) return;
    const d = this.owner;

    // [개선 4] 골키퍼 보유 시 공을 항상 노란 장갑(가슴 앞 높이)에 정확히 고정
    if (d.role === 'GK') {
      const reach = d.state === 'gk_catch' && d.animTime < 0.22 ? 19 : 13;
      this.x = d.x + d.facingX * reach;
      this.y = d.y + 3; // 항상 GK 앞쪽 레이어(Y-sort)로 그려짐
      this.z = 30;
      this.vx = d.vx;
      this.vy = d.vy;
      this.vz = 0;
      this.isPowerShot = false;
      this.special = null;
      return;
    }

    const lead = d.radius + this.radius - 2;
    this.x = d.x + d.aimX * lead;
    this.y = d.y + d.aimY * lead * 0.85;
    this.z = 0;
    this.vx = d.vx;
    this.vy = d.vy;
    this.vz = 0;
    this.isPowerShot = false;
    this.special = null;
  }

  launch(kicker, vx, vy, vz = 0, opts = {}) {
    this.owner = null;
    this.lastTouchTeam = kicker.team;
    this.lastKickerId = kicker.id;
    this.kickerLockTimer = 0.26;
    this.globalLockTimer = 0.06;
    this.vx = vx;
    this.vy = vy;
    this.vz = vz;
    this.isPowerShot = Boolean(opts.isPowerShot);
    this.shotType = opts.shotType || (this.isPowerShot ? 'power' : 'pass');
    this.shotAge = 0;
    this.special = opts.special || null;
  }

  predictLanding() {
    if (this.z <= 2 && this.vz <= 0) return null;
    const g = CONFIG.PHYSICS.gravity;
    const disc = this.vz * this.vz + 2 * g * this.z;
    if (disc < 0) return null;
    const t = (this.vz + Math.sqrt(disc)) / g;
    const k = 0.2405;
    const dragSpan = (1 - Math.exp(-k * t)) / k;
    return {
      x: Math.max(CONFIG.PITCH.left, Math.min(CONFIG.PITCH.right, this.x + this.vx * dragSpan)),
      y: Math.max(CONFIG.PITCH.top, Math.min(CONFIG.PITCH.bottom, this.y + this.vy * dragSpan)),
      timeLeft: t,
    };
  }
}
