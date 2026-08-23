/**
 * auth.js
 * Handles the login and register pages: client-side validation, submission,
 * password visibility toggles, and the password-strength indicator.
 */

document.addEventListener("DOMContentLoaded", () => {
  // If already logged in, skip straight to the app.
  if (FARXZZ.isLoggedIn() && document.body.dataset.page !== "app") {
    if (["login", "register", "landing"].includes(document.body.dataset.page)) {
      window.location.href = "app.html";
      return;
    }
  }

  wireVisibilityToggles();

  if (document.body.dataset.page === "login") initLoginPage();
  if (document.body.dataset.page === "register") initRegisterPage();
});

function wireVisibilityToggles() {
  document.querySelectorAll(".toggle-visibility").forEach((btn) => {
    btn.addEventListener("click", () => {
      const input = document.getElementById(btn.dataset.target);
      if (!input) return;
      input.type = input.type === "password" ? "text" : "password";
      btn.setAttribute("aria-label", input.type === "password" ? "Tampilkan password" : "Sembunyikan password");
      btn.textContent = input.type === "password" ? "Show" : "Hide";
    });
  });
}

function showFieldError(fieldId, message) {
  const field = document.getElementById(fieldId)?.closest(".field");
  if (!field) return;
  field.classList.add("has-error");
  const err = field.querySelector(".error-text");
  if (err) err.textContent = message;
}

function clearFieldError(fieldId) {
  const field = document.getElementById(fieldId)?.closest(".field");
  if (!field) return;
  field.classList.remove("has-error");
}

function clearAllErrors(form) {
  form.querySelectorAll(".field").forEach((f) => f.classList.remove("has-error"));
  const banner = form.querySelector(".form-error-banner");
  if (banner) {
    banner.classList.remove("show");
    banner.textContent = "";
  }
}

function showBanner(form, message) {
  const banner = form.querySelector(".form-error-banner");
  if (banner) {
    banner.textContent = message;
    banner.classList.add("show");
  }
}

function setLoading(button, loading, loadingText, defaultText) {
  button.disabled = loading;
  button.textContent = loading ? loadingText : defaultText;
}

// ---------------------------------------------------------------------------
// Login page
// ---------------------------------------------------------------------------

function initLoginPage() {
  const params = new URLSearchParams(window.location.search);
  const form = document.getElementById("login-form");
  if (params.get("expired") === "1") {
    showBanner(form, "Session telah berakhir. Silakan login kembali.");
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAllErrors(form);

    const identifier = document.getElementById("identifier").value.trim();
    const password = document.getElementById("password").value;
    const rememberMe = document.getElementById("remember-me").checked;

    let hasError = false;
    if (!identifier) {
      showFieldError("identifier", "Masukkan username atau email.");
      hasError = true;
    }
    if (!password) {
      showFieldError("password", "Masukkan password.");
      hasError = true;
    }
    if (hasError) return;

    const submitBtn = form.querySelector("button[type=submit]");
    setLoading(submitBtn, true, "Signing in…", "Sign In");

    try {
      const data = await FARXZZ.request("/api/auth/login", {
        method: "POST",
        body: { identifier, password, remember_me: rememberMe },
      });
      FARXZZ.saveSession(data.access_token, data.user, rememberMe);
      window.location.href = "app.html";
    } catch (err) {
      showBanner(form, err.message || "Login gagal. Silakan coba lagi.");
    } finally {
      setLoading(submitBtn, false, "Signing in…", "Sign In");
    }
  });
}

// ---------------------------------------------------------------------------
// Register page
// ---------------------------------------------------------------------------

function passwordScore(pw) {
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  return Math.min(score, 4);
}

function renderStrength(pw) {
  const bars = document.querySelectorAll(".strength-meter i");
  const label = document.querySelector(".strength-label");
  const score = pw ? passwordScore(pw) : 0;
  const colors = ["#F0556B", "#F0556B", "#F5A623", "#2DD4BF", "#2DD4BF"];
  const labels = ["", "Lemah", "Cukup", "Kuat", "Sangat kuat"];

  bars.forEach((bar, i) => {
    bar.style.background = i < score ? colors[score] : "";
  });
  if (label) label.textContent = pw ? `Kekuatan password: ${labels[score]}` : "";
}

function initRegisterPage() {
  const form = document.getElementById("register-form");
  const passwordInput = document.getElementById("password");

  passwordInput.addEventListener("input", () => renderStrength(passwordInput.value));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAllErrors(form);

    const username = document.getElementById("username").value.trim();
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;
    const confirmPassword = document.getElementById("confirm-password").value;

    let hasError = false;

    if (!/^[a-zA-Z0-9_]{3,30}$/.test(username)) {
      showFieldError("username", "3-30 karakter, hanya huruf, angka, dan underscore.");
      hasError = true;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showFieldError("email", "Masukkan email yang valid.");
      hasError = true;
    }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      showFieldError("password", "Minimal 8 karakter, kombinasi huruf dan angka.");
      hasError = true;
    }
    if (confirmPassword !== password) {
      showFieldError("confirm-password", "Konfirmasi password tidak cocok.");
      hasError = true;
    }
    if (hasError) return;

    const submitBtn = form.querySelector("button[type=submit]");
    setLoading(submitBtn, true, "Creating account…", "Create Account");

    try {
      const data = await FARXZZ.request("/api/auth/register", {
        method: "POST",
        body: {
          username,
          email,
          password,
          confirm_password: confirmPassword,
        },
      });
      FARXZZ.saveSession(data.access_token, data.user, false);
      window.location.href = "app.html";
    } catch (err) {
      showBanner(form, err.message || "Registrasi gagal. Silakan coba lagi.");
    } finally {
      setLoading(submitBtn, false, "Creating account…", "Create Account");
    }
  });
}
