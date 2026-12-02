const publishedHost = "lumostudy-n8n.vercel.app";
const vpsOrigin = "https://lumostudy-supabase.77.216.163.67.sslip.io";

export function isPublishedWorkspace() {
  return typeof location !== "undefined" && location.hostname === publishedHost;
}

export function fetchLumoApi(path: string, init?: RequestInit) {
  return fetch(isPublishedWorkspace() ? vpsOrigin + path : path, init);
}
