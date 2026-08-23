/**
 * api.js
 * Thin API client for the FARXZZ AI backend.
 *
 * Token storage:
 *  - "Remember me" checked  -> token kept in localStorage (survives closing the browser)
 *  - "Remember me" unchecked -> token kept in sessionStorage (cleared when the tab/browser closes)
 * The password itself is NEVER stored client-side, only the short-lived JWT.
 */

const FARXZZ = (() => {
  // Change this if the backend runs on a different host/port.
  const API_BASE = window.FARXZZ_API_BASE || "http://localhost:8000";

  const TOKEN_KEY = "farxzz_token";
  const REMEMBER_KEY = "farxzz_remember";
  const USER_KEY = "farxzz_user";

  function saveSession(token, user, rememberMe) {
    clearSession();
    const store = rememberMe ? localStorage : sessionStorage;
    store.setItem(TOKEN_KEY, token);
    store.setItem(USER_KEY, JSON.stringify(user));
    localStorage.setItem(REMEMBER_KEY, rememberMe ? "1" : "0");
  }

  function getToken() {
    return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
  }

  function getUser() {
    const raw = localStorage.getItem(USER_KEY) || sessionStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  }

  function setUser(user) {
    const store = localStorage.getItem(TOKEN_KEY) ? localStorage : sessionStorage;
    store.setItem(USER_KEY, JSON.stringify(user));
  }

  function clearSession() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(REMEMBER_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
  }

  function isLoggedIn() {
    return !!getToken();
  }

  async function request(path, { method = "GET", body, headers = {}, signal } = {}) {
    const token = getToken();
    const finalHeaders = { "Content-Type": "application/json", ...headers };
    if (token) finalHeaders["Authorization"] = `Bearer ${token}`;

    let response;
    try {
      response = await fetch(`${API_BASE}${path}`, {
        method,
        headers: finalHeaders,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal,
      });
    } catch (networkErr) {
      throw new ApiError("Tidak dapat terhubung ke server. Periksa koneksi Anda.", 0);
    }

    if (response.status === 401) {
      clearSession();
      const data = await safeJson(response);
      const message = data?.detail || "Session telah berakhir. Silakan login kembali.";
      if (!path.startsWith("/api/auth/login") && !path.startsWith("/api/auth/register")) {
        window.location.href = "login.html?expired=1";
      }
      throw new ApiError(message, 401);
    }

    if (!response.ok) {
      const data = await safeJson(response);
      const message = data?.detail || "Terjadi masalah pada server.";
      throw new ApiError(message, response.status);
    }

    if (response.status === 204) return null;
    return safeJson(response);
  }

  async function safeJson(response) {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }

  class ApiError extends Error {
    constructor(message, status) {
      super(message);
      this.status = status;
    }
  }

  /**
   * Streams an SSE-style response from a POST endpoint (used for /api/chat and
   * /api/chat/regenerate). Ollama/FastAPI responses are framed as:
   *   event: <name>\n
   *   data: <json>\n\n
   *
   * onEvent(name, data) is called for every event. Returns an AbortController
   * so the caller can implement "Stop generating".
   */
  function streamChat(path, body) {
    const controller = new AbortController();
    const token = getToken();

    const result = { controller };

    result.start = async (onEvent, onDone, onFatalError) => {
      try {
        const response = await fetch(`${API_BASE}${path}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        if (!response.ok) {
          const data = await safeJson(response);
          onFatalError((data && data.detail) || "AI server sedang tidak tersedia. Silakan coba lagi.");
          return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let sepIndex;
          while ((sepIndex = buffer.indexOf("\n\n")) !== -1) {
            const rawEvent = buffer.slice(0, sepIndex);
            buffer = buffer.slice(sepIndex + 2);
            parseAndEmit(rawEvent, onEvent);
          }
        }
        onDone();
      } catch (err) {
        if (err.name === "AbortError") {
          onDone(true);
          return;
        }
        onFatalError("Tidak dapat terhubung ke server. Periksa koneksi Anda.");
      }
    };

    function parseAndEmit(rawEvent, onEvent) {
      let eventName = "message";
      let dataStr = "";
      for (const line of rawEvent.split("\n")) {
        if (line.startsWith("event:")) eventName = line.slice(6).trim();
        else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
      }
      if (!dataStr) return;
      try {
        onEvent(eventName, JSON.parse(dataStr));
      } catch {
        /* ignore malformed chunk */
      }
    }

    return result;
  }

  return {
    API_BASE,
    saveSession,
    getToken,
    getUser,
    setUser,
    clearSession,
    isLoggedIn,
    request,
    streamChat,
    ApiError,
  };
})();
