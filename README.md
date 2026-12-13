# CronoBeat — Juego Musical de Líneas del Tiempo (estilo Hitster + YouTube Music)

Aplicación web full-stack construida con **Next.js (App Router)**, **React**, **TypeScript**, **Tailwind CSS** y persistencia relacional (**PostgreSQL / Supabase** con fallback automático a **SQLite local**).

## Mecánica principal

- Cada jugador inicia con **un único año aleatorio entre 1960 y 2025** (nunca un rango).
- Cada jugador construye su **propia línea del tiempo independiente**.
- Con cada canción acertada, la línea se ordena automáticamente y sus intervalos se subdividen dinámicamente (`N` años → `N + 1` intervalos).
- Si dos canciones comparten el mismo año de lanzamiento (o coinciden con el año inicial), se agrupan en el mismo año sin romper el orden cronológico ni crear intervalos vacíos.
- **Robo en cascada**: si el jugador activo falla, la misma canción (sin revelar título, artista, portada ni año) pasa al siguiente jugador en turno rotativo hasta que alguien la acierte o todos fallen.
- **Anti-spoilers a nivel de API**: durante el turno activo y los pases de robo, el backend proyecta `ClientMatchView` ocultando el mazo restante y todos los metadatos de la canción actual hasta la fase de revelación.

## Integración con YouTube Music y verificación de años

YouTube Music no ofrece una API pública oficial independiente para reproducción de solo audio. CronoBeat se integra respetando estrictamente las condiciones de uso de YouTube:

1. **Importación de playlists (`src/services/music/youtubeProvider.ts`)**:
   - Acepta enlaces de `music.youtube.com/playlist?list=...` y `youtube.com/playlist?list=...`.
   - Usa la **YouTube Data API v3 oficial** (`playlists.list`, `playlistItems.list`, `videos.list`) cuando existe `YOUTUBE_API_KEY` (en `.env.local` o en la pantalla de Configuración).
   - Sin clave API, usa el feed público oficial Atom/RSS de YouTube (`youtube.com/feeds/videos.xml`) para pruebas rápidas (hasta 15 pistas) junto con las 3 playlists reales verificadas integradas (78 canciones verificadas de 1960 a 2024).
2. **Verificador IA canción por canción (`src/services/music/aiYearVerifier.ts` y `progressiveMatchGatekeeper.ts`)**:
   - Antes de reproducir **cualquier canción** en un turno (al iniciar la partida, al pasar de ronda o al saltar una pista), el guardián IA verifica en tiempo real tanto el **año original de lanzamiento** como la **reproducibilidad real del stream de audio/video**.
   - Cruza **Google Gemini IA** (`GEMINI_API_KEY`, modelo `gemini-2.5-flash` con salida estructurada JSON), **Wikidata Musical Knowledge Graph (`P577`)**, **MusicBrainz Web Service v2**, **Apple iTunes Search API** y **Deezer**, descartando covers, karaoke, directos, acústicos, remixes, recopilatorios y fechas de subida de videoclips.
   - Si una canción no puede verificarse con alta confianza (`>= 80%`) o su audio/video no responde, **se descarta automáticamente sin reproducirse** y el sistema pasa de inmediato a verificar la siguiente pista disponible del mazo.

3. **Reproducción (`src/components/BlindMusicPlayer.tsx`)**:
   - **Audio Sin Spoilers (recomendado)**: reproduce vistas previas oficiales de audio verificadas sin mostrar título, artista ni carátula.
   - **YouTube IFrame Player API oficial (Modo DJ/Host)**: carga `https://www.youtube.com/iframe_api` con contenedor visible conforme a las políticas de YouTube, y si el navegador detecta un fallo de reproducción sin stream alternativo, descarta la pista automáticamente y carga la siguiente verificada por IA.

## Arquitectura modular

```text
src/
├── domain/                 # Reglas puras del juego (independientes de UI, BD y música)
│   ├── types.ts
│   ├── timeline.ts         # Ancla inicial, intervalos N+1, validación, subdivisión
│   ├── gameEngine.ts       # Turnos rotativos, robo en cascada, marcador, victoria
│   ├── clientView.ts       # Proyección anti-spoilers
│   └── multiplayer.ts      # Contrato de transporte (V1 local / V2 salas online)
├── services/music/         # Servicios separados de catálogo, verificación IA y reproductor
│   ├── aiYearVerifier.ts   # Google Gemini IA + Wikidata + MusicBrainz + iTunes + check de stream
│   ├── progressiveMatchGatekeeper.ts # Guardián IA turno por turno (no reproduce pistas no verificadas)
│   ├── titleParser.ts
│   ├── youtubeProvider.ts
│   ├── metadataService.ts
│   ├── playlistImporter.ts
│   └── youtubeIframeLoader.ts
├── db/                     # Persistencia dual PostgreSQL (Supabase) + SQLite local
│   ├── postgresRepository.ts
│   ├── sqliteRepository.ts
│   └── index.ts
├── app/api/                # API Routes REST con validación Zod (/api/matches, /api/playlists, /api/ai/*)
└── components/             # Pantallas y tablero interactivo horizontal
supabase/migrations/
└── 001_initial_schema.sql  # Esquema PostgreSQL / Supabase (incluye columnas de auditoría IA)
```

## Ejecución local y pruebas

```bash
npm install
npm test        # Pruebas unitarias + verificador IA + simulación completa con 4 jugadores
npm run dev     # Servidor de desarrollo en http://localhost:3000
npm run build   # Compilación de producción
```

Variables opcionales en `.env.local` (ver `.env.example`):
- `GEMINI_API_KEY`: clave de Google Gemini API para el juez musicológico IA de años originales.
- `YOUTUBE_API_KEY`: clave oficial de Google Cloud para YouTube Data API v3.
- `DATABASE_URL`: cadena de conexión PostgreSQL / Supabase (si se omite, usa `data/cronobeat.db` automáticamente).
