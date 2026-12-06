// Callers import this directory. Tests import `./testing` or
// `./implementation` directly: this file loads the production adapter, which
// pulls in `@beztack/db`, `@/env` and `file-kinds.ts`. `file-kinds.ts` itself
// imports `@beztack/files`.
export * from "./contract";
export { files } from "./production";
