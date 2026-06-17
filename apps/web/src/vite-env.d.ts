/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base da API REST (LB ou instância). Fallback em `api.ts`: `http://localhost:3000`. */
  readonly VITE_API_BASE_URL?: string;
  /** Host do WebSocket — instância direta (`:3000`), fora do LB (§8 / T-FE8). */
  readonly VITE_WS_URL?: string;
  /** Mapbox public access token (pk.*) — restrito por URL. Sem ele o mapa não carrega (F8). */
  readonly VITE_MAPBOX_TOKEN?: string;
}
