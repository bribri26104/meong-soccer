import { CONFIG } from '../config.js';

export class AIController {
  getPrimaryChaser(team, dogs, ball, controlledDog) {
    let closest = null;
    let minD = Infinity;
    for (const d of dogs) {
      if (d.team !== team || d.role === 'GK' || d === controlledDog || d.state === 'stun') continue;
      const dist = Math.hypot(d.x - ball.x, d.y - ball.y);
      if (dist < minD) {
        minD = dist;
        closest = d;
      }
    }
    return closest;
  }

  updateAll(dogs, ball, controlledDog, difficultyId, dt, callbacks) {
    const diff = CONFIG.DIFFICULTIES[difficultyId] || CONFIG.DIFFICULTIES.normal;
    const redChaser = this.getPrimaryChaser('red', dogs, ball, controlledDog);
    const blueChaser = this.getPrimaryChaser('blue', dogs, ball, controlledDog);
    const playerDistToBall = controlledDog
      ? Math.hypot(controlledDog.x - ball.x, controlledDog.y - ball.y)
      : Infinity;

    for (const dog of dogs) {
      if (dog === controlledDog || callbacks && dog === callbacks.remoteControlledDog) continue;

      dog.updateCooldowns(dt);
      if (dog.state === 'stun' || dog.state === 'slide' || dog.state === 'dive') {
        dog.applyMovement(dt, dog.state === 'stun' ? 0.88 : 0.93);
        continue;
      }

      if (dog.role === 'GK') {
        this.updateGK(dog, dogs, ball, diff, dt, callbacks);
      } else {
        const isChaser =
          dog === redChaser ||
          (dog === blueChaser && ball.owner?.team !== 'blue' && playerDistToBall > 175);
        this.updateFieldDog(dog, dogs, ball, isChaser, diff, dt, callbacks);
      }
    }
  }

  updateGK(gk, dogs, ball, diff, dt, callbacks) {
    const { PITCH, GOAL } = CONFIG;
    const isBlue = gk.team === 'blue';
    const goalY = PITCH.goalCenterY ?? PITCH.centerY;
    const standX = isBlue ? PITCH.getLeftX(gk.y) + 46 : PITCH.getRightX(gk.y) - 46;
    const minY = goalY - GOAL.halfHeight + 14;
    const maxY = goalY + GOAL.halfHeight - 14;

    if (gk.confuseTimer > 0) {
      gk.vx *= 0.85;
      gk.vy *= 0.85;
      gk.applyMovement(dt);
      return;
    }

    // 상대 GK가 공 보유 시 안전한 동료에게 배급
    if (ball.owner === gk && !isBlue) {
      gk.gkHoldTimer -= dt;
      if (gk.gkHoldTimer <= 0) {
        const mate = this.findOpenTeammate(gk, dogs, false);
        if (mate) {
          const dx = mate.x - gk.x;
          const dy = mate.y - gk.y;
          const dist = Math.hypot(dx, dy) || 1;
          ball.launch(gk, (dx / dist) * 630, (dy / dist) * 630, 145);
          callbacks.onKickVfx(ball.x, ball.y, dx / dist, dy / dist, 'pass', 0.4);
        } else {
          ball.launch(gk, -600, (Math.random() - 0.5) * 240, 230);
          callbacks.onKickVfx(ball.x, ball.y, -1, 0, 'pass', 0.5);
        }
        gk.triggerActionAnim('pass', 0.24);
        callbacks.onPopup('CLEAR!', gk.x, gk.y, '#fde047');
      }
      return;
    }

    // 공이 하프라인을 넘어 위험이 해소되면 피로 서서히 회복
    const ballSafe = isBlue ? ball.x > PITCH.centerX + 120 : ball.x < PITCH.centerX - 120;
    if (ballSafe && gk.gkFatigue > 0) {
      gk.gkRecoverTimer += dt;
      if (gk.gkRecoverTimer >= 4.2) {
        gk.gkFatigue = Math.max(0, gk.gkFatigue - 1);
        gk.gkRecoverTimer = 0;
      }
    } else {
      gk.gkRecoverTimer = 0;
    }

    // 슛 발사 직후 인간적 반응 지연 (피로 누적 시 반응 더 느려짐)
    const reactDelay = (isBlue ? 0.12 : diff.id === 'hard' ? 0.11 : diff.id === 'normal' ? 0.14 : 0.18) + gk.gkFatigue * 0.025;
    const eagleStillHigh = ball.special && ball.special.type === 'eagle' && ball.special.phase !== 'dive';
    const incomingToGoal =
      !ball.owner &&
      !eagleStillHigh &&
      ball.shotAge >= reactDelay &&
      ((isBlue && ball.vx < -250 && ball.x < PITCH.centerX + 200) ||
        (!isBlue && ball.vx > 250 && ball.x > PITCH.centerX - 200));

    let targetY = goalY + (ball.y - goalY) * 0.45;
    const fatigueMult = Math.max(0.68, 1 - gk.gkFatigue * 0.10);
    let reactRatio = (isBlue ? 0.84 : diff.gkReact * 0.94) * fatigueMult;

    if (incomingToGoal) {
      const timeToLine = (standX - ball.x) / ball.vx;
      if (timeToLine > 0 && timeToLine < 0.95) {
        let predY = ball.y + ball.vy * timeToLine;
        if (ball.special) {
          if (ball.special.type === 'eagle') predY = ball.special.targetY;
          else if (ball.special.type === 'lightning') predY += ball.special.zigDir * 96;
        }
        targetY = Math.max(minY, Math.min(maxY, predY));
        const dy = targetY - gk.y;

        const isEagle = ball.special && ball.special.type === 'eagle';
        const isCorner = Math.abs(targetY - goalY) > GOAL.halfHeight * 0.52;
        const shotPenalty =
          (isEagle ? 0.24 : ball.shotType === 'special' ? 0.16 : 0) +
          (ball.shotType === 'power' || ball.shotType === 'aerial' ? 0.18 : 0) +
          (isCorner ? 0.14 : 0) +
          gk.gkFatigue * 0.11;
        const diveProb = Math.max(0.18, (isBlue ? 0.72 : diff.gkDiveChance * 0.9) - shotPenalty);
        const diveWindow = isEagle ? 0.22 : 0.34;

        if (timeToLine < diveWindow && Math.abs(dy) > 30 && Math.abs(dy) < 145 && Math.random() < diveProb) {
          if (gk.startDive(dy)) {
            callbacks.onPopup('DIVE!', gk.x, gk.y, '#38bdf8');
            return;
          }
        }
      }
      reactRatio = Math.min(0.98, reactRatio + 0.09);
    }

    targetY = Math.max(minY, Math.min(maxY, targetY));
    gk.moveToward(standX, targetY, reactRatio, dt, ball.x, true);
  }

  updateFieldDog(dog, dogs, ball, isChaser, diff, dt, callbacks) {
    const { PITCH } = CONFIG;
    const isRed = dog.team === 'red';
    const attackDir = dog.getTeamConfig().attackDir;
    const speedBase = isRed ? diff.aiSpeed : 0.86;
    const oppGoalX = attackDir === 1 ? PITCH.right : PITCH.left;
    const ownGoalX = attackDir === 1 ? PITCH.left : PITCH.right;

    // [신규] 어느 팀이든 GK가 공을 잡은 상태: 상대는 페널티 박스 밖으로 후퇴, 아군은 배급 받으러 전개
    if (ball.owner && ball.owner.role === 'GK') {
      const gk = ball.owner;
      if (gk.team !== dog.team) {
        const safeLineX = gk.team === 'blue' ? PITCH.left + 440 : PITCH.right - 440;
        const retreatX =
          gk.team === 'blue'
            ? Math.max(safeLineX, dog.homeX)
            : Math.min(safeLineX, dog.homeX);
        dog.moveToward(retreatX, dog.homeY, speedBase * 0.85, dt, gk.x, true);
        return;
      } else {
        // 아군 GK 배급 대기: 측면과 중앙으로 넓게 벌려 패스 길 열기
        let spreadX = gk.team === 'blue' ? PITCH.left + 460 : PITCH.right - 460;
        let spreadY = dog.homeY;
        if (dog.role === 'MF1') { spreadX = PITCH.centerX - attackDir * 140; spreadY = PITCH.top + 110; }
        if (dog.role === 'MF2') { spreadX = PITCH.centerX - attackDir * 140; spreadY = PITCH.bottom - 110; }
        if (dog.role === 'FW')  { spreadX = PITCH.centerX + attackDir * 220; spreadY = PITCH.centerY; }
        dog.moveToward(spreadX, spreadY, speedBase * 0.9, dt, gk.x, true);
        return;
      }
    }

    // 1) 이 AI가 공을 가지고 있는 경우
    if (ball.owner === dog) {
      this.handleBallCarrier(dog, dogs, ball, diff, speedBase, dt, callbacks);
      return;
    }

    // 2) 수비 압박 담당 (황소 돌진 대신 지연 수비 Jockeying + 타이밍 진입)
    if (isChaser) {
      if (!ball.owner) {
        // 주인 없는 공은 적극적으로 확보
        dog.moveToward(ball.x, ball.y, speedBase * 0.96, dt, ball.x, false);
        return;
      }

      const carrier = ball.owner;
      const distToCarrier = Math.hypot(carrier.x - dog.x, carrier.y - dog.y);

      // 지연 수비 위치: 공격수와 우리 골대 사이 각도를 막는 지점(약 75~95px 앞)
      const toOwnGoalX = ownGoalX - carrier.x;
      const toOwnGoalY = PITCH.centerY - carrier.y;
      const goalDist = Math.hypot(toOwnGoalX, toOwnGoalY) || 1;
      const inWingCrossZone =
        (carrier.y < PITCH.top + 205 || carrier.y > PITCH.bottom - 205) &&
        Math.abs(carrier.x - ownGoalX) < 840;
      const guardDist = carrier.touchProtectionTimer > 0 ? 122 : inWingCrossZone ? 104 : 88;
      const jockeyX = carrier.x + (toOwnGoalX / goalDist) * guardDist;
      const jockeyY = carrier.y + (toOwnGoalY / goalDist) * guardDist;

      if (isRed && dog.aiDecisionTimer <= 0) {
        dog.aiDecisionTimer = diff.decisionInterval * 1.22;
        const dangerousZone = Math.abs(carrier.x - ownGoalX) < 560;
        const canSlide =
          dog.slideCooldown <= 0 &&
          carrier.touchProtectionTimer <= 0 &&
          distToCarrier > 68 &&
          distToCarrier < 114;
        const tackleFactor = dog.getStats().tackle;
        const slideMult = (inWingCrossZone ? 0.35 : dangerousZone ? 0.95 : 0.55) * tackleFactor;

        if (canSlide && Math.random() < diff.slideChance * slideMult) {
          if (dog.startSlide(carrier.x - dog.x, carrier.y - dog.y)) {
            callbacks.onPopup('SLIDE!', dog.x, dog.y, '#f87171');
            return;
          }
        }
      }

      const closeIn = !inWingCrossZone && Math.abs(carrier.x - ownGoalX) < 470 && carrier.touchProtectionTimer <= 0;
      const tx = closeIn ? carrier.x + (toOwnGoalX / goalDist) * 40 : jockeyX;
      const ty = closeIn ? carrier.y + (toOwnGoalY / goalDist) * 40 : jockeyY;
      // 스피드형 팀 × 어려움 AI의 과도한 추격 방지 (드리블 속도 0.90 기준 상한 캡)
      const rawChase = speedBase * (closeIn ? 0.85 : 0.79);
      const cappedChase = Math.min(rawChase, 0.90 / dog.getStats().speed);
      dog.moveToward(tx, ty, cappedChase, dt, carrier.x, true);
      return;
    }

    // 3) 포지션별 오프더볼 전술 움직임 (스루패스·크로스 공간 창출)
    const ownTeamHasBall = ball.owner?.team === dog.team;
    const carrierOnWing =
      ownTeamHasBall &&
      (ball.y < PITCH.top + 220 || ball.y > PITCH.bottom - 220) &&
      Math.abs(oppGoalX - ball.x) < 920;
    let targetX = dog.homeX;
    let targetY = dog.homeY;

    if (dog.role === 'DF') {
      targetX = ownGoalX + (ball.x - ownGoalX) * 0.40;
      targetY = PITCH.centerY + (ball.y - PITCH.centerY) * 0.45;
    } else if (dog.role === 'FW') {
      if (carrierOnWing) {
        // 측면 크로스 대기: 페널티 스팟 정면 침투
        targetX = oppGoalX - attackDir * 245;
        targetY = PITCH.centerY + (ball.y < PITCH.centerY ? 18 : -18);
      } else if (ownTeamHasBall) {
        targetX = Math.min(PITCH.right - 160, Math.max(PITCH.left + 160, ball.x + attackDir * 310));
        if (Math.abs(oppGoalX - targetX) < 220) targetX = oppGoalX - attackDir * 220;
        targetY = PITCH.centerY + (ball.y > PITCH.centerY ? -125 : 125);
      } else {
        targetX = PITCH.centerX + (ball.x - PITCH.centerX) * 0.5 + attackDir * 120;
        targetY = PITCH.centerY + (ball.y - PITCH.centerY) * 0.35;
      }
    } else {
      const wingY = dog.role === 'MF1' ? PITCH.top + 115 : PITCH.bottom - 115;
      const isOppositeWing =
        (dog.role === 'MF2' && ball.y < PITCH.centerY) ||
        (dog.role === 'MF1' && ball.y >= PITCH.centerY);

      if (carrierOnWing && isOppositeWing) {
        // 반대편 MF: 파포스트(골문 반대쪽)로 동시 침투해 크로스 수신
        targetX = oppGoalX - attackDir * 205;
        targetY = ball.y < PITCH.centerY ? PITCH.centerY + 118 : PITCH.centerY - 118;
      } else if (ownTeamHasBall) {
        targetX = carrierOnWing ? ball.x - attackDir * 140 : ball.x + attackDir * 250;
        targetY = wingY;
      } else {
        targetX = ball.x - attackDir * 150;
        targetY = wingY + (ball.y - PITCH.centerY) * 0.2;
      }
    }

    targetX = Math.max(PITCH.left + 135, Math.min(PITCH.right - 135, targetX));
    targetY = Math.max(PITCH.top + 70, Math.min(PITCH.bottom - 70, targetY));

    dog.moveToward(targetX, targetY, speedBase * 0.86, dt, ball.x, true);
  }

  handleBallCarrier(dog, dogs, ball, diff, speedBase, dt, callbacks) {
    const { PITCH, GOAL } = CONFIG;
    const attackDir = dog.getTeamConfig().attackDir;
    const oppGoalX = attackDir === 1 ? PITCH.right : PITCH.left;
    const distToGoal = Math.abs(oppGoalX - dog.x);
    const stats = dog.getStats();

    // 측면으로 넓게 파고들거나 빈 공간으로 드리블 (황소식 직진 완화)
    const preferWing = dog.role === 'MF1' ? PITCH.top + 130 : dog.role === 'MF2' ? PITCH.bottom - 130 : PITCH.centerY;
    let targetX = distToGoal > 460 ? dog.x + attackDir * 240 : oppGoalX - attackDir * 140;
    let targetY = distToGoal > 480 ? preferWing : PITCH.centerY;

    let threat = null;
    let minThreatDist = 145;
    for (const other of dogs) {
      if (other.team === dog.team || other.state === 'stun') continue;
      const dx = other.x - dog.x;
      const dy = other.y - dog.y;
      const dist = Math.hypot(dx, dy);
      if (dx * attackDir > -20 && dist < minThreatDist) {
        minThreatDist = dist;
        threat = other;
      }
    }

    if (threat) {
      let dodgeY = dog.y <= threat.y ? -170 : 170;
      if (dog.y + dodgeY < PITCH.top + 75 || dog.y + dodgeY > PITCH.bottom - 75) dodgeY = -dodgeY;
      targetX = dog.x + attackDir * 165;
      targetY = dog.y + dodgeY;
    }

    dog.moveToward(targetX, targetY, speedBase * 0.86, dt, oppGoalX, false);

    if (dog.aiDecisionTimer > 0) return;
    dog.aiDecisionTimer = diff.decisionInterval;

    const goalY = PITCH.goalCenterY ?? PITCH.centerY;
    // 0. 게이지 100% 시 상대 AI 필살기 슛 발동
    if (dog.team === 'red' && callbacks.canAISpecial && callbacks.canAISpecial() && distToGoal < 700 && Math.abs(dog.y - goalY) < 280) {
      const aimY = goalY + (Math.random() - 0.5) * (GOAL.halfHeight * 1.25);
      callbacks.onAISpecial(dog, aimY);
      return;
    }

    // 1. 슛 각도 확보 시 코너 조준 슛
    if (distToGoal < 560 && Math.abs(dog.y - goalY) < 250) {
      const oppGK = dogs.find((d) => d.team !== dog.team && d.role === 'GK');
      const preferCorner = oppGK && oppGK.y > goalY ? -1 : 1;
      const aimY = goalY + preferCorner * (GOAL.halfHeight * 0.65) + (Math.random() - 0.5) * diff.shotSpread;
      const actualGoalX = attackDir === 1 ? PITCH.getRightX(aimY) : PITCH.getLeftX(aimY);
      const dx = actualGoalX - dog.x;
      const dy = aimY - dog.y;
      const dist = Math.hypot(dx, dy) || 1;
      const shotSpd = CONFIG.BALL.shotSpeed * 0.90 * stats.shot;

      ball.launch(dog, (dx / dist) * shotSpd, (dy / dist) * shotSpd, 165, { shotType: 'shot' });
      dog.triggerActionAnim('kick', 0.26);
      callbacks.onKickVfx(ball.x, ball.y, dx / dist, dy / dist, 'shot', 0.55);
      callbacks.onShake(5, 0.14);
      callbacks.onPopup('SHOOT!', dog.x, dog.y, '#fb7185');
      return;
    }

    // 2. 측면에서 박스 안 동료에게 공중 크로스
    const nearWing = dog.y < PITCH.top + 185 || dog.y > PITCH.bottom - 185;
    if (nearWing && distToGoal < 780) {
      const boxMate = dogs.find(
        (d) =>
          d.team === dog.team &&
          d !== dog &&
          d.role !== 'GK' &&
          Math.abs(oppGoalX - d.x) < 540 &&
          Math.abs(d.y - PITCH.centerY) < 185
      );
      if (boxMate && Math.random() < 0.62) {
        const flightTime = (2 * CONFIG.BALL.lobVz) / CONFIG.PHYSICS.gravity;
        const vx = (boxMate.x - dog.x) / flightTime;
        const vy = (boxMate.y - dog.y) / flightTime;
        const spd = Math.hypot(vx, vy) || 1;
        ball.launch(dog, vx, vy, CONFIG.BALL.lobVz);
        dog.triggerActionAnim('pass', 0.24);
        callbacks.onKickVfx(ball.x, ball.y, vx / spd, vy / spd, 'cross', 0.65);
        callbacks.onPopup('CROSS!', dog.x, dog.y, '#38bdf8');
        return;
      }
    }

    // 3. 압박 시 또는 전방 빈 동료 발견 시 패스 / 스루패스
    const openMate = this.findOpenTeammate(dog, dogs, true);
    if (openMate && (threat || Math.random() < 0.42)) {
      const useThrough = Math.random() < 0.42;
      const leadX = useThrough ? openMate.x + attackDir * 120 : openMate.x;
      const leadY = openMate.y;
      const dx = leadX - dog.x;
      const dy = leadY - dog.y;
      const dist = Math.hypot(dx, dy) || 1;
      const passSpd = CONFIG.BALL.groundPassSpeed * (useThrough ? 1.06 : 0.92) * stats.pass;
      ball.launch(dog, (dx / dist) * passSpd, (dy / dist) * passSpd, 0);
      dog.triggerActionAnim('pass', 0.22);
      callbacks.onKickVfx(ball.x, ball.y, dx / dist, dy / dist, useThrough ? 'through' : 'pass', 0.45);
      callbacks.onPopup(useThrough ? 'THROUGH!' : 'PASS!', dog.x, dog.y, '#fca5a5');
    }
  }

  findOpenTeammate(passer, dogs, preferForward = true) {
    const attackDir = passer.getTeamConfig().attackDir;
    const mates = dogs.filter((d) => d.team === passer.team && d !== passer && d.role !== 'GK' && d.state !== 'stun');
    let best = null;
    let bestScore = -Infinity;

    for (const m of mates) {
      const dx = m.x - passer.x;
      const dy = m.y - passer.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 100 || dist > 980) continue;

      const forwardGain = (dx * attackDir) / 420;
      if (preferForward && forwardGain < -0.2) continue;

      let minEnemyDist = 300;
      for (const e of dogs) {
        if (e.team === passer.team) continue;
        minEnemyDist = Math.min(minEnemyDist, Math.hypot(e.x - m.x, e.y - m.y));
      }

      const score = forwardGain * 1.5 + minEnemyDist / 160 - dist / 1450;
      if (score > bestScore) {
        bestScore = score;
        best = m;
      }
    }
    return best;
  }
}
