import { CONFIG } from '../config.js';

const TOURNAMENT_STAGES = [
  { round: 1, title: '1차전 (예선)', stadiumId: 'grass', ballSkin: 'classic', difficulty: 'easy', duration: 120 },
  { round: 2, title: '2차전 (준결승)', stadiumId: 'snow', ballSkin: 'bone', difficulty: 'normal', duration: 120 },
  { round: 3, title: '결승전 (챔피언십)', stadiumId: 'final', ballSkin: 'gold', difficulty: 'hard', duration: 150 },
];

export class MatchManager {
  constructor() {
    this.mode = 'practice'; // 'practice' | 'tournament'
    this.phase = 'MENU';    // 'MENU' | 'KICKOFF' | 'PLAY' | 'GOAL' | 'GOLDEN_GOAL_INTRO' | 'FULLTIME'
    this.phaseTimer = 0;

    this.playerBreed = 'jindo';
    this.opponentBreed = 'husky';
    this.stadiumId = 'grass';
    this.ballSkin = 'classic';
    this.difficulty = 'normal';
    this.matchDuration = 120;

    this.score = { blue: 0, red: 0 };
    this.timeLeft = 120;
    this.isGoldenGoal = false;
    this.lastScorerTeam = null;
    this.winner = null; // 'blue' | 'red'

    this.tournament = null;
  }

  // 두 팀 색상이 겹치지 않도록 CONFIG.TEAMS 동적 세팅
  applyTeamConfigs(blueBreedId, redBreedId) {
    const b = CONFIG.BREEDS[blueBreedId];
    const r = CONFIG.BREEDS[redBreedId];

    const useAway = blueBreedId === redBreedId;

    CONFIG.TEAMS.blue = {
      breedId: b.id,
      name: b.name,
      shortName: b.shortName,
      color: b.color,
      gkColor: b.gkColor,
      earColor: b.earColor,
      earStyle: b.earStyle,
      stats: { ...b.stats },
      attackDir: 1,
    };

    CONFIG.TEAMS.red = {
      breedId: r.id,
      name: r.name,
      shortName: r.shortName,
      color: useAway ? r.awayColor : r.color,
      gkColor: r.gkColor,
      earColor: r.earColor,
      earStyle: r.earStyle,
      stats: { ...r.stats },
      attackDir: -1,
    };
  }

  startPractice({ playerBreed, opponentBreed, stadiumId, ballSkin, difficulty, duration }) {
    this.isOnline = false;
    this.mode = 'practice';
    this.tournament = null;
    this.playerBreed = playerBreed;
    this.opponentBreed = opponentBreed;
    this.stadiumId = stadiumId;
    this.ballSkin = ballSkin;
    this.difficulty = difficulty;
    this.matchDuration = duration;

    this.beginMatch();
  }

  initTournament(playerBreed) {
    this.mode = 'tournament';
    this.playerBreed = playerBreed;

    // 선택한 견종을 제외한 나머지 3팀을 3연전 상대로 배치
    const allIds = Object.keys(CONFIG.BREEDS);
    const others = allIds.filter((id) => id !== playerBreed);
    for (let i = others.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [others[i], others[j]] = [others[j], others[i]];
    }

    this.tournament = {
      playerBreed,
      currentIndex: 0,
      rounds: TOURNAMENT_STAGES.map((stage, idx) => ({
        ...stage,
        opponentBreed: others[idx],
        completed: false,
        won: false,
        scoreText: '',
      })),
      champion: false,
    };
  }

  startCurrentTournamentRound() {
    this.isOnline = false;
    if (!this.tournament) return;
    const r = this.tournament.rounds[this.tournament.currentIndex];
    this.opponentBreed = r.opponentBreed;
    this.stadiumId = r.stadiumId;
    this.ballSkin = r.ballSkin;
    this.difficulty = r.difficulty;
    this.matchDuration = r.duration;
    this.beginMatch();
  }

  beginMatch() {
    const st = CONFIG.STADIUMS[this.stadiumId];
    if (st && st.pitch) {
      CONFIG.PITCH.top = st.pitch.top;
      CONFIG.PITCH.bottom = st.pitch.bottom;
      CONFIG.PITCH.topLeft = st.pitch.topLeft;
      CONFIG.PITCH.bottomLeft = st.pitch.bottomLeft;
      CONFIG.PITCH.topRight = st.pitch.topRight;
      CONFIG.PITCH.bottomRight = st.pitch.bottomRight;
      CONFIG.PITCH.goalCenterY = st.pitch.goalCenterY;
      CONFIG.PITCH.left = Math.round(CONFIG.PITCH.getLeftX(st.pitch.goalCenterY));
      CONFIG.PITCH.right = Math.round(CONFIG.PITCH.getRightX(st.pitch.goalCenterY));
    }
    if (st && st.goal) {
      CONFIG.GOAL.halfHeight = st.goal.halfHeight;
      CONFIG.GOAL.heightZ = st.goal.heightZ;
      CONFIG.GOAL.depth = st.goal.depth;
    }
    this.applyTeamConfigs(this.playerBreed, this.opponentBreed);
    this.score = { blue: 0, red: 0 };
    this.timeLeft = this.matchDuration;
    this.isGoldenGoal = false;
    this.lastScorerTeam = null;
    this.winner = null;
    this.phase = 'KICKOFF';
    this.phaseTimer = 1.8;
  }

  onGoalScored(team) {
    this.score[team] += 1;
    this.lastScorerTeam = team;
    this.phase = 'GOAL';
    this.phaseTimer = 2.2;
  }

  // 반환값: 'RESET_KICKOFF' | 'FINISH_MATCH' | null
  update(dt) {
    if (this.phase === 'MENU' || this.phase === 'FULLTIME') return null;

    if (this.phase === 'KICKOFF') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phase = 'PLAY';
      }
      return null;
    }

    if (this.phase === 'GOAL') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        if (this.isGoldenGoal) {
          this.concludeMatch();
          return 'FINISH_MATCH';
        }
        this.phase = 'KICKOFF';
        this.phaseTimer = 1.4;
        return 'RESET_KICKOFF';
      }
      return null;
    }

    if (this.phase === 'GOLDEN_GOAL_INTRO') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phase = 'KICKOFF';
        this.phaseTimer = 1.4;
        return 'RESET_KICKOFF';
      }
      return null;
    }

    // PLAY 상태
    if (!this.isGoldenGoal) {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      if (this.timeLeft <= 0) {
        if (this.score.blue === this.score.red) {
          this.isGoldenGoal = true;
          this.phase = 'GOLDEN_GOAL_INTRO';
          this.phaseTimer = 2.4;
          return null;
        }
        this.concludeMatch();
        return 'FINISH_MATCH';
      }
    }

    return null;
  }

  concludeMatch() {
    this.phase = 'FULLTIME';
    this.winner = this.score.blue >= this.score.red ? 'blue' : 'red';

    if (this.mode === 'tournament' && this.tournament) {
      const roundObj = this.tournament.rounds[this.tournament.currentIndex];
      const won = this.winner === 'blue';
      roundObj.completed = true;
      roundObj.won = won;
      roundObj.scoreText = `${this.score.blue} : ${this.score.red}`;

      if (won) {
        if (this.tournament.currentIndex === this.tournament.rounds.length - 1) {
          this.tournament.champion = true;
        } else {
          this.tournament.currentIndex += 1;
        }
      }
    }
  }

  getRoundLabel() {
    if (this.isOnline) return '';
    if (this.mode === 'tournament' && this.tournament) {
      const idx = Math.min(this.tournament.currentIndex, this.tournament.rounds.length - 1);
      // 경기 중에는 아직 완료되지 않은 현재 라운드 표기
      const activeRound =
        this.tournament.rounds.find((r) => !r.completed) || this.tournament.rounds[idx];
      return activeRound.title;
    }
    return `연습 경기 · ${CONFIG.DIFFICULTIES[this.difficulty].name}`;
  }
  startOnlineMatch(opts = {}) {
    this.mode = 'practice';
    this.tournament = null;
    this.isOnline = true;
    this.onlineType = opts.matchType || 'pvp';
    this.blueNickname = opts.blueName || '';
    this.redNickname = opts.redName || '';
    this.playerBreed = opts.blueBreed || 'jindo';
    this.opponentBreed = opts.redBreed || 'husky';
    this.stadiumId = opts.stadiumId || 'grass';
    this.ballSkin = opts.ballSkin || 'classic';
    this.difficulty = opts.difficulty || 'normal';
    this.matchDuration = opts.duration || 120;

    this.beginMatch();
  }

}
