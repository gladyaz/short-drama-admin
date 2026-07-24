/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * Base URL of the short-drama NestJS backend API this dashboard is a pure
   * client of. Injected at build time from `.env` (see `.env.example`). May be
   * undefined if unset, so consumers must provide a fallback.
   */
  readonly VITE_API_BASE_URL: string | undefined;
  /**
   * Maximum allowed size (bytes) for a source video file selected in the
   * episode upload form (`src/lib/media/file-validation.ts`, 11C-A6).
   * Optional — falls back to a 2 GiB default when unset, non-numeric, or
   * non-positive.
   */
  readonly VITE_MAX_UPLOAD_BYTES: string | undefined;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
