declare const __PINMAPR_VERSION__: string | undefined;

/** Injected by the bundler (`--define`); `dev` when running from source. */
export const VERSION: string = typeof __PINMAPR_VERSION__ === 'string' ? __PINMAPR_VERSION__ : 'dev';
