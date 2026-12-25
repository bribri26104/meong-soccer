// 경기장 3종 + 4견종 스프라이트 8장 로더 (크로마키 자동 투명화 + 한글/영문 파일명 자동 대응)
const STADIUM_FILES = {
  grass: ['grass.png', '잔디 축구장.png'],
  snow:  ['snow.png', '눈내린 축구장.png'],
  final: ['final.png', '야간 실내 축구장.png'],
};

const SPRITE_FILES = {
  jindo: {
    field:   ['jindo_field.png', '진돗개팀1.png'],
    special: ['jindo_special.png', '진돗개팀2.png'],
  },
  husky: {
    field:   ['husky_field.png', '시베리안허스키팀1.png'],
    special: ['husky_special.png', '시베리안허스키팀2.png'],
  },
  corgi: {
    field:   ['corgi_field.png', '웰시코기팀1.png'],
    special: ['corgi_special.png', '웰시코기팀2.png'],
  },
  maltese: {
    field:   ['maltese_field.png', '말티즈팀1.png'],
    special: ['maltese_special.png', '말티즈팀2.png'],
  },
};

function loadFirstAvailable(basePath, candidates) {
  return new Promise((resolve) => {
    let idx = 0;
    const tryNext = () => {
      if (idx >= candidates.length) {
        resolve(null);
        return;
      }
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => {
        idx++;
        tryNext();
      };
      img.src = basePath + encodeURI(candidates[idx]);
    };
    tryNext();
  });
}

// 순수 초록(#00FF00) 배경 투명화 + 외곽 녹색 테두리(헤일로) 정리
function processChromaKey(img) {
  const off = document.createElement('canvas');
  off.width = img.naturalWidth || img.width;
  off.height = img.naturalHeight || img.height;
  const octx = off.getContext('2d', { willReadFrequently: true });
  octx.drawImage(img, 0, 0);

  const imgData = octx.getImageData(0, 0, off.width, off.height);
  const d = imgData.data;

  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const a = d[i + 3];
    if (a === 0) continue;

    const maxRB = r > b ? r : b;
    const excess = g - maxRB;

    if (g > 90 && excess > 48) {
      d[i + 3] = 0;
    } else if (g > 65 && excess > 16) {
      const ratio = (excess - 16) / 32;
      d[i + 3] = Math.max(0, Math.round(a * (1 - ratio)));
      d[i + 1] = Math.min(g, maxRB + 10);
    }
  }

  octx.putImageData(imgData, 0, 0);
  return off;
}

class AssetManager {
  constructor() {
    this.stadiums = {};
    this.sprites = {};
    this.loaded = false;
  }

  async loadAll() {
    const tasks = [];

    for (const key of Object.keys(STADIUM_FILES)) {
      tasks.push(
        loadFirstAvailable('./assets/stadiums/', STADIUM_FILES[key]).then((img) => {
          if (img) this.stadiums[key] = img;
        })
      );
    }

    for (const breed of Object.keys(SPRITE_FILES)) {
      this.sprites[breed] = { field: null, special: null };
      for (const sheetType of ['field', 'special']) {
        tasks.push(
          loadFirstAvailable('./assets/sprites/', SPRITE_FILES[breed][sheetType]).then((img) => {
            if (img) {
              this.sprites[breed][sheetType] = {
                canvas: processChromaKey(img),
                cols: 4,
                rows: sheetType === 'field' ? 6 : 5,
              };
            }
          })
        );
      }
    }

    await Promise.all(tasks);
    this.loaded = true;
    console.log('🎨 에셋 로드 완료:', {
      stadiums: Object.keys(this.stadiums),
      sprites: Object.keys(this.sprites).filter((k) => this.sprites[k].field),
    });
  }

  getStadium(id) {
    return this.stadiums[id] || null;
  }

  getSpriteSheet(breedId, sheetType) {
    return this.sprites[breedId] ? this.sprites[breedId][sheetType] : null;
  }
}

export const assets = new AssetManager();
