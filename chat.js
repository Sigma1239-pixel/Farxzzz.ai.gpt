/**
 * chat.js
 * Conversation list + messaging: sending, streaming, regenerate, stop,
 * copy, rename, delete, search, and markdown/code rendering.
 * Depends on: api.js (FARXZZ), marked.js + highlight.js loaded via CDN in app.html.
 */

const Chat = (() => {
  let conversations = [];
  let activeConversationId = null;
  let activeStream = null; // { controller }
  let isGenerating = false;
  let searchDebounceTimer = null;

  const els = {};

  function cacheEls() {
    els.convList = document.getElementById("conv-list");
    els.chatScroll = document.getElementById("chat-scroll");
    els.chatInner = document.getElementById("chat-inner");
    els.composerForm = document.getElementById("composer-form");
    els.composerInput = document.getElementById("composer-input");
    els.sendBtn = document.getElementById("send-btn");
    els.stopBtn = document.getElementById("stop-btn");
    els.errorBanner = document.getElementById("chat-error-banner");
    els.searchInput = document.getElementById("conv-search");
    els.newChatBtn = document.getElementById("new-chat-btn");
    els.modelPillText = document.getElementById("model-pill-text");
  }

  // ---------------------------------------------------------------------
  // Markdown rendering
  // ---------------------------------------------------------------------

  function renderMarkdown(text) {
    if (window.marked) {
      marked.setOptions({ breaks: true, gfm: true });
      const html = marked.parse(text);
      return html;
    }
    // Fallback: escape + preserve line breaks if marked.js failed to load.
    return escapeHtml(text).replace(/\n/g, "<br>");
  }

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  function enhanceCodeBlocks(container) {
    container.querySelectorAll("pre code").forEach((block) => {
      if (block.dataset.enhanced) return;
      block.dataset.enhanced = "1";

      const pre = block.parentElement;
      const langMatch = [...block.classList].find((c) => c.startsWith("language-"));
      const lang = langMatch ? langMatch.replace("language-", "") : "text";

      const header = document.createElement("div");
      header.className = "code-block-header";
      header.innerHTML = `<span>${escapeHtml(lang)}</span>`;

      const copyBtn = document.createElement("button");
      copyBtn.className = "copy-code-btn";
      copyBtn.type = "button";
      copyBtn.textContent = "Copy";
      copyBtn.addEventListener("click", () => {
        navigator.clipboard.writeText(block.textContent).then(() => {
          copyBtn.textContent = "Copied";
          setTimeout(() => (copyBtn.textContent = "Copy"), 1500);
        });
      });
      header.appendChild(copyBtn);
      pre.style.position = "relative";
      pre.prepend(header);

      if (window.hljs) {
        try { hljs.highlightElement(block); } catch { /* ignore */ }
      }
    });
  }

  // ---------------------------------------------------------------------
  // Conversation list
  // ---------------------------------------------------------------------

  async function loadConversations(query = "") {
    try {
      const path = query ? `/api/conversations?q=${encodeURIComponent(query)}` : "/api/conversations";
      conversations = await FARXZZ.request(path);
      renderConvList();
    } catch (err) {
      Toast.show(err.message || "Gagal memuat percakapan.", "error");
    }
  }

  function renderConvList() {
    els.convList.innerHTML = "";
    if (conversations.length === 0) {
      els.convList.innerHTML = `<div class="empty-convs">Belum ada percakapan.<br>Mulai chat baru untuk memulai.</div>`;
      return;
    }
    const label = document.createElement("div");
    label.className = "conv-list-label";
    label.textContent = "Recent";
    els.convList.appendChild(label);

    conversations.forEach((conv) => {
      const item = document.createElement("div");
      item.className = "conv-item" + (conv.id === activeConversationId ? " active" : "");
      item.dataset.id = conv.id;

      const title = document.createElement("span");
      title.className = "conv-title";
      title.textContent = conv.title || "New Chat";

      const menuBtn = document.createElement("button");
      menuBtn.className = "conv-menu-btn";
      menuBtn.type = "button";
      menuBtn.setAttribute("aria-label", "Opsi percakapan");
      menuBtn.innerHTML = "&#8942;";

      const menu = document.createElement("div");
      menu.className = "conv-menu";
      menu.innerHTML = `
        <button data-action="rename">✏️ Rename</button>
        <button data-action="delete" class="danger">🗑️ Delete</button>
      `;

      menuBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        document.querySelectorAll(".conv-menu.show").forEach((m) => { if (m !== menu) m.classList.remove("show"); });
        menu.classList.toggle("show");
        menuBtn.classList.toggle("open");
      });

      menu.querySelector('[data-action="rename"]').addEventListener("click", (e) => {
        e.stopPropagation();
        menu.classList.remove("show");
        startRename(item, conv);
      });
      menu.querySelector('[data-action="delete"]').addEventListener("click", (e) => {
        e.stopPropagation();
        menu.classList.remove("show");
        confirmDeleteConversation(conv);
      });

      item.appendChild(title);
      item.appendChild(menuBtn);
      item.appendChild(menu);

      item.addEventListener("click", () => openConversation(conv.id));

      els.convList.appendChild(item);
    });
  }

  function startRename(item, conv) {
    const titleEl = item.querySelector(".conv-title");
    const input = document.createElement("input");
    input.className = "conv-rename-input";
    input.value = conv.title;
    titleEl.replaceWith(input);
    input.focus();
    input.select();

    const commit = async () => {
      const newTitle = input.value.trim() || conv.title;
      try {
        const updated = await FARXZZ.request(`/api/conversations/${conv.id}`, {
          method: "PATCH",
          body: { title: newTitle },
        });
        conv.title = updated.title;
      } catch (err) {
        Toast.show(err.message || "Gagal mengubah nama.", "error");
      }
      renderConvList();
    };

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); input.blur(); }
      if (e.key === "Escape") { input.value = conv.title; input.blur(); }
    });
    input.addEventListener("blur", commit, { once: true });
  }

  function confirmDeleteConversation(conv) {
    Modal.confirm({
      title: "Hapus percakapan?",
      message: `"${conv.title}" akan dihapus secara permanen. Tindakan ini tidak dapat dibatalkan.`,
      confirmLabel: "Delete",
      danger: true,
      onConfirm: async () => {
        try {
          await FARXZZ.request(`/api/conversations/${conv.id}`, { method: "DELETE" });
          conversations = conversations.filter((c) => c.id !== conv.id);
          if (activeConversationId === conv.id) {
            activeConversationId = null;
            showWelcome();
          }
          renderConvList();
          Toast.show("Percakapan dihapus.", "success");
        } catch (err) {
          Toast.show(err.message || "Gagal menghapus percakapan.", "error");
        }
      },
    });
  }

  // ---------------------------------------------------------------------
  // Active conversation / messages
  // ---------------------------------------------------------------------

  async function openConversation(id) {
    if (isGenerating) return;
    activeConversationId = id;
    renderConvList();
    SidebarUI.closeMobileDrawer();
    els.chatInner.innerHTML = `<div class="skeleton" style="height:60px;margin:20px 0;"></div>`.repeat(3);

    try {
      const conv = await FARXZZ.request(`/api/conversations/${id}`);
      renderMessages(conv.messages);
    } catch (err) {
      Toast.show(err.message || "Gagal memuat percakapan.", "error");
    }
  }

  function showWelcome() {
    els.chatInner.innerHTML = `
      <div class="welcome">
        <div class="pulse"><span></span><span></span><span></span><span></span></div>
        <h2>Ada yang bisa dibantu?</h2>
        <p>Tanyakan apa saja — coding, belajar, menulis, atau sekadar brainstorming ide.</p>
        <div class="suggestion-grid">
          <button class="suggestion-card" data-prompt="Jelaskan konsep closures di JavaScript dengan contoh sederhana.">
            <div class="s-title">Jelaskan sebuah konsep</div>
            <div class="s-sub">Closures di JavaScript</div>
          </button>
          <button class="suggestion-card" data-prompt="Bantu saya debug kenapa fungsi rekursif saya kena stack overflow.">
            <div class="s-title">Bantu debug kode</div>
            <div class="s-sub">Fungsi rekursif error</div>
          </button>
          <button class="suggestion-card" data-prompt="Ringkas artikel panjang ini menjadi 5 poin utama: [tempel teks di sini]">
            <div class="s-title">Ringkas teks panjang</div>
            <div class="s-sub">Jadi poin-poin utama</div>
          </button>
          <button class="suggestion-card" data-prompt="Beri saya 5 ide judul untuk blog post tentang produktivitas remote work.">
            <div class="s-title">Brainstorm ide</div>
            <div class="s-sub">Judul blog post</div>
          </button>
        </div>
      </div>
    `;
    els.chatInner.querySelectorAll(".suggestion-card").forEach((card) => {
      card.addEventListener("click", () => {
        els.composerInput.value = card.dataset.prompt;
        els.composerInput.focus();
        autoResize();
      });
    });
  }

  function renderMessages(messages) {
    if (!messages || messages.length === 0) {
      showWelcome();
      return;
    }
    els.chatInner.innerHTML = "";
    messages.forEach((m) => appendMessage(m.role, m.content, { animate: false }));
    scrollToBottom();
  }

  function appendMessage(role, content, { animate = true } = {}) {
    const row = document.createElement("div");
    row.className = `msg-row role-${role}`;

    const avatar = document.createElement("div");
    avatar.className = "avatar-sm";
    avatar.textContent = role === "user" ? initials() : "AI";

    const body = document.createElement("div");
    body.className = "msg-body";

    const meta = document.createElement("div");
    meta.className = "msg-meta";
    meta.textContent = role === "user" ? "You" : "FARXZZ AI";

    const contentEl = document.createElement("div");
    contentEl.className = "msg-content";
    contentEl.innerHTML = renderMarkdown(content);
    enhanceCodeBlocks(contentEl);

    body.appendChild(meta);
    body.appendChild(contentEl);

    if (role === "assistant") {
      const actions = document.createElement("div");
      actions.className = "msg-actions";
      actions.innerHTML = `
        <button type="button" data-action="copy" aria-label="Copy">📋</button>
        <button type="button" data-action="retry" aria-label="Regenerate">🔄</button>
      `;
      actions.querySelector('[data-action="copy"]').addEventListener("click", () => {
        navigator.clipboard.writeText(contentEl.textContent);
        Toast.show("Disalin ke clipboard.", "success");
      });
      actions.querySelector('[data-action="retry"]').addEventListener("click", () => regenerate());
      body.appendChild(actions);
    }

    row.appendChild(avatar);
    row.appendChild(body);
    els.chatInner.appendChild(row);
    if (animate) scrollToBottom();
    return { row, contentEl };
  }

  function initials() {
    const user = FARXZZ.getUser();
    return user?.username ? user.username.slice(0, 2).toUpperCase() : "U";
  }

  function scrollToBottom() {
    const prefs = SettingsState.get();
    if (prefs.auto_scroll === "false") return;
    els.chatScroll.scrollTop = els.chatScroll.scrollHeight;
  }

  // ---------------------------------------------------------------------
  // Sending / streaming
  // ---------------------------------------------------------------------

  function autoResize() {
    els.composerInput.style.height = "auto";
    els.composerInput.style.height = Math.min(els.composerInput.scrollHeight, 200) + "px";
  }

  function setGenerating(active) {
    isGenerating = active;
    els.sendBtn.classList.toggle("visually-hidden", active);
    els.stopBtn.classList.toggle("visually-hidden", !active);
    els.composerInput.disabled = active;
  }

  function showError(message) {
    els.errorBanner.textContent = message;
    els.errorBanner.classList.add("show");
  }
  function hideError() {
    els.errorBanner.classList.remove("show");
  }

  async function sendMessage() {
    const text = els.composerInput.value.trim();
    if (!text || isGenerating) return;
    hideError();

    els.composerInput.value = "";
    autoResize();

    if (!activeConversationId) {
      els.chatInner.innerHTML = "";
    }
    appendMessage("user", text);

    const { contentEl: assistantEl, row } = appendMessage("assistant", "");
    assistantEl.innerHTML = `<div class="typing-indicator"><span></span><span></span><span></span></div>`;

    setGenerating(true);
    let firstChunk = true;
    let accumulated = "";

    const prefs = SettingsState.get();
    const stream = FARXZZ.streamChat("/api/chat", {
      conversation_id: activeConversationId,
      message: text,
      model: prefs.ai_model || undefined,
      temperature: prefs.ai_temperature ? parseFloat(prefs.ai_temperature) : undefined,
      max_tokens: prefs.ai_max_tokens || undefined,
    });
    activeStream = stream;

    await stream.start(
      (eventName, data) => {
        if (eventName === "start") {
          if (!activeConversationId) {
            activeConversationId = data.conversation_id;
            loadConversations();
          }
        } else if (eventName === "chunk") {
          if (firstChunk) { assistantEl.innerHTML = ""; firstChunk = false; }
          accumulated += data.content;
          assistantEl.innerHTML = renderMarkdown(accumulated);
          enhanceCodeBlocks(assistantEl);
          scrollToBottom();
        } else if (eventName === "error") {
          showError(data.message);
        } else if (eventName === "done") {
          if (firstChunk) {
            assistantEl.innerHTML = `<span style="color:var(--muted-2)">(Tidak ada respons.)</span>`;
          }
          loadConversations();
        }
      },
      () => {
        setGenerating(false);
        activeStream = null;
        finalizeAssistantRow(row);
      },
      (fatalMessage) => {
        setGenerating(false);
        activeStream = null;
        showError(fatalMessage);
        if (firstChunk) assistantEl.innerHTML = `<span style="color:var(--muted-2)">(Tidak ada respons.)</span>`;
        finalizeAssistantRow(row);
      }
    );
  }

  function finalizeAssistantRow(row) {
    if (!row) return;
    const actions = document.createElement("div");
    actions.className = "msg-actions";
    const contentEl = row.querySelector(".msg-content");
    actions.innerHTML = `
      <button type="button" data-action="copy" aria-label="Copy">📋</button>
      <button type="button" data-action="retry" aria-label="Regenerate">🔄</button>
    `;
    actions.querySelector('[data-action="copy"]').addEventListener("click", () => {
      navigator.clipboard.writeText(contentEl.textContent);
      Toast.show("Disalin ke clipboard.", "success");
    });
    actions.querySelector('[data-action="retry"]').addEventListener("click", () => regenerate());
    row.querySelector(".msg-body").appendChild(actions);
  }

  function stopGeneration() {
    if (activeStream) {
      activeStream.controller.abort();
    }
  }

  async function regenerate() {
    if (!activeConversationId || isGenerating) return;
    hideError();

    // Remove the last assistant message row from the DOM.
    const rows = els.chatInner.querySelectorAll(".msg-row.role-assistant");
    const lastRow = rows[rows.length - 1];
    if (lastRow) lastRow.remove();

    const { contentEl: assistantEl, row } = appendMessage("assistant", "");
    assistantEl.innerHTML = `<div class="typing-indicator"><span></span><span></span><span></span></div>`;

    setGenerating(true);
    let firstChunk = true;
    let accumulated = "";

    const prefs = SettingsState.get();
    const stream = FARXZZ.streamChat("/api/chat/regenerate", {
      conversation_id: activeConversationId,
      model: prefs.ai_model || undefined,
      temperature: prefs.ai_temperature ? parseFloat(prefs.ai_temperature) : undefined,
      max_tokens: prefs.ai_max_tokens || undefined,
    });
    activeStream = stream;

    await stream.start(
      (eventName, data) => {
        if (eventName === "chunk") {
          if (firstChunk) { assistantEl.innerHTML = ""; firstChunk = false; }
          accumulated += data.content;
          assistantEl.innerHTML = renderMarkdown(accumulated);
          enhanceCodeBlocks(assistantEl);
          scrollToBottom();
        } else if (eventName === "error") {
          showError(data.message);
        } else if (eventName === "done") {
          loadConversations();
        }
      },
      () => { setGenerating(false); activeStream = null; finalizeAssistantRow(row); },
      (fatalMessage) => {
        setGenerating(false);
        activeStream = null;
        showError(fatalMessage);
        finalizeAssistantRow(row);
      }
    );
  }

  // ---------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------

  function init() {
    cacheEls();
    showWelcome();
    loadConversations();

    els.newChatBtn.addEventListener("click", () => {
      if (isGenerating) return;
      activeConversationId = null;
      renderConvList();
      showWelcome();
      SidebarUI.closeMobileDrawer();
    });

    els.composerForm.addEventListener("submit", (e) => {
      e.preventDefault();
      sendMessage();
    });

    els.composerInput.addEventListener("input", autoResize);
    els.composerInput.addEventListener("keydown", (e) => {
      const prefs = SettingsState.get();
      const enterToSend = prefs.enter_to_send !== "false";
      if (e.key === "Enter" && !e.shiftKey && enterToSend) {
        e.preventDefault();
        sendMessage();
      }
    });

    els.stopBtn.addEventListener("click", stopGeneration);

    els.searchInput.addEventListener("input", () => {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(() => loadConversations(els.searchInput.value.trim()), 300);
    });

    document.addEventListener("click", () => {
      document.querySelectorAll(".conv-menu.show").forEach((m) => m.classList.remove("show"));
      document.querySelectorAll(".conv-menu-btn.open").forEach((b) => b.classList.remove("open"));
    });
  }

  return { init, openConversation };
})();
