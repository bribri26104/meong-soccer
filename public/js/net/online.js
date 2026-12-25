export class OnlineClient {
  constructor() {
    this.socket = null;
    this.connected = false;
    this.myId = null;
    this.isAdmin = false;
    this.adminPassword = null;
    this.inLobby = false;
    this.myNickname = null;
    this.myBreed = 'jindo';
    this.lobbyState = null;
    this.activeMatch = null;
    this.myRole = null; // 'host' | 'guest'
    this.mySide = null; // 'blue' | 'red'
    this.listeners = {};
  }

  on(event, fn) {
    if (!this.listeners[event]) this.listeners[event] = [];
    this.listeners[event].push(fn);
  }

  emitLocal(event, data) {
    (this.listeners[event] || []).forEach((fn) => fn(data));
  }

  connect() {
    if (this.socket) return;
    if (typeof window.io !== 'function') {
      this.emitLocal('error', 'Socket.IO를 불러오지 못했습니다. 서버를 재시작해 주세요.');
      return;
    }

    this.socket = window.io({ transports: ['websocket', 'polling'] });

    this.socket.on('connect', () => {
      this.connected = true;
      this.myId = this.socket.id;
      if (this.isAdmin && this.adminPassword) {
        this.socket.emit('admin_auth', { password: this.adminPassword }, () => {});
      }
      if (this.inLobby && this.myNickname && !this.activeMatch) {
        this.socket.emit('join_lobby', { nickname: this.myNickname, breed: this.myBreed || 'jindo' }, () => {});
      }
      this.emitLocal('connection', { connected: true });
    });

    this.socket.on('disconnect', () => {
      this.connected = false;
      this.emitLocal('connection', { connected: false });
    });

    this.socket.on('lobby_state', (st) => {
      this.lobbyState = st;
      this.emitLocal('lobby_state', st);
    });

    this.socket.on('match_assigned', (payload) => {
      this.activeMatch = payload.match;
      this.myRole = payload.myRole;
      this.mySide = payload.mySide;
      this.emitLocal('match_assigned', payload);
    });

    this.socket.on('force_lobby', (info) => {
      this.activeMatch = null;
      this.myRole = null;
      this.mySide = null;
      this.emitLocal('force_lobby', info);
    });

    this.socket.on('opponent_left', (info) => {
      this.activeMatch = null;
      this.myRole = null;
      this.mySide = null;
      this.emitLocal('opponent_left', info);
    });

    this.socket.on('kicked_by_admin', (info) => {
      this.inLobby = false;
      this.activeMatch = null;
      this.myRole = null;
      this.mySide = null;
      this.emitLocal('kicked_by_admin', info);
    });

    this.socket.on('guest_input', (pkt) => this.emitLocal('guest_input', pkt));
    this.socket.on('state_sync', (snap) => this.emitLocal('state_sync', snap));
    this.socket.on('fx_event', (evt) => this.emitLocal('fx_event', evt));
    this.socket.on('match_finished', (info) => this.emitLocal('match_finished', info));
  }

  isPvpMatch() {
    return Boolean(this.activeMatch && this.activeMatch.type === 'pvp');
  }
  isHost() { return this.myRole === 'host'; }
  isGuest() { return this.myRole === 'guest'; }

  joinLobby(nickname, breed, cb) {
    this.connect();
    if (!this.socket) return;
    this.myNickname = nickname;
    this.myBreed = breed || 'jindo';
    this.socket.emit('join_lobby', { nickname, breed }, (res) => {
      if (res && res.ok) {
        this.inLobby = true;
        this.myId = res.id;
      }
      if (cb) cb(res || { ok: false, error: '입장에 실패했습니다.' });
    });
  }

  updatePlayer(patch) {
    if (patch && patch.breed) this.myBreed = patch.breed;
    if (this.socket && this.inLobby) this.socket.emit('update_player', patch);
  }

  leaveLobby() {
    if (this.socket) this.socket.emit('leave_lobby');
    this.inLobby = false;
    this.activeMatch = null;
    this.myRole = null;
    this.mySide = null;
  }

  returnToLobby() {
    if (this.socket) this.socket.emit('return_to_lobby');
    this.activeMatch = null;
    this.myRole = null;
    this.mySide = null;
  }

  authAdmin(password, cb) {
    this.connect();
    if (!this.socket) return;
    this.socket.emit('admin_auth', { password }, (res) => {
      if (res && res.ok) {
        this.isAdmin = true;
        this.adminPassword = password;
      }
      if (cb) cb(res || { ok: false, error: '인증에 실패했습니다.' });
    });
  }

  adminUpdateSettings(patch) {
    if (this.socket && this.isAdmin) this.socket.emit('admin_update_settings', patch);
  }

  adminAddAI() {
    if (this.socket && this.isAdmin) this.socket.emit('admin_add_ai', {});
  }

  adminRemoveAI() {
    if (this.socket && this.isAdmin) this.socket.emit('admin_remove_ai');
  }

  adminKickPlayer(playerId) {
    if (this.socket && this.isAdmin && playerId) {
      this.socket.emit('admin_kick_player', { playerId });
    }
  }

  adminStartRandomMatch(cb) {
    if (this.socket && this.isAdmin) {
      this.socket.emit('admin_start_random_match', {}, (res) => cb && cb(res));
    }
  }

  adminResetMatches() {
    if (this.socket && this.isAdmin) this.socket.emit('admin_reset_matches');
  }

  reportMatchResult(data) {
    if (this.socket) this.socket.emit('report_match_result', data);
  }

  sendGuestInput(pkt) {
    if (this.socket && this.isPvpMatch() && this.isGuest()) this.socket.emit('guest_input', pkt);
  }

  sendStateSync(snap) {
    if (this.socket && this.isPvpMatch() && this.isHost()) (this.socket.volatile || this.socket).emit('state_sync', snap);
  }

  sendFxEvent(evt) {
    if (this.socket && this.isPvpMatch() && this.isHost()) this.socket.emit('fx_event', evt);
  }
}

export const online = new OnlineClient();
