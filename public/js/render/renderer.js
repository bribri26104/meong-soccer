import { CONFIG } from '../config.js';
import { assets } from '../core/assets.js';

const ANIM_MAP = {
  idle:      { sheet: 'field',   row: 0, fps: 4,  loop: true },
  run:       { sheet: 'field',   row: 1, fps: 10, loop: true },
  pass:      { sheet: 'field',   row: 2, fps: 14, loop: false },
  kick:      { sheet: 'field',   row: 3, fps: 14, loop: false },
  slide:     { sheet: 'field',   row: 4, fps: 11, loop: false },
  stun:      { sheet: 'field',   row: 5, fps: 5,  loop: false },
  header:    { sheet: 'special', row: 0, fps: 11, loop: false },
  overhead:  { sheet: 'special', row: 1, fps: 10, loop: false },
  celebrate: { sheet: 'special', row: 2, fps: 8,  loop: true },
  gk_catch:  { sheet: 'special', row: 3, fps: 10, loop: false },
  dive:      { sheet: 'special', row: 4, fps: 11, loop: false },
};

export class Renderer {
  constructor() {
    this.snowflakes = Array.from({ length: 65 }, () => ({
      x: Math.random() * CONFIG.VIEW.width,
      y: Math.random() * CONFIG.VIEW.height,
      r: 2 + Math.random() * 3,
      vy: 38 + Math.random() * 48,
      vx: -18 + Math.random() * 36,
    }));
  }

  draw(ctx, state, dt = 1 / 60) {
    const { camera, dogs, ball, controlledDog, remoteControlledDog, remoteCharge, mySide, passTarget, throughSpot, lobSpot, charge, vfx, special, popups, match } = state;
    const stadium = CONFIG.STADIUMS[match.stadiumId] || CONFIG.STADIUMS.grass;
    const stadiumImg = assets.getStadium(match.stadiumId);
    const ballSkin = CONFIG.BALL_SKINS[match.ballSkin] || CONFIG.BALL_SKINS.classic;

    ctx.clearRect(0, 0, camera.viewWidth, camera.viewHeight);

    ctx.save();
    ctx.translate(-camera.renderX, -camera.renderY);

    if (stadiumImg) {
      ctx.drawImage(stadiumImg, 0, 0, CONFIG.WORLD.width, CONFIG.WORLD.height);
    } else {
      this.drawStadiumFallback(ctx, stadium);
    }
    if (special) special.drawGround(ctx, ball);

    if (match.phase === 'PLAY') {
      this.drawLandingRing(ctx, ball, controlledDog);
      this.drawPlayerRings(ctx, controlledDog, passTarget, throughSpot, lobSpot, charge, ball);
    if (remoteControlledDog) {
      ctx.save();
      const isOppBlue = mySide === 'red';
      ctx.strokeStyle = isOppBlue ? 'rgba(56, 189, 248, 0.9)' : 'rgba(251, 113, 133, 0.92)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.ellipse(remoteControlledDog.x, remoteControlledDog.y + 8, 28, 13, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = isOppBlue ? '#38bdf8' : '#fb7185';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(isOppBlue ? '1P' : '2P', remoteControlledDog.x, remoteControlledDog.y - 62);
      if (remoteCharge && remoteCharge.active) {
        const bw = 54;
        const bx = remoteControlledDog.x - bw / 2;
        const by = remoteControlledDog.y + 24;
        ctx.fillStyle = 'rgba(15,23,42,0.75)';
        ctx.fillRect(bx, by, bw, 7);
        ctx.fillStyle = '#fb7185';
        ctx.fillRect(bx, by, bw * Math.min(1, remoteCharge.ratio || 0), 7);
      }
      ctx.restore();
    }
    }

    const drawList = [
      ...dogs.map((d) => ({ type: 'dog', y: d.y, ref: d })),
      { type: 'ball', y: ball.y, ref: ball },
    ].sort((a, b) => a.y - b.y);

    for (const item of drawList) {
      if (item.type === 'dog') this.drawDog(ctx, item.ref, item.ref === controlledDog, ball);
      else { if (special) special.drawBallSpecial(ctx, item.ref); this.drawBall(ctx, item.ref, ballSkin); if (special) special.drawBallOverlay(ctx, item.ref); }
    }

    if (vfx) vfx.drawWorld(ctx);
    this.drawPopups(ctx, popups);

    ctx.restore();

    if (stadium.snowParticles) this.drawSnow(ctx, camera, dt);
    if (vfx) vfx.drawScreen(ctx);
    if (special) special.drawCutin(ctx, camera, assets);

    if (match.phase === 'KICKOFF') {
      this.drawKickoffBanner(ctx, camera, match.phaseTimer, match.isGoldenGoal);
    } else if (match.phase === 'GOAL') {
      this.drawGoalBanner(ctx, camera, match.lastScorerTeam, match.phaseTimer, match.isGoldenGoal);
    } else if (match.phase === 'GOLDEN_GOAL_INTRO') {
      this.drawGoldenGoalIntro(ctx, camera, match.phaseTimer);
    }
  }

  getSpriteFrame(dog, ball) {
    let key = dog.state;
    if (dog.role === 'GK') {
      if (dog.state === 'dive') key = 'dive';
      else if (dog.state === 'gk_catch' || ball.owner === dog) key = 'gk_catch';
      else if (dog.state === 'idle') key = 'gk_catch';
    }
    const anim = ANIM_MAP[key] || ANIM_MAP.idle;
    const sheet = assets.getSpriteSheet(dog.getTeamConfig().breedId, anim.sheet);
    if (!sheet) return null;

    let col = 0;
    if (dog.role === 'GK' && key === 'gk_catch' && ball.owner !== dog && dog.state === 'idle') {
      col = 0;
    } else if (dog.role === 'GK' && ball.owner === dog && dog.state !== 'gk_catch') {
      col = 3;
    } else if (anim.loop) {
      col = Math.floor(dog.animTime * anim.fps) % sheet.cols;
    } else {
      const dur = Math.max(0.18, dog.animDuration || 0.28);
      const progress = Math.min(0.99, Math.max(0, dog.animTime / dur));
      col = Math.floor(progress * sheet.cols);
    }
    return { sheet, row: anim.row, col };
  }

  drawDog(ctx, dog, isControlled, ball) {
    const teamCfg = dog.getTeamConfig();
    const drawY = dog.y - dog.z;
    const spriteInfo = this.getSpriteFrame(dog, ball);

    ctx.save();

    // 대시 스피드 잔상
    if (spriteInfo && dog.dashTrail && dog.dashTrail.length > 0) {
      const { sheet, row, col } = spriteInfo;
      const cellW = sheet.canvas.width / sheet.cols;
      const cellH = sheet.canvas.height / sheet.rows;
      const drawH = 92;
      const drawW = drawH * (cellW / cellH);
      for (const tr of dog.dashTrail) {
        ctx.save();
        ctx.globalAlpha = tr.alpha * 0.55;
        ctx.translate(tr.x, tr.y - tr.z + 12);
        ctx.scale(tr.facingX, 1);
        ctx.drawImage(sheet.canvas, col * cellW, row * cellH, cellW, cellH, -drawW / 2, -drawH, drawW, drawH);
        ctx.restore();
      }
    }

    const shadowScale = Math.max(0.62, 1 - dog.z / 130);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
    ctx.beginPath();
    ctx.ellipse(dog.x, dog.y + 8, 22 * shadowScale, 10 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = dog.team === 'blue' ? 'rgba(59, 130, 246, 0.88)' : 'rgba(239, 68, 68, 0.88)';
    ctx.lineWidth = isControlled ? 3.5 : 2.2;
    ctx.beginPath();
    ctx.ellipse(dog.x, dog.y + 6, 22, 11, 0, 0, Math.PI * 2);
    ctx.stroke();

    if (spriteInfo) {
      const { sheet, row, col } = spriteInfo;
      const cellW = sheet.canvas.width / sheet.cols;
      const cellH = sheet.canvas.height / sheet.rows;
      const drawH = 92;
      const drawW = drawH * (cellW / cellH);

      ctx.save();
      let bobY = 0;
      let runTilt = 0;
      let sx = 1;
      let sy = 1;
      if (dog.state === 'run') {
        const stride = Math.sin(dog.animTime * 15);
        bobY = -Math.abs(stride) * 5.2;
        runTilt = dog.facingX * 0.085;
        sx = 1 + (1 - Math.abs(stride)) * 0.04;
        sy = 1 - (1 - Math.abs(stride)) * 0.035;
      }
      ctx.translate(dog.x, drawY + 12 + bobY);
      ctx.rotate(runTilt);
      ctx.scale(dog.facingX * sx, sy);
      ctx.drawImage(sheet.canvas, col * cellW, row * cellH, cellW, cellH, -drawW / 2, -drawH, drawW, drawH);
      ctx.restore();
    } else {
      ctx.fillStyle = dog.role === 'GK' ? teamCfg.gkColor : teamCfg.color;
      ctx.beginPath();
      ctx.arc(dog.x, drawY - 12, dog.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    if (dog.freezeTimer > 0) {
      const fx = dog.x;
      const fy = drawY + 10;
      ctx.save();
      // 바닥 얼음 받침
      ctx.fillStyle = 'rgba(186, 230, 253, 0.55)';
      ctx.beginPath();
      ctx.ellipse(fx, fy, 30, 12, 0, 0, Math.PI * 2);
      ctx.fill();

      // 각진 다각형 얼음 수정 감옥 (중앙 + 좌우 뾰족 결정 기둥 3개)
      const grad = ctx.createLinearGradient(fx - 26, fy - 76, fx + 26, fy);
      grad.addColorStop(0, 'rgba(224, 242, 254, 0.62)');
      grad.addColorStop(0.5, 'rgba(56, 189, 248, 0.42)');
      grad.addColorStop(1, 'rgba(14, 165, 233, 0.68)');
      ctx.fillStyle = grad;
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 2.2;

      // 왼쪽 결정 기둥
      ctx.beginPath();
      ctx.moveTo(fx - 28, fy - 2);
      ctx.lineTo(fx - 31, fy - 42);
      ctx.lineTo(fx - 17, fy - 64);
      ctx.lineTo(fx - 6, fy - 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 오른쪽 결정 기둥
      ctx.beginPath();
      ctx.moveTo(fx + 28, fy - 2);
      ctx.lineTo(fx + 32, fy - 38);
      ctx.lineTo(fx + 18, fy - 62);
      ctx.lineTo(fx + 6, fy - 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 중앙 대형 수정 결정
      ctx.beginPath();
      ctx.moveTo(fx - 22, fy + 2);
      ctx.lineTo(fx - 24, fy - 56);
      ctx.lineTo(fx - 4, fy - 80);
      ctx.lineTo(fx + 18, fy - 66);
      ctx.lineTo(fx + 23, fy - 20);
      ctx.lineTo(fx + 18, fy + 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 대각선 유리 광택선
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(fx - 14, fy - 56);
      ctx.lineTo(fx + 4, fy - 38);
      ctx.moveTo(fx - 10, fy - 32);
      ctx.lineTo(fx + 12, fy - 12);
      ctx.stroke();

      // 주변을 도는 6각 작은 눈결정 2개
      for (let k = 0; k < 2; k++) {
        const ang = dog.animTime * 4.5 + k * Math.PI;
        const sx = fx + Math.cos(ang) * 34;
        const sy = fy - 46 + Math.sin(ang) * 14;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        for (let s = 0; s < 3; s++) {
          const sa = (s * Math.PI) / 3 + dog.animTime * 3;
          ctx.beginPath();
          ctx.moveTo(sx - Math.cos(sa) * 5, sy - Math.sin(sa) * 5);
          ctx.lineTo(sx + Math.cos(sa) * 5, sy + Math.sin(sa) * 5);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    if (dog.confuseTimer > 0) {
      const w = Math.sin(dog.animTime * 16) * 8;
      ctx.save();
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 4;
      ctx.strokeText('? ?', dog.x + w, drawY - 78);
      ctx.fillStyle = '#e879f9';
      ctx.fillText('? ?', dog.x + w, drawY - 78);
      ctx.restore();
    }

    ctx.textAlign = 'center';
    if (dog.state === 'stun') {
      const spin = dog.animTime * 7;
      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText('★', dog.x + Math.cos(spin) * 18, drawY - 76 + Math.sin(spin) * 5);
      ctx.fillText('★', dog.x - Math.cos(spin) * 18, drawY - 76 - Math.sin(spin) * 5);
    } else if (dog.state === 'celebrate') {
      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText('♪ 멍! ♪', dog.x, drawY - 78);
    } else if (dog.role === 'GK') {
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 3;
      ctx.font = 'bold 12px sans-serif';
      ctx.strokeText('GK', dog.x, drawY - 74);
      ctx.fillText('GK', dog.x, drawY - 74);
      if (dog.gkFatigue >= 2) {
        const dropY = Math.sin(dog.animTime * 9) * 3;
        ctx.font = '16px sans-serif';
        ctx.fillText(dog.gkFatigue >= 3 ? '💦💦' : '💦', dog.x + 24 * dog.facingX, drawY - 56 + dropY);
      }
    }

    if (isControlled) {
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(dog.x, drawY - 82);
      ctx.lineTo(dog.x - 8, drawY - 95);
      ctx.lineTo(dog.x + 8, drawY - 95);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  drawPlayerRings(ctx, controlledDog, passTarget, throughSpot, lobSpot, charge, ball) {
    if (!controlledDog) return;
    ctx.save();

    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(controlledDog.x, controlledDog.y + 6, 30, 15, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(250, 204, 21, 0.8)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(controlledDog.x, controlledDog.y + 6);
    ctx.lineTo(controlledDog.x + controlledDog.aimX * 52, controlledDog.y + 6 + controlledDog.aimY * 36);
    ctx.stroke();

    // 하이브리드 차지 중 발밑 호(Arc) 파워 게이지
    if (charge && charge.active && charge.time >= 0.14) {
      const ratio = Math.min(1, (charge.time - 0.14) / (charge.maxTime - 0.14));
      const gColor = ratio >= 0.75 ? '#f97316' : ratio >= 0.4 ? '#facc15' : '#4ade80';
      const label =
        charge.key === 'KeyZ' ? (ratio >= 0.14 ? 'THROUGH' : 'PASS') :
        charge.key === 'KeyX' ? (lobSpot && lobSpot.isCross ? 'SMART CROSS' : ratio >= 0.35 ? 'LONG LOB' : 'LOB') :
        ratio >= 0.75 ? 'POWER!' : 'SHOOT';

      ctx.strokeStyle = 'rgba(15, 23, 42, 0.75)';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(controlledDog.x, controlledDog.y + 8, 40, Math.PI * 0.18, Math.PI * 0.82);
      ctx.stroke();

      ctx.strokeStyle = gColor;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(controlledDog.x, controlledDog.y + 8, 40, Math.PI * 0.18, Math.PI * (0.18 + 0.64 * ratio));
      ctx.stroke();

      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 3;
      ctx.strokeText(label, controlledDog.x, controlledDog.y + 60);
      ctx.fillStyle = gColor;
      ctx.fillText(label, controlledDog.x, controlledDog.y + 60);
    }

    // 스루패스 예상 지점 미리보기
    if (ball.owner === controlledDog && lobSpot) {
      const midX = (controlledDog.x + lobSpot.x) * 0.5;
      const midY = (controlledDog.y + lobSpot.y) * 0.5 - 85;
      ctx.strokeStyle = lobSpot.isCross ? '#4ade80' : '#38bdf8';
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 5]);
      ctx.beginPath();
      ctx.moveTo(controlledDog.x, controlledDog.y + 4);
      ctx.quadraticCurveTo(midX, midY, lobSpot.x, lobSpot.y + 4);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(lobSpot.x, lobSpot.y + 4, 26, 13, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (lobSpot.isCross) {
        ctx.fillStyle = '#4ade80';
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('CROSS TARGET', lobSpot.x, lobSpot.y - 16);
      }
    } else if (ball.owner === controlledDog && throughSpot) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(controlledDog.x, controlledDog.y + 4);
      ctx.lineTo(throughSpot.x, throughSpot.y + 4);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(throughSpot.x, throughSpot.y + 4, 24, 12, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (ball.owner === controlledDog && passTarget) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.ellipse(passTarget.x, passTarget.y + 6, 28, 14, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawBall(ctx, ball, skin) {
    ctx.save();
    for (let i = 0; i < ball.trail.length; i++) {
      const t = ball.trail[i];
      ctx.globalAlpha = ((i + 1) / ball.trail.length) * (t.power ? 0.85 : ball.isDecoy ? 0.55 : 0.6);
      ctx.fillStyle = t.power ? '#fb923c' : ball.isDecoy ? '#c084fc' : skin.trail;
      ctx.beginPath();
      ctx.arc(t.x, t.y - t.z, ball.radius * (t.power ? 1.05 : 0.85), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 공중볼 그림자 대비 강화 (높이 Z 직관화)
    const shadowScale = Math.max(0.45, 1 - ball.z / 260);
    ctx.fillStyle = 'rgba(0, 0, 0, ' + (0.48 * shadowScale + 0.12) + ')';
    ctx.beginPath();
    ctx.ellipse(ball.x, ball.y + 5, ball.radius * 1.25 * shadowScale, ball.radius * 0.7 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();
    if (ball.z > 20) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    const sizeScale = 1 + Math.min(0.48, ball.z / 260);
    const R = ball.radius * sizeScale;
    ctx.translate(ball.x, ball.y - ball.z);

    if (ball.isPowerShot) {
      ctx.shadowColor = '#f97316';
      ctx.shadowBlur = 15;
    } else if (ball.isDecoy) {
      ctx.shadowColor = '#a855f7';
      ctx.shadowBlur = 10;
    }

    // 공 베이스 원 + 원형 클리핑으로 3D 구면 회전 패턴 구현
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.fillStyle = skin.base;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.clip();

    const period = R * 1.45;
    const ox = (((ball.rollX % period) + period) % period) - period * 0.5;
    const oy = (((ball.rollY % period) + period) % period) - period * 0.5;

    const drawPoly = (cx, cy, rad, sides, rot) => {
      ctx.beginPath();
      for (let i = 0; i < sides; i++) {
        const a = rot + (i * Math.PI * 2) / sides;
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    };

    if (skin.id === 'bone') {
      // 2번 옐로우 프로 매치볼 (노랑 바탕 + 블랙 날개 패널 + 민트/핫핑크 라인)
      ctx.strokeStyle = 'rgba(180, 83, 9, 0.45)';
      ctx.lineWidth = 1.2;
      drawPoly(ox, oy, R * 0.46, 5, -Math.PI / 2);
      ctx.stroke();

      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        const px = ox + Math.cos(a) * R * 0.96;
        const py = oy + Math.sin(a) * R * 0.96;
        ctx.fillStyle = '#18181b';
        drawPoly(px, py, R * 0.46, 5, a);
        ctx.fill();
        ctx.strokeStyle = i % 2 === 0 ? '#2dd4bf' : '#f43f5e';
        ctx.lineWidth = 2.1;
        ctx.stroke();
      }
    } else if (skin.id === 'gold') {
      // 3번 챔피언스 웨이브볼 (화이트 바탕 + 파랑/빨강/초록 곡선 패널 + 골드 라인)
      const panels = [
        { dx: -0.58, dy: -0.42, c: '#2563eb' },
        { dx: 0.62,  dy: -0.35, c: '#ef4444' },
        { dx: 0.10,  dy: 0.72,  c: '#16a34a' },
        { dx: -0.75, dy: 0.52,  c: '#ef4444' },
        { dx: 0.75,  dy: 0.45,  c: '#2563eb' },
      ];
      for (const p of panels) {
        ctx.fillStyle = p.c;
        ctx.beginPath();
        ctx.ellipse(ox + p.dx * R, oy + p.dy * R, R * 0.56, R * 0.38, p.dx, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#eab308';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    } else {
      // 1번 클래식 매치볼 (화이트 바탕 + 굵은 블랙 정오각형 + 패널 봉제선)
      ctx.fillStyle = '#111827';
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.55)';
      ctx.lineWidth = 1.1;
      drawPoly(ox, oy, R * 0.44, 5, -Math.PI / 2);
      ctx.fill();

      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        const sx = ox + Math.cos(a) * R * 0.44;
        const sy = oy + Math.sin(a) * R * 0.44;
        const ex = ox + Math.cos(a) * R * 1.05;
        const ey = oy + Math.sin(a) * R * 1.05;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        drawPoly(ex, ey, R * 0.42, 5, a + Math.PI);
        ctx.fill();
      }
    }

    // 고정 구면 입체 음영 + 상단 광택 하이라이트
    const shade = ctx.createRadialGradient(-R * 0.32, -R * 0.35, R * 0.1, 0, 0, R);
    shade.addColorStop(0, 'rgba(255, 255, 255, 0.36)');
    shade.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
    shade.addColorStop(1, 'rgba(15, 23, 42, 0.38)');
    ctx.fillStyle = shade;
    ctx.fillRect(-R, -R, R * 2, R * 2);
    ctx.restore();

    // 카툰 외곽선
    ctx.strokeStyle = ball.isPowerShot ? '#ea580c' : '#111827';
    ctx.lineWidth = ball.isPowerShot ? 2.8 : 2.1;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.stroke();


    ctx.restore();
  }

  drawStadiumFallback(ctx, stadium) {
    const { WORLD, PITCH } = CONFIG;
    ctx.fillStyle = stadium.exterior;
    ctx.fillRect(0, 0, WORLD.width, WORLD.height);
    ctx.fillStyle = stadium.stripeA;
    ctx.fillRect(PITCH.left, PITCH.top, PITCH.width, PITCH.height);
    ctx.strokeStyle = stadium.lineColor;
    ctx.lineWidth = 5;
    ctx.strokeRect(PITCH.left, PITCH.top, PITCH.width, PITCH.height);
  }

  drawSnow(ctx, camera, dt) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    for (const f of this.snowflakes) {
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      if (f.y > camera.viewHeight) { f.y = -6; f.x = Math.random() * camera.viewWidth; }
      if (f.x < 0) f.x = camera.viewWidth;
      if (f.x > camera.viewWidth) f.x = 0;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawLandingRing(ctx, ball, controlledDog) {
    const landing = ball.predictLanding();
    if (!landing || ball.z < 18 || !controlledDog) return;
    const dist = Math.hypot(controlledDog.x - ball.x, controlledDog.y - ball.y);
    const inSweetSpot = dist < CONFIG.DOG.aerialReachDist && ball.z >= CONFIG.DOG.headerMinZ && ball.z <= CONFIG.DOG.aerialMaxZ;

    ctx.save();
    ctx.strokeStyle = inSweetSpot ? '#4ade80' : '#fde047';
    ctx.lineWidth = inSweetSpot ? 4 : 2.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.ellipse(landing.x, landing.y, 26, 15, 0, 0, Math.PI * 2);
    ctx.stroke();
    if (inSweetSpot) {
      ctx.fillStyle = '#4ade80';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('[C] 공중 슛!', landing.x, landing.y + 32);
    }
    ctx.restore();
  }

  drawPopups(ctx, popups) {
    ctx.save();
    ctx.textAlign = 'center';
    for (const p of popups) {
      ctx.globalAlpha = Math.min(1, p.life / 0.35);
      ctx.font = 'bold 20px sans-serif';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 5;
      ctx.strokeText(p.text, p.x, p.y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
    }
    ctx.restore();
  }

  drawKickoffBanner(ctx, camera, timer, isGoldenGoal) {
    const label = timer > 1.2 ? '3' : timer > 0.7 ? '2' : timer > 0.25 ? '1' : 'KICK OFF!';
    ctx.save();
    ctx.translate(camera.viewWidth / 2, camera.viewHeight / 2 - 20);
    ctx.textAlign = 'center';
    if (isGoldenGoal) {
      ctx.font = 'bold 24px sans-serif';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 6;
      ctx.strokeText('⚡ 골든골 연장전 ⚡', 0, -74);
      ctx.fillStyle = '#facc15';
      ctx.fillText('⚡ 골든골 연장전 ⚡', 0, -74);
    }
    ctx.font = 'italic 900 88px sans-serif';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 12;
    ctx.strokeText(label, 0, 15);
    ctx.fillStyle = label === 'KICK OFF!' ? '#4ade80' : '#fde047';
    ctx.fillText(label, 0, 15);
    ctx.restore();
  }

  drawGoldenGoalIntro(ctx, camera, timer) {
    const pulse = 1 + Math.sin(timer * 12) * 0.04;
    ctx.save();
    ctx.translate(camera.viewWidth / 2, camera.viewHeight / 2 - 10);
    ctx.scale(pulse, pulse);
    ctx.textAlign = 'center';
    ctx.font = 'italic 900 66px sans-serif';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 12;
    ctx.strokeText('GOLDEN GOAL!', 0, 0);
    ctx.fillStyle = '#facc15';
    ctx.fillText('GOLDEN GOAL!', 0, 0);
    ctx.font = 'bold 26px sans-serif';
    ctx.lineWidth = 6;
    ctx.strokeText('동점입니다! 먼저 골을 넣는 팀이 승리합니다!', 0, 54);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('동점입니다! 먼저 골을 넣는 팀이 승리합니다!', 0, 54);
    ctx.restore();
  }

  drawGoalBanner(ctx, camera, scorerTeam, timer, isGoldenGoal) {
    const team = CONFIG.TEAMS[scorerTeam];
    const pulse = 1 + Math.sin(timer * 14) * 0.05;
    ctx.save();
    ctx.translate(camera.viewWidth / 2, camera.viewHeight / 2 - 20);
    ctx.scale(pulse, pulse);
    ctx.font = 'italic 900 102px sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 14;
    ctx.strokeText(isGoldenGoal ? 'GOLDEN GOAL!' : 'GOAL!', 0, 20);
    ctx.fillStyle = isGoldenGoal ? '#facc15' : '#38bdf8';
    ctx.fillText(isGoldenGoal ? 'GOLDEN GOAL!' : 'GOAL!', 0, 20);
    ctx.font = 'bold 28px sans-serif';
    ctx.lineWidth = 6;
    ctx.strokeText(team.name + ' 득점!', 0, 72);
    ctx.fillStyle = '#fde047';
    ctx.fillText(team.name + ' 득점!', 0, 72);
    ctx.restore();
  }
}
