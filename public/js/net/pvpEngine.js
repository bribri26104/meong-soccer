import { CONFIG } from '../config.js';
import { online } from './online.js';
import { RemoteInput } from './remoteInput.js';

const BREED_NAMES = {
  jindo: '진돗개팀',
  husky: '허스키팀',
  corgi: '웰시코기팀',
  maltese: '말티즈팀',
};

function safeNum(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

export class PvpEngine {
  constructor(deps) {
    this.deps = deps;
    this.remoteInput = new RemoteInput();
    this.charge2 = { active: false, key: null, time: 0, maxTime: 0.45, autoFireTime: 0.58 };
    this.syncTimer = 0;
    this.inputSendTimer = 0;
    this.lastSentMoveKey = '';
    this.lastSyncedPhase = '';
    this.localInputGrace = 0;
    this.localChargeGrace = 0;
    this.currentMatchId = null;
    this.mySide = 'blue';
    this.guestTargets = new Map();
    this.guestBallTarget = null;
    this.guestKeysDown = {
      ArrowUp: false, ArrowDown: false, ArrowLeft: false, ArrowRight: false,
      KeyZ: false, KeyX: false, KeyC: false, Space: false,
    };
    this.resultReported = false;
    this.resultShown = false;
    this.hooksAttached = false;

    this.mountResultOverlay();
    this.bindGuestKeyCapture();
    this.bindNetworkListeners();
  }

  getDogs() {
    return typeof this.deps.getDogs === 'function' ? this.deps.getDogs() : this.deps.dogs;
  }

  isOnlineActive() {
    return Boolean(online.activeMatch && this.deps.match && this.deps.match.isOnline);
  }

  isPvpHost() {
    return Boolean(this.isOnlineActive() && online.isPvpMatch() && online.isHost());
  }

  isGuestPlaying() {
    return Boolean(this.isOnlineActive() && online.isPvpMatch() && online.isGuest());
  }

  mountResultOverlay() {
    let modal = document.getElementById('online-result-modal');
    if (modal) modal.remove();
    modal = document.createElement('div');
    modal.id = 'online-result-modal';
    modal.className = 'online-result-modal hidden';
    modal.innerHTML =
      '<div class="online-result-card">' +
        '<div id="orm-badge" class="orm-badge">MATCH RESULT</div>' +
        '<h2 id="orm-title">경기 종료!</h2>' +
        '<div id="orm-scoreline" class="orm-scoreline"></div>' +
        '<p id="orm-sub" class="orm-sub"></p>' +
        '<button id="btn-orm-lobby" class="online-btn primary orm-btn" type="button">🏠 온라인 대기실로 돌아가기</button>' +
      '</div>';
    document.body.appendChild(modal);
    this.resultModal = modal;

    modal.querySelector('#btn-orm-lobby').addEventListener('click', () => {
      this.returnToLobbyClean();
    });

    let exitBtn = document.getElementById('btn-online-exit-match');
    if (exitBtn) exitBtn.remove();
    exitBtn = document.createElement('button');
    exitBtn.id = 'btn-online-exit-match';
    exitBtn.className = 'online-exit-btn hidden';
    exitBtn.type = 'button';
    exitBtn.textContent = '🚪 대기실로';
    exitBtn.addEventListener('click', () => {
      this.returnToLobbyClean();
    });
    document.body.appendChild(exitBtn);
    this.exitBtn = exitBtn;

    // 실시간 네트워크 연결 방식(P2P 직결 / 서버 중계) & 핑 배지
    let netBadge = document.getElementById('online-net-badge');
    if (netBadge) netBadge.remove();
    netBadge = document.createElement('div');
    netBadge.id = 'online-net-badge';
    netBadge.style.cssText =
      'position:fixed;right:18px;bottom:106px;z-index:50;padding:5px 11px;border-radius:999px;' +
      'font-size:12px;font-weight:800;font-family:inherit;pointer-events:none;' +
      'background:rgba(15,23,42,0.88);border:1.5px solid rgba(56,189,248,0.6);color:#bae6fd;display:none;';
    document.body.appendChild(netBadge);
    this.netBadge = netBadge;
  }

  updateNetBadge(info) {
    if (!this.netBadge) return;
    if (!this.isOnlineActive() || !online.isPvpMatch()) {
      this.netBadge.style.display = 'none';
      return;
    }
    this.netBadge.style.display = 'block';
    const msText = typeof info.rttMs === 'number' ? ' ' + info.rttMs + 'ms' : '';
    if (info.mode === 'p2p') {
      this.netBadge.textContent = '⚡ P2P 직결' + msText;
      this.netBadge.style.borderColor = 'rgba(74,222,128,0.8)';
      this.netBadge.style.color = '#86efac';
    } else if (info.mode === 'connecting') {
      this.netBadge.textContent = '🔄 P2P 직결 시도 중...' + msText;
      this.netBadge.style.borderColor = 'rgba(56,189,248,0.75)';
      this.netBadge.style.color = '#bae6fd';
    } else {
      this.netBadge.textContent = '🌐 서버 중계' + msText;
      this.netBadge.style.borderColor = 'rgba(251,191,36,0.75)';
      this.netBadge.style.color = '#fde68a';
    }
  }

  bindGuestKeyCapture() {
    const tracked = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyZ', 'KeyX', 'KeyC', 'Space']);
    const actionKeys = new Set(['KeyZ', 'KeyX', 'KeyC', 'Space']);

    const computeMove = () => {
      let mx = 0;
      let my = 0;
      if (this.guestKeysDown.ArrowLeft) mx -= 1;
      if (this.guestKeysDown.ArrowRight) mx += 1;
      if (this.guestKeysDown.ArrowUp) my -= 1;
      if (this.guestKeysDown.ArrowDown) my += 1;
      return { mx, my };
    };

    window.addEventListener('keydown', (e) => {
      if (!this.isGuestPlaying()) return;
      if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
      if (!tracked.has(e.code)) return;
      if (this.deps.sfx && typeof this.deps.sfx.unlock === 'function') this.deps.sfx.unlock();
      if (e.repeat) return;
      this.guestKeysDown[e.code] = true;
      if (e.code.startsWith('Arrow')) this.localInputGrace = online.p2pReady ? 0.12 : 0.28;

      // 2P 공 보유 시 Z/X/C 누르는 즉시(0ms) 로컬 차지 바·유도선 시작
      const { state, ball, match } = this.deps;
      if (
        match &&
        match.phase === 'PLAY' &&
        state.controlledDog &&
        ball.owner === state.controlledDog &&
        (e.code === 'KeyZ' || e.code === 'KeyX' || e.code === 'KeyC') &&
        !state.charge.active
      ) {
        state.charge.active = true;
        state.charge.key = e.code;
        state.charge.time = 0;
        this.localChargeGrace = online.p2pReady ? 0.12 : 0.30;
      }

      const { mx, my } = computeMove();
      online.sendGuestInput({
        mx,
        my,
        reliable: true,
        keys: {
          KeyZ: this.guestKeysDown.KeyZ,
          KeyX: this.guestKeysDown.KeyX,
          KeyC: this.guestKeysDown.KeyC,
          Space: this.guestKeysDown.Space,
        },
        p: actionKeys.has(e.code) ? [e.code] : undefined,
      });
    });

    window.addEventListener('keyup', (e) => {
      if (!tracked.has(e.code)) return;
      const wasDown = this.guestKeysDown[e.code];
      this.guestKeysDown[e.code] = false;
      if (!this.isGuestPlaying() || !wasDown) return;
      if (e.code.startsWith('Arrow')) this.localInputGrace = online.p2pReady ? 0.08 : 0.20;

      const { state } = this.deps;
      if (state.charge && state.charge.active && state.charge.key === e.code) {
        state.charge.active = false;
        state.charge.key = null;
        state.charge.time = 0;
        this.localChargeGrace = 0;
      }

      const { mx, my } = computeMove();
      online.sendGuestInput({
        mx,
        my,
        reliable: true,
        keys: {
          KeyZ: this.guestKeysDown.KeyZ,
          KeyX: this.guestKeysDown.KeyX,
          KeyC: this.guestKeysDown.KeyC,
          Space: this.guestKeysDown.Space,
        },
        r: actionKeys.has(e.code) ? [e.code] : undefined,
      });
    });

    window.addEventListener('blur', () => {
      for (const k of Object.keys(this.guestKeysDown)) this.guestKeysDown[k] = false;
      if (this.isGuestPlaying()) {
        online.sendGuestInput({
          mx: 0,
          my: 0,
          reliable: true,
          keys: { KeyZ: false, KeyX: false, KeyC: false, Space: false },
        });
      }
    });
  }

  bindNetworkListeners() {
    online.on('guest_input', (pkt) => {
      if (this.isPvpHost()) this.remoteInput.applyPacket(pkt);
    });

    online.on('state_sync', (snap) => {
      if (this.isGuestPlaying()) this.applyGuestSnapshot(snap);
    });

    online.on('fx_event', (evt) => {
      if (this.isGuestPlaying()) this.playGuestFxEvent(evt);
    });

    online.on('net_status', (info) => {
      this.updateNetBadge(info);
    });

    online.on('match_finished', (info) => {
      if (!this.isOnlineActive() || !info) return;
      if (info.matchId && this.currentMatchId && info.matchId !== this.currentMatchId) return;
      const { match, ball, sfx } = this.deps;
      if (ball && ball.trail) ball.trail.length = 0;
      if (match.score) {
        match.score.blue = info.blueScore;
        match.score.red = info.redScore;
      }
      const winner = info.blueScore > info.redScore ? 'blue' : info.redScore > info.blueScore ? 'red' : 'draw';
      match.winner = winner;
      match.phase = 'FULLTIME';
      if (!this.resultShown && this.isGuestPlaying() && sfx) {
        sfx.playFulltime(winner === this.mySide);
      }
      this.showOnlineResult(info.blueScore, info.redScore, winner);
    });

    const handleAbort = () => {
      this.stopOnlineMatch();
    };
    online.on('force_lobby', handleAbort);
    online.on('opponent_left', handleAbort);
    online.on('kicked_by_admin', handleAbort);
  }

  attachHostHooks() {
    if (this.hooksAttached) return;
    this.hooksAttached = true;

    const { vfx, sfx, camera, special } = this.deps;

    const wrapObj = (obj, kind, methods) => {
      if (!obj) return;
      for (const m of methods) {
        if (typeof obj[m] !== 'function') continue;
        const orig = obj[m].bind(obj);
        obj[m] = (...args) => {
          const res = orig(...args);
          if (this.isPvpHost()) {
            online.sendFxEvent({ t: kind, m, a: args });
          }
          return res;
        };
      }
    };

    wrapObj(vfx, 'vfx', [
      'spawnDust', 'spawnKickImpact', 'spawnAerialImpact', 'spawnTackleHit',
      'spawnSaveEffect', 'spawnPostHit', 'spawnWallBounce', 'spawnSpecialBurst',
      'spawnIceShatter', 'spawnEagleBurst', 'spawnShockHit', 'spawnGoalConfetti',
    ]);

    wrapObj(sfx, 'sfx', [
      'playCountdown', 'playGoldenGoalWhistle', 'playPass',
      'playCross', 'playShot', 'playAerial', 'playDash', 'playSlide',
      'playTackle', 'playSave', 'playPost', 'playWall', 'playIceShatter',
      'playSpecial', 'playEagleDive', 'playGoal',
    ]);

    if (camera && typeof camera.triggerShake === 'function') {
      const origShake = camera.triggerShake.bind(camera);
      camera.triggerShake = (intensity, duration) => {
        const res = origShake(intensity, duration);
        if (this.isPvpHost()) online.sendFxEvent({ t: 'shake', a: [intensity, duration] });
        return res;
      };
    }

    if (special && typeof special.triggerSpecial === 'function') {
      const origSpec = special.triggerSpecial.bind(special);
      special.triggerSpecial = (dog, ball, targetY, callbacks) => {
        const res = origSpec(dog, ball, targetY, callbacks);
        if (this.isPvpHost() && special.cutin) {
          const c = special.cutin;
          online.sendFxEvent({
            t: 'cutin',
            data: {
              team: c.team, breedId: c.breedId, name: c.name, sub: c.sub,
              color: c.color, accent: c.accent, timer: c.timer, maxTimer: c.maxTimer,
            },
            strike:
              ball.special && ball.special.type === 'lightning'
                ? { x: ball.x, y: ball.y - Math.max(10, ball.z) }
                : null,
          });
        }
        return res;
      };
    }
  }

  startAssignedMatch(payload) {
    this.attachHostHooks();
    const { match: mInfo, mySide } = payload;
    const { state, match, special, menu, onlineUI, spawnTeams, resetKickoff, camera, ball, sfx } = this.deps;

    if (sfx && typeof sfx.unlock === 'function') sfx.unlock();

    this.currentMatchId = mInfo.matchId || null;
    this.mySide = mySide === 'red' ? 'red' : 'blue';
    this.resultReported = false;
    this.resultShown = false;
    this.lastSyncedPhase = '';
    this.localInputGrace = 0;
    this.localChargeGrace = 0;
    this.remoteInput.reset();
    this.guestTargets.clear();
    this.guestBallTarget = null;
    this.cancelCharge2();
    for (const k of Object.keys(this.guestKeysDown)) this.guestKeysDown[k] = false;

    this.resultModal.classList.add('hidden');
    this.exitBtn.classList.remove('hidden');
    onlineUI.hide();
    menu.hideAll();
    state.paused = false;
    state.mySide = this.mySide;
    state.onlineMatchInfo = mInfo;
    state.passTarget = null;
    state.throughSpot = null;
    state.lobSpot = null;

    special.resetMatch();
    match.startOnlineMatch({
      blueBreed: mInfo.blue.breed,
      redBreed: mInfo.red.breed,
      stadiumId: mInfo.stadiumId,
      ballSkin: mInfo.ballSkin,
      difficulty: mInfo.aiDifficulty || 'normal',
      blueName: mInfo.blue.nickname,
      redName: mInfo.red.nickname,
      matchType: mInfo.type,
      duration: 120,
    });
    spawnTeams();
    resetKickoff();
    if (ball && ball.trail) ball.trail.length = 0;
    camera.snapTo(ball.x, ball.y);

    if (this.isGuestPlaying()) {
      state.controlledDog = this.findTeamDefaultDog('red');
      state.remoteControlledDog = this.findTeamDefaultDog('blue');
    } else if (this.isPvpHost()) {
      state.controlledDog = this.findTeamDefaultDog('blue');
      state.remoteControlledDog = this.findTeamDefaultDog('red');
      this.sendHostSnapshot();
    } else {
      state.controlledDog = this.findTeamDefaultDog('blue');
      state.remoteControlledDog = null;
    }

    this.updateNetBadge({ mode: online.p2pMode, rttMs: online.rttMs });
    return true;
  }

  findTeamDefaultDog(team) {
    const dogs = this.getDogs();
    return dogs.find((d) => d.team === team && d.role === 'FW') || dogs.find((d) => d.team === team && d.role !== 'GK') || null;
  }

  onKickoffReset() {
    this.cancelCharge2();
    this.remoteInput.reset();
    this.localInputGrace = 0;
    this.localChargeGrace = 0;
    const { state } = this.deps;
    state.passTarget = null;
    state.throughSpot = null;
    state.lobSpot = null;

    if (this.isPvpHost()) {
      state.controlledDog = this.findTeamDefaultDog('blue');
      state.remoteControlledDog = this.findTeamDefaultDog('red');
    } else if (this.isGuestPlaying()) {
      state.controlledDog = this.findTeamDefaultDog('red');
      state.remoteControlledDog = this.findTeamDefaultDog('blue');
    } else {
      state.controlledDog = this.findTeamDefaultDog('blue');
      state.remoteControlledDog = null;
    }
  }

  stopOnlineMatch() {
    const { state, match } = this.deps;
    match.phase = 'MENU';
    match.mode = 'practice';
    match.isOnline = false;
    state.paused = false;
    state.remoteControlledDog = null;
    state.remoteCharge = null;
    state.passTarget = null;
    state.throughSpot = null;
    state.lobSpot = null;
    state.mySide = 'blue';
    state.onlineMatchInfo = null;
    this.currentMatchId = null;
    this.mySide = 'blue';
    this.resultShown = false;
    this.localInputGrace = 0;
    this.localChargeGrace = 0;
    this.cancelCharge2();
    this.remoteInput.reset();
    this.resultModal.classList.add('hidden');
    this.exitBtn.classList.add('hidden');
    if (this.netBadge) this.netBadge.style.display = 'none';
  }

  returnToLobbyClean() {
    this.stopOnlineMatch();
    online.returnToLobby();
    this.deps.onlineUI.open();
  }

  cancelCharge2() {
    this.charge2.active = false;
    this.charge2.key = null;
    this.charge2.time = 0;
    if (this.deps.state) this.deps.state.remoteCharge = null;
  }

  // ==================== 호스트 측 2P(Red) 제어 ====================
  updateHostRed(dt) {
    if (!this.isPvpHost()) return;
    const { state, ball, special, vfx, sfx, camera, match, addPopup } = this.deps;

    if (!state.controlledDog || state.controlledDog.team !== 'blue') {
      state.controlledDog = this.findTeamDefaultDog('blue');
    }

    if (match.phase !== 'PLAY') {
      this.cancelCharge2();
      this.remoteInput.endFrame();
      return;
    }

    if (ball.owner && ball.owner.team === 'red' && ball.owner.role !== 'GK') {
      if (state.remoteControlledDog !== ball.owner) {
        this.cancelCharge2();
        state.remoteControlledDog = ball.owner;
      }
    }

    let dog = state.remoteControlledDog;
    if (!dog || dog.team !== 'red' || dog.role === 'GK') {
      dog = this.findTeamDefaultDog('red');
      state.remoteControlledDog = dog;
    }
    if (!dog) {
      this.remoteInput.endFrame();
      return;
    }

    const inp = this.remoteInput;
    const isSnow = match.stadiumId === 'snow';
    const isCharging = this.charge2.active && this.charge2.time >= 0.14;

    dog.updateControlled(inp, ball, dt, isCharging);
    if (dog.state === 'run' && dog.dustTimer <= 0) {
      dog.dustTimer = 0.14;
      vfx.spawnDust(dog.x, dog.y, isSnow, 2, false);
    }

    if (inp.wasPressed('Space') && dog.role !== 'GK') {
      if (ball.owner === dog && special.canTrigger('red')) {
        this.cancelCharge2();
        const goalY = CONFIG.PITCH.goalCenterY ?? CONFIG.PITCH.centerY;
        const move = inp.getMoveVector();
        const aimY = goalY + move.y * (CONFIG.GOAL.halfHeight * 0.72);
        special.triggerSpecial(dog, ball, aimY, {
          onFreeze: (sec) => (state.freezeTimer = Math.max(state.freezeTimer, sec)),
          onShake: (i, d) => camera.triggerShake(i, d),
          onSpecialBurst: (x, y, t) => {
            vfx.spawnSpecialBurst(x, y, t);
            sfx.playSpecial(t);
          },
          onPopup: addPopup,
        });
        inp.endFrame();
        return;
      }
      if (dog.startDash()) {
        vfx.spawnDust(dog.x, dog.y, isSnow, 5, true);
        sfx.playDash();
        addPopup('DASH!', dog.x, dog.y, '#f87171');
      }
    }

    if (ball.owner === dog) {
      if (!this.charge2.active) {
        for (const k of ['KeyZ', 'KeyX', 'KeyC']) {
          if (inp.wasPressed(k)) {
            this.charge2.active = true;
            this.charge2.key = k;
            this.charge2.time = 0;
            break;
          }
        }
      }

      if (this.charge2.active) {
        this.charge2.time += dt;
        const key = this.charge2.key;
        const released = inp.wasReleased(key) || !inp.isDown(key);
        const autoFire = this.charge2.time >= this.charge2.autoFireTime;
        const ratio = Math.min(1, Math.max(0, (this.charge2.time - 0.12) / (this.charge2.maxTime - 0.12)));

        state.remoteCharge = { active: true, key, ratio };

        if (released || autoFire) {
          const isTap = this.charge2.time < 0.16;
          this.executeRedBallAction(dog, key, ratio, isTap);
          this.cancelCharge2();
        }
      } else {
        state.remoteCharge = null;
      }
    } else {
      this.cancelCharge2();

      if (inp.wasPressed('KeyZ')) {
        this.switchRedDog();
      }

      if (inp.wasPressed('KeyX') && dog.canAct()) {
        const move = inp.getMoveVector();
        const dirX = move.x !== 0 || move.y !== 0 ? move.x : ball.x - dog.x;
        const dirY = move.x !== 0 || move.y !== 0 ? move.y : ball.y - dog.y;
        if (dog.startSlide(dirX, dirY)) {
          vfx.spawnDust(dog.x, dog.y, isSnow, 6, true);
          sfx.playSlide();
          addPopup('SLIDE!', dog.x, dog.y, '#fb7185');
        }
      }

      if (inp.wasPressed('KeyC') && dog.canAct()) {
        const handledAerial = this.tryRedAerialStrike(dog);
        if (!handledAerial) {
          this.tryRedManualSteal(dog);
        }
      }
    }

    inp.endFrame();
  }

  switchRedDog() {
    const dogs = this.getDogs();
    const { ball, state } = this.deps;
    const cands = dogs.filter((d) => d.team === 'red' && d.role !== 'GK' && d !== state.remoteControlledDog);
    if (!cands.length) return;
    cands.sort((a, b) => Math.hypot(a.x - ball.x, a.y - ball.y) - Math.hypot(b.x - ball.x, b.y - ball.y));
    state.remoteControlledDog = cands[0];
  }

  findRedPassTarget(passer) {
    if (!passer) return null;
    const mates = this.getDogs().filter((d) => d.team === 'red' && d !== passer && d.role !== 'GK');
    let best = null;
    let bestScore = -Infinity;
    for (const m of mates) {
      const dx = m.x - passer.x;
      const dy = m.y - passer.y;
      const dist = Math.hypot(dx, dy) || 1;
      const dot = (dx / dist) * passer.aimX + (dy / dist) * passer.aimY;
      const score = dot * 2.2 - dist / 900;
      if (score > bestScore) {
        bestScore = score;
        best = m;
      }
    }
    return best;
  }

  computeRedThroughSpot(dog, target, ratio) {
    const { PITCH } = CONFIG;
    if (target) {
      const tx = Math.max(PITCH.left + 110, target.x - (110 + ratio * 150));
      const ty = Math.max(PITCH.top + 60, Math.min(PITCH.bottom - 60, target.y + target.vy * 0.14));
      return { x: tx, y: ty, target };
    }
    const tx = Math.max(PITCH.left + 110, Math.min(PITCH.right - 90, dog.x + dog.aimX * (260 + ratio * 180)));
    const ty = Math.max(PITCH.top + 60, Math.min(PITCH.bottom - 60, dog.y + dog.aimY * (260 + ratio * 180)));
    return { x: tx, y: ty, target: null };
  }

  computeRedLobPlan(dog, ratio, isTap) {
    const { PITCH } = CONFIG;
    const lobVz = isTap ? 350 : 420 + ratio * 150;
    const flightTime = (2 * lobVz) / CONFIG.PHYSICS.gravity;
    const leadT = Math.min(0.45, flightTime * 0.42);
    const mates = this.getDogs().filter((d) => d.team === 'red' && d !== dog && d.role !== 'GK');

    const nearSide = dog.y < PITCH.top + 220 || dog.y > PITCH.bottom - 220;
    const inCrossZone = dog.role !== 'GK' && nearSide && dog.x - PITCH.left < 900;

    if (inCrossZone) {
      let best = null;
      let bestScore = -Infinity;
      for (const m of mates) {
        const distGoal = m.x - PITCH.left;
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
        ? Math.max(PITCH.left + 95, Math.min(PITCH.right - 90, best.x + best.vx * leadT - 22))
        : PITCH.left + 235;
      const ty = best
        ? Math.max(PITCH.top + 70, Math.min(PITCH.bottom - 70, best.y + best.vy * leadT))
        : PITCH.centerY;
      return { x: tx, y: ty, target: best, lobVz, flightTime, isCross: true };
    }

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
      const tx = Math.max(PITCH.left + 80, Math.min(PITCH.right - 80, best.x + best.vx * leadT - 28 * ratio));
      const ty = Math.max(PITCH.top + 60, Math.min(PITCH.bottom - 60, best.y + best.vy * leadT));
      return { x: tx, y: ty, target: best, lobVz, flightTime, isCross: false };
    }
    const tx = Math.max(PITCH.left + 80, Math.min(PITCH.right - 80, dog.x + dog.aimX * desiredDist));
    const ty = Math.max(PITCH.top + 60, Math.min(PITCH.bottom - 60, dog.y + dog.aimY * desiredDist));
    let receiver = null;
    let minR = Infinity;
    for (const m of mates) {
      const d = Math.hypot(m.x - tx, m.y - ty);
      if (d < minR) {
        minR = d;
        receiver = m;
      }
    }
    return { x: tx, y: ty, target: receiver, lobVz, flightTime, isCross: false };
  }

  safeLaunch(dog, vx, vy, vz, opts) {
    if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vz)) return false;
    this.deps.ball.launch(dog, vx, vy, vz, opts);
    return true;
  }

  executeRedBallAction(dog, key, ratio, isTap) {
    const { ball, vfx, sfx, special, state, addPopup, camera } = this.deps;
    const stats = dog.getStats();
    const bx = ball.x;
    const by = ball.y;

    const basePass = CONFIG.BALL.groundPassSpeed || 710;
    const baseShot = CONFIG.BALL.shotSpeed || 890;
    const baseShotVz = CONFIG.BALL.shotVz || 195;

    if (key === 'KeyZ') {
      const target = this.findRedPassTarget(dog);
      const isThrough = !isTap && ratio >= 0.25;
      let tx = dog.x + dog.aimX * 320;
      let ty = dog.y + dog.aimY * 320;
      if (target) {
        if (isThrough) {
          const spot = this.computeRedThroughSpot(dog, target, ratio);
          tx = spot.x;
          ty = spot.y;
        } else {
          tx = target.x + target.vx * 0.14;
          ty = target.y + target.vy * 0.14;
        }
        state.remoteControlledDog = target;
      }
      const dx = tx - dog.x;
      const dy = ty - dog.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = dx / dist;
      const ny = dy / dist;
      const spd = (isThrough ? basePass * (1.08 + ratio * 0.30) : basePass) * stats.pass;
      if (this.safeLaunch(dog, nx * spd, ny * spd, 22, { shotType: 'pass' })) {
        dog.triggerActionAnim('pass', 0.2);
        vfx.spawnKickImpact(bx, by, nx, ny, isThrough ? 'through' : 'pass', ratio);
        sfx.playPass(isThrough);
        addPopup(isThrough ? 'THROUGH!' : 'PASS!', dog.x, dog.y, '#fca5a5');
      }
      return;
    }

    if (key === 'KeyX') {
      const plan = this.computeRedLobPlan(dog, ratio, isTap);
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
      if (plan.target) state.remoteControlledDog = plan.target;
      const spd = Math.hypot(vx, vy) || 1;
      if (this.safeLaunch(dog, vx, vy, plan.lobVz, { shotType: 'pass' })) {
        dog.triggerActionAnim('pass', 0.24);
        vfx.spawnKickImpact(bx, by, vx / spd, vy / spd, 'cross', Math.max(0.45, ratio));
        sfx.playCross();
        const label = plan.isCross ? 'SMART CROSS!' : ratio >= 0.35 ? 'LONG LOB!' : 'LOB PASS!';
        addPopup(label, dog.x, dog.y, plan.isCross ? '#4ade80' : '#38bdf8');
      }
      return;
    }

    if (key === 'KeyC') {
      const goalY = CONFIG.PITCH.goalCenterY ?? CONFIG.PITCH.centerY;
      const move = this.remoteInput.getMoveVector();
      const targetY = goalY + move.y * (CONFIG.GOAL.halfHeight * 0.85);
      const goalX = CONFIG.PITCH.getLeftX(targetY);
      const dx = goalX - dog.x;
      const dy = targetY - dog.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = dx / dist;
      const ny = dy / dist;
      const isPower = !isTap && ratio >= 0.45;
      const spd = (isPower ? baseShot * (1.22 + ratio * 0.14) : baseShot + ratio * 150) * stats.shot;
      const vz = isPower ? baseShotVz * 0.92 : baseShotVz * (0.62 + ratio * 0.25);
      if (this.safeLaunch(dog, nx * spd, ny * spd, vz, { isPowerShot: isPower, shotType: isPower ? 'power' : 'shot' })) {
        dog.triggerActionAnim('kick', 0.28);
        vfx.spawnKickImpact(bx, by, nx, ny, isPower ? 'power' : 'shot', ratio);
        sfx.playShot(isPower);
        if (isPower) camera.triggerShake(7, 0.16);
        special.addGauge('red', isPower ? 7 : 5, true);
        addPopup(isPower ? 'POWER SHOT!' : 'SHOT!', dog.x, dog.y, isPower ? '#fb923c' : '#fde047');
      }
    }
  }

  tryRedAerialStrike(dog) {
    const { ball, vfx, sfx, special, camera, addPopup } = this.deps;
    const minZ = CONFIG.DOG.headerMinZ || 14;
    const ovZ = CONFIG.DOG.overheadMinZ || 46;
    const maxZ = CONFIG.DOG.aerialMaxZ || 96;
    const reach = CONFIG.DOG.aerialReachDist || 92;

    if (ball.owner || ball.z < minZ || ball.z > maxZ) return false;
    if (Math.hypot(dog.x - ball.x, dog.y - ball.y) > reach) return false;

    const isOverhead = ball.z >= ovZ;
    const goalY = CONFIG.PITCH.goalCenterY ?? CONFIG.PITCH.centerY;
    const move = this.remoteInput.getMoveVector();
    const targetY = goalY + move.y * (CONFIG.GOAL.halfHeight * 0.78);
    const dx = CONFIG.PITCH.getLeftX(targetY) - ball.x;
    const dy = targetY - ball.y;
    const dist = Math.hypot(dx, dy) || 1;
    const spd = (isOverhead ? CONFIG.BALL.overheadSpeed || 990 : CONFIG.BALL.headerSpeed || 830) * dog.getStats().shot;
    const vz = isOverhead ? CONFIG.BALL.overheadVz || 210 : CONFIG.BALL.headerVz || 140;

    if (this.safeLaunch(dog, (dx / dist) * spd, (dy / dist) * spd, vz, { isPowerShot: isOverhead, shotType: 'aerial' })) {
      dog.triggerActionAnim(isOverhead ? 'overhead' : 'header', 0.34);
      special.addGauge('red', 7, true);
      vfx.spawnAerialImpact(ball.x, ball.y, ball.z, isOverhead);
      sfx.playAerial(isOverhead);
      camera.triggerShake(isOverhead ? 9 : 6, 0.18);
      addPopup(isOverhead ? 'OVERHEAD!' : 'HEADER!', dog.x, dog.y, '#facc15');
      return true;
    }
    return false;
  }

  tryRedManualSteal(dog) {
    const { ball, vfx, sfx, special, addPopup } = this.deps;
    const victim = ball.owner;
    if (!victim || victim.team === 'red' || victim.role === 'GK') return;
    if (victim.touchProtectionTimer > 0) return;
    if (Math.hypot(dog.x - victim.x, dog.y - victim.y) > 74) return;

    const chance = 0.58 * (dog.getStats().tackle / Math.max(0.85, victim.getStats().tackle));
    dog.triggerActionAnim('kick', 0.2);
    if (Math.random() < chance) {
      victim.applyStun(0.55);
      ball.owner = dog;
      ball.lastTouchTeam = 'red';
      dog.touchProtectionTimer = 0.58;
      vfx.spawnTackleHit(dog.x, dog.y);
      sfx.playTackle();
      special.addGauge('red', 6, true);
      addPopup('STEAL!', dog.x, dog.y, '#f87171');
    }
  }

  // ==================== 호스트 40Hz 상태 동기화 송신 ====================
  afterHostStep(dt) {
    if (!this.isPvpHost()) return;

    const popups = this.deps.state.popups || [];
    for (const p of popups) {
      if (!p._synced) {
        p._synced = true;
        online.sendFxEvent({ t: 'popup', text: p.text, x: Math.round(p.x), y: Math.round(p.y), color: p.color });
      }
    }

    const curPhase = this.deps.match ? this.deps.match.phase : '';
    const phaseChanged = curPhase !== this.lastSyncedPhase;
    this.syncTimer += dt;
    if (phaseChanged || this.syncTimer >= 0.025) {
      this.lastSyncedPhase = curPhase;
      this.syncTimer = 0;
      this.sendHostSnapshot();
    }
  }

  sendHostSnapshot() {
    const dogs = this.getDogs();
    const { ball, state, match, special } = this.deps;
    const sp = ball.special;
    const snap = {
      d: dogs.map((d) => [
        d.id,
        Math.round(safeNum(d.x, CONFIG.PITCH.centerX)),
        Math.round(safeNum(d.y, CONFIG.PITCH.centerY)),
        Math.round(safeNum(d.vx, 0)),
        Math.round(safeNum(d.vy, 0)),
        d.facingX >= 0 ? 1 : -1,
        d.state || 'idle',
        Number(safeNum(d.animTime, 0).toFixed(2)),
        Number(safeNum(d.animDuration, 0.24).toFixed(2)),
        Number(safeNum(d.stateTimer, 0).toFixed(2)),
        Number(safeNum(d.freezeTimer, 0).toFixed(2)),
        Number(safeNum(d.dashTimer, 0).toFixed(2)),
        Number(safeNum(d.aimX, d.facingX >= 0 ? 1 : -1).toFixed(2)),
        Number(safeNum(d.aimY, 0).toFixed(2)),
        Math.round(safeNum(d.z, 0)),
      ]),
      b: [
        Math.round(safeNum(ball.x, CONFIG.PITCH.centerX)),
        Math.round(safeNum(ball.y, CONFIG.PITCH.centerY)),
        Math.round(safeNum(ball.z, 0)),
        Math.round(safeNum(ball.vx, 0)),
        Math.round(safeNum(ball.vy, 0)),
        Math.round(safeNum(ball.vz, 0)),
        ball.owner ? ball.owner.id : null,
        ball.isPowerShot ? 1 : 0,
        ball.shotType || 'pass',
        ball.inGoalSide || null,
        sp ? sp.type : null,
        sp ? sp.phase || '' : '',
        sp ? Math.round(safeNum(sp.targetX, 0)) : 0,
        sp ? Math.round(safeNum(sp.targetY, 0)) : 0,
        sp ? Number(safeNum(sp.timer, 0).toFixed(2)) : 0,
      ],
      ctrl: {
        b: state.controlledDog && state.controlledDog.team === 'blue' ? state.controlledDog.id : null,
        r: state.remoteControlledDog && state.remoteControlledDog.team === 'red' ? state.remoteControlledDog.id : null,
      },
      c2: this.charge2.active
        ? {
            k: this.charge2.key,
            t: Number(this.charge2.time.toFixed(2)),
            r: Number(Math.min(1, Math.max(0, (this.charge2.time - 0.12) / (this.charge2.maxTime - 0.12))).toFixed(2)),
          }
        : null,
      m: {
        ph: match.phase,
        pt: Number(safeNum(match.phaseTimer, 0).toFixed(2)),
        tl: Number(safeNum(match.timeLeft, 0).toFixed(1)),
        gg: Boolean(match.isGoldenGoal),
        sb: match.score ? match.score.blue : 0,
        sr: match.score ? match.score.red : 0,
        ls: match.lastScorerTeam || null,
        w: match.winner || null,
      },
      g: [Math.round(safeNum(special.gauges.blue, 0)), Math.round(safeNum(special.gauges.red, 0))],
    };
    online.sendStateSync(snap);
  }

  // ==================== 게스트 수신 · 클라이언트 예측 · RTT 연동 오차 보정 ====================
  applyGuestSnapshot(snap) {
    if (!snap) return;
    const dogs = this.getDogs();
    const { ball, state, match, special, camera } = this.deps;

    const prevPh = match.phase;
    if (snap.m) {
      match.phase = snap.m.ph;
      match.phaseTimer = snap.m.pt;
      match.timeLeft = snap.m.tl;
      match.isGoldenGoal = snap.m.gg;
      if (match.score) {
        match.score.blue = snap.m.sb;
        match.score.red = snap.m.sr;
      }
      match.lastScorerTeam = snap.m.ls;
      match.winner = snap.m.w;
    }

    const holdingMove =
      this.guestKeysDown.ArrowLeft ||
      this.guestKeysDown.ArrowRight ||
      this.guestKeysDown.ArrowUp ||
      this.guestKeysDown.ArrowDown;

    if (Array.isArray(snap.d)) {
      for (let i = 0; i < snap.d.length; i++) {
        const row = snap.d[i];
        const dog = dogs.find((x) => x.id === row[0]) || dogs[i];
        if (!dog) continue;
        const [, x, y, vx, vy, facingX, st, animTime, animDuration, stateTimer, freezeTimer, dashTimer, aimX, aimY, dz] = row;
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        if (Math.hypot(x - dog.x, y - dog.y) > 220) {
          dog.x = x;
          dog.y = y;
        }
        this.guestTargets.set(dog.id, { x, y, vx, vy });

        const isMyPredicted =
          dog === state.controlledDog &&
          match.phase === 'PLAY' &&
          (holdingMove || this.localInputGrace > 0) &&
          dog.canAct() &&
          (st === 'idle' || st === 'run');

        if (!isMyPredicted) {
          dog.vx = vx;
          dog.vy = vy;
          dog.facingX = facingX >= 0 ? 1 : -1;
          dog.aimX = Number.isFinite(aimX) ? aimX : dog.facingX;
          dog.aimY = Number.isFinite(aimY) ? aimY : 0;
          dog.state = st;
          dog.animTime = animTime;
        }
        dog.animDuration = animDuration;
        dog.stateTimer = stateTimer;
        dog.freezeTimer = freezeTimer;
        dog.dashTimer = dashTimer;
        dog.z = match.phase === 'GOAL' ? safeNum(dz, 0) : 0;
      }
    }

    if (Array.isArray(snap.b)) {
      const [bx, by, bz, bvx, bvy, bvz, ownerId, isPow, shotType, inGoalSide, spType, spPhase, spTx, spTy, spTimer] = snap.b;
      if (Number.isFinite(bx) && Number.isFinite(by)) {
        if (Math.hypot(bx - ball.x, by - ball.y) > 240) {
          ball.x = bx;
          ball.y = by;
          ball.z = bz;
        }
        this.guestBallTarget = { x: bx, y: by, z: bz };
        ball.vx = bvx;
        ball.vy = bvy;
        ball.vz = bvz;
        ball.owner = ownerId ? dogs.find((d) => d.id === ownerId) || null : null;
        if (ball.owner && ball.trail) ball.trail.length = 0;
        ball.isPowerShot = Boolean(isPow);
        ball.shotType = shotType;
        ball.inGoalSide = inGoalSide;

        if (spType) {
          if (!ball.special || ball.special.type !== spType) {
            ball.special = {
              type: spType,
              team: 'blue',
              guided: spType === 'eagle',
              phase: spPhase,
              targetX: spTx,
              targetY: spTy,
              timer: spTimer,
              lastBoltX: bx,
              lastBoltY: by - bz,
              zigTimer: 0.08,
            };
          } else {
            ball.special.phase = spPhase;
            ball.special.targetX = spTx;
            ball.special.targetY = spTy;
            ball.special.timer = spTimer;
          }
        } else {
          ball.special = null;
        }
      }
    }

    if (snap.ctrl) {
      const myRed = dogs.find((d) => d.id === snap.ctrl.r && d.team === 'red');
      const oppBlue = dogs.find((d) => d.id === snap.ctrl.b && d.team === 'blue');
      if (myRed) state.controlledDog = myRed;
      else if (!state.controlledDog || state.controlledDog.team !== 'red') state.controlledDog = this.findTeamDefaultDog('red');

      if (oppBlue) state.remoteControlledDog = oppBlue;
      else if (!state.remoteControlledDog || state.remoteControlledDog.team !== 'blue') state.remoteControlledDog = this.findTeamDefaultDog('blue');
    }

    if (snap.c2) {
      state.charge.active = true;
      state.charge.key = snap.c2.k;
      const serverT = Number.isFinite(snap.c2.t) ? snap.c2.t : 0.12 + snap.c2.r * (state.charge.maxTime - 0.12);
      state.charge.time = Math.max(state.charge.time, serverT);
      this.localChargeGrace = 0;
    } else if (this.localChargeGrace <= 0) {
      state.charge.active = false;
      state.charge.key = null;
      state.charge.time = 0;
    }

    if (prevPh !== 'KICKOFF' && match.phase === 'KICKOFF') {
      for (const d of dogs) d.z = 0;
      if (ball.trail) ball.trail.length = 0;
      if (camera) camera.snapTo(ball.x, ball.y);
    }

    if (Array.isArray(snap.g)) {
      special.gauges.blue = snap.g[0];
      special.gauges.red = snap.g[1];
    }
  }

  playGuestFxEvent(evt) {
    if (!evt) return;
    const { vfx, sfx, camera, special, addPopup } = this.deps;

    if (evt.t === 'vfx' && vfx && typeof vfx[evt.m] === 'function') {
      vfx[evt.m](...(evt.a || []));
    } else if (evt.t === 'sfx' && sfx && typeof sfx[evt.m] === 'function') {
      sfx[evt.m](...(evt.a || []));
    } else if (evt.t === 'shake' && camera && typeof camera.triggerShake === 'function') {
      camera.triggerShake(...(evt.a || []));
    } else if (evt.t === 'popup') {
      addPopup(evt.text, evt.x, evt.y, evt.color);
    } else if (evt.t === 'cutin' && special) {
      special.cutin = evt.data;
      if (evt.strike && typeof special.spawnGuestSkyStrike === 'function') {
        special.spawnGuestSkyStrike(evt.strike.x, evt.strike.y);
      }
    }
  }

  updateGuest(dt) {
    const dogs = this.getDogs();
    const { ball, vfx, special, state, camera, match } = this.deps;

    if (!state.controlledDog || state.controlledDog.team !== 'red') {
      state.controlledDog = this.findTeamDefaultDog('red');
    }

    if (this.localInputGrace > 0) this.localInputGrace = Math.max(0, this.localInputGrace - dt);
    if (this.localChargeGrace > 0) this.localChargeGrace = Math.max(0, this.localChargeGrace - dt);

    let mx = 0;
    let my = 0;
    if (this.guestKeysDown.ArrowLeft) mx -= 1;
    if (this.guestKeysDown.ArrowRight) mx += 1;
    if (this.guestKeysDown.ArrowUp) my -= 1;
    if (this.guestKeysDown.ArrowDown) my += 1;
    const isMovingLocal = mx !== 0 || my !== 0;

    // 1. 40Hz 입력 하트비트 송신
    this.inputSendTimer += dt;
    if (this.inputSendTimer >= 0.025) {
      this.inputSendTimer = 0;
      const moveKey = mx + ',' + my;
      if (moveKey !== this.lastSentMoveKey || isMovingLocal) {
        this.lastSentMoveKey = moveKey;
        online.sendGuestInput({
          mx,
          my,
          keys: {
            KeyZ: this.guestKeysDown.KeyZ,
            KeyX: this.guestKeysDown.KeyX,
            KeyC: this.guestKeysDown.KeyC,
            Space: this.guestKeysDown.Space,
          },
        });
      }
    }

    // 2. RTT 연동 예측 이동 (P2P 시 쫀득하게, 중계 시 고무줄 끌림 최소화)
    const isP2P = online.p2pReady;
    const halfRtt = isP2P
      ? Math.min(0.035, (online.rttMs || 16) / 2000)
      : Math.min(0.14, (online.rttMs || 180) / 2000);
    const deadzone = isP2P ? 22 : 72;
    const kOther = Math.min(1, dt * (isP2P ? 28 : 22));

    for (const dog of dogs) {
      const tgt = this.guestTargets.get(dog.id);
      const isMyDog = dog === state.controlledDog && match.phase === 'PLAY';

      if (isMyDog && dog.canAct()) {
        if (isMovingLocal) {
          const len = Math.hypot(mx, my) || 1;
          const nx = mx / len;
          const ny = my / len;
          const speedStat = dog.role === 'GK' ? 1.0 : dog.getStats().speed;
          let speed = CONFIG.DOG.baseSpeed * speedStat;
          if (ball.owner === dog) speed *= CONFIG.DOG.dribbleSpeedRatio;
          if (state.charge && state.charge.active && state.charge.time >= 0.14) speed *= 0.91;
          if (dog.role === 'GK') speed *= 0.65;
          if (dog.dashTimer > 0) speed = CONFIG.DOG.dashSpeed * speedStat;
          if (dog.freezeTimer > 0) speed *= 0.35;

          dog.vx = nx * speed;
          dog.vy = ny * speed;
          dog.aimX = nx;
          dog.aimY = ny;
          if (Math.abs(nx) > 0.15) dog.facingX = nx >= 0 ? 1 : -1;
          if (dog.stateTimer <= 0) dog.state = 'run';
          dog.applyMovement(dt);

          if (tgt) {
            const predX = tgt.x + (tgt.vx || 0) * (halfRtt * 1.6);
            const predY = tgt.y + (tgt.vy || 0) * (halfRtt * 1.6);
            const err = Math.hypot(predX - dog.x, predY - dog.y);
            if (err > 150) {
              const kSnap = Math.min(1, dt * 12);
              dog.x += (predX - dog.x) * kSnap;
              dog.y += (predY - dog.y) * kSnap;
            } else if (err > deadzone) {
              const kSoft = Math.min(1, dt * (isP2P ? 5.5 : 2.6));
              dog.x += (predX - dog.x) * kSoft;
              dog.y += (predY - dog.y) * kSoft;
            }
          }
        } else {
          if (this.localInputGrace > 0 && dog.stateTimer <= 0) {
            dog.vx = 0;
            dog.vy = 0;
            dog.state = 'idle';
          }
          if (tgt) {
            const kStop = Math.min(1, dt * (isP2P ? 18 : 13));
            dog.x += (tgt.x - dog.x) * kStop;
            dog.y += (tgt.y - dog.y) * kStop;
          }
        }
        dog.z = 0;
        dog.animTime = (dog.animTime || 0) + dt;
        continue;
      }

      if (tgt) {
        const lead = match.phase === 'PLAY' ? Math.min(0.05, halfRtt * 0.7) : 0;
        const tx = tgt.x + (tgt.vx || 0) * lead;
        const ty = tgt.y + (tgt.vy || 0) * lead;
        dog.x += (tx - dog.x) * kOther;
        dog.y += (ty - dog.y) * kOther;
      }
      if (match.phase === 'GOAL' && dog.team === match.lastScorerTeam && typeof dog.updateCelebrate === 'function') {
        dog.updateCelebrate(dt);
      } else {
        dog.z = 0;
        dog.animTime = (dog.animTime || 0) + dt;
      }
    }

    if (this.guestBallTarget) {
      if (ball.owner) {
        ball.syncWithOwner();
        if (ball.trail && ball.trail.length > 0) ball.trail.length = 0;
      } else {
        const bLead = match.phase === 'PLAY' ? Math.min(0.04, halfRtt * 0.6) : 0;
        const btx = this.guestBallTarget.x + ball.vx * bLead;
        const bty = this.guestBallTarget.y + ball.vy * bLead;
        ball.x += (btx - ball.x) * Math.min(1, dt * (isP2P ? 30 : 24));
        ball.y += (bty - ball.y) * Math.min(1, dt * (isP2P ? 30 : 24));
        ball.z += (this.guestBallTarget.z - ball.z) * Math.min(1, dt * (isP2P ? 30 : 24));
        ball.rollX = (ball.rollX || 0) + ball.vx * dt * 0.22;
        ball.rollY = (ball.rollY || 0) + ball.vy * dt * 0.22;
        if (ball.trail) {
          if (Math.hypot(ball.vx, ball.vy) > 260) {
            ball.trail.push({ x: ball.x, y: ball.y, z: ball.z, power: ball.isPowerShot });
            if (ball.trail.length > 9) ball.trail.shift();
          } else if (ball.trail.length > 0) {
            ball.trail.shift();
          }
        }
      }
    }

    // 3. 2P 패스 · 스루 · 크로스 유도 알림선 계산
    const myDog = state.controlledDog;
    if (match.phase === 'PLAY' && myDog && ball.owner === myDog) {
      state.passTarget = this.findRedPassTarget(myDog);
      if (state.charge.active) {
        state.charge.time = Math.min(state.charge.autoFireTime || 0.58, state.charge.time + dt);
        const cRatio = Math.min(1, Math.max(0, (state.charge.time - 0.12) / ((state.charge.maxTime || 0.45) - 0.12)));
        if (state.charge.key === 'KeyZ' && state.charge.time >= 0.16) {
          state.throughSpot = this.computeRedThroughSpot(myDog, state.passTarget, cRatio);
          state.lobSpot = null;
        } else if (state.charge.key === 'KeyX' && state.charge.time >= 0.08) {
          state.lobSpot = this.computeRedLobPlan(myDog, cRatio, false);
          state.throughSpot = null;
        } else {
          state.throughSpot = null;
          state.lobSpot = null;
        }
      } else {
        state.throughSpot = null;
        state.lobSpot = null;
      }
    } else {
      state.passTarget = null;
      state.throughSpot = null;
      state.lobSpot = null;
    }

    if (vfx) vfx.update(dt);
    if (special) {
      special.updateCutin(dt);
      if (typeof special.updateGuestVisuals === 'function') {
        special.updateGuestVisuals(dt, ball, dogs, vfx);
      }
    }
    if (state.popups) {
      for (let i = state.popups.length - 1; i >= 0; i--) {
        state.popups[i].y -= 28 * dt;
        state.popups[i].life -= dt;
        if (state.popups[i].life <= 0) state.popups.splice(i, 1);
      }
    }

    if (camera && typeof camera.follow === 'function') {
      const leadX = match.phase === 'PLAY' ? Math.max(-140, Math.min(140, ball.vx * 0.14)) : 0;
      const leadY = match.phase === 'PLAY' ? Math.max(-70, Math.min(70, ball.vy * 0.08)) : 0;
      camera.follow(ball.x, ball.y, leadX, leadY, dt);
    }
  }

  onOnlineMatchFinish(match) {
    const blueScore = match.score ? match.score.blue : 0;
    const redScore = match.score ? match.score.red : 0;
    const winner = blueScore > redScore ? 'blue' : redScore > blueScore ? 'red' : 'draw';
    match.winner = winner;

    if (!this.resultReported) {
      this.resultReported = true;
      if (this.isPvpHost()) {
        this.sendHostSnapshot();
      }
      online.reportMatchResult({ blueScore, redScore, winner });
    }

    this.showOnlineResult(blueScore, redScore, winner);
  }

  showOnlineResult(blueScore, redScore, winner) {
    const info = this.deps.state.onlineMatchInfo;
    const mySide = this.mySide === 'red' ? 'red' : 'blue';
    const actualWinner = blueScore > redScore ? 'blue' : redScore > blueScore ? 'red' : 'draw';
    const draw = actualWinner === 'draw';
    const won = !draw && actualWinner === mySide;

    const blueName = (info ? info.blue.nickname : 'BLUE') + (mySide === 'blue' ? ' (나)' : '');
    const redName = (info ? info.red.nickname : 'RED') + (mySide === 'red' ? ' (나)' : '');
    const blueBreed = info ? BREED_NAMES[info.blue.breed] || info.blue.breed : '';
    const redBreed = info ? BREED_NAMES[info.red.breed] || info.red.breed : '';

    this.resultModal.querySelector('#orm-badge').textContent = draw ? 'DRAW' : won ? 'VICTORY!' : 'DEFEAT';
    this.resultModal.querySelector('#orm-title').textContent = draw
      ? '🤝 무승부!'
      : won
      ? '🏆 승리했습니다!'
      : '😢 아쉽게 패배했습니다';
    this.resultModal.querySelector('#orm-title').className = draw ? 'draw' : won ? 'win' : 'lose';

    this.resultModal.querySelector('#orm-scoreline').innerHTML =
      '<div class="orm-side blue' + (mySide === 'blue' ? ' me' : '') + '"><span>' + blueName + '</span><small>' + blueBreed + '</small><strong>' + blueScore + '</strong></div>' +
      '<div class="orm-colon">:</div>' +
      '<div class="orm-side red' + (mySide === 'red' ? ' me' : '') + '"><span>' + redName + '</span><small>' + redBreed + '</small><strong>' + redScore + '</strong></div>';

    this.resultModal.querySelector('#orm-sub').textContent =
      '경기 결과가 관리자 관제실에 자동 기록되었습니다. 대기실로 돌아가 다음 랜덤 매칭을 준비하세요!';
    this.resultModal.classList.remove('hidden');
    this.exitBtn.classList.add('hidden');
    if (this.netBadge) this.netBadge.style.display = 'none';
    this.resultShown = true;
  }
}
