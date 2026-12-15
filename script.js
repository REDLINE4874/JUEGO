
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
     * 3. CATEGORÍAS DE PERSONAJES, RETRATOS Y SVG DE RESPALDO
     *************************************************************************/
    const MARVEL_CHARACTERS = [
      { id: 'spiderman',     name: 'Spider-Man',      apiMatch: ['spider-man'],          color: '#E62429', traits: ['mascara', 'vengador', 'superfuerza'] },
      { id: 'ironman',       name: 'Iron Man',        apiMatch: ['iron man'],            color: '#b91c1c', traits: ['mascara', 'armadura', 'vuela', 'vengador', 'tecnologia'] },
      { id: 'captainamerica',name: 'Captain America', apiMatch: ['captain america'],     color: '#1d4ed8', traits: ['mascara', 'vengador', 'armas', 'superfuerza', 'tecnologia'] },
      { id: 'thor',          name: 'Thor',            apiMatch: ['thor'],                color: '#0284c7', traits: ['capa', 'cabello', 'vuela', 'vengador', 'armas', 'barba', 'superfuerza', 'cosmico'] },
      { id: 'hulk',          name: 'Hulk',            apiMatch: ['hulk'],                color: '#16a34a', traits: ['cabello', 'vengador', 'piel_color', 'superfuerza'] },
      { id: 'blackwidow',    name: 'Black Widow',     apiMatch: ['black widow'],         color: '#991b1b', traits: ['mujer', 'cabello', 'vengador', 'armas'] },
      { id: 'doctorstrange', name: 'Doctor Strange',  apiMatch: ['doctor strange'],      color: '#4338ca', traits: ['capa', 'cabello', 'vuela', 'magia', 'vengador', 'barba'] },
      { id: 'blackpanther',  name: 'Black Panther',   apiMatch: ['black panther'],       color: '#312e81', traits: ['mascara', 'armadura', 'vengador', 'armas', 'tecnologia'] },
      { id: 'scarletwitch',  name: 'Scarlet Witch',   apiMatch: ['scarlet witch'],       color: '#be123c', traits: ['mujer', 'cabello', 'vuela', 'magia', 'vengador'] },
      { id: 'captainmarvel', name: 'Captain Marvel',  apiId: 157, apiMatch: ['captain marvel'], color: '#1e40af', traits: ['mujer', 'cabello', 'vuela', 'magia', 'vengador', 'cosmico'] },
      { id: 'wolverine',     name: 'Wolverine',       apiMatch: ['wolverine'],           color: '#ca8a04', traits: ['cabello', 'armas', 'barba', 'mutante', 'sanacion', 'superfuerza'] },
      { id: 'deadpool',      name: 'Deadpool',        apiMatch: ['deadpool'],            color: '#dc2626', traits: ['mascara', 'villano', 'armas', 'sanacion'] },
      { id: 'storm',         name: 'Storm',           apiMatch: ['storm'],               color: '#475569', traits: ['mujer', 'capa', 'cabello', 'vuela', 'magia', 'mutante', 'xmen'] },
      { id: 'magneto',       name: 'Magneto',         apiMatch: ['magneto'],             color: '#7e22ce', traits: ['mascara', 'capa', 'villano', 'vuela', 'magia', 'mutante', 'xmen'] },
      { id: 'loki',          name: 'Loki',            apiMatch: ['loki'],                color: '#15803d', traits: ['mascara', 'capa', 'villano', 'cabello', 'magia'] },
      { id: 'thanos',        name: 'Thanos',          apiMatch: ['thanos'],               color: '#6b21a8', traits: ['villano', 'armadura', 'magia', 'piel_color', 'superfuerza', 'cosmico'] },
      { id: 'groot',         name: 'Groot',           apiMatch: ['groot'],                color: '#78350f', traits: ['piel_color', 'superfuerza', 'cosmico'] },
      { id: 'rocketraccoon', name: 'Rocket Raccoon',  apiMatch: ['rocket raccoon'],      color: '#c2410c', traits: ['piel_color', 'armas', 'tecnologia', 'cosmico'] },
      { id: 'gamora',        name: 'Gamora',          apiMatch: ['gamora'],              color: '#15803d', traits: ['mujer', 'cabello', 'piel_color', 'armas', 'cosmico', 'superfuerza'] },
      { id: 'venom',         name: 'Venom',           apiMatch: ['venom'],               color: '#111827', traits: ['mascara', 'villano', 'piel_color', 'superfuerza', 'sanacion'] },
      { id: 'daredevil',     name: 'Daredevil',       apiMatch: ['daredevil'],           color: '#991b1b', traits: ['mascara', 'armas', 'superfuerza'] },
      { id: 'vision',        name: 'Vision',          apiMatch: ['vision'],              color: '#0f766e', traits: ['capa', 'vuela', 'vengador', 'piel_color', 'armadura'] },
      { id: 'hawkeye',       name: 'Hawkeye',         apiMatch: ['hawkeye'],             color: '#581c87', traits: ['cabello', 'vengador', 'armas'] },
      { id: 'antman',        name: 'Ant-Man',         apiMatch: ['ant-man'],             color: '#b91c1c', traits: ['mascara', 'armadura', 'vengador', 'tecnologia'] },
      { id: 'jeangrey',      name: 'Jean Grey',       apiMatch: ['jean grey'],            color: '#ea580c', traits: ['mujer', 'cabello', 'mutante', 'xmen', 'telepatia', 'vuela'] },
      { id: 'cyclops',       name: 'Cyclops',         apiMatch: ['cyclops'],              color: '#dc2626', traits: ['mascara', 'mutante', 'xmen', 'armas'] },
      { id: 'beast',         name: 'Beast',           apiMatch: ['beast'],                color: '#2563eb', traits: ['cabello', 'mutante', 'xmen', 'superfuerza'] },
      { id: 'nightcrawler',  name: 'Nightcrawler',    apiMatch: ['nightcrawler'],        color: '#7c3aed', traits: ['mutante', 'xmen', 'piel_color'] },
      { id: 'rogue',         name: 'Rogue',           apiMatch: ['rogue'],                color: '#16a34a', traits: ['mujer', 'cabello', 'mutante', 'xmen', 'vuela', 'superfuerza'] },
      { id: 'colossus',      name: 'Colossus',        apiMatch: ['colossus'],             color: '#64748b', traits: ['mutante', 'xmen', 'armadura', 'superfuerza'] },
      { id: 'iceman',        name: 'Iceman',          apiMatch: ['iceman'],               color: '#38bdf8', traits: ['mutante', 'xmen', 'hielo'] },
      { id: 'professorx',    name: 'Professor X',     apiMatch: ['professor x'],          color: '#f59e0b', traits: ['mutante', 'xmen', 'telepatia'] },
      { id: 'invisiblewoman',name: 'Invisible Woman', apiMatch: ['invisible woman'],     color: '#0ea5e9', traits: ['mujer', 'cuatro_fantasticos', 'invisible'] },
      { id: 'humantorch',    name: 'Human Torch',     apiMatch: ['human torch'],          color: '#f97316', traits: ['cuatro_fantasticos', 'vuela', 'fuego'] },
      { id: 'thing',         name: 'The Thing',       apiMatch: ['thing'],                color: '#b45309', traits: ['cuatro_fantasticos', 'superfuerza', 'piel_color'] },
      { id: 'misterfantastic',name: 'Mister Fantastic',apiMatch: ['mister fantastic'],    color: '#2563eb', traits: ['cuatro_fantasticos', 'tecnologia'] },
      { id: 'lukecage',      name: 'Luke Cage',       apiMatch: ['luke cage'],            color: '#ca8a04', traits: ['cabello', 'superfuerza'] },
      { id: 'jessicajones',  name: 'Jessica Jones',   apiMatch: ['jessica jones'],        color: '#7e22ce', traits: ['mujer', 'cabello', 'superfuerza'] },
      { id: 'punisher',      name: 'Punisher',        apiMatch: ['punisher'],             color: '#475569', traits: ['cabello', 'villano', 'armas'] },
      { id: 'moonknight',    name: 'Moon Knight',     apiMatch: ['moon knight'],          color: '#94a3b8', traits: ['mascara', 'villano', 'armas'] },
      { id: 'blade',         name: 'Blade',           apiMatch: ['blade'],                color: '#1f2937', traits: ['cabello', 'villano', 'armas', 'sanacion'] },
      { id: 'shehulk',       name: 'She-Hulk',        apiMatch: ['she-hulk'],             color: '#16a34a', traits: ['mujer', 'cabello', 'superfuerza'] },
      { id: 'falcon',        name: 'Falcon',           apiMatch: ['falcon'],              color: '#b91c1c', traits: ['mascara', 'vengador', 'vuela', 'tecnologia'] },
      { id: 'wintersoldier', name: 'Winter Soldier',  apiMatch: ['winter soldier'],      color: '#475569', traits: ['cabello', 'vengador', 'armas', 'tecnologia'] },
      { id: 'warmachine',    name: 'War Machine',     apiMatch: ['war machine'],          color: '#64748b', traits: ['mascara', 'armadura', 'vengador', 'vuela', 'tecnologia'] },
      { id: 'ultron',        name: 'Ultron',          apiMatch: ['ultron'],               color: '#dc2626', traits: ['villano', 'armadura', 'vuela', 'tecnologia', 'superfuerza'] },
      { id: 'greengoblin',   name: 'Green Goblin',    apiMatch: ['green goblin'],         color: '#16a34a', traits: ['mascara', 'villano', 'vuela', 'tecnologia'] },
      { id: 'doctoroctopus', name: 'Doctor Octopus',  apiMatch: ['doctor octopus'],       color: '#ea580c', traits: ['cabello', 'villano', 'tecnologia', 'superfuerza'] }
    ];

    const MARVEL_QUESTIONS = [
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
      { id: 'q_barba',     trait: 'barba',      text: '¿Tiene barba o vello facial?' },
      { id: 'q_mutante',   trait: 'mutante',    text: '¿Es mutante?' },
      { id: 'q_xmen',      trait: 'xmen',       text: '¿Pertenece a los X-Men?' },
      { id: 'q_fantasticos',trait: 'cuatro_fantasticos',text: '¿Pertenece a los Cuatro Fantásticos?' },
      { id: 'q_tech',      trait: 'tecnologia', text: '¿Depende de tecnología o equipo especial?' },
      { id: 'q_fuerza',    trait: 'superfuerza',text: '¿Tiene superfuerza?' },
      { id: 'q_sanacion',  trait: 'sanacion',   text: '¿Puede sanar rápidamente?' },
      { id: 'q_telepatia', trait: 'telepatia',  text: '¿Tiene poderes telepáticos?' },
      { id: 'q_invisible', trait: 'invisible',  text: '¿Puede volverse invisible?' },
      { id: 'q_fuego',     trait: 'fuego',      text: '¿Controla o produce fuego?' },
      { id: 'q_hielo',     trait: 'hielo',      text: '¿Controla el hielo?' },
      { id: 'q_cosmico',   trait: 'cosmico',    text: '¿Tiene origen o poderes cósmicos?' }
    ];

    const GOD_CHARACTERS = [
      { id: 'zeus', name: 'Zeus', color: '#2563eb', traits: ['greco', 'cielo', 'trueno', 'arma', 'proteccion'] },
      { id: 'hera', name: 'Hera', color: '#7c3aed', traits: ['greco', 'femenina', 'familia', 'proteccion'] },
      { id: 'poseidon', name: 'Poseidón', color: '#0284c7', traits: ['greco', 'mar', 'tormenta', 'arma', 'animales'] },
      { id: 'athena', name: 'Atenea', color: '#64748b', traits: ['greco', 'femenina', 'sabiduria', 'guerra', 'arma', 'proteccion'] },
      { id: 'ares', name: 'Ares', color: '#b91c1c', traits: ['greco', 'guerra', 'arma'] },
      { id: 'aphrodite', name: 'Afrodita', color: '#db2777', traits: ['greco', 'femenina', 'amor', 'fertilidad'] },

      { id: 'odin', name: 'Odín', color: '#4f46e5', traits: ['nordico', 'sabiduria', 'magia', 'guerra', 'animales'] },
      { id: 'thor_god', name: 'Thor', color: '#0ea5e9', traits: ['nordico', 'trueno', 'tormenta', 'arma', 'proteccion'] },
      { id: 'loki_god', name: 'Loki', color: '#16a34a', traits: ['nordico', 'magia', 'travesura', 'cambio_forma'] },
      { id: 'freya', name: 'Freyja', color: '#c026d3', traits: ['nordico', 'femenina', 'amor', 'magia', 'guerra', 'fertilidad'] },
      { id: 'tyr', name: 'Tyr', color: '#dc2626', traits: ['nordico', 'guerra', 'arma', 'proteccion'] },
      { id: 'frigg', name: 'Frigg', color: '#9333ea', traits: ['nordico', 'femenina', 'familia', 'magia'] },

      { id: 'ra', name: 'Ra', color: '#f59e0b', traits: ['egipcio', 'sol', 'cielo', 'creacion'] },
      { id: 'isis', name: 'Isis', color: '#7c3aed', traits: ['egipcio', 'femenina', 'magia', 'sanacion', 'familia', 'proteccion'] },
      { id: 'osiris', name: 'Osiris', color: '#15803d', traits: ['egipcio', 'inframundo', 'cosecha', 'creacion'] },
      { id: 'anubis', name: 'Anubis', color: '#334155', traits: ['egipcio', 'inframundo', 'animales', 'proteccion'] },
      { id: 'horus', name: 'Horus', color: '#ca8a04', traits: ['egipcio', 'cielo', 'guerra', 'animales', 'proteccion'] },
      { id: 'bastet', name: 'Bastet', color: '#ea580c', traits: ['egipcio', 'femenina', 'animales', 'familia', 'proteccion'] },

      { id: 'amaterasu', name: 'Amaterasu', color: '#eab308', traits: ['japones', 'femenina', 'sol', 'cielo', 'creacion'] },
      { id: 'susanoo', name: 'Susanoo', color: '#0891b2', traits: ['japones', 'mar', 'tormenta', 'arma'] },
      { id: 'tsukuyomi', name: 'Tsukuyomi', color: '#6366f1', traits: ['japones', 'luna', 'cielo'] },
      { id: 'inari', name: 'Inari', color: '#f97316', traits: ['japones', 'cosecha', 'animales', 'prosperidad'] },
      { id: 'izanagi', name: 'Izanagi', color: '#2563eb', traits: ['japones', 'creacion', 'mar'] },
      { id: 'izanami', name: 'Izanami', color: '#9333ea', traits: ['japones', 'femenina', 'creacion', 'inframundo'] },

      { id: 'shiva', name: 'Shiva', color: '#4f46e5', traits: ['hindu', 'creacion', 'destruccion', 'magia'] },
      { id: 'vishnu', name: 'Vishnu', color: '#2563eb', traits: ['hindu', 'proteccion', 'creacion', 'mar'] },
      { id: 'brahma', name: 'Brahma', color: '#ea580c', traits: ['hindu', 'creacion', 'sabiduria'] },
      { id: 'lakshmi', name: 'Lakshmi', color: '#db2777', traits: ['hindu', 'femenina', 'prosperidad', 'amor', 'fertilidad'] },
      { id: 'ganesha', name: 'Ganesha', color: '#f97316', traits: ['hindu', 'sabiduria', 'proteccion', 'animales'] },
      { id: 'durga', name: 'Durga', color: '#dc2626', traits: ['hindu', 'femenina', 'guerra', 'arma', 'proteccion'] },

      { id: 'quetzalcoatl', name: 'Quetzalcóatl', color: '#0d9488', traits: ['azteca', 'viento', 'sabiduria', 'creacion', 'animales'] },
      { id: 'tlaloc', name: 'Tláloc', color: '#0284c7', traits: ['azteca', 'cielo', 'mar', 'tormenta', 'cosecha'] },
      { id: 'huitzilopochtli', name: 'Huitzilopochtli', color: '#b91c1c', traits: ['azteca', 'sol', 'guerra', 'arma'] },
      { id: 'tezcatlipoca', name: 'Tezcatlipoca', color: '#1f2937', traits: ['azteca', 'noche', 'magia', 'travesura'] },
      { id: 'coatlicue', name: 'Coatlicue', color: '#15803d', traits: ['azteca', 'femenina', 'creacion', 'fertilidad'] },
      { id: 'xochiquetzal', name: 'Xōchiquetzal', color: '#ec4899', traits: ['azteca', 'femenina', 'amor', 'fertilidad', 'naturaleza'] },

      { id: 'lugh', name: 'Lugh', color: '#ca8a04', traits: ['celta', 'sol', 'sabiduria', 'arma'] },
      { id: 'brigid', name: 'Brigid', color: '#f97316', traits: ['celta', 'femenina', 'fuego', 'sanacion', 'sabiduria'] },
      { id: 'morrigan', name: 'La Morrigan', color: '#7c2d12', traits: ['celta', 'femenina', 'guerra', 'inframundo', 'animales'] },
      { id: 'cernunnos', name: 'Cernunnos', color: '#16a34a', traits: ['celta', 'naturaleza', 'animales', 'fertilidad'] },
      { id: 'dagda', name: 'El Dagda', color: '#854d0e', traits: ['celta', 'cosecha', 'magia', 'proteccion'] },
      { id: 'manannan', name: 'Manannán', color: '#0369a1', traits: ['celta', 'mar', 'magia', 'inframundo'] },

      { id: 'shango', name: 'Shangó', color: '#dc2626', traits: ['yoruba', 'trueno', 'fuego', 'guerra', 'arma'] },
      { id: 'oshun', name: 'Oshún', color: '#eab308', traits: ['yoruba', 'femenina', 'mar', 'amor', 'fertilidad', 'sanacion'] },
      { id: 'oya', name: 'Oyá', color: '#7c3aed', traits: ['yoruba', 'femenina', 'tormenta', 'viento', 'inframundo'] },
      { id: 'yemaya', name: 'Yemayá', color: '#0284c7', traits: ['yoruba', 'femenina', 'mar', 'familia', 'fertilidad'] },
      { id: 'obatala', name: 'Obatalá', color: '#64748b', traits: ['yoruba', 'creacion', 'sabiduria', 'proteccion'] },
      { id: 'esu', name: 'Eshú', color: '#b45309', traits: ['yoruba', 'mensajero', 'travesura', 'caminos'] },

      { id: 'pele', name: 'Pele', color: '#ef4444', traits: ['polinesio', 'femenina', 'fuego', 'creacion', 'naturaleza'] },
      { id: 'maui', name: 'Māui', color: '#0f766e', traits: ['polinesio', 'mar', 'travesura', 'naturaleza'] },
      { id: 'tangaroa', name: 'Tangaroa', color: '#0369a1', traits: ['polinesio', 'mar', 'creacion', 'animales'] },
      { id: 'tane', name: 'Tāne', color: '#15803d', traits: ['polinesio', 'naturaleza', 'creacion', 'cielo'] },
      { id: 'hina', name: 'Hina', color: '#a855f7', traits: ['polinesio', 'femenina', 'luna', 'mar'] },
      { id: 'tawhirimatea', name: 'Tāwhirimātea', color: '#475569', traits: ['polinesio', 'viento', 'tormenta', 'cielo'] }
    ];

    const GOD_WIKIPEDIA_TITLES = {
      zeus: 'Zeus',
      hera: 'Hera',
      poseidon: 'Poseidon',
      athena: 'Athena',
      ares: 'Ares',
      aphrodite: 'Aphrodite',
      odin: 'Odin',
      thor_god: 'Thor',
      loki_god: 'Loki',
      freya: 'Freyja',
      tyr: 'Tyr',
      frigg: 'Frigg',
      ra: 'Ra (Egyptian god)',
      isis: 'Isis',
      osiris: 'Osiris',
      anubis: 'Anubis',
      horus: 'Horus',
      bastet: 'Bastet',
      amaterasu: 'Amaterasu',
      susanoo: 'Susanoo-no-Mikoto',
      tsukuyomi: 'Tsukuyomi-no-Mikoto',
      inari: 'Inari Ōkami',
      izanagi: 'Izanagi',
      izanami: 'Izanami',
      shiva: 'Shiva',
      vishnu: 'Vishnu',
      brahma: 'Brahma',
      lakshmi: 'Lakshmi',
      ganesha: 'Ganesha',
      durga: 'Durga',
      quetzalcoatl: 'Quetzalcoatl',
      tlaloc: 'Tlaloc',
      huitzilopochtli: 'Huitzilopochtli',
      tezcatlipoca: 'Tezcatlipoca',
      coatlicue: 'Coatlicue',
      xochiquetzal: 'Xochiquetzal',
      lugh: 'Lugh',
      brigid: 'Brigid',
      morrigan: 'The Morrígan',
      cernunnos: 'Cernunnos',
      dagda: 'The Dagda',
      manannan: 'Manannán mac Lir',
      shango: 'Shango',
      oshun: 'Oshun',
      oya: 'Oya',
      yemaya: 'Yemọja',
      obatala: 'Obatala',
      esu: 'Eshu',
      pele: 'Pele (deity)',
      maui: 'Māui (mythology)',
      tangaroa: 'Tangaroa',
      tane: 'Tāne',
      hina: 'Hina (goddess)',
      tawhirimatea: 'Tāwhirimātea'
    };

    const GOD_CURATED_COMMONS_FILES = {
      tyr: 'IB 299 4to Tyr.jpg',
      ra: 'Ra Enthroned in the Tomb of Roy.jpg',
      susanoo: 'The God Susanoo no Mikoto Defeats the Evil Spirits - 進雄尊悪神退治.jpg',
      izanagi: 'Nishikawa Sukenobu - The God Izanagi and Goddess Izanami - 2015.300.115 - Metropolitan Museum of Art.jpg',
      quetzalcoatl: 'Quetzalcoatl telleriano2.jpg',
      tlaloc: "(Auch) Tlaloc - dieu de la pluie - Culture aztèque - Musée des Amériques d'Auch.jpg",
      huitzilopochtli: 'Huitzilopochtli, the Principal Aztec God WDL6725.png',
      coatlicue: 'Huitzilopochtli naciendo de Coatlicue.jpg',
      xochiquetzal: 'Xochiquetzal from Codex Borgia.jpg',
      oya: 'Oya. Yansãn. Oyamensãnorun.JPG',
      obatala: 'Òrìṣà Obàtálá – Yorùbá Orisha of Creation and Purity 01.png',
      pele: 'Pele by David Howard Hitchcock, c. 1929.jpg',
      maui: 'Maui Snaring the Sun, pen and ink, circa 1927, Honolulu Academy of Arts.jpg',
      tangaroa: 'Stone sculpture, Rarotonga, Cook Islands.jpg',
      tawhirimatea: 'Maorigodsymbols.jpg'
    };

    const GOD_QUESTIONS = [
      { id: 'q_greco', trait: 'greco', text: '¿Pertenece a la mitología griega?' },
      { id: 'q_nordico', trait: 'nordico', text: '¿Pertenece a la mitología nórdica?' },
      { id: 'q_egipcio', trait: 'egipcio', text: '¿Pertenece a la mitología egipcia?' },
      { id: 'q_japones', trait: 'japones', text: '¿Pertenece a la mitología japonesa?' },
      { id: 'q_hindu', trait: 'hindu', text: '¿Pertenece a la mitología hindú?' },
      { id: 'q_azteca', trait: 'azteca', text: '¿Pertenece a la mitología azteca?' },
      { id: 'q_celta', trait: 'celta', text: '¿Pertenece a la mitología celta?' },
      { id: 'q_yoruba', trait: 'yoruba', text: '¿Pertenece a la tradición yoruba?' },
      { id: 'q_polinesio', trait: 'polinesio', text: '¿Pertenece a una tradición polinesia?' },
      { id: 'q_femenina', trait: 'femenina', text: '¿Se le reconoce principalmente como diosa?' },
      { id: 'q_cielo', trait: 'cielo', text: '¿Se asocia con el cielo?' },
      { id: 'q_trueno', trait: 'trueno', text: '¿Se asocia con el trueno?' },
      { id: 'q_mar', trait: 'mar', text: '¿Se asocia con el mar o las aguas?' },
      { id: 'q_inframundo', trait: 'inframundo', text: '¿Se relaciona con el inframundo o el más allá?' },
      { id: 'q_sol', trait: 'sol', text: '¿Se asocia con el Sol?' },
      { id: 'q_luna', trait: 'luna', text: '¿Se asocia con la Luna?' },
      { id: 'q_guerra', trait: 'guerra', text: '¿Se asocia con la guerra?' },
      { id: 'q_sabiduria', trait: 'sabiduria', text: '¿Se asocia con la sabiduría?' },
      { id: 'q_amor', trait: 'amor', text: '¿Se asocia con el amor?' },
      { id: 'q_cosecha', trait: 'cosecha', text: '¿Se asocia con la cosecha o la agricultura?' },
      { id: 'q_magia', trait: 'magia', text: '¿Se asocia con la magia?' },
      { id: 'q_creacion', trait: 'creacion', text: '¿Participa en relatos de creación?' },
      { id: 'q_proteccion', trait: 'proteccion', text: '¿Se le invoca como protector o protectora?' },
      { id: 'q_naturaleza', trait: 'naturaleza', text: '¿Se asocia con la naturaleza?' },
      { id: 'q_fuego', trait: 'fuego', text: '¿Se asocia con el fuego?' },
      { id: 'q_sanacion', trait: 'sanacion', text: '¿Se asocia con la sanación?' },
      { id: 'q_travesura', trait: 'travesura', text: '¿Es conocido por su astucia o travesuras?' },
      { id: 'q_mensajero', trait: 'mensajero', text: '¿Es mensajero o mediador entre mundos?' },
      { id: 'q_arma', trait: 'arma', text: '¿Se representa con un arma o atributo de combate?' },
      { id: 'q_familia', trait: 'familia', text: '¿Se asocia con la familia o la maternidad?' },
      { id: 'q_tormenta', trait: 'tormenta', text: '¿Se asocia con tormentas o vientos?' },
      { id: 'q_fertilidad', trait: 'fertilidad', text: '¿Se asocia con la fertilidad?' },
      { id: 'q_prosperidad', trait: 'prosperidad', text: '¿Se asocia con la prosperidad?' },
      { id: 'q_animales', trait: 'animales', text: '¿Se relaciona con animales sagrados?' }
    ];

    const CATEGORY_SETS = {
      marvel: { label: 'Marvel', logo: 'MARVEL', characters: MARVEL_CHARACTERS, questions: MARVEL_QUESTIONS },
      gods: { label: 'Dioses del mundo', logo: 'MITOLOGÍAS', characters: GOD_CHARACTERS, questions: GOD_QUESTIONS }
    };
    let activeCategoryId = 'marvel';
    let CHARACTERS = CATEGORY_SETS.marvel.characters;
    let QUESTIONS = CATEGORY_SETS.marvel.questions;
    let CHARACTER_COUNT = CHARACTERS.length;

    // Mapa de URLs cargadas desde Superhero API
    const characterImages = {};
    const characterImageAttributions = {};
    let marvelPortraitCount = 0;
    let godPortraitCount = 0;
    let godPortraitsPromise = null;
    const GOD_SIGILS = [
      ['trueno', '⚡'],
      ['sol', '☀'],
      ['luna', '☾'],
      ['mar', '≈'],
      ['fuego', '♨'],
      ['guerra', '⚔'],
      ['sabiduria', '◇'],
      ['magia', '✦'],
      ['naturaleza', '❧'],
      ['creacion', '✥'],
      ['cielo', '✧'],
      ['animales', '◉']
    ];

    function getGodSigil(char) {
      const match = GOD_SIGILS.find(([trait]) => char.traits.includes(trait));
      return match ? match[1] : '✦';
    }

    // Respaldo SVG estilo cómic por si falla alguna imagen externa
    function createFallbackSVGDataUri(char) {
      const initials = char.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
      const isGodCategory = activeCategoryId === 'gods';
      const isDagda = char.id === 'dagda';
      const emblem = isGodCategory ? getGodSigil(char) : initials;
      const emblemSize = isGodCategory ? 40 : 30;
      const svg = `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 140">
          <rect width="120" height="140" fill="${char.color}"/>
          ${isDagda ? `
            <circle cx="60" cy="59" r="50" fill="#f2ca75" opacity=".24"/>
            <path d="M25 140 30 112Q35 96 48 89Q60 98 73 89Q87 96 92 112L97 140Z" fill="#155e4b" stroke="#0D1B2A" stroke-width="4"/>
            <ellipse cx="60" cy="52" rx="25" ry="31" fill="#e6bd91" stroke="#0D1B2A" stroke-width="3"/>
            <path d="M34 47Q28 19 57 15Q89 15 87 47L78 39Q61 44 42 35Z" fill="#a84424" stroke="#0D1B2A" stroke-width="3"/>
            <path d="M39 59Q60 68 81 59Q77 84 60 91Q43 84 39 59Z" fill="#8e3b24" stroke="#0D1B2A" stroke-width="3"/>
            <path d="M46 51h8m12 0h8M56 59l4 2m-8 5q8 5 16 0" fill="none" stroke="#0D1B2A" stroke-width="3" stroke-linecap="round"/>
            <path d="M27 94Q12 91 15 110Q17 128 34 127L33 120Q23 121 22 111Q20 101 29 101Z" fill="none" stroke="#f2ca75" stroke-width="4"/>
            <path d="m22 101 11 19m-14-10 15 1m55-44 13 61" fill="none" stroke="#49301e" stroke-width="7" stroke-linecap="round"/>
            <ellipse cx="96" cy="54" rx="14" ry="11" fill="#c9954e" stroke="#0D1B2A" stroke-width="3"/>
          ` : `
            <circle cx="60" cy="56" r="34" fill="#0D1B2A" stroke="#000" stroke-width="4"/>
            <text x="60" y="${isGodCategory ? 68 : 66}" text-anchor="middle" fill="#F7D117" font-family="sans-serif" font-weight="900" font-size="${emblemSize}">${emblem}</text>
            ${isGodCategory ? `<text x="60" y="112" text-anchor="middle" fill="#F7D117" font-family="sans-serif" font-weight="900" font-size="13">${initials}</text>` : ''}
            <path d="M18 140 Q60 98 102 140 Z" fill="#0D1B2A" stroke="#000" stroke-width="3"/>
          `}
        </svg>`;
      return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.trim());
    }

    function getPortraitHTML(char) {
      const fallback = createFallbackSVGDataUri(char);
      const src = characterImages[char.id] || fallback;
      const attribution = characterImageAttributions[char.id];
      const title = attribution ? `${attribution.artist} — ${attribution.license}` : '';
      return `<img src="${escapeHtml(src)}" alt="${escapeHtml(char.name)}" title="${escapeHtml(title)}" loading="lazy" onerror="this.onerror=null;this.src='${fallback}';" class="w-full h-full object-cover object-top" />`;
    }

    function escapeHtml(value) {
      return String(value).replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      })[char]);
    }

    function normalizeWikiTitle(title) {
      return String(title).replace(/^File:/i, '').replace(/_/g, ' ').trim().toLowerCase();
    }

    function chunkArray(items, size) {
      const chunks = [];
      for (let index = 0; index < items.length; index += size) {
        chunks.push(items.slice(index, index + size));
      }
      return chunks;
    }

    function getPlainText(value) {
      return new DOMParser().parseFromString(value || '', 'text/html').body.textContent.trim().replace(/\s+/g, ' ');
    }

    function getWikimediaUrl(value) {
      try {
        const url = new URL(value);
        return url.protocol === 'https:' && /(^|\.)wikimedia\.org$/i.test(url.hostname) ? url.href : null;
      } catch {
        return null;
      }
    }

    function getLicenseUrl(value) {
      try {
        const url = new URL(value);
        return url.protocol === 'https:' && /(^|\.)creativecommons\.org$/i.test(url.hostname) ? url.href : null;
      } catch {
        return null;
      }
    }

    async function requestWikiApi(baseUrl, params) {
      const response = await fetch(`${baseUrl}?${params.toString()}`);
      if (!response.ok) throw new Error(`Wikimedia HTTP ${response.status}`);
      const data = await response.json();
      if (data.error) throw new Error(data.error.info || 'Wikimedia API error');
      return data.query || {};
    }

    function renderGodImageCredits() {
      dom.godImageCreditList.replaceChildren();
      GOD_CHARACTERS.forEach(char => {
        const attribution = characterImageAttributions[char.id];
        const item = document.createElement('li');
        if (!attribution) {
          item.textContent = char.id === 'dagda'
            ? `${char.name} — ilustración original del juego.`
            : `${char.name} — emblema original del juego.`;
          dom.godImageCreditList.appendChild(item);
          return;
        }

        const source = document.createElement('a');
        source.href = attribution.sourceUrl;
        source.target = '_blank';
        source.rel = 'noopener noreferrer';
        source.className = 'text-sky-300 underline underline-offset-2';
        source.textContent = `${char.name} — ${attribution.artist}`;
        item.appendChild(source);
        item.appendChild(document.createTextNode(` · ${attribution.license}`));

        if (attribution.licenseUrl) {
          const licenseLink = document.createElement('a');
          licenseLink.href = attribution.licenseUrl;
          licenseLink.target = '_blank';
          licenseLink.rel = 'noopener noreferrer';
          licenseLink.className = 'ml-1 text-sky-300 underline underline-offset-2';
          licenseLink.textContent = 'Ver licencia';
          item.appendChild(licenseLink);
        }
        dom.godImageCreditList.appendChild(item);
      });
    }

    async function loadGodPortraits() {
      if (godPortraitsPromise) return godPortraitsPromise;

      godPortraitsPromise = (async () => {
        const titleToCharacter = new Map(
          GOD_CHARACTERS.map(char => [normalizeWikiTitle(GOD_WIKIPEDIA_TITLES[char.id]), char])
        );
        const pageImageResponses = await Promise.all(
          chunkArray(Object.values(GOD_WIKIPEDIA_TITLES), 50).map(titles => {
            const params = new URLSearchParams({
              action: 'query',
              titles: titles.join('|'),
              prop: 'pageimages',
              piprop: 'name',
              format: 'json',
              origin: '*'
            });
            return requestWikiApi('https://en.wikipedia.org/w/api.php', params);
          })
        );

        const fileToCharacter = new Map();
        const fileNameByKey = new Map();
        pageImageResponses.forEach(query => {
          (query.normalized || []).forEach(entry => {
            const character = titleToCharacter.get(normalizeWikiTitle(entry.from));
            if (character) titleToCharacter.set(normalizeWikiTitle(entry.to), character);
          });
          (query.redirects || []).forEach(redirect => {
            const character = titleToCharacter.get(normalizeWikiTitle(redirect.from));
            if (character) titleToCharacter.set(normalizeWikiTitle(redirect.to), character);
          });
          Object.values(query.pages || {}).forEach(page => {
            const character = titleToCharacter.get(normalizeWikiTitle(page.title));
            if (character && page.pageimage) {
              const normalizedFileName = normalizeWikiTitle(page.pageimage);
              fileToCharacter.set(normalizedFileName, character);
              fileNameByKey.set(normalizedFileName, page.pageimage);
            }
          });
        });

        Object.entries(GOD_CURATED_COMMONS_FILES).forEach(([characterId, fileName]) => {
          const character = GOD_CHARACTERS.find(char => char.id === characterId);
          const normalizedFileName = normalizeWikiTitle(fileName);
          fileToCharacter.set(normalizedFileName, character);
          fileNameByKey.set(normalizedFileName, fileName);
        });

        const requestedFiles = Array.from(fileNameByKey.values());
        const imageInfoResponses = await Promise.all(
          chunkArray(requestedFiles, 50).map(files => {
            const params = new URLSearchParams({
              action: 'query',
              titles: files.map(file => `File:${file}`).join('|'),
              prop: 'imageinfo',
              iiprop: 'url|extmetadata',
              iiurlwidth: '400',
              format: 'json',
              origin: '*'
            });
            return requestWikiApi('https://commons.wikimedia.org/w/api.php', params);
          })
        );

        imageInfoResponses.forEach(query => {
          (query.normalized || []).forEach(entry => {
            const character = fileToCharacter.get(normalizeWikiTitle(entry.from));
            if (character) fileToCharacter.set(normalizeWikiTitle(entry.to), character);
          });
          Object.values(query.pages || {}).forEach(page => {
            const character = fileToCharacter.get(normalizeWikiTitle(page.title));
            const info = page.imageinfo && page.imageinfo[0];
            if (!character || !info || characterImages[character.id]) return;

            const thumbnailUrl = getWikimediaUrl(info.thumburl);
            const sourceUrl = getWikimediaUrl(info.descriptionurl);
            const metadata = info.extmetadata || {};
            const license = getPlainText(metadata.LicenseShortName && metadata.LicenseShortName.value);
            const licenseUrl = getLicenseUrl(metadata.LicenseUrl && metadata.LicenseUrl.value);
            if (!thumbnailUrl || !sourceUrl || !/^(public domain|CC0(?:\s|$)|CC BY(?:-SA)?(?:\s|$))/i.test(license)) return;

            const artist = getPlainText(
              (metadata.Artist && metadata.Artist.value) ||
              (metadata.Credit && metadata.Credit.value) ||
              'Autor desconocido'
            );
            characterImages[character.id] = thumbnailUrl;
            characterImageAttributions[character.id] = { artist, license, licenseUrl, sourceUrl };
          });
        });

        godPortraitCount = Object.keys(characterImageAttributions).length;
        renderGodImageCredits();
        if (activeCategoryId === 'gods') {
          dom.apiStatusText.textContent = godPortraitCount
            ? `✅ ${godPortraitCount}/${GOD_CHARACTERS.length} retratos libres; el resto usa arte original`
            : '🎨 Usando emblemas mitológicos originales';
          if (!dom.gameScreen.classList.contains('hidden')) renderBoard();
        }
      })().catch(error => {
        godPortraitsPromise = null;
        console.warn('No se pudieron cargar retratos libres de Wikimedia:', error);
        renderGodImageCredits();
        if (activeCategoryId === 'gods') {
          dom.apiStatusText.textContent = '🎨 No se pudieron cargar imágenes; se usan emblemas originales';
        }
      });

      return godPortraitsPromise;
    }

    async function loadMarvelPortraits() {
      try {
        const res = await fetch('https://cdn.jsdelivr.net/gh/akabab/superhero-api@0.3.0/api/all.json');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const allHeroes = await res.json();

        let matched = 0;
        MARVEL_CHARACTERS.forEach(char => {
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
        marvelPortraitCount = matched;
        if (activeCategoryId === 'marvel') {
          dom.apiStatusText.textContent = `✅ ${matched}/${MARVEL_CHARACTERS.length} retratos oficiales cargados`;
        }
      } catch (err) {
        console.warn('No se pudo cargar Superhero API, usando SVG de respaldo:', err);
        if (activeCategoryId === 'marvel') {
          dom.apiStatusText.textContent = '🎨 Usando retratos cómic de respaldo';
        }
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
      cpuPhase: 'SELECT', // 'SELECT' | 'MY_TURN' | 'CPU_TURN' | 'ROUND_OVER' | 'SERIES_OVER'
      currentCpuQ: null,
      turnNumber: 0,
      roundLimit: 3,
      roundNumber: 1,
      playerRoundWins: 0,
      opponentRoundWins: 0,
      playerMissedGuess: false,
      opponentMissedGuess: false,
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
      categoryMarvel: document.getElementById('btn-category-marvel'),
      categoryGods: document.getElementById('btn-category-gods'),
      inputRoundCount: document.getElementById('input-round-count'),
      lobbyBrandMark: document.getElementById('lobby-brand-mark'),
      lobbyCategorySummary: document.getElementById('lobby-category-summary'),
      gameBrandMark: document.getElementById('game-brand-mark'),
      inputRoomCode: document.getElementById('input-room-code'),
      btnCreateRoom: document.getElementById('btn-create-room'),
      btnJoinRoom: document.getElementById('btn-join-room'),
      btnPlayCpu: document.getElementById('btn-play-cpu'),
      apiStatusText: document.getElementById('api-status-text'),
      firebaseStatusText: document.getElementById('firebase-status-text'),
      waitingRoomCode: document.getElementById('waiting-room-code'),
      waitingRoundInfo: document.getElementById('waiting-round-info'),
      btnCopyCode: document.getElementById('btn-copy-code'),
      btnCancelRoom: document.getElementById('btn-cancel-room'),
      headerModeLabel: document.getElementById('header-mode-label'),
      playerActiveCount: document.getElementById('player-active-count'),
      opponentCountLabel: document.getElementById('opponent-count-label'),
      opponentActiveCount: document.getElementById('opponent-active-count'),
      roundStatus: document.getElementById('round-status'),
      btnMute: document.getElementById('btn-mute'),
      muteIcon: document.getElementById('mute-icon'),
      btnLeaveGame: document.getElementById('btn-leave-game'),
      statusText: document.getElementById('status-text'),
      phaseBadge: document.getElementById('phase-badge'),
      boardHint: document.getElementById('board-hint'),
      btnRandomPick: document.getElementById('btn-random-pick'),
      btnGuessMode: document.getElementById('btn-guess-mode'),
      boardGrid: document.getElementById('board-grid'),
      godImageCredits: document.getElementById('god-image-credits'),
      godImageCreditList: document.getElementById('god-image-credit-list'),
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
      btnEndTurn: document.getElementById('btn-end-turn'),
      askControls: document.getElementById('ask-controls'),
      customQuestionBox: document.getElementById('custom-question-box'),
      inputCustomQuestion: document.getElementById('input-custom-question'),
      btnSendCustom: document.getElementById('btn-send-custom'),
      questionsList: document.getElementById('questions-list'),
      questionsTitle: document.getElementById('questions-title'),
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

    function setActiveCategory(categoryId) {
      const category = CATEGORY_SETS[categoryId];
      if (!category) {
        showToast('La categoría seleccionada no está disponible.');
        return false;
      }

      activeCategoryId = categoryId;
      CHARACTERS = category.characters;
      QUESTIONS = category.questions;
      CHARACTER_COUNT = CHARACTERS.length;
      document.body.dataset.category = categoryId;
      [[dom.categoryMarvel, 'marvel'], [dom.categoryGods, 'gods']].forEach(([button, id]) => {
        const selected = id === categoryId;
        button.classList.toggle('is-selected', selected);
        button.setAttribute('aria-pressed', String(selected));
      });
      dom.godImageCredits.classList.toggle('hidden', categoryId !== 'gods');
      dom.lobbyBrandMark.textContent = category.logo;
      dom.gameBrandMark.textContent = category.logo;
      dom.lobbyCategorySummary.textContent = categoryId === 'gods'
        ? `${CHARACTER_COUNT} deidades de nueve tradiciones • Multijugador Online & Modo CPU`
        : `${CHARACTER_COUNT} personajes de Marvel • Multijugador Online & Modo CPU`;
      dom.questionsTitle.textContent =
        categoryId === 'gods' ? 'Preguntas sobre dioses y mitologías:' : 'Preguntas de rasgos Marvel:';
      dom.apiStatusText.textContent = categoryId === 'gods'
        ? godPortraitCount
          ? `✅ ${godPortraitCount}/${GOD_CHARACTERS.length} retratos libres; el resto usa emblemas originales`
          : '🌍 Consultando retratos de las deidades...'
        : marvelPortraitCount
          ? `✅ ${marvelPortraitCount}/${MARVEL_CHARACTERS.length} retratos oficiales cargados`
          : '⏳ Cargando retratos oficiales de Marvel...';
      if (categoryId === 'gods') loadGodPortraits();
      return true;
    }

    function showScreen(name) {
      dom.lobbyScreen.classList.toggle('hidden', name !== 'LOBBY');
      dom.waitingScreen.classList.toggle('hidden', name !== 'WAITING');
      dom.gameScreen.classList.toggle('hidden', name !== 'GAME');
    }

    function renderRoundStatus(round, limit, playerWins, opponentWins, opponentName) {
      dom.roundStatus.textContent = `Ronda ${round}/${limit} • Tú ${playerWins} - ${opponentWins} ${opponentName}`;
    }

    function getSelectedRoundLimit() {
      if (!dom.inputRoundCount.checkValidity()) {
        showToast('Elige un número impar de rondas entre 1 y 99.');
        dom.inputRoundCount.focus();
        return null;
      }
      return dom.inputRoundCount.valueAsNumber;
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
      const cardBackLabel = activeCategoryId === 'gods' ? 'DIOSES' : 'MARVEL';

      CHARACTERS.forEach(char => {
        const isFlipped = game.myFlipped.has(char.id);
        const scene = document.createElement('div');
        scene.className = `card-scene aspect-[3/4] cursor-pointer select-none ${activeCategoryId === 'gods' ? 'god-card-scene' : ''} ${isFlipped ? 'is-flipped' : ''}`;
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
      const roundLimit = getSelectedRoundLimit();
      if (roundLimit === null) return;
      if (!setActiveCategory(activeCategoryId)) return;
      game.nickname = dom.inputNickname.value.trim() || 'Jugador 1';
      const code = generateRoomCode();
      game.mode = 'ONLINE';
      game.roomCode = code;
      game.myRole = 'p1';
      game.roomData = null;
      game.roundLimit = roundLimit;
      resetLocalBoardState();

      try {
        await setDoc(getRoomRef(code), {
          code,
          status: 'WAITING', // WAITING | SELECTING | PLAYING | ROUND_OVER | SERIES_OVER
          category: activeCategoryId,
          roundLimit: game.roundLimit,
          roundNumber: 1,
          p1RoundWins: 0,
          p2RoundWins: 0,
          p1MissedGuess: false,
          p2MissedGuess: false,
          roundNotice: '',
          p1Uid: currentUser.uid,
          p1Name: game.nickname,
          p1Secret: null,
          p1ActiveCount: CHARACTER_COUNT,
          p2Uid: null,
          p2Name: null,
          p2Secret: null,
          p2ActiveCount: CHARACTER_COUNT,
          turn: 'p1',
          turnNumber: 1,
          pendingQuestion: null, // { id, text, trait, byRole, byName, answer: null | true | false }
          history: [],
          winnerRole: null,
          winReason: ''
        });

        dom.waitingRoomCode.textContent = code;
        dom.waitingRoundInfo.textContent = `Categoría: ${CATEGORY_SETS[activeCategoryId].label}. Se jugarán ${game.roundLimit} rondas.`;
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
        if (!setActiveCategory(data.category || 'marvel')) return;

        game.mode = 'ONLINE';
        game.roomCode = code;
        game.myRole = 'p2';
        game.roomData = null;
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
          if (data.category && data.category !== activeCategoryId && !setActiveCategory(data.category)) return;
          const previousRoomData = game.roomData;
          game.roomData = data;
          syncOnlineUI(data, previousRoomData);
        },
        (err) => {
          console.error('Error onSnapshot:', err);
          showToast('Se perdió la conexión con la sala.');
        }
      );
    }

    function syncOnlineUI(data, previousRoomData) {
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
      dom.opponentActiveCount.textContent = data[oppRole + 'ActiveCount'] ?? CHARACTER_COUNT;
      dom.turnCounter.textContent = `Turno ${data.turnNumber || 1}`;
      dom.customQuestionBox.classList.remove('hidden');
      renderRoundStatus(
        data.roundNumber || 1,
        data.roundLimit || 3,
        data[game.myRole + 'RoundWins'] || 0,
        data[oppRole + 'RoundWins'] || 0,
        oppName
      );

      // Renderizar mi carta secreta
      const mySecretChar = CHARACTERS.find(c => c.id === mySecretId) || null;
      renderMySecretCard(mySecretChar);
      renderHistory(data.history || []);

      if (data.status === 'SELECTING' && !mySecretId &&
          (previousRoomData?.status !== 'SELECTING' ||
            previousRoomData.roundNumber !== data.roundNumber)) {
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
          dom.statusText.textContent = data.roundNotice || 'Elige tu personaje secreto en el tablero.';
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

      if (data.status === 'ROUND_OVER' || data.status === 'SERIES_OVER' || data.status === 'GAME_OVER') {
        const seriesOver = data.status !== 'ROUND_OVER';
        const iWon = seriesOver
          ? data.winnerRole === game.myRole
          : data.roundWinnerRole === game.myRole;
        dom.btnRematch.textContent = seriesOver ? 'NUEVA SERIE' : 'SIGUIENTE RONDA';
        const message = seriesOver
          ? data.winReason
          : `${data.winReason} Pulsa “Siguiente ronda” para continuar.`;
        const oppSecretChar = CHARACTERS.find(c => c.id === oppSecretId);
        showEndgameModal(iWon, message, mySecretChar, oppSecretChar);
      }
    }

    /*************************************************************************
     * 8. MODO 1 JUGADOR VS CPU
     *************************************************************************/
    function startCpuSeries() {
      if (!setActiveCategory(activeCategoryId)) return;
      const roundLimit = getSelectedRoundLimit();
      if (roundLimit === null) return;
      game.roundLimit = roundLimit;
      game.roundNumber = 1;
      game.playerRoundWins = 0;
      game.opponentRoundWins = 0;
      startCpuRound();
    }

    function startCpuRound(roundNotice = '') {
      game.mode = 'CPU';
      game.nickname = dom.inputNickname.value.trim() || 'Tú';
      game.myRole = 'p1';
      resetLocalBoardState();
      game.cpuPhase = 'SELECT';
      game.mySecret = null;
      game.cpuSecret = null;
      game.cpuCandidates = CHARACTERS.map(c => c.id);
      game.turnNumber = 0;
      game.playerMissedGuess = false;
      game.opponentMissedGuess = false;

      dom.headerModeLabel.textContent = '1 Jugador vs CPU (IA)';
      dom.opponentCountLabel.textContent = 'CPU:';
      dom.opponentActiveCount.textContent = CHARACTER_COUNT;
      renderRoundStatus(game.roundNumber, game.roundLimit, game.playerRoundWins, game.opponentRoundWins, 'CPU');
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
      dom.setupDesc.textContent = activeCategoryId === 'gods'
        ? `Elige uno de los ${CHARACTER_COUNT} dioses y deidades de distintas culturas. La CPU elegirá el suyo en secreto.`
        : `Haz clic en uno de los ${CHARACTER_COUNT} personajes de Marvel. La CPU elegirá el suyo en secreto.`;
      dom.statusText.textContent = roundNotice || 'Elige tu personaje secreto en el tablero (o pulsa "Al azar").';
      dom.btnRematch.textContent = 'SIGUIENTE RONDA';

      renderMySecretCard(null);
      renderHistory([]);
      showScreen('GAME');
      renderBoard();
    }

    function finishCpuRound(playerWon, reason) {
      if (playerWon) {
        game.playerRoundWins++;
      } else {
        game.opponentRoundWins++;
      }

      const seriesOver = game.roundNumber >= game.roundLimit;
      const seriesWon = game.playerRoundWins > game.opponentRoundWins;
      game.cpuPhase = seriesOver ? 'SERIES_OVER' : 'ROUND_OVER';
      dom.btnRematch.textContent = seriesOver ? 'NUEVA SERIE' : 'SIGUIENTE RONDA';
      renderRoundStatus(game.roundNumber, game.roundLimit, game.playerRoundWins, game.opponentRoundWins, 'CPU');

      const message = seriesOver
        ? `${seriesWon ? '¡Ganaste la serie!' : 'La CPU ganó la serie.'} ${reason} Marcador final: Tú ${game.playerRoundWins} - ${game.opponentRoundWins} CPU.`
        : `${reason} Ronda ${game.roundNumber} de ${game.roundLimit}. Marcador: Tú ${game.playerRoundWins} - ${game.opponentRoundWins} CPU.`;
      showEndgameModal(seriesOver ? seriesWon : playerWon, message, game.mySecret, game.cpuSecret);
    }

    function restartCpuRound() {
      showToast('Ambos fallaron al adivinar. La ronda se reinicia sin sumar puntos.');
      startCpuRound('Ambos fallaron al adivinar; elige un nuevo personaje para repetir esta ronda.');
    }

    function handleCpuFailedGuess(guessedChar) {
      game.opponentMissedGuess = true;
      game.cpuHistory.push({ by: 'CPU', text: `Intentó adivinar: ¿Eras ${guessedChar.name}?`, answer: false });
      renderHistory(game.cpuHistory);

      if (game.playerMissedGuess) {
        restartCpuRound();
        return;
      }

      showToast(`La CPU falló con ${guessedChar.name}. La ronda continúa.`);
      cpuStartMyTurn();
    }

    function cpuStartMyTurn() {
      game.cpuPhase = 'MY_TURN';
      game.guessMode = false;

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
          if (cpuWon) {
            finishCpuRound(false, `La CPU dedujo que tu personaje era ${guessChar.name}.`);
          } else {
            handleCpuFailedGuess(guessChar);
          }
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
        game.cpuHistory.push({ by: 'Tú', text, answer: ans });
        renderHistory(game.cpuHistory);

        dom.askControls.classList.add('hidden');
        dom.receivedAnswerBox.classList.remove('hidden');
        dom.ansQuestionText.textContent = text;
        dom.ansBadge.textContent = ans ? '¡SÍ!' : '¡NO!';
        dom.receivedAnswerBox.className = `p-3 rounded-xl border-2 border-black text-center space-y-2 ${
          ans ? 'bg-emerald-900/60 text-emerald-300' : 'bg-red-900/60 text-red-300'
        }`;
        dom.statusText.textContent = `La CPU respondió: ${ans ? '¡SÍ!' : '¡NO!'}. Descarta tarjetas y pulsa "Terminar Turno".`;
      } else if (game.mode === 'ONLINE' && currentUser) {
        SoundFX.flip();
        const pq = {
          id: Date.now().toString(),
          text: text.trim(),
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

    async function finishOnlineRound(winnerRole, guessedName) {
      const data = game.roomData;
      const p1RoundWins = (data.p1RoundWins || 0) + (winnerRole === 'p1' ? 1 : 0);
      const p2RoundWins = (data.p2RoundWins || 0) + (winnerRole === 'p2' ? 1 : 0);
      const roundLimit = data.roundLimit || 3;
      const roundNumber = data.roundNumber || 1;
      const seriesOver = roundNumber >= roundLimit;
      const seriesWinnerRole = p1RoundWins > p2RoundWins ? 'p1' : 'p2';
      const roundWinnerName = data[winnerRole + 'Name'] || game.nickname;
      const seriesWinnerName = data[seriesWinnerRole + 'Name'] || (seriesWinnerRole === 'p1' ? 'Jugador 1' : 'Jugador 2');
      const score = `Marcador: ${data.p1Name || 'Jugador 1'} ${p1RoundWins} - ${p2RoundWins} ${data.p2Name || 'Jugador 2'}.`;
      const winReason = seriesOver
        ? `¡${seriesWinnerName} ganó la serie! ${roundWinnerName} ganó la última ronda al adivinar ${guessedName}. ${score}`
        : `${roundWinnerName} ganó la ronda ${roundNumber} al adivinar ${guessedName}. ${score}`;

      await updateDoc(getRoomRef(game.roomCode), {
        status: seriesOver ? 'SERIES_OVER' : 'ROUND_OVER',
        p1RoundWins,
        p2RoundWins,
        roundWinnerRole: winnerRole,
        winnerRole: seriesOver ? seriesWinnerRole : null,
        winReason
      });
    }

    async function restartOnlineRound() {
      showToast('Ambos fallaron al adivinar. La ronda se reinicia sin sumar puntos.');
      await updateDoc(getRoomRef(game.roomCode), {
        status: 'SELECTING',
        p1Secret: null,
        p2Secret: null,
        p1ActiveCount: CHARACTER_COUNT,
        p2ActiveCount: CHARACTER_COUNT,
        turn: 'p1',
        turnNumber: 1,
        pendingQuestion: null,
        history: [],
        p1MissedGuess: false,
        p2MissedGuess: false,
        winnerRole: null,
        roundWinnerRole: null,
        winReason: '',
        roundNotice: 'Ambos fallaron al adivinar; elige un nuevo personaje para repetir esta ronda.'
      });
    }

    async function confirmGuess() {
      dom.guessModal.classList.add('hidden');
      const guessed = game.pendingGuessChar;
      if (!guessed) return;
      game.guessMode = false;

      if (game.mode === 'CPU') {
        if (guessed.id === game.cpuSecret.id) {
          finishCpuRound(true, `¡Adivinaste el personaje secreto de la CPU: ${game.cpuSecret.name}!`);
        } else {
          SoundFX.no();
          game.myFlipped.add(guessed.id);
          game.cpuHistory.push({ by: 'Tú', text: `¿Es ${guessed.name}?`, answer: false });
          renderHistory(game.cpuHistory);
          renderBoard();
          game.playerMissedGuess = true;
          if (game.opponentMissedGuess) {
            restartCpuRound();
            return;
          }
          showToast(`¡Fallaste! No era ${guessed.name}. Se descarta y pasa el turno.`);
          cpuStartOpponentTurn();
        }
      } else if (game.mode === 'ONLINE' && currentUser && game.roomData) {
        const oppRole = game.myRole === 'p1' ? 'p2' : 'p1';
        const oppSecretId = game.roomData[oppRole + 'Secret'];

        if (guessed.id === oppSecretId) {
          await finishOnlineRound(game.myRole, guessed.name);
        } else {
          SoundFX.no();
          game.myFlipped.add(guessed.id);
          const countKey = game.myRole === 'p1' ? 'p1ActiveCount' : 'p2ActiveCount';
          const missKey = game.myRole + 'MissedGuess';
          const newHistory = [
            ...(game.roomData.history || []),
            { by: game.nickname, text: `Intentó adivinar: ¿Es ${guessed.name}?`, answer: false }
          ];
          if (game.roomData[oppRole + 'MissedGuess']) {
            await restartOnlineRound();
            return;
          }
          showToast(`¡No era ${guessed.name}! Se descarta la tarjeta y pasa el turno.`);
          await updateDoc(getRoomRef(game.roomCode), {
            [countKey]: CHARACTERS.length - game.myFlipped.size,
            [missKey]: true,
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
        if (game.cpuPhase === 'ROUND_OVER') {
          game.roundNumber++;
          startCpuRound();
        } else if (game.cpuPhase === 'SERIES_OVER') {
          startCpuSeries();
        }
      } else if (game.mode === 'ONLINE' && currentUser && game.roomCode) {
        const data = game.roomData;
        if (!data || (data.status !== 'ROUND_OVER' && data.status !== 'SERIES_OVER' && data.status !== 'GAME_OVER')) return;
        const newSeries = data.status === 'SERIES_OVER' || data.status === 'GAME_OVER';
        resetLocalBoardState();
        await updateDoc(getRoomRef(game.roomCode), {
          status: 'SELECTING',
          roundNumber: newSeries ? 1 : (data.roundNumber || 1) + 1,
          p1RoundWins: newSeries ? 0 : (data.p1RoundWins || 0),
          p2RoundWins: newSeries ? 0 : (data.p2RoundWins || 0),
          p1MissedGuess: false,
          p2MissedGuess: false,
          roundNotice: '',
          p1Secret: null,
          p2Secret: null,
          p1ActiveCount: CHARACTER_COUNT,
          p2ActiveCount: CHARACTER_COUNT,
          turn: 'p1',
          turnNumber: 1,
          pendingQuestion: null,
          history: [],
          winnerRole: null,
          roundWinnerRole: null,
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
    dom.btnPlayCpu.addEventListener('click', startCpuSeries);
    dom.categoryMarvel.addEventListener('click', () => setActiveCategory('marvel'));
    dom.categoryGods.addEventListener('click', () => setActiveCategory('gods'));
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
