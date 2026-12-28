const titleEl = document.getElementById("title");
const statusEl = document.getElementById("status");
const pagesEl = document.getElementById("pages");
const messagesEl = document.getElementById("messages");
const errorEl = document.getElementById("error");
const composer = document.getElementById("composer");
const draft = document.getElementById("draft");
const typingEl = document.getElementById("typing");
const newToggle = document.getElementById("new-toggle");
const newChat = document.getElementById("new-chat");
const newTitle = document.getElementById("new-title");
const photoPreview = document.getElementById("photo-preview");
const photoThumb = document.getElementById("photo-thumb");
const photoClear = document.getElementById("photo-clear");
const lightbox = document.getElementById("lightbox");
const lightboxPhoto = document.getElementById("lightbox-photo");
const lightboxDownload = document.getElementById("lightbox-download");
const lightboxClose = document.getElementById("lightbox-close");
let typingTimer = 0;
let typingSent = false;
let pendingPhoto = null;
let pendingPhotoUrl = "";
let sending = false;

const onPages = location.hostname === "ersntrzi.github.io";
const API = onPages ? "https://portal.ersinterzi.com.tr" : "";
const slug = onPages
  ? new URLSearchParams(location.search).get("konusma") || "about"
  : location.pathname.replace(/^\/+/, "").replace(/^p\//, "") || "about";
const seen = new Set();
const shell = document.querySelector(".shell");
const gate = document.getElementById("gate");
const gateForm = gate.querySelector("form");
const gatePassword = document.getElementById("gate-password");
const gateError = document.getElementById("gate-error");
const POLL_VISIBLE_MS = 2000;
const POLL_HIDDEN_MS = 15000;
const TYPING_REFRESH_MS = 2000;
const tabId = [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
let messageCount = 0;
let pollTimer = 0;
let pollRun = 0;
let typingSentAt = 0;
let chatToken = sessionStorage.getItem("conversation_token") || "";
let started = false;

function api(path) {
  return `${API}${path}`;
}

function authHeaders(extra = {}) {
  return chatToken ? { ...extra, Authorization: `Bearer ${chatToken}` } : { ...extra };
}

function showLogin(message) {
  started = false;
  clearTimeout(pollTimer);
  pollRun += 1;
  shell.hidden = true;
  gate.hidden = false;
  gateError.hidden = !message;
  gateError.textContent = message || "";
  gatePassword.focus();
}

function showChat() {
  gate.hidden = true;
  shell.hidden = false;
}

async function apiFetch(path, options = {}) {
  const response = await fetch(api(path), { ...options, headers: authHeaders(options.headers || {}) });
  if (response.status === 401) {
    chatToken = "";
    sessionStorage.removeItem("conversation_token");
    showLogin("Şifre gerekli.");
  }
  return response;
}

async function loadPrivateImage(id) {
  const response = await apiFetch(`/api/public/images/${id}`);
  if (!response.ok) return "";
  return URL.createObjectURL(await response.blob());
}

function showError(message) {
  errorEl.hidden = !message;
  errorEl.textContent = message || "";
}

function pageHref(pageSlug) {
  if (onPages) return pageSlug === "about" ? "./" : `./?konusma=${encodeURIComponent(pageSlug)}`;
  return pageSlug === "about" ? "/about" : `/p/${pageSlug}`;
}

function renderPages(pages) {
  pagesEl.replaceChildren();
  for (const page of pages) {
    const row = document.createElement("div");
    row.className = "page-row";
    const link = document.createElement("a");
    link.href = pageHref(page.slug);
    link.textContent = page.title;
    if (page.slug === slug) link.className = "current";
    row.append(link);
    if (page.slug !== "about") {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "danger";
      remove.textContent = "Sil";
      remove.addEventListener("click", async () => {
        if (!confirm(`"${page.title}" konuşması silinsin mi?`)) return;
        const response = await apiFetch(`/api/public/pages/${encodeURIComponent(page.slug)}`, { method: "DELETE" });
        if (!response.ok) {
          showError("Konuşma silinemedi.");
          return;
        }
        if (page.slug === slug) location.href = pageHref("about");
      });
      row.append(remove);
    }
    pagesEl.append(row);
  }
}

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("tr-TR", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
  });
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.left = "-9999px";
    document.body.append(field);
    field.select();
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    field.remove();
    return copied;
  }
}

function addMessage(message) {
  if (!message || seen.has(message.id)) return;
  seen.add(message.id);
  const empty = messagesEl.querySelector(".empty");
  if (empty) empty.remove();
  const bubble = document.createElement("article");
  const body = typeof message.text === "string" ? message.text : "";
  const lines = body.replace(/\n+$/, "").split("\n");
  const codeLike =
    body.includes("\t") ||
    lines.some((line) => /^[ \t]{2,}\S/.test(line)) ||
    (lines.length > 1 && /[{};=<>]/.test(body));
  bubble.className = codeLike || message.image ? "bubble wide" : "bubble";
  if (body) bubble.classList.add("has-copy");
  if (message.browser || message.ip) {
    const who = document.createElement("span");
    who.className = "who";
    who.textContent = [message.browser, message.ip].filter(Boolean).join(" · ");
    bubble.append(who);
  }
  if (body && codeLike) {
    const block = document.createElement("pre");
    const code = document.createElement("code");
    code.textContent = body;
    block.append(code);
    bubble.append(block);
  } else if (body) {
    const text = document.createElement("p");
    text.textContent = body;
    bubble.append(text);
  }
  if (body) {
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "copy";
    copy.textContent = "Kopyala";
    copy.addEventListener("click", async () => {
      const copied = await copyText(body);
      copy.textContent = copied ? "Kopyalandı" : "Kopyalanamadı";
      clearTimeout(copy.resetTimer);
      copy.resetTimer = setTimeout(() => {
        copy.textContent = "Kopyala";
      }, 1400);
    });
    bubble.append(copy);
  }
  if (typeof message.image === "string" && /^[a-f0-9]{32}$/.test(message.image)) {
    const photo = document.createElement("img");
    photo.className = "photo";
    photo.alt = "Fotoğraf";
    loadPrivateImage(message.image).then((url) => {
      if (url) photo.src = url;
    });
    photo.tabIndex = 0;
    photo.addEventListener("click", () => openPhoto(message.image));
    photo.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openPhoto(message.image);
      }
    });
    bubble.append(photo);
  }
  const time = document.createElement("time");
  time.dateTime = message.at;
  time.textContent = formatTime(message.at);
  bubble.append(time);
  messagesEl.append(bubble);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function renderHistory(messages) {
  seen.clear();
  messagesEl.replaceChildren();
  if (!messages.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "Henüz mesaj yok. İlk mesajı siz yazın.";
    messagesEl.append(empty);
    return;
  }
  for (const message of messages) addMessage(message);
}

async function loadPage() {
  const response = await apiFetch(`/api/public/pages/${encodeURIComponent(slug)}`);
  if (!response.ok) {
    showError("Konuşma bulunamadı.");
    return;
  }
  const page = await response.json();
  titleEl.textContent = page.title;
  document.title = page.title;
  const messages = Array.isArray(page.messages) ? page.messages : [];
  renderHistory(messages);
  messageCount = messages.length;
  const list = await apiFetch("/api/public/pages");
  if (list.ok) renderPages(await list.json());
}

function showTyping(names) {
  const unique = [...new Set((names || []).filter((name) => typeof name === "string" && name))];
  typingEl.hidden = unique.length === 0;
  typingEl.textContent = unique.length ? `${unique.join(", ")} yazıyor...` : "";
}

async function poll(run) {
  if (run !== pollRun || !started) return;
  try {
    const response = await apiFetch(
      `/api/public/pages/${encodeURIComponent(slug)}/updates?after=${messageCount}&client=${tabId}`,
    );
    if (run !== pollRun || !started) return;
    if (response.status === 404) {
      if (slug !== "about") location.href = pageHref("about");
      else showError("Konuşma bulunamadı.");
      return;
    }
    if (!response.ok) throw new Error("poll");
    const update = await response.json();
    if (update.reset) renderHistory(update.messages);
    else for (const message of update.messages) addMessage(message);
    messageCount = update.count;
    if (Array.isArray(update.pages)) renderPages(update.pages);
    showTyping(update.typing);
    statusEl.textContent = "Bağlı.";
  } catch {
    if (run !== pollRun || !started) return;
    statusEl.textContent = "Bağlantı sorunu, yeniden deneniyor…";
  }
  if (run !== pollRun || !started) return;
  clearTimeout(pollTimer);
  pollTimer = setTimeout(() => poll(run), document.hidden ? POLL_HIDDEN_MS : POLL_VISIBLE_MS);
}

function startPolling() {
  clearTimeout(pollTimer);
  pollRun += 1;
  poll(pollRun);
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && started) startPolling();
});

function resizeDraft() {
  draft.style.height = "auto";
  draft.style.height = `${Math.min(Math.max(draft.scrollHeight, 96), 240)}px`;
}

function openPhoto(id) {
  lightboxDownload.dataset.image = id;
  lightbox.hidden = false;
  lightboxClose.focus();
  loadPrivateImage(id).then((url) => {
    if (url) lightboxPhoto.src = url;
  });
}

function closePhoto() {
  lightbox.hidden = true;
  lightboxPhoto.removeAttribute("src");
  lightboxDownload.removeAttribute("href");
}

lightboxDownload.addEventListener("click", async (event) => {
  event.preventDefault();
  const id = lightboxDownload.dataset.image;
  if (!id) return;
  const response = await apiFetch(`/api/public/images/${id}?indir=1`);
  if (!response.ok) {
    showError("Fotoğraf indirilemedi.");
    return;
  }
  const blob = await response.blob();
  const ext = blob.type === "image/jpeg" ? "jpg" : (blob.type.split("/")[1] || "png");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `fotograf.${ext}`;
  link.click();
  URL.revokeObjectURL(link.href);
});

lightboxClose.addEventListener("click", closePhoto);
lightbox.addEventListener("click", (event) => {
  if (event.target === lightbox) closePhoto();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !lightbox.hidden) closePhoto();
});

function clearPhoto() {
  pendingPhoto = null;
  if (pendingPhotoUrl) URL.revokeObjectURL(pendingPhotoUrl);
  pendingPhotoUrl = "";
  photoThumb.removeAttribute("src");
  photoPreview.hidden = true;
}

function setPhoto(file) {
  if (!file || !file.type.startsWith("image/")) return;
  if (file.size > 2_000_000) {
    showError("Fotoğraf en fazla 2 MB olabilir.");
    return;
  }
  clearPhoto();
  pendingPhoto = file;
  pendingPhotoUrl = URL.createObjectURL(file);
  photoThumb.src = pendingPhotoUrl;
  photoPreview.hidden = false;
  showError("");
}

composer.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = draft.value.replace(/\r\n/g, "\n");
  if ((!text.trim() && !pendingPhoto) || sending) return;
  sending = true;
  let image = "";
  try {
    if (pendingPhoto) {
      const response = await apiFetch(`/api/public/images?slug=${encodeURIComponent(slug)}`, {
        method: "POST",
        headers: { "Content-Type": pendingPhoto.type || "application/octet-stream" },
        body: pendingPhoto,
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || typeof body.id !== "string") {
        showError(body.error || "Fotoğraf gönderilemedi.");
        return;
      }
      image = body.id;
    }
    const response = await apiFetch(`/api/public/pages/${encodeURIComponent(slug)}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, image, client: tabId }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.message) {
      showError(body.error || "Mesaj gönderilemedi.");
      return;
    }
    showError("");
    addMessage(body.message);
    clearTimeout(typingTimer);
    typingSent = false;
    typingSentAt = 0;
    draft.value = "";
    clearPhoto();
    resizeDraft();
    draft.focus();
  } finally {
    sending = false;
  }
});

function sendTyping(active) {
  if (!chatToken || !started) return;
  if (!active && !typingSent) return;
  if (active && typingSent && Date.now() - typingSentAt < TYPING_REFRESH_MS) return;
  typingSent = active;
  typingSentAt = active ? Date.now() : 0;
  apiFetch(`/api/public/pages/${encodeURIComponent(slug)}/typing`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client: tabId, typing: active }),
  }).catch(() => {});
}

draft.addEventListener("input", () => {
  resizeDraft();
  if (!draft.value.trim()) {
    clearTimeout(typingTimer);
    sendTyping(false);
    return;
  }
  sendTyping(true);
  clearTimeout(typingTimer);
  typingTimer = setTimeout(() => sendTyping(false), 3000);
});

draft.addEventListener("paste", (event) => {
  const items = event.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (!item.type.startsWith("image/")) continue;
    const file = item.getAsFile();
    if (!file) continue;
    event.preventDefault();
    setPhoto(file);
    return;
  }
});

photoClear.addEventListener("click", () => {
  clearPhoto();
  draft.focus();
});

draft.addEventListener("keydown", (event) => {
  if (event.key === "Tab") {
    event.preventDefault();
    const start = draft.selectionStart;
    const end = draft.selectionEnd;
    draft.setRangeText("  ", start, end, "end");
    resizeDraft();
    return;
  }
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    composer.requestSubmit();
  }
});

newToggle.addEventListener("click", () => {
  newChat.hidden = !newChat.hidden;
  newToggle.hidden = !newChat.hidden;
  if (!newChat.hidden) newTitle.focus();
});

newChat.addEventListener("submit", async (event) => {
  event.preventDefault();
  const title = newTitle.value.trim();
  if (!title) {
    showError("Konuşma adı yazın.");
    return;
  }
  const response = await apiFetch("/api/public/pages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    showError(body.error || "Konuşma başlatılamadı.");
    return;
  }
  location.href = pageHref(body.slug);
});

function startChat() {
  if (started || !chatToken) return;
  started = true;
  showChat();
  loadPage().then(startPolling).catch(() => showError("Konuşma yüklenemedi."));
}

gateForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const response = await fetch(api("/api/public/login"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: gatePassword.value }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || typeof body.token !== "string") {
    showLogin(body.error || "Şifre hatalı.");
    return;
  }
  chatToken = body.token;
  sessionStorage.setItem("conversation_token", chatToken);
  gatePassword.value = "";
  startChat();
});

if (chatToken) startChat();
else showLogin("");
