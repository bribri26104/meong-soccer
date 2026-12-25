export class VFXManager {
  constructor() {
    this.rings = [];
    this.sparks = [];
    this.puffs = [];
    this.flashes = [];
    this.confetti = [];
    this.shards = [];
  }

  clear() {
    this.rings.length = 0;
    this.sparks.length = 0;
    this.puffs.length = 0;
    this.flashes.length = 0;
    this.confetti.length = 0;
    this.shards.length = 0;
  }

  // 킥 · 패스 · 스루 · 크로스 · 파워 슛 임팩트
  spawnKickImpact(x, y, dirX, dirY, kind = 'pass', power = 0.4) {
    const angle = Math.atan2(dirY, dirX);
    const isPower = kind === 'power' || power >= 0.72;
    const color =
      kind === 'through' ? '#38bdf8' :
      kind === 'cross'   ? '#60a5fa' :
      isPower            ? '#fb923c' :
      kind === 'shot'    ? '#fde047' : '#ffffff';

    this.rings.push({
      x, y, r: 8, maxR: isPower ? 58 : kind === 'shot' ? 42 : 30,
      color, lineWidth: isPower ? 6 : 3.5, life: 0.24, maxLife: 0.24, scaleY: 0.72, additive: true,
    });

    if (kind === 'shot' || isPower || kind === 'cross') {
      this.flashes.push({
        x, y, size: isPower ? 36 : 24, color, type: 'star', angle, life: 0.16, maxLife: 0.16,
      });
    }

    const count = isPower ? 14 : kind === 'shot' ? 9 : 6;
    for (let i = 0; i < count; i++) {
      const spread = (Math.random() - 0.5) * 1.15;
      const spd = (140 + Math.random() * 240) * (0.7 + power * 0.8);
      this.sparks.push({
        x, y,
        vx: Math.cos(angle + spread) * spd,
        vy: Math.sin(angle + spread) * spd,
        len: isPower ? 18 : 11,
        color: i % 2 === 0 ? '#ffffff' : color,
        additive: true,
        life: 0.2 + Math.random() * 0.14,
        maxLife: 0.34,
        gravity: 0,
      });
    }
  }

  // 헤딩 / 오버헤드킥 공중 섬광 임팩트
  spawnAerialImpact(x, y, z, isOverhead) {
    const wy = y - z;
    const color = isOverhead ? '#f43f5e' : '#facc15';
    this.flashes.push({
      x, y: wy, size: isOverhead ? 48 : 34, color, type: 'cross', angle: 0, life: 0.24, maxLife: 0.24,
    });
    this.rings.push({
      x, y: wy, r: 10, maxR: isOverhead ? 72 : 50,
      color: '#fde047', lineWidth: 5, life: 0.28, maxLife: 0.28, scaleY: 1, additive: true,
    });
    for (let i = 0; i < (isOverhead ? 16 : 10); i++) {
      const a = (Math.PI * 2 * i) / (isOverhead ? 16 : 10) + Math.random() * 0.2;
      const spd = 160 + Math.random() * 200;
      this.sparks.push({
        x, y: wy, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd,
        len: 15, color: i % 2 === 0 ? '#ffffff' : color, additive: true,
        life: 0.28, maxLife: 0.28, gravity: 0,
      });
    }
  }

  // 달리기 / 슬라이딩 먼지 및 눈가루
  spawnDust(x, y, isSnow = false, count = 2, burst = false) {
    const color = isSnow ? 'rgba(241, 245, 249, 0.85)' : 'rgba(217, 238, 195, 0.65)';
    for (let i = 0; i < count; i++) {
      this.puffs.push({
        x: x + (Math.random() - 0.5) * 14,
        y: y + 6 + (Math.random() - 0.5) * 8,
        vx: (Math.random() - 0.5) * (burst ? 110 : 40),
        vy: -15 - Math.random() * (burst ? 65 : 25),
        r: burst ? 6 + Math.random() * 6 : 4 + Math.random() * 4,
        color,
        life: 0.28 + Math.random() * 0.16,
        maxLife: 0.44,
      });
    }
  }

  // 슬라이딩 태클 적중 스파크
  spawnTackleHit(x, y) {
    this.flashes.push({ x, y: y - 10, size: 28, color: '#c084fc', type: 'star', angle: 0.4, life: 0.18, maxLife: 0.18 });
    this.rings.push({ x, y, r: 8, maxR: 46, color: '#e9d5ff', lineWidth: 4, life: 0.22, maxLife: 0.22, scaleY: 0.6, additive: true });
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 110 + Math.random() * 140;
      this.sparks.push({ x, y: y - 10, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, len: 10, color: '#fde047', additive: true, life: 0.22, maxLife: 0.22, gravity: 180 });
    }
  }

  // 골키퍼 선방 / 튕겨내기 방패 파동
  spawnSaveEffect(x, y, z, isSuper = false) {
    const wy = y - z;
    this.rings.push({ x, y: wy, r: 10, maxR: isSuper ? 68 : 46, color: '#facc15', lineWidth: isSuper ? 6 : 4, life: 0.3, maxLife: 0.3, scaleY: 1, additive: true });
    this.flashes.push({ x, y: wy, size: isSuper ? 36 : 22, color: '#fef08a', type: 'cross', angle: 0, life: 0.2, maxLife: 0.2 });
    for (let i = 0; i < (isSuper ? 12 : 7); i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 120 + Math.random() * 160;
      this.sparks.push({ x, y: wy, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, len: 11, color: '#fde047', additive: true, life: 0.26, maxLife: 0.26, gravity: 0 });
    }
  }

  // 골대 금속 스파크
  spawnPostHit(x, y, z) {
    const wy = y - z;
    this.flashes.push({ x, y: wy, size: 28, color: '#fb923c', type: 'star', angle: 0, life: 0.16, maxLife: 0.16 });
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 150 + Math.random() * 190;
      this.sparks.push({ x, y: wy, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, len: 12, color: i % 2 === 0 ? '#ffffff' : '#fb923c', additive: true, life: 0.26, maxLife: 0.26, gravity: 260 });
    }
  }

  // 풋살 벽 탄성 바운드 링
  spawnWallBounce(x, y, z) {
    this.rings.push({ x, y: y - z, r: 6, maxR: 28, color: '#e2e8f0', lineWidth: 3, life: 0.2, maxLife: 0.2, scaleY: 0.75, additive: false });
  }

  // GOAL! 화면 양옆 꽃가루 폭죽
  spawnGoalConfetti(viewWidth, viewHeight) {
    const palette = ['#facc15', '#38bdf8', '#f43f5e', '#4ade80', '#a855f7', '#ffffff'];
    for (let i = 0; i < 72; i++) {
      const fromLeft = i % 2 === 0;
      this.confetti.push({
        x: fromLeft ? 20 : viewWidth - 20,
        y: viewHeight * (0.25 + Math.random() * 0.4),
        vx: (fromLeft ? 1 : -1) * (240 + Math.random() * 440),
        vy: -280 - Math.random() * 320,
        size: 6 + Math.random() * 6,
        color: palette[i % palette.length],
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 14,
        life: 1.9 + Math.random() * 0.6,
        maxLife: 2.5,
      });
    }
  }

  spawnSpecialBurst(x, y, type) {
    const color =
      type === 'fire' ? '#f97316' :
      type === 'blizzard' ? '#38bdf8' :
      type === 'lightning' ? '#facc15' : '#c084fc';
    this.rings.push({ x, y, r: 14, maxR: 88, color, lineWidth: 7, life: 0.34, maxLife: 0.34, scaleY: 0.8, additive: true });
    this.flashes.push({ x, y, size: 52, color, type: 'star', angle: 0, life: 0.25, maxLife: 0.25 });
    for (let i = 0; i < 18; i++) {
      const a = (Math.PI * 2 * i) / 18 + Math.random() * 0.2;
      const spd = 170 + Math.random() * 260;
      this.sparks.push({ x, y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, len: 18, color: i % 2 === 0 ? '#ffffff' : color, additive: true, life: 0.34, maxLife: 0.34, gravity: 0 });
    }
  }

  spawnIceShatter(x, y) {
    this.rings.push({ x, y, r: 10, maxR: 62, color: '#bae6fd', lineWidth: 5, life: 0.26, maxLife: 0.26, scaleY: 0.85, additive: true });
    for (let i = 0; i < 12; i++) {
      const a = (Math.PI * 2 * i) / 12 + Math.random() * 0.3;
      const spd = 110 + Math.random() * 200;
      this.shards.push({
        x: x + (Math.random() - 0.5) * 16,
        y: y + (Math.random() - 0.5) * 20,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 90,
        size: 6 + Math.random() * 6,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 14,
        kind: 'shard',
        color: i % 2 === 0 ? '#e0f2fe' : '#38bdf8',
        gravity: 420,
        life: 0.42 + Math.random() * 0.22,
        maxLife: 0.64,
      });
    }
  }

  spawnShockHit(x, y) {
    this.rings.push({ x, y, r: 10, maxR: 64, color: '#38bdf8', lineWidth: 5, life: 0.24, maxLife: 0.24, scaleY: 0.85, additive: true });
    this.flashes.push({ x, y, size: 40, color: '#fef08a', type: 'star', angle: Math.random(), life: 0.18, maxLife: 0.18 });
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 160 + Math.random() * 240;
      this.sparks.push({ x, y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, len: 16, color: i % 2 === 0 ? '#fde047' : '#38bdf8', additive: true, life: 0.24, maxLife: 0.24, gravity: 0 });
    }
  }

  spawnEagleBurst(x, y) {
    this.rings.push({ x, y, r: 16, maxR: 96, color: '#facc15', lineWidth: 7, life: 0.34, maxLife: 0.34, scaleY: 0.72, additive: true });
    this.flashes.push({ x, y, size: 58, color: '#fef08a', type: 'cross', angle: 0, life: 0.24, maxLife: 0.24 });
    for (let i = 0; i < 16; i++) {
      const a = (Math.PI * 2 * i) / 16 + Math.random() * 0.2;
      const spd = 140 + Math.random() * 230;
      this.shards.push({
        x, y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 40,
        size: 8 + Math.random() * 6,
        rot: a,
        vrot: (Math.random() - 0.5) * 12,
        kind: 'shard',
        color: i % 2 === 0 ? '#fde047' : '#c084fc',
        gravity: 160,
        life: 0.45 + Math.random() * 0.2,
        maxLife: 0.65,
      });
    }
  }

  spawnDecoyPoof(x, y, z) {
    const wy = y - z;
    this.rings.push({ x, y: wy, r: 8, maxR: 48, color: '#e879f9', lineWidth: 4, life: 0.26, maxLife: 0.26, scaleY: 1, additive: true });
    this.flashes.push({ x, y: wy, size: 28, color: '#f0abfc', type: 'cross', angle: 0, life: 0.2, maxLife: 0.2 });
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 * i) / 8 + Math.random() * 0.2;
      const spd = 65 + Math.random() * 110;
      this.puffs.push({ x, y: wy, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, r: 6 + Math.random() * 5, color: i % 2 === 0 ? 'rgba(216,180,254,0.85)' : 'rgba(168,85,247,0.75)', life: 0.34, maxLife: 0.34 });
    }
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 120 + Math.random() * 150;
      this.sparks.push({ x, y: wy, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, len: 11, color: '#f5d0fe', additive: true, life: 0.24, maxLife: 0.24, gravity: 0 });
    }
  }

  spawnSpecialTrail(x, y, z, type) {
    const wy = y - z;
    if (type === 'fire') {
      this.puffs.push({ x: x + (Math.random() - 0.5) * 16, y: wy + (Math.random() - 0.5) * 16, vx: (Math.random() - 0.5) * 75, vy: -50 - Math.random() * 65, r: 8 + Math.random() * 7, color: Math.random() < 0.45 ? '#ef4444' : Math.random() < 0.7 ? '#f97316' : '#fef08a', life: 0.28, maxLife: 0.28 });
      for (let i = 0; i < 2; i++) {
        this.sparks.push({ x: x + (Math.random() - 0.5) * 18, y: wy + (Math.random() - 0.5) * 18, vx: (Math.random() - 0.5) * 190, vy: -40 - Math.random() * 140, len: 13, color: i === 0 ? '#fef08a' : '#fb923c', additive: true, life: 0.26, maxLife: 0.26, gravity: 180 });
      }
    } else if (type === 'blizzard') {
      // 날카로운 6각 눈결정 + 발광 냉기 스파크
      this.shards.push({
        x: x + (Math.random() - 0.5) * 34,
        y: wy + (Math.random() - 0.5) * 30,
        vx: (Math.random() - 0.5) * 90,
        vy: (Math.random() - 0.5) * 80,
        size: 6 + Math.random() * 6,
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 10,
        kind: 'snowflake',
        color: Math.random() < 0.5 ? '#ffffff' : '#7dd3fc',
        gravity: 25,
        life: 0.42,
        maxLife: 0.42,
      });
      this.sparks.push({ x: x + (Math.random() - 0.5) * 20, y: wy + (Math.random() - 0.5) * 20, vx: (Math.random() - 0.5) * 130, vy: (Math.random() - 0.5) * 130, len: 14, color: '#bae6fd', additive: true, life: 0.22, maxLife: 0.22, gravity: 0 });
    } else if (type === 'lightning') {
      for (let i = 0; i < 2; i++) {
        this.sparks.push({ x: x + (Math.random() - 0.5) * 20, y: wy + (Math.random() - 0.5) * 20, vx: (Math.random() - 0.5) * 320, vy: (Math.random() - 0.5) * 320, len: 17, color: i === 0 ? '#ffffff' : Math.random() < 0.5 ? '#fde047' : '#38bdf8', additive: true, life: 0.2, maxLife: 0.2, gravity: 0 });
      }
    } else {
      // 🦅 독수리 슛 황금/보라 깃털 & 혜성 불꽃 트레일
      this.shards.push({
        x: x + (Math.random() - 0.5) * 26,
        y: wy + (Math.random() - 0.5) * 20,
        vx: (Math.random() - 0.5) * 80,
        vy: -10 + Math.random() * 55,
        size: 6 + Math.random() * 5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 10,
        kind: 'shard',
        color: Math.random() < 0.65 ? '#fde047' : '#c084fc',
        gravity: 85,
        life: 0.42,
        maxLife: 0.42,
      });
      this.sparks.push({ x: x + (Math.random() - 0.5) * 16, y: wy + (Math.random() - 0.5) * 16, vx: (Math.random() - 0.5) * 120, vy: (Math.random() - 0.5) * 120, len: 15, color: '#fef08a', additive: true, life: 0.22, maxLife: 0.22, gravity: 0 });
    }
  }

  update(dt) {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) this.rings.splice(i, 1);
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += s.gravity * dt;
      s.vx *= Math.pow(0.92, dt * 60);
      s.vy *= Math.pow(0.92, dt * 60);
      s.life -= dt;
      if (s.life <= 0) this.sparks.splice(i, 1);
    }
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.r += 14 * dt;
      p.life -= dt;
      if (p.life <= 0) this.puffs.splice(i, 1);
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      this.flashes[i].life -= dt;
      if (this.flashes[i].life <= 0) this.flashes.splice(i, 1);
    }
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const sh = this.shards[i];
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.vy += sh.gravity * dt;
      sh.rot += sh.vrot * dt;
      sh.life -= dt;
      if (sh.life <= 0) this.shards.splice(i, 1);
    }
    for (let i = this.confetti.length - 1; i >= 0; i--) {
      const c = this.confetti[i];
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vy += 520 * dt;
      c.vx *= Math.pow(0.985, dt * 60);
      c.rot += c.vrot * dt;
      c.life -= dt;
      if (c.life <= 0) this.confetti.splice(i, 1);
    }
  }

  drawWorld(ctx) {
    // 1. 일반 색상 레이어 (먼지, 비발광 링)
    ctx.save();
    for (const p of this.puffs) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife) * 0.75;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const r of this.rings) {
      if (r.additive) continue;
      const t = 1 - r.life / r.maxLife;
      const curR = r.r + (r.maxR - r.r) * t;
      ctx.globalAlpha = (1 - t) * 0.85;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.lineWidth * (1 - t * 0.6);
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, curR, curR * r.scaleY, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // 2. 발광(Additive) 레이어 (충격 링, 스파크, 임팩트 섬광)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const r of this.rings) {
      if (!r.additive) continue;
      const t = 1 - r.life / r.maxLife;
      const curR = r.r + (r.maxR - r.r) * t;
      ctx.globalAlpha = (1 - t) * 0.9;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.lineWidth * (1 - t * 0.5);
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, curR, curR * r.scaleY, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const s of this.sparks) {
      const a = Math.max(0, s.life / s.maxLife);
      const spd = Math.hypot(s.vx, s.vy) || 1;
      const nx = s.vx / spd;
      const ny = s.vy / spd;
      ctx.globalAlpha = a;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x - nx * s.len * a, s.y - ny * s.len * a);
      ctx.stroke();
    }

    for (const sh of this.shards) {
      const a = Math.max(0, sh.life / sh.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(sh.x, sh.y);
      ctx.rotate(sh.rot);
      if (sh.kind === 'snowflake') {
        ctx.strokeStyle = sh.color;
        ctx.lineWidth = 2;
        for (let k = 0; k < 3; k++) {
          const ang = (k * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(Math.cos(ang) * -sh.size, Math.sin(ang) * -sh.size);
          ctx.lineTo(Math.cos(ang) * sh.size, Math.sin(ang) * sh.size);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = sh.color;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, -sh.size);
        ctx.lineTo(sh.size * 0.65, 0);
        ctx.lineTo(0, sh.size * 0.9);
        ctx.lineTo(-sh.size * 0.55, -sh.size * 0.1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
    for (const f of this.flashes) {
      const a = Math.max(0, f.life / f.maxLife);
      const sz = f.size * (0.65 + (1 - a) * 0.55);
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.angle);
      ctx.globalAlpha = a;
      ctx.fillStyle = f.color;

      if (f.type === 'cross') {
        ctx.beginPath();
        ctx.ellipse(0, 0, sz, sz * 0.16, 0, 0, Math.PI * 2);
        ctx.ellipse(0, 0, sz * 0.16, sz, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, sz * 0.24, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        const spikes = 8;
        for (let i = 0; i < spikes * 2; i++) {
          const rad = i % 2 === 0 ? sz : sz * 0.36;
          const ang = (i * Math.PI) / spikes;
          if (i === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
          else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  drawScreen(ctx) {
    if (!this.confetti.length) return;
    ctx.save();
    for (const c of this.confetti) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, c.life / 0.5);
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.size / 2, -c.size * 0.35, c.size, c.size * 0.7);
      ctx.restore();
    }
    ctx.restore();
  }
}
