/**
 * Where the API is. Empty means the same address as the page (local development, the Nginx image, a web host that passes
 * /api on). Set VITE_API_ORIGIN at build time when it has its own address, e.g. https://api.godevsflow.com. Both must share
 * one registrable domain: the refresh cookie is SameSite=Strict.
 */
export const API_ORIGIN = (import.meta.env.VITE_API_ORIGIN ?? '').replace(/\/+$/, '');
