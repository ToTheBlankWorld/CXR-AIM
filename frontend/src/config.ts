// Client-side configuration to dynamically point to the backend URL.
// Reads from environment variables if defined in .env file,
// otherwise falls back dynamically to the browser's hostname.

const getBackendUrl = (): string => {
  let port = "8000";
  let protocol = "http:";
  if (process.env.NEXT_PUBLIC_BACKEND_URL) {
    try {
      const url = new URL(process.env.NEXT_PUBLIC_BACKEND_URL);
      if (url.port) port = url.port;
      if (url.protocol) protocol = url.protocol;
    } catch (e) {
      // Ignore
    }
  }

  if (typeof window !== "undefined") {
    const hostname = window.location.hostname || "localhost";
    const proto = window.location.protocol === "https:" ? "https:" : protocol;
    return `${proto}//${hostname}:${port}`;
  }

  if (process.env.NEXT_PUBLIC_BACKEND_URL) {
    return process.env.NEXT_PUBLIC_BACKEND_URL;
  }
  
  return `http://127.0.0.1:${port}`;
};

const getWsUrl = (backendUrl: string): string => {
  let port = "8000";
  if (process.env.NEXT_PUBLIC_WS_URL) {
    try {
      const url = new URL(process.env.NEXT_PUBLIC_WS_URL);
      if (url.port) port = url.port;
    } catch (e) {
      // Ignore
    }
  } else if (backendUrl) {
    try {
      const url = new URL(backendUrl);
      if (url.port) port = url.port;
    } catch (e) {
      // Ignore
    }
  }

  if (typeof window !== "undefined") {
    const hostname = window.location.hostname;
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${protocol}//${hostname}:${port}`;
  }

  if (process.env.NEXT_PUBLIC_WS_URL) {
    return process.env.NEXT_PUBLIC_WS_URL;
  }
  
  // Dynamically derive WebSocket URL from Backend URL
  return backendUrl.replace(/^http:/, "ws:").replace(/^https:/, "wss:");
};

export const BACKEND_URL = getBackendUrl();
export const API_V1_URL = `${BACKEND_URL}/api/v1`;
export const WS_URL = getWsUrl(BACKEND_URL);
