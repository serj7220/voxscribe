/** Build-time settings (`VITE_*` variables are inlined into the bundle — never secrets). */
interface ImportMetaEnv {
  /** The public repository; empty → no GitHub link (the repo is private until M9). */
  readonly VITE_REPO_URL?: string;
}
