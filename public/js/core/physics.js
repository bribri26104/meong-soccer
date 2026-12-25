import { CONFIG } from '../config.js';

export function updateBallPhysics(ball, dt, allowGoalCheck = true) {
  const result = { scoredBy: null, hitPost: false, hitWall: false };
  if (ball.owner) {
    ball.syncWithOwner();
    return result;
  }

  const { PITCH, GOAL, PHYSICS } = CONFIG;
  const r = ball.radius;
  const goalY = PITCH.goalCenterY ?? PITCH.centerY;
  const goalTop = goalY - GOAL.halfHeight;
  const goalBottom = goalY + GOAL.halfHeight;
  const inGoalMouthY =
    ball.y > goalTop + GOAL.postRadius * 0.85 &&
    ball.y < goalBottom - GOAL.postRadius * 0.85;

  const absorbIntoNet = (side) => {
    ball.inGoalSide = side;
    ball.special = null;
    ball.isPowerShot = false;
    ball.vx *= 0.30;
    ball.vy *= 0.30;
    ball.vz = Math.min(ball.vz * 0.28, 85);
    const edgeX = side === 'left' ? PITCH.getLeftX(ball.y) : PITCH.getRightX(ball.y);
    ball.x = side === 'left' ? edgeX - r * 1.4 : edgeX + r * 1.4;
    ball.y = Math.max(goalTop + r + 5, Math.min(goalBottom - r - 5, ball.y));
    ball.z = Math.max(0, Math.min(GOAL.heightZ - r - 10, ball.z));
    result.scoredBy = side === 'left' ? 'red' : 'blue';
  };

  // 독수리 슛 유도 비행 중에는 중력/벽 반사를 건너뛰고 급강하 골인 판정만 수행
  if (ball.special && ball.special.type === 'eagle' && ball.special.guided) {
    ball.spin += 18 * dt;
    if (allowGoalCheck && ball.special.phase === 'dive' && inGoalMouthY && ball.z <= GOAL.heightZ - r * 0.3) {
      const lx = PITCH.getLeftX(ball.y);
      const rx = PITCH.getRightX(ball.y);
      if (ball.x < lx - r * 0.25) absorbIntoNet('left');
      else if (ball.x > rx + r * 0.25) absorbIntoNet('right');
    }
    return result;
  }

  const prevX = ball.x;

  // 1. 3축 위치 적분 (🔥 불꽃 슛 공중 저공 추진 부양)
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.z += ball.vz * dt;
  if (ball.special && ball.special.type === 'fire' && !ball.inGoalSide) {
    ball.vz -= PHYSICS.gravity * 0.25 * dt;
    if (ball.z < 28) {
      ball.z = 28;
      ball.vz = Math.max(ball.vz, 24);
    } else if (ball.z > 42) {
      ball.z = 42;
      ball.vz = Math.min(ball.vz, 0);
    }
  } else {
    ball.vz -= PHYSICS.gravity * dt;
  }
  ball.spin += Math.hypot(ball.vx, ball.vy) * dt * 0.04;

  // 2. 지면 충돌 및 바운드 / 마찰
  if (ball.z <= 0) {
    ball.z = 0;
    if (ball.vz < -75) {
      ball.vz = -ball.vz * PHYSICS.groundBounce;
    } else {
      ball.vz = 0;
      const fric = Math.pow(PHYSICS.groundFriction, dt * 60);
      ball.vx *= fric;
      ball.vy *= fric;
      if (Math.hypot(ball.vx, ball.vy) < 8) {
        ball.vx = 0;
        ball.vy = 0;
      }
    }
  } else {
    const drag = Math.pow(PHYSICS.airDrag, dt * 60);
    ball.vx *= drag;
    ball.vy *= drag;
  }

  // 3. 이미 골대 그물 안에 안착한 상태 (사다리꼴 그물 밖 이탈 원천 차단)
  if (ball.inGoalSide) {
    const netFric = Math.pow(0.86, dt * 60);
    ball.vx *= netFric;
    ball.vy *= netFric;
    ball.y = Math.max(goalTop + r + 5, Math.min(goalBottom - r - 5, ball.y));
    const edgeX = ball.inGoalSide === 'left' ? PITCH.getLeftX(ball.y) : PITCH.getRightX(ball.y);
    const minX = ball.inGoalSide === 'left' ? edgeX - GOAL.depth + r + 4 : edgeX + r * 1.15;
    const maxX = ball.inGoalSide === 'left' ? edgeX - r * 1.15 : edgeX + GOAL.depth - r - 4;
    if (ball.x < minX) { ball.x = minX; ball.vx = Math.abs(ball.vx) * 0.2; }
    if (ball.x > maxX) { ball.x = maxX; ball.vx = -Math.abs(ball.vx) * 0.2; }
    if (ball.z > GOAL.heightZ - r - 10) {
      ball.z = GOAL.heightZ - r - 10;
      ball.vz = -Math.abs(ball.vz) * 0.25;
    }
    return result;
  }

  // 4. 상하 풋살 벽 튕김
  if (ball.y - r < PITCH.top) {
    ball.y = PITCH.top + r;
    ball.vy = Math.abs(ball.vy) * PHYSICS.wallBounce;
    result.hitWall = true;
  } else if (ball.y + r > PITCH.bottom) {
    ball.y = PITCH.bottom - r;
    ball.vy = -Math.abs(ball.vy) * PHYSICS.wallBounce;
    result.hitWall = true;
  }

  // 5. 사다리꼴 골라인 위 4개 골포스트 기둥 정밀 충돌
  const posts = [
    { x: PITCH.getLeftX(goalTop), y: goalTop },
    { x: PITCH.getLeftX(goalBottom), y: goalBottom },
    { x: PITCH.getRightX(goalTop), y: goalTop },
    { x: PITCH.getRightX(goalBottom), y: goalBottom },
  ];
  for (const post of posts) {
    if (ball.z <= GOAL.heightZ + r) {
      const dx = ball.x - post.x;
      const dy = ball.y - post.y;
      const dist = Math.hypot(dx, dy);
      const minDist = r + GOAL.postRadius;
      if (dist > 0 && dist < minDist) {
        const nx = dx / dist;
        const ny = dy / dist;
        ball.x = post.x + nx * minDist;
        ball.y = post.y + ny * minDist;
        const dot = ball.vx * nx + ball.vy * ny;
        if (dot < 0) {
          ball.vx = (ball.vx - 2 * dot * nx) * PHYSICS.postBounce;
          ball.vy = (ball.vy - 2 * dot * ny) * PHYSICS.postBounce;
        }
        result.hitPost = true;
      }
    }
  }

  // 6. 기울어진 좌우 골라인 / 크로스바 / 골 판정 / 바깥 벽 튕김
  const leftLineX = PITCH.getLeftX(ball.y);
  const rightLineX = PITCH.getRightX(ball.y);
  const curInMouthY =
    ball.y > goalTop + GOAL.postRadius * 0.85 &&
    ball.y < goalBottom - GOAL.postRadius * 0.85;

  // 왼쪽 라인 검사 (Red 득점)
  if (ball.x - r < leftLineX) {
    if (curInMouthY && ball.z <= GOAL.heightZ - r * 0.4) {
      if (allowGoalCheck && ball.x < leftLineX - r * 0.35) {
        absorbIntoNet('left');
      }
    } else if (curInMouthY && Math.abs(ball.z - GOAL.heightZ) <= r + 9 && prevX >= leftLineX - 6) {
      ball.x = leftLineX + r;
      ball.vx = Math.abs(ball.vx) * PHYSICS.postBounce;
      ball.vz = Math.abs(ball.vz) * 0.5 + 120;
      result.hitPost = true;
    } else {
      ball.x = leftLineX + r;
      ball.vx = Math.abs(ball.vx) * PHYSICS.wallBounce;
      result.hitWall = true;
    }
  }

  // 오른쪽 라인 검사 (Blue 득점)
  if (ball.x + r > rightLineX) {
    if (curInMouthY && ball.z <= GOAL.heightZ - r * 0.4) {
      if (allowGoalCheck && ball.x > rightLineX + r * 0.35) {
        absorbIntoNet('right');
      }
    } else if (curInMouthY && Math.abs(ball.z - GOAL.heightZ) <= r + 9 && prevX <= rightLineX + 6) {
      ball.x = rightLineX - r;
      ball.vx = -Math.abs(ball.vx) * PHYSICS.postBounce;
      ball.vz = Math.abs(ball.vz) * 0.5 + 120;
      result.hitPost = true;
    } else {
      ball.x = rightLineX - r;
      ball.vx = -Math.abs(ball.vx) * PHYSICS.wallBounce;
      result.hitWall = true;
    }
  }

  return result;
}
