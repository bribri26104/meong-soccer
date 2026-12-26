const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 25000,
  pingTimeout: 60000,
});

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '1234';
const BREEDS = ['jindo', 'husky', 'corgi', 'maltese'];
const STADIUMS = ['grass', 'snow', 'final'];
const BALLS = ['classic', 'bone', 'gold'];

app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_req, res) => {
  res.json({ ok: true, players: players.size, matches: activeMatches.size });
});

const players = new Map();       // socket.id -> { id, nickname, breed, ready, status, matchId }
const aiSlots = [];              // [{ id, nickname, breed, ready: true, isAI: true }]
const activeMatches = new Map(); // matchId -> matchObj
const matchHistory = [];         // 최근 완료 경기 기록 (최대 20건)
let aiSeq = 1;
let matchSeq = 1;

const settings = {
  stadiumId: 'grass',
  ballSkin: 'classic',
  aiDifficulty: 'normal',
};

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function pickActual(val, list) {
  return val === 'random' ? list[Math.floor(Math.random() * list.length)] : val;
}

function getLobbyState() {
  return {
    settings: { ...settings },
    players: Array.from(players.values()).map((p) => ({
      id: p.id,
      nickname: p.nickname,
      breed: p.breed,
      ready: p.ready,
      status: p.status,
      matchId: p.matchId,
      isAI: false,
    })),
    aiSlots: aiSlots.map((a) => ({ ...a })),
    activeMatches: Array.from(activeMatches.values()),
    matchHistory: matchHistory.slice(0, 12),
  };
}

function broadcastLobby() {
  io.emit('lobby_state', getLobbyState());
}

function releasePlayerFromMatch(socket, reason = '상대방과의 연결이 끊어졌습니다.') {
  const p = players.get(socket.id);
  if (!p || !p.matchId) return;
  const match = activeMatches.get(p.matchId);
  const oldMatchId = p.matchId;
  p.matchId = null;
  p.status = 'lobby';
  p.ready = false;
  socket.leave(oldMatchId);

  if (!match) return;
  activeMatches.delete(oldMatchId);

  if (match.type === 'pvp') {
    const oppId = match.blue.id === socket.id ? match.red.id : match.blue.id;
    const opp = players.get(oppId);
    if (opp) {
      opp.matchId = null;
      opp.status = 'lobby';
      opp.ready = false;
      const oppSock = io.sockets.sockets.get(oppId);
      if (oppSock) oppSock.leave(oldMatchId);
      io.to(oppId).emit('opponent_left', { reason });
    }
  }
}

io.on('connection', (socket) => {
  socket.emit('lobby_state', getLobbyState());

  // 1. 학생 통합 대기실 입장
  socket.on('join_lobby', (payload = {}, ack) => {
    const raw = String(payload.nickname || '').trim().slice(0, 10);
    if (!raw) {
      if (typeof ack === 'function') ack({ ok: false, error: '닉네임을 입력해 주세요.' });
      return;
    }
    const breed = BREEDS.includes(payload.breed) ? payload.breed : 'jindo';
    const existing = players.get(socket.id);
    if (existing) {
      existing.nickname = raw;
      existing.breed = breed;
    } else {
      players.set(socket.id, {
        id: socket.id,
        nickname: raw,
        breed,
        ready: false,
        status: 'lobby',
        matchId: null,
      });
    }
    if (typeof ack === 'function') ack({ ok: true, id: socket.id });
    broadcastLobby();
  });

  // 2. 학생 팀 선택 / 준비 완료 토글
  socket.on('update_player', (payload = {}) => {
    const p = players.get(socket.id);
    if (!p || p.status !== 'lobby') return;
    if (payload.breed && BREEDS.includes(payload.breed)) p.breed = payload.breed;
    if (typeof payload.ready === 'boolean') p.ready = payload.ready;
    broadcastLobby();
  });

  // 3. 대기실 완전 퇴장
  socket.on('leave_lobby', () => {
    releasePlayerFromMatch(socket, '상대방이 경기를 나갔습니다.');
    players.delete(socket.id);
    broadcastLobby();
  });

  // 4. 관리자 인증
  socket.on('admin_auth', (payload = {}, ack) => {
    const pw = String(payload.password || '');
    if (pw === ADMIN_PASSWORD) {
      socket.data.isAdmin = true;
      if (typeof ack === 'function') ack({ ok: true });
      socket.emit('lobby_state', getLobbyState());
    } else {
      if (typeof ack === 'function') ack({ ok: false, error: '비밀번호가 올바르지 않습니다.' });
    }
  });

  // 5. 관리자 경기 옵션 변경 (경기장 / 축구공 / AI 난이도)
  socket.on('admin_update_settings', (payload = {}) => {
    if (!socket.data.isAdmin) return;
    if (['grass', 'snow', 'final', 'random'].includes(payload.stadiumId)) settings.stadiumId = payload.stadiumId;
    if (['classic', 'bone', 'gold', 'random'].includes(payload.ballSkin)) settings.ballSkin = payload.ballSkin;
    if (['easy', 'normal', 'hard'].includes(payload.aiDifficulty)) settings.aiDifficulty = payload.aiDifficulty;
    broadcastLobby();
  });

  // 6. 관리자 AI 1팀 추가 / 제거 (홀수 인원 보정)
  socket.on('admin_add_ai', (payload = {}) => {
    if (!socket.data.isAdmin) return;
    const breed = BREEDS.includes(payload.breed)
      ? payload.breed
      : BREEDS[Math.floor(Math.random() * BREEDS.length)];
    aiSlots.push({
      id: 'ai-' + aiSeq,
      nickname: '🤖 AI ' + aiSeq + '팀',
      breed,
      ready: true,
      isAI: true,
    });
    aiSeq++;
    broadcastLobby();
  });

  socket.on('admin_remove_ai', () => {
    if (!socket.data.isAdmin || aiSlots.length === 0) return;
    aiSlots.pop();
    broadcastLobby();
  });

  socket.on('admin_kick_player', (payload = {}) => {
    if (!socket.data.isAdmin) return;
    const targetId = String(payload.playerId || '');
    if (!targetId || !players.has(targetId)) return;
    const targetSock = io.sockets.sockets.get(targetId);
    if (targetSock) {
      releasePlayerFromMatch(targetSock, '관리자가 상대방을 대기실에서 내보냈습니다.');
    }
    players.delete(targetId);
    io.to(targetId).emit('kicked_by_admin', { reason: '관리자에 의해 대기실에서 퇴장되었습니다.' });
    broadcastLobby();
  });

  // 7. 관리자 일괄 랜덤 매칭 경기 시작
  socket.on('admin_start_random_match', (_payload, ack) => {
    if (!socket.data.isAdmin) {
      if (typeof ack === 'function') ack({ ok: false, error: '관리자 권한이 필요합니다.' });
      return;
    }

    const readyHumans = Array.from(players.values()).filter((p) => p.status === 'lobby' && p.ready);
    const totalCount = readyHumans.length + aiSlots.length;

    if (totalCount < 2) {
      if (typeof ack === 'function') ack({ ok: false, error: '준비 완료된 참가자가 최소 2명 이상이어야 합니다.' });
      return;
    }
    if (totalCount % 2 !== 0) {
      if (typeof ack === 'function') {
        ack({ ok: false, error: '준비 완료 인원이 홀수(' + totalCount + '명)입니다. [🤖 AI 1팀 추가]로 짝수를 맞춰 주세요.' });
      }
      return;
    }
    if (aiSlots.length > readyHumans.length) {
      if (typeof ack === 'function') ack({ ok: false, error: 'AI 팀이 준비 완료된 학생 수보다 많습니다. AI를 줄여 주세요.' });
      return;
    }

    const shuffledHumans = shuffle(readyHumans);
    const bots = [...aiSlots];
    aiSlots.length = 0;

    const createdMatches = [];

    // AI 슬롯이 있으면 학생과 1:1 우선 매칭 (AI끼리 매칭 방지)
    while (bots.length > 0 && shuffledHumans.length > 0) {
      const human = shuffledHumans.pop();
      const bot = bots.pop();
      const matchId = 'match-' + matchSeq++;
      const match = {
        matchId,
        type: 'ai',
        stadiumId: pickActual(settings.stadiumId, STADIUMS),
        ballSkin: pickActual(settings.ballSkin, BALLS),
        aiDifficulty: settings.aiDifficulty,
        blue: { id: human.id, nickname: human.nickname, breed: human.breed, isAI: false },
        red: { id: bot.id, nickname: bot.nickname, breed: bot.breed, isAI: true },
        status: 'playing',
        score: { blue: 0, red: 0 },
      };
      human.status = 'playing';
      human.matchId = matchId;
      human.ready = false;
      activeMatches.set(matchId, match);
      createdMatches.push(match);

      const hSock = io.sockets.sockets.get(human.id);
      if (hSock) hSock.join(matchId);
      io.to(human.id).emit('match_assigned', { match, myRole: 'host', mySide: 'blue' });
    }

    // 나머지 학생들은 무작위 1:1 PvP 매칭
    while (shuffledHumans.length >= 2) {
      const pBlue = shuffledHumans.pop();
      const pRed = shuffledHumans.pop();
      const matchId = 'match-' + matchSeq++;
      const match = {
        matchId,
        type: 'pvp',
        stadiumId: pickActual(settings.stadiumId, STADIUMS),
        ballSkin: pickActual(settings.ballSkin, BALLS),
        aiDifficulty: settings.aiDifficulty,
        blue: { id: pBlue.id, nickname: pBlue.nickname, breed: pBlue.breed, isAI: false },
        red: { id: pRed.id, nickname: pRed.nickname, breed: pRed.breed, isAI: false },
        status: 'playing',
        score: { blue: 0, red: 0 },
      };
      pBlue.status = 'playing';
      pBlue.matchId = matchId;
      pBlue.ready = false;
      pRed.status = 'playing';
      pRed.matchId = matchId;
      pRed.ready = false;
      activeMatches.set(matchId, match);
      createdMatches.push(match);

      const bSock = io.sockets.sockets.get(pBlue.id);
      const rSock = io.sockets.sockets.get(pRed.id);
      if (bSock) bSock.join(matchId);
      if (rSock) rSock.join(matchId);

      io.to(pBlue.id).emit('match_assigned', { match, myRole: 'host', mySide: 'blue' });
      io.to(pRed.id).emit('match_assigned', { match, myRole: 'guest', mySide: 'red' });
    }

    if (typeof ack === 'function') ack({ ok: true, count: createdMatches.length });
    broadcastLobby();
  });

  // 8. 관리자 전체 경기 초기화 (전원 대기실 복귀)
  socket.on('admin_reset_matches', () => {
    if (!socket.data.isAdmin) return;
    for (const [matchId, match] of activeMatches.entries()) {
      for (const side of [match.blue, match.red]) {
        if (!side.isAI) {
          const p = players.get(side.id);
          if (p) {
            p.status = 'lobby';
            p.matchId = null;
            p.ready = false;
          }
          const s = io.sockets.sockets.get(side.id);
          if (s) s.leave(matchId);
          io.to(side.id).emit('force_lobby', { reason: '관리자가 대기실로 복귀시켰습니다.' });
        }
      }
    }
    activeMatches.clear();
    broadcastLobby();
  });

  // 9. 경기 종료 후 대기실 복귀 & 결과 기록
  socket.on('return_to_lobby', () => {
    const p = players.get(socket.id);
    if (!p) return;
    if (p.matchId) {
      const m = activeMatches.get(p.matchId);
      if (m && m.status === 'playing') {
        releasePlayerFromMatch(socket, '상대방이 경기에서 나와 대기실로 돌아갔습니다.');
        broadcastLobby();
        return;
      }
      socket.leave(p.matchId);
      p.matchId = null;
    }
    p.status = 'lobby';
    p.ready = false;
    broadcastLobby();
  });

  // WebRTC P2P 시그널링 (SDP Offer/Answer, ICE 후보, 중계 RTT 측정)
  socket.on('webrtc_signal', (payload = {}) => {
    const p = players.get(socket.id);
    if (!p || !p.matchId) return;
    const match = activeMatches.get(p.matchId);
    if (!match || match.type !== 'pvp') return;
    const targetId = match.blue.id === socket.id ? match.red.id : match.blue.id;
    if (!targetId) return;
    io.to(targetId).emit('webrtc_signal', {
      ...payload,
      matchId: match.matchId,
    });
  });

  socket.on('report_match_result', (payload = {}) => {
    const p = players.get(socket.id);
    if (!p || !p.matchId) return;
    const match = activeMatches.get(p.matchId);
    if (!match) return;
    const blueScore = Number(payload.blueScore || 0);
    const redScore = Number(payload.redScore || 0);
    const winner = payload.winner || (blueScore > redScore ? 'blue' : redScore > blueScore ? 'red' : 'draw');
    match.score = { blue: blueScore, red: redScore };
    match.winner = winner;
    match.status = 'finished';

    // 경기 삭제 전에 서버가 1P·2P 양쪽 모두에게 종료 결과를 직접 송신
    const finishPayload = { matchId: match.matchId, blueScore, redScore, winner };
    if (match.blue && !match.blue.isAI) io.to(match.blue.id).emit('match_finished', finishPayload);
    if (match.red && !match.red.isAI) io.to(match.red.id).emit('match_finished', finishPayload);

    matchHistory.unshift({
      matchId: match.matchId,
      blueName: match.blue.nickname,
      redName: match.red.nickname,
      blueScore,
      redScore,
      winner,
      time: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
    });
    if (matchHistory.length > 20) matchHistory.length = 20;
    activeMatches.delete(match.matchId);
    broadcastLobby();
  });

  // 10. 4-2단계 실시간 1:1 경기 동기화 릴레이 채널
  socket.on('guest_input', (pkt) => {
    const p = players.get(socket.id);
    if (!p || !p.matchId) return;
    const match = activeMatches.get(p.matchId);
    if (!match || match.type !== 'pvp' || match.red.id !== socket.id) return;
    io.to(match.blue.id).emit('guest_input', pkt);
  });

  socket.on('state_sync', (snap) => {
    const p = players.get(socket.id);
    if (!p || !p.matchId) return;
    const match = activeMatches.get(p.matchId);
    if (!match || match.type !== 'pvp' || match.blue.id !== socket.id) return;
    io.to(match.red.id).emit('state_sync', snap);
  });

  socket.on('fx_event', (evt) => {
    const p = players.get(socket.id);
    if (!p || !p.matchId) return;
    const match = activeMatches.get(p.matchId);
    if (!match || match.type !== 'pvp' || match.blue.id !== socket.id) return;
    io.to(match.red.id).emit('fx_event', evt);
  });

  socket.on('disconnect', () => {
    releasePlayerFromMatch(socket, '상대방과의 연결이 끊어졌습니다.');
    players.delete(socket.id);
    broadcastLobby();
  });
});

server.listen(PORT, () => {
  console.log('⚽ 멍멍 축구 통합 대기실 서버 실행 중: http://localhost:' + PORT);
});
