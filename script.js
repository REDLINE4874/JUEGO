
    import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
    import { getAuth, signInAnonymously, signInWithCustomToken } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
    import { getFirestore, doc, getDoc, setDoc, updateDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

    /*************************************************************************
     * 1. CONFIGURACIÓN DE FIREBASE (REGLAS OBLIGATORIAS 1, 2 Y 3)
     *************************************************************************/
    const appId = typeof __app_id !== 'undefined' ? __app_id : 'marvel-guess-who-app';
    let db = null;
    let auth = null;
    let currentUser = null;
    let roomUnsubscribe = null;

    async function initFirebase() {
      try {
        const firebaseConfig = typeof __firebase_config !== 'undefined'
          ? JSON.parse(__firebase_config)
          : window.firebaseConfig;
        const requiredConfigFields = ['apiKey', 'authDomain', 'projectId', 'appId'];
        if (!firebaseConfig || !requiredConfigFields.every(
          field => typeof firebaseConfig[field] === 'string' && firebaseConfig[field].trim()
        )) {
          dom.firebaseStatusText.textContent = '⚠️ Completa firebase-config.js (solo CPU)';
          return;
        }
        const app = initializeApp(firebaseConfig);
        db = getFirestore(app);
        auth = getAuth(app);

        // Regla 3: Autenticar antes de cualquier operación Firestore
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
          const cred = await signInWithCustomToken(auth, __initial_auth_token);
          currentUser = cred.user;
        } else {
          const cred = await signInAnonymously(auth);
          currentUser = cred.user;
        }
        dom.firebaseStatusText.textContent = '🟢 Multijugador Online listo';
      } catch (err) {
        console.error('Error Firebase:', err);
        dom.firebaseStatusText.textContent = `⚠️ Error Firebase (${err.code || 'configuración'})`;
      }
    }

    function getRoomRef(code) {
      // Regla 1: Ruta estricta /artifacts/{appId}/public/data/{collectionName}
      return doc(db, 'artifacts', appId, 'public', 'data', 'marvel_rooms', code);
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
        if (ctx && ctx.state === 'suspended') ctx.resume();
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
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(ctx.currentTime + delay);
          osc.stop(ctx.currentTime + delay + dur);
        } catch (e) {}
      }

      return {
        toggleMute() { muted = !muted; return muted; },
        flip() { tone(310, 'triangle', 0.08, 0.09); tone(460, 'sine', 0.06, 0.06, 0.04); },
        notify() { tone(587, 'sine', 0.12, 0.1); tone(880, 'sine', 0.14, 0.1, 0.09); },
        yes() { tone(523, 'sine', 0.13, 0.12); tone(659, 'sine', 0.17, 0.12, 0.1); },
        no() { tone(250, 'sawtooth', 0.13, 0.08); tone(185, 'sawtooth', 0.18, 0.08, 0.11); },
        win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 'triangle', 0.2, 0.13, i * 0.1)); },
        lose() { [349, 311, 277, 220].forEach((f, i) => tone(f, 'sawtooth', 0.2, 0.09, i * 0.12)); }
      };
    })();

    /*************************************************************************
     * 3. 24 PERSONAJES DE MARVEL + CARGA DE IMÁGENES ORIGINALES + SVG FALLBACK
     *************************************************************************/
    const CHARACTERS = [
      { id: 'spiderman',     name: 'Spider-Man',      apiMatch: ['spider-man'],          color: '#E62429', traits: ['mascara', 'vengador'] },
      { id: 'ironman',       name: 'Iron Man',        apiMatch: ['iron man'],            color: '#b91c1c', traits: ['mascara', 'armadura', 'vuela', 'vengador'] },
      { id: 'captainamerica',name: 'Captain America', apiMatch: ['captain america'],     color: '#1d4ed8', traits: ['mascara', 'vengador', 'armas'] },
      { id: 'thor',          name: 'Thor',            apiMatch: ['thor'],                color: '#0284c7', traits: ['capa', 'cabello', 'vuela', 'vengador', 'armas', 'barba'] },
      { id: 'hulk',          name: 'Hulk',            apiMatch: ['hulk'],                color: '#16a34a', traits: ['cabello', 'vengador', 'piel_color'] },
      { id: 'blackwidow',    name: 'Black Widow',     apiMatch: ['black widow'],         color: '#991b1b', traits: ['mujer', 'cabello', 'vengador', 'armas'] },
      { id: 'doctorstrange', name: 'Doctor Strange',  apiMatch: ['doctor strange'],      color: '#4338ca', traits: ['capa', 'cabello', 'vuela', 'magia', 'vengador', 'barba'] },
      { id: 'blackpanther',  name: 'Black Panther',   apiMatch: ['black panther'],       color: '#312e81', traits: ['mascara', 'armadura', 'vengador', 'armas'] },
      { id: 'scarletwitch',  name: 'Scarlet Witch',   apiMatch: ['scarlet witch'],       color: '#be123c', traits: ['mujer', 'cabello', 'vuela', 'magia', 'vengador'] },
      { id: 'captainmarvel', name: 'Captain Marvel',  apiId: 157, apiMatch: ['captain marvel'], color: '#1e40af', traits: ['mujer', 'cabello', 'vuela', 'magia', 'vengador'] },
      { id: 'wolverine',     name: 'Wolverine',       apiMatch: ['wolverine'],           color: '#ca8a04', traits: ['cabello', 'armas', 'barba'] },
      { id: 'deadpool',      name: 'Deadpool',        apiMatch: ['deadpool'],            color: '#dc2626', traits: ['mascara', 'villano', 'armas'] },
      { id: 'storm',         name: 'Storm',           apiMatch: ['storm'],               color: '#475569', traits: ['mujer', 'capa', 'cabello', 'vuela', 'magia'] },
      { id: 'magneto',       name: 'Magneto',         apiMatch: ['magneto'],             color: '#7e22ce', traits: ['mascara', 'capa', 'villano', 'vuela', 'magia'] },
      { id: 'loki',          name: 'Loki',            apiMatch: ['loki'],                color: '#15803d', traits: ['mascara', 'capa', 'villano', 'cabello', 'magia'] },
      { id: 'thanos',        name: 'Thanos',          apiMatch: ['thanos'],              color: '#6b21a8', traits: ['villano', 'armadura', 'magia', 'piel_color'] },
      { id: 'groot',         name: 'Groot',           apiMatch: ['groot'],               color: '#78350f', traits: ['piel_color'] },
      { id: 'rocketraccoon', name: 'Rocket Raccoon',  apiMatch: ['rocket raccoon'],      color: '#c2410c', traits: ['piel_color', 'armas'] },
      { id: 'gamora',        name: 'Gamora',          apiMatch: ['gamora'],              color: '#15803d', traits: ['mujer', 'cabello', 'piel_color', 'armas'] },
      { id: 'venom',         name: 'Venom',           apiMatch: ['venom'],               color: '#111827', traits: ['mascara', 'villano', 'piel_color'] },
      { id: 'daredevil',     name: 'Daredevil',       apiMatch: ['daredevil'],           color: '#991b1b', traits: ['mascara', 'armas'] },
      { id: 'vision',        name: 'Vision',          apiMatch: ['vision'],              color: '#0f766e', traits: ['capa', 'vuela', 'vengador', 'piel_color', 'armadura'] },
      { id: 'hawkeye',       name: 'Hawkeye',         apiMatch: ['hawkeye'],             color: '#581c87', traits: ['cabello', 'vengador', 'armas'] },
      { id: 'antman',        name: 'Ant-Man',         apiMatch: ['ant-man'],             color: '#b91c1c', traits: ['mascara', 'armadura', 'vengador'] }
    ];

    const QUESTIONS = [
      { id: 'q_mascara',   trait: 'mascara',    text: '¿Usa máscara o casco?' },
      { id: 'q_capa',      trait: 'capa',       text: '¿Tiene capa?' },
      { id: 'q_mujer',     trait: 'mujer',      text: '¿Es mujer?' },
      { id: 'q_villano',   trait: 'villano',    text: '¿Es villano o antihéroe?' },
      { id: 'q_vuela',     trait: 'vuela',      text: '¿Puede volar?' },
      { id: 'q_cabello',   trait: 'cabello',    text: '¿Tiene cabello visible?' },
      { id: 'q_armadura',  trait: 'armadura',   text: '¿Usa armadura o traje metálico?' },
      { id: 'q_magia',     trait: 'magia',      text: '¿Tiene poderes mágicos o cósmicos?' },
      { id: 'q_vengador',  trait: 'vengador',   text: '¿Pertenece a los Vengadores?' },
      { id: 'q_piel',      trait: 'piel_color', text: '¿Es de piel no humana o colorida?' },
      { id: 'q_armas',     trait: 'armas',      text: '¿Usa armas de combate?' },
      { id: 'q_barba',     trait: 'barba',      text: '¿Tiene barba o vello facial?' }
    ];

    // Mapa de URLs cargadas desde Superhero API
    const characterImages = {};

    // Respaldo SVG estilo cómic por si falla alguna imagen externa
    function createFallbackSVGDataUri(char) {
      const initials = char.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
      const svg = `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 140">
          <rect width="120" height="140" fill="${char.color}"/>
          <circle cx="60" cy="56" r="34" fill="#0D1B2A" stroke="#000" stroke-width="4"/>
          <text x="60" y="68" text-anchor="middle" fill="#F7D117" font-family="sans-serif" font-weight="900" font-size="30">${initials}</text>
          <path d="M18 140 Q60 98 102 140 Z" fill="#0D1B2A" stroke="#000" stroke-width="3"/>
        </svg>`;
      return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.trim());
    }

    function getPortraitHTML(char) {
      const fallback = createFallbackSVGDataUri(char);
      const src = characterImages[char.id] || fallback;
      return `<img src="${src}" alt="${char.name}" loading="lazy" onerror="this.onerror=null;this.src='${fallback}';" class="w-full h-full object-cover object-top" />`;
    }

    async function loadMarvelPortraits() {
      try {
        const res = await fetch('https://cdn.jsdelivr.net/gh/akabab/superhero-api@0.3.0/api/all.json');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const allHeroes = await res.json();

        let matched = 0;
        CHARACTERS.forEach(char => {
          const found = char.apiId
            ? allHeroes.find(h => h.id === char.apiId)
            : allHeroes.find(h => {
                const nameLower = (h.name || '').toLowerCase();
                const isMarvel = (h.biography?.publisher || '').toLowerCase().includes('marvel');
                return char.apiMatch.includes(nameLower) && isMarvel;
              }) || allHeroes.find(h => char.apiMatch.includes((h.name || '').toLowerCase()));

          if (found && found.images) {
            characterImages[char.id] = found.images.md || found.images.lg || found.images.sm;
            matched++;
          }
        });
        dom.apiStatusText.textContent = `✅ ${matched}/24 retratos oficiales cargados`;
      } catch (err) {
        console.warn('No se pudo cargar Superhero API, usando SVG de respaldo:', err);
        dom.apiStatusText.textContent = '🎨 Usando retratos cómic de respaldo';
      }
    }

    /*************************************************************************
     * 4. ESTADO LOCAL Y DE PARTIDA
     *************************************************************************/
    let game = {
      mode: null, // 'CPU' | 'ONLINE'
      nickname: 'Héroe',
      roomCode: null,
      myRole: 'p1', // 'p1' | 'p2'
      myFlipped: new Set(),
      guessMode: false,
      pendingGuessChar: null,
      // Estado específico de CPU
      cpuSecret: null,
      mySecret: null,
      cpuCandidates: [],
      myUsedQuestions: new Set(),
      cpuUsedQuestions: new Set(),
      cpuPhase: 'SELECT', // 'SELECT' | 'MY_TURN' | 'CPU_TURN' | 'GAME_OVER'
      lastAskedTrait: null,
      lastAskedAnswer: null,
      currentCpuQ: null,
      turnNumber: 0,
      // Último snapshot online
      roomData: null,
      lastNotifiedEventId: null
    };

    /*************************************************************************
     * 5. REFERENCIAS AL DOM
     *************************************************************************/
    const dom = {
      toast: document.getElementById('toast'),
      lobbyScreen: document.getElementById('lobby-screen'),
      waitingScreen: document.getElementById('waiting-screen'),
      gameScreen: document.getElementById('game-screen'),
      inputNickname: document.getElementById('input-nickname'),
      inputRoomCode: document.getElementById('input-room-code'),
      btnCreateRoom: document.getElementById('btn-create-room'),
      btnJoinRoom: document.getElementById('btn-join-room'),
      btnPlayCpu: document.getElementById('btn-play-cpu'),
      apiStatusText: document.getElementById('api-status-text'),
      firebaseStatusText: document.getElementById('firebase-status-text'),
      waitingRoomCode: document.getElementById('waiting-room-code'),
      btnCopyCode: document.getElementById('btn-copy-code'),
      btnCancelRoom: document.getElementById('btn-cancel-room'),
      headerModeLabel: document.getElementById('header-mode-label'),
      playerActiveCount: document.getElementById('player-active-count'),
      opponentCountLabel: document.getElementById('opponent-count-label'),
      opponentActiveCount: document.getElementById('opponent-active-count'),
      btnMute: document.getElementById('btn-mute'),
      muteIcon: document.getElementById('mute-icon'),
      btnLeaveGame: document.getElementById('btn-leave-game'),
      statusText: document.getElementById('status-text'),
      phaseBadge: document.getElementById('phase-badge'),
      boardHint: document.getElementById('board-hint'),
      btnRandomPick: document.getElementById('btn-random-pick'),
      btnGuessMode: document.getElementById('btn-guess-mode'),
      boardGrid: document.getElementById('board-grid'),
      playerSecretSlot: document.getElementById('player-secret-slot'),
      playerSecretName: document.getElementById('player-secret-name'),
      playerSecretTags: document.getElementById('player-secret-tags'),
      panelSetup: document.getElementById('panel-setup'),
      setupTitle: document.getElementById('setup-title'),
      setupDesc: document.getElementById('setup-desc'),
      panelMyTurn: document.getElementById('panel-my-turn'),
      waitingAnswerBox: document.getElementById('waiting-answer-box'),
      sentQuestionText: document.getElementById('sent-question-text'),
      receivedAnswerBox: document.getElementById('received-answer-box'),
      ansQuestionText: document.getElementById('ans-question-text'),
      ansBadge: document.getElementById('ans-badge'),
      btnAutoDiscard: document.getElementById('btn-auto-discard'),
      btnEndTurn: document.getElementById('btn-end-turn'),
      askControls: document.getElementById('ask-controls'),
      customQuestionBox: document.getElementById('custom-question-box'),
      inputCustomQuestion: document.getElementById('input-custom-question'),
      btnSendCustom: document.getElementById('btn-send-custom'),
      questionsList: document.getElementById('questions-list'),
      panelOpponentTurn: document.getElementById('panel-opponent-turn'),
      oppTurnTitle: document.getElementById('opp-turn-title'),
      oppThinkingBox: document.getElementById('opp-thinking-box'),
      oppThinkingText: document.getElementById('opp-thinking-text'),
      oppQuestionBox: document.getElementById('opp-question-box'),
      oppQuestionText: document.getElementById('opp-question-text'),
      cpuErrorMsg: document.getElementById('cpu-error-msg'),
      btnAnswerYes: document.getElementById('btn-answer-yes'),
      btnAnswerNo: document.getElementById('btn-answer-no'),
      historyLog: document.getElementById('history-log'),
      turnCounter: document.getElementById('turn-counter'),
      guessModal: document.getElementById('guess-modal'),
      guessModalAvatar: document.getElementById('guess-modal-avatar'),
      guessModalName: document.getElementById('guess-modal-name'),
      btnCancelGuess: document.getElementById('btn-cancel-guess'),
      btnConfirmGuess: document.getElementById('btn-confirm-guess'),
      endgameModal: document.getElementById('endgame-modal'),
      endgameBadge: document.getElementById('endgame-badge'),
      endgameMessage: document.getElementById('endgame-message'),
      endMyImg: document.getElementById('end-my-img'),
      endMyName: document.getElementById('end-my-name'),
      endOppImg: document.getElementById('end-opp-img'),
      endOppName: document.getElementById('end-opp-name'),
      btnRematch: document.getElementById('btn-rematch'),
      btnBackLobby: document.getElementById('btn-back-lobby')
    };

    function showToast(msg) {
      dom.toast.textContent = msg;
      dom.toast.classList.remove('hidden');
      clearTimeout(dom.toast._t);
      dom.toast._t = setTimeout(() => dom.toast.classList.add('hidden'), 2800);
    }

    function showScreen(name) {
      dom.lobbyScreen.classList.toggle('hidden', name !== 'LOBBY');
      dom.waitingScreen.classList.toggle('hidden', name !== 'WAITING');
      dom.gameScreen.classList.toggle('hidden', name !== 'GAME');
    }

    /*************************************************************************
     * 6. RENDERIZADO DEL TABLERO Y PREGUNTAS
     *************************************************************************/
    function isSelectingSecret() {
      if (game.mode === 'CPU') return game.cpuPhase === 'SELECT';
      if (game.mode === 'ONLINE' && game.roomData) {
        const mySecretKey = game.myRole === 'p1' ? 'p1Secret' : 'p2Secret';
        return game.roomData.status === 'SELECTING' && !game.roomData[mySecretKey];
      }
      return false;
    }

    function renderBoard() {
      dom.boardGrid.innerHTML = '';
      const selecting = isSelectingSecret();

      CHARACTERS.forEach(char => {
        const isFlipped = game.myFlipped.has(char.id);
        const scene = document.createElement('div');
        scene.className = `card-scene aspect-[3/4] cursor-pointer select-none ${isFlipped ? 'is-flipped' : ''}`;
        scene.dataset.id = char.id;

        const highlightClass = (selecting || (game.guessMode && !isFlipped))
          ? 'pulse-gold border-[#F7D117]'
          : 'border-black';

        scene.innerHTML = `
          <div class="card-inner">
            <div class="card-face bg-[#152538] border-2 ${highlightClass} shadow-[3px_3px_0_#000] flex flex-col">
              <div class="flex-1 overflow-hidden bg-[#0D1B2A]">
                ${getPortraitHTML(char)}
              </div>
              <div class="bg-[#E62429] border-t-2 border-black py-1 px-1 text-center">
                <span class="font-comic text-sm sm:text-base text-white tracking-wide leading-none block truncate">
                  ${char.name}
                </span>
              </div>
            </div>
            <div class="card-face card-back border-2 border-slate-700 flex flex-col items-center justify-center p-2 text-center">
              <span class="font-comic text-2xl text-[#E62429] opacity-80">MARVEL</span>
              <span class="text-[10px] text-slate-400 font-bold uppercase mt-1">Descartado</span>
              <span class="text-[10px] text-slate-500 mt-0.5 truncate max-w-full">${char.name}</span>
            </div>
          </div>
        `;
        scene.addEventListener('click', () => handleCardClick(char));
        dom.boardGrid.appendChild(scene);
      });

      dom.playerActiveCount.textContent = CHARACTERS.length - game.myFlipped.size;
    }

    function renderMySecretCard(char) {
      if (!char) {
        dom.playerSecretSlot.innerHTML = '<span class="font-comic text-3xl text-slate-500">?</span>';
        dom.playerSecretName.textContent = 'Sin elegir';
        dom.playerSecretTags.innerHTML = '<span class="text-[11px] text-slate-400">Elige una tarjeta del tablero</span>';
        return;
      }
      dom.playerSecretSlot.innerHTML = getPortraitHTML(char);
      dom.playerSecretSlot.classList.remove('border-dashed', 'border-slate-500');
      dom.playerSecretSlot.classList.add('border-[#F7D117]');
      dom.playerSecretName.textContent = char.name;
      dom.playerSecretTags.innerHTML = char.traits.slice(0, 4).map(t =>
        `<span class="text-[10px] bg-[#0D1B2A] text-slate-200 px-1.5 py-0.5 rounded border border-slate-600">${t.replace('_', ' ')}</span>`
      ).join('');
    }

    function renderQuestionsList(disabledAll = false) {
      dom.questionsList.innerHTML = '';
      QUESTIONS.forEach(q => {
        const used = game.myUsedQuestions.has(q.id);
        const btn = document.createElement('button');
        btn.disabled = disabledAll || used;
        btn.className = `comic-btn w-full text-left px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-between ${
          used ? 'bg-slate-800 text-slate-500 line-through' : 'bg-[#0D1B2A] hover:bg-[#1b2f47] text-white'
        }`;
        btn.innerHTML = `<span>${q.text}</span>${used ? '<span class="text-[10px] text-slate-400">Usada</span>' : '<span class="text-[#F7D117]">➔</span>'}`;
        btn.addEventListener('click', () => sendQuestion(q.text, q.trait, q.id));
        dom.questionsList.appendChild(btn);
      });
    }

    function renderHistory(entries) {
      if (!entries || entries.length === 0) {
        dom.historyLog.innerHTML = '<p class="text-slate-400 italic">Aún no se han hecho preguntas.</p>';
        return;
      }
      dom.historyLog.innerHTML = '';
      [...entries].reverse().forEach(e => {
        const div = document.createElement('div');
        const isMe = e.by === game.nickname || (game.mode === 'CPU' && e.by === 'Tú');
        div.className = `p-2 rounded-lg border ${
          isMe ? 'bg-sky-950/60 border-sky-800/60' : 'bg-red-950/60 border-red-800/60'
        }`;
        const ansHtml = e.answer === null || e.answer === undefined
          ? '<span class="px-1.5 py-0.5 rounded text-[10px] bg-slate-700 text-slate-300">...</span>'
          : `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold ${e.answer ? 'bg-emerald-500 text-black' : 'bg-[#E62429] text-white'}">${e.answer ? 'SÍ' : 'NO'}</span>`;
        div.innerHTML = `
          <div class="flex items-center justify-between font-bold mb-0.5">
            <span class="${isMe ? 'text-sky-300' : 'text-red-300'}">${e.by}</span>
            ${ansHtml}
          </div>
          <p class="text-slate-200">${e.text}</p>
        `;
        dom.historyLog.appendChild(div);
      });
    }

    /*************************************************************************
     * 7. MULTIJUGADOR ONLINE (FIRESTORE EN TIEMPO REAL)
     *************************************************************************/
    function generateRoomCode() {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code = '';
      for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
      return code;
    }

    async function createOnlineRoom() {
      if (!currentUser || !db) {
        showToast('El modo online no está disponible. Prueba el modo VS CPU.');
        return;
      }
      game.nickname = dom.inputNickname.value.trim() || 'Jugador 1';
      const code = generateRoomCode();
      game.mode = 'ONLINE';
      game.roomCode = code;
      game.myRole = 'p1';
      resetLocalBoardState();

      try {
        await setDoc(getRoomRef(code), {
          code,
          status: 'WAITING', // WAITING | SELECTING | PLAYING | GAME_OVER
          p1Uid: currentUser.uid,
          p1Name: game.nickname,
          p1Secret: null,
          p1ActiveCount: 24,
          p2Uid: null,
          p2Name: null,
          p2Secret: null,
          p2ActiveCount: 24,
          turn: 'p1',
          turnNumber: 1,
          pendingQuestion: null, // { id, text, trait, byRole, byName, answer: null | true | false }
          history: [],
          winnerRole: null,
          winReason: ''
        });

        dom.waitingRoomCode.textContent = code;
        showScreen('WAITING');
        subscribeToRoom(code);
      } catch (err) {
        console.error(err);
        showToast('Error al crear la sala. Intenta de nuevo.');
      }
    }

    async function joinOnlineRoom() {
      if (!currentUser || !db) {
        showToast('El modo online no está disponible. Prueba el modo VS CPU.');
        return;
      }
      const code = dom.inputRoomCode.value.trim().toUpperCase();
      if (code.length < 4) {
        showToast('Ingresa un código de sala válido de 6 caracteres.');
        return;
      }
      game.nickname = dom.inputNickname.value.trim() || 'Jugador 2';

      try {
        const snap = await getDoc(getRoomRef(code));
        if (!snap.exists()) {
          showToast('No existe ninguna sala con ese código.');
          return;
        }
        const data = snap.data();
        if (data.status !== 'WAITING' && data.p2Uid !== currentUser.uid) {
          showToast('Esa sala ya está llena o en curso.');
          return;
        }

        game.mode = 'ONLINE';
        game.roomCode = code;
        game.myRole = 'p2';
        resetLocalBoardState();

        await updateDoc(getRoomRef(code), {
          p2Uid: currentUser.uid,
          p2Name: game.nickname,
          status: 'SELECTING'
        });

        subscribeToRoom(code);
      } catch (err) {
        console.error(err);
        showToast('No se pudo unir a la sala.');
      }
    }

    function subscribeToRoom(code) {
      if (roomUnsubscribe) roomUnsubscribe();
      roomUnsubscribe = onSnapshot(
        getRoomRef(code),
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data();
          game.roomData = data;
          syncOnlineUI(data);
        },
        (err) => {
          console.error('Error onSnapshot:', err);
          showToast('Se perdió la conexión con la sala.');
        }
      );
    }

    function syncOnlineUI(data) {
      if (data.status === 'WAITING') {
        showScreen('WAITING');
        return;
      }

      showScreen('GAME');
      const oppRole = game.myRole === 'p1' ? 'p2' : 'p1';
      const oppName = data[oppRole + 'Name'] || 'Rival';
      const mySecretId = data[game.myRole + 'Secret'];
      const oppSecretId = data[oppRole + 'Secret'];

      dom.headerModeLabel.textContent = `Sala ${data.code} • vs ${oppName}`;
      dom.opponentCountLabel.textContent = `${oppName}:`;
      dom.opponentActiveCount.textContent = data[oppRole + 'ActiveCount'] ?? 24;
      dom.turnCounter.textContent = `Turno ${data.turnNumber || 1}`;
      dom.customQuestionBox.classList.remove('hidden');

      // Renderizar mi carta secreta
      const mySecretChar = CHARACTERS.find(c => c.id === mySecretId) || null;
      renderMySecretCard(mySecretChar);
      renderHistory(data.history || []);

      // Si se reinició por revancha, limpiar tablero local
      if (data.status === 'SELECTING' && !mySecretId && game.myFlipped.size > 0) {
        resetLocalBoardState();
      }

      // FASE: SELECCIÓN SECRETA
      if (data.status === 'SELECTING') {
        dom.endgameModal.classList.add('hidden');
        dom.panelSetup.classList.remove('hidden');
        dom.panelMyTurn.classList.add('hidden');
        dom.panelOpponentTurn.classList.add('hidden');
        dom.btnGuessMode.classList.add('hidden');
        dom.phaseBadge.textContent = 'SELECCIÓN';

        if (!mySecretId) {
          dom.btnRandomPick.classList.remove('hidden');
          dom.setupTitle.textContent = '¡ELIGE TU PERSONAJE SECRETO!';
          dom.setupDesc.textContent = 'Haz clic en cualquier tarjeta del tablero. Tu rival no podrá verlo.';
          dom.statusText.textContent = 'Elige tu personaje secreto en el tablero.';
        } else {
          dom.btnRandomPick.classList.add('hidden');
          dom.setupTitle.textContent = '⏳ ESPERANDO AL RIVAL...';
          dom.setupDesc.textContent = `Ya elegiste a ${mySecretChar.name}. Esperando a que ${oppName} elija su personaje.`;
          dom.statusText.textContent = `Esperando a que ${oppName} elija su personaje secreto...`;
        }
        renderBoard();
        return;
      }

      // FASE: JUGANDO
      if (data.status === 'PLAYING') {
        dom.endgameModal.classList.add('hidden');
        dom.panelSetup.classList.add('hidden');
        dom.btnRandomPick.classList.add('hidden');

        const isMyTurn = data.turn === game.myRole;
        const pq = data.pendingQuestion;

        if (isMyTurn) {
          dom.phaseBadge.textContent = 'TU TURNO';
          dom.panelOpponentTurn.classList.add('hidden');
          dom.panelMyTurn.classList.remove('hidden');
          dom.btnGuessMode.classList.remove('hidden');

          if (!pq) {
            // Aún no he preguntado en este turno
            dom.waitingAnswerBox.classList.add('hidden');
            dom.receivedAnswerBox.classList.add('hidden');
            dom.askControls.classList.remove('hidden');
            dom.statusText.textContent = '¡Es tu turno! Haz una pregunta a tu rival o intenta adivinar su personaje.';
            renderQuestionsList(false);
          } else if (pq.answer === null) {
            // Pregunta enviada, esperando respuesta
            dom.askControls.classList.add('hidden');
            dom.receivedAnswerBox.classList.add('hidden');
            dom.waitingAnswerBox.classList.remove('hidden');
            dom.sentQuestionText.textContent = pq.text;
            dom.statusText.textContent = `Esperando que ${oppName} responda tu pregunta...`;
          } else {
            // Respuesta recibida
            if (game.lastNotifiedEventId !== pq.id + '_ans') {
              game.lastNotifiedEventId = pq.id + '_ans';
              pq.answer ? SoundFX.yes() : SoundFX.no();
            }
            dom.askControls.classList.add('hidden');
            dom.waitingAnswerBox.classList.add('hidden');
            dom.receivedAnswerBox.classList.remove('hidden');
            dom.ansQuestionText.textContent = pq.text;
            dom.ansBadge.textContent = pq.answer ? '¡SÍ!' : '¡NO!';
            dom.receivedAnswerBox.className = `p-3 rounded-xl border-2 border-black text-center space-y-2 ${
              pq.answer ? 'bg-emerald-900/60 text-emerald-300' : 'bg-red-900/60 text-red-300'
            }`;
            if (pq.trait) {
              dom.btnAutoDiscard.classList.remove('hidden');
              dom.btnAutoDiscard.disabled = false;
              dom.btnAutoDiscard.textContent = '⚡ Auto-descartar';
              game.lastAskedTrait = pq.trait;
              game.lastAskedAnswer = pq.answer;
            } else {
              dom.btnAutoDiscard.classList.add('hidden');
            }
            dom.statusText.textContent = `${oppName} respondió: ${pq.answer ? '¡SÍ!' : '¡NO!'}. Descarta tarjetas y pulsa "Terminar Turno".`;
          }
        } else {
          // Turno del rival
          game.guessMode = false;
          dom.phaseBadge.textContent = `TURNO DE ${oppName.toUpperCase()}`;
          dom.panelMyTurn.classList.add('hidden');
          dom.panelOpponentTurn.classList.remove('hidden');
          dom.btnGuessMode.classList.add('hidden');
          dom.oppTurnTitle.textContent = `TURNO DE ${oppName.toUpperCase()}`;
          dom.cpuErrorMsg.classList.add('hidden');

          if (pq && pq.answer === null) {
            if (game.lastNotifiedEventId !== pq.id + '_q') {
              game.lastNotifiedEventId = pq.id + '_q';
              SoundFX.notify();
            }
            dom.oppThinkingBox.classList.add('hidden');
            dom.oppQuestionBox.classList.remove('hidden');
            dom.oppQuestionText.textContent = pq.text;
            dom.statusText.textContent = `¡${oppName} te hizo una pregunta! Revisa tu personaje y responde SÍ o NO.`;
          } else {
            dom.oppQuestionBox.classList.add('hidden');
            dom.oppThinkingBox.classList.remove('hidden');
            dom.oppThinkingText.textContent = pq && pq.answer !== null
              ? `⏳ ${oppName} está descartando sus tarjetas...`
              : `⏳ ${oppName} está pensando qué preguntarte...`;
            dom.statusText.textContent = `Es el turno de ${oppName}.`;
          }
        }
        renderBoard();
        return;
      }

      // FASE: FIN DE PARTIDA
      if (data.status === 'GAME_OVER') {
        const iWon = data.winnerRole === game.myRole;
        const oppSecretChar = CHARACTERS.find(c => c.id === oppSecretId);
        showEndgameModal(iWon, data.winReason, mySecretChar, oppSecretChar);
      }
    }

    /*************************************************************************
     * 8. MODO 1 JUGADOR VS CPU
     *************************************************************************/
    function startCpuMode() {
      game.mode = 'CPU';
      game.nickname = dom.inputNickname.value.trim() || 'Tú';
      game.myRole = 'p1';
      resetLocalBoardState();
      game.cpuPhase = 'SELECT';
      game.mySecret = null;
      game.cpuSecret = null;
      game.cpuCandidates = CHARACTERS.map(c => c.id);
      game.turnNumber = 0;

      dom.headerModeLabel.textContent = '1 Jugador vs CPU (IA)';
      dom.opponentCountLabel.textContent = 'CPU:';
      dom.opponentActiveCount.textContent = '24';
      dom.turnCounter.textContent = 'Turno 0';
      dom.customQuestionBox.classList.add('hidden');
      dom.endgameModal.classList.add('hidden');
      dom.panelSetup.classList.remove('hidden');
      dom.panelMyTurn.classList.add('hidden');
      dom.panelOpponentTurn.classList.add('hidden');
      dom.btnRandomPick.classList.remove('hidden');
      dom.btnGuessMode.classList.add('hidden');
      dom.phaseBadge.textContent = 'SELECCIÓN';
      dom.setupTitle.textContent = '¡ELIGE TU PERSONAJE SECRETO!';
      dom.setupDesc.textContent = 'Haz clic en uno de los 24 personajes de Marvel. La CPU elegirá el suyo en secreto.';
      dom.statusText.textContent = 'Elige tu personaje secreto en el tablero (o pulsa "Al azar").';

      renderMySecretCard(null);
      renderHistory([]);
      showScreen('GAME');
      renderBoard();
    }

    function cpuStartMyTurn() {
      game.cpuPhase = 'MY_TURN';
      game.guessMode = false;
      game.lastAskedTrait = null;
      game.lastAskedAnswer = null;

      dom.phaseBadge.textContent = 'TU TURNO';
      dom.panelOpponentTurn.classList.add('hidden');
      dom.panelMyTurn.classList.remove('hidden');
      dom.waitingAnswerBox.classList.add('hidden');
      dom.receivedAnswerBox.classList.add('hidden');
      dom.askControls.classList.remove('hidden');
      dom.btnGuessMode.classList.remove('hidden');
      dom.btnGuessMode.textContent = '🎯 ¡ADIVINAR PERSONAJE!';
      dom.btnGuessMode.classList.remove('bg-[#E62429]', 'text-white');
      dom.btnGuessMode.classList.add('bg-[#F7D117]', 'text-black');
      dom.statusText.textContent = '¡Es tu turno! Elige una pregunta de rasgos o adivina el personaje de la CPU.';
      dom.turnCounter.textContent = `Turno ${game.turnNumber}`;

      renderBoard();
      renderQuestionsList(false);
    }

    function cpuStartOpponentTurn() {
      game.cpuPhase = 'CPU_TURN';
      game.guessMode = false;
      dom.phaseBadge.textContent = 'TURNO DE LA CPU';
      dom.panelMyTurn.classList.add('hidden');
      dom.panelOpponentTurn.classList.remove('hidden');
      dom.btnGuessMode.classList.add('hidden');
      dom.oppTurnTitle.textContent = 'TURNO DE LA CPU';
      dom.cpuErrorMsg.classList.add('hidden');

      // Si la CPU ya redujo a 1 candidato, adivina
      if (game.cpuCandidates.length <= 1) {
        const guessId = game.cpuCandidates[0] || CHARACTERS[0].id;
        const guessChar = CHARACTERS.find(c => c.id === guessId);
        const cpuWon = guessChar.id === game.mySecret.id;
        setTimeout(() => {
          showEndgameModal(
            !cpuWon,
            cpuWon ? `¡La CPU dedujo que tu personaje secreto era ${guessChar.name}!` : `La CPU arriesgó con ${guessChar.name} y falló. ¡Ganaste!`,
            game.mySecret,
            game.cpuSecret
          );
        }, 600);
        return;
      }

      // IA Estratégica: elegir pregunta que mejor divide 50/50
      const available = QUESTIONS.filter(q => !game.cpuUsedQuestions.has(q.id));
      let bestQ = null;
      let bestDiff = Infinity;
      const total = game.cpuCandidates.length;

      available.forEach(q => {
        const yesCount = game.cpuCandidates.filter(id => {
          const c = CHARACTERS.find(ch => ch.id === id);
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
        const pickId = game.cpuCandidates[Math.floor(Math.random() * game.cpuCandidates.length)];
        const pickChar = CHARACTERS.find(c => c.id === pickId);
        const cpuWon = pickChar.id === game.mySecret.id;
        setTimeout(() => {
          showEndgameModal(
            !cpuWon,
            cpuWon ? `¡La CPU se arriesgó y adivinó que eras ${pickChar.name}!` : `La CPU se arriesgó con ${pickChar.name} y falló. ¡Victoria!`,
            game.mySecret,
            game.cpuSecret
          );
        }, 600);
        return;
      }

      game.currentCpuQ = bestQ;
      game.cpuUsedQuestions.add(bestQ.id);
      dom.oppThinkingBox.classList.add('hidden');
      dom.oppQuestionBox.classList.remove('hidden');
      dom.oppQuestionText.textContent = bestQ.text;
      dom.statusText.textContent = `La CPU pregunta: "${bestQ.text}"`;
      SoundFX.notify();
    }

    /*************************************************************************
     * 9. ACCIONES COMPARTIDAS (SELECCIÓN, PREGUNTAR, RESPONDER, ADIVINAR)
     *************************************************************************/
    function resetLocalBoardState() {
      game.myFlipped = new Set();
      game.myUsedQuestions = new Set();
      game.cpuUsedQuestions = new Set();
      game.guessMode = false;
      game.pendingGuessChar = null;
      game.lastAskedTrait = null;
      game.lastAskedAnswer = null;
      game.cpuHistory = [];
    }

    async function handleCardClick(char) {
      // 1. Selección de personaje secreto
      if (isSelectingSecret()) {
        SoundFX.yes();
        if (game.mode === 'CPU') {
          game.mySecret = char;
          game.cpuSecret = CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)];
          game.turnNumber = 1;
          dom.panelSetup.classList.add('hidden');
          dom.btnRandomPick.classList.add('hidden');
          renderMySecretCard(char);
          cpuStartMyTurn();
        } else if (game.mode === 'ONLINE' && currentUser) {
          const myKey = game.myRole === 'p1' ? 'p1Secret' : 'p2Secret';
          const oppKey = game.myRole === 'p1' ? 'p2Secret' : 'p1Secret';
          const updates = { [myKey]: char.id };
          if (game.roomData && game.roomData[oppKey]) {
            updates.status = 'PLAYING';
          }
          await updateDoc(getRoomRef(game.roomCode), updates);
        }
        return;
      }

      // 2. Modo Adivinar
      if (game.guessMode) {
        if (game.myFlipped.has(char.id)) return;
        game.pendingGuessChar = char;
        dom.guessModalAvatar.innerHTML = getPortraitHTML(char);
        dom.guessModalName.textContent = char.name;
        dom.guessModal.classList.remove('hidden');
        return;
      }

      // 3. Volteo manual de tarjeta
      SoundFX.flip();
      if (game.myFlipped.has(char.id)) {
        game.myFlipped.delete(char.id);
      } else {
        game.myFlipped.add(char.id);
      }
      const cardEl = dom.boardGrid.querySelector(`[data-id="${char.id}"]`);
      if (cardEl) cardEl.classList.toggle('is-flipped');

      const activeCount = CHARACTERS.length - game.myFlipped.size;
      dom.playerActiveCount.textContent = activeCount;

      if (game.mode === 'ONLINE' && currentUser && game.roomCode) {
        const countKey = game.myRole === 'p1' ? 'p1ActiveCount' : 'p2ActiveCount';
        updateDoc(getRoomRef(game.roomCode), { [countKey]: activeCount }).catch(() => {});
      }
    }

    async function sendQuestion(text, trait = null, qId = null) {
      if (!text.trim()) return;
      if (qId) game.myUsedQuestions.add(qId);

      if (game.mode === 'CPU') {
        if (game.cpuPhase !== 'MY_TURN') return;
        const ans = game.cpuSecret.traits.includes(trait);
        ans ? SoundFX.yes() : SoundFX.no();
        game.lastAskedTrait = trait;
        game.lastAskedAnswer = ans;

        game.cpuHistory.push({ by: 'Tú', text, answer: ans });
        renderHistory(game.cpuHistory);

        dom.askControls.classList.add('hidden');
        dom.receivedAnswerBox.classList.remove('hidden');
        dom.ansQuestionText.textContent = text;
        dom.ansBadge.textContent = ans ? '¡SÍ!' : '¡NO!';
        dom.receivedAnswerBox.className = `p-3 rounded-xl border-2 border-black text-center space-y-2 ${
          ans ? 'bg-emerald-900/60 text-emerald-300' : 'bg-red-900/60 text-red-300'
        }`;
        dom.btnAutoDiscard.classList.remove('hidden');
        dom.btnAutoDiscard.disabled = false;
        dom.btnAutoDiscard.textContent = '⚡ Auto-descartar';
        dom.statusText.textContent = `La CPU respondió: ${ans ? '¡SÍ!' : '¡NO!'}. Descarta tarjetas y pulsa "Terminar Turno".`;
      } else if (game.mode === 'ONLINE' && currentUser) {
        SoundFX.flip();
        const pq = {
          id: Date.now().toString(),
          text: text.trim(),
          trait: trait || null,
          byRole: game.myRole,
          byName: game.nickname,
          answer: null
        };
        await updateDoc(getRoomRef(game.roomCode), { pendingQuestion: pq });
        dom.inputCustomQuestion.value = '';
      }
    }

    async function answerOpponentQuestion(saysYes) {
      if (game.mode === 'CPU') {
        const q = game.currentCpuQ;
        const actual = game.mySecret.traits.includes(q.trait);
        if (saysYes !== actual) {
          SoundFX.no();
          dom.cpuErrorMsg.textContent = `¡Ups! Revisa a ${game.mySecret.name}: la respuesta correcta es ${actual ? 'SÍ' : 'NO'}.`;
          dom.cpuErrorMsg.classList.remove('hidden');
          return;
        }
        actual ? SoundFX.yes() : SoundFX.no();
        dom.cpuErrorMsg.classList.add('hidden');
        game.cpuHistory.push({ by: 'CPU', text: q.text, answer: actual });
        renderHistory(game.cpuHistory);

        game.cpuCandidates = game.cpuCandidates.filter(id => {
          const c = CHARACTERS.find(ch => ch.id === id);
          return c.traits.includes(q.trait) === actual;
        });
        dom.opponentActiveCount.textContent = game.cpuCandidates.length;
        game.turnNumber++;
        cpuStartMyTurn();
      } else if (game.mode === 'ONLINE' && currentUser && game.roomData?.pendingQuestion) {
        saysYes ? SoundFX.yes() : SoundFX.no();
        const pq = { ...game.roomData.pendingQuestion, answer: saysYes };
        const newHistory = [
          ...(game.roomData.history || []),
          { by: pq.byName, text: pq.text, answer: saysYes }
        ];
        await updateDoc(getRoomRef(game.roomCode), {
          pendingQuestion: pq,
          history: newHistory
        });
      }
    }

    async function endMyTurn() {
      if (game.mode === 'CPU') {
        cpuStartOpponentTurn();
      } else if (game.mode === 'ONLINE' && currentUser) {
        const nextTurn = game.myRole === 'p1' ? 'p2' : 'p1';
        await updateDoc(getRoomRef(game.roomCode), {
          turn: nextTurn,
          turnNumber: (game.roomData.turnNumber || 1) + 1,
          pendingQuestion: null
        });
      }
    }

    function autoDiscardCards() {
      if (!game.lastAskedTrait || game.lastAskedAnswer === null) return;
      let count = 0;
      CHARACTERS.forEach(char => {
        const hasTrait = char.traits.includes(game.lastAskedTrait);
        if (hasTrait !== game.lastAskedAnswer && !game.myFlipped.has(char.id)) {
          game.myFlipped.add(char.id);
          count++;
        }
      });
      if (count > 0) SoundFX.flip();
      dom.btnAutoDiscard.disabled = true;
      dom.btnAutoDiscard.textContent = `✓ ${count} descartados`;
      renderBoard();

      if (game.mode === 'ONLINE' && currentUser && game.roomCode) {
        const countKey = game.myRole === 'p1' ? 'p1ActiveCount' : 'p2ActiveCount';
        updateDoc(getRoomRef(game.roomCode), {
          [countKey]: CHARACTERS.length - game.myFlipped.size
        }).catch(() => {});
      }
    }

    async function confirmGuess() {
      dom.guessModal.classList.add('hidden');
      const guessed = game.pendingGuessChar;
      if (!guessed) return;
      game.guessMode = false;

      if (game.mode === 'CPU') {
        if (guessed.id === game.cpuSecret.id) {
          showEndgameModal(true, `¡Excelente deducción! El personaje secreto de la CPU era ${game.cpuSecret.name}.`, game.mySecret, game.cpuSecret);
        } else {
          SoundFX.no();
          game.myFlipped.add(guessed.id);
          game.cpuHistory.push({ by: 'Tú', text: `¿Es ${guessed.name}?`, answer: false });
          renderHistory(game.cpuHistory);
          showToast(`¡Fallaste! No era ${guessed.name}. Se descarta y pasa el turno.`);
          renderBoard();
          cpuStartOpponentTurn();
        }
      } else if (game.mode === 'ONLINE' && currentUser && game.roomData) {
        const oppRole = game.myRole === 'p1' ? 'p2' : 'p1';
        const oppSecretId = game.roomData[oppRole + 'Secret'];

        if (guessed.id === oppSecretId) {
          await updateDoc(getRoomRef(game.roomCode), {
            status: 'GAME_OVER',
            winnerRole: game.myRole,
            winReason: `¡${game.nickname} adivinó el personaje secreto (${guessed.name})!`
          });
        } else {
          SoundFX.no();
          game.myFlipped.add(guessed.id);
          const countKey = game.myRole === 'p1' ? 'p1ActiveCount' : 'p2ActiveCount';
          const newHistory = [
            ...(game.roomData.history || []),
            { by: game.nickname, text: `Intentó adivinar: ¿Es ${guessed.name}?`, answer: false }
          ];
          showToast(`¡No era ${guessed.name}! Se descarta la tarjeta y pasa el turno.`);
          await updateDoc(getRoomRef(game.roomCode), {
            [countKey]: CHARACTERS.length - game.myFlipped.size,
            history: newHistory,
            turn: oppRole,
            turnNumber: (game.roomData.turnNumber || 1) + 1,
            pendingQuestion: null
          });
        }
      }
    }

    function showEndgameModal(iWon, reason, myChar, oppChar) {
      if (dom.endgameModal.classList.contains('hidden')) {
        iWon ? SoundFX.win() : SoundFX.lose();
      }
      dom.endgameBadge.textContent = iWon ? '🏆 ¡VICTORIA!' : '💥 DERROTA';
      dom.endgameBadge.className = `inline-block font-comic text-4xl px-5 py-1 rounded-xl border-2 border-black shadow-md ${
        iWon ? 'bg-[#F7D117] text-black' : 'bg-[#E62429] text-white'
      }`;
      dom.endgameMessage.textContent = reason;
      if (myChar) {
        dom.endMyImg.innerHTML = getPortraitHTML(myChar);
        dom.endMyName.textContent = myChar.name;
      }
      if (oppChar) {
        dom.endOppImg.innerHTML = getPortraitHTML(oppChar);
        dom.endOppName.textContent = oppChar.name;
      }
      dom.endgameModal.classList.remove('hidden');
    }

    async function triggerRematch() {
      if (game.mode === 'CPU') {
        startCpuMode();
      } else if (game.mode === 'ONLINE' && currentUser && game.roomCode) {
        resetLocalBoardState();
        await updateDoc(getRoomRef(game.roomCode), {
          status: 'SELECTING',
          p1Secret: null,
          p2Secret: null,
          p1ActiveCount: 24,
          p2ActiveCount: 24,
          turn: 'p1',
          turnNumber: 1,
          pendingQuestion: null,
          history: [],
          winnerRole: null,
          winReason: ''
        });
      }
    }

    function leaveToLobby() {
      if (roomUnsubscribe) {
        roomUnsubscribe();
        roomUnsubscribe = null;
      }
      dom.endgameModal.classList.add('hidden');
      dom.guessModal.classList.add('hidden');
      showScreen('LOBBY');
    }

    /*************************************************************************
     * 10. EVENT LISTENERS
     *************************************************************************/
    dom.btnCreateRoom.addEventListener('click', createOnlineRoom);
    dom.btnJoinRoom.addEventListener('click', joinOnlineRoom);
    dom.btnPlayCpu.addEventListener('click', startCpuMode);
    dom.btnCancelRoom.addEventListener('click', leaveToLobby);
    dom.btnLeaveGame.addEventListener('click', leaveToLobby);
    dom.btnBackLobby.addEventListener('click', leaveToLobby);
    dom.btnRematch.addEventListener('click', triggerRematch);

    dom.btnCopyCode.addEventListener('click', () => {
      const code = dom.waitingRoomCode.textContent;
      const temp = document.createElement('textarea');
      temp.value = code;
      document.body.appendChild(temp);
      temp.select();
      document.execCommand('copy');
      document.body.removeChild(temp);
      showToast(`Código ${code} copiado al portapapeles`);
    });

    dom.btnRandomPick.addEventListener('click', () => {
      if (!isSelectingSecret()) return;
      const randomChar = CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)];
      handleCardClick(randomChar);
    });

    dom.btnGuessMode.addEventListener('click', () => {
      game.guessMode = !game.guessMode;
      if (game.guessMode) {
        dom.btnGuessMode.textContent = '✖ Cancelar';
        dom.btnGuessMode.classList.remove('bg-[#F7D117]', 'text-black');
        dom.btnGuessMode.classList.add('bg-[#E62429]', 'text-white');
        dom.statusText.textContent = 'MODO ADIVINAR: Haz clic en la tarjeta activa que crees que tiene tu rival.';
      } else {
        dom.btnGuessMode.textContent = '🎯 ¡ADIVINAR PERSONAJE!';
        dom.btnGuessMode.classList.remove('bg-[#E62429]', 'text-white');
        dom.btnGuessMode.classList.add('bg-[#F7D117]', 'text-black');
      }
      renderBoard();
    });

    dom.btnCancelGuess.addEventListener('click', () => dom.guessModal.classList.add('hidden'));
    dom.btnConfirmGuess.addEventListener('click', confirmGuess);
    dom.btnAutoDiscard.addEventListener('click', autoDiscardCards);
    dom.btnEndTurn.addEventListener('click', endMyTurn);
    dom.btnAnswerYes.addEventListener('click', () => answerOpponentQuestion(true));
    dom.btnAnswerNo.addEventListener('click', () => answerOpponentQuestion(false));

    dom.btnSendCustom.addEventListener('click', () => {
      const txt = dom.inputCustomQuestion.value.trim();
      if (!txt) return;
      sendQuestion(txt, null, null);
    });
    dom.inputCustomQuestion.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') dom.btnSendCustom.click();
    });

    dom.btnMute.addEventListener('click', () => {
      const muted = SoundFX.toggleMute();
      dom.muteIcon.textContent = muted ? '🔇' : '🔊';
    });

    // Inicialización al cargar
    window.addEventListener('DOMContentLoaded', () => {
      loadMarvelPortraits();
      initFirebase();
    });
