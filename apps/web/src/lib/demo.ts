/**
 * Design pages and the demo store are for development. The build a shop uses leaves them out
 * unless it is built with VITE_SHOW_DEMO=true.
 */
export const showDemo: boolean = import.meta.env.DEV || import.meta.env.VITE_SHOW_DEMO === "true";
