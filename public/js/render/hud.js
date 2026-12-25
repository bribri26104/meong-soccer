import { CONFIG } from '../config.js';

export class HUD {
  draw(ctx, state) {
    const { match, dogs, ball, controlledDog, camera, special, mySide, onlineMatchInfo } = state;
    if (match.phase === 'MENU') return;

    const vw = camera.viewWidth;
    const vh = camera.viewHeight;
    const side = mySide || 'blue';

    this.drawScoreboard(ctx, match, vw);
    if (special) this.drawFightingGauges(ctx, special, side);
    if (onlineMatchInfo) this.drawOnlineMatchBanner(ctx, onlineMatchInfo, side, vw);
    this.drawMinimap(ctx, dogs, ball, controlledDog, camera, vw, vh);
    this.drawControlGuide(ctx, ball, controlledDog, vh, special, side);
  }

  drawScoreboard(ctx, match, vw) {
    const blue = CONFIG.TEAMS.blue;
    const red = CONFIG.TEAMS.red;

    ctx.save();
    // 좌측 상단 스코어보드
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(22, 16, 360, 56, 12);
    ctx.fill();

    // 팀 색상 배지
    ctx.fillStyle = blue.color;
    ctx.beginPath();
    ctx.arc(42, 44, 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = 'bold 17px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(blue.shortName, 58, 50);

    ctx.font = 'bold 28px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fde047';
    ctx.fillText(
      `${String(match.score.blue).padStart(2, '0')} : ${String(match.score.red).padStart(2, '0')}`,
      202,
      53
    );

    ctx.font = 'bold 17px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(red.shortName, 346, 50);

    ctx.fillStyle = red.color;
    ctx.beginPath();
    ctx.arc(362, 44, 9, 0, Math.PI * 2);
    ctx.fill();

    // 중앙 상단 라운드/모드 배지
    const roundText = match.getRoundLabel();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.beginPath();
    ctx.roundRect(vw / 2 - 125, 16, 250, 36, 10);
    ctx.fill();
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(roundText, vw / 2, 39);

    // 우측 상단 타이머
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.beginPath();
    ctx.roundRect(vw - 224, 16, 202, 56, 12);
    ctx.fill();

    ctx.textAlign = 'center';
    if (match.isGoldenGoal) {
      ctx.font = 'bold 20px sans-serif';
      ctx.fillStyle = '#facc15';
      ctx.fillText('⚡ GOLDEN GOAL', vw - 123, 51);
    } else {
      const mins = Math.floor(match.timeLeft / 60);
      const secs = Math.floor(match.timeLeft % 60);
      ctx.font = 'bold 24px monospace';
      ctx.fillStyle = match.timeLeft <= 15 ? '#f87171' : '#fde047';
      ctx.fillText(`TIME ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`, vw - 123, 52);
    }
    ctx.restore();
  }

  drawFightingGauges(ctx, special, mySide = 'blue') {
    const bluePct = Math.min(100, special.gauges.blue || 0);
    const redPct = Math.min(100, special.gauges.red || 0);
    const pulse = 0.65 + Math.sin(performance.now() * 0.012) * 0.35;

    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.98)';
    ctx.beginPath();
    ctx.roundRect(22, 76, 360, 32, 8);
    ctx.fill();

    // Blue 게이지
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.roundRect(34, 86, 152, 12, 6);
    ctx.fill();
    ctx.fillStyle = bluePct >= 100 ? 'rgba(250, 204, 21, ' + pulse + ')' : '#38bdf8';
    if (bluePct > 0) {
      ctx.beginPath();
      ctx.roundRect(34, 86, (152 * bluePct) / 100, 12, 6);
      ctx.fill();
    }

    // Red 게이지
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.roundRect(218, 86, 152, 12, 6);
    ctx.fill();
    ctx.fillStyle = redPct >= 100 ? 'rgba(250, 204, 21, ' + pulse + ')' : '#f87171';
    if (redPct > 0) {
      const rw = (152 * redPct) / 100;
      ctx.beginPath();
      ctx.roundRect(218 + (152 - rw), 86, rw, 12, 6);
      ctx.fill();
    }

    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fde047';
    ctx.fillText('⚡', 202, 96);

    const myPct = mySide === 'red' ? redPct : bluePct;
    if (myPct >= 100) {
      const breedId = mySide === 'red' ? CONFIG.TEAMS.red.breedId : CONFIG.TEAMS.blue.breedId;
      const meta = special.getMeta(breedId);
      ctx.fillStyle = 'rgba(250, 204, 21, ' + (0.22 + pulse * 0.22) + ')';
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(22, 114, 255, 28, 8);
      ctx.fill();
      ctx.stroke();
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fef08a';
      ctx.fillText('[Space] ' + meta.name + ' READY!', 34, 133);
    }
    ctx.restore();
  }

  drawOnlineMatchBanner(ctx, info, mySide, vw) {
    ctx.save();
    const bw = 390;
    const bx = vw / 2 - bw / 2;
    const by = 14;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.strokeStyle = mySide === 'red' ? 'rgba(248, 113, 113, 0.7)' : 'rgba(56, 189, 248, 0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, 36, 999);
    ctx.fill();
    ctx.stroke();

    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    const bTag = info.blue.nickname + (mySide === 'blue' ? ' (나)' : '');
    const rTag = info.red.nickname + (mySide === 'red' ? ' (나)' : '');
    ctx.fillStyle = '#93c5fd';
    ctx.fillText('🔵 ' + bTag, bx + 108, by + 23);
    ctx.fillStyle = '#facc15';
    ctx.fillText('VS', bx + bw / 2, by + 23);
    ctx.fillStyle = '#fca5a5';
    ctx.fillText(rTag + ' 🔴', bx + bw - 108, by + 23);
    ctx.restore();
  }

  drawMinimap(ctx, dogs, ball, controlledDog, camera, vw, vh) {
    const { PITCH } = CONFIG;
    const mapW = 290;
    const mapH = 100;
    const mapX = (vw - mapW) / 2;
    const mapY = vh - mapH - 16;

    const toMapX = (wx, wy = PITCH.centerY) => {
      const lx = PITCH.getLeftX ? PITCH.getLeftX(wy) : PITCH.left;
      const rx = PITCH.getRightX ? PITCH.getRightX(wy) : PITCH.right;
      return mapX + Math.max(0, Math.min(1, (wx - lx) / (rx - lx))) * mapW;
    };
    const toMapY = (wy) => mapY + Math.max(0, Math.min(1, (wy - PITCH.top) / PITCH.height)) * mapH;

    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(mapX - 6, mapY - 6, mapW + 12, mapH + 12, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(46, 125, 50, 0.85)';
    ctx.fillRect(mapX, mapY, mapW, mapH);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 1;
    ctx.strokeRect(mapX, mapY, mapW, mapH);
    ctx.beginPath();
    ctx.moveTo(mapX + mapW / 2, mapY);
    ctx.lineTo(mapX + mapW / 2, mapY + mapH);
    ctx.stroke();

    const camBoxX = Math.max(mapX, toMapX(camera.x));
    const camBoxY = Math.max(mapY, toMapY(camera.y));
    const camBoxRight = Math.min(mapX + mapW, toMapX(camera.x + camera.viewWidth));
    const camBoxBottom = Math.min(mapY + mapH, toMapY(camera.y + camera.viewHeight));
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.75)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(camBoxX, camBoxY, Math.max(4, camBoxRight - camBoxX), Math.max(4, camBoxBottom - camBoxY));

    for (const d of dogs) {
      ctx.fillStyle = d === controlledDog ? '#facc15' : CONFIG.TEAMS[d.team].color;
      ctx.beginPath();
      ctx.arc(toMapX(d.x, d.y), toMapY(d.y), d === controlledDog ? 5 : 3.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(toMapX(ball.x, ball.y), toMapY(ball.y), 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  drawControlGuide(ctx, ball, controlledDog, vh, special, mySide = 'blue') {
    const hasBall = ball.owner === controlledDog;
    const isGK = hasBall && controlledDog?.role === 'GK';

    let modeTitle = '● 수비 / 공중볼 모드';
    let line1 = '[Z] 선수 변경   [X] 슬라이딩 태클   [ESC] 일시정지';
    let line2 = '[C] 헤딩·오버헤드 / 뺏기   [Space] 대시';

    if (isGK) {
      modeTitle = '🧤 골키퍼 배급 모드 (자동 킥 전 직접 패스!)';
      line1 = '[방향키] 조준   [Z] 땅볼 패스   [X] 공중 패스';
      line2 = '[C] 전방 롱 골킥';
    } else if (hasBall) {
      modeTitle = '● 공격 조작 모드';
      line1 = '[Z] 패스(길게:스루)  [X] 로빙(길게:크로스)  [ESC] 정지';
      line2 = special && special.canTrigger(mySide) ? '[C] 슛(길게:파워슛)  [Space] ★필살기 슛 발동!!★' : '[C] 슛(길게:파워슛)  [Space] 대시';
    }

    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.beginPath();
    ctx.roundRect(18, vh - 96, 435, 80, 10);
    ctx.fill();

    ctx.fillStyle = isGK ? '#fde047' : hasBall ? '#4ade80' : '#93c5fd';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(modeTitle, 32, vh - 74);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '13px sans-serif';
    ctx.fillText(line1, 32, vh - 51);
    ctx.fillText(line2, 32, vh - 29);
    ctx.restore();
  }
}