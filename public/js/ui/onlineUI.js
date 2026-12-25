import { online } from '../net/online.js';

const BREED_LIST = [
  { id: 'jindo',   name: '진돗개',  icon: '🔥' },
  { id: 'husky',   name: '허스키',  icon: '❄️' },
  { id: 'corgi',   name: '웰시코기', icon: '⚡' },
  { id: 'maltese', name: '말티즈',  icon: '🦅' },
];

const STADIUM_LABELS = { grass: '햇살 잔디', snow: '설원 구장', final: '결승 스타디움', random: '🎲 랜덤' };
const BALL_LABELS = { classic: '클래식 매치볼', bone: '옐로우 프로볼', gold: '챔피언스 웨이브볼', random: '🎲 랜덤' };
const DIFF_LABELS = { easy: '쉬움', normal: '보통', hard: '어려움' };

function esc(str) {
  return String(str || '').replace(/[&<>"']/g, (m) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[m]));
}

export class OnlineUI {
  constructor({ onOpenLobby, onCloseToTitle, onMatchAssigned }) {
    this.onOpenLobby = onOpenLobby;
    this.onCloseToTitle = onCloseToTitle;
    this.onMatchAssigned = onMatchAssigned;
    this.root = null;
    this.myBreed = 'jindo';
    this.adminPanelOpen = false;
    this.adminWantsToPlay = false;
    this.inMatchedView = false;

    this.mountOverlay();
    this.wireTitleButton();
    this.bindNetworkEvents();
  }

  breedLabel(id) {
    const b = BREED_LIST.find((x) => x.id === id);
    return b ? b.icon + ' ' + b.name : esc(id);
  }

  mountOverlay() {
    const old = document.getElementById('screen-online');
    if (old) old.remove();

    const wrap = document.createElement('div');
    wrap.id = 'screen-online';
    wrap.className = 'online-overlay hidden';
    wrap.innerHTML =
      '<div class="online-card">' +
        '<div class="online-header">' +
          '<h2 id="online-main-title">🌐 멍멍 축구 온라인 대기실</h2>' +
          '<div class="online-header-right">' +
            '<span id="online-conn-badge" class="online-badge">연결 대기</span>' +
            '<button id="btn-admin-toggle" class="online-btn small admin-btn" type="button">🔐 관리자</button>' +
          '</div>' +
        '</div>' +

        '<div id="online-msg" class="online-msg hidden"></div>' +

        // 관리자 비밀번호 입력 박스
        '<div id="admin-auth-box" class="admin-panel hidden">' +
          '<div class="admin-auth-row">' +
            '<strong>🔐 관리자 인증</strong>' +
            '<input id="input-admin-pw" class="online-input pw" type="password" placeholder="관리자 비밀번호 입력" />' +
            '<button id="btn-admin-login" class="online-btn primary small" type="button">확인</button>' +
            '<button id="btn-admin-cancel" class="online-btn ghost small" type="button">닫기</button>' +
          '</div>' +
        '</div>' +

        // 관리자 전용 관제 대시보드
        '<div id="admin-console" class="admin-panel hidden">' +
          '<div class="admin-top-bar">' +
            '<strong>👑 관리자 랜덤 매칭 관제실</strong>' +
            '<button id="btn-admin-play-toggle" class="online-btn small ghost" type="button">🎮 나도 플레이어로 참여</button>' +
          '</div>' +

          // 대형 인원 요약 상태 바
          '<div id="admin-count-summary" class="admin-summary-banner">준비 0명 + AI 0팀 = 총 0명</div>' +

          '<div class="admin-opt-grid">' +
            '<div class="admin-opt">' +
              '<span>경기장</span>' +
              '<div id="admin-stadium-btns" class="mini-row"></div>' +
            '</div>' +
            '<div class="admin-opt">' +
              '<span>축구공</span>' +
              '<div id="admin-ball-btns" class="mini-row"></div>' +
            '</div>' +
            '<div class="admin-opt">' +
              '<span>AI 난이도</span>' +
              '<div id="admin-diff-btns" class="mini-row"></div>' +
            '</div>' +
          '</div>' +

          '<div class="admin-action-row">' +
            '<button id="btn-admin-add-ai" class="online-btn small accent" type="button">🤖 AI 1팀 추가</button>' +
            '<button id="btn-admin-del-ai" class="online-btn small ghost" type="button">➖ AI 1팀 제거</button>' +
            '<button id="btn-admin-start" class="online-btn primary" type="button">🎲 랜덤 매칭 경기 시작</button>' +
            '<button id="btn-admin-reset" class="online-btn small danger" type="button">🔄 전원 대기실 복귀</button>' +
          '</div>' +

          // 대기실 학생 현황 + 진행 중 경기 동시 표시 보드
          '<div class="admin-dash-grid">' +
            '<div class="admin-dash-box">' +
              '<div class="dash-box-header">' +
                '<span>👥 대기실 참가자 현황</span>' +
                '<span id="admin-waiting-stats" class="dash-sub-stat">대기 0명</span>' +
              '</div>' +
              '<div id="admin-roster-groups" class="admin-roster-groups"></div>' +
            '</div>' +
            '<div class="admin-dash-box">' +
              '<div class="dash-box-header">' +
                '<span>⚽ 진행 중 경기 & 최근 결과</span>' +
                '<span id="admin-match-stats" class="dash-sub-stat">0경기 진행</span>' +
              '</div>' +
              '<div id="admin-live-board" class="admin-live-board"></div>' +
            '</div>' +
          '</div>' +

          '<div id="admin-back-footer" class="online-footer">' +
            '<button id="btn-admin-back-title" class="online-btn ghost" type="button">← 타이틀로 돌아가기</button>' +
            '<span class="wait-hint">유령·중복 접속 학생은 카드의 [✕] 버튼으로 내보낼 수 있습니다.</span>' +
          '</div>' +
        '</div>' +

        // 단계 A: 닉네임 입력 (관리자 모드에서는 기본 숨김, '나도 플레이어로 참여' 시 표시)
        '<div id="online-entry" class="online-section">' +
          '<div class="entry-box">' +
            '<h3>🐶 대기실 입장하기</h3>' +
            '<p>사용할 닉네임을 입력하고 입장한 뒤, 내 팀을 골라 [준비 완료]를 눌러 주세요.</p>' +
            '<div class="entry-row">' +
              '<input id="input-nickname" class="online-input" type="text" maxlength="10" placeholder="닉네임 입력 (예: 민수)" />' +
              '<button id="btn-join-lobby" class="online-btn primary" type="button">대기실 입장</button>' +
            '</div>' +
          '</div>' +
          '<div class="online-footer">' +
            '<button id="btn-online-back" class="online-btn ghost" type="button">← 타이틀로 돌아가기</button>' +
          '</div>' +
        '</div>' +

        // 단계 B: 학생 통합 대기실
        '<div id="online-lobby" class="online-section hidden">' +
          '<div class="my-control-bar">' +
            '<div class="my-info">' +
              '<div class="my-nick-line">내 닉네임: <strong id="my-nick-display">-</strong></div>' +
              '<div id="lobby-rule-pill" class="rule-pill">경기장: 햇살 잔디 · 공: 클래식 매치볼</div>' +
            '</div>' +
            '<button id="btn-toggle-ready" class="online-btn accent big-ready" type="button">✅ 준비 완료</button>' +
          '</div>' +

          '<div class="online-pick-group">' +
            '<div class="pick-label">내 견종 팀 선택</div>' +
            '<div id="lobby-breed-btns" class="pick-row"></div>' +
          '</div>' +

          '<div id="student-roster-wrap">' +
            '<div class="roster-header">' +
              '<span>대기실 참가자 현황</span>' +
              '<span id="roster-stats" class="roster-stats">접속 0명 · 준비 0명</span>' +
            '</div>' +
            '<div id="lobby-roster" class="roster-grid"></div>' +
          '</div>' +

          '<div class="online-footer">' +
            '<button id="btn-leave-lobby" class="online-btn ghost" type="button">대기실 나가기</button>' +
            '<span class="wait-hint">관리자가 [🎲 랜덤 매칭 경기 시작]을 누르면 자동으로 경기가 시작됩니다.</span>' +
          '</div>' +
        '</div>' +

        // 단계 C: 4-1 매칭 배정 확인 카드 (4-2에서 실제 경기 자동 진입으로 대체)
        '<div id="online-matched" class="online-section hidden">' +
          '<div class="matched-card">' +
            '<h3>🎉 랜덤 매칭 완료!</h3>' +
            '<div id="matched-vs-box" class="matched-vs-box"></div>' +
            '<p id="matched-meta" class="matched-meta"></p>' +
            '<p class="matched-note">4-1단계 통합 대기실·랜덤 매칭이 정상 작동했습니다! 다음 4-2단계 적용 시 이 화면 대신 곧바로 실시간 1:1 경기가 시작됩니다.</p>' +
            '<button id="btn-matched-return" class="online-btn primary" type="button">대기실로 돌아가기</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    document.body.appendChild(wrap);
    this.root = wrap;

    this.renderStaticButtons();
    this.bindUIEvents();
  }

  renderStaticButtons() {
    this.root.querySelector('#lobby-breed-btns').innerHTML = BREED_LIST.map(
      (b) => '<button class="pick-btn" data-breed="' + b.id + '" type="button">' + b.icon + ' ' + b.name + '</button>'
    ).join('');

    this.root.querySelector('#admin-stadium-btns').innerHTML = Object.entries(STADIUM_LABELS).map(
      ([k, v]) => '<button class="mini-btn" data-astadium="' + k + '" type="button">' + v + '</button>'
    ).join('');

    this.root.querySelector('#admin-ball-btns').innerHTML = Object.entries(BALL_LABELS).map(
      ([k, v]) => '<button class="mini-btn" data-aball="' + k + '" type="button">' + v + '</button>'
    ).join('');

    this.root.querySelector('#admin-diff-btns').innerHTML = Object.entries(DIFF_LABELS).map(
      ([k, v]) => '<button class="mini-btn" data-adiff="' + k + '" type="button">' + v + '</button>'
    ).join('');
  }

  wireTitleButton() {
    const inject = () => {
      if (document.getElementById('btn-menu-online')) return;
      const buttons = Array.from(document.querySelectorAll('button')).filter(
        (b) => !b.closest('#screen-online') && b.id !== 'btn-sound-toggle'
      );
      const refBtn = buttons.find(
        (b) => b.textContent.includes('토너먼트') || b.textContent.includes('연습 경기')
      );
      if (!refBtn || !refBtn.parentElement) return;

      const btn = document.createElement('button');
      btn.id = 'btn-menu-online';
      btn.type = 'button';
      btn.className = (refBtn.className || '') + ' online-title-inject-btn';
      btn.textContent = '🌐 온라인 대전 대기실';
      btn.addEventListener('click', () => this.open());
      refBtn.parentElement.appendChild(btn);
    };

    inject();
    if (!this._titleObserver) {
      this._titleObserver = new MutationObserver(() => inject());
      this._titleObserver.observe(document.body, { childList: true, subtree: true });
    }
  }

  bindUIEvents() {
    const nickInput = this.root.querySelector('#input-nickname');
    const pwInput = this.root.querySelector('#input-admin-pw');

    const doJoin = () => {
      const nick = nickInput.value.trim();
      if (!nick) return this.showMsg('닉네임을 입력해 주세요.', true);
      this.showMsg('');
      online.joinLobby(nick, this.myBreed, (res) => {
        if (!res.ok) return this.showMsg(res.error, true);
        this.root.querySelector('#my-nick-display').textContent = nick;
        this.inMatchedView = false;
        this.syncView();
        if (online.lobbyState) this.renderLobby(online.lobbyState);
      });
    };

    this.root.querySelector('#btn-join-lobby').addEventListener('click', doJoin);
    nickInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });

    const goBackTitle = () => {
      this.hide();
      if (this.onCloseToTitle) this.onCloseToTitle();
    };
    this.root.querySelector('#btn-online-back').addEventListener('click', goBackTitle);
    this.root.querySelector('#btn-admin-back-title').addEventListener('click', goBackTitle);

    this.root.querySelector('#btn-leave-lobby').addEventListener('click', () => {
      online.leaveLobby();
      this.adminWantsToPlay = false;
      this.inMatchedView = false;
      this.syncView();
    });

    this.root.querySelector('#lobby-breed-btns').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-breed]');
      if (!btn) return;
      this.myBreed = btn.dataset.breed;
      online.updatePlayer({ breed: this.myBreed });
    });

    this.root.querySelector('#btn-toggle-ready').addEventListener('click', () => {
      const me = this.getMe();
      if (!me) return;
      online.updatePlayer({ ready: !me.ready });
    });

    this.root.querySelector('#btn-matched-return').addEventListener('click', () => {
      online.returnToLobby();
      this.inMatchedView = false;
      this.syncView();
    });

    // 관리자 토글 & 인증
    this.root.querySelector('#btn-admin-toggle').addEventListener('click', () => {
      this.showMsg('');
      if (online.isAdmin) {
        this.adminPanelOpen = !this.adminPanelOpen;
        this.syncView();
      } else {
        const box = this.root.querySelector('#admin-auth-box');
        box.classList.toggle('hidden');
        if (!box.classList.contains('hidden')) {
          pwInput.value = '';
          pwInput.focus();
        }
      }
    });

    const doAdminLogin = () => {
      online.authAdmin(pwInput.value, (res) => {
        if (!res.ok) return this.showMsg(res.error, true);
        this.showMsg('관리자 관제 모드가 활성화되었습니다.', false);
        this.root.querySelector('#admin-auth-box').classList.add('hidden');
        this.adminPanelOpen = true;
        this.adminWantsToPlay = false;
        this.syncView();
        if (online.lobbyState) this.renderLobby(online.lobbyState);
      });
    };

    this.root.querySelector('#btn-admin-login').addEventListener('click', doAdminLogin);
    pwInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') doAdminLogin(); });
    this.root.querySelector('#btn-admin-cancel').addEventListener('click', () => {
      this.root.querySelector('#admin-auth-box').classList.add('hidden');
    });

    // 제안 ③: 교사 직접 참여 토글
    this.root.querySelector('#btn-admin-play-toggle').addEventListener('click', () => {
      if (online.inLobby) {
        online.leaveLobby();
        this.adminWantsToPlay = false;
      } else {
        this.adminWantsToPlay = !this.adminWantsToPlay;
      }
      this.syncView();
    });

    // 관리자 옵션 & 매칭 제어
    this.root.querySelector('#admin-stadium-btns').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-astadium]');
      if (btn) online.adminUpdateSettings({ stadiumId: btn.dataset.astadium });
    });
    this.root.querySelector('#admin-ball-btns').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-aball]');
      if (btn) online.adminUpdateSettings({ ballSkin: btn.dataset.aball });
    });
    this.root.querySelector('#admin-diff-btns').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-adiff]');
      if (btn) online.adminUpdateSettings({ aiDifficulty: btn.dataset.adiff });
    });
    this.root.querySelector('#btn-admin-add-ai').addEventListener('click', () => {
      this.showMsg('');
      online.adminAddAI();
    });
    this.root.querySelector('#btn-admin-del-ai').addEventListener('click', () => {
      this.showMsg('');
      online.adminRemoveAI();
    });
    this.root.querySelector('#btn-admin-start').addEventListener('click', () => {
      this.showMsg('');
      online.adminStartRandomMatch((res) => {
        if (res && !res.ok) this.showMsg(res.error, true);
        else if (res && res.ok) this.showMsg('🎲 총 ' + res.count + '개 경기가 동시에 매칭되어 시작되었습니다!', false);
      });
    });
    this.root.querySelector('#btn-admin-reset').addEventListener('click', () => {
      online.adminResetMatches();
      this.showMsg('모든 참가자를 대기실로 복귀시켰습니다.', false);
    });

    // 제안 ①: 관리자 학생 강퇴(✕) / AI 제거 버튼 이벤트 위임
    this.root.querySelector('#admin-roster-groups').addEventListener('click', (e) => {
      const kickBtn = e.target.closest('[data-kick]');
      if (kickBtn) {
        const pid = kickBtn.dataset.kick;
        const pname = kickBtn.dataset.name || '해당 참가자';
        online.adminKickPlayer(pid);
        this.showMsg(pname + ' 님을 대기실에서 내보냈습니다.', false);
        return;
      }
      if (e.target.closest('[data-remove-ai]')) {
        online.adminRemoveAI();
      }
    });
  }

  bindNetworkEvents() {
    online.on('connection', ({ connected }) => {
      const badge = this.root.querySelector('#online-conn-badge');
      badge.textContent = connected ? '🟢 서버 연결됨' : '🔴 재연결 중';
      badge.classList.toggle('connected', connected);
    });

    online.on('lobby_state', (st) => {
      this.renderLobby(st);
    });

    online.on('match_assigned', (payload) => {
      if (this.onMatchAssigned) {
        const handled = this.onMatchAssigned(payload);
        if (handled === true) return;
      }
      this.showMatchedPreview(payload);
    });

    online.on('force_lobby', ({ reason }) => {
      this.root.classList.remove('hidden');
      this.inMatchedView = false;
      this.syncView();
      this.showMsg(reason || '대기실로 복귀했습니다.', false);
    });

    online.on('opponent_left', ({ reason }) => {
      this.root.classList.remove('hidden');
      this.inMatchedView = false;
      this.syncView();
      this.showMsg(reason || '상대방이 나갔습니다.', true);
    });

    online.on('kicked_by_admin', ({ reason }) => {
      this.root.classList.remove('hidden');
      this.inMatchedView = false;
      this.adminWantsToPlay = false;
      this.syncView();
      this.showMsg(reason || '관리자에 의해 퇴장되었습니다.', true);
    });

    online.on('error', (msg) => this.showMsg(msg, true));
  }

  getMe() {
    if (!online.lobbyState || !online.myId) return null;
    return online.lobbyState.players.find((p) => p.id === online.myId) || null;
  }

  syncView() {
    const adminActive = online.isAdmin && this.adminPanelOpen;
    const adminConsole = this.root.querySelector('#admin-console');
    const entryEl = this.root.querySelector('#online-entry');
    const lobbyEl = this.root.querySelector('#online-lobby');
    const matchedEl = this.root.querySelector('#online-matched');
    const studentRosterWrap = this.root.querySelector('#student-roster-wrap');
    const adminBackFooter = this.root.querySelector('#admin-back-footer');
    const playToggleBtn = this.root.querySelector('#btn-admin-play-toggle');
    const titleEl = this.root.querySelector('#online-main-title');

    if (this.inMatchedView) {
      adminConsole.classList.add('hidden');
      entryEl.classList.add('hidden');
      lobbyEl.classList.add('hidden');
      matchedEl.classList.remove('hidden');
      return;
    }

    matchedEl.classList.add('hidden');
    adminConsole.classList.toggle('hidden', !adminActive);

    if (adminActive) {
      titleEl.textContent = '👑 멍멍 축구 관리자 관제실';
      const showEntry = !online.inLobby && this.adminWantsToPlay;
      const showLobby = online.inLobby;
      entryEl.classList.toggle('hidden', !showEntry);
      lobbyEl.classList.toggle('hidden', !showLobby);
      // 관리자 대시보드에 이미 상세 현황이 있으므로 학생용 중복 명단은 숨김
      studentRosterWrap.classList.toggle('hidden', true);
      adminBackFooter.classList.toggle('hidden', showEntry || showLobby);

      if (online.inLobby) {
        playToggleBtn.textContent = '🚪 플레이어 참여 종료';
        playToggleBtn.className = 'online-btn small danger';
      } else if (this.adminWantsToPlay) {
        playToggleBtn.textContent = '🙈 참여 입력창 닫기';
        playToggleBtn.className = 'online-btn small ghost';
      } else {
        playToggleBtn.textContent = '🎮 나도 플레이어로 참여';
        playToggleBtn.className = 'online-btn small ghost';
      }
    } else {
      titleEl.textContent = '🌐 멍멍 축구 온라인 대기실';
      entryEl.classList.toggle('hidden', online.inLobby);
      lobbyEl.classList.toggle('hidden', !online.inLobby);
      studentRosterWrap.classList.remove('hidden');
    }
  }

  open() {
    if (this.onOpenLobby) this.onOpenLobby();
    online.connect();
    this.root.classList.remove('hidden');
    this.inMatchedView = false;
    this.syncView();
    this.showMsg('');
    if (online.lobbyState) this.renderLobby(online.lobbyState);
  }

  hide() {
    this.root.classList.add('hidden');
  }

  showMsg(text, isError = false) {
    const el = this.root.querySelector('#online-msg');
    if (!text) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    el.textContent = text;
    el.classList.remove('hidden');
    el.classList.toggle('error', isError);
  }

  showMatchedPreview({ match, mySide }) {
    this.root.classList.remove('hidden');
    this.inMatchedView = true;
    this.syncView();
    const vsBox = this.root.querySelector('#matched-vs-box');
    const meta = this.root.querySelector('#matched-meta');
    vsBox.innerHTML =
      '<div class="m-team blue' + (mySide === 'blue' ? ' me' : '') + '">' +
        '<div class="m-side">1P BLUE (왼쪽)</div>' +
        '<div class="m-name">' + esc(match.blue.nickname) + '</div>' +
        '<div class="m-breed">' + this.breedLabel(match.blue.breed) + '</div>' +
      '</div>' +
      '<div class="online-vs">VS</div>' +
      '<div class="m-team red' + (mySide === 'red' ? ' me' : '') + '">' +
        '<div class="m-side">2P RED (오른쪽)</div>' +
        '<div class="m-name">' + esc(match.red.nickname) + '</div>' +
        '<div class="m-breed">' + this.breedLabel(match.red.breed) + '</div>' +
      '</div>';

    meta.textContent =
      (match.type === 'pvp' ? '실시간 1:1 PvP 대전' : 'VS AI 대전 (' + DIFF_LABELS[match.aiDifficulty] + ')') +
      ' · 경기장: ' + (STADIUM_LABELS[match.stadiumId] || match.stadiumId) +
      ' · 공: ' + (BALL_LABELS[match.ballSkin] || match.ballSkin);
  }

  renderLobby(st) {
    if (!st) return;
    const waitingHumans = st.players.filter((p) => p.status === 'lobby');
    const readyHumans = waitingHumans.filter((p) => p.ready);
    const notReadyHumans = waitingHumans.filter((p) => !p.ready);
    const totalReady = readyHumans.length + st.aiSlots.length;
    const isEven = totalReady >= 2 && totalReady % 2 === 0;
    const isOdd = totalReady > 0 && totalReady % 2 !== 0;

    // 1. 학생 대기실 갱신
    const ruleEl = this.root.querySelector('#lobby-rule-pill');
    if (ruleEl) {
      ruleEl.textContent =
        '경기장: ' + (STADIUM_LABELS[st.settings.stadiumId] || st.settings.stadiumId) +
        ' · 공: ' + (BALL_LABELS[st.settings.ballSkin] || st.settings.ballSkin);
    }

    const me = this.getMe();
    if (me) {
      this.root.querySelectorAll('#lobby-breed-btns [data-breed]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.breed === me.breed);
        btn.disabled = me.ready;
      });
      const readyBtn = this.root.querySelector('#btn-toggle-ready');
      readyBtn.textContent = me.ready ? '⏳ 준비 취소' : '✅ 준비 완료';
      readyBtn.classList.toggle('is-ready', me.ready);
    }

    const statsEl = this.root.querySelector('#roster-stats');
    statsEl.textContent =
      '대기 ' + waitingHumans.length + '명 · 준비 완료 ' + readyHumans.length + '명' +
      (st.aiSlots.length > 0 ? ' + 🤖 AI ' + st.aiSlots.length + '팀' : '');

    const rosterEl = this.root.querySelector('#lobby-roster');
    const allCards = [...readyHumans, ...notReadyHumans, ...st.aiSlots, ...st.players.filter((p) => p.status === 'playing')];
    if (allCards.length === 0) {
      rosterEl.innerHTML = '<div class="roster-empty">아직 대기실에 입장한 참가자가 없습니다.</div>';
    } else {
      rosterEl.innerHTML = allCards.map((u) => {
        const isMe = u.id === online.myId;
        const badgeClass = u.status === 'playing' ? 'playing' : u.ready ? 'ready' : 'waiting';
        const badgeText = u.status === 'playing' ? '⚽ 경기 중' : u.ready ? '✅ 준비 완료' : '⏳ 팀 선택 중';
        return (
          '<div class="roster-card' + (isMe ? ' is-me' : '') + (u.isAI ? ' is-ai' : '') + '">' +
            '<div class="rc-name">' + esc(u.nickname) + (isMe ? ' (나)' : '') + '</div>' +
            '<div class="rc-breed">' + this.breedLabel(u.breed) + '</div>' +
            '<span class="slot-state ' + badgeClass + '">' + badgeText + '</span>' +
          '</div>'
        );
      }).join('');
    }

    // 2. 관리자 관제 대시보드 갱신
    if (online.isAdmin) {
      // 대형 인원 요약 배너
      const sumEl = this.root.querySelector('#admin-count-summary');
      const statusTag =
        totalReady === 0
          ? '참가자 대기 중'
          : isEven
          ? '짝수 매칭 가능 ✅'
          : '홀수 ⚠️ [AI 1팀 추가] 필요';
      sumEl.textContent =
        '준비 ' + readyHumans.length + '명 + AI ' + st.aiSlots.length + '팀 = 총 ' + totalReady + '명  ·  ' + statusTag;
      sumEl.className = 'admin-summary-banner ' + (isEven ? 'ok' : isOdd ? 'warn' : 'idle');

      // 설정 버튼 active 상태
      this.root.querySelectorAll('[data-astadium]').forEach((b) => b.classList.toggle('active', b.dataset.astadium === st.settings.stadiumId));
      this.root.querySelectorAll('[data-aball]').forEach((b) => b.classList.toggle('active', b.dataset.aball === st.settings.ballSkin));
      this.root.querySelectorAll('[data-adiff]').forEach((b) => b.classList.toggle('active', b.dataset.adiff === st.settings.aiDifficulty));

      // 제안 ②: 홀수·짝수 시각 가이드 강조
      const addAiBtn = this.root.querySelector('#btn-admin-add-ai');
      const delAiBtn = this.root.querySelector('#btn-admin-del-ai');
      const startBtn = this.root.querySelector('#btn-admin-start');
      const resetBtn = this.root.querySelector('#btn-admin-reset');

      addAiBtn.classList.toggle('pulse-guide', isOdd);
      startBtn.classList.toggle('ready-glow', isEven);
      startBtn.classList.toggle('dimmed-start', !isEven);
      delAiBtn.disabled = st.aiSlots.length === 0;
      resetBtn.disabled = st.activeMatches.length === 0;

      // 제안 ①: 대기실 참가자 현황 (준비 완료 / 팀 선택 중 그룹 분리 + ✕ 내보내기)
      this.root.querySelector('#admin-waiting-stats').textContent =
        '준비 ' + readyHumans.length + ' · 미준비 ' + notReadyHumans.length + (st.aiSlots.length ? ' · AI ' + st.aiSlots.length : '');

      const groupsEl = this.root.querySelector('#admin-roster-groups');
      if (waitingHumans.length === 0 && st.aiSlots.length === 0) {
        groupsEl.innerHTML = '<div class="dash-empty">현재 대기 중인 학생이 없습니다.</div>';
      } else {
        let gHtml = '';

        // 준비 완료 + AI 그룹
        const readyList = [...readyHumans, ...st.aiSlots];
        if (readyList.length > 0) {
          gHtml += '<div class="group-label ready">✅ 준비 완료 (' + readyList.length + ')</div>';
          gHtml += '<div class="admin-mini-grid">' + readyList.map((u) => {
            const actionBtn = u.isAI
              ? '<button class="kick-x-btn" data-remove-ai="1" title="AI 제거" type="button">✕</button>'
              : '<button class="kick-x-btn" data-kick="' + esc(u.id) + '" data-name="' + esc(u.nickname) + '" title="대기실에서 내보내기" type="button">✕</button>';
            return (
              '<div class="admin-student-card ' + (u.isAI ? 'ai' : 'ready') + '">' +
                actionBtn +
                '<div class="asc-name">' + esc(u.nickname) + '</div>' +
                '<div class="asc-breed">' + this.breedLabel(u.breed) + '</div>' +
              '</div>'
            );
          }).join('') + '</div>';
        }

        // 미준비 (팀 선택 중) 그룹
        if (notReadyHumans.length > 0) {
          gHtml += '<div class="group-label waiting">⏳ 팀 선택 중 · 미준비 (' + notReadyHumans.length + ')</div>';
          gHtml += '<div class="admin-mini-grid">' + notReadyHumans.map((u) =>
            '<div class="admin-student-card waiting">' +
              '<button class="kick-x-btn" data-kick="' + esc(u.id) + '" data-name="' + esc(u.nickname) + '" title="대기실에서 내보내기" type="button">✕</button>' +
              '<div class="asc-name">' + esc(u.nickname) + '</div>' +
              '<div class="asc-breed">' + this.breedLabel(u.breed) + '</div>' +
            '</div>'
          ).join('') + '</div>';
        }

        groupsEl.innerHTML = gHtml;
      }

      // 진행 중 경기 & 최근 결과 상시 보드
      this.root.querySelector('#admin-match-stats').textContent = st.activeMatches.length + '경기 진행 중';
      const liveEl = this.root.querySelector('#admin-live-board');
      if (st.activeMatches.length === 0 && st.matchHistory.length === 0) {
        liveEl.innerHTML = '<div class="dash-empty">현재 진행 중인 경기가 없습니다.<br/>준비 완료된 학생이 모이면 랜덤 매칭을 시작하세요.</div>';
      } else {
        let html = '';
        if (st.activeMatches.length > 0) {
          html += '<div class="live-title">⚽ 진행 중 경기 (' + st.activeMatches.length + ')</div>';
          html += st.activeMatches.map((m) =>
            '<div class="live-row">' +
              '<span class="lr-blue">' + esc(m.blue.nickname) + ' (' + this.breedLabel(m.blue.breed) + ')</span>' +
              ' <strong>VS</strong> ' +
              '<span class="lr-red">' + esc(m.red.nickname) + ' (' + this.breedLabel(m.red.breed) + ')</span>' +
              ' <em class="lr-stad">[' + (STADIUM_LABELS[m.stadiumId] || m.stadiumId) + ']</em>' +
            '</div>'
          ).join('');
        }
        if (st.matchHistory.length > 0) {
          html += '<div class="live-title" style="margin-top:10px;">🏆 최근 완료 결과</div>';
          html += st.matchHistory.slice(0, 6).map((h) =>
            '<div class="live-row done">' + esc(h.time) + ' · ' + esc(h.blueName) + ' ' + h.blueScore + ' : ' + h.redScore + ' ' + esc(h.redName) + '</div>'
          ).join('');
        }
        liveEl.innerHTML = html;
      }
    }
  }
}
