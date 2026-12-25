import { CONFIG } from './config.js';
import { assets } from './core/assets.js';
import { InputManager } from './core/input.js';
import { Camera } from './core/camera.js';
import { updateBallPhysics } from './core/physics.js';
import { Ball } from './entities/ball.js';
import { Dog } from './entities/dog.js';
import { AIController } from './entities/ai.js';
import { MatchManager } from './systems/match.js';
import { Renderer } from './render/renderer.js';
import { HUD } from './render/hud.js';
import { VFXManager } from './render/vfx.js';
import { SpecialSystem } from './systems/special.js';
import { sfx } from './core/audio.js';
import { online } from './net/online.js';
import { OnlineUI } from './ui/onlineUI.js';
import { PvpEngine } from './net/pvpEngine.js';
import { MenuUI } from './ui/menu.js';


var pvp = null;
const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

const input = new InputManager();
const camera = new Camera();
const ball = new Ball();
const ai = new AIController();
const match = new MatchManager();
const renderer = new Renderer();
const hud = new HUD();
const vfx = new VFXManager();
const special = new SpecialSystem();
let prevPhase = 'MENU';
let prevCountStep = 0;

const soundBtn = document.getElementById('btn-sound-toggle');
function syncSoundBtn() {
  if (!soundBtn) return;
  soundBtn.textContent = sfx.muted ? '🔇 음소거 [M]' : '🔊 소리 ON [M]';
  soundBtn.classList.toggle('muted', sfx.muted);
}
if (soundBtn) {
  syncSoundBtn();
  soundBtn.addEventListener('click', () => {
    sfx.toggleMute();
    syncSoundBtn();
    soundBtn.blur();
  });
}
const uiLayer = document.getElementById('ui-layer');
if (uiLayer) {
  uiLayer.addEventListener('click', (e) => {
    if (e.target.closest('button')) sfx.playClick();
  });
}

const dogs = [];
const popups = [];

const charge = {
  active: false,
  key: null,
  time: 0,
  maxTime: 0.45,
  autoFireTime: 0.58,
};

const state = {
  dogs,
  getDogs: () => dogs,
  ball,
  camera,
  popups,
  match,
  vfx,
  special,
  charge,
  controlledDog: null,
  passTarget: null,
  throughSpot: null,
  lobSpot: null,
  remoteControlledDog: null,
  remoteCharge: null,
  mySide: 'blue',
  onlineMatchInfo: null,
  paused: false,
  freezeTimer: 0,
};

function spawnTeams() {
  dogs.length = 0;
  CONFIG.FORMATION_BLUE.forEach((f, idx) => dogs.push(new Dog({ id: 'blue-' + idx, team: 'blue', ...f })));
  CONFIG.FORMATION_RED.forEach((f, idx) => dogs.push(new Dog({ id: 'red-' + idx, team: 'red', ...f })));
  state.controlledDog = dogs.find((d) => d.team === 'blue' && d.role === 'FW');
}

function resetKickoff() {
  dogs.forEach((d) => d.resetPosition());
  ball.reset();
  popups.length = 0;
  vfx.clear();
  special.resetKickoff();
  cancelCharge();
  state.freezeTimer = 0;
  state.controlledDog = dogs.find((d) => d.team === 'blue' && d.role === 'FW');
  if (typeof pvp !== 'undefined' && pvp) pvp.onKickoffReset();
  camera.snapTo(ball.x, ball.y);
}

function cancelCharge() {
  charge.active = false;
  charge.key = null;
  charge.time = 0;
  state.throughSpot = null;
  state.lobSpot = null;
}

function addPopup(text, x, y, color = '#ffffff') {
  popups.push({ text, x, y: y - 46, color, life: 0.95 });
}

const menu = new MenuUI({
  onStartPractice(opts) {
    state.paused = false;
    special.resetMatch();
    match.startPractice(opts);
    spawnTeams();
    resetKickoff();
  },
  onInitTournament(playerBreed) {
    match.initTournament(playerBreed);
    menu.showBracket(match.tournament);
  },
  onStartTournamentRound() {
    state.paused = false;
    special.resetMatch();
    match.startCurrentTournamentRound();
    spawnTeams();
    resetKickoff();
  },
  onTogglePause() { togglePause(); },
  onRestartMatch() {
    state.paused = false;
    menu.hideAll();
    special.resetMatch();
    match.beginMatch();
    spawnTeams();
    resetKickoff();
  },
  onReturnTitle() {
    state.paused = false;
    match.phase = 'MENU';
    cancelCharge();
    menu.showScreen('title');
  },
});

function togglePause() {
  if (match.phase === 'MENU' || match.phase === 'FULLTIME') return;
  state.paused = !state.paused;
  menu.setPauseVisible(state.paused);
}

function findPassTarget(passer, allowGK = false) {
  const mates = dogs.filter((d) => d.team === passer.team && d !== passer && (allowGK || d.role !== 'GK'));
  let best = null;
  let bestScore = -Infinity;
  for (const m of mates) {
    const dx = m.x - passer.x;
    const dy = m.y - passer.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 40) continue;
    const dot = (dx / dist) * passer.aimX + (dy / dist) * passer.aimY;
    const score = dot * 2.2 - dist / 1200;
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best;
}

function isInCrossZone(dog) {
  if (dog.role === 'GK') return false;
  const nearSide = dog.y < CONFIG.PITCH.top + 220 || dog.y > CONFIG.PITCH.bottom - 220;
  return nearSide && CONFIG.PITCH.right - dog.x < 900;
}

function computeLobPlan(dog, ratio, isTap) {
  const { PITCH } = CONFIG;
  const lobVz = isTap ? 350 : 420 + ratio * 150;
  const flightTime = (2 * lobVz) / CONFIG.PHYSICS.gravity;
  const leadT = Math.min(0.45, flightTime * 0.42);
  const mates = dogs.filter((d) => d.team === dog.team && d !== dog && d.role !== 'GK');

  // 1) 측면 스마트 크로스존: 방향을 안 꺾어도 페널티 박스 안 동료 자동 조준
  if (isInCrossZone(dog)) {
    let best = null;
    let bestScore = -Infinity;
    for (const m of mates) {
      const distGoal = PITCH.right - m.x;
      if (distGoal > 720) continue;
      const inBoxBonus = distGoal < 470 && Math.abs(m.y - PITCH.centerY) < 220 ? 3.0 : 1.0;
      const fwBonus = m.role === 'FW' ? 0.6 : 0;
      const farPostBonus = Math.abs(m.y - dog.y) > 170 ? 0.8 : 0;
      const score = inBoxBonus + fwBonus + farPostBonus - Math.abs(m.y - PITCH.centerY) / 360;
      if (score > bestScore) {
        bestScore = score;
        best = m;
      }
    }
    const tx = best
      ? Math.max(PITCH.left + 90, Math.min(PITCH.right - 95, best.x + best.vx * leadT + 22))
      : PITCH.right - 235;
    const ty = best
      ? Math.max(PITCH.top + 70, Math.min(PITCH.bottom - 70, best.y + best.vy * leadT))
      : PITCH.centerY;
    return { x: tx, y: ty, target: best, lobVz, flightTime, isCross: true };
  }

  // 2) 일반 뜬 공 / 장거리 전환 패스: 차지량에 비례해 목표 거리 대폭 확장
  const desiredDist = isTap ? 270 : 390 + ratio * 640;
  let best = null;
  let bestScore = -Infinity;
  for (const m of mates) {
    const dx = m.x - dog.x;
    const dy = m.y - dog.y;
    const dist = Math.hypot(dx, dy);
    if (dist < (isTap ? 60 : 210)) continue;
    const dot = (dx / dist) * dog.aimX + (dy / dist) * dog.aimY;
    if (dot < 0.25) continue;
    const distMatch = 1 - Math.min(1.4, Math.abs(dist - desiredDist) / 480);
    const score = dot * 1.9 + distMatch * 2.1;
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }

  if (best && bestScore > 1.05) {
    const tx = Math.max(PITCH.left + 80, Math.min(PITCH.right - 80, best.x + best.vx * leadT + 28 * ratio));
    const ty = Math.max(PITCH.top + 60, Math.min(PITCH.bottom - 60, best.y + best.vy * leadT));
    return { x: tx, y: ty, target: best, lobVz, flightTime, isCross: false };
  }

  // 조준 방향에 딱 맞는 동료가 없으면 차지 거리만큼 자유 롱볼 발사
  const tx = Math.max(PITCH.left + 80, Math.min(PITCH.right - 80, dog.x + dog.aimX * desiredDist));
  const ty = Math.max(PITCH.top + 60, Math.min(PITCH.bottom - 60, dog.y + dog.aimY * desiredDist));
  let receiver = null;
  let minR = Infinity;
  for (const m of mates) {
    const d = Math.hypot(m.x - tx, m.y - ty);
    if (d < minR) { minR = d; receiver = m; }
  }
  return { x: tx, y: ty, target: receiver, lobVz, flightTime, isCross: false };
}

function computeThroughSpot(passer, target, ratio) {
  if (!target) return null;
  const leadDist = 115 + ratio * 130;
  const tx = Math.max(CONFIG.PITCH.left + 80, Math.min(CONFIG.PITCH.right - 80, target.x + leadDist + target.vx * 0.25));
  const ty = Math.max(CONFIG.PITCH.top + 60, Math.min(CONFIG.PITCH.bottom - 60, target.y + target.vy * 0.25));
  return { x: tx, y: ty, target };
}

function switchControlledDog(preferClosestToBall = true) {
  const candidates = dogs.filter((d) => d.team === 'blue' && d.role !== 'GK' && d !== state.controlledDog);
  if (!candidates.length) return;
  candidates.sort((a, b) => {
    const da = Math.hypot(a.x - ball.x, a.y - ball.y);
    const db = Math.hypot(b.x - ball.x, b.y - ball.y);
    return preferClosestToBall ? da - db : db - da;
  });
  state.controlledDog = candidates[0];
}

function executeChargedAction(dog, key, holdTime) {
  const stats = dog.getStats();
  const isTap = holdTime < 0.14;
  const ratio = isTap ? 0 : Math.min(1, (holdTime - 0.14) / (charge.maxTime - 0.14));

  if (key === 'KeyZ') {
    const target = findPassTarget(dog, false);
    const isThrough = !isTap && ratio >= 0.14 && target;
    let nx = dog.aimX;
    let ny = dog.aimY;
    if (isThrough) {
      const spot = computeThroughSpot(dog, target, ratio);
      const dx = spot.x - dog.x;
      const dy = spot.y - dog.y;
      const dist = Math.hypot(dx, dy) || 1;
      nx = dx / dist;
      ny = dy / dist;
      state.controlledDog = target;
    } else if (target) {
      const dx = target.x - dog.x;
      const dy = target.y - dog.y;
      const dist = Math.hypot(dx, dy) || 1;
      nx = dx / dist;
      ny = dy / dist;
      state.controlledDog = target;
    }
    const spd = CONFIG.BALL.groundPassSpeed * (isThrough ? 1.08 + ratio * 0.28 : 0.96 + ratio * 0.15) * stats.pass;
    const bx = ball.x;
    const by = ball.y;
    ball.launch(dog, nx * spd, ny * spd, 0);
    dog.triggerActionAnim('pass', 0.22);
    vfx.spawnKickImpact(bx, by, nx, ny, isThrough ? 'through' : 'pass', ratio);
    sfx.playPass(isThrough);
    addPopup(isThrough ? 'THROUGH PASS!' : 'PASS!', dog.x, dog.y, isThrough ? '#38bdf8' : '#4ade80');
    return;
  }

  if (key === 'KeyX') {
    const plan = computeLobPlan(dog, ratio, isTap);
    const k = 0.2405;
    const dragSpan = (1 - Math.exp(-k * plan.flightTime)) / k;
    let vx = (plan.x - dog.x) / dragSpan;
    let vy = (plan.y - dog.y) / dragSpan;
    const speed = Math.hypot(vx, vy);
    const maxLob = (780 + ratio * 440) * stats.pass;
    if (speed > maxLob) {
      vx = (vx / speed) * maxLob;
      vy = (vy / speed) * maxLob;
    }
    if (plan.target) state.controlledDog = plan.target;

    const spd = Math.hypot(vx, vy) || 1;
    const bx = ball.x;
    const by = ball.y;
    ball.launch(dog, vx, vy, plan.lobVz, { shotType: 'pass' });
    dog.triggerActionAnim('pass', 0.24);
    vfx.spawnKickImpact(bx, by, vx / spd, vy / spd, 'cross', Math.max(0.45, ratio));
    sfx.playCross();
    const label =
      dog.role === 'GK' ? 'LONG PASS!' :
      plan.isCross ? 'SMART CROSS!' :
      ratio >= 0.35 ? 'LONG LOB!' : 'LOB PASS!';
    addPopup(label, dog.x, dog.y, plan.isCross ? '#4ade80' : '#38bdf8');
    return;
  }

  if (key === 'KeyC') {
    const goalY = CONFIG.PITCH.goalCenterY ?? CONFIG.PITCH.centerY;
    const move = input.getMoveVector();
    const targetY = goalY + move.y * (CONFIG.GOAL.halfHeight * 0.85);
    const goalX = CONFIG.PITCH.getRightX(targetY);
    const dx = goalX - dog.x;
    const dy = targetY - dog.y;
    const dist = Math.hypot(dx, dy) || 1;
    const nx = dx / dist;
    const ny = dy / dist;

    const isPower = !isTap && ratio >= 0.72 && dog.role !== 'GK';
    const powerMult = isTap ? 0.96 : 1.0 + ratio * 0.34;
    const spd = CONFIG.BALL.shotSpeed * powerMult * stats.shot;
    const vz = dog.role === 'GK' ? 280 : CONFIG.BALL.shotVz + ratio * 65;

    const bx = ball.x;
    const by = ball.y;
    ball.launch(dog, nx * spd, ny * spd, vz, { isPowerShot: isPower, shotType: dog.role === 'GK' ? 'pass' : isPower ? 'power' : 'shot' });
    dog.triggerActionAnim('kick', 0.26);
    vfx.spawnKickImpact(bx, by, nx, ny, isPower ? 'power' : 'shot', ratio);
    sfx.playShot(isPower);

    if (dog.role !== 'GK') special.addGauge(dog.team, isPower ? 7 : 5, true);
    if (dog.role === 'GK') {
      switchControlledDog(true);
      addPopup('GOAL KICK!', dog.x, dog.y, '#fde047');
    } else if (isPower) {
      state.freezeTimer = 0.045;
      camera.triggerShake(9, 0.22);
      addPopup('POWER SHOT!!', dog.x, dog.y, '#fb923c');
    } else {
      camera.triggerShake(5, 0.14);
      addPopup('SHOOT!', dog.x, dog.y, '#fde047');
    }
  }
}

function handlePlayerActions(dt) {
  // [TEAM_LOCK_GUARD]
  if (!state.controlledDog || state.controlledDog.team !== 'blue') {
    state.controlledDog = dogs.find((d) => d.team === 'blue' && d.role === 'FW') || dogs.find((d) => d.team === 'blue');
  }
  const dog = state.controlledDog;
  if (!dog || match.phase !== 'PLAY') return;

  const isSnow = CONFIG.STADIUMS[match.stadiumId]?.snowParticles;
  if (input.wasPressed('Space') && dog.role !== 'GK') {
    if (ball.owner === dog && special.canTrigger('blue')) {
      cancelCharge();
      const goalY = CONFIG.PITCH.goalCenterY ?? CONFIG.PITCH.centerY;
      const move = input.getMoveVector();
      const aimY = goalY + move.y * (CONFIG.GOAL.halfHeight * 0.72);
      special.triggerSpecial(dog, ball, aimY, {
        onFreeze: (sec) => (state.freezeTimer = Math.max(state.freezeTimer, sec)),
        onShake: (i, d) => camera.triggerShake(i, d),
        onSpecialBurst: (x, y, t) => { vfx.spawnSpecialBurst(x, y, t); sfx.playSpecial(t); },
        onPopup: addPopup,
      });
      return;
    }
    if (dog.startDash()) {
      vfx.spawnDust(dog.x, dog.y, isSnow, 5, true);
      sfx.playDash();
      addPopup('DASH!', dog.x, dog.y, '#38bdf8');
    }
  }

  const hasBall = ball.owner === dog;
  const distToBall = Math.hypot(dog.x - ball.x, dog.y - ball.y);

  // [공격 및 GK 배급: 하이브리드 탭/홀드 차지 처리]
  if (hasBall) {
    if (!charge.active) {
      for (const k of ['KeyZ', 'KeyX', 'KeyC']) {
        if (input.wasPressed(k)) {
          charge.active = true;
          charge.key = k;
          charge.time = 0;
          break;
        }
      }
    }

    if (charge.active) {
      charge.time += dt;
      const cRatio = Math.min(1, Math.max(0, (charge.time - 0.12) / (charge.maxTime - 0.12)));
      if (charge.key === 'KeyZ' && charge.time >= 0.18) {
        state.throughSpot = computeThroughSpot(dog, findPassTarget(dog, false), cRatio);
        state.lobSpot = null;
      } else if (charge.key === 'KeyX' && charge.time >= 0.10) {
        state.lobSpot = computeLobPlan(dog, cRatio, false);
        state.throughSpot = null;
      } else {
        state.throughSpot = null;
        state.lobSpot = null;
      }

      if (input.wasReleased(charge.key) || !input.isDown(charge.key) || charge.time >= charge.autoFireTime) {
        const key = charge.key;
        const held = charge.time;
        cancelCharge();
        executeChargedAction(dog, key, held);
      }
    }
    return;
  }

  if (charge.active) cancelCharge();

  // [공중볼 C키 즉시 헤딩 / 오버헤드킥]
  const canAerialStrike =
    !ball.owner &&
    dog.role !== 'GK' &&
    distToBall < CONFIG.DOG.aerialReachDist &&
    ball.z >= CONFIG.DOG.headerMinZ &&
    ball.z <= CONFIG.DOG.aerialMaxZ &&
    dog.canAct();

  if (canAerialStrike && input.wasPressed('KeyC')) {
    const isOverhead = ball.z >= CONFIG.DOG.overheadMinZ || dog.facingX !== 1;
    const goalY = CONFIG.PITCH.goalCenterY ?? CONFIG.PITCH.centerY;
    const move = input.getMoveVector();
    const targetY = goalY + move.y * (CONFIG.GOAL.halfHeight * 0.78);
    const dx = CONFIG.PITCH.getRightX(targetY) - ball.x;
    const dy = targetY - ball.y;
    const dist = Math.hypot(dx, dy) || 1;
    const stats = dog.getStats();

    special.addGauge(dog.team, 7, true);
    vfx.spawnAerialImpact(ball.x, ball.y, ball.z, isOverhead);
    sfx.playAerial(isOverhead);
    state.freezeTimer = isOverhead ? 0.065 : 0.04;

    if (isOverhead) {
      const spd = CONFIG.BALL.overheadSpeed * stats.shot;
      ball.launch(dog, (dx / dist) * spd, (dy / dist) * spd, CONFIG.BALL.overheadVz, { isPowerShot: true, shotType: 'aerial' });
      dog.triggerActionAnim('overhead', 0.42);
      camera.triggerShake(11, 0.26);
      addPopup('OVERHEAD KICK!!', dog.x, dog.y, '#f43f5e');
    } else {
      const spd = CONFIG.BALL.headerSpeed * stats.shot;
      ball.launch(dog, (dx / dist) * spd, (dy / dist) * spd, CONFIG.BALL.headerVz, { shotType: 'aerial' });
      dog.triggerActionAnim('header', 0.32);
      camera.triggerShake(6, 0.16);
      addPopup('HEADER!', dog.x, dog.y, '#fde047');
    }
    return;
  }

  // [수비 즉시 조작]
  if (input.wasPressed('KeyZ')) {
    switchControlledDog(true);
    return;
  }
  if (input.wasPressed('KeyX') && dog.role !== 'GK') {
    const move = input.getMoveVector();
    if (dog.startSlide(move.x, move.y)) {
      vfx.spawnDust(dog.x, dog.y, isSnow, 6, true);
      sfx.playSlide();
      addPopup('SLIDE!', dog.x, dog.y, '#a78bfa');
    }
    return;
  }
  if (input.wasPressed('KeyC') && dog.role !== 'GK') {
    if (
      ball.owner &&
      ball.owner.team !== dog.team &&
      ball.owner.role !== 'GK' &&
      ball.owner.touchProtectionTimer <= 0 &&
      distToBall < 56 &&
      dog.canAct()
    ) {
      ball.owner.applyStun(0.7);
      ball.owner.stealCooldown = 1.0;
      ball.owner = dog;
      ball.lastTouchTeam = dog.team;
      dog.touchProtectionTimer = 0.58;
      dog.stealCooldown = 0.8;
      vfx.spawnTackleHit(dog.x, dog.y);
      sfx.playTackle();
      special.addGauge(dog.team, 6, true);
      addPopup('STEAL!', dog.x, dog.y, '#4ade80');
    }
  }
}

function handleBallInteractions(dt) {
  if (match.phase !== 'PLAY') return;
  const isSnow = CONFIG.STADIUMS[match.stadiumId]?.snowParticles;

  for (const dog of dogs) {
    if (dog.state === 'stun') continue;

    // 달리기·슬라이딩 발밑 먼지/눈가루 생성
    if (dog.state === 'slide' && dog.dustTimer <= 0) {
      vfx.spawnDust(dog.x, dog.y, isSnow, 2, false);
      dog.dustTimer = 0.05;
    } else if (dog.state === 'run' && Math.hypot(dog.vx, dog.vy) > 255 && dog.dustTimer <= 0) {
      vfx.spawnDust(dog.x, dog.y, isSnow, 1, false);
      dog.dustTimer = 0.2;
    }

    // 1. 슬라이딩 태클 정타 (터치 보호 무시, 단 GK 제외)
    if (dog.state === 'slide' && ball.owner && ball.owner.team !== dog.team && ball.owner.role !== 'GK') {
      const dist = Math.hypot(dog.x - ball.owner.x, dog.y - ball.owner.y);
      if (dist < dog.radius + ball.owner.radius + 9) {
        const victim = ball.owner;
        victim.applyStun();
        victim.stealCooldown = 1.1;
        ball.owner = dog;
        ball.lastTouchTeam = dog.team;
        dog.touchProtectionTimer = 0.5;
        dog.stealCooldown = 0.9;
        vfx.spawnTackleHit(victim.x, victim.y);
        sfx.playTackle();
        camera.triggerShake(6, 0.15);
        special.addGauge(dog.team, 6, true);
        addPopup('TACKLE!', dog.x, dog.y, '#c084fc');
        if (dog.team === 'blue') state.controlledDog = dog;
        continue;
      }
    }

    // 2. AI 수비수 정면 경합 공 뺏기 (접촉 즉탈 완화: 0.42초 이상 정면 밀착 필요)
    if (
      dog !== state.controlledDog &&
      dog.role !== 'GK' &&
      dog.stealCooldown <= 0 &&
      ball.owner &&
      ball.owner.team !== dog.team &&
      ball.owner.role !== 'GK' &&
      ball.owner.touchProtectionTimer <= 0
    ) {
      const carrier = ball.owner;
      const dx = dog.x - carrier.x;
      const dy = dog.y - carrier.y;
      const dist = Math.hypot(dx, dy);

      if (dist < dog.radius + carrier.radius + 4) {
        // 정면 경합인지 등 뒤 접촉인지 판별 (등 뒤에서는 경합 누적 느림)
        const dotFront = (dx / (dist || 1)) * carrier.aimX + (dy / (dist || 1)) * carrier.aimY;
        const rate = dotFront > -0.1 ? 1.0 : 0.32;
        dog.contactContestTimer += dt * rate;

        const tackleEdge = dog.getStats().tackle / Math.max(0.85, carrier.getStats().tackle);
        if (dog.contactContestTimer >= 0.54 && Math.random() < dt * 1.35 * dog.getStats().tackle * tackleEdge) {
          dog.contactContestTimer = 0;
          carrier.applyStun(0.55);
          carrier.stealCooldown = 1.05;
          ball.owner = dog;
          ball.lastTouchTeam = dog.team;
          dog.touchProtectionTimer = 0.58;
          dog.stealCooldown = 0.95;
          dog.aiDecisionTimer = 0.4;
          vfx.spawnTackleHit(carrier.x, carrier.y);
          sfx.playTackle();
          special.addGauge(dog.team, 6, true);
          addPopup('STEAL!', dog.x, dog.y, dog.team === 'blue' ? '#4ade80' : '#f87171');
          if (dog.team === 'blue') state.controlledDog = dog;
          continue;
        }
      } else {
        dog.contactContestTimer = Math.max(0, dog.contactContestTimer - dt * 1.8);
      }
    } else {
      dog.contactContestTimer = 0;
    }

    // 3. 자유 공 획득 (GK 파워 슛 튕겨내기 포함)
    if (!ball.owner) {
      if (ball.globalLockTimer > 0) continue;
      if (ball.kickerLockTimer > 0 && ball.lastKickerId === dog.id) continue;

      const dist = Math.hypot(dog.x - ball.x, dog.y - ball.y);

      // 필살기 비행 중 필드 선수(GK 제외) 포획 차단: 상대 수비수가 경로에 있으면 튕겨 스턴
      if (ball.special && dog.role !== 'GK') {
        if (dog.team !== ball.special.team && ball.z <= 48 && dist < dog.radius + ball.radius + 10) {
          dog.applyStun(0.6);
          vfx.spawnTackleHit(dog.x, dog.y);
        }
        continue;
      }

      const isDivingGK = dog.role === 'GK' && dog.state === 'dive';
      const fatigueShrink = dog.role === 'GK' && dog.gkFatigue >= 2 ? (dog.gkFatigue - 1) * 3.2 : 0;
      const eagleShrink = dog.role === 'GK' && ball.special && ball.special.type === 'eagle' ? 8 : 0;
      const finalShrink = dog.role === 'GK' && match.stadiumId === 'final' ? 3 : 0;
      const maxCatchZ = dog.role === 'GK' ? (isDivingGK ? 92 : 74) : 26;
      const catchRange =
        dog.role === 'GK'
          ? Math.max(20, dog.radius + ball.radius + (isDivingGK ? 13 : 6) - fatigueShrink - eagleShrink - finalShrink)
          : dog.radius + ball.radius + 4;

      if (dist < catchRange && ball.z <= maxCatchZ) {
        if (dog.role === 'GK') {
          const ballSpeed = Math.hypot(ball.vx, ball.vy);
          const isShot =
            ballSpeed > 360 &&
            (ball.shotType === 'shot' || ball.shotType === 'power' || ball.shotType === 'aerial' || ball.shotType === 'special');

          // 필살기 슛 특수 GK 충돌 처리 (4팀 균등 돌파율 + 번개 감전 신설 + 중복 충전 제거)
          let blockedFire = false;
          if (ball.special) {
            const spType = ball.special.type;
            if (spType === 'fire') {
              const pushDir = dog.team === 'blue' ? -1 : 1;
              dog.x += pushDir * 34;
              dog.applyStun(0.75);
              vfx.spawnSpecialBurst(ball.x, ball.y - ball.z, 'fire');
              sfx.playShot(true);
              camera.triggerShake(11, 0.25);
              if (Math.random() < 0.56) {
                ball.lastKickerId = dog.id;
                ball.kickerLockTimer = 0.4;
                ball.vx *= 0.72;
                ball.special = null;
                addPopup('🔥 불꽃 돌파!!', dog.x, dog.y, '#fb923c');
                continue;
              }
              blockedFire = true;
            } else if (spType === 'blizzard') {
              const alreadyFrozen = dog.freezeTimer > 0;
              dog.freezeTimer = 1.9;
              dog.wasFrozen = true;
              vfx.spawnIceShatter(dog.x, dog.y - 24);
              sfx.playIceShatter();
              camera.triggerShake(9, 0.2);
              if (Math.random() < (alreadyFrozen ? 0.50 : 0.38)) {
                ball.lastKickerId = dog.id;
                ball.kickerLockTimer = 0.4;
                ball.vx *= 0.7;
                ball.special = null;
                addPopup('❄️ 빙결 파쇄 돌파!!', dog.x, dog.y, '#7dd3fc');
                continue;
              }
            } else if (spType === 'lightning') {
              dog.applyStun(0.65);
              vfx.spawnShockHit(dog.x, dog.y - 16);
              sfx.playTackle();
              camera.triggerShake(9, 0.22);
              if (Math.random() < 0.52) {
                ball.lastKickerId = dog.id;
                ball.kickerLockTimer = 0.4;
                ball.vx *= 0.76;
                ball.special = null;
                addPopup('⚡ 감전 돌파!!', dog.x, dog.y, '#fde047');
                continue;
              }
            } else if (spType === 'eagle') {
              const pushDir = dog.team === 'blue' ? -1 : 1;
              dog.x += pushDir * 24;
              dog.applyStun(0.65);
              vfx.spawnEagleBurst(ball.x, ball.y - ball.z);
              sfx.playShot(true);
              camera.triggerShake(12, 0.28);
              if (Math.random() < 0.55) {
                ball.lastKickerId = dog.id;
                ball.kickerLockTimer = 0.4;
                if (ball.special) ball.special.guided = false;
                ball.vx = pushDir * 920;
                ball.vy = 0;
                ball.vz = -80;
                ball.special = null;
                addPopup('🦅 독수리 급강하 돌파!!', dog.x, dog.y, '#fde047');
                continue;
              }
            }
          }

          if (isShot) {
            dog.gkFatigue = Math.min(4, dog.gkFatigue + 1);
            dog.gkRecoverTimer = 0;

            // 3회 이상 연속 선방 피로 또는 강력한 슛: 손끝을 스치며 뚫릴 확률
            const slipChance =
              dog.gkFatigue >= 3
                ? 0.32 + (ball.isPowerShot || ball.shotType === 'aerial' ? 0.16 : 0)
                : ball.isPowerShot && dog.gkFatigue >= 2
                ? 0.14
                : 0;

            if (slipChance > 0 && Math.random() < slipChance) {
              ball.lastKickerId = dog.id;
              ball.kickerLockTimer = 0.35;
              ball.vx *= 0.56;
              ball.vy = ball.vy * 0.6 + (Math.random() - 0.5) * 140;
              ball.vz = Math.max(ball.vz, 95);
              vfx.spawnSaveEffect(ball.x, ball.y, ball.z, false);
              addPopup('손끝 스침!!', dog.x, dog.y, '#fb7185');
              continue;
            }

            // 2회 이상 연속 선방(65%+) 또는 파워/공중 슛(48%): 앞으로 튕겨내는 세컨드볼 파리
            const parryChance =
              blockedFire
                ? 0.74
                : dog.gkFatigue >= 2
                ? 0.65
                : ball.isPowerShot || ball.shotType === 'aerial' || ball.shotType === 'special'
                ? 0.52
                : 0.14;

            if (Math.random() < parryChance) {
              special.addGauge(dog.team, 5, true);
              const outDir = dog.team === 'blue' ? 1 : -1;
              ball.launch(dog, outDir * (290 + Math.random() * 140), (Math.random() - 0.5) * 300, 195, { shotType: 'pass' });
              dog.triggerActionAnim('gk_catch', 0.34);
              vfx.spawnSaveEffect(ball.x, ball.y, ball.z, true);
              sfx.playSave(true);
              camera.triggerShake(6, 0.15);
              addPopup(dog.gkFatigue >= 2 ? '지쳐서 튕김!' : 'PARRY!!', dog.x, dog.y, '#facc15');
              continue;
            }
          }
        }

        if (dog.role === 'GK') {
          special.addGauge(dog.team, 5, true);
        } else if (ball.lastTouchTeam === dog.team && ball.lastKickerId && ball.lastKickerId !== dog.id) {
          special.addGauge(dog.team, 3.5, true);
        } else if (ball.lastTouchTeam && ball.lastTouchTeam !== dog.team) {
          special.addGauge(dog.team, 6, true);
        }
        ball.owner = dog;
        ball.lastTouchTeam = dog.team;
        dog.touchProtectionTimer = 0.58;
        dog.aiDecisionTimer = 0.38;

        if (dog.role === 'GK') {
          dog.triggerActionAnim('gk_catch', 0.42);
          dog.gkHoldTimer = dog.team === 'blue' ? 3.5 : 0.9;
          vfx.spawnSaveEffect(ball.x, ball.y, ball.z, isDivingGK);
          sfx.playSave(isDivingGK);
          addPopup(isDivingGK ? 'SUPER SAVE!!' : 'SAVE!', dog.x, dog.y, '#facc15');
          if (dog.team === 'blue') state.controlledDog = dog;
        } else if (dog.team === 'blue') {
          state.controlledDog = dog;
        }
      }
    }
  }

  // 아군 GK 공 보유 시간 초과 시 자동 배급
  if (ball.owner && ball.owner.team === 'blue' && ball.owner.role === 'GK') {
    ball.owner.gkHoldTimer -= dt;
    if (ball.owner.gkHoldTimer <= 0) {
      const gk = ball.owner;
      const bx = ball.x;
      const by = ball.y;
      ball.launch(gk, 620, (Math.random() - 0.5) * 200, 230);
      vfx.spawnKickImpact(bx, by, 1, 0, 'pass', 0.5);
      sfx.playPass(false);
      switchControlledDog(true);
      addPopup('CLEAR!', gk.x, gk.y, '#fde047');
    }
  }
}

// 선수 간 겹침 방지 (공을 보유한 골키퍼는 절대 밀리지 않음)
function resolveDogSeparation() {
  for (let i = 0; i < dogs.length; i++) {
    for (let j = i + 1; j < dogs.length; j++) {
      const a = dogs[i];
      const b = dogs[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = a.radius + b.radius - 4;
      if (dist > 0 && dist < minDist) {
        const push = minDist - dist;
        const nx = dx / dist;
        const ny = dy / dist;
        const aLocked = a.role === 'GK' && ball.owner === a;
        const bLocked = b.role === 'GK' && ball.owner === b;

        if (aLocked && !bLocked) {
          b.x += nx * push;
          b.y += ny * push;
        } else if (bLocked && !aLocked) {
          a.x -= nx * push;
          a.y -= ny * push;
        } else {
          a.x -= nx * push * 0.5;
          a.y -= ny * push * 0.5;
          b.x += nx * push * 0.5;
          b.y += ny * push * 0.5;
        }
      }
    }
  }
}

function update(dt) {
  const isTypingInput = document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName);
  if (!isTypingInput && match.phase !== 'MENU' && input.wasPressed('KeyM')) {
    sfx.toggleMute();
    syncSoundBtn();
  }
  if (typeof pvp !== 'undefined' && pvp && pvp.isGuestPlaying()) {
    pvp.updateGuest(dt);
    return;
  }
  if ((input.wasPressed('Escape') || input.wasPressed('KeyP')) && !(typeof pvp !== 'undefined' && pvp && pvp.isOnlineActive())) {
    togglePause();
  }
  if (state.paused || match.phase === 'MENU') {
    camera.follow(CONFIG.PITCH.centerX, CONFIG.PITCH.centerY, 0, 0, dt);
    return;
  }

  vfx.update(dt);

  // 히트스톱 정지 프레임 처리 (강력한 타격 시 찰나 정지)
  special.updateCutin(dt);
  if (state.freezeTimer > 0) {
    state.freezeTimer -= dt;
    return;
  }

  for (let i = popups.length - 1; i >= 0; i--) {
    popups[i].y -= 28 * dt;
    popups[i].life -= dt;
    if (popups[i].life <= 0) popups.splice(i, 1);
  }

  const event = match.update(dt);
  if (match.phase === 'KICKOFF') {
    const step = match.phaseTimer > 1.2 ? 3 : match.phaseTimer > 0.7 ? 2 : match.phaseTimer > 0.25 ? 1 : 0;
    if (step !== prevCountStep) {
      prevCountStep = step;
      sfx.playCountdown(step === 0);
    }
  } else {
    prevCountStep = -1;
  }
  if (match.phase === 'GOLDEN_GOAL_INTRO' && prevPhase !== 'GOLDEN_GOAL_INTRO') {
    sfx.playGoldenGoalWhistle();
  }
  prevPhase = match.phase;

  if (event === 'RESET_KICKOFF') {
    resetKickoff();
    return;
  }
  if (event === 'FINISH_MATCH') {
    const mySide = state.mySide || 'blue';
    sfx.playFulltime(match.winner === mySide);
    if (typeof pvp !== 'undefined' && pvp && pvp.isOnlineActive()) {
      pvp.onOnlineMatchFinish(match);
    } else {
      menu.showResult(match);
    }
    return;
  }

  if (match.phase === 'GOAL') {
    updateBallPhysics(ball, dt, false);
    dogs.forEach((d) => {
      if (d.team === match.lastScorerTeam) d.updateCelebrate(dt);
    });
    camera.follow(ball.x, ball.y, 0, 0, dt);
    return;
  }

  if (match.phase !== 'PLAY') {
    camera.follow(ball.x, ball.y, 0, 0, dt);
    return;
  }

  handlePlayerActions(dt);

  if (state.controlledDog) {
    state.controlledDog.updateControlled(input, ball, dt, charge.active && charge.time >= 0.14);
  }

  if (typeof pvp !== 'undefined' && pvp && pvp.isPvpHost()) {
    pvp.updateHostRed(dt);
  }

  ai.updateAll(dogs, ball, state.controlledDog, match.difficulty, dt, {
    remoteControlledDog: state.remoteControlledDog,
    onPopup: addPopup,
    onShake: (intensity, duration) => camera.triggerShake(intensity, duration),
    onKickVfx: (x, y, nx, ny, kind, pwr) => {
      if (kind === 'shot') { special.addGauge('red', 5, true); sfx.playShot(false); }
      else if (kind === 'cross') sfx.playCross();
      else sfx.playPass(kind === 'through');
      vfx.spawnKickImpact(x, y, nx, ny, kind, pwr);
    },
    canAISpecial: () => !online.isPvpMatch() && special.canTrigger('red'),
    onAISpecial: (aiDog, aimY) => {
      special.triggerSpecial(aiDog, ball, aimY, {
        onFreeze: (sec) => (state.freezeTimer = Math.max(state.freezeTimer, sec)),
        onShake: (i, d) => camera.triggerShake(i, d),
        onSpecialBurst: (x, y, t) => { vfx.spawnSpecialBurst(x, y, t); sfx.playSpecial(t); },
        onPopup: addPopup,
      });
    },
  });

  special.update(dt, ball, dogs, vfx, match.phase, {
    onPopup: addPopup,
    onIceShatter: (x, y) => { vfx.spawnIceShatter(x, y); sfx.playIceShatter(); },
    onDecoyPoof: (x, y, z) => vfx.spawnDecoyPoof(x, y, z),
  });

  resolveDogSeparation();
  ball.updateTimers(dt);
  handleBallInteractions(dt);

  const phys = updateBallPhysics(ball, dt, true);
  if (phys.hitPost) {
    vfx.spawnPostHit(ball.x, ball.y, ball.z);
    sfx.playPost();
    camera.triggerShake(7, 0.16);
    addPopup('POST!!', ball.x, ball.y, '#fde047');
  } else if (phys.hitWall && Math.hypot(ball.vx, ball.vy) > 160) {
    vfx.spawnWallBounce(ball.x, ball.y, ball.z);
    sfx.playWall();
  }

  if (phys.scoredBy) {
    sfx.playGoal();
    const conceded = phys.scoredBy === 'blue' ? 'red' : 'blue';
    special.addGauge(conceded, 20, false);
    match.onGoalScored(phys.scoredBy);
    vfx.spawnGoalConfetti(camera.viewWidth, camera.viewHeight);
    dogs.forEach((d) => {
      if (d.role === 'GK') d.gkFatigue = 0;
      if (d.team === phys.scoredBy) d.startCelebrate();
    });
    camera.triggerShake(12, 0.35);
  }

  state.passTarget = ball.owner === state.controlledDog ? findPassTarget(state.controlledDog, false) : null;

  const leadX = Math.max(-140, Math.min(140, ball.vx * 0.22));
  const leadY = Math.max(-60, Math.min(60, ball.vy * 0.15));
  camera.follow(ball.x, ball.y, leadX, leadY, dt);
}

assets.loadAll();
spawnTeams();
resetKickoff();
menu.showScreen('title');


const onlineUI = new OnlineUI({
  onOpenLobby() {
    state.paused = false;
    match.phase = 'MENU';
    menu.hideAll();
  },
  onCloseToTitle() {
    if (pvp) pvp.stopOnlineMatch();
    online.leaveLobby();
    menu.showScreen('title');
  },
  onMatchAssigned(payload) {
    if (pvp) return pvp.startAssignedMatch(payload);
    return false;
  },
});

// [SAFE_PVP_INIT]
try {
pvp = new PvpEngine({
  state,
  match,
  dogs,
  ball,
  camera,
  vfx,
  special,
  sfx,
  input,
  menu,
  onlineUI,
  spawnTeams,
  resetKickoff,
  addPopup,
});
} catch (e) {
  console.error("[PvpEngine 초기화 오류]", e);
}

let lastTime = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  update(dt);
  (typeof pvp !== 'undefined' && pvp && pvp.isPvpHost() && pvp.afterHostStep(dt)), renderer.draw(ctx, state, dt);
  hud.draw(ctx, state);

  input.endFrame();
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
