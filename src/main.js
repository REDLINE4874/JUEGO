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
 * 4. CATEGORÍAS DE PERSONAJES (MARVEL Y DISNEY), RETRATOS Y SVG RESPALDO
 *************************************************************************/
const MARVEL_CHARACTERS = [
  {
    id: "spiderman",
    name: "Spider-Man",
    apiMatch: ["spider-man"],
    color: "#E62429",
    traits: ["mascara", "vengador", "superfuerza"],
  },
  {
    id: "ironman",
    name: "Iron Man",
    apiMatch: ["iron man"],
    color: "#b91c1c",
    traits: ["mascara", "armadura", "vuela", "vengador", "tecnologia"],
  },
  {
    id: "captainamerica",
    name: "Captain America",
    apiMatch: ["captain america"],
    color: "#1d4ed8",
    traits: ["mascara", "vengador", "armas", "superfuerza", "tecnologia"],
  },
  {
    id: "thor",
    name: "Thor",
    apiMatch: ["thor"],
    color: "#0284c7",
    traits: [
      "capa",
      "cabello",
      "vuela",
      "vengador",
      "armas",
      "barba",
      "superfuerza",
      "cosmico",
    ],
  },
  {
    id: "hulk",
    name: "Hulk",
    apiMatch: ["hulk"],
    color: "#16a34a",
    traits: ["cabello", "vengador", "piel_color", "superfuerza"],
  },
  {
    id: "blackwidow",
    name: "Black Widow",
    apiMatch: ["black widow"],
    color: "#991b1b",
    traits: ["mujer", "cabello", "vengador", "armas"],
  },
  {
    id: "doctorstrange",
    name: "Doctor Strange",
    apiMatch: ["doctor strange"],
    color: "#4338ca",
    traits: ["capa", "cabello", "vuela", "magia", "vengador", "barba"],
  },
  {
    id: "blackpanther",
    name: "Black Panther",
    apiMatch: ["black panther"],
    color: "#312e81",
    traits: ["mascara", "armadura", "vengador", "armas", "tecnologia"],
  },
  {
    id: "scarletwitch",
    name: "Scarlet Witch",
    apiMatch: ["scarlet witch"],
    color: "#be123c",
    traits: ["mujer", "cabello", "vuela", "magia", "vengador"],
  },
  {
    id: "captainmarvel",
    name: "Captain Marvel",
    apiId: 157,
    apiMatch: ["captain marvel"],
    color: "#1e40af",
    traits: ["mujer", "cabello", "vuela", "magia", "vengador", "cosmico"],
  },
  {
    id: "wolverine",
    name: "Wolverine",
    apiMatch: ["wolverine"],
    color: "#ca8a04",
    traits: ["cabello", "armas", "barba", "mutante", "sanacion", "superfuerza"],
  },
  {
    id: "deadpool",
    name: "Deadpool",
    apiMatch: ["deadpool"],
    color: "#dc2626",
    traits: ["mascara", "villano", "armas", "sanacion"],
  },
  {
    id: "storm",
    name: "Storm",
    apiMatch: ["storm"],
    color: "#475569",
    traits: ["mujer", "capa", "cabello", "vuela", "magia", "mutante", "xmen"],
  },
  {
    id: "magneto",
    name: "Magneto",
    apiMatch: ["magneto"],
    color: "#7e22ce",
    traits: ["mascara", "capa", "villano", "vuela", "magia", "mutante", "xmen"],
  },
  {
    id: "loki",
    name: "Loki",
    apiMatch: ["loki"],
    color: "#15803d",
    traits: ["mascara", "capa", "villano", "cabello", "magia"],
  },
  {
    id: "thanos",
    name: "Thanos",
    apiMatch: ["thanos"],
    color: "#6b21a8",
    traits: [
      "villano",
      "armadura",
      "magia",
      "piel_color",
      "superfuerza",
      "cosmico",
    ],
  },
  {
    id: "groot",
    name: "Groot",
    apiMatch: ["groot"],
    color: "#78350f",
    traits: ["piel_color", "superfuerza", "cosmico"],
  },
  {
    id: "rocketraccoon",
    name: "Rocket Raccoon",
    apiMatch: ["rocket raccoon"],
    color: "#c2410c",
    traits: ["piel_color", "armas", "tecnologia", "cosmico"],
  },
  {
    id: "gamora",
    name: "Gamora",
    apiMatch: ["gamora"],
    color: "#15803d",
    traits: [
      "mujer",
      "cabello",
      "piel_color",
      "armas",
      "cosmico",
      "superfuerza",
    ],
  },
  {
    id: "venom",
    name: "Venom",
    apiMatch: ["venom"],
    color: "#111827",
    traits: ["mascara", "villano", "piel_color", "superfuerza", "sanacion"],
  },
  {
    id: "daredevil",
    name: "Daredevil",
    apiMatch: ["daredevil"],
    color: "#991b1b",
    traits: ["mascara", "armas", "superfuerza"],
  },
  {
    id: "vision",
    name: "Vision",
    apiMatch: ["vision"],
    color: "#0f766e",
    traits: ["capa", "vuela", "vengador", "piel_color", "armadura"],
  },
  {
    id: "hawkeye",
    name: "Hawkeye",
    apiMatch: ["hawkeye"],
    color: "#581c87",
    traits: ["cabello", "vengador", "armas"],
  },
  {
    id: "antman",
    name: "Ant-Man",
    apiMatch: ["ant-man"],
    color: "#b91c1c",
    traits: ["mascara", "armadura", "vengador", "tecnologia"],
  },
  {
    id: "jeangrey",
    name: "Jean Grey",
    apiMatch: ["jean grey"],
    color: "#ea580c",
    traits: ["mujer", "cabello", "mutante", "xmen", "telepatia", "vuela"],
  },
  {
    id: "cyclops",
    name: "Cyclops",
    apiMatch: ["cyclops"],
    color: "#dc2626",
    traits: ["mascara", "mutante", "xmen", "armas"],
  },
  {
    id: "beast",
    name: "Beast",
    apiMatch: ["beast"],
    color: "#2563eb",
    traits: ["cabello", "mutante", "xmen", "superfuerza"],
  },
  {
    id: "nightcrawler",
    name: "Nightcrawler",
    apiMatch: ["nightcrawler"],
    color: "#7c3aed",
    traits: ["mutante", "xmen", "piel_color"],
  },
  {
    id: "rogue",
    name: "Rogue",
    apiMatch: ["rogue"],
    color: "#16a34a",
    traits: ["mujer", "cabello", "mutante", "xmen", "vuela", "superfuerza"],
  },
  {
    id: "colossus",
    name: "Colossus",
    apiMatch: ["colossus"],
    color: "#64748b",
    traits: ["mutante", "xmen", "armadura", "superfuerza"],
  },
  {
    id: "iceman",
    name: "Iceman",
    apiMatch: ["iceman"],
    color: "#38bdf8",
    traits: ["mutante", "xmen", "hielo"],
  },
  {
    id: "professorx",
    name: "Professor X",
    apiMatch: ["professor x"],
    color: "#f59e0b",
    traits: ["mutante", "xmen", "telepatia"],
  },
  {
    id: "invisiblewoman",
    name: "Invisible Woman",
    apiMatch: ["invisible woman"],
    color: "#0ea5e9",
    traits: ["mujer", "cuatro_fantasticos", "invisible"],
  },
  {
    id: "humantorch",
    name: "Human Torch",
    apiMatch: ["human torch"],
    color: "#f97316",
    traits: ["cuatro_fantasticos", "vuela", "fuego"],
  },
  {
    id: "thing",
    name: "The Thing",
    apiMatch: ["thing"],
    color: "#b45309",
    traits: ["cuatro_fantasticos", "superfuerza", "piel_color"],
  },
  {
    id: "misterfantastic",
    name: "Mister Fantastic",
    apiMatch: ["mister fantastic"],
    color: "#2563eb",
    traits: ["cuatro_fantasticos", "tecnologia"],
  },
  {
    id: "lukecage",
    name: "Luke Cage",
    apiMatch: ["luke cage"],
    color: "#ca8a04",
    traits: ["cabello", "superfuerza"],
  },
  {
    id: "jessicajones",
    name: "Jessica Jones",
    apiMatch: ["jessica jones"],
    color: "#7e22ce",
    traits: ["mujer", "cabello", "superfuerza"],
  },
  {
    id: "punisher",
    name: "Punisher",
    apiMatch: ["punisher"],
    color: "#475569",
    traits: ["cabello", "villano", "armas"],
  },
  {
    id: "moonknight",
    name: "Moon Knight",
    apiMatch: ["moon knight"],
    color: "#94a3b8",
    traits: ["mascara", "villano", "armas"],
  },
  {
    id: "blade",
    name: "Blade",
    apiMatch: ["blade"],
    color: "#1f2937",
    traits: ["cabello", "villano", "armas", "sanacion"],
  },
  {
    id: "shehulk",
    name: "She-Hulk",
    apiMatch: ["she-hulk"],
    color: "#16a34a",
    traits: ["mujer", "cabello", "superfuerza"],
  },
  {
    id: "falcon",
    name: "Falcon",
    apiMatch: ["falcon"],
    color: "#b91c1c",
    traits: ["mascara", "vengador", "vuela", "tecnologia"],
  },
  {
    id: "wintersoldier",
    name: "Winter Soldier",
    apiMatch: ["winter soldier"],
    color: "#475569",
    traits: ["cabello", "vengador", "armas", "tecnologia"],
  },
  {
    id: "warmachine",
    name: "War Machine",
    apiMatch: ["war machine"],
    color: "#64748b",
    traits: ["mascara", "armadura", "vengador", "vuela", "tecnologia"],
  },
  {
    id: "ultron",
    name: "Ultron",
    apiMatch: ["ultron"],
    color: "#dc2626",
    traits: ["villano", "armadura", "vuela", "tecnologia", "superfuerza"],
  },
  {
    id: "greengoblin",
    name: "Green Goblin",
    apiMatch: ["green goblin"],
    color: "#16a34a",
    traits: ["mascara", "villano", "vuela", "tecnologia"],
  },
  {
    id: "doctoroctopus",
    name: "Doctor Octopus",
    apiMatch: ["doctor octopus"],
    color: "#ea580c",
    traits: ["cabello", "villano", "tecnologia", "superfuerza"],
  },
];

const MARVEL_QUESTIONS = [
  { id: "q_mascara", trait: "mascara", text: "¿Usa máscara o casco?" },
  { id: "q_capa", trait: "capa", text: "¿Tiene capa?" },
  { id: "q_mujer", trait: "mujer", text: "¿Es mujer?" },
  { id: "q_villano", trait: "villano", text: "¿Es villano o antihéroe?" },
  { id: "q_vuela", trait: "vuela", text: "¿Puede volar?" },
  { id: "q_cabello", trait: "cabello", text: "¿Tiene cabello visible?" },
  {
    id: "q_armadura",
    trait: "armadura",
    text: "¿Usa armadura o traje metálico?",
  },
  { id: "q_magia", trait: "magia", text: "¿Tiene poderes mágicos o cósmicos?" },
  { id: "q_vengador", trait: "vengador", text: "¿Pertenece a los Vengadores?" },
  {
    id: "q_piel",
    trait: "piel_color",
    text: "¿Es de piel no humana o colorida?",
  },
  { id: "q_armas", trait: "armas", text: "¿Usa armas de combate?" },
  { id: "q_barba", trait: "barba", text: "¿Tiene barba o vello facial?" },
  { id: "q_mutante", trait: "mutante", text: "¿Es mutante?" },
  { id: "q_xmen", trait: "xmen", text: "¿Pertenece a los X-Men?" },
  {
    id: "q_fantasticos",
    trait: "cuatro_fantasticos",
    text: "¿Pertenece a los Cuatro Fantásticos?",
  },
  {
    id: "q_tech",
    trait: "tecnologia",
    text: "¿Depende de tecnología o equipo especial?",
  },
  { id: "q_fuerza", trait: "superfuerza", text: "¿Tiene superfuerza?" },
  { id: "q_sanacion", trait: "sanacion", text: "¿Puede sanar rápidamente?" },
  {
    id: "q_telepatia",
    trait: "telepatia",
    text: "¿Tiene poderes telepáticos?",
  },
  { id: "q_invisible", trait: "invisible", text: "¿Puede volverse invisible?" },
  { id: "q_fuego", trait: "fuego", text: "¿Controla o produce fuego?" },
  { id: "q_hielo", trait: "hielo", text: "¿Controla el hielo?" },
  {
    id: "q_cosmico",
    trait: "cosmico",
    text: "¿Tiene origen o poderes cósmicos?",
  },
];

// 48 Personajes icónicos de Disney & Pixar
const DISNEY_CHARACTERS = [
  {
    id: "mickey",
    name: "Mickey Mouse",
    apiMatch: ["Mickey Mouse"],
    filmMatch: ["Fantasia", "Mickey"],
    wikiTitle: "Mickey Mouse",
    color: "#dc2626",
    traits: ["animal", "clasico", "ropa"],
  },
  {
    id: "minnie",
    name: "Minnie Mouse",
    apiMatch: ["Minnie Mouse"],
    filmMatch: ["Mickey"],
    wikiTitle: "Minnie Mouse",
    color: "#ec4899",
    traits: [
      "animal",
      "mujer",
      "clasico",
      "sombrero",
      "ropa",
      "pareja_romantica",
    ],
  },
  {
    id: "donald",
    name: "Pato Donald",
    apiMatch: ["Donald Duck"],
    filmMatch: ["Saludos Amigos", "Three Caballeros", "Fantasia"],
    wikiTitle: "Donald Duck",
    color: "#2563eb",
    traits: ["animal", "clasico", "sombrero", "ropa"],
  },
  {
    id: "goofy",
    name: "Goofy",
    apiMatch: ["Goofy"],
    filmMatch: ["A Goofy Movie", "Saludos Amigos"],
    wikiTitle: "Goofy",
    color: "#ea580c",
    traits: ["animal", "clasico", "sombrero", "ropa", "sidekick"],
  },
  {
    id: "elsa",
    name: "Elsa",
    apiMatch: ["Elsa"],
    filmMatch: ["Frozen"],
    wikiTitle: "Elsa (Frozen)",
    color: "#0284c7",
    traits: [
      "humano",
      "mujer",
      "realeza",
      "magia",
      "canta",
      "cabello",
      "agua",
      "ropa",
    ],
  },
  {
    id: "anna",
    name: "Anna",
    apiMatch: ["Anna"],
    filmMatch: ["Frozen"],
    wikiTitle: "Anna (Frozen)",
    color: "#7c3aed",
    traits: [
      "humano",
      "mujer",
      "realeza",
      "canta",
      "cabello",
      "ropa",
      "pareja_romantica",
    ],
  },
  {
    id: "olaf",
    name: "Olaf",
    apiMatch: ["Olaf"],
    filmMatch: ["Frozen"],
    wikiTitle: "Olaf (Frozen)",
    color: "#38bdf8",
    traits: ["magia", "canta", "agua", "sidekick", "monstruo_fantasia"],
  },
  {
    id: "simba",
    name: "Simba",
    apiMatch: ["Simba"],
    filmMatch: ["The Lion King"],
    wikiTitle: "Simba",
    color: "#d97706",
    traits: ["animal", "realeza", "canta", "cabello", "pareja_romantica"],
  },
  {
    id: "scar",
    name: "Scar",
    apiMatch: ["Scar"],
    filmMatch: ["The Lion King"],
    wikiTitle: "Scar (The Lion King)",
    color: "#7f1d1d",
    traits: ["animal", "villano", "realeza", "canta", "cabello", "barba"],
  },
  {
    id: "timon",
    name: "Timón",
    apiMatch: ["Timon"],
    filmMatch: ["The Lion King"],
    wikiTitle: "Timon (The Lion King)",
    color: "#ca8a04",
    traits: ["animal", "canta", "sidekick"],
  },
  {
    id: "pumbaa",
    name: "Pumba",
    apiMatch: ["Pumbaa"],
    filmMatch: ["The Lion King"],
    wikiTitle: "Pumbaa",
    color: "#9a3412",
    traits: ["animal", "canta", "cabello", "sidekick"],
  },
  {
    id: "woody",
    name: "Woody",
    apiMatch: ["Woody"],
    filmMatch: ["Toy Story"],
    wikiTitle: "Woody (Toy Story)",
    requireExactName: true,
    color: "#b45309",
    traits: [
      "humano",
      "pixar",
      "juguete_robot",
      "sombrero",
      "cabello",
      "ropa",
      "pareja_romantica",
    ],
  },
  {
    id: "buzz",
    name: "Buzz Lightyear",
    apiMatch: ["Buzz Lightyear"],
    filmMatch: ["Toy Story"],
    wikiTitle: "Buzz Lightyear",
    color: "#16a34a",
    traits: [
      "humano",
      "pixar",
      "juguete_robot",
      "vuela",
      "sombrero",
      "ropa",
      "pareja_romantica",
    ],
  },
  {
    id: "jessie",
    name: "Jessie",
    apiMatch: ["Jessie"],
    filmMatch: ["Toy Story"],
    wikiTitle: "Jessie (Toy Story)",
    color: "#dc2626",
    traits: [
      "humano",
      "mujer",
      "pixar",
      "juguete_robot",
      "sombrero",
      "cabello",
      "ropa",
    ],
  },
  {
    id: "stitch",
    name: "Stitch",
    apiMatch: ["Stitch"],
    filmMatch: ["Lilo & Stitch"],
    wikiTitle: "Stitch (Lilo & Stitch)",
    color: "#1d4ed8",
    traits: ["animal", "piel_color", "monstruo_fantasia", "sidekick"],
  },
  {
    id: "lilo",
    name: "Lilo",
    apiMatch: ["Lilo Pelekai", "Lilo"],
    filmMatch: ["Lilo & Stitch"],
    wikiTitle: "Lilo Pelekai",
    color: "#e11d48",
    traits: ["humano", "mujer", "cabello", "agua", "ropa"],
  },
  {
    id: "aladdin",
    name: "Aladdín",
    apiMatch: ["Aladdin"],
    filmMatch: ["Aladdin"],
    wikiTitle: "Aladdin (Disney character)",
    color: "#4f46e5",
    traits: [
      "humano",
      "realeza",
      "canta",
      "sombrero",
      "cabello",
      "ropa",
      "pareja_romantica",
    ],
  },
  {
    id: "jasmine",
    name: "Jasmín",
    apiMatch: ["Princess Jasmine", "Jasmine"],
    filmMatch: ["Aladdin"],
    wikiTitle: "Princess Jasmine",
    color: "#0d9488",
    traits: [
      "humano",
      "mujer",
      "realeza",
      "canta",
      "sombrero",
      "cabello",
      "ropa",
      "pareja_romantica",
    ],
  },
  {
    id: "genie",
    name: "El Genio",
    apiMatch: ["Genie"],
    filmMatch: ["Aladdin"],
    wikiTitle: "Genie (Disney)",
    color: "#0284c7",
    traits: [
      "magia",
      "vuela",
      "canta",
      "cabello",
      "barba",
      "piel_color",
      "monstruo_fantasia",
      "sidekick",
    ],
  },
  {
    id: "jafar",
    name: "Jafar",
    apiMatch: ["Jafar"],
    filmMatch: ["Aladdin"],
    wikiTitle: "Jafar (Disney)",
    color: "#991b1b",
    traits: [
      "humano",
      "villano",
      "magia",
      "sombrero",
      "barba",
      "ropa",
      "armas",
    ],
  },
  {
    id: "ariel",
    name: "Ariel",
    apiMatch: ["Ariel"],
    filmMatch: ["The Little Mermaid"],
    wikiTitle: "Ariel (The Little Mermaid)",
    color: "#059669",
    traits: [
      "mujer",
      "realeza",
      "clasico",
      "canta",
      "cabello",
      "agua",
      "monstruo_fantasia",
      "pareja_romantica",
    ],
  },
  {
    id: "ursula",
    name: "Úrsula",
    apiMatch: ["Ursula"],
    filmMatch: ["The Little Mermaid"],
    wikiTitle: "Ursula (The Little Mermaid)",
    color: "#6b21a8",
    traits: [
      "mujer",
      "villano",
      "clasico",
      "magia",
      "canta",
      "cabello",
      "agua",
      "piel_color",
      "monstruo_fantasia",
    ],
  },
  {
    id: "belle",
    name: "Bella",
    apiMatch: ["Belle"],
    filmMatch: ["Beauty and the Beast"],
    preferFilms: [
      "Beauty and the Beast: The Enchanted Christmas",
      "House of Mouse",
    ],
    excludeFilms: ["2017"],
    wikiTitle: "Belle (Disney character)",
    color: "#eab308",
    traits: [
      "humano",
      "mujer",
      "realeza",
      "canta",
      "cabello",
      "ropa",
      "pareja_romantica",
    ],
  },
  {
    id: "beast",
    name: "Bestia",
    apiMatch: ["Beast"],
    filmMatch: ["Beauty and the Beast"],
    excludeFilms: ["2017"],
    wikiTitle: "Beast (Disney character)",
    color: "#1e3a8a",
    traits: [
      "animal",
      "realeza",
      "magia",
      "cabello",
      "barba",
      "ropa",
      "pareja_romantica",
      "monstruo_fantasia",
    ],
  },
  {
    id: "gaston",
    name: "Gastón",
    apiMatch: ["Gaston"],
    filmMatch: ["Beauty and the Beast"],
    wikiTitle: "Gaston (Beauty and the Beast)",
    color: "#b91c1c",
    traits: ["humano", "villano", "canta", "cabello", "ropa", "armas"],
  },
  {
    id: "cinderella",
    name: "Cenicienta",
    apiMatch: ["Cinderella"],
    filmMatch: ["Cinderella"],
    preferFilms: [
      "Cinderella II",
      "Cinderella III",
      "House of Mouse",
      "Ralph Breaks the Internet",
    ],
    excludeFilms: [
      "2015",
      "into the woods",
      "descendants",
      "once upon a time",
      "sneakerella",
      "lily",
      "ever after",
    ],
    wikiTitle: "Cinderella (Disney character)",
    color: "#3b82f6",
    traits: [
      "humano",
      "mujer",
      "realeza",
      "clasico",
      "magia",
      "canta",
      "cabello",
      "ropa",
      "pareja_romantica",
    ],
  },
  {
    id: "snowwhite",
    name: "Blancanieves",
    apiMatch: ["Snow White"],
    filmMatch: ["Snow White and the Seven Dwarfs"],
    preferFilms: ["House of Mouse", "Ralph Breaks the Internet"],
    wikiTitle: "Snow White (Disney character)",
    color: "#1d4ed8",
    traits: [
      "humano",
      "mujer",
      "realeza",
      "clasico",
      "canta",
      "sombrero",
      "cabello",
      "ropa",
      "pareja_romantica",
    ],
  },
  {
    id: "maleficent",
    name: "Maléfica",
    apiMatch: ["Maleficent"],
    filmMatch: ["Sleeping Beauty"],
    excludeFilms: ["2014", "mistress of evil"],
    wikiTitle: "Maleficent",
    color: "#581c87",
    traits: [
      "mujer",
      "villano",
      "clasico",
      "magia",
      "sombrero",
      "ropa",
      "piel_color",
      "monstruo_fantasia",
    ],
  },
  {
    id: "aurora",
    name: "Aurora",
    apiMatch: ["Aurora", "Princess Aurora"],
    filmMatch: ["Sleeping Beauty"],
    preferFilms: ["House of Mouse", "Ralph Breaks the Internet"],
    wikiTitle: "Aurora (Sleeping Beauty)",
    color: "#db2777",
    traits: [
      "humano",
      "mujer",
      "realeza",
      "clasico",
      "canta",
      "sombrero",
      "cabello",
      "ropa",
      "pareja_romantica",
    ],
  },
  {
    id: "mulan",
    name: "Mulán",
    apiMatch: ["Mulan", "Fa Mulan"],
    filmMatch: ["Mulan"],
    preferFilms: ["Mulan II", "House of Mouse"],
    excludeFilms: ["2020"],
    wikiTitle: "Mulan (Disney character)",
    color: "#be123c",
    traits: [
      "humano",
      "mujer",
      "canta",
      "cabello",
      "ropa",
      "armas",
      "pareja_romantica",
    ],
  },
  {
    id: "mushu",
    name: "Mushu",
    apiMatch: ["Mushu"],
    filmMatch: ["Mulan"],
    wikiTitle: "Mushu",
    color: "#dc2626",
    traits: ["animal", "magia", "piel_color", "monstruo_fantasia", "sidekick"],
  },
  {
    id: "moana",
    name: "Moana",
    apiMatch: ["Moana"],
    filmMatch: ["Moana"],
    wikiTitle: "Moana (character)",
    color: "#0891b2",
    traits: [
      "humano",
      "mujer",
      "realeza",
      "canta",
      "cabello",
      "agua",
      "ropa",
      "armas",
    ],
  },
  {
    id: "maui",
    name: "Maui",
    apiMatch: ["Maui"],
    filmMatch: ["Moana"],
    wikiTitle: "Maui (Moana)",
    color: "#78350f",
    traits: [
      "magia",
      "vuela",
      "canta",
      "cabello",
      "agua",
      "armas",
      "monstruo_fantasia",
    ],
  },
  {
    id: "rapunzel",
    name: "Rapunzel",
    apiMatch: ["Rapunzel"],
    filmMatch: ["Tangled"],
    wikiTitle: "Rapunzel (Tangled)",
    color: "#9333ea",
    traits: [
      "humano",
      "mujer",
      "realeza",
      "magia",
      "canta",
      "cabello",
      "ropa",
      "pareja_romantica",
    ],
  },
  {
    id: "flynn",
    name: "Flynn Rider",
    apiMatch: ["Flynn Rider"],
    filmMatch: ["Tangled"],
    wikiTitle: "Flynn Rider",
    color: "#0f766e",
    traits: [
      "humano",
      "realeza",
      "canta",
      "cabello",
      "barba",
      "ropa",
      "pareja_romantica",
    ],
  },
  {
    id: "hercules",
    name: "Hércules",
    apiMatch: ["Hercules"],
    filmMatch: ["Hercules"],
    wikiTitle: "Hercules (1997 film character)",
    color: "#c2410c",
    traits: [
      "humano",
      "realeza",
      "canta",
      "cabello",
      "ropa",
      "armas",
      "pareja_romantica",
    ],
  },
  {
    id: "hades",
    name: "Hades",
    apiMatch: ["Hades"],
    filmMatch: ["Hercules"],
    wikiTitle: "Hades (Disney)",
    color: "#1e40af",
    traits: [
      "villano",
      "magia",
      "cabello",
      "ropa",
      "piel_color",
      "monstruo_fantasia",
    ],
  },
  {
    id: "tarzan",
    name: "Tarzán",
    apiMatch: ["Tarzan"],
    filmMatch: ["Tarzan"],
    wikiTitle: "Tarzan (1999 film character)",
    color: "#854d0e",
    traits: ["humano", "cabello", "pareja_romantica"],
  },
  {
    id: "peterpan",
    name: "Peter Pan",
    apiMatch: ["Peter Pan"],
    filmMatch: ["Peter Pan"],
    wikiTitle: "Peter Pan (Disney character)",
    color: "#15803d",
    traits: [
      "humano",
      "clasico",
      "vuela",
      "canta",
      "sombrero",
      "cabello",
      "ropa",
      "armas",
    ],
  },
  {
    id: "hook",
    name: "Capitán Garfio",
    apiMatch: ["Captain Hook"],
    filmMatch: ["Peter Pan"],
    wikiTitle: "Captain Hook",
    color: "#991b1b",
    traits: [
      "humano",
      "villano",
      "clasico",
      "sombrero",
      "cabello",
      "barba",
      "agua",
      "ropa",
      "armas",
    ],
  },
  {
    id: "tinkerbell",
    name: "Campanita",
    apiMatch: ["Tinker Bell"],
    filmMatch: ["Peter Pan"],
    wikiTitle: "Tinker Bell (Disney character)",
    color: "#65a30d",
    traits: [
      "mujer",
      "clasico",
      "magia",
      "vuela",
      "cabello",
      "ropa",
      "monstruo_fantasia",
      "sidekick",
    ],
  },
  {
    id: "cruella",
    name: "Cruella de Vil",
    apiMatch: ["Cruella De Vil", "Cruella de Vil"],
    filmMatch: ["One Hundred and One Dalmatians"],
    excludeFilms: ["2021"],
    wikiTitle: "Cruella de Vil",
    color: "#1f2937",
    traits: ["humano", "mujer", "villano", "clasico", "cabello", "ropa"],
  },
  {
    id: "sulley",
    name: "Sulley",
    apiMatch: ["James P. Sullivan", "Sulley", "Sullivan"],
    filmMatch: ["Monsters, Inc.", "Monsters University"],
    wikiTitle: "Monsters, Inc.",
    color: "#0284c7",
    traits: ["animal", "pixar", "cabello", "piel_color", "monstruo_fantasia"],
  },
  {
    id: "mike",
    name: "Mike Wazowski",
    apiMatch: ["Mike Wazowski"],
    filmMatch: ["Monsters, Inc.", "Monsters University"],
    wikiTitle: "Mike Wazowski",
    color: "#16a34a",
    traits: ["pixar", "piel_color", "monstruo_fantasia", "sidekick"],
  },
  {
    id: "mcqueen",
    name: "Rayo McQueen",
    apiMatch: [], // Usa el respaldo de Wikipedia: la imagen de la API está rota.
    filmMatch: ["Cars", "Cars 2", "Cars 3"],
    wikiTitle: "Lightning McQueen",
    color: "#dc2626",
    traits: ["pixar", "juguete_robot", "piel_color", "pareja_romantica"],
  },
  {
    id: "walle",
    name: "WALL-E",
    apiMatch: ["WALL-E"],
    filmMatch: ["WALL-E"],
    wikiTitle: "WALL-E (character)",
    color: "#ca8a04",
    traits: ["pixar", "juguete_robot", "pareja_romantica"],
  },
  {
    id: "mirabel",
    name: "Mirabel",
    apiMatch: ["Mirabel Madrigal"],
    filmMatch: ["Encanto"],
    wikiTitle: "Mirabel Madrigal",
    color: "#0d9488",
    traits: ["humano", "mujer", "canta", "cabello", "ropa", "gafas_antifaz"],
  },
  {
    id: "mrincredible",
    name: "Mr. Increíble",
    apiMatch: ["Mr. Incredible", "Bob Parr"],
    filmMatch: ["The Incredibles"],
    wikiTitle: "Mr. Incredible",
    color: "#b91c1c",
    traits: [
      "humano",
      "pixar",
      "cabello",
      "ropa",
      "gafas_antifaz",
      "pareja_romantica",
    ],
  },
];

const DISNEY_QUESTIONS = [
  { id: "q_d_humano", trait: "humano", text: "¿Es humano?" },
  {
    id: "q_d_animal",
    trait: "animal",
    text: "¿Es un animal o criatura peluda?",
  },
  { id: "q_d_mujer", trait: "mujer", text: "¿Es personaje femenino?" },
  { id: "q_d_villano", trait: "villano", text: "¿Es villano o antagonista?" },
  {
    id: "q_d_realeza",
    trait: "realeza",
    text: "¿Pertenece a la realeza (príncipe, princesa, rey o reina)?",
  },
  {
    id: "q_d_pixar",
    trait: "pixar",
    text: "¿Pertenece a una película de Pixar?",
  },
  {
    id: "q_d_clasico",
    trait: "clasico",
    text: "¿Es de un clásico anterior a 1990?",
  },
  {
    id: "q_d_magia",
    trait: "magia",
    text: "¿Tiene poderes mágicos o es un ser mágico?",
  },
  { id: "q_d_vuela", trait: "vuela", text: "¿Puede volar o flotar?" },
  {
    id: "q_d_canta",
    trait: "canta",
    text: "¿Canta una canción famosa en su película?",
  },
  {
    id: "q_d_sombrero",
    trait: "sombrero",
    text: "¿Usa sombrero, corona, casco o moño en la cabeza?",
  },
  {
    id: "q_d_cabello",
    trait: "cabello",
    text: "¿Tiene cabello o melena visible?",
  },
  { id: "q_d_barba", trait: "barba", text: "¿Tiene barba o bigote?" },
  {
    id: "q_d_agua",
    trait: "agua",
    text: "¿Se relaciona con el mar, el agua o el hielo?",
  },
  {
    id: "q_d_armas",
    trait: "armas",
    text: "¿Usa armas o herramientas de combate?",
  },
  {
    id: "q_d_juguete",
    trait: "juguete_robot",
    text: "¿Es un juguete, robot o vehículo viviente?",
  },
  { id: "q_d_ropa", trait: "ropa", text: "¿Usa ropa o vestuario distintivo?" },
  {
    id: "q_d_sidekick",
    trait: "sidekick",
    text: "¿Es compañero fiel o mascota del protagonista?",
  },
  { id: "q_d_gafas", trait: "gafas_antifaz", text: "¿Usa gafas o antifaz?" },
  {
    id: "q_d_piel",
    trait: "piel_color",
    text: "¿Tiene piel, pelaje o pintura de color fantástico (azul, verde, rojo, morado)?",
  },
  {
    id: "q_d_fantasia",
    trait: "monstruo_fantasia",
    text: "¿Es monstruo, alienígena, hada, genio o ser fantástico?",
  },
  {
    id: "q_d_romance",
    trait: "pareja_romantica",
    text: "¿Tiene una pareja romántica en su historia?",
  },
];

const CATEGORY_SETS = {
  marvel: {
    label: "Marvel",
    logo: "MARVEL",
    characters: MARVEL_CHARACTERS,
    questions: MARVEL_QUESTIONS,
  },
  disney: {
    label: "Disney & Pixar",
    logo: "DISNEY",
    characters: DISNEY_CHARACTERS,
    questions: DISNEY_QUESTIONS,
  },
};
let activeCategoryId = "marvel";
let CHARACTERS = CATEGORY_SETS.marvel.characters;
let QUESTIONS = CATEGORY_SETS.marvel.questions;
let CHARACTER_COUNT = CHARACTERS.length;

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
  const isDisneyCategory = categoryId === "disney";
  const svg = `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 140">
          <rect width="120" height="140" fill="${char.color}"/>
          <circle cx="60" cy="56" r="34" fill="#0D1B2A" stroke="#000" stroke-width="4"/>
          <text x="60" y="66" text-anchor="middle" fill="#F7D117" font-family="sans-serif" font-weight="900" font-size="30">${initials}</text>
          ${isDisneyCategory ? `<text x="60" y="108" text-anchor="middle" fill="#F7D117" font-family="sans-serif" font-weight="900" font-size="14">DISNEY</text>` : ""}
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
  mode: null, // 'CPU' | 'ONLINE'
  nickname: "Héroe",
  roomCode: null,
  myRole: "p1", // 'p1' | 'p2'
  myFlipped: new Set(),
  guessMode: false,
  pendingGuessChar: null,
  // Estado específico de CPU
  cpuSecret: null,
  mySecret: null,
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
};

/*************************************************************************
 * 6. REFERENCIAS AL DOM
 *************************************************************************/
const dom = {
  toast: document.getElementById("toast"),
  lobbyScreen: document.getElementById("lobby-screen"),
  waitingScreen: document.getElementById("waiting-screen"),
  gameScreen: document.getElementById("game-screen"),
  inputNickname: document.getElementById("input-nickname"),
  categoryMarvel: document.getElementById("btn-category-marvel"),
  categoryDisney: document.getElementById("btn-category-disney"),
  lobbyBrandMark: document.getElementById("lobby-brand-mark"),
  lobbyCategorySummary: document.getElementById("lobby-category-summary"),
  gameBrandMark: document.getElementById("game-brand-mark"),
  inputRoomCode: document.getElementById("input-room-code"),
  btnCreateRoom: document.getElementById("btn-create-room"),
  btnJoinRoom: document.getElementById("btn-join-room"),
  btnPlayCpu: document.getElementById("btn-play-cpu"),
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
  playerSecretName: document.getElementById("player-secret-name"),
  playerSecretTags: document.getElementById("player-secret-tags"),
  panelSetup: document.getElementById("panel-setup"),
  setupTitle: document.getElementById("setup-title"),
  setupDesc: document.getElementById("setup-desc"),
  panelMyTurn: document.getElementById("panel-my-turn"),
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
};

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

  activeCategoryId = categoryId;
  CHARACTERS = category.characters;
  QUESTIONS = category.questions;
  CHARACTER_COUNT = CHARACTERS.length;
  document.body.dataset.category = categoryId;
  [
    [dom.categoryMarvel, "marvel"],
    [dom.categoryDisney, "disney"],
  ].forEach(([button, id]) => {
    if (!button) return;
    const selected = id === categoryId;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  if (dom.godImageCredits) dom.godImageCredits.classList.add("hidden");
  dom.lobbyBrandMark.textContent = category.logo;
  dom.gameBrandMark.textContent = category.logo;
  dom.lobbyCategorySummary.textContent =
    categoryId === "disney"
      ? `${CHARACTER_COUNT} personajes de Disney & Pixar • Multijugador Online & Modo CPU`
      : `${CHARACTER_COUNT} personajes de Marvel • Multijugador Online & Modo CPU`;
  dom.questionsTitle.textContent =
    categoryId === "disney"
      ? "Preguntas sobre Disney & Pixar:"
      : "Preguntas de rasgos Marvel:";
  const portraitStatus =
    categoryId === "disney"
      ? disneyPortraitsLoaded
        ? `${disneyPortraitCount}/${DISNEY_CHARACTERS.length} retratos de Disney disponibles`
        : ""
      : marvelPortraitCount
        ? `${marvelPortraitCount}/${MARVEL_CHARACTERS.length} retratos oficiales cargados`
        : "";
  if (portraitStatus) {
    setIconText(dom.apiStatusText, "check_circle", portraitStatus);
  } else {
    dom.apiStatusText.textContent = "";
  }

  if (categoryId === "disney") {
    loadDisneyPortraits();
  }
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
) {
  dom.roundStatus.textContent = `Ronda ${round}/${limit} • Tú ${playerWins} - ${opponentWins} ${opponentName}`;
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

/*************************************************************************
 * 7. RENDERIZADO DEL TABLERO Y PREGUNTAS
 *************************************************************************/
function isSelectingSecret() {
  if (game.mode === "CPU") return game.cpuPhase === "SELECT";
  if (game.mode === "ONLINE" && game.roomData) {
    const mySecretKey = game.myRole === "p1" ? "p1Secret" : "p2Secret";
    return game.roomData.status === "SELECTING" && !game.roomData[mySecretKey];
  }
  return false;
}

function renderBoard() {
  dom.boardGrid.innerHTML = "";
  const selecting = isSelectingSecret();
  const cardBackLabel = activeCategoryId === "disney" ? "DISNEY" : "MARVEL";

  CHARACTERS.forEach((char) => {
    const isFlipped = game.myFlipped.has(char.id);
    const scene = document.createElement("div");
    scene.className = `card-scene aspect-[3/4] cursor-pointer select-none ${activeCategoryId === "disney" ? "disney-card-scene" : ""} ${isFlipped ? "is-flipped" : ""}`;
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
  if (!char) {
    dom.playerSecretSlot.innerHTML =
      '<span class="font-comic text-3xl text-slate-500">?</span>';
    dom.playerSecretName.textContent = "Sin elegir";
    dom.playerSecretTags.innerHTML =
      '<span class="text-[11px] text-slate-400">Elige una tarjeta del tablero</span>';
    return;
  }
  dom.playerSecretSlot.innerHTML = getPortraitHTML(char);
  dom.playerSecretSlot.classList.remove("border-dashed", "border-slate-500");
  dom.playerSecretSlot.classList.add("border-[#F7D117]");
  dom.playerSecretName.textContent = char.name;
  dom.playerSecretTags.innerHTML = char.traits
    .slice(0, 4)
    .map(
      (t) =>
        `<span class="text-[10px] bg-[#0D1B2A] text-slate-200 px-1.5 py-0.5 rounded border border-slate-600">${t.replace("_", " ")}</span>`,
    )
    .join("");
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

async function joinOnlineRoom() {
  if (!currentUser || !db) {
    showToast("El modo online no está disponible. Prueba el modo VS CPU.");
    return;
  }
  const code = dom.inputRoomCode.value.trim().toUpperCase();
  if (code.length < 4) {
    showToast("Ingresa un código de sala válido de 6 caracteres.");
    return;
  }
  game.nickname = dom.inputNickname.value.trim() || "Jugador 2";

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
  dom.customQuestionBox.classList.remove("hidden");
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
    const pq = data.pendingQuestion;

    if (isMyTurn) {
      dom.phaseBadge.textContent = "TU TURNO";
      dom.panelOpponentTurn.classList.add("hidden");
      dom.panelMyTurn.classList.remove("hidden");
      dom.btnGuessMode.classList.remove("hidden");

      if (!pq) {
        dom.waitingAnswerBox.classList.add("hidden");
        dom.receivedAnswerBox.classList.add("hidden");
        dom.askControls.classList.remove("hidden");
        dom.statusText.textContent =
          "¡Es tu turno! Haz una pregunta a tu rival o intenta adivinar su personaje.";
        renderQuestionsList(false);
      } else if (pq.answer === null) {
        dom.askControls.classList.add("hidden");
        dom.receivedAnswerBox.classList.add("hidden");
        dom.waitingAnswerBox.classList.remove("hidden");
        dom.sentQuestionText.textContent = pq.text;
        dom.statusText.textContent = `Esperando que ${oppName} responda tu pregunta...`;
      } else {
        if (game.lastNotifiedEventId !== pq.id + "_ans") {
          game.lastNotifiedEventId = pq.id + "_ans";
          pq.answer ? SoundFX.yes() : SoundFX.no();
        }
        dom.askControls.classList.add("hidden");
        dom.waitingAnswerBox.classList.add("hidden");
        dom.receivedAnswerBox.classList.remove("hidden");
        dom.ansQuestionText.textContent = pq.text;
        dom.ansBadge.textContent = pq.answer ? "¡SÍ!" : "¡NO!";
        dom.receivedAnswerBox.className = `p-3 rounded-xl border-2 border-black text-center space-y-2 ${
          pq.answer
            ? "bg-emerald-900/60 text-emerald-300"
            : "bg-red-900/60 text-red-300"
        }`;
        dom.statusText.textContent = `${oppName} respondió: ${pq.answer ? "¡SÍ!" : "¡NO!"}. Descarta tarjetas y pulsa "Terminar Turno".`;
      }
    } else {
      game.guessMode = false;
      dom.phaseBadge.textContent = `TURNO DE ${oppName.toUpperCase()}`;
      dom.panelMyTurn.classList.add("hidden");
      dom.panelOpponentTurn.classList.remove("hidden");
      dom.btnGuessMode.classList.add("hidden");
      dom.oppTurnTitle.textContent = `TURNO DE ${oppName.toUpperCase()}`;
      dom.cpuErrorMsg.classList.add("hidden");

      if (pq && pq.answer === null) {
        if (game.lastNotifiedEventId !== pq.id + "_q") {
          game.lastNotifiedEventId = pq.id + "_q";
          SoundFX.notify();
        }
        dom.oppThinkingBox.classList.add("hidden");
        dom.oppQuestionBox.classList.remove("hidden");
        dom.oppQuestionText.textContent = pq.text;
        dom.statusText.textContent = `¡${oppName} te hizo una pregunta! Revisa tu personaje y responde SÍ o NO.`;
      } else {
        dom.oppQuestionBox.classList.add("hidden");
        dom.oppThinkingBox.classList.remove("hidden");
        setIconText(
          dom.oppThinkingText,
          "hourglass_top",
          pq && pq.answer !== null
            ? `${oppName} está descartando sus tarjetas...`
            : `${oppName} está pensando qué preguntarte...`,
        );
        dom.statusText.textContent = `Es el turno de ${oppName}.`;
      }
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
  game.nickname = dom.inputNickname.value.trim() || "Tú";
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
  dom.endgameModal.classList.add("hidden");
  dom.panelSetup.classList.remove("hidden");
  dom.panelMyTurn.classList.add("hidden");
  dom.panelOpponentTurn.classList.add("hidden");
  dom.btnRandomPick.classList.remove("hidden");
  dom.btnGuessMode.classList.add("hidden");
  dom.phaseBadge.textContent = "SELECCIÓN";
  dom.setupTitle.textContent = "¡ELIGE TU PERSONAJE SECRETO!";
  dom.setupDesc.textContent =
    activeCategoryId === "disney"
      ? `Haz clic en uno de los ${CHARACTER_COUNT} personajes de Disney y Pixar. La CPU elegirá el suyo en secreto.`
      : `Haz clic en uno de los ${CHARACTER_COUNT} personajes de Marvel. La CPU elegirá el suyo en secreto.`;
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
  dom.waitingAnswerBox.classList.add("hidden");
  dom.receivedAnswerBox.classList.add("hidden");
  dom.askControls.classList.remove("hidden");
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

async function sendQuestion(text, trait = null, qId = null) {
  if (!text.trim()) return;
  if (qId) game.myUsedQuestions.add(qId);

  if (game.mode === "CPU") {
    if (game.cpuPhase !== "MY_TURN") return;
    const ans = game.cpuSecret.traits.includes(trait);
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
  } else if (game.mode === "ONLINE" && currentUser) {
    SoundFX.flip();
    const pq = {
      id: Date.now().toString(),
      text: text.trim(),
      byRole: game.myRole,
      byName: game.nickname,
      answer: null,
    };
    await updateDoc(getRoomRef(game.roomCode), { pendingQuestion: pq });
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
  } else if (
    game.mode === "ONLINE" &&
    currentUser &&
    game.roomData?.pendingQuestion
  ) {
    saysYes ? SoundFX.yes() : SoundFX.no();
    const pq = { ...game.roomData.pendingQuestion, answer: saysYes };
    const newHistory = [
      ...(game.roomData.history || []),
      { by: pq.byName, text: pq.text, answer: saysYes },
    ];
    await updateDoc(getRoomRef(game.roomCode), {
      pendingQuestion: pq,
      history: newHistory,
    });
  }
}

async function endMyTurn() {
  if (game.mode === "CPU") {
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

  if (game.mode === "CPU") {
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
  if (game.mode === "CPU") {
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
  showScreen("LOBBY");
}

/*************************************************************************
 * 11. EVENT LISTENERS
 *************************************************************************/
dom.btnCreateRoom.addEventListener("click", createOnlineRoom);
dom.btnJoinRoom.addEventListener("click", joinOnlineRoom);
dom.btnPlayCpu.addEventListener("click", startCpuSeries);
dom.categoryMarvel.addEventListener("click", () =>
  setActiveCategory("marvel"),
);
if (dom.categoryDisney)
  dom.categoryDisney.addEventListener("click", () =>
    setActiveCategory("disney"),
  );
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
dom.btnAnswerYes.addEventListener("click", () => answerOpponentQuestion(true));
dom.btnAnswerNo.addEventListener("click", () => answerOpponentQuestion(false));

dom.btnSendCustom.addEventListener("click", () => {
  const txt = dom.inputCustomQuestion.value.trim();
  if (!txt) return;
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
  loadMarvelPortraits();
  initFirebase();
});
