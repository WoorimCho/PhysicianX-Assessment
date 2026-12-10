// Side-effect CSS imports. Next writes this declaration into next-env.d.ts,
// but that file is gitignored and only exists after a dev or build run, so
// `npm run typecheck` on a fresh clone failed with TS2882 without it.
declare module '*.css';
