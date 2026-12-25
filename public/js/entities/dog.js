import { CONFIG } from '../config.js';

export class Dog {
  constructor({ id, team, number, role, rx, ry }) {
    this.id = id;
    this.team = team;
    this.number = number;
    this.role = role;
    this.radius = CONFIG.DOG.radius;

    const goalY = CONFIG.PITCH.goalCenterY ?? CONFIG.PITCH.centerY;
    this.homeY = role === 'GK' ? goalY : CONFIG.PITCH.top + CONFIG.PITCH.height * ry;
    const lx = CONFIG.PITCH.getLeftX ? CONFIG.PITCH.getLeftX(this.homeY) : CONFIG.PITCH.left;
    const rxBound = CONFIG.PITCH.getRightX ? CONFIG.PITCH.getRightX(this.homeY) : CONFIG.PITCH.right;
    this.homeX = lx + (rxBound - lx) * rx;

    this.resetPosition();
  }

  getTeamConfig() { return CONFIG.TEAMS[this.team]; }
  getStats() { return this.getTeamConfig().stats; }

  resetPosition() {
    this.x = this.homeX;
    this.y = this.homeY;
    this.z = 0;
    this.vx = 0;
    this.vy = 0;
    this.facingX = this.getTeamConfig().attackDir;
    this.facingCooldown = 0;
    this.aimX = this.facingX;
    this.aimY = 0;

    this.state = 'idle';
    this.stateTimer = 0;
    this.animTime = 0;
    this.animDuration = 0.25;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.slideCooldown = 0;
    this.diveCooldown = 0;
    this.stealCooldown = 0;
    this.touchProtectionTimer = 0;
    this.contactContestTimer = 0;
    this.aiDecisionTimer = 0.35;
    this.gkHoldTimer = 0;
    this.gkFatigue = 0;
    this.gkRecoverTimer = 0;
    this.freezeTimer = 0;
    this.wasFrozen = false;
    this.confuseTimer = 0;
    this.isArrived = false;
    this.celebratePhase = Math.random() * Math.PI * 2;
    this.dashTrail = [];
    this.dustTimer = 0;
  }

  setFacing(dirX, force = false) {
    const next = dirX >= 0 ? 1 : -1;
    if (next === this.facingX) return;
    if (force || this.facingCooldown <= 0) {
      this.facingX = next;
      this.facingCooldown = 0.18;
    }
  }

  updateCooldowns(dt) {
    this.animTime += dt;
    if (this.facingCooldown > 0) this.facingCooldown -= dt;
    if (this.dashCooldown > 0) this.dashCooldown -= dt;
    if (this.slideCooldown > 0) this.slideCooldown -= dt;
    if (this.diveCooldown > 0) this.diveCooldown -= dt;
    if (this.stealCooldown > 0) this.stealCooldown -= dt;
    if (this.touchProtectionTimer > 0) this.touchProtectionTimer -= dt;
    if (this.aiDecisionTimer > 0) this.aiDecisionTimer -= dt;
    if (this.dustTimer > 0) this.dustTimer -= dt;
    if (this.freezeTimer > 0) this.freezeTimer -= dt;
    if (this.confuseTimer > 0) this.confuseTimer -= dt;

    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      if (this.dashTrail.length < 4 && Math.random() < dt * 28) {
        this.dashTrail.push({ x: this.x, y: this.y, z: this.z, facingX: this.facingX, alpha: 0.48 });
      }
    }
    for (let i = this.dashTrail.length - 1; i >= 0; i--) {
      this.dashTrail[i].alpha -= dt * 2.2;
      if (this.dashTrail[i].alpha <= 0) this.dashTrail.splice(i, 1);
    }

    if (this.stateTimer > 0) {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0 && this.state !== 'celebrate') {
        this.state = 'idle';
        this.z = 0;
      }
    }
  }

  canAct() {
    return this.state !== 'stun' && this.state !== 'slide' && this.state !== 'dive';
  }

  startDash() {
    if (!this.canAct() || this.dashCooldown > 0) return false;
    this.dashTimer = CONFIG.DOG.dashDuration;
    this.dashCooldown = CONFIG.DOG.dashCooldown;
    return true;
  }

  startSlide(dirX, dirY) {
    if (!this.canAct() || this.slideCooldown > 0) return false;
    const len = Math.hypot(dirX, dirY);
    const nx = len > 0 ? dirX / len : this.aimX;
    const ny = len > 0 ? dirY / len : this.aimY;
    this.aimX = nx;
    this.aimY = ny;
    if (Math.abs(nx) > 0.15) this.setFacing(nx, true);

    const tackleBonus = this.getStats().tackle;
    this.vx = nx * CONFIG.DOG.slideSpeed * tackleBonus;
    this.vy = ny * CONFIG.DOG.slideSpeed * tackleBonus;
    this.state = 'slide';
    this.stateTimer = CONFIG.DOG.slideDuration;
    this.animTime = 0;
    this.animDuration = CONFIG.DOG.slideDuration;
    this.slideCooldown = CONFIG.DOG.slideCooldown;
    return true;
  }

  startDive(dirY) {
    if (this.role !== 'GK' || !this.canAct() || this.diveCooldown > 0 || this.freezeTimer > 0 || this.confuseTimer > 0) return false;
    const ny = dirY >= 0 ? 1 : -1;
    this.vx = 0;
    this.vy = ny * CONFIG.DOG.diveSpeed;
    this.z = 16;
    this.state = 'dive';
    this.stateTimer = CONFIG.DOG.diveDuration;
    this.animTime = 0;
    this.animDuration = CONFIG.DOG.diveDuration;
    this.diveCooldown = CONFIG.DOG.diveCooldown;
    return true;
  }

  applyStun(duration = CONFIG.DOG.stunDuration) {
    this.state = 'stun';
    this.stateTimer = duration;
    this.animTime = 0;
    this.animDuration = Math.min(duration, 0.55);
    this.vx *= 0.25;
    this.vy *= 0.25;
  }

  startCelebrate() {
    this.state = 'celebrate';
    this.stateTimer = 2.5;
    this.vx = 0;
    this.vy = 0;
  }

  updateCelebrate(dt) {
    this.animTime += dt;
    this.celebratePhase += dt * 11;
    this.z = Math.abs(Math.sin(this.celebratePhase)) * 24;
  }

  triggerActionAnim(type, duration = 0.24) {
    this.state = type;
    this.stateTimer = duration;
    this.animTime = 0;
    this.animDuration = duration;
    if (type === 'header') this.z = 22;
    if (type === 'overhead') this.z = 34;
  }

  updateControlled(input, ball, dt, isCharging = false) {
    this.updateCooldowns(dt);

    if (this.state === 'stun') {
      this.applyMovement(dt, 0.88);
      return;
    }
    if (this.state === 'slide' || this.state === 'dive') {
      this.applyMovement(dt, 0.94);
      return;
    }

    const move = input.getMoveVector();
    const hasBall = ball.owner === this;
    const speedStat = this.role === 'GK' ? 1.0 : this.getStats().speed;

    let speed = CONFIG.DOG.baseSpeed * speedStat;
    if (hasBall) speed *= CONFIG.DOG.dribbleSpeedRatio;
    if (isCharging) speed *= 0.91;
    if (this.role === 'GK') speed *= 0.65;
    if (this.dashTimer > 0) speed = CONFIG.DOG.dashSpeed * speedStat;
    if (this.freezeTimer > 0) speed *= 0.35;

    this.vx = move.x * speed;
    this.vy = move.y * speed;

    if (move.x !== 0 || move.y !== 0) {
      this.aimX = move.x;
      this.aimY = move.y;
      if (Math.abs(move.x) > 0.15) this.setFacing(move.x, true);
      if (this.stateTimer <= 0) this.state = 'run';
    } else if (this.stateTimer <= 0) {
      this.state = 'idle';
    }

    // 아군 크로스/뜬 공 낙하지점 수신 마그넷 보정
    const incomingAllyLob =
      !ball.owner &&
      this.role !== 'GK' &&
      ball.lastTouchTeam === this.team &&
      ball.lastKickerId !== this.id &&
      (ball.z > 14 || ball.vz > 60);

    if (incomingAllyLob) {
      const land = ball.predictLanding();
      if (land) {
        const ldx = land.x - this.x;
        const ldy = land.y - this.y;
        const ldist = Math.hypot(ldx, ldy);
        if (move.x === 0 && move.y === 0 && ldist > 12 && ldist < 360) {
          this.vx = (ldx / ldist) * speed * 0.96;
          this.vy = (ldy / ldist) * speed * 0.96;
          this.aimX = ldx / ldist;
          this.aimY = ldy / ldist;
          if (Math.abs(ldx) > 16) this.setFacing(ldx);
          if (this.stateTimer <= 0) this.state = 'run';
        } else if ((move.x !== 0 || move.y !== 0) && ldist > 10 && ldist < 140) {
          const dot = move.x * (ldx / ldist) + move.y * (ldy / ldist);
          if (dot > -0.2) {
            this.vx = this.vx * 0.78 + (ldx / ldist) * speed * 0.28;
            this.vy = this.vy * 0.78 + (ldy / ldist) * speed * 0.28;
          }
        }
      }
    }

    this.applyMovement(dt);
  }

  moveToward(targetX, targetY, speedRatio, dt, faceTargetX = null, useHysteresis = true) {
    const dx = targetX - this.x;
    const dy = targetY - this.y;
    const dist = Math.hypot(dx, dy);

    if (useHysteresis) {
      if (this.isArrived && dist < 36) {
        this.vx *= Math.pow(0.75, dt * 60);
        this.vy *= Math.pow(0.75, dt * 60);
        if (Math.hypot(this.vx, this.vy) < 10) { this.vx = 0; this.vy = 0; }
        if (faceTargetX !== null && Math.abs(faceTargetX - this.x) > 22) {
          this.setFacing(faceTargetX - this.x);
        }
        if (this.stateTimer <= 0) this.state = 'idle';
        this.applyMovement(dt);
        return;
      }
      if (dist <= 16) {
        this.isArrived = true;
        this.vx = 0;
        this.vy = 0;
        if (faceTargetX !== null && Math.abs(faceTargetX - this.x) > 22) {
          this.setFacing(faceTargetX - this.x);
        }
        if (this.stateTimer <= 0) this.state = 'idle';
        return;
      }
      this.isArrived = false;
    } else if (dist <= 10) {
      this.vx = 0;
      this.vy = 0;
      if (this.stateTimer <= 0) this.state = 'idle';
      return;
    }

    const breedSpeed = this.role === 'GK' ? 1.0 : this.getStats().speed;
    const speed = CONFIG.DOG.baseSpeed * breedSpeed * speedRatio * (this.freezeTimer > 0 ? 0.35 : 1);
    this.vx = (dx / dist) * speed;
    this.vy = (dy / dist) * speed;
    this.aimX = dx / dist;
    this.aimY = dy / dist;

    // 18px 이상 확실한 가로 이동일 때만 좌우 전환 (제자리 떨림 방지)
    if (Math.abs(dx) > 18 && Math.abs(this.aimX) > 0.22) {
      this.setFacing(dx);
    }
    if (this.stateTimer <= 0) this.state = 'run';

    this.applyMovement(dt);
  }

  applyMovement(dt, drag = 1) {
    if (drag < 1) {
      const factor = Math.pow(drag, dt * 60);
      this.vx *= factor;
      this.vy *= factor;
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    const { PITCH } = CONFIG;
    const r = this.radius;

    this.y = Math.max(PITCH.top + r, Math.min(PITCH.bottom - r, this.y));
    const leftBound = PITCH.getLeftX ? PITCH.getLeftX(this.y) : PITCH.left;
    const rightBound = PITCH.getRightX ? PITCH.getRightX(this.y) : PITCH.right;

    if (this.role === 'GK') {
      const goalY = PITCH.goalCenterY ?? PITCH.centerY;
      this.y = Math.max(goalY - 145, Math.min(goalY + 145, this.y));
      const gLeft = PITCH.getLeftX ? PITCH.getLeftX(this.y) : PITCH.left;
      const gRight = PITCH.getRightX ? PITCH.getRightX(this.y) : PITCH.right;
      if (this.team === 'blue') {
        this.x = Math.max(gLeft + r, Math.min(gLeft + 215, this.x));
      } else {
        this.x = Math.max(gRight - 215, Math.min(gRight - r, this.x));
      }
    } else {
      this.x = Math.max(leftBound + r, Math.min(rightBound - r, this.x));
    }

    if (this.z > 0 && this.state !== 'celebrate' && this.stateTimer > 0) {
      this.z = Math.max(0, this.z - 75 * dt);
    }
  }
}
