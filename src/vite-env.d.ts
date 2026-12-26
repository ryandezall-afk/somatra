/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_YOUTUBE_EMBED_PROXY_URL?: string;
  readonly VITE_PRIVACY_POLICY_URL?: string;
  readonly VITE_TERMS_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare const __APP_VERSION__: string;
