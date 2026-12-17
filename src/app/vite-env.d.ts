/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_HISTORY_BASE?: string;
  readonly VITE_LIQ_LEVELS_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** The ids of the newest entries of What's new, newest first, apart by spaces: put in by the build (scripts/news-files.mts); not there in Node. */
declare const __NEWS_IDS__: string | undefined;
