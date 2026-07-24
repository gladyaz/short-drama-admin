/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * Base URL of the short-drama NestJS backend API this dashboard is a pure
   * client of. Injected at build time from `.env` (see `.env.example`). May be
   * undefined if unset, so consumers must provide a fallback.
   */
  readonly VITE_API_BASE_URL: string | undefined;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
