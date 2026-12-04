/** Backend base URL (Cloudflare Worker). Empty until the backend is deployed. */
export const API_BASE: string = (import.meta.env.VITE_API_BASE ?? "").replace(/\/+$/, "");
