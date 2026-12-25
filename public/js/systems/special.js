import { CONFIG } from '../config.js';
import { sfx } from '../core/audio.js';

const SPECIAL_META = {
  jindo:   { type: 'fire',      name: '🔥 불꽃 슛!',     sub: 'BLAZING FIRE SHOT',    color: '#f97316', accent: '#fef08a' },
  husky:   { type: 'blizzard',  name: '❄️ 블리자드 슛!', sub: 'FROZEN BLIZZARD SHOT', color: '#38bdf8', accent: '#e0f2fe' },
  corgi:   { type: 'lightning', name: '⚡ 번개 슛!',     sub: 'THUNDER BOLT SHOT',    color: '#facc15', accent: '#fef9c3' },
  maltese: { type: 'eagle',     name: '🦅 독수리 슛!',   sub: 'SKY EAGLE DIVE SHOT',  color: '#a855f7', accent: '#fde047' },
};

function buildJaggedPath(x1, y1, x2, y2, segments, jitter) {
  const pts = [{ x: x1, y: y1 }];
  for (let i = 1; i < segments; i++) {
    const t = i / segments;
    pts.push({
      x: x1 + (x2 - x1) * t + (Math.random() - 0.5) * jitter,
      y: y1 + (y2 - y1) * t + (Math.random() - 0.5) * jitter,
    });
  }
  pts.push({ x: x2, y: y2 });
  return pts;
}

export class SpecialSystem {
  constructor() {
    this.resetMatch();
  }

  resetMatch() {
    this.gauges = { blue: 0, red: 0 };
    this.actionCooldowns = { blue: 0, red: 0 };
    this.resetKickoff();
  }

  resetKickoff() {
    this.cutin = null;
    this.iceTrails = [];
    this.bolts = [];
    this.skyStrikes = [];
    this.screenFlash = 0;
  }

  getMeta(breedId) {
    return SPECIAL_META[breedId] || SPECIAL_META.jindo;
  }

  // isAction=true 시 팀별 1.2초 액션 충전 쿨다운 적용 (시간 경과·실점 보너스는 예외)
  addGauge(team, amount, isAction = false) {
    if (!team || this.gauges[team] === undefined) return;
    if (isAction) {
      if ((this.actionCooldowns[team] || 0) > 0) return;
      this.actionCooldowns[team] = 1.2;
    }
    this.gauges[team] = Math.max(0, Math.min(100, this.gauges[team] + amount));
  }

  canTrigger(team) {
    return (this.gauges[team] || 0) >= 100;
  }

  triggerSpecial(dog, ball, targetY, callbacks) {
    const { PITCH, GOAL } = CONFIG;
    const teamCfg = dog.getTeamConfig();
    const meta = this.getMeta(teamCfg.breedId);
    const goalY = PITCH.goalCenterY ?? PITCH.centerY;

    const clampedY = Math.max(goalY - GOAL.halfHeight * 0.72, Math.min(goalY + GOAL.halfHeight * 0.72, targetY));
    const goalX = dog.team === 'blue' ? PITCH.getRightX(clampedY) : PITCH.getLeftX(clampedY);

    this.gauges[dog.team] = 0;

    this.cutin = {
      team: dog.team,
      breedId: teamCfg.breedId,
      name: meta.name,
      sub: meta.sub,
      color: meta.color,
      accent: meta.accent,
      timer: 0.95,
      maxTimer: 0.95,
    };

    const bx = ball.x;
    const by = ball.y;

    // 🦅 독수리 슛 (상승 0.44초 · 정점 0.16초 기존 타이밍 그대로 유지)
    if (meta.type === 'eagle') {
      const targetX = dog.team === 'blue' ? goalX + 26 : goalX - 26;
      const apexX = bx + (targetX - bx) * 0.56;
      const apexY = by + (clampedY - by) * 0.56;
      const specialData = {
        type: 'eagle',
        team: dog.team,
        guided: true,
        phase: 'ascent',
        apexFlared: false,
        timer: 0,
        startX: bx,
        startY: by,
        startZ: Math.max(12, ball.z),
        apexX,
        apexY,
        apexZ: 275,
        targetX,
        targetY: clampedY,
        ascentDur: 0.44,
        hoverDur: 0.16,
        diveDur: 0.28,
      };
      ball.launch(dog, (targetX - bx) * 1.2, (clampedY - by) * 1.2, 540, {
        isPowerShot: true,
        shotType: 'special',
        special: specialData,
      });
      dog.triggerActionAnim('kick', 0.34);
      if (callbacks.onFreeze) callbacks.onFreeze(0.42);
      if (callbacks.onShake) callbacks.onShake(12, 0.32);
      if (callbacks.onSpecialBurst) callbacks.onSpecialBurst(bx, by, 'eagle');
      if (callbacks.onPopup) callbacks.onPopup(meta.name, dog.x, dog.y - 16, meta.accent);
      return;
    }

    const dx = goalX - dog.x;
    const dy = clampedY - dog.y;
    const dist = Math.hypot(dx, dy) || 1;
    const nx = dx / dist;
    const ny = dy / dist;

    // 4팀 성공률 균등화 속도 배정 (불꽃 1260 / 블리자드 1060 / 번개 1240)
    const speedMap = { fire: 1260, blizzard: 1060, lightning: 1240 };
    const vzMap = { fire: 95, blizzard: 135, lightning: 125 };
    const spd = speedMap[meta.type] * dog.getStats().shot;

    if (meta.type === 'fire') {
      ball.z = Math.max(ball.z, 26);
    }

    if (meta.type === 'lightning') {
      // 발사 순간 하늘 낙뢰 기둥 + 짧은 백색 섬광
      this.skyStrikes.push({
        x: bx,
        y: by - Math.max(10, ball.z),
        pts: buildJaggedPath(bx + (Math.random() - 0.5) * 30, by - 460, bx, by - 12, 8, 34),
        life: 0.2,
        maxLife: 0.2,
      });
      this.screenFlash = 0.14;
    }

    const specialData = {
      type: meta.type,
      team: dog.team,
      timer: 0,
      zigTimer: 0.09,
      zigDir: Math.random() < 0.5 ? 1 : -1,
      baseVx: nx * spd,
      baseVy: ny * spd,
      goalX,
      targetY: clampedY,
      lastBoltX: bx,
      lastBoltY: by - Math.max(10, ball.z),
    };

    ball.launch(dog, nx * spd, ny * spd, vzMap[meta.type], {
      isPowerShot: true,
      shotType: 'special',
      special: specialData,
    });
    dog.triggerActionAnim('kick', 0.34);

    if (callbacks.onFreeze) callbacks.onFreeze(0.42);
    if (callbacks.onShake) callbacks.onShake(12, 0.32);
    if (callbacks.onSpecialBurst) callbacks.onSpecialBurst(bx, by, meta.type);
    if (callbacks.onPopup) callbacks.onPopup(meta.name, dog.x, dog.y - 16, meta.accent);
  }

  spawnGuestSkyStrike(bx, by) {
    this.skyStrikes.push({
      x: bx,
      y: by,
      pts: buildJaggedPath(bx + (Math.random() - 0.5) * 30, by - 460, bx, by, 8, 34),
      life: 0.2,
      maxLife: 0.2,
    });
    this.screenFlash = 0.14;
  }

  updateGuestVisuals(dt, ball, dogs, vfx) {
    for (let i = this.iceTrails.length - 1; i >= 0; i--) {
      this.iceTrails[i].life -= dt;
      if (this.iceTrails[i].life <= 0) this.iceTrails.splice(i, 1);
    }
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      this.bolts[i].life -= dt;
      if (this.bolts[i].life <= 0) this.bolts.splice(i, 1);
    }
    for (let i = this.skyStrikes.length - 1; i >= 0; i--) {
      this.skyStrikes[i].life -= dt;
      if (this.skyStrikes[i].life <= 0) this.skyStrikes.splice(i, 1);
    }
    const sp = ball && ball.special;
    if (!sp || ball.owner || ball.inGoalSide) return;

    if (vfx && Math.random() < dt * 55) {
      vfx.spawnSpecialTrail(ball.x, ball.y, ball.z, sp.type);
    }
    if (sp.type === 'blizzard' && this.iceTrails.length < 40 && Math.random() < dt * 26) {
      this.iceTrails.push({
        x: ball.x,
        y: ball.y + 4,
        r: 20 + Math.random() * 14,
        rot: Math.random() * Math.PI,
        life: 2.4,
        maxLife: 2.4,
      });
    } else if (sp.type === 'lightning') {
      sp.zigTimer = (sp.zigTimer || 0) - dt;
      if (sp.zigTimer <= 0) {
        sp.zigTimer = 0.095;
        const px = ball.x;
        const py = ball.y - ball.z;
        const mainPts = buildJaggedPath(sp.lastBoltX || px, sp.lastBoltY || py, px, py, 5, 24);
        const branches = [];
        for (let b = 0; b < 2; b++) {
          const anchor = mainPts[1 + (b % (mainPts.length - 2))];
          const bAng = Math.random() * Math.PI * 2;
          const bLen = 28 + Math.random() * 34;
          branches.push(buildJaggedPath(anchor.x, anchor.y, anchor.x + Math.cos(bAng) * bLen, anchor.y + Math.sin(bAng) * bLen, 3, 14));
        }
        this.bolts.push({ mainPts, branches, life: 0.28, maxLife: 0.28 });
        sp.lastBoltX = px;
        sp.lastBoltY = py;
      }
    }
  }

  updateCutin(dt) {
    if (this.screenFlash > 0) this.screenFlash = Math.max(0, this.screenFlash - dt);
    if (!this.cutin) return;
    this.cutin.timer -= dt;
    if (this.cutin.timer <= 0) this.cutin = null;
  }

  update(dt, ball, dogs, vfx, matchPhase, callbacks) {
    for (const t of ['blue', 'red']) {
      if (this.actionCooldowns[t] > 0) {
        this.actionCooldowns[t] = Math.max(0, this.actionCooldowns[t] - dt);
      }
    }

    // 경기 중 시간 경과 자동 충전 (+0.45%/초로 하향)
    if (matchPhase === 'PLAY') {
      this.addGauge('blue', 0.45 * dt, false);
      this.addGauge('red', 0.45 * dt, false);
    }

    for (const dog of dogs) {
      if (dog.wasFrozen && dog.freezeTimer <= 0) {
        dog.wasFrozen = false;
        if (callbacks.onIceShatter) callbacks.onIceShatter(dog.x, dog.y - 24);
      } else if (dog.freezeTimer > 0) {
        dog.wasFrozen = true;
      }
    }

    for (let i = this.iceTrails.length - 1; i >= 0; i--) {
      this.iceTrails[i].life -= dt;
      if (this.iceTrails[i].life <= 0) this.iceTrails.splice(i, 1);
    }
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      this.bolts[i].life -= dt;
      if (this.bolts[i].life <= 0) this.bolts.splice(i, 1);
    }
    for (let i = this.skyStrikes.length - 1; i >= 0; i--) {
      this.skyStrikes[i].life -= dt;
      if (this.skyStrikes[i].life <= 0) this.skyStrikes.splice(i, 1);
    }

    const sp = ball.special;
    if (!sp || ball.owner || ball.inGoalSide) {
      if (ball.owner && ball.special) ball.special = null;
      return;
    }

    sp.timer += dt;

    // 🦅 독수리 슛 3단계 유도 비행 (상승 0.44s -> 정점 0.16s -> 급강하 0.28s)
    if (sp.type === 'eagle' && sp.guided) {
      const t = sp.timer;
      const tApexEnd = sp.ascentDur + sp.hoverDur;
      const tTotal = tApexEnd + sp.diveDur;
      const prevX = ball.x;
      const prevY = ball.y;
      const prevZ = ball.z;

      if (t < sp.ascentDur) {
        sp.phase = 'ascent';
        const u = t / sp.ascentDur;
        const ez = 1 - Math.pow(1 - u, 2);
        ball.x = sp.startX + (sp.apexX - sp.startX) * u;
        ball.y = sp.startY + (sp.apexY - sp.startY) * u;
        ball.z = sp.startZ + (sp.apexZ - sp.startZ) * ez;
      } else if (t < tApexEnd) {
        sp.phase = 'apex';
        if (!sp.apexFlared) {
          sp.apexFlared = true;
          if (vfx) vfx.spawnEagleBurst(sp.apexX, sp.apexY - sp.apexZ);
          sfx.playEagleDive();
          if (callbacks.onPopup) callbacks.onPopup('🦅 급강하!!', sp.apexX, sp.apexY - sp.apexZ + 20, '#fde047');
        }
        ball.x = sp.apexX;
        ball.y = sp.apexY;
        ball.z = sp.apexZ + Math.sin((t - sp.ascentDur) * 32) * 5;
      } else if (t < tTotal) {
        sp.phase = 'dive';
        const u = (t - tApexEnd) / sp.diveDur;
        const e = Math.pow(u, 1.55);
        ball.x = sp.apexX + (sp.targetX - sp.apexX) * e;
        ball.y = sp.apexY + (sp.targetY - sp.apexY) * e;
        ball.z = sp.apexZ + (22 - sp.apexZ) * e;
      } else {
        sp.guided = false;
        const dir = sp.team === 'blue' ? 1 : -1;
        ball.vx = dir * 1200;
        ball.vy = 0;
        ball.vz = -140;
        return;
      }

      const safeDt = Math.max(0.008, dt);
      ball.vx = (ball.x - prevX) / safeDt;
      ball.vy = (ball.y - prevY) / safeDt;
      ball.vz = (ball.z - prevZ) / safeDt;
      ball.rollX += ball.vx * dt * 0.25;
      ball.rollY += ball.vy * dt * 0.25;
      if (vfx && Math.random() < dt * 62) {
        vfx.spawnSpecialTrail(ball.x, ball.y, ball.z, 'eagle');
      }
      return;
    }

    const speed = Math.hypot(ball.vx, ball.vy);
    if (speed < 340 || sp.timer > 2.2) {
      ball.special = null;
      return;
    }

    if (vfx && Math.random() < dt * 64) {
      vfx.spawnSpecialTrail(ball.x, ball.y, ball.z, sp.type);
    }

    if (sp.type === 'blizzard') {
      if (this.iceTrails.length < 40 && Math.random() < dt * 30) {
        this.iceTrails.push({
          x: ball.x,
          y: ball.y + 4,
          r: 20 + Math.random() * 14,
          rot: Math.random() * Math.PI,
          life: 2.4,
          maxLife: 2.4,
        });
      }
      for (const dog of dogs) {
        if (dog.team === sp.team) continue;
        const dist = Math.hypot(dog.x - ball.x, dog.y - ball.y);
        if (dist < 175 && dog.freezeTimer < 1.0) {
          dog.freezeTimer = 1.9;
          dog.wasFrozen = true;
          if (callbacks.onPopup) callbacks.onPopup('❄️ FROZEN!', dog.x, dog.y, '#7dd3fc');
          if (vfx) vfx.spawnSpecialBurst(dog.x, dog.y - 18, 'blizzard');
        }
      }
    } else if (sp.type === 'lightning') {
      sp.zigTimer -= dt;
      if (sp.zigTimer <= 0) {
        sp.zigTimer = 0.095;
        const px = ball.x;
        const py = ball.y - ball.z;
        sp.zigDir *= -1;

        // 골문 360px 이내 진입 시 목표 구석으로 급커브 꺾임
        const distGoal = Math.abs(sp.goalX - ball.x);
        const goalPull = (sp.targetY - ball.y) * (distGoal < 360 ? 2.4 : 1.45);
        ball.vy = sp.baseVy * 0.32 + goalPull + sp.zigDir * (distGoal < 360 ? 280 : 420);

        // 다중 분기 번개 체인 생성 (주 5단 줄기 + 잔가지 2~3개)
        const mainPts = buildJaggedPath(sp.lastBoltX, sp.lastBoltY, px, py, 5, 26);
        const branches = [];
        for (let b = 0; b < 3; b++) {
          const anchor = mainPts[1 + (b % (mainPts.length - 2))];
          const bAng = Math.random() * Math.PI * 2;
          const bLen = 28 + Math.random() * 38;
          branches.push(buildJaggedPath(anchor.x, anchor.y, anchor.x + Math.cos(bAng) * bLen, anchor.y + Math.sin(bAng) * bLen, 3, 14));
        }
        this.bolts.push({ mainPts, branches, life: 0.28, maxLife: 0.28 });
        sp.lastBoltX = px;
        sp.lastBoltY = py;
      }

      for (const dog of dogs) {
        if (dog.team === sp.team || dog.role === 'GK' || dog.state === 'stun') continue;
        if (Math.hypot(dog.x - ball.x, dog.y - ball.y) < 66) {
          dog.applyStun(0.6);
          if (vfx) vfx.spawnShockHit(dog.x, dog.y - 14);
          if (callbacks.onPopup) callbacks.onPopup('⚡ 감전!', dog.x, dog.y, '#fde047');
        }
      }
    }
  }

  // 지면 효과: 서리 결정 길 + 🔥 열기 반사광 + ⚡ 지면 정전기 + 🦅 착지 경보 링
  drawGround(ctx, ball) {
    if (this.iceTrails.length) {
      ctx.save();
      for (const tr of this.iceTrails) {
        const a = Math.max(0, tr.life / tr.maxLife);
        ctx.save();
        ctx.translate(tr.x, tr.y);
        ctx.scale(1, 0.58);
        ctx.rotate(tr.rot);
        ctx.globalAlpha = a * 0.65;
        ctx.fillStyle = '#bae6fd';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let i = 0; i < 12; i++) {
          const ang = (i * Math.PI) / 6;
          const rad = i % 2 === 0 ? tr.r : tr.r * 0.48;
          if (i === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
          else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }

    const sp = ball && ball.special;
    if (!sp) return;

    if (sp.type === 'fire') {
      // 공중 불꽃 슛 아래 잔디 주황 열기 반사광
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const pulse = 1 + Math.sin(sp.timer * 30) * 0.14;
      const g = ctx.createRadialGradient(ball.x, ball.y + 6, 4, ball.x, ball.y + 6, 44 * pulse);
      g.addColorStop(0, 'rgba(251, 146, 60, 0.55)');
      g.addColorStop(0.55, 'rgba(239, 68, 68, 0.25)');
      g.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(ball.x, ball.y + 6, 44 * pulse, 20 * pulse, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (sp.type === 'lightning') {
      // 번개 슛 아래 지면 정전기 스파크
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 2.2;
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * Math.PI * 2;
        const r1 = 8 + Math.random() * 10;
        const r2 = 22 + Math.random() * 18;
        ctx.beginPath();
        ctx.moveTo(ball.x + Math.cos(a) * r1, ball.y + 5 + Math.sin(a) * r1 * 0.5);
        ctx.lineTo(ball.x + Math.cos(a + 0.2) * (r1 + r2) * 0.5, ball.y + 5 + Math.sin(a - 0.2) * (r1 + r2) * 0.25);
        ctx.lineTo(ball.x + Math.cos(a) * r2, ball.y + 5 + Math.sin(a) * r2 * 0.5);
        ctx.stroke();
      }
      ctx.restore();
    } else if (sp.type === 'eagle' && sp.guided) {
      const pulse = 1 + Math.sin(sp.timer * 24) * 0.14;
      ctx.save();
      ctx.translate(sp.targetX, sp.targetY);
      ctx.strokeStyle = sp.phase === 'dive' ? '#f43f5e' : '#facc15';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(0, 0, 34 * pulse, 18 * pulse, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-22, 0); ctx.lineTo(22, 0);
      ctx.moveTo(0, -12); ctx.lineTo(0, 12);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 필살기 공 뒤쪽 특수효과: 낙뢰 기둥 · 분기 번개 체인 · 🔥 3단 물결 화염 꼬리 · ❄️ 눈보라 · 🦅 날개
  drawBallSpecial(ctx, ball) {
    const strokePolyline = (pts) => {
      if (!pts || pts.length < 2) return;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    };

    // 1. 하늘 낙뢰 기둥 (번개 슛 발사 임팩트)
    if (this.skyStrikes.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const st of this.skyStrikes) {
        const a = Math.max(0, st.life / st.maxLife);
        ctx.globalAlpha = a;
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 18 * a;
        strokePolyline(st.pts);
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 8 * a;
        strokePolyline(st.pts);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3.5;
        strokePolyline(st.pts);
      }
      ctx.restore();
    }

    // 2. 다중 분기 번개 체인
    if (this.bolts.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const b of this.bolts) {
        const a = Math.max(0, b.life / b.maxLife);
        ctx.globalAlpha = a;
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 10 * a;
        strokePolyline(b.mainPts);
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 4.5 * a;
        strokePolyline(b.mainPts);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        strokePolyline(b.mainPts);

        for (const br of b.branches) {
          ctx.strokeStyle = '#7dd3fc';
          ctx.lineWidth = 4 * a;
          strokePolyline(br);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.6;
          strokePolyline(br);
        }
      }
      ctx.restore();
    }

    const sp = ball.special;
    if (!sp) return;
    const bx = ball.x;
    const by = ball.y - ball.z;
    const R = ball.radius;

    if (sp.type === 'fire') {
      const ang = Math.atan2(ball.vy, ball.vx);
      const t = sp.timer * 26;

      // Layer 1 (색상 레이어): 3중 물결 타오르는 화염 꼬리 (짙은 빨강 -> 주황 -> 백열 노랑)
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(ang);

      const drawFlameTongue = (len, width, color, phaseOff) => {
        const w1 = Math.sin(t + phaseOff) * width * 0.28;
        const w2 = Math.cos(t * 1.2 + phaseOff) * width * 0.25;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(R * 1.15, 0);
        ctx.quadraticCurveTo(-len * 0.32, -width + w1, -len, w2);
        ctx.quadraticCurveTo(-len * 0.32, width + w1, R * 1.15, 0);
        ctx.closePath();
        ctx.fill();
      };

      drawFlameTongue(138, 34, 'rgba(220, 38, 38, 0.85)', 0);
      drawFlameTongue(104, 24, 'rgba(249, 115, 22, 0.92)', 1.7);
      drawFlameTongue(68, 14, 'rgba(254, 240, 138, 0.96)', 3.1);

      // Layer 2 (발광 레이어): 진행 방향 열기 충격파 링 3단 + 백열 코어
      ctx.globalCompositeOperation = 'lighter';
      const grad = ctx.createRadialGradient(0, 0, R * 0.3, 0, 0, R * 3.1);
      grad.addColorStop(0, 'rgba(254, 249, 195, 0.95)');
      grad.addColorStop(0.45, 'rgba(249, 115, 22, 0.72)');
      grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, R * 3.1, 0, Math.PI * 2);
      ctx.fill();

      for (let i = 0; i < 3; i++) {
        const shift = ((sp.timer * 340 + i * 38) % 114);
        const a = Math.max(0, 1 - shift / 114);
        ctx.strokeStyle = i === 0 ? 'rgba(254, 240, 138, ' + (0.78 * a) + ')' : 'rgba(251, 146, 60, ' + (0.68 * a) + ')';
        ctx.lineWidth = 3.2 * a;
        ctx.beginPath();
        ctx.ellipse(-14 - shift, 0, 7 + shift * 0.08, 17 + shift * 0.16, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    if (sp.type === 'blizzard') {
      const ang = Math.atan2(ball.vy, ball.vx);
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(ang);
      const cone = ctx.createLinearGradient(12, 0, -135, 0);
      cone.addColorStop(0, 'rgba(224, 242, 254, 0.75)');
      cone.addColorStop(0.5, 'rgba(56, 189, 248, 0.45)');
      cone.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(-135, -42);
      ctx.lineTo(-135, 42);
      ctx.closePath();
      ctx.fill();
      for (let strand = 0; strand < 2; strand++) {
        ctx.strokeStyle = strand === 0 ? 'rgba(255, 255, 255, 0.9)' : 'rgba(125, 211, 252, 0.85)';
        ctx.lineWidth = strand === 0 ? 3.5 : 2.5;
        ctx.beginPath();
        for (let step = 0; step <= 14; step++) {
          const t = step / 14;
          const lx = 8 - t * 125;
          const amp = 8 + t * 34;
          const ly = Math.sin(t * 9 - sp.timer * 26 + strand * Math.PI) * amp;
          if (step === 0) ctx.moveTo(lx, ly);
          else ctx.lineTo(lx, ly);
        }
        ctx.stroke();
      }
      ctx.restore();
    } else if (sp.type === 'lightning') {
      // 공 중심 고압 전기 코어 글로우
      const grad = ctx.createRadialGradient(bx, by, R * 0.3, bx, by, R * 2.8);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
      grad.addColorStop(0.45, 'rgba(250, 204, 21, 0.65)');
      grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(bx, by, R * 2.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (sp.type === 'eagle') {
      const wingSpan = sp.phase === 'apex' ? 76 : sp.phase === 'dive' ? 62 : 48;
      const flap = Math.sin(sp.timer * 28) * 14;
      const ang = sp.phase === 'dive' ? Math.atan2(ball.vy - ball.vz, ball.vx) : 0;

      ctx.save();
      ctx.translate(bx, by);
      if (sp.phase === 'dive') {
        ctx.rotate(ang);
        const cone = ctx.createLinearGradient(18, 0, -150, 0);
        cone.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
        cone.addColorStop(0.45, 'rgba(168, 85, 247, 0.65)');
        cone.addColorStop(1, 'rgba(168, 85, 247, 0)');
        ctx.fillStyle = cone;
        ctx.beginPath();
        ctx.moveTo(22, 0);
        ctx.lineTo(-150, -48);
        ctx.lineTo(-150, 48);
        ctx.closePath();
        ctx.fill();
      }

      for (const side of [-1, 1]) {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.65)';
        ctx.strokeStyle = '#fef9c3';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(side * wingSpan * 0.55, -28 + flap, side * wingSpan, -14 + flap);
        ctx.lineTo(side * wingSpan * 0.78, 4 + flap * 0.6);
        ctx.lineTo(side * wingSpan * 0.88, 12 + flap * 0.4);
        ctx.lineTo(side * wingSpan * 0.52, 16);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // 공 위쪽 최상단 오버레이: ⚡ 고압 전기 케이지 · ❄️ 6각 결정 · 🦅 황금 별빛
  drawBallOverlay(ctx, ball) {
    const sp = ball.special;
    if (!sp) return;
    const bx = ball.x;
    const by = ball.y - ball.z;
    const R = ball.radius;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    if (sp.type === 'blizzard') {
      ctx.translate(bx, by);
      ctx.rotate(sp.timer * 9);
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.95)';
      ctx.lineWidth = 2.4;
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * -R * 1.9, Math.sin(a) * -R * 1.9);
        ctx.lineTo(Math.cos(a) * R * 1.9, Math.sin(a) * R * 1.9);
        ctx.stroke();
      }
    } else if (sp.type === 'lightning') {
      // 공을 감싸며 불규칙하게 튀는 고압 전기 케이지 3가닥
      for (let k = 0; k < 3; k++) {
        const baseA = Math.random() * Math.PI * 2;
        ctx.strokeStyle = k === 0 ? '#ffffff' : k === 1 ? '#fde047' : '#38bdf8';
        ctx.lineWidth = k === 0 ? 2 : 2.8;
        ctx.beginPath();
        for (let i = 0; i <= 5; i++) {
          const a = baseA + (i * Math.PI * 1.35) / 5;
          const rad = R * (1.25 + Math.random() * 1.1);
          const px = bx + Math.cos(a) * rad;
          const py = by + Math.sin(a) * rad;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    } else if (sp.type === 'eagle') {
      const s = R * (sp.phase === 'apex' ? 2.6 : 1.9);
      ctx.fillStyle = 'rgba(254, 240, 138, 0.92)';
      ctx.beginPath();
      ctx.ellipse(bx, by, s, 3.5, 0, 0, Math.PI * 2);
      ctx.ellipse(bx, by, 3.5, s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawCutin(ctx, camera, assets) {
    // 낙뢰 발사 순간 짧은 백색 섬광 플래시
    if (this.screenFlash > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(224, 242, 254, ' + Math.min(0.42, this.screenFlash * 3.0) + ')';
      ctx.fillRect(0, 0, camera.viewWidth, camera.viewHeight);
      ctx.restore();
    }

    if (!this.cutin) return;
    const c = this.cutin;
    const vw = camera.viewWidth;
    const vh = camera.viewHeight;
    const elapsed = c.maxTimer - c.timer;
    const enter = Math.min(1, elapsed / 0.14);
    const exit = Math.min(1, c.timer / 0.2);
    const alpha = Math.min(enter, exit);
    const bandH = 148 * enter;
    const cy = vh * 0.36;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fillRect(0, cy - bandH / 2, vw, bandH);
    ctx.fillStyle = c.color;
    ctx.fillRect(0, cy - bandH / 2, vw, 6);
    ctx.fillRect(0, cy + bandH / 2 - 6, vw, 6);

    ctx.strokeStyle = c.color;
    ctx.globalAlpha = alpha * 0.35;
    ctx.lineWidth = 4;
    for (let i = 0; i < 12; i++) {
      const sx = ((i * 150 + elapsed * 1400) % (vw + 240)) - 120;
      ctx.beginPath();
      ctx.moveTo(sx, cy - bandH / 2 + 10);
      ctx.lineTo(sx - 90, cy + bandH / 2 - 10);
      ctx.stroke();
    }

    ctx.globalAlpha = alpha;
    const sheet = assets.getSpriteSheet(c.breedId, 'field');
    if (sheet) {
      const cellW = sheet.canvas.width / sheet.cols;
      const cellH = sheet.canvas.height / sheet.rows;
      const px = c.team === 'blue' ? vw * 0.26 : vw * 0.74;
      ctx.save();
      ctx.translate(px, cy + 56);
      ctx.scale(c.team === 'blue' ? 1 : -1, 1);
      ctx.drawImage(sheet.canvas, 2 * cellW, 3 * cellH, cellW, cellH, -76, -124, 152, 152);
      ctx.restore();
    }

    ctx.textAlign = 'center';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillStyle = c.accent;
    ctx.fillText(c.sub, vw / 2, cy - 26);

    ctx.font = 'italic 900 58px sans-serif';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 10;
    ctx.strokeText(c.name, vw / 2, cy + 34);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(c.name, vw / 2, cy + 34);
    ctx.restore();
  }
}
