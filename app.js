/**
 * app.js
 * Shared app-shell logic used by app.html and settings.html:
 * auth guard, theme application, settings cache, toasts, modal, sidebar/profile menus, logout.
 */

// ---------------------------------------------------------------------------
// Auth guard — runs immediately, before the rest of the page renders.
// ---------------------------------------------------------------------------
(function authGuard() {
  if (!FARXZZ.isLoggedIn()) {
    window.location.href = "login.html";
  }
})();

// ---------------------------------------------------------------------------
// Settings cache (theme, AI defaults, chat preferences) — backed by the user
// object returned from /api/auth/me, refreshed on load and after edits.
// ---------------------------------------------------------------------------
const SettingsState = (() => {
  let current = FARXZZ.getUser() || {};

  function get() {
    return current;
  }

  function set(partial) {
    current = { ...current, ...partial };
    FARXZZ.setUser(current);
    ThemeManager.apply(current.theme);
  }

  async function refresh() {
    try {
      const user = await FARXZZ.request("/api/auth/me");
      current = user;
      FARXZZ.setUser(user);
      ThemeManager.apply(user.theme);
    } catch {
      /* handled by api.js 401 redirect if session is invalid */
    }
    return current;
  }

  return { get, set, refresh };
})();

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------
const ThemeManager = (() => {
  function apply(theme) {
    const resolved = theme === "system"
      ? (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark")
      : theme || "dark";
    document.documentElement.setAttribute("data-theme", resolved === "light" ? "light" : "dark");
  }
  return { apply };
})();

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------
const Toast = (() => {
  let stack;
  function ensureStack() {
    if (!stack) {
      stack = document.createElement("div");
      stack.className = "toast-stack";
      document.body.appendChild(stack);
    }
    return stack;
  }
  function show(message, type = "success") {
    const container = ensureStack();
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 3200);
  }
  return { show };
})();

// ---------------------------------------------------------------------------
// Confirm modal
// ---------------------------------------------------------------------------
const Modal = (() => {
  let backdrop;

  function ensure() {
    if (backdrop) return backdrop;
    backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true">
        <h3 id="modal-title"></h3>
        <p id="modal-message"></p>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" id="modal-cancel">Cancel</button>
          <button type="button" class="btn btn-primary" id="modal-confirm">Confirm</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) close();
    });
    return backdrop;
  }

  function close() {
    if (backdrop) backdrop.classList.remove("show");
  }

  function confirm({ title, message, confirmLabel = "Confirm", danger = false, onConfirm }) {
    const el = ensure();
    el.querySelector("#modal-title").textContent = title;
    el.querySelector("#modal-message").textContent = message;
    const confirmBtn = el.querySelector("#modal-confirm");
    confirmBtn.textContent = confirmLabel;
    confirmBtn.className = "btn " + (danger ? "btn-danger" : "btn-primary");

    const cancelBtn = el.querySelector("#modal-cancel");
    const newConfirm = confirmBtn.cloneNode(true);
    confirmBtn.replaceWith(newConfirm);
    const newCancel = cancelBtn.cloneNode(true);
    cancelBtn.replaceWith(newCancel);

    newConfirm.addEventListener("click", () => { close(); onConfirm && onConfirm(); });
    newCancel.addEventListener("click", close);

    el.classList.add("show");
  }

  return { confirm, close };
})();

// ---------------------------------------------------------------------------
// Sidebar (mobile drawer) + profile footer menu — shared markup pattern
// ---------------------------------------------------------------------------
const SidebarUI = (() => {
  function init() {
    const sidebar = document.getElementById("sidebar");
    const menuToggle = document.getElementById("menu-toggle");
    const backdrop = document.getElementById("sidebar-backdrop");

    if (menuToggle && sidebar && backdrop) {
      menuToggle.addEventListener("click", () => {
        sidebar.classList.add("open");
        backdrop.classList.add("show");
      });
      backdrop.addEventListener("click", closeMobileDrawer);
    }

    const profileTrigger = document.getElementById("profile-trigger");
    const profileMenu = document.getElementById("sidebar-footer-menu");
    if (profileTrigger && profileMenu) {
      profileTrigger.addEventListener("click", (e) => {
        e.stopPropagation();
        profileMenu.classList.toggle("show");
      });
      document.addEventListener("click", () => profileMenu.classList.remove("show"));
    }

    const logoutBtn = document.getElementById("logout-btn");
    if (logoutBtn) logoutBtn.addEventListener("click", handleLogout);

    const user = FARXZZ.getUser();
    if (user) {
      document.querySelectorAll("[data-user-name]").forEach((el) => (el.textContent = user.username));
      document.querySelectorAll("[data-user-initial]").forEach((el) => (el.textContent = user.username.slice(0, 2).toUpperCase()));
      document.querySelectorAll("[data-user-email]").forEach((el) => (el.textContent = user.email));
    }
  }

  function closeMobileDrawer() {
    const sidebar = document.getElementById("sidebar");
    const backdrop = document.getElementById("sidebar-backdrop");
    if (sidebar) sidebar.classList.remove("open");
    if (backdrop) backdrop.classList.remove("show");
  }

  return { init, closeMobileDrawer };
})();

async function handleLogout() {
  try {
    await FARXZZ.request("/api/auth/logout", { method: "POST" });
  } catch {
    /* proceed with client-side logout regardless */
  }
  FARXZZ.clearSession();
  window.location.href = "index.html";
}

document.addEventListener("DOMContentLoaded", () => {
  ThemeManager.apply(SettingsState.get().theme || "dark");
  SidebarUI.init();
  SettingsState.refresh();
});
