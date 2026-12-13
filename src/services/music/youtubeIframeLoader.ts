"use client";

// ============================================================================
// Official YouTube IFrame Player API Loader & Error Interpreter
// Respects YouTube API Terms of Service: official script, visible player container,
// no audio stream ripping, clean handling of embed/region errors (codes 100/101/150).
// ============================================================================

export interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (volume: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  loadVideoById: (options: { videoId: string; startSeconds?: number; endSeconds?: number }) => void;
  cueVideoById: (options: { videoId: string; startSeconds?: number; endSeconds?: number }) => void;
  destroy: () => void;
}

export interface YTGlobalNamespace {
  Player: new (
    element: HTMLElement | string,
    config: {
      videoId?: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, number | string>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
        onError?: (event: { data: number; target: YTPlayerInstance }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: -1;
    ENDED: 0;
    PLAYING: 1;
    PAUSED: 2;
    BUFFERING: 3;
    CUED: 5;
  };
}

declare global {
  interface Window {
    YT?: YTGlobalNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiLoadPromise: Promise<YTGlobalNamespace> | null = null;

export function loadYouTubeIFrameApi(): Promise<YTGlobalNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("YouTube IFrame API solo está disponible en el navegador."));
  }

  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }

  if (apiLoadPromise) {
    return apiLoadPromise;
  }

  apiLoadPromise = new Promise<YTGlobalNamespace>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      reject(new Error("Tiempo de espera agotado al cargar YouTube IFrame Player API."));
    }, 12000);

    const previousReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      if (previousReady) previousReady();
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        reject(new Error("YouTube IFrame API cargó sin exponer YT.Player."));
      }
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (!existingScript) {
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      tag.async = true;
      tag.onerror = () => {
        window.clearTimeout(timeout);
        apiLoadPromise = null;
        reject(new Error("No se pudo descargar YouTube IFrame API (revisa tu conexión)."));
      };
      document.head.appendChild(tag);
    }
  });

  return apiLoadPromise;
}

export function describeYouTubeErrorCode(code: number): string {
  switch (code) {
    case 2:
      return "Identificador de video de YouTube inválido.";
    case 5:
      return "Error del reproductor HTML5 de YouTube en este navegador.";
    case 100:
      return "El video fue eliminado o es privado en YouTube.";
    case 101:
    case 150:
      return "El propietario del video no permite reproducción embebida fuera de YouTube.";
    default:
      return `Error de reproducción de YouTube (código ${code}).`;
  }
}
