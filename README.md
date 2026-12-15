# ¿Quién es Quién? - Juego de personajes

Juego web de adivinanzas con partidas contra la CPU o multijugador online. Las temáticas se registran como módulos independientes para que el selector y el motor compartido puedan reutilizarlos.

## Estructura del proyecto

```text
.
├── index.html                 # Estructura de la aplicación
├── README.md                  # Configuración y guía de desarrollo
├── config/
│   └── firebase-config.js     # Configuración web de Firebase
└── src/
    ├── main.js                # Interfaz, reglas de juego y conexión Firebase
    ├── styles.css             # Estilos compartidos y variantes visuales
    └── themes/
        ├── index.js           # Registro de temáticas disponibles
        ├── marvel.js          # Personajes, preguntas y presentación Marvel
        └── disney.js          # Personajes, preguntas y presentación Disney/Pixar
```

## Requisitos y ejecución

- Navegador moderno con soporte para módulos ES.
- Python 3 (o cualquier servidor estático local).
- Firebase configurado para habilitar las partidas online. El modo contra la CPU no requiere Firebase.

Desde la carpeta del proyecto, inicia un servidor estático:

```bash
python -m http.server 8000
```

Abre `http://localhost:8000`. Los módulos ES deben servirse por HTTP; no abras `index.html` directamente como archivo.

## Configuración de Firebase

Edita `config/firebase-config.js` con la configuración web de tu proyecto Firebase. La aplicación necesita `apiKey`, `authDomain`, `projectId` y `appId`. Habilita el proveedor de autenticación anónima y configura Cloud Firestore para las salas multijugador.

La configuración web se entrega al navegador y no debe contener claves de cuentas de servicio ni otros secretos de servidor. Configura las reglas de Firestore y las restricciones de la clave según tu proyecto.

## Añadir una temática

1. Crea `src/themes/<id>.js` y exporta por defecto un objeto de temática. Ejemplo:

   ```js
   const characters = [
     {
       id: "personaje-1",
       name: "Personaje 1",
       color: "#2563eb",
       traits: ["humano"],
     },
   ];

   const questions = [
     { id: "q_humano", trait: "humano", text: "¿Es humano?" },
   ];

   export default {
     id: "mitologia",
     label: "Mitología",
     subtitle: "Dioses y leyendas",
     logo: "MITOLOGÍA",
     summary: (count) => `${count} personajes de mitología`,
     setupDescription: (count) =>
       `Elige uno de los ${count} personajes de mitología. La CPU elegirá el suyo en secreto.`,
     questionsHeading: "Preguntas de mitología:",
     boardLabel: "MITOLOGÍA",
     fallbackLabel: "",
     cardClass: "",
     characters,
     questions,
   };
   ```

2. Importa el módulo nuevo en `src/themes/index.js` y añádelo al arreglo `THEMES`. El selector se genera automáticamente a partir de ese registro.
3. Usa IDs de personaje y pregunta únicos dentro de la temática. Cada pregunta debe referirse a un `trait` que esté presente en los datos de personajes.
4. Si necesitas que las preguntas personalizadas de CPU reconozcan sinónimos propios de la temática, añade esos alias en `QUESTION_TRAIT_ALIASES` de `src/main.js`.
5. Si quieres retratos remotos o un diseño especial, implementa el cargador o los estilos correspondientes. Sin un cargador específico, el juego usa el retrato SVG de respaldo.

Las temáticas existentes incluyen metadatos de imagen para sus cargadores actuales. Una temática nueva no necesita esos campos si usa el respaldo.
