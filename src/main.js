import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import {
  getAuth,
  signInAnonymously,
  signInWithCustomToken,
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  onSnapshot,
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
import { THEMES } from "./themes/index.js";

/*************************************************************************
 * 1. CONFIGURACIÓN DE FIREBASE (REGLAS OBLIGATORIAS 1, 2 Y 3)
 *************************************************************************/
const appId =
  typeof __app_id !== "undefined" ? __app_id : "marvel-guess-who-app";
let db = null;
let auth = null;
let currentUser = null;
let roomUnsubscribe = null;

async function initFirebase() {
  try {
    const firebaseConfig =
      typeof __firebase_config !== "undefined"
        ? JSON.parse(__firebase_config)
        : window.firebaseConfig;
    const requiredConfigFields = ["apiKey", "authDomain", "projectId", "appId"];
    if (
      !firebaseConfig ||
      !requiredConfigFields.every(
        (field) =>
          typeof firebaseConfig[field] === "string" &&
          firebaseConfig[field].trim(),
      )
    ) {
      setIconText(
        dom.firebaseStatusText,
        "warning",
        "Completa firebase-config.js (solo CPU)",
      );
      return;
    }
    const app = initializeApp(firebaseConfig);
    db = getFirestore(app);
    auth = getAuth(app);

    // Regla 3: Autenticar antes de cualquier operación Firestore
    if (typeof __initial_auth_token !== "undefined" && __initial_auth_token) {
      const cred = await signInWithCustomToken(auth, __initial_auth_token);
      currentUser = cred.user;
    } else {
      const cred = await signInAnonymously(auth);
      currentUser = cred.user;
    }
    setIconText(dom.firebaseStatusText, "check_circle", "Multijugador Online listo");
  } catch (err) {
    console.error("Error Firebase:", err);
    setIconText(
      dom.firebaseStatusText,
      "warning",
      `Error Firebase (${err.code || "configuración"})`,
    );
  }
}

function getRoomRef(code) {
  // Regla 1: Ruta estricta /artifacts/{appId}/public/data/{collectionName}
  return doc(db, "artifacts", appId, "public", "data", "marvel_rooms", code);
}

/*************************************************************************
 * 2. MOTOR DE SONIDO (WEB AUDIO API)
 *************************************************************************/
const SoundFX = (() => {
  let ctx = null;
  let muted = false;

  function ensureCtx() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ctx = new AC();
    }
    if (ctx && ctx.state === "suspended") ctx.resume();
  }

  function tone(freq, type, dur, vol = 0.11, delay = 0) {
    if (muted) return;
    try {
      ensureCtx();
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime + delay);
      gain.gain.setValueAtTime(vol, ctx.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(
        0.001,
        ctx.currentTime + delay + dur,
      );
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + dur);
    } catch (e) {}
  }

  return {
    toggleMute() {
      muted = !muted;
      return muted;
    },
    flip() {
      tone(310, "triangle", 0.08, 0.09);
      tone(460, "sine", 0.06, 0.06, 0.04);
    },
    notify() {
      tone(587, "sine", 0.12, 0.1);
      tone(880, "sine", 0.14, 0.1, 0.09);
    },
    yes() {
      tone(523, "sine", 0.13, 0.12);
      tone(659, "sine", 0.17, 0.12, 0.1);
    },
    no() {
      tone(250, "sawtooth", 0.13, 0.08);
      tone(185, "sawtooth", 0.18, 0.08, 0.11);
    },
    win() {
      [523, 659, 784, 1046].forEach((f, i) =>
        tone(f, "triangle", 0.2, 0.13, i * 0.1),
      );
    },
    lose() {
      [349, 311, 277, 220].forEach((f, i) =>
        tone(f, "sawtooth", 0.2, 0.09, i * 0.12),
      );
    },
  };
})();

/*************************************************************************
 * 4. REGISTRO DE TEMÁTICAS, RETRATOS Y SVG DE RESPALDO
 *************************************************************************/
const CATEGORY_SETS = Object.fromEntries(THEMES.map((theme) => [theme.id, theme]));
let activeCategoryId = "marvel";
let CHARACTERS = CATEGORY_SETS.marvel.characters;
let QUESTIONS = CATEGORY_SETS.marvel.questions;
let CHARACTER_COUNT = CHARACTERS.length;
let categoryButtons = new Map();
const MARVEL_CHARACTERS = CATEGORY_SETS.marvel.characters;
const DISNEY_CHARACTERS = CATEGORY_SETS.disney.characters;

// Mapas de URLs primarias y de respaldo
const characterImages = {};
const characterSecondaryImages = {};
let marvelPortraitCount = 0;
let disneyPortraitCount = 0;
let disneyPortraitsPromise = null;
let disneyPortraitsLoaded = false;

function setIconText(element, iconName, text) {
  const icon = document.createElement("span");
  icon.className = "material-symbols-rounded";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = iconName;
  element.replaceChildren(icon, document.createTextNode(` ${text}`));
}

function getCharacterImageKey(categoryId, charId) {
  return `${categoryId}:${charId}`;
}

// Respaldo SVG estilo cómic por si falla la red
function createFallbackSVGDataUri(char, categoryId = activeCategoryId) {
  const initials = char.name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const fallbackLabel = CATEGORY_SETS[categoryId]?.fallbackLabel;
  const svg = `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 140">
          <rect width="120" height="140" fill="${char.color}"/>
          <circle cx="60" cy="56" r="34" fill="#0D1B2A" stroke="#000" stroke-width="4"/>
          <text x="60" y="66" text-anchor="middle" fill="#F7D117" font-family="sans-serif" font-weight="900" font-size="30">${initials}</text>
          ${fallbackLabel ? `<text x="60" y="108" text-anchor="middle" fill="#F7D117" font-family="sans-serif" font-weight="900" font-size="14">${escapeHtml(fallbackLabel)}</text>` : ""}
          <path d="M18 140 Q60 98 102 140 Z" fill="#0D1B2A" stroke="#000" stroke-width="3"/>
        </svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.trim());
}

// Manejador en cascada: Imagen principal -> Respaldo Wikipedia -> SVG
window.handlePortraitError = function (img, charId) {
  const categoryId = img.dataset.category || activeCategoryId;
  const category = CATEGORY_SETS[categoryId];
  const char = category?.characters.find((character) => character.id === charId);
  if (!char) return;

  const imageKey = getCharacterImageKey(categoryId, charId);
  const secondary = characterSecondaryImages[imageKey];
  if (secondary && img.src !== secondary && img.dataset.triedSecondary !== "1") {
    delete characterImages[imageKey];
    img.dataset.triedSecondary = "1";
    img.src = secondary;
    return;
  }

  delete characterImages[imageKey];
  delete characterSecondaryImages[imageKey];
  img.onerror = null;
  img.src = createFallbackSVGDataUri(char, categoryId);

  if (categoryId === "disney") {
    disneyPortraitCount = DISNEY_CHARACTERS.filter(
      (character) =>
        characterImages[getCharacterImageKey("disney", character.id)] ||
        characterSecondaryImages[getCharacterImageKey("disney", character.id)],
    ).length;
    disneyPortraitsLoaded = disneyPortraitCount === DISNEY_CHARACTERS.length;
    if (activeCategoryId === "disney" && !disneyPortraitsPromise) {
      setIconText(
        dom.apiStatusText,
        "warning",
        `${disneyPortraitCount}/${DISNEY_CHARACTERS.length} retratos disponibles; se usa arte de respaldo si falla una imagen`,
      );
    }
  }
};

function getPortraitHTML(char) {
  const imageKey = getCharacterImageKey(activeCategoryId, char.id);
  const src =
    characterImages[imageKey] ||
    characterSecondaryImages[imageKey] ||
    createFallbackSVGDataUri(char);
  return `<img src="${escapeHtml(src)}" alt="${escapeHtml(char.name)}" data-category="${activeCategoryId}" loading="lazy" decoding="async" onerror="window.handlePortraitError(this, '${escapeHtml(char.id)}')" class="w-full h-full object-cover object-top" />`;
}

function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char],
  );
}

function chunkArray(items, size) {
  const chunks = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function normalizeTitle(str) {
  return String(str || "")
    .replace(/_/g, " ")
    .trim()
    .toLowerCase();
}

// Precarga retratos desde Wikipedia como respaldo rápido
async function loadDisneyWikiFallbacks() {
  const titleToChars = new Map();
  const addTitleMapping = (rawTitle, char) => {
    const key = normalizeTitle(rawTitle);
    if (!titleToChars.has(key)) titleToChars.set(key, []);
    const list = titleToChars.get(key);
    if (!list.includes(char)) list.push(char);
  };

  DISNEY_CHARACTERS.forEach((c) => addTitleMapping(c.wikiTitle, c));

  const uniqueTitles = [...new Set(DISNEY_CHARACTERS.map((c) => c.wikiTitle))];
  for (const batch of chunkArray(uniqueTitles, 24)) {
    try {
      const params = new URLSearchParams({
        action: "query",
        titles: batch.join("|"),
        prop: "pageimages",
        piprop: "thumbnail",
        pithumbsize: "400",
        pilicense: "any",
        redirects: "1",
        format: "json",
        origin: "*",
      });
      const res = await fetch(
        `https://en.wikipedia.org/w/api.php?${params.toString()}`,
      );
      if (!res.ok) continue;
      const data = await res.json();
      const query = data.query || {};

      (query.normalized || []).forEach((n) => {
        (titleToChars.get(normalizeTitle(n.from)) || []).forEach((c) =>
          addTitleMapping(n.to, c),
        );
      });
      (query.redirects || []).forEach((r) => {
        (titleToChars.get(normalizeTitle(r.from)) || []).forEach((c) =>
          addTitleMapping(r.to, c),
        );
      });
      Object.values(query.pages || {}).forEach((page) => {
        if (!page.thumbnail?.source) return;
        (titleToChars.get(normalizeTitle(page.title)) || []).forEach((c) => {
          characterSecondaryImages[getCharacterImageKey("disney", c.id)] =
            page.thumbnail.source;
        });
      });
    } catch (err) {
      console.warn("No se pudo cargar lote de respaldo Wikipedia:", err);
    }
  }
}

// Puntúa cada resultado de Disney API para garantizar el personaje animado correcto
function scoreDisneyCandidate(item, queryName, char) {
  if (!item || !item.imageUrl) return -1;
  const nameLower = (item.name || "").trim().toLowerCase();
  const targetLower = queryName.trim().toLowerCase();
  const filmsLower = [...(item.films || []), ...(item.shortFilms || [])].map(
    (film) => film.trim().toLowerCase(),
  );
  const tvLower = (item.tvShows || []).map((t) => t.trim().toLowerCase());
  const imgLower = (item.imageUrl || "").toLowerCase();

  const filmMatch = char.filmMatch || [];
  const preferFilms = (char.preferFilms || []).map((p) => p.toLowerCase());
  const excludeFilms = (char.excludeFilms || []).map((e) => e.toLowerCase());

  if (
    excludeFilms.some(
      (ex) =>
        filmsLower.some((f) => f.includes(ex)) ||
        tvLower.some((t) => t.includes(ex)) ||
        imgLower.includes(ex),
    )
  ) {
    return -1;
  }

  if (
    tvLower.some(
      (t) => t.includes("once upon a time") || t.includes("descendants"),
    )
  ) {
    return -1;
  }

  let score = 0;
  if (char.requireExactName && nameLower !== targetLower) return -1;
  if (nameLower === targetLower) score += 100;
  else if (nameLower.startsWith(targetLower)) score += 45;
  else if (nameLower.includes(targetLower)) score += 20;
  else return -1;

  const matchingFilm = filmMatch.some((expected) => {
    const expLower = expected.toLowerCase();
    return filmsLower.some((film) => film.includes(expLower));
  });
  if (filmMatch.length > 0 && !matchingFilm) return -1;

  if (matchingFilm) score += 220;

  // Bonificación extra para distinguir clásicos animados (ej. Cenicienta 1950 vs live-action)
  if (
    preferFilms.some(
      (pref) =>
        filmsLower.some((f) => f.includes(pref)) ||
        tvLower.some((t) => t.includes(pref)),
    )
  ) {
    score += 300;
  }

  if (filmsLower.length > 0) score += 15;
  return score;
}

async function fetchDisneyCharacterPortrait(char) {
  const imageKey = getCharacterImageKey("disney", char.id);
  if (characterImages[imageKey]) return true;

  for (const queryName of char.apiMatch) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(
          `https://api.disneyapi.dev/character?name=${encodeURIComponent(queryName)}&pageSize=50`,
        );
        if (res.status === 429) {
          await sleep(1200 * (attempt + 1));
          continue;
        }
        if (!res.ok) {
          if (res.status >= 500) {
            await sleep(500 * (attempt + 1));
            continue;
          }
          break;
        }
        const json = await res.json();
        const list = Array.isArray(json.data)
          ? json.data
          : json.data
            ? [json.data]
            : [];
        if (!list.length) break;

        let bestMatch = null;
        let bestScore = 0;
        for (const item of list) {
          const sc = scoreDisneyCandidate(item, queryName, char);
          if (sc > bestScore) {
            bestScore = sc;
            bestMatch = item;
          }
        }

        if (bestMatch && bestMatch.imageUrl) {
          characterImages[imageKey] = bestMatch.imageUrl;
          return true;
        }
        break;
      } catch {
        await sleep(500 * (attempt + 1));
      }
    }
  }
  return Boolean(characterSecondaryImages[imageKey]);
}

// Carga Disney en bloques de 20 consultas en segundo plano
async function loadDisneyPortraits() {
  const totalChars = DISNEY_CHARACTERS.length;

  if (disneyPortraitsLoaded) return;

  if (disneyPortraitsPromise) return disneyPortraitsPromise;

  disneyPortraitsPromise = (async () => {
    await loadDisneyWikiFallbacks();

    // Priorizar Sulley, Rayo McQueen y Cenicienta en el primer bloque
    const priorityIds = new Set(["sulley", "mcqueen", "cinderella"]);
    const orderedChars = [
      ...DISNEY_CHARACTERS.filter((c) => priorityIds.has(c.id)),
      ...DISNEY_CHARACTERS.filter((c) => !priorityIds.has(c.id)),
    ];

    const blocksOf20 = chunkArray(orderedChars, 20);

    for (let blockIdx = 0; blockIdx < blocksOf20.length; blockIdx++) {
      const block = blocksOf20[blockIdx];
      for (const miniBatch of chunkArray(block, 5)) {
        await Promise.all(
          miniBatch.map((char) => fetchDisneyCharacterPortrait(char)),
        );

        const readyNow = DISNEY_CHARACTERS.filter(
          (c) =>
            characterImages[getCharacterImageKey("disney", c.id)] ||
            characterSecondaryImages[getCharacterImageKey("disney", c.id)],
        ).length;
        disneyPortraitCount = readyNow;

        if (activeCategoryId === "disney") {
          if (!dom.gameScreen.classList.contains("hidden")) renderBoard();
        }
      }

      if (blockIdx < blocksOf20.length - 1) {
        await sleep(3500);
      }
    }

    disneyPortraitCount = DISNEY_CHARACTERS.filter(
      (c) =>
        characterImages[getCharacterImageKey("disney", c.id)] ||
        characterSecondaryImages[getCharacterImageKey("disney", c.id)],
    ).length;
    disneyPortraitsLoaded = disneyPortraitCount === totalChars;

    if (activeCategoryId === "disney") {
      if (disneyPortraitCount) {
        setIconText(
          dom.apiStatusText,
          disneyPortraitsLoaded ? "check_circle" : "warning",
          disneyPortraitsLoaded
            ? `${disneyPortraitCount}/${totalChars} retratos de Disney disponibles`
            : `${disneyPortraitCount}/${totalChars} retratos disponibles; vuelve a seleccionar Disney para reintentar`,
        );
      } else {
        setIconText(dom.apiStatusText, "image", "Usando retratos Disney de respaldo");
      }
      if (!dom.gameScreen.classList.contains("hidden")) renderBoard();
    }
  })().catch((err) => {
    console.warn("No se pudo cargar Disney API, usando respaldo:", err);
    if (activeCategoryId === "disney") {
      setIconText(dom.apiStatusText, "image", "Usando retratos Disney de respaldo");
    }
  }).finally(() => {
    disneyPortraitsPromise = null;
  });

  return disneyPortraitsPromise;
}

async function loadMarvelPortraits() {
  try {
    const res = await fetch(
      "https://cdn.jsdelivr.net/gh/akabab/superhero-api@0.3.0/api/all.json",
    );
    if (!res.ok) throw new Error("HTTP " + res.status);
    const allHeroes = await res.json();

    let matched = 0;
    MARVEL_CHARACTERS.forEach((char) => {
      const found = char.apiId
        ? allHeroes.find((h) => h.id === char.apiId)
        : allHeroes.find((h) => {
            const nameLower = (h.name || "").toLowerCase();
            const isMarvel = (h.biography?.publisher || "")
              .toLowerCase()
              .includes("marvel");
            return char.apiMatch.includes(nameLower) && isMarvel;
          }) ||
          allHeroes.find((h) =>
            char.apiMatch.includes((h.name || "").toLowerCase()),
          );

      if (found && found.images) {
        characterImages[getCharacterImageKey("marvel", char.id)] =
          found.images.md || found.images.lg || found.images.sm;
        matched++;
      }
    });
    marvelPortraitCount = matched;
    if (activeCategoryId === "marvel") {
      setIconText(
        dom.apiStatusText,
        "check_circle",
        `${matched}/${MARVEL_CHARACTERS.length} retratos oficiales cargados`,
      );
      if (!dom.gameScreen.classList.contains("hidden")) renderBoard();
    }
  } catch (err) {
    console.warn(
      "No se pudo cargar Superhero API, usando SVG de respaldo:",
      err,
    );
    if (activeCategoryId === "marvel") {
      setIconText(dom.apiStatusText, "image", "Usando retratos cómic de respaldo");
    }
  }
}

/*************************************************************************
 * 5. ESTADO LOCAL Y DE PARTIDA
 *************************************************************************/
let game = {
  mode: null, // 'CPU' | 'ONLINE' | 'LOCAL'
  nickname: "Héroe",
  roomCode: null,
  myRole: "p1", // 'p1' | 'p2'
  myFlipped: new Set(),
  guessMode: false,
  pendingGuessChar: null,
  // Estado específico de CPU
  cpuSecret: null,
  mySecret: null,
  secretRevealHeld: false,
  cpuCandidates: [],
  myUsedQuestions: new Set(),
  cpuUsedQuestions: new Set(),
  cpuPhase: "SELECT", // 'SELECT' | 'MY_TURN' | 'CPU_TURN' | 'ROUND_OVER' | 'SERIES_OVER'
  currentCpuQ: null,
  turnNumber: 0,
  roundLimit: 3,
  roundNumber: 1,
  playerRoundWins: 0,
  opponentRoundWins: 0,
  playerMissedGuess: false,
  opponentMissedGuess: false,
  doubleMissAction: "restart",
  // Último snapshot online
  roomData: null,
  lastNotifiedEventId: null,
  localNames: { p1: "Jugador 1", p2: "Jugador 2" },
  localSecrets: { p1: null, p2: null },
  localFlipped: { p1: new Set(), p2: new Set() },
  localMissedGuess: { p1: false, p2: false },
  localTurn: "p1",
  localPhase: null,
  localHandoffRole: null,
};

let setupStep = 1;
let selectedGameMode = null;
let selectedOnlineAction = null;
let renderedPlayerSecret = null;

/*************************************************************************
 * 6. REFERENCIAS AL DOM
 *************************************************************************/
const dom = {
  toast: document.getElementById("toast"),
  lobbyScreen: document.getElementById("lobby-screen"),
  waitingScreen: document.getElementById("waiting-screen"),
  gameScreen: document.getElementById("game-screen"),
  setupProgress: document.getElementById("setup-progress"),
  setupStepAnnouncer: document.getElementById("setup-step-announcer"),
  setupStepBack: document.getElementById("btn-setup-back"),
  setupStepNext: document.getElementById("btn-setup-next"),
  setupSummaryCategory: document.getElementById("setup-summary-category"),
  setupSummaryMode: document.getElementById("setup-summary-mode"),
  setupSummaryRounds: document.getElementById("setup-summary-rounds"),
  setupSummaryPlayerLabel: document.getElementById("setup-summary-player-label"),
  setupSummaryPlayer: document.getElementById("setup-summary-player"),
  setupSummaryOpponentRow: document.getElementById("setup-summary-opponent-row"),
  setupSummaryOpponent: document.getElementById("setup-summary-opponent"),
  onlineSetupOptions: document.getElementById("online-setup-options"),
  joinRoomForm: document.getElementById("join-room-form"),
  playerNameWrap: document.getElementById("player-name-wrap"),
  cpuNameNote: document.getElementById("cpu-name-note"),
  setupStep4Title: document.getElementById("setup-step-4-title"),
  setupStep4Description: document.getElementById("setup-step-4-description"),
  localOpponentNameWrap: document.getElementById("local-opponent-name-wrap"),
  inputNickname: document.getElementById("input-nickname"),
  inputJoinNickname: document.getElementById("input-join-nickname"),
  categorySubmenu: document.getElementById("category-submenu"),
  lobbyBrandMark: document.getElementById("lobby-brand-mark"),
  lobbyCategorySummary: document.getElementById("lobby-category-summary"),
  gameBrandMark: document.getElementById("game-brand-mark"),
  inputRoomCode: document.getElementById("input-room-code"),
  btnCreateRoom: document.getElementById("btn-create-room"),
  inputLocalOpponentName: document.getElementById("input-local-opponent-name"),
  apiStatusText: document.getElementById("api-status-text"),
  firebaseStatusText: document.getElementById("firebase-status-text"),
  waitingRoomCode: document.getElementById("waiting-room-code"),
  waitingRoundInfo: document.getElementById("waiting-round-info"),
  btnCopyCode: document.getElementById("btn-copy-code"),
  btnCancelRoom: document.getElementById("btn-cancel-room"),
  headerModeLabel: document.getElementById("header-mode-label"),
  playerActiveCount: document.getElementById("player-active-count"),
  opponentCountLabel: document.getElementById("opponent-count-label"),
  opponentActiveCount: document.getElementById("opponent-active-count"),
  roundStatus: document.getElementById("round-status"),
  btnMute: document.getElementById("btn-mute"),
  muteIcon: document.getElementById("mute-icon"),
  btnLeaveGame: document.getElementById("btn-leave-game"),
  statusText: document.getElementById("status-text"),
  phaseBadge: document.getElementById("phase-badge"),
  boardHint: document.getElementById("board-hint"),
  btnRandomPick: document.getElementById("btn-random-pick"),
  btnGuessMode: document.getElementById("btn-guess-mode"),
  boardGrid: document.getElementById("board-grid"),
  godImageCredits: document.getElementById("god-image-credits"),
  playerSecretSlot: document.getElementById("player-secret-slot"),
  playerSecretLabel: document.getElementById("player-secret-label"),
  playerSecretName: document.getElementById("player-secret-name"),
  playerSecretTags: document.getElementById("player-secret-tags"),
  btnRevealSecret: document.getElementById("btn-reveal-secret"),
  panelSetup: document.getElementById("panel-setup"),
  setupTitle: document.getElementById("setup-title"),
  setupDesc: document.getElementById("setup-desc"),
  panelMyTurn: document.getElementById("panel-my-turn"),
  manualTurnControls: document.getElementById("manual-turn-controls"),
  manualTurnPrompt: document.getElementById("manual-turn-prompt"),
  btnPassTurn: document.getElementById("btn-pass-turn"),
  waitingAnswerBox: document.getElementById("waiting-answer-box"),
  sentQuestionText: document.getElementById("sent-question-text"),
  receivedAnswerBox: document.getElementById("received-answer-box"),
  ansQuestionText: document.getElementById("ans-question-text"),
  ansBadge: document.getElementById("ans-badge"),
  btnEndTurn: document.getElementById("btn-end-turn"),
  askControls: document.getElementById("ask-controls"),
  customQuestionBox: document.getElementById("custom-question-box"),
  inputCustomQuestion: document.getElementById("input-custom-question"),
  btnSendCustom: document.getElementById("btn-send-custom"),
  questionsList: document.getElementById("questions-list"),
  questionsTitle: document.getElementById("questions-title"),
  panelOpponentTurn: document.getElementById("panel-opponent-turn"),
  oppTurnTitle: document.getElementById("opp-turn-title"),
  oppThinkingBox: document.getElementById("opp-thinking-box"),
  oppThinkingText: document.getElementById("opp-thinking-text"),
  oppQuestionBox: document.getElementById("opp-question-box"),
  oppQuestionText: document.getElementById("opp-question-text"),
  cpuErrorMsg: document.getElementById("cpu-error-msg"),
  btnAnswerYes: document.getElementById("btn-answer-yes"),
  btnAnswerNo: document.getElementById("btn-answer-no"),
  historyLog: document.getElementById("history-log"),
  historyPanel: document.getElementById("history-panel"),
  turnCounter: document.getElementById("turn-counter"),
  guessModal: document.getElementById("guess-modal"),
  guessModalAvatar: document.getElementById("guess-modal-avatar"),
  guessModalName: document.getElementById("guess-modal-name"),
  btnCancelGuess: document.getElementById("btn-cancel-guess"),
  btnConfirmGuess: document.getElementById("btn-confirm-guess"),
  endgameModal: document.getElementById("endgame-modal"),
  endgameBadge: document.getElementById("endgame-badge"),
  endgameMessage: document.getElementById("endgame-message"),
  endMyImg: document.getElementById("end-my-img"),
  endMyName: document.getElementById("end-my-name"),
  endOppImg: document.getElementById("end-opp-img"),
  endOppName: document.getElementById("end-opp-name"),
  btnRematch: document.getElementById("btn-rematch"),
  btnBackLobby: document.getElementById("btn-back-lobby"),
  localHandoff: document.getElementById("local-handoff"),
  localHandoffTitle: document.getElementById("local-handoff-title"),
  localHandoffDescription: document.getElementById("local-handoff-description"),
  btnLocalHandoff: document.getElementById("btn-local-handoff"),
  endMyLabel: document.getElementById("end-my-label"),
  endOppLabel: document.getElementById("end-opp-label"),
};

const QUESTION_TRAIT_ALIASES = {
  mascara: ["mascara", "casco", "antifaz"],
  capa: ["capa"],
  mujer: ["mujer", "femenina", "femenino"],
  villano: ["villano", "antagonista", "antiheroe", "anti heroe"],
  vuela: ["volar", "vuela", "flotar", "vuelo"],
  cabello: ["cabello", "pelo", "melena"],
  armadura: ["armadura", "metalico", "metalica"],
  magia: ["magia", "magico", "magica", "hechiceria", "hechicero", "hechicera"],
  vengador: ["vengador", "vengadores", "avenger", "avengers"],
  piel_color: ["piel", "pelaje", "colorida", "colorido"],
  armas: ["arma", "armas", "combate"],
  barba: ["barba", "bigote"],
  mutante: ["mutante"],
  xmen: ["xmen", "x men"],
  cuatro_fantasticos: ["cuatro fantasticos"],
  tecnologia: ["tecnologia", "equipo especial"],
  superfuerza: ["superfuerza"],
  sanacion: ["sanar", "sanacion", "regenerar"],
  telepatia: ["telepatia", "telepata"],
  invisible: ["invisible"],
  fuego: ["fuego", "llamas"],
  hielo: ["hielo"],
  cosmico: ["cosmico", "cosmica"],
  humano: ["humano"],
  animal: ["animal", "criatura peluda"],
  realeza: ["realeza", "principe", "princesa", "rey", "reina"],
  pixar: ["pixar"],
  clasico: ["clasico"],
  canta: ["canta", "cancion"],
  sombrero: ["sombrero", "corona", "mono"],
  agua: ["mar", "agua"],
  juguete_robot: ["juguete", "robot", "vehiculo"],
  ropa: ["ropa", "vestuario"],
  sidekick: ["companero", "mascota", "sidekick"],
  gafas_antifaz: ["gafas", "antifaz"],
  monstruo_fantasia: ["monstruo", "alienigena", "hada", "genio", "fantastico"],
  pareja_romantica: ["pareja romantica", "romantica"],
};

function normalizeQuestionText(text) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveCustomQuestion(text) {
  const normalizedText = normalizeQuestionText(text);
  const matches = [];

  QUESTIONS.forEach((question) => {
    const aliases = QUESTION_TRAIT_ALIASES[question.trait] || [
      question.trait.replace(/_/g, " "),
    ];
    aliases.forEach((alias) => {
      const normalizedAlias = normalizeQuestionText(alias);
      const match = normalizedText.match(
        new RegExp(`(?:^|\\s)${normalizedAlias}(?:$|\\s)`),
      );
      if (match) {
        matches.push({
          question,
          aliasLength: normalizedAlias.length,
          matchIndex: match.index + match[0].indexOf(normalizedAlias),
        });
      }
    });
  });

  if (matches.length === 0) return null;
  const longestMatch = Math.max(...matches.map((match) => match.aliasLength));
  const bestMatches = matches.filter(
    (match) => match.aliasLength === longestMatch,
  );
  const matchingQuestionIds = new Set(
    bestMatches.map((match) => match.question.id),
  );
  if (matchingQuestionIds.size !== 1) return null;

  const bestMatch = bestMatches[0];
  const precedingText = normalizedText.slice(0, bestMatch.matchIndex).trim();
  const isNegated = /(?:^|\s)(?:no|nunca|sin)(?:\s+\w+){0,4}$/.test(
    precedingText,
  );
  return { question: bestMatch.question, isNegated };
}

function renderCategoryOptions() {
  categoryButtons = new Map();
  dom.categorySubmenu.replaceChildren();

  THEMES.forEach((theme) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className =
      "category-option rounded-lg border-2 px-3 py-2 text-left";
    button.dataset.category = theme.id;
    button.setAttribute("aria-pressed", String(theme.id === activeCategoryId));

    const title = document.createElement("span");
    title.className = "block font-comic text-lg leading-tight";
    title.textContent = theme.optionLabel || theme.logo;

    const subtitle = document.createElement("span");
    subtitle.className = "block text-[10px] opacity-80";
    subtitle.textContent = theme.subtitle || theme.label;

    button.append(title, subtitle);
    button.addEventListener("click", () => setActiveCategory(theme.id));
    dom.categorySubmenu.appendChild(button);
    categoryButtons.set(theme.id, button);
  });
}

function getPortraitStatus(theme) {
  if (theme.portraitProvider === "disney" && disneyPortraitsLoaded) {
    return `${disneyPortraitCount}/${theme.characters.length} retratos de Disney disponibles`;
  }
  if (theme.portraitProvider === "marvel" && marvelPortraitCount) {
    return `${marvelPortraitCount}/${theme.characters.length} retratos oficiales cargados`;
  }
  return "";
}

function loadCategoryPortraits(theme) {
  const portraitLoaders = {
    marvel: loadMarvelPortraits,
    disney: loadDisneyPortraits,
  };
  portraitLoaders[theme.portraitProvider]?.();
}

function showToast(msg) {
  dom.toast.textContent = msg;
  dom.toast.classList.remove("hidden");
  clearTimeout(dom.toast._t);
  dom.toast._t = setTimeout(() => dom.toast.classList.add("hidden"), 2800);
}

function setActiveCategory(categoryId) {
  const category = CATEGORY_SETS[categoryId];
  if (!category) {
    showToast("La categoría seleccionada no está disponible.");
    return false;
  }

  const categoryChanged = categoryId !== activeCategoryId;
  activeCategoryId = categoryId;
  CHARACTERS = category.characters;
  QUESTIONS = category.questions;
  CHARACTER_COUNT = CHARACTERS.length;
  document.body.dataset.category = categoryId;
  categoryButtons.forEach((button, id) => {
    const selected = id === categoryId;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  if (dom.godImageCredits) dom.godImageCredits.classList.add("hidden");
  dom.lobbyBrandMark.textContent = category.logo;
  dom.gameBrandMark.textContent = category.logo;
  dom.lobbyCategorySummary.textContent = category.summary(CHARACTER_COUNT);
  dom.questionsTitle.textContent = category.questionsHeading;
  dom.playerSecretLabel.textContent = "Tu Personaje Secreto";
  if (dom.setupSummaryCategory) updateSetupSummary();
  const portraitStatus = getPortraitStatus(category);
  if (portraitStatus) {
    setIconText(dom.apiStatusText, "check_circle", portraitStatus);
  } else {
    dom.apiStatusText.textContent = "";
  }

  if (categoryChanged) loadCategoryPortraits(category);
  return true;
}

function showScreen(name) {
  const enteringGame =
    name === "GAME" && dom.gameScreen.classList.contains("hidden");
  dom.lobbyScreen.classList.toggle("hidden", name !== "LOBBY");
  dom.waitingScreen.classList.toggle("hidden", name !== "WAITING");
  dom.gameScreen.classList.toggle("hidden", name !== "GAME");
  if (enteringGame) window.scrollTo(0, 0);
}

function renderRoundStatus(
  round,
  limit,
  playerWins,
  opponentWins,
  opponentName,
  playerName = "Tú",
) {
  dom.roundStatus.textContent = `Ronda ${round}/${limit} • ${playerName} ${playerWins} - ${opponentWins} ${opponentName}`;
}

function getSelectedRoundLimit() {
  const selected = document.querySelector('input[name="round-count"]:checked');
  return Number(selected?.value || 3);
}

function getSelectedDoubleMissAction() {
  const selected = document.querySelector(
    'input[name="double-miss-action"]:checked',
  );
  return selected?.value || "restart";
}

function getSetupModeLabel() {
  const modeLabels = {
    CPU: "Un jugador vs CPU",
    LOCAL: "Presencial · un dispositivo",
    ONLINE:
      selectedOnlineAction === "join"
        ? "Multijugador online · unirse"
        : "Multijugador online · crear sala",
  };
  return modeLabels[selectedGameMode] || "Elige un modo";
}

function getSetupPlayerName() {
  if (selectedGameMode === "CPU") return "Tú";
  return dom.inputNickname.value.trim() || "Jugador 1";
}

function updateSetupSummary() {
  dom.setupSummaryCategory.textContent =
    CATEGORY_SETS[activeCategoryId]?.label || activeCategoryId;
  dom.setupSummaryMode.textContent = getSetupModeLabel();
  dom.setupSummaryRounds.textContent = String(getSelectedRoundLimit());
  dom.setupSummaryPlayerLabel.textContent =
    selectedGameMode === "LOCAL" ? "Jugador 1" : "Jugador";
  dom.setupSummaryPlayer.textContent = getSetupPlayerName();
  const isLocalMode = selectedGameMode === "LOCAL";
  dom.setupSummaryOpponentRow.hidden = !isLocalMode;
  dom.setupSummaryOpponentRow.classList.toggle("flex", isLocalMode);
  dom.setupSummaryOpponent.textContent =
    dom.inputLocalOpponentName.value.trim() || "Jugador 2";
}

function getSetupSteps() {
  return selectedGameMode === "CPU" ? [1, 2, 3, 5] : [1, 2, 3, 4, 5];
}

function updateSetupStepAnnouncer() {
  const steps = getSetupSteps();
  const stepTitle = document.getElementById(`setup-step-${setupStep}-title`);
  const stepPosition = steps.indexOf(setupStep) + 1;
  dom.setupStepAnnouncer.textContent =
    `Paso ${stepPosition} de ${steps.length}: ${stepTitle.textContent}`;
}

function setSetupStep(step, moveFocus = true) {
  setupStep = Math.min(5, Math.max(1, step));
  if (selectedGameMode === "CPU" && setupStep === 4) setupStep = 5;
  document.querySelectorAll("[data-setup-step]").forEach((section) => {
    section.hidden = Number(section.dataset.setupStep) !== setupStep;
  });
  dom.setupProgress.querySelectorAll("[data-progress-step]").forEach((item) => {
    const itemStep = Number(item.dataset.progressStep);
    item.classList.toggle("text-[#F7D117]", itemStep === setupStep);
    item.classList.toggle("text-slate-400", itemStep !== setupStep);
    if (itemStep === setupStep) {
      item.setAttribute("aria-current", "step");
    } else {
      item.removeAttribute("aria-current");
    }
  });
  dom.setupStepBack.hidden = setupStep === 1;
  dom.setupStepNext.textContent =
    setupStep === 5 ? "INICIAR PARTIDA" : "SIGUIENTE";
  if (setupStep === 5) {
    document.getElementById("setup-step-5-title").textContent =
      selectedGameMode === "CPU"
        ? "4. REVISA Y EMPIEZA"
        : "5. REVISA Y EMPIEZA";
  }
  updateSetupStepAnnouncer();
  if (setupStep === 4) {
    const isCpuMode = selectedGameMode === "CPU";
    dom.setupStep4Title.textContent = isCpuMode
      ? "4. LISTO PARA JUGAR"
      : "4. NOMBRES DE JUGADORES";
    dom.setupStep4Description.textContent = isCpuMode
      ? "No hace falta configurar un nombre para jugar contra la IA."
      : "Personaliza cómo aparecerán durante la partida.";
    dom.playerNameWrap.hidden = isCpuMode;
    dom.cpuNameNote.hidden = !isCpuMode;
    dom.localOpponentNameWrap.hidden = selectedGameMode !== "LOCAL";
  }
  if (setupStep === 5) updateSetupSummary();
  if (moveFocus) {
    document
      .getElementById(`setup-step-${setupStep}-title`)
      .focus();
  }
}

function selectSetupMode(mode) {
  const modeChanged = selectedGameMode !== mode;
  if (modeChanged) selectedOnlineAction = null;
  selectedGameMode = mode;
  document.querySelectorAll("[data-game-mode]").forEach((button) => {
    const selected = button.dataset.gameMode === mode;
    button.setAttribute("aria-pressed", String(selected));
    button.classList.toggle("is-selected", selected);
  });
  dom.onlineSetupOptions.hidden = mode !== "ONLINE";
  const isCpuMode = mode === "CPU";
  dom.playerNameWrap.hidden = isCpuMode;
  dom.inputNickname.disabled = isCpuMode;
  dom.cpuNameNote.hidden = !isCpuMode;
  dom.localOpponentNameWrap.hidden = mode !== "LOCAL";
  dom.inputNickname.placeholder =
    mode === "CPU"
      ? "Ej: Tony, Wanda..."
      : "Ej: Jugador 1";
  if (modeChanged) {
    document.querySelectorAll("[data-online-action]").forEach((button) => {
      button.setAttribute("aria-pressed", "false");
      button.classList.remove("is-selected");
    });
  }
  updateSetupSummary();
  if (setupStep === 3) updateSetupStepAnnouncer();
}

function selectOnlineAction(action) {
  selectedOnlineAction = action;
  document.querySelectorAll("[data-online-action]").forEach((button) => {
    const selected = button.dataset.onlineAction === action;
    button.setAttribute("aria-pressed", String(selected));
    button.classList.toggle("is-selected", selected);
  });
  dom.inputNickname.placeholder = "Ej: Jugador 1";
  updateSetupSummary();
}

async function startConfiguredGame() {
  if (selectedGameMode === "CPU") {
    startCpuSeries();
  } else if (selectedGameMode === "LOCAL") {
    startLocalSeries();
  } else if (selectedGameMode === "ONLINE") {
    if (selectedOnlineAction === "create") {
      await createOnlineRoom();
    }
  }
}

async function advanceSetup() {
  if (setupStep === 3) {
    if (!selectedGameMode) {
      showToast("Elige un modo de juego para continuar.");
      return;
    }
    if (selectedGameMode === "ONLINE" && !selectedOnlineAction) {
      showToast("Elige si quieres crear o unirte a una sala.");
      return;
    }
    if (selectedGameMode === "CPU") {
      setSetupStep(5);
      return;
    }
  }
  if (setupStep < 5) {
    setSetupStep(setupStep + 1);
    return;
  }
  await startConfiguredGame();
}

function startLocalSeries() {
  if (!setActiveCategory(activeCategoryId)) return;
  game.localNames = {
    p1: dom.inputNickname.value.trim() || "Jugador 1",
    p2: dom.inputLocalOpponentName.value.trim() || "Jugador 2",
  };
  game.roundLimit = getSelectedRoundLimit();
  game.doubleMissAction = getSelectedDoubleMissAction();
  game.roundNumber = 1;
  game.playerRoundWins = 0;
  game.opponentRoundWins = 0;
  startLocalRound();
}

function startLocalRound(roundNotice = "") {
  game.mode = "LOCAL";
  game.localPhase = "SELECT_P1";
  game.localTurn = "p1";
  game.myRole = "p1";
  game.localSecrets = { p1: null, p2: null };
  game.localFlipped = { p1: new Set(), p2: new Set() };
  game.localMissedGuess = { p1: false, p2: false };
  game.myFlipped = game.localFlipped.p1;
  game.myUsedQuestions = new Set();
  game.turnNumber = 0;
  game.guessMode = false;
  game.pendingGuessChar = null;
  game.nickname = game.localNames.p1;

  dom.headerModeLabel.textContent = "Presencial · 2 jugadores";
  dom.opponentCountLabel.textContent = `${game.localNames.p2}:`;
  dom.opponentActiveCount.textContent = CHARACTER_COUNT;
  dom.turnCounter.textContent = "Turno 0";
  dom.playerSecretLabel.textContent = "Personaje secreto (privado)";
  dom.manualTurnControls.classList.add("hidden");
  dom.customQuestionBox.classList.add("hidden");
  dom.historyPanel.classList.add("hidden");
  dom.endgameModal.classList.add("hidden");
  dom.panelSetup.classList.remove("hidden");
  dom.panelMyTurn.classList.add("hidden");
  dom.panelOpponentTurn.classList.add("hidden");
  dom.btnRandomPick.classList.remove("hidden");
  dom.btnGuessMode.classList.add("hidden");
  dom.phaseBadge.textContent = "SELECCIÓN";
  dom.setupTitle.textContent = `${game.localNames.p1.toUpperCase()}, ELIGE EN SECRETO`;
  dom.setupDesc.textContent =
    `Elige un personaje en secreto. ${game.localNames.p2} debe apartar la mirada.`;
  dom.statusText.textContent =
    roundNotice || `${game.localNames.p1}: elige tu personaje secreto.`;
  renderRoundStatus(
    game.roundNumber,
    game.roundLimit,
    game.playerRoundWins,
    game.opponentRoundWins,
    game.localNames.p2,
    game.localNames.p1,
  );
  renderMySecretCard(null);
  showScreen("GAME");
  renderBoard();
}

function showLocalHandoff(role, title, description) {
  setSecretRevealHeld(false);
  game.localHandoffRole = role;
  dom.localHandoffTitle.textContent = title;
  dom.localHandoffDescription.textContent = description;
  dom.btnLocalHandoff.textContent = `CONTINUAR COMO ${game.localNames[role].toUpperCase()}`;
  if (!dom.localHandoff.open) dom.localHandoff.showModal();
}

function continueLocalHandoff() {
  const role = game.localHandoffRole;
  if (!role || game.mode !== "LOCAL") return;
  dom.localHandoff.close();
  game.localHandoffRole = null;
  game.myRole = role;
  game.nickname = game.localNames[role];
  game.myFlipped = game.localFlipped[role];
  dom.opponentCountLabel.textContent =
    `${game.localNames[role === "p1" ? "p2" : "p1"]}:`;

  if (game.localPhase === "PLAYING") {
    localStartTurn();
    return;
  }

  dom.panelSetup.classList.remove("hidden");
  dom.panelMyTurn.classList.add("hidden");
  dom.panelOpponentTurn.classList.add("hidden");
  dom.btnRandomPick.classList.remove("hidden");
  dom.phaseBadge.textContent = "SELECCIÓN";
  dom.setupTitle.textContent = `${game.localNames[role].toUpperCase()}, ELIGE EN SECRETO`;
  dom.setupDesc.textContent =
    `Elige un personaje en secreto. ${game.localNames[role === "p1" ? "p2" : "p1"]} debe apartar la mirada.`;
  dom.statusText.textContent = `${game.localNames[role]}: elige tu personaje secreto.`;
  renderMySecretCard(null);
  renderBoard();
}

function localStartTurn() {
  const role = game.localTurn;
  if (game.myRole !== role || game.localPhase !== "PLAYING") return;
  const opponentRole = role === "p1" ? "p2" : "p1";
  game.nickname = game.localNames[role];
  game.myFlipped = game.localFlipped[role];
  game.mySecret = game.localSecrets[role];
  dom.headerModeLabel.textContent = `Presencial · ${game.localNames[role]}`;
  dom.opponentCountLabel.textContent = `${game.localNames[opponentRole]}:`;
  dom.opponentActiveCount.textContent =
    CHARACTER_COUNT - game.localFlipped[opponentRole].size;
  dom.turnCounter.textContent = `Turno ${game.turnNumber}`;
  dom.playerSecretLabel.textContent = "Personaje secreto (privado)";
  dom.panelMyTurn.querySelector("h3").textContent =
    `TURNO DE ${game.localNames[role].toUpperCase()}`;
  dom.panelMyTurn.querySelector("span").textContent = "Te toca preguntar";
  dom.manualTurnPrompt.textContent =
    `Haz tu pregunta en persona a ${game.localNames[opponentRole]}. Escucha su respuesta SÍ o NO y recuerda ambos de memoria.`;
  dom.btnPassTurn.textContent = "PASAR TURNO ➔";
  dom.panelSetup.classList.add("hidden");
  dom.panelOpponentTurn.classList.add("hidden");
  dom.panelMyTurn.classList.remove("hidden");
  dom.manualTurnControls.classList.remove("hidden");
  dom.waitingAnswerBox.classList.add("hidden");
  dom.receivedAnswerBox.classList.add("hidden");
  dom.askControls.classList.add("hidden");
  dom.customQuestionBox.classList.add("hidden");
  dom.btnRandomPick.classList.add("hidden");
  dom.btnGuessMode.classList.remove("hidden");
  dom.phaseBadge.textContent = `${game.localNames[role].toUpperCase()} PREGUNTA`;
  dom.statusText.textContent =
    `${game.localNames[role]}, pregunta en voz alta. Al terminar, pulsa “Pasar turno”.`;
  renderMySecretCard(game.mySecret);
  renderRoundStatus(
    game.roundNumber,
    game.roundLimit,
    game.playerRoundWins,
    game.opponentRoundWins,
    game.localNames.p2,
    game.localNames.p1,
  );
  renderBoard();
}

function passLocalTurn() {
  if (game.localPhase !== "PLAYING" || game.myRole !== game.localTurn) return;
  const nextRole = game.localTurn === "p1" ? "p2" : "p1";
  game.localTurn = nextRole;
  game.turnNumber++;
  game.guessMode = false;
  showLocalHandoff(
    nextRole,
    "PASA EL DISPOSITIVO",
    `Entrega el dispositivo a ${game.localNames[nextRole]}. La otra persona debe apartar la mirada mientras ${game.localNames[nextRole]} actualiza sus descartes.`,
  );
}

function finishLocalRound(winnerRole, guessedName) {
  if (winnerRole === "p1") game.playerRoundWins++;
  else game.opponentRoundWins++;
  const seriesOver = game.roundNumber >= game.roundLimit;
  const seriesWinnerRole =
    game.playerRoundWins === game.opponentRoundWins
      ? null
      : game.playerRoundWins > game.opponentRoundWins
        ? "p1"
        : "p2";
  game.localPhase = seriesOver ? "SERIES_OVER" : "ROUND_OVER";
  dom.btnRematch.textContent = seriesOver ? "NUEVA SERIE" : "SIGUIENTE RONDA";
  const score = `Marcador: ${game.localNames.p1} ${game.playerRoundWins} - ${game.opponentRoundWins} ${game.localNames.p2}.`;
  const message = seriesOver
    ? `${seriesWinnerRole ? `¡${game.localNames[seriesWinnerRole]} ganó la serie!` : "La serie terminó en empate."} ${game.localNames[winnerRole]} adivinó ${guessedName}. ${score}`
    : `${game.localNames[winnerRole]} ganó la ronda ${game.roundNumber} al adivinar ${guessedName}. ${score} Pulsa “Siguiente ronda” para continuar.`;
  dom.panelSetup.classList.add("hidden");
  dom.panelMyTurn.classList.add("hidden");
  dom.panelOpponentTurn.classList.add("hidden");
  dom.manualTurnControls.classList.add("hidden");
  showEndgameModal(
    seriesOver && !seriesWinnerRole ? null : true,
    message,
    game.localSecrets.p1,
    game.localSecrets.p2,
  );
}

function finishLocalDraw() {
  const seriesOver = game.roundNumber >= game.roundLimit;
  const seriesWinnerRole =
    game.playerRoundWins === game.opponentRoundWins
      ? null
      : game.playerRoundWins > game.opponentRoundWins
        ? "p1"
        : "p2";
  game.localPhase = seriesOver ? "SERIES_OVER" : "ROUND_OVER";
  dom.btnRematch.textContent = seriesOver ? "NUEVA SERIE" : "SIGUIENTE RONDA";
  const result = seriesOver
    ? `${seriesWinnerRole ? `${game.localNames[seriesWinnerRole]} ganó la serie.` : "La serie terminó en empate."}`
    : "La ronda termina sin puntos.";
  dom.panelSetup.classList.add("hidden");
  dom.panelMyTurn.classList.add("hidden");
  dom.panelOpponentTurn.classList.add("hidden");
  dom.manualTurnControls.classList.add("hidden");
  showEndgameModal(
    seriesOver && seriesWinnerRole ? true : null,
    `Ambos fallaron al adivinar. ${result} Marcador: ${game.localNames.p1} ${game.playerRoundWins} - ${game.opponentRoundWins} ${game.localNames.p2}.`,
    game.localSecrets.p1,
    game.localSecrets.p2,
  );
}

function handleLocalFailedGuess(char) {
  const otherRole = game.myRole === "p1" ? "p2" : "p1";
  game.localMissedGuess[game.myRole] = true;
  if (game.localMissedGuess[otherRole]) {
    if (game.doubleMissAction === "continue") {
      finishLocalDraw();
    } else {
      showToast("Ambos fallaron. Se reinicia la ronda sin sumar puntos.");
      startLocalRound(
        "Ambos fallaron al adivinar; elijan nuevos personajes para repetir la ronda.",
      );
    }
    return;
  }
  showToast(`No era ${char.name}. Ahora le toca a ${game.localNames[otherRole]}.`);
  game.localTurn = otherRole;
  game.turnNumber++;
  game.guessMode = false;
  showLocalHandoff(
    otherRole,
    "PASA EL DISPOSITIVO",
    `No era ${char.name}. Entrega el dispositivo a ${game.localNames[otherRole]} para continuar.`,
  );
}

/*************************************************************************
 * 7. RENDERIZADO DEL TABLERO Y PREGUNTAS
 *************************************************************************/
function isSelectingSecret() {
  if (game.mode === "CPU") return game.cpuPhase === "SELECT";
  if (game.mode === "LOCAL") {
    return (
      (game.localPhase === "SELECT_P1" && game.myRole === "p1") ||
      (game.localPhase === "SELECT_P2" && game.myRole === "p2")
    );
  }
  if (game.mode === "ONLINE" && game.roomData) {
    const mySecretKey = game.myRole === "p1" ? "p1Secret" : "p2Secret";
    return game.roomData.status === "SELECTING" && !game.roomData[mySecretKey];
  }
  return false;
}

function renderBoard() {
  dom.boardGrid.innerHTML = "";
  const selecting = isSelectingSecret();
  const category = CATEGORY_SETS[activeCategoryId];
  const cardBackLabel = category.boardLabel;

  CHARACTERS.forEach((char) => {
    const isFlipped = game.myFlipped.has(char.id);
    const scene = document.createElement("div");
    scene.className = `card-scene aspect-[3/4] cursor-pointer select-none ${category.cardClass || ""} ${isFlipped ? "is-flipped" : ""}`;
    scene.dataset.id = char.id;

    const highlightClass =
      selecting || (game.guessMode && !isFlipped)
        ? "pulse-gold border-[#F7D117]"
        : "border-black";

    scene.innerHTML = `
          <div class="card-inner">
            <div class="card-face bg-[#152538] border-2 ${highlightClass} shadow-[3px_3px_0_#000] flex flex-col">
              <div class="relative flex-1 overflow-hidden bg-[#0D1B2A]">
                ${getPortraitHTML(char)}
              </div>
              <div class="card-name-strip bg-[#E62429] border-t-2 border-black py-1 px-1 text-center">
                <span class="font-comic text-sm sm:text-base text-white tracking-wide leading-none block truncate">
                  ${char.name}
                </span>
              </div>
            </div>
            <div class="card-face card-back border-2 border-slate-700 flex flex-col items-center justify-center p-2 text-center">
              <span class="font-comic text-2xl text-[#E62429] opacity-80">${cardBackLabel}</span>
              <span class="text-[10px] text-slate-400 font-bold uppercase mt-1">Descartado</span>
              <span class="text-[10px] text-slate-500 mt-0.5 truncate max-w-full">${char.name}</span>
            </div>
          </div>
        `;
    scene.addEventListener("click", () => handleCardClick(char));
    dom.boardGrid.appendChild(scene);
  });

  dom.playerActiveCount.textContent = CHARACTERS.length - game.myFlipped.size;
}

function renderMySecretCard(char) {
  renderedPlayerSecret = char;
  dom.playerSecretLabel.textContent =
    game.mode === "LOCAL"
      ? `Personaje secreto de ${game.localNames[game.myRole]}`
      : "Tu Personaje Secreto";

  if (!char) {
    dom.playerSecretSlot.innerHTML =
      '<span class="material-symbols-rounded text-4xl text-[#F7D117]" aria-hidden="true">lock</span>';
    dom.playerSecretName.textContent = "Sin elegir";
    dom.playerSecretTags.innerHTML =
      '<span class="text-[11px] text-slate-400">Elige una tarjeta del tablero</span>';
    dom.playerSecretSlot.classList.add("border-dashed", "border-slate-500");
    dom.playerSecretSlot.classList.remove("border-[#F7D117]");
    dom.btnRevealSecret.hidden = true;
    game.secretRevealHeld = false;
    dom.btnRevealSecret.setAttribute("aria-pressed", "false");
    return;
  }

  dom.btnRevealSecret.hidden = false;
  dom.playerSecretSlot.classList.remove("border-dashed", "border-slate-500");
  dom.playerSecretSlot.classList.add("border-[#F7D117]");

  if (game.secretRevealHeld) {
    dom.playerSecretSlot.innerHTML = getPortraitHTML(char);
    dom.playerSecretName.textContent = char.name;
    dom.playerSecretTags.innerHTML = char.traits
      .slice(0, 4)
      .map(
        (t) =>
          `<span class="text-[10px] bg-[#0D1B2A] text-slate-200 px-1.5 py-0.5 rounded border border-slate-600">${t.replace("_", " ")}</span>`,
      )
      .join("");
    dom.btnRevealSecret.textContent = "SUELTA PARA OCULTAR";
    dom.btnRevealSecret.setAttribute(
      "aria-label",
      "Suelta para ocultar tu personaje secreto",
    );
    dom.btnRevealSecret.setAttribute("aria-pressed", "true");
    return;
  }

  dom.playerSecretSlot.innerHTML =
    '<span class="material-symbols-rounded text-4xl text-[#F7D117]" aria-hidden="true">lock</span>';
  dom.playerSecretName.textContent = "Personaje oculto";
  dom.playerSecretTags.innerHTML =
    '<span class="text-[11px] text-slate-400">Mantén presionado para revelarlo</span>';
  dom.btnRevealSecret.textContent = "VER MI PERSONAJE";
  dom.btnRevealSecret.setAttribute(
    "aria-label",
    "Mantén presionado para ver tu personaje secreto",
  );
  dom.btnRevealSecret.setAttribute("aria-pressed", "false");
}

function setSecretRevealHeld(held) {
  if (game.secretRevealHeld === held) return;
  game.secretRevealHeld = held;
  renderMySecretCard(renderedPlayerSecret);
}

function renderQuestionsList(disabledAll = false) {
  dom.questionsList.innerHTML = "";
  QUESTIONS.forEach((q) => {
    const used = game.myUsedQuestions.has(q.id);
    const btn = document.createElement("button");
    btn.disabled = disabledAll || used;
    btn.className = `comic-btn w-full text-left px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-between ${
      used
        ? "bg-slate-800 text-slate-500 line-through"
        : "bg-[#0D1B2A] hover:bg-[#1b2f47] text-white"
    }`;
    btn.innerHTML = `<span>${q.text}</span>${used ? '<span class="text-[10px] text-slate-400">Usada</span>' : '<span class="text-[#F7D117]">➔</span>'}`;
    btn.addEventListener("click", () => sendQuestion(q.text, q.trait, q.id));
    dom.questionsList.appendChild(btn);
  });
}

function renderHistory(entries) {
  if (!entries || entries.length === 0) {
    dom.historyLog.innerHTML =
      '<p class="text-slate-400 italic">Aún no se han hecho preguntas.</p>';
    return;
  }
  dom.historyLog.innerHTML = "";
  [...entries].reverse().forEach((e) => {
    const div = document.createElement("div");
    const isMe =
      e.by === game.nickname || (game.mode === "CPU" && e.by === "Tú");
    div.className = `p-2 rounded-lg border ${
      isMe
        ? "bg-sky-950/60 border-sky-800/60"
        : "bg-red-950/60 border-red-800/60"
    }`;
    const ansHtml =
      e.answer === null || e.answer === undefined
        ? '<span class="px-1.5 py-0.5 rounded text-[10px] bg-slate-700 text-slate-300">...</span>'
        : `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold ${e.answer ? "bg-emerald-500 text-black" : "bg-[#E62429] text-white"}">${e.answer ? "SÍ" : "NO"}</span>`;
    div.innerHTML = `
          <div class="flex items-center justify-between font-bold mb-0.5">
            <span class="${isMe ? "text-sky-300" : "text-red-300"}">${e.by}</span>
            ${ansHtml}
          </div>
          <p class="text-slate-200">${e.text}</p>
        `;
    dom.historyLog.appendChild(div);
  });
}

/*************************************************************************
 * 8. MULTIJUGADOR ONLINE (FIRESTORE EN TIEMPO REAL)
 *************************************************************************/
function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++)
    code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

async function createOnlineRoom() {
  if (!currentUser || !db) {
    showToast("El modo online no está disponible. Prueba el modo VS CPU.");
    return;
  }
  const roundLimit = getSelectedRoundLimit();
  if (!setActiveCategory(activeCategoryId)) return;
  game.nickname = dom.inputNickname.value.trim() || "Jugador 1";
  const code = generateRoomCode();
  game.mode = "ONLINE";
  game.roomCode = code;
  game.myRole = "p1";
  game.roomData = null;
  game.roundLimit = roundLimit;
  game.doubleMissAction = getSelectedDoubleMissAction();
  resetLocalBoardState();

  try {
    await setDoc(getRoomRef(code), {
      code,
      status: "WAITING",
      category: activeCategoryId,
      roundLimit: game.roundLimit,
      doubleMissAction: game.doubleMissAction,
      roundNumber: 1,
      p1RoundWins: 0,
      p2RoundWins: 0,
      p1MissedGuess: false,
      p2MissedGuess: false,
      roundNotice: "",
      p1Uid: currentUser.uid,
      p1Name: game.nickname,
      p1Secret: null,
      p1ActiveCount: CHARACTER_COUNT,
      p2Uid: null,
      p2Name: null,
      p2Secret: null,
      p2ActiveCount: CHARACTER_COUNT,
      turn: "p1",
      turnNumber: 1,
      pendingQuestion: null,
      history: [],
      winnerRole: null,
      winReason: "",
    });

    dom.waitingRoomCode.textContent = code;
    const doubleMissDescription =
      game.doubleMissAction === "continue"
        ? "pasar a la siguiente ronda sin puntos"
        : "repetir la ronda";
    dom.waitingRoundInfo.textContent = `Categoría: ${CATEGORY_SETS[activeCategoryId].label}. ${game.roundLimit} rondas. Doble fallo: ${doubleMissDescription}.`;
    showScreen("WAITING");
    subscribeToRoom(code);
  } catch (err) {
    console.error(err);
    showToast("Error al crear la sala. Intenta de nuevo.");
  }
}

async function joinOnlineRoom(nickname) {
  const code = dom.inputRoomCode.value.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) {
    showToast("Ingresa un código de sala válido de 6 caracteres.");
    dom.inputRoomCode.focus();
    return;
  }
  const playerName = nickname.trim();
  if (!playerName) {
    showToast("Escribe tu nombre para unirte a la partida.");
    dom.inputJoinNickname.focus();
    return;
  }
  if (!currentUser || !db) {
    showToast("El modo online no está disponible. Prueba el modo VS CPU.");
    return;
  }
  game.nickname = playerName;

  try {
    const snap = await getDoc(getRoomRef(code));
    if (!snap.exists()) {
      showToast("No existe ninguna sala con ese código.");
      return;
    }
    const data = snap.data();
    if (data.status !== "WAITING" && data.p2Uid !== currentUser.uid) {
      showToast("Esa sala ya está llena o en curso.");
      return;
    }
    if (!setActiveCategory(data.category || "marvel")) return;

    game.mode = "ONLINE";
    game.roomCode = code;
    game.myRole = "p2";
    game.roomData = null;
    resetLocalBoardState();

    await updateDoc(getRoomRef(code), {
      p2Uid: currentUser.uid,
      p2Name: game.nickname,
      status: "SELECTING",
    });

    subscribeToRoom(code);
  } catch (err) {
    console.error(err);
    showToast("No se pudo unir a la sala.");
  }
}

function subscribeToRoom(code) {
  if (roomUnsubscribe) roomUnsubscribe();
  roomUnsubscribe = onSnapshot(
    getRoomRef(code),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      if (
        data.category &&
        data.category !== activeCategoryId &&
        !setActiveCategory(data.category)
      )
        return;
      const previousRoomData = game.roomData;
      game.roomData = data;
      syncOnlineUI(data, previousRoomData);
    },
    (err) => {
      console.error("Error onSnapshot:", err);
      showToast("Se perdió la conexión con la sala.");
    },
  );
}

function syncOnlineUI(data, previousRoomData) {
  if (data.status === "WAITING") {
    showScreen("WAITING");
    return;
  }

  showScreen("GAME");
  const oppRole = game.myRole === "p1" ? "p2" : "p1";
  const oppName = data[oppRole + "Name"] || "Rival";
  const mySecretId = data[game.myRole + "Secret"];
  const oppSecretId = data[oppRole + "Secret"];

  dom.headerModeLabel.textContent = `Sala ${data.code} • vs ${oppName}`;
  dom.opponentCountLabel.textContent = `${oppName}:`;
  dom.opponentActiveCount.textContent =
    data[oppRole + "ActiveCount"] ?? CHARACTER_COUNT;
  dom.turnCounter.textContent = `Turno ${data.turnNumber || 1}`;
  dom.customQuestionBox.classList.add("hidden");
  dom.askControls.classList.add("hidden");
  dom.manualTurnControls.classList.add("hidden");
  dom.historyPanel.classList.add("hidden");
  renderRoundStatus(
    data.roundNumber || 1,
    data.roundLimit || 3,
    data[game.myRole + "RoundWins"] || 0,
    data[oppRole + "RoundWins"] || 0,
    oppName,
  );

  const mySecretChar = CHARACTERS.find((c) => c.id === mySecretId) || null;
  renderMySecretCard(mySecretChar);
  renderHistory(data.history || []);

  if (
    data.status === "SELECTING" &&
    !mySecretId &&
    (previousRoomData?.status !== "SELECTING" ||
      previousRoomData.roundNumber !== data.roundNumber)
  ) {
    resetLocalBoardState();
  }

  if (data.status === "SELECTING") {
    dom.endgameModal.classList.add("hidden");
    dom.panelSetup.classList.remove("hidden");
    dom.panelMyTurn.classList.add("hidden");
    dom.panelOpponentTurn.classList.add("hidden");
    dom.manualTurnControls.classList.add("hidden");
    dom.waitingAnswerBox.classList.add("hidden");
    dom.receivedAnswerBox.classList.add("hidden");
    dom.btnGuessMode.classList.add("hidden");
    dom.phaseBadge.textContent = "SELECCIÓN";

    if (!mySecretId) {
      dom.btnRandomPick.classList.remove("hidden");
      dom.setupTitle.textContent = "¡ELIGE TU PERSONAJE SECRETO!";
      dom.setupDesc.textContent =
        "Haz clic en cualquier tarjeta del tablero. Tu rival no podrá verlo.";
      dom.statusText.textContent =
        data.roundNotice || "Elige tu personaje secreto en el tablero.";
    } else {
      dom.btnRandomPick.classList.add("hidden");
      setIconText(dom.setupTitle, "hourglass_top", "ESPERANDO AL RIVAL...");
      dom.setupDesc.textContent = `Ya elegiste a ${mySecretChar.name}. Esperando a que ${oppName} elija su personaje.`;
      dom.statusText.textContent = `Esperando a que ${oppName} elija su personaje secreto...`;
    }
    renderBoard();
    return;
  }

  if (data.status === "PLAYING") {
    dom.endgameModal.classList.add("hidden");
    dom.panelSetup.classList.add("hidden");
    dom.btnRandomPick.classList.add("hidden");

    const isMyTurn = data.turn === game.myRole;

    if (isMyTurn) {
      dom.phaseBadge.textContent = "TU TURNO";
      dom.panelOpponentTurn.classList.add("hidden");
      dom.panelMyTurn.classList.remove("hidden");
      dom.manualTurnControls.classList.remove("hidden");
      dom.btnGuessMode.classList.remove("hidden");
      dom.waitingAnswerBox.classList.add("hidden");
      dom.receivedAnswerBox.classList.add("hidden");
      dom.manualTurnPrompt.textContent =
        "Haz tu pregunta en voz alta. El rival responde SÍ o NO; ambos recuerden de memoria la pregunta y la respuesta.";
      dom.statusText.textContent =
        "Haz la pregunta en voz alta, escucha la respuesta y marca las tarjetas que descartas. No se guardan preguntas ni respuestas.";
    } else {
      game.guessMode = false;
      dom.phaseBadge.textContent = `TURNO DE ${oppName.toUpperCase()}`;
      dom.panelMyTurn.classList.add("hidden");
      dom.panelOpponentTurn.classList.remove("hidden");
      dom.btnGuessMode.classList.add("hidden");
      dom.oppTurnTitle.textContent = `TURNO DE ${oppName.toUpperCase()}`;
      dom.cpuErrorMsg.classList.add("hidden");
      dom.oppQuestionBox.classList.add("hidden");
      dom.oppThinkingBox.classList.remove("hidden");
      setIconText(
        dom.oppThinkingText,
        "hourglass_top",
        `${oppName} está preguntando en persona. Escucha y responde SÍ o NO.`,
      );
      dom.statusText.textContent =
        `Es el turno de ${oppName}. Respóndele en voz alta y recuerda la respuesta.`;
    }
    renderBoard();
    return;
  }

  if (
    data.status === "ROUND_OVER" ||
    data.status === "SERIES_OVER" ||
    data.status === "GAME_OVER"
  ) {
    const seriesOver = data.status !== "ROUND_OVER";
    const roundResult = seriesOver ? data.winnerRole : data.roundWinnerRole;
    const iWon =
      roundResult === "draw" ? null : roundResult === game.myRole;
    dom.btnRematch.textContent = seriesOver ? "NUEVA SERIE" : "SIGUIENTE RONDA";
    const message = seriesOver
      ? data.winReason
      : `${data.winReason} Pulsa “Siguiente ronda” para continuar.`;
    const oppSecretChar = CHARACTERS.find((c) => c.id === oppSecretId);
    showEndgameModal(iWon, message, mySecretChar, oppSecretChar);
  }
}

/*************************************************************************
 * 9. MODO 1 JUGADOR VS CPU
 *************************************************************************/
function startCpuSeries() {
  if (!setActiveCategory(activeCategoryId)) return;
  const roundLimit = getSelectedRoundLimit();
  game.roundLimit = roundLimit;
  game.doubleMissAction = getSelectedDoubleMissAction();
  game.roundNumber = 1;
  game.playerRoundWins = 0;
  game.opponentRoundWins = 0;
  startCpuRound();
}

function startCpuRound(roundNotice = "") {
  game.mode = "CPU";
  game.nickname = "Tú";
  game.myRole = "p1";
  resetLocalBoardState();
  game.cpuPhase = "SELECT";
  game.mySecret = null;
  game.cpuSecret = null;
  game.cpuCandidates = CHARACTERS.map((c) => c.id);
  game.turnNumber = 0;
  game.playerMissedGuess = false;
  game.opponentMissedGuess = false;

  dom.headerModeLabel.textContent = "1 Jugador vs CPU (IA)";
  dom.opponentCountLabel.textContent = "CPU:";
  dom.opponentActiveCount.textContent = CHARACTER_COUNT;
  renderRoundStatus(
    game.roundNumber,
    game.roundLimit,
    game.playerRoundWins,
    game.opponentRoundWins,
    "CPU",
  );
  dom.turnCounter.textContent = "Turno 0";
  dom.customQuestionBox.classList.add("hidden");
  dom.manualTurnControls.classList.add("hidden");
  dom.historyPanel.classList.remove("hidden");
  dom.endgameModal.classList.add("hidden");
  dom.panelSetup.classList.remove("hidden");
  dom.panelMyTurn.classList.add("hidden");
  dom.panelOpponentTurn.classList.add("hidden");
  dom.btnRandomPick.classList.remove("hidden");
  dom.btnGuessMode.classList.add("hidden");
  dom.phaseBadge.textContent = "SELECCIÓN";
  dom.setupTitle.textContent = "¡ELIGE TU PERSONAJE SECRETO!";
  dom.setupDesc.textContent =
    CATEGORY_SETS[activeCategoryId].setupDescription(CHARACTER_COUNT);
  dom.statusText.textContent =
    roundNotice ||
    'Elige tu personaje secreto en el tablero (o pulsa "Al azar").';
  dom.btnRematch.textContent = "SIGUIENTE RONDA";

  renderMySecretCard(null);
  renderHistory([]);
  showScreen("GAME");
  renderBoard();
}

function finishCpuRound(playerWon, reason) {
  if (playerWon) {
    game.playerRoundWins++;
  } else {
    game.opponentRoundWins++;
  }

  const seriesOver = game.roundNumber >= game.roundLimit;
  const seriesResult =
    game.playerRoundWins === game.opponentRoundWins
      ? null
      : game.playerRoundWins > game.opponentRoundWins;
  game.cpuPhase = seriesOver ? "SERIES_OVER" : "ROUND_OVER";
  dom.btnRematch.textContent = seriesOver ? "NUEVA SERIE" : "SIGUIENTE RONDA";
  renderRoundStatus(
    game.roundNumber,
    game.roundLimit,
    game.playerRoundWins,
    game.opponentRoundWins,
    "CPU",
  );

  const message = seriesOver
    ? `${seriesResult === null ? "La serie terminó en empate." : seriesResult ? "¡Ganaste la serie!" : "La CPU ganó la serie."} ${reason} Marcador final: Tú ${game.playerRoundWins} - ${game.opponentRoundWins} CPU.`
    : `${reason} Ronda ${game.roundNumber} de ${game.roundLimit}. Marcador: Tú ${game.playerRoundWins} - ${game.opponentRoundWins} CPU.`;
  showEndgameModal(
    seriesOver ? seriesResult : playerWon,
    message,
    game.mySecret,
    game.cpuSecret,
  );
}

function finishCpuDraw() {
  const seriesOver = game.roundNumber >= game.roundLimit;
  const seriesResult =
    game.playerRoundWins === game.opponentRoundWins
      ? null
      : game.playerRoundWins > game.opponentRoundWins;
  game.cpuPhase = seriesOver ? "SERIES_OVER" : "ROUND_OVER";
  dom.btnRematch.textContent = seriesOver ? "NUEVA SERIE" : "SIGUIENTE RONDA";
  renderRoundStatus(
    game.roundNumber,
    game.roundLimit,
    game.playerRoundWins,
    game.opponentRoundWins,
    "CPU",
  );

  const result = seriesOver
    ? seriesResult === null
      ? "La serie terminó en empate."
      : seriesResult
        ? "¡Ganaste la serie!"
        : "La CPU ganó la serie."
    : `Ronda ${game.roundNumber} de ${game.roundLimit}.`;
  showEndgameModal(
    seriesOver ? seriesResult : null,
    `Ambos fallaron: la ronda queda sin puntos. ${result} Marcador: Tú ${game.playerRoundWins} - ${game.opponentRoundWins} CPU.`,
    game.mySecret,
    game.cpuSecret,
  );
}

function resolveCpuDoubleMiss() {
  if (game.doubleMissAction === "continue") {
    finishCpuDraw();
  } else {
    restartCpuRound();
  }
}

function restartCpuRound() {
  showToast(
    "Ambos fallaron al adivinar. La ronda se reinicia sin sumar puntos.",
  );
  startCpuRound(
    "Ambos fallaron al adivinar; elige un nuevo personaje para repetir esta ronda.",
  );
}

function handleCpuFailedGuess(guessedChar) {
  game.opponentMissedGuess = true;
  game.cpuHistory.push({
    by: "CPU",
    text: `Intentó adivinar: ¿Eras ${guessedChar.name}?`,
    answer: false,
  });
  renderHistory(game.cpuHistory);

  if (game.playerMissedGuess) {
    resolveCpuDoubleMiss();
    return;
  }

  showToast(`La CPU falló con ${guessedChar.name}. La ronda continúa.`);
  cpuStartMyTurn();
}

function cpuStartMyTurn() {
  game.cpuPhase = "MY_TURN";
  game.guessMode = false;

  dom.phaseBadge.textContent = "TU TURNO";
  dom.panelOpponentTurn.classList.add("hidden");
  dom.panelMyTurn.classList.remove("hidden");
  dom.manualTurnControls.classList.add("hidden");
  dom.waitingAnswerBox.classList.add("hidden");
  dom.receivedAnswerBox.classList.add("hidden");
  dom.askControls.classList.remove("hidden");
  dom.customQuestionBox.classList.remove("hidden");
  dom.btnGuessMode.classList.remove("hidden");
  setIconText(dom.btnGuessMode, "ads_click", "¡ADIVINAR PERSONAJE!");
  dom.btnGuessMode.classList.remove("bg-[#E62429]", "text-white");
  dom.btnGuessMode.classList.add("bg-[#F7D117]", "text-black");
  dom.statusText.textContent =
    "¡Es tu turno! Elige una pregunta de rasgos o adivina el personaje de la CPU.";
  dom.turnCounter.textContent = `Turno ${game.turnNumber}`;

  renderBoard();
  renderQuestionsList(false);
}

function cpuStartOpponentTurn() {
  game.cpuPhase = "CPU_TURN";
  game.guessMode = false;
  dom.phaseBadge.textContent = "TURNO DE LA CPU";
  dom.panelMyTurn.classList.add("hidden");
  dom.panelOpponentTurn.classList.remove("hidden");
  dom.manualTurnControls.classList.add("hidden");
  dom.btnGuessMode.classList.add("hidden");
  dom.oppTurnTitle.textContent = "TURNO DE LA CPU";
  dom.cpuErrorMsg.classList.add("hidden");

  if (game.cpuCandidates.length <= 1) {
    const guessId = game.cpuCandidates[0] || CHARACTERS[0].id;
    const guessChar = CHARACTERS.find((c) => c.id === guessId);
    const cpuWon = guessChar.id === game.mySecret.id;
    setTimeout(() => {
      if (cpuWon) {
        finishCpuRound(
          false,
          `La CPU dedujo que tu personaje era ${guessChar.name}.`,
        );
      } else {
        handleCpuFailedGuess(guessChar);
      }
    }, 600);
    return;
  }

  const available = QUESTIONS.filter((q) => !game.cpuUsedQuestions.has(q.id));
  let bestQ = null;
  let bestDiff = Infinity;
  const total = game.cpuCandidates.length;

  available.forEach((q) => {
    const yesCount = game.cpuCandidates.filter((id) => {
      const c = CHARACTERS.find((ch) => ch.id === id);
      return c.traits.includes(q.trait);
    }).length;
    if (yesCount === 0 || yesCount === total) return;
    const diff = Math.abs(yesCount - total / 2);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestQ = q;
    }
  });

  if (!bestQ) {
    const pickId =
      game.cpuCandidates[Math.floor(Math.random() * game.cpuCandidates.length)];
    const pickChar = CHARACTERS.find((c) => c.id === pickId);
    const cpuWon = pickChar.id === game.mySecret.id;
    setTimeout(() => {
      if (cpuWon) {
        finishCpuRound(false, `La CPU acertó: eras ${pickChar.name}.`);
      } else {
        handleCpuFailedGuess(pickChar);
      }
    }, 600);
    return;
  }

  game.currentCpuQ = bestQ;
  game.cpuUsedQuestions.add(bestQ.id);
  dom.oppThinkingBox.classList.add("hidden");
  dom.oppQuestionBox.classList.remove("hidden");
  dom.oppQuestionText.textContent = bestQ.text;
  dom.statusText.textContent = `La CPU pregunta: "${bestQ.text}"`;
  SoundFX.notify();
}

/*************************************************************************
 * 10. ACCIONES COMPARTIDAS (SELECCIÓN, PREGUNTAR, RESPONDER, ADIVINAR)
 *************************************************************************/
function resetLocalBoardState() {
  game.myFlipped = new Set();
  game.myUsedQuestions = new Set();
  game.cpuUsedQuestions = new Set();
  game.guessMode = false;
  game.pendingGuessChar = null;
  game.cpuHistory = [];
}

async function handleCardClick(char) {
  if (isSelectingSecret()) {
    SoundFX.yes();
    if (game.mode === "CPU") {
      game.mySecret = char;
      game.cpuSecret =
        CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)];
      game.turnNumber = 1;
      dom.panelSetup.classList.add("hidden");
      dom.btnRandomPick.classList.add("hidden");
      renderMySecretCard(char);
      cpuStartMyTurn();
    } else if (game.mode === "LOCAL") {
      game.localSecrets[game.myRole] = char;
      dom.btnRandomPick.classList.add("hidden");
      renderMySecretCard(char);
      if (game.myRole === "p1") {
        game.localPhase = "SELECT_P2";
        showLocalHandoff(
          "p2",
          "PASA EL DISPOSITIVO",
          `Entrega el dispositivo a ${game.localNames.p2}. ${game.localNames.p1} debe apartar la mirada mientras ${game.localNames.p2} elige.`,
        );
      } else {
        game.localPhase = "PLAYING";
        game.localTurn = "p1";
        game.turnNumber = 1;
        showLocalHandoff(
          "p1",
          "PERSONAJES ELEGIDOS",
          `Pasa el dispositivo a ${game.localNames.p1} para comenzar.`,
        );
      }
    } else if (game.mode === "ONLINE" && currentUser) {
      const myKey = game.myRole === "p1" ? "p1Secret" : "p2Secret";
      const oppKey = game.myRole === "p1" ? "p2Secret" : "p1Secret";
      const updates = { [myKey]: char.id };
      if (game.roomData && game.roomData[oppKey]) {
        updates.status = "PLAYING";
      }
      await updateDoc(getRoomRef(game.roomCode), updates);
    }
    return;
  }

  if (game.guessMode) {
    if (game.myFlipped.has(char.id)) return;
    game.pendingGuessChar = char;
    dom.guessModalAvatar.innerHTML = getPortraitHTML(char);
    dom.guessModalName.textContent = char.name;
    dom.guessModal.classList.remove("hidden");
    return;
  }

  SoundFX.flip();
  if (game.myFlipped.has(char.id)) {
    game.myFlipped.delete(char.id);
  } else {
    game.myFlipped.add(char.id);
  }
  const cardEl = dom.boardGrid.querySelector(`[data-id="${char.id}"]`);
  if (cardEl) cardEl.classList.toggle("is-flipped");

  const activeCount = CHARACTERS.length - game.myFlipped.size;
  dom.playerActiveCount.textContent = activeCount;

  if (game.mode === "ONLINE" && currentUser && game.roomCode) {
    const countKey = game.myRole === "p1" ? "p1ActiveCount" : "p2ActiveCount";
    updateDoc(getRoomRef(game.roomCode), { [countKey]: activeCount }).catch(
      () => {},
    );
  }
}

async function sendQuestion(text, trait = null, qId = null, isNegated = false) {
  if (!text.trim()) return;
  if (qId) game.myUsedQuestions.add(qId);

  if (game.mode === "CPU") {
    if (game.cpuPhase !== "MY_TURN") return;
    const hasTrait = game.cpuSecret.traits.includes(trait);
    const ans = isNegated ? !hasTrait : hasTrait;
    ans ? SoundFX.yes() : SoundFX.no();
    game.cpuHistory.push({ by: "Tú", text, answer: ans });
    renderHistory(game.cpuHistory);

    dom.askControls.classList.add("hidden");
    dom.receivedAnswerBox.classList.remove("hidden");
    dom.ansQuestionText.textContent = text;
    dom.ansBadge.textContent = ans ? "¡SÍ!" : "¡NO!";
    dom.receivedAnswerBox.className = `p-3 rounded-xl border-2 border-black text-center space-y-2 ${
      ans ? "bg-emerald-900/60 text-emerald-300" : "bg-red-900/60 text-red-300"
    }`;
    dom.statusText.textContent = `La CPU respondió: ${ans ? "¡SÍ!" : "¡NO!"}. Descarta tarjetas y pulsa "Terminar Turno".`;
    dom.inputCustomQuestion.value = "";
  }
}

async function answerOpponentQuestion(saysYes) {
  if (game.mode === "CPU") {
    const q = game.currentCpuQ;
    const actual = game.mySecret.traits.includes(q.trait);
    if (saysYes !== actual) {
      SoundFX.no();
      dom.cpuErrorMsg.textContent = `¡Ups! Revisa a ${game.mySecret.name}: la respuesta correcta es ${actual ? "SÍ" : "NO"}.`;
      dom.cpuErrorMsg.classList.remove("hidden");
      return;
    }
    actual ? SoundFX.yes() : SoundFX.no();
    dom.cpuErrorMsg.classList.add("hidden");
    game.cpuHistory.push({ by: "CPU", text: q.text, answer: actual });
    renderHistory(game.cpuHistory);

    game.cpuCandidates = game.cpuCandidates.filter((id) => {
      const c = CHARACTERS.find((ch) => ch.id === id);
      return c.traits.includes(q.trait) === actual;
    });
    dom.opponentActiveCount.textContent = game.cpuCandidates.length;
    game.turnNumber++;
    cpuStartMyTurn();
  }
}

async function endMyTurn() {
  if (game.mode === "LOCAL") {
    passLocalTurn();
  } else if (game.mode === "CPU") {
    cpuStartOpponentTurn();
  } else if (game.mode === "ONLINE" && currentUser) {
    const nextTurn = game.myRole === "p1" ? "p2" : "p1";
    await updateDoc(getRoomRef(game.roomCode), {
      turn: nextTurn,
      turnNumber: (game.roomData.turnNumber || 1) + 1,
      pendingQuestion: null,
    });
  }
}

async function finishOnlineRound(winnerRole, guessedName) {
  const data = game.roomData;
  const p1RoundWins = (data.p1RoundWins || 0) + (winnerRole === "p1" ? 1 : 0);
  const p2RoundWins = (data.p2RoundWins || 0) + (winnerRole === "p2" ? 1 : 0);
  const roundLimit = data.roundLimit || 3;
  const roundNumber = data.roundNumber || 1;
  const seriesOver = roundNumber >= roundLimit;
  const seriesWinnerRole =
    p1RoundWins === p2RoundWins
      ? "draw"
      : p1RoundWins > p2RoundWins
        ? "p1"
        : "p2";
  const roundWinnerName = data[winnerRole + "Name"] || game.nickname;
  const seriesWinnerName =
    seriesWinnerRole === "draw"
      ? "Empate"
      : data[seriesWinnerRole + "Name"] ||
        (seriesWinnerRole === "p1" ? "Jugador 1" : "Jugador 2");
  const score = `Marcador: ${data.p1Name || "Jugador 1"} ${p1RoundWins} - ${p2RoundWins} ${data.p2Name || "Jugador 2"}.`;
  const winReason = seriesOver
    ? seriesWinnerRole === "draw"
      ? `La serie terminó en empate. ${roundWinnerName} ganó la última ronda al adivinar ${guessedName}. ${score}`
      : `¡${seriesWinnerName} ganó la serie! ${roundWinnerName} ganó la última ronda al adivinar ${guessedName}. ${score}`
    : `${roundWinnerName} ganó la ronda ${roundNumber} al adivinar ${guessedName}. ${score}`;

  await updateDoc(getRoomRef(game.roomCode), {
    status: seriesOver ? "SERIES_OVER" : "ROUND_OVER",
    p1RoundWins,
    p2RoundWins,
    roundWinnerRole: winnerRole,
    winnerRole: seriesOver ? seriesWinnerRole : null,
    winReason,
  });
}

async function finishOnlineDraw() {
  const data = game.roomData;
  const p1RoundWins = data.p1RoundWins || 0;
  const p2RoundWins = data.p2RoundWins || 0;
  const roundLimit = data.roundLimit || 3;
  const roundNumber = data.roundNumber || 1;
  const seriesOver = roundNumber >= roundLimit;
  const seriesWinnerRole =
    p1RoundWins === p2RoundWins
      ? "draw"
      : p1RoundWins > p2RoundWins
        ? "p1"
        : "p2";
  const seriesWinnerName =
    seriesWinnerRole === "draw"
      ? "Empate"
      : data[seriesWinnerRole + "Name"] ||
        (seriesWinnerRole === "p1" ? "Jugador 1" : "Jugador 2");
  const score = `Marcador: ${data.p1Name || "Jugador 1"} ${p1RoundWins} - ${p2RoundWins} ${data.p2Name || "Jugador 2"}.`;
  const winReason = seriesOver
    ? seriesWinnerRole === "draw"
      ? `La serie terminó en empate tras el doble fallo. ${score}`
      : `¡${seriesWinnerName} ganó la serie! La última ronda terminó en empate por doble fallo. ${score}`
    : `La ronda ${roundNumber} terminó en empate por doble fallo; no se suman puntos. ${score}`;

  await updateDoc(getRoomRef(game.roomCode), {
    status: seriesOver ? "SERIES_OVER" : "ROUND_OVER",
    roundWinnerRole: "draw",
    winnerRole: seriesOver ? seriesWinnerRole : null,
    winReason,
  });
}

async function restartOnlineRound() {
  showToast(
    "Ambos fallaron al adivinar. La ronda se reinicia sin sumar puntos.",
  );
  await updateDoc(getRoomRef(game.roomCode), {
    status: "SELECTING",
    p1Secret: null,
    p2Secret: null,
    p1ActiveCount: CHARACTER_COUNT,
    p2ActiveCount: CHARACTER_COUNT,
    turn: "p1",
    turnNumber: 1,
    pendingQuestion: null,
    history: [],
    p1MissedGuess: false,
    p2MissedGuess: false,
    winnerRole: null,
    roundWinnerRole: null,
    winReason: "",
    roundNotice:
      "Ambos fallaron al adivinar; elige un nuevo personaje para repetir esta ronda.",
  });
}

async function confirmGuess() {
  dom.guessModal.classList.add("hidden");
  const guessed = game.pendingGuessChar;
  if (!guessed) return;
  game.guessMode = false;

  if (game.mode === "LOCAL") {
    const opponentRole = game.myRole === "p1" ? "p2" : "p1";
    const opponentSecret = game.localSecrets[opponentRole];
    if (guessed.id === opponentSecret.id) {
      finishLocalRound(game.myRole, guessed.name);
    } else {
      SoundFX.no();
      game.myFlipped.add(guessed.id);
      renderBoard();
      handleLocalFailedGuess(guessed);
    }
  } else if (game.mode === "CPU") {
    if (guessed.id === game.cpuSecret.id) {
      finishCpuRound(
        true,
        `¡Adivinaste el personaje secreto de la CPU: ${game.cpuSecret.name}!`,
      );
    } else {
      SoundFX.no();
      game.myFlipped.add(guessed.id);
      game.cpuHistory.push({
        by: "Tú",
        text: `¿Es ${guessed.name}?`,
        answer: false,
      });
      renderHistory(game.cpuHistory);
      renderBoard();
      game.playerMissedGuess = true;
      if (game.opponentMissedGuess) {
        resolveCpuDoubleMiss();
        return;
      }
      showToast(
        `¡Fallaste! No era ${guessed.name}. Se descarta y pasa el turno.`,
      );
      cpuStartOpponentTurn();
    }
  } else if (game.mode === "ONLINE" && currentUser && game.roomData) {
    const oppRole = game.myRole === "p1" ? "p2" : "p1";
    const oppSecretId = game.roomData[oppRole + "Secret"];

    if (guessed.id === oppSecretId) {
      await finishOnlineRound(game.myRole, guessed.name);
    } else {
      SoundFX.no();
      game.myFlipped.add(guessed.id);
      const countKey = game.myRole === "p1" ? "p1ActiveCount" : "p2ActiveCount";
      const missKey = game.myRole + "MissedGuess";
      const newHistory = [
        ...(game.roomData.history || []),
        {
          by: game.nickname,
          text: `Intentó adivinar: ¿Es ${guessed.name}?`,
          answer: false,
        },
      ];
      if (game.roomData[oppRole + "MissedGuess"]) {
        if (game.roomData.doubleMissAction === "continue") {
          await finishOnlineDraw();
        } else {
          await restartOnlineRound();
        }
        return;
      }
      showToast(
        `¡No era ${guessed.name}! Se descarta la tarjeta y pasa el turno.`,
      );
      await updateDoc(getRoomRef(game.roomCode), {
        [countKey]: CHARACTERS.length - game.myFlipped.size,
        [missKey]: true,
        history: newHistory,
        turn: oppRole,
        turnNumber: (game.roomData.turnNumber || 1) + 1,
        pendingQuestion: null,
      });
    }
  }
}

function showEndgameModal(iWon, reason, myChar, oppChar) {
  if (dom.endgameModal.classList.contains("hidden")) {
    if (iWon === true) SoundFX.win();
    else if (iWon === false) SoundFX.lose();
  }
  const isDraw = iWon === null;
  setIconText(
    dom.endgameBadge,
    isDraw ? "handshake" : iWon ? "emoji_events" : "cancel",
    isDraw ? "EMPATE" : iWon ? "¡VICTORIA!" : "DERROTA",
  );
  dom.endgameBadge.className = `inline-block font-comic text-4xl px-5 py-1 rounded-xl border-2 border-black shadow-md ${
    isDraw
      ? "bg-sky-400 text-black"
      : iWon
        ? "bg-[#F7D117] text-black"
        : "bg-[#E62429] text-white"
  }`;
  dom.endgameMessage.textContent = reason;
  if (game.mode === "LOCAL") {
    dom.endMyLabel.textContent = game.localNames.p1;
    dom.endOppLabel.textContent = game.localNames.p2;
  } else {
    dom.endMyLabel.textContent = "Tu personaje";
    dom.endOppLabel.textContent = "Personaje Rival";
  }
  if (myChar) {
    dom.endMyImg.innerHTML = getPortraitHTML(myChar);
    dom.endMyName.textContent = myChar.name;
  }
  if (oppChar) {
    dom.endOppImg.innerHTML = getPortraitHTML(oppChar);
    dom.endOppName.textContent = oppChar.name;
  }
  dom.endgameModal.classList.remove("hidden");
}

async function triggerRematch() {
  if (game.mode === "LOCAL") {
    if (game.localPhase === "ROUND_OVER") {
      game.roundNumber++;
      startLocalRound();
    } else if (game.localPhase === "SERIES_OVER") {
      startLocalSeries();
    }
  } else if (game.mode === "CPU") {
    if (game.cpuPhase === "ROUND_OVER") {
      game.roundNumber++;
      startCpuRound();
    } else if (game.cpuPhase === "SERIES_OVER") {
      startCpuSeries();
    }
  } else if (game.mode === "ONLINE" && currentUser && game.roomCode) {
    const data = game.roomData;
    if (
      !data ||
      (data.status !== "ROUND_OVER" &&
        data.status !== "SERIES_OVER" &&
        data.status !== "GAME_OVER")
    )
      return;
    const newSeries =
      data.status === "SERIES_OVER" || data.status === "GAME_OVER";
    resetLocalBoardState();
    await updateDoc(getRoomRef(game.roomCode), {
      status: "SELECTING",
      roundNumber: newSeries ? 1 : (data.roundNumber || 1) + 1,
      p1RoundWins: newSeries ? 0 : data.p1RoundWins || 0,
      p2RoundWins: newSeries ? 0 : data.p2RoundWins || 0,
      p1MissedGuess: false,
      p2MissedGuess: false,
      roundNotice: "",
      p1Secret: null,
      p2Secret: null,
      p1ActiveCount: CHARACTER_COUNT,
      p2ActiveCount: CHARACTER_COUNT,
      turn: "p1",
      turnNumber: 1,
      pendingQuestion: null,
      history: [],
      winnerRole: null,
      roundWinnerRole: null,
      winReason: "",
    });
  }
}

function leaveToLobby() {
  if (roomUnsubscribe) {
    roomUnsubscribe();
    roomUnsubscribe = null;
  }
  dom.endgameModal.classList.add("hidden");
  dom.guessModal.classList.add("hidden");
  if (dom.localHandoff.open) dom.localHandoff.close();
  game.localHandoffRole = null;
  setSetupStep(1, false);
  showScreen("LOBBY");
}

/*************************************************************************
 * 11. EVENT LISTENERS
 *************************************************************************/
renderCategoryOptions();
setActiveCategory(activeCategoryId);
loadCategoryPortraits(CATEGORY_SETS[activeCategoryId]);
setSetupStep(1, false);

document.querySelectorAll("[data-game-mode]").forEach((button) => {
  button.addEventListener("click", () =>
    selectSetupMode(button.dataset.gameMode),
  );
});
dom.btnCreateRoom.addEventListener("click", () => selectOnlineAction("create"));
dom.joinRoomForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void joinOnlineRoom(dom.inputJoinNickname.value);
});
dom.setupStepBack.addEventListener("click", () =>
  setSetupStep(
    setupStep === 5 && selectedGameMode === "CPU" ? 3 : setupStep - 1,
  ),
);
dom.setupStepNext.addEventListener("click", advanceSetup);
dom.btnLocalHandoff.addEventListener("click", continueLocalHandoff);
dom.localHandoff.addEventListener("cancel", (event) => {
  event.preventDefault();
});
dom.btnCancelRoom.addEventListener("click", leaveToLobby);
dom.btnLeaveGame.addEventListener("click", leaveToLobby);
dom.btnBackLobby.addEventListener("click", leaveToLobby);
dom.btnRematch.addEventListener("click", triggerRematch);

dom.btnCopyCode.addEventListener("click", () => {
  const code = dom.waitingRoomCode.textContent;
  const temp = document.createElement("textarea");
  temp.value = code;
  document.body.appendChild(temp);
  temp.select();
  document.execCommand("copy");
  document.body.removeChild(temp);
  showToast(`Código ${code} copiado al portapapeles`);
});

dom.btnRandomPick.addEventListener("click", () => {
  if (!isSelectingSecret()) return;
  const randomChar = CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)];
  handleCardClick(randomChar);
});

dom.btnRevealSecret.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  event.preventDefault();
  dom.btnRevealSecret.setPointerCapture(event.pointerId);
  setSecretRevealHeld(true);
});
["pointerup", "pointercancel", "lostpointercapture"].forEach((eventName) => {
  dom.btnRevealSecret.addEventListener(eventName, () =>
    setSecretRevealHeld(false),
  );
});
dom.btnRevealSecret.addEventListener("keydown", (event) => {
  if (event.key !== " " && event.key !== "Enter") return;
  event.preventDefault();
  if (!event.repeat) setSecretRevealHeld(true);
});
dom.btnRevealSecret.addEventListener("keyup", (event) => {
  if (event.key === " " || event.key === "Enter") {
    event.preventDefault();
    setSecretRevealHeld(false);
  }
});
dom.btnRevealSecret.addEventListener("blur", () => setSecretRevealHeld(false));
window.addEventListener("blur", () => setSecretRevealHeld(false));
document.addEventListener("visibilitychange", () => {
  if (document.hidden) setSecretRevealHeld(false);
});

dom.btnGuessMode.addEventListener("click", () => {
  game.guessMode = !game.guessMode;
  if (game.guessMode) {
    setIconText(dom.btnGuessMode, "close", "Cancelar");
    dom.btnGuessMode.classList.remove("bg-[#F7D117]", "text-black");
    dom.btnGuessMode.classList.add("bg-[#E62429]", "text-white");
    dom.statusText.textContent =
      "MODO ADIVINAR: Haz clic en la tarjeta activa que crees que tiene tu rival.";
  } else {
    setIconText(dom.btnGuessMode, "ads_click", "¡ADIVINAR PERSONAJE!");
    dom.btnGuessMode.classList.remove("bg-[#E62429]", "text-white");
    dom.btnGuessMode.classList.add("bg-[#F7D117]", "text-black");
  }
  renderBoard();
});

dom.btnCancelGuess.addEventListener("click", () =>
  dom.guessModal.classList.add("hidden"),
);
dom.btnConfirmGuess.addEventListener("click", confirmGuess);
dom.btnEndTurn.addEventListener("click", endMyTurn);
dom.btnPassTurn.addEventListener("click", endMyTurn);
dom.btnAnswerYes.addEventListener("click", () => answerOpponentQuestion(true));
dom.btnAnswerNo.addEventListener("click", () => answerOpponentQuestion(false));

dom.btnSendCustom.addEventListener("click", () => {
  const txt = dom.inputCustomQuestion.value.trim();
  if (!txt) return;
  if (game.mode === "CPU") {
    const resolved = resolveCustomQuestion(txt);
    if (!resolved) {
      showToast(
        "No reconozco ese rasgo. Prueba con uno de los rasgos de las preguntas sugeridas.",
      );
      return;
    }
    sendQuestion(
      txt,
      resolved.question.trait,
      resolved.question.id,
      resolved.isNegated,
    );
    return;
  }
  sendQuestion(txt, null, null);
});
dom.inputCustomQuestion.addEventListener("keydown", (e) => {
  if (e.key === "Enter") dom.btnSendCustom.click();
});

dom.btnMute.addEventListener("click", () => {
  const muted = SoundFX.toggleMute();
  dom.muteIcon.textContent = muted ? "volume_off" : "volume_up";
});

// Inicialización al cargar
window.addEventListener("DOMContentLoaded", () => {
  initFirebase();
});
