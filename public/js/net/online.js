const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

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

    // WebRTC P2P 상태
    this.pc = null;
    this.dcFast = null;
    this.dcRel = null;
    this.p2pReady = false;
    this.p2pMode = 'relay'; // 'connecting' | 'p2p' | 'relay'
    this.p2pMatchId = null;
    this.pendingIce = [];
    this.p2pFallbackTimer = null;
    this.pingTimer = null;
    this.rttMs = null;
    this.fastSeqOut = 0;
    this.lastFastSeqIn = 0;
  }

  on(event, fn) {
    if (!this.listeners[event]) this.listeners[event] = [];
    this.listeners[event].push(fn);
  }

  emitLocal(event, data) {
    (this.listeners[event] || []).forEach((fn) => fn(data));
  }

  emitNetStatus() {
    this.emitLocal('net_status', {
      mode: this.p2pMode,
      p2pReady: this.p2pReady,
      rttMs: this.rttMs,
    });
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
      this.closeWebRTC();
      this.activeMatch = payload.match;
      this.myRole = payload.myRole;
      this.mySide = payload.mySide;
      this.emitLocal('match_assigned', payload);
      if (this.isPvpMatch()) {
        this.startWebRTC(payload.match.matchId);
      }
    });

    this.socket.on('force_lobby', (info) => {
      this.closeWebRTC();
      this.activeMatch = null;
      this.myRole = null;
      this.mySide = null;
      this.emitLocal('force_lobby', info);
    });

    this.socket.on('opponent_left', (info) => {
      this.closeWebRTC();
      this.activeMatch = null;
      this.myRole = null;
      this.mySide = null;
      this.emitLocal('opponent_left', info);
    });

    this.socket.on('kicked_by_admin', (info) => {
      this.closeWebRTC();
      this.inLobby = false;
      this.activeMatch = null;
      this.myRole = null;
      this.mySide = null;
      this.emitLocal('kicked_by_admin', info);
    });

    this.socket.on('guest_input', (pkt) => this.emitLocal('guest_input', pkt));
    this.socket.on('state_sync', (snap) => this.emitLocal('state_sync', snap));
    this.socket.on('fx_event', (evt) => this.emitLocal('fx_event', evt));
    this.socket.on('match_finished', (info) => {
      this.closeWebRTC();
      this.emitLocal('match_finished', info);
    });

    this.socket.on('webrtc_signal', (sig) => {
      this.handleWebRTCSignal(sig);
    });
  }

  // ==================== WebRTC P2P 직접 연결 및 자동 폴백 ====================
  startWebRTC(matchId) {
    this.closeWebRTC();
    this.p2pMatchId = matchId;
    this.fastSeqOut = 0;
    this.lastFastSeqIn = 0;
    this.rttMs = null;

    if (typeof window.RTCPeerConnection !== 'function') {
      this.p2pMode = 'relay';
      this.emitNetStatus();
      this.startPingLoop();
      return;
    }

    try {
      const pc = new window.RTCPeerConnection({ iceServers: ICE_SERVERS });
      this.pc = pc;
      this.p2pMode = 'connecting';
      this.emitNetStatus();

      pc.onicecandidate = (e) => {
        if (e.candidate && this.socket && this.p2pMatchId === matchId) {
          this.socket.emit('webrtc_signal', { type: 'ice', candidate: e.candidate });
        }
      };

      pc.onconnectionstatechange = () => {
        if (this.pc !== pc) return;
        const st = pc.connectionState;
        if (st === 'failed' || st === 'disconnected' || st === 'closed') {
          this.fallbackToRelay();
        }
      };

      if (this.isHost()) {
        // UDP 유사 비신뢰 고속 채널 (스냅샷·연속 이동) + 신뢰 채널 (키 엣지·VFX·SFX)
        const dcFast = pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 });
        const dcRel = pc.createDataChannel('reliable', { ordered: true });
        this.bindDataChannel(dcFast, 'fast', matchId);
        this.bindDataChannel(dcRel, 'reliable', matchId);

        pc.createOffer()
          .then((offer) => pc.setLocalDescription(offer).then(() => offer))
          .then((offer) => {
            if (this.pc === pc && this.socket && this.p2pMatchId === matchId) {
              this.socket.emit('webrtc_signal', { type: 'offer', sdp: offer });
            }
          })
          .catch(() => this.fallbackToRelay());
      } else {
        pc.ondatachannel = (e) => {
          if (this.pc !== pc) return;
          const ch = e.channel;
          if (ch.label === 'fast') this.bindDataChannel(ch, 'fast', matchId);
          else if (ch.label === 'reliable') this.bindDataChannel(ch, 'reliable', matchId);
        };
      }

      // 7초 내 P2P 직결이 완료되지 않으면 방화벽 환경으로 판단하고 서버 중계 유지
      this.p2pFallbackTimer = setTimeout(() => {
        if (!this.p2pReady && this.p2pMatchId === matchId) {
          this.fallbackToRelay();
        }
      }, 7000);

      this.startPingLoop();
    } catch {
      this.fallbackToRelay();
    }
  }

  bindDataChannel(ch, kind, matchId) {
    if (kind === 'fast') this.dcFast = ch;
    else this.dcRel = ch;

    ch.onopen = () => {
      if (this.p2pMatchId !== matchId) return;
      if (this.dcFast && this.dcFast.readyState === 'open' && this.dcRel && this.dcRel.readyState === 'open') {
        if (this.p2pFallbackTimer) {
          clearTimeout(this.p2pFallbackTimer);
          this.p2pFallbackTimer = null;
        }
        this.p2pReady = true;
        this.p2pMode = 'p2p';
        this.emitNetStatus();
        this.sendPingNow();
      }
    };

    ch.onclose = () => {
      if (this.p2pMatchId === matchId && this.p2pReady) {
        this.fallbackToRelay();
      }
    };

    ch.onerror = () => {
      if (this.p2pMatchId === matchId && this.p2pReady) {
        this.fallbackToRelay();
      }
    };

    ch.onmessage = (e) => {
      if (this.p2pMatchId !== matchId) return;
      try {
        const msg = JSON.parse(e.data);
        this.handleP2PMessage(msg, kind);
      } catch {}
    };
  }

  async handleWebRTCSignal(sig) {
    if (!sig || !this.isPvpMatch()) return;
    if (sig.matchId && this.p2pMatchId && sig.matchId !== this.p2pMatchId) return;

    // 서버 중계 RTT 측정용 ping/pong
    if (sig.type === 'ping') {
      if (this.socket) this.socket.emit('webrtc_signal', { type: 'pong', ts: sig.ts });
      return;
    }
    if (sig.type === 'pong') {
      if (!this.p2pReady && typeof sig.ts === 'number') {
        this.rttMs = Math.max(1, Math.round(performance.now() - sig.ts));
        this.emitNetStatus();
      }
      return;
    }

    const pc = this.pc;
    if (!pc) return;

    try {
      if (sig.type === 'offer' && this.isGuest()) {
        await pc.setRemoteDescription(new window.RTCSessionDescription(sig.sdp));
        await this.flushPendingIce();
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (this.socket && this.pc === pc) {
          this.socket.emit('webrtc_signal', { type: 'answer', sdp: answer });
        }
      } else if (sig.type === 'answer' && this.isHost()) {
        if (pc.signalingState === 'have-local-offer') {
          await pc.setRemoteDescription(new window.RTCSessionDescription(sig.sdp));
          await this.flushPendingIce();
        }
      } else if (sig.type === 'ice' && sig.candidate) {
        if (pc.remoteDescription && pc.remoteDescription.type) {
          await pc.addIceCandidate(new window.RTCIceCandidate(sig.candidate));
        } else {
          this.pendingIce.push(sig.candidate);
        }
      }
    } catch {
      // 일부 ICE 후보 실패는 무시하고 다른 경로 시도
    }
  }

  async flushPendingIce() {
    if (!this.pc || !this.pendingIce.length) return;
    const list = this.pendingIce.splice(0);
    for (const cand of list) {
      try {
        await this.pc.addIceCandidate(new window.RTCIceCandidate(cand));
      } catch {}
    }
  }

  handleP2PMessage(msg, kind) {
    if (!msg || !msg.t) return;
    if (kind === 'fast' && typeof msg.q === 'number') {
      if (msg.q <= this.lastFastSeqIn) return;
      this.lastFastSeqIn = msg.q;
    }

    if (msg.t === 's') {
      this.emitLocal('state_sync', msg.d);
    } else if (msg.t === 'i') {
      this.emitLocal('guest_input', msg.d);
    } else if (msg.t === 'fx') {
      this.emitLocal('fx_event', msg.d);
    } else if (msg.t === 'ping') {
      this.sendOnChannel(this.dcRel, { t: 'pong', ts: msg.ts });
    } else if (msg.t === 'pong') {
      if (typeof msg.ts === 'number') {
        this.rttMs = Math.max(1, Math.round(performance.now() - msg.ts));
        this.emitNetStatus();
      }
    }
  }

  sendOnChannel(ch, obj, maxBuffered = 65536) {
    if (!ch || ch.readyState !== 'open') return false;
    if (ch.bufferedAmount > maxBuffered) return false;
    try {
      ch.send(JSON.stringify(obj));
      return true;
    } catch {
      return false;
    }
  }

  startPingLoop() {
    this.stopPingLoop();
    this.sendPingNow();
    this.pingTimer = setInterval(() => this.sendPingNow(), 1500);
  }

  stopPingLoop() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  sendPingNow() {
    if (!this.isPvpMatch()) return;
    const ts = performance.now();
    if (this.p2pReady && this.sendOnChannel(this.dcRel, { t: 'ping', ts })) return;
    if (this.socket && this.connected) {
      this.socket.emit('webrtc_signal', { type: 'ping', ts });
    }
  }

  fallbackToRelay() {
    if (this.p2pFallbackTimer) {
      clearTimeout(this.p2pFallbackTimer);
      this.p2pFallbackTimer = null;
    }
    this.p2pReady = false;
    this.p2pMode = 'relay';
    this.pendingIce = [];
    try { if (this.dcFast) this.dcFast.close(); } catch {}
    try { if (this.dcRel) this.dcRel.close(); } catch {}
    try { if (this.pc) this.pc.close(); } catch {}
    this.dcFast = null;
    this.dcRel = null;
    this.pc = null;
    this.emitNetStatus();
  }

  closeWebRTC() {
    this.stopPingLoop();
    if (this.p2pFallbackTimer) {
      clearTimeout(this.p2pFallbackTimer);
      this.p2pFallbackTimer = null;
    }
    this.p2pReady = false;
    this.p2pMode = 'relay';
    this.p2pMatchId = null;
    this.pendingIce = [];
    this.rttMs = null;
    try { if (this.dcFast) this.dcFast.close(); } catch {}
    try { if (this.dcRel) this.dcRel.close(); } catch {}
    try { if (this.pc) this.pc.close(); } catch {}
    this.dcFast = null;
    this.dcRel = null;
    this.pc = null;
  }

  // ==================== 기존 대기실 · 매칭 · 송신 API ====================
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
    this.closeWebRTC();
    if (this.socket) this.socket.emit('leave_lobby');
    this.inLobby = false;
    this.activeMatch = null;
    this.myRole = null;
    this.mySide = null;
  }

  returnToLobby() {
    this.closeWebRTC();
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
    if (!this.isPvpMatch() || !this.isGuest()) return;
    if (this.p2pReady) {
      const mustReliable = Boolean(pkt.reliable || (pkt.p && pkt.p.length) || (pkt.r && pkt.r.length));
      if (mustReliable) {
        if (this.sendOnChannel(this.dcRel, { t: 'i', d: pkt })) return;
      } else {
        this.fastSeqOut += 1;
        if (this.sendOnChannel(this.dcFast, { t: 'i', q: this.fastSeqOut, d: pkt }, 16384)) return;
      }
    }
    if (this.socket) this.socket.emit('guest_input', pkt);
  }

  sendStateSync(snap) {
    if (!this.isPvpMatch() || !this.isHost()) return;
    if (this.p2pReady) {
      this.fastSeqOut += 1;
      if (this.sendOnChannel(this.dcFast, { t: 's', q: this.fastSeqOut, d: snap }, 24576)) return;
    }
    if (this.socket) (this.socket.volatile || this.socket).emit('state_sync', snap);
  }

  sendFxEvent(evt) {
    if (!this.isPvpMatch() || !this.isHost()) return;
    if (this.p2pReady) {
      if (this.sendOnChannel(this.dcRel, { t: 'fx', d: evt })) return;
    }
    if (this.socket) this.socket.emit('fx_event', evt);
  }
}

export const online = new OnlineClient();
