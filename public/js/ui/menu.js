import { CONFIG } from '../config.js';

export class MenuUI {
  constructor(callbacks) {
    this.cb = callbacks;

    this.screens = {
      title: document.getElementById('screen-title'),
      practice: document.getElementById('screen-practice'),
      tournamentSelect: document.getElementById('screen-tournament-select'),
      bracket: document.getElementById('screen-bracket'),
      result: document.getElementById('screen-result'),
      pause: document.getElementById('screen-pause'),
    };

    this.practiceOpts = {
      playerBreed: 'jindo',
      opponentBreed: 'husky',
      stadiumId: 'grass',
      ballSkin: 'classic',
      difficulty: 'normal',
      duration: 120,
    };

    this.tournamentBreed = 'jindo';
    this.bindEvents();
    this.renderPracticeOptions();
    this.renderTournamentBreeds();
  }

  hideAll() {
    Object.values(this.screens).forEach((el) => el.classList.add('hidden'));
  }

  showScreen(name) {
    this.hideAll();
    if (this.screens[name]) this.screens[name].classList.remove('hidden');
  }

  bindEvents() {
    document.getElementById('btn-go-practice').onclick = () => this.showScreen('practice');
    document.getElementById('btn-go-tournament').onclick = () => this.showScreen('tournamentSelect');

    document.getElementById('btn-practice-back').onclick = () => this.showScreen('title');
    document.getElementById('btn-tournament-back').onclick = () => this.showScreen('title');
    document.getElementById('btn-bracket-home').onclick = () => this.cb.onReturnTitle();

    document.getElementById('btn-practice-start').onclick = () => {
      this.hideAll();
      this.cb.onStartPractice({ ...this.practiceOpts });
    };

    document.getElementById('btn-tournament-start').onclick = () => {
      this.cb.onInitTournament(this.tournamentBreed);
    };

    document.getElementById('btn-bracket-play').onclick = () => {
      this.hideAll();
      this.cb.onStartTournamentRound();
    };

    document.getElementById('btn-pause-resume').onclick = () => this.cb.onTogglePause();
    document.getElementById('btn-pause-restart').onclick = () => this.cb.onRestartMatch();
    document.getElementById('btn-pause-home').onclick = () => this.cb.onReturnTitle();
  }

  stars(n) {
    return '★'.repeat(n) + '☆'.repeat(5 - n);
  }

  createBreedCard(breed, isSelected, onClick) {
    const div = document.createElement('button');
    div.type = 'button';
    div.className = `breed-card${isSelected ? ' selected' : ''}`;
    div.innerHTML = `
      <div class="breed-top">
        <span class="breed-dot" style="background:${breed.color}"></span>
        <span class="breed-name">${breed.shortName}</span>
      </div>
      <div class="breed-tag">${breed.tag}</div>
      <div class="breed-special">${breed.specialName}</div>
      <div class="breed-stats">
        속도 ${this.stars(breed.uiStats.speed)}<br>
        파워 ${this.stars(breed.uiStats.shot)} · 패스 ${this.stars(breed.uiStats.pass)}
      </div>
    `;
    div.onclick = onClick;
    return div;
  }

  renderChipGroup(containerId, items, activeValue, onSelect) {
    const el = document.getElementById(containerId);
    el.innerHTML = '';
    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chip${item.value === activeValue ? ' selected' : ''}`;
      btn.textContent = item.label;
      btn.onclick = () => {
        onSelect(item.value);
        this.renderPracticeOptions();
      };
      el.appendChild(btn);
    }
  }

  renderPracticeOptions() {
    const breeds = Object.values(CONFIG.BREEDS);

    const pBox = document.getElementById('practice-player-breeds');
    pBox.innerHTML = '';
    breeds.forEach((b) => {
      pBox.appendChild(
        this.createBreedCard(b, this.practiceOpts.playerBreed === b.id, () => {
          this.practiceOpts.playerBreed = b.id;
          this.renderPracticeOptions();
        })
      );
    });

    const oBox = document.getElementById('practice-opponent-breeds');
    oBox.innerHTML = '';
    breeds.forEach((b) => {
      oBox.appendChild(
        this.createBreedCard(b, this.practiceOpts.opponentBreed === b.id, () => {
          this.practiceOpts.opponentBreed = b.id;
          this.renderPracticeOptions();
        })
      );
    });

    this.renderChipGroup(
      'practice-stadiums',
      Object.values(CONFIG.STADIUMS).map((s) => ({ value: s.id, label: s.name })),
      this.practiceOpts.stadiumId,
      (v) => (this.practiceOpts.stadiumId = v)
    );

    this.renderChipGroup(
      'practice-balls',
      Object.values(CONFIG.BALL_SKINS).map((b) => ({ value: b.id, label: b.name })),
      this.practiceOpts.ballSkin,
      (v) => (this.practiceOpts.ballSkin = v)
    );

    this.renderChipGroup(
      'practice-difficulty',
      Object.values(CONFIG.DIFFICULTIES).map((d) => ({ value: d.id, label: d.name })),
      this.practiceOpts.difficulty,
      (v) => (this.practiceOpts.difficulty = v)
    );

    this.renderChipGroup(
      'practice-duration',
      [
        { value: 90, label: '1분 30초' },
        { value: 120, label: '2분 (추천)' },
        { value: 180, label: '3분' },
      ],
      this.practiceOpts.duration,
      (v) => (this.practiceOpts.duration = v)
    );
  }

  renderTournamentBreeds() {
    const box = document.getElementById('tournament-player-breeds');
    box.innerHTML = '';
    Object.values(CONFIG.BREEDS).forEach((b) => {
      box.appendChild(
        this.createBreedCard(b, this.tournamentBreed === b.id, () => {
          this.tournamentBreed = b.id;
          this.renderTournamentBreeds();
        })
      );
    });
  }

  showBracket(tournament) {
    const playerName = CONFIG.BREEDS[tournament.playerBreed].shortName;
    document.getElementById('bracket-title').textContent = `🏆 ${playerName}팀의 멍 컵 3연전 대진표`;

    const container = document.getElementById('bracket-cards');
    container.innerHTML = '';

    tournament.rounds.forEach((r, idx) => {
      const opp = CONFIG.BREEDS[r.opponentBreed];
      const stadium = CONFIG.STADIUMS[r.stadiumId];
      const diff = CONFIG.DIFFICULTIES[r.difficulty];
      const isCurrent = idx === tournament.currentIndex && !tournament.champion;

      const card = document.createElement('div');
      card.className = `round-card${r.won ? ' won' : isCurrent ? ' active' : ''}`;
      card.innerHTML = `
        <div class="round-stage">${r.title}</div>
        <div class="round-matchup">${playerName} vs ${opp.shortName}</div>
        <div class="round-meta">🏟️ ${stadium.name}<br>🤖 난이도: ${diff.name}</div>
        <div class="round-status">
          ${r.won ? `✅ 승리 (${r.scoreText})` : isCurrent ? '▶ 다음 경기' : '🔒 대기 중'}
        </div>
      `;
      container.appendChild(card);
    });

    const playBtn = document.getElementById('btn-bracket-play');
    const cur = tournament.rounds[tournament.currentIndex];
    playBtn.textContent = `${cur.title} 출전! ⚽`;
    this.showScreen('bracket');
  }

  showResult(match) {
    const badge = document.getElementById('result-badge');
    const trophy = document.getElementById('result-trophy');
    const title = document.getElementById('result-title');
    const score = document.getElementById('result-score');
    const detail = document.getElementById('result-detail');
    const primaryBtn = document.getElementById('btn-result-primary');
    const secondaryBtn = document.getElementById('btn-result-secondary');

    const won = match.winner === 'blue';
    const blueName = CONFIG.TEAMS.blue.shortName;
    const redName = CONFIG.TEAMS.red.shortName;

    score.textContent = `${match.score.blue} : ${match.score.red}`;
    trophy.classList.add('hidden');

    if (match.mode === 'tournament' && match.tournament) {
      if (match.tournament.champion) {
        badge.textContent = 'CHAMPION!!';
        trophy.classList.remove('hidden');
        title.textContent = `🎉 ${blueName}팀 멍 컵 우승!`;
        detail.textContent = '3연전을 모두 승리하고 황금 뼈다귀와 챔피언 트로피를 거머쥐었습니다!';
        primaryBtn.textContent = '새 토너먼트 도전';
        primaryBtn.onclick = () => this.showScreen('tournamentSelect');
      } else if (won) {
        badge.textContent = 'ROUND CLEAR!';
        title.textContent = `${blueName}팀 승리!`;
        detail.textContent = `${redName}팀을 꺾고 다음 라운드에 진출했습니다!`;
        primaryBtn.textContent = '다음 대진표 보기 →';
        primaryBtn.onclick = () => this.showBracket(match.tournament);
      } else {
        badge.textContent = 'TOURNAMENT DEFEAT';
        title.textContent = '아쉬운 패배...';
        detail.textContent = `${redName}팀에게 패배했습니다. 현재 라운드에 다시 도전해 보세요!`;
        primaryBtn.textContent = '이 라운드 재도전 ⚽';
        primaryBtn.onclick = () => {
          this.hideAll();
          this.cb.onStartTournamentRound();
        };
      }
    } else {
      badge.textContent = match.isGoldenGoal ? 'GOLDEN GOAL FINISH' : 'PRACTICE RESULT';
      title.textContent = won ? `🎉 ${blueName}팀 승리!` : `💪 ${redName}팀 승리`;
      detail.textContent = `${blueName} vs ${redName} (${CONFIG.STADIUMS[match.stadiumId].name})`;
      primaryBtn.textContent = '같은 설정으로 재경기 ⚽';
      primaryBtn.onclick = () => {
        this.hideAll();
        this.cb.onRestartMatch();
      };
    }

    secondaryBtn.onclick = () => this.cb.onReturnTitle();
    this.showScreen('result');
  }

  setPauseVisible(visible) {
    if (visible) this.screens.pause.classList.remove('hidden');
    else this.screens.pause.classList.add('hidden');
  }
}