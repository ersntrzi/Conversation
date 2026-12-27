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
let socket;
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
  renderHistory(Array.isArray(page.messages) ? page.messages : []);
  const list = await apiFetch("/api/public/pages");
  if (list.ok) renderPages(await list.json());
}

function connect() {
  const socketHost = onPages ? "portal.ersinterzi.com.tr" : location.host;
  const protocol = onPages || location.protocol === "https:" ? "wss:" : "ws:";
  if (!chatToken) return;
  socket = new WebSocket(`${protocol}//${socketHost}/ws?slug=${encodeURIComponent(slug)}&token=${encodeURIComponent(chatToken)}`);
  socket.addEventListener("open", () => {
    statusEl.textContent = "Canlı bağlantı açık.";
  });
  socket.addEventListener("close", () => {
    if (!chatToken) return;
    statusEl.textContent = "Bağlantı koptu, yeniden deneniyor…";
    fetch(api("/api/public/session"), { headers: { Authorization: `Bearer ${chatToken}` } })
      .then((response) => {
        if (response.status === 401) {
          chatToken = "";
          sessionStorage.removeItem("conversation_token");
          showLogin("Şifre gerekli.");
          return;
        }
        setTimeout(connect, 1200);
      })
      .catch(() => setTimeout(connect, 1200));
  });
  socket.addEventListener("message", (event) => {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    if (message.type === "pages" && Array.isArray(message.pages)) renderPages(message.pages);
    if (message.type === "history" && message.slug === slug && Array.isArray(message.messages)) {
      renderHistory(message.messages);
    }
    if (message.type === "message" && message.slug === slug) addMessage(message.message);
    if (message.type === "typing" && Array.isArray(message.names)) {
      const names = [...new Set(message.names.filter((name) => typeof name === "string" && name))];
      typingEl.hidden = names.length === 0;
      typingEl.textContent = names.length ? `${names.join(", ")} yazıyor...` : "";
    }
    if (message.type === "error") showError(message.error || "Mesaj gönderilemedi.");
  });
}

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
  if ((!text.trim() && !pendingPhoto) || sending || !socket || socket.readyState !== WebSocket.OPEN) return;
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
    socket.send(JSON.stringify({ type: "message", text, image }));
    clearTimeout(typingTimer);
    sendTyping(false);
    draft.value = "";
    clearPhoto();
    resizeDraft();
    draft.focus();
  } finally {
    sending = false;
  }
});

function sendTyping(active) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  if (!active && !typingSent) return;
  typingSent = active;
  socket.send(JSON.stringify({ type: "typing", typing: active }));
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
  typingTimer = setTimeout(() => sendTyping(false), 1400);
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
  loadPage().then(connect).catch(() => showError("Konuşma yüklenemedi."));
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
