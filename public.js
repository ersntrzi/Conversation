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
const RESERVED = new Set(["about", "api", "assets", "favicon.svg", "index.html", "login", "logout", "p", "public.css", "public.js", "robots.txt", "server", "ws"]);
let socket;
let chatToken = sessionStorage.getItem("conversation_token") || "";
let started = false;
let dbPromise;

function api(path) {
  return `${API}${path}`;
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

function showError(message) {
  errorEl.hidden = !message;
  errorEl.textContent = message || "";
}

function pageHref(pageSlug) {
  if (onPages) return pageSlug === "about" ? "./" : `./?konusma=${encodeURIComponent(pageSlug)}`;
  return pageSlug === "about" ? "/about" : `/p/${pageSlug}`;
}

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open("konusmalar", 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("pages")) db.createObjectStore("pages", { keyPath: "slug" });
        if (!db.objectStoreNames.contains("messages")) {
          const messages = db.createObjectStore("messages", { keyPath: "id" });
          messages.createIndex("slug", "slug");
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("blocked"));
    });
  }
  return dbPromise;
}

function readStore(storeName, mode, run) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const request = run(store);
        tx.oncomplete = () => resolve(request?.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      }),
  );
}

function listPages() {
  return readStore("pages", "readonly", (store) => store.getAll()).then((pages) => {
    const list = Array.isArray(pages) ? pages : [];
    list.sort((left, right) => {
      if (left.slug === "about") return -1;
      if (right.slug === "about") return 1;
      return left.title.localeCompare(right.title, "tr");
    });
    return list;
  });
}

function savePage(page) {
  return readStore("pages", "readwrite", (store) => store.put(page));
}

function readPage(pageSlug) {
  return readStore("pages", "readonly", (store) => store.get(pageSlug));
}

function listMessages(pageSlug) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction("messages", "readonly");
        const request = tx.objectStore("messages").index("slug").getAll(pageSlug);
        request.onsuccess = () => {
          const messages = Array.isArray(request.result) ? request.result : [];
          messages.sort((left, right) => String(left.at).localeCompare(String(right.at)));
          resolve(messages);
        };
        request.onerror = () => reject(request.error);
      }),
  );
}

async function saveMessage(message) {
  const existing = await listMessages(message.slug);
  if (existing.some((item) => item.id === message.id)) return;
  if (existing.length >= 500) {
    const oldest = existing[0];
    if (oldest) await readStore("messages", "readwrite", (store) => store.delete(oldest.id));
  }
  await readStore("messages", "readwrite", (store) => store.put(message));
}

async function removeConversation(pageSlug) {
  if (pageSlug === "about") return;
  const messages = await listMessages(pageSlug);
  await openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(["pages", "messages"], "readwrite");
        tx.objectStore("pages").delete(pageSlug);
        for (const message of messages) tx.objectStore("messages").delete(message.id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

function validNewSlug(pageSlug) {
  return /^[a-z0-9-]{1,40}$/.test(pageSlug) && !RESERVED.has(pageSlug);
}

function slugify(title) {
  const map = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" };
  return title
    .trim()
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşü]/g, (letter) => map[letter] ?? letter)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function isPhoto(value) {
  return typeof value === "string" && /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+=*$/.test(value);
}

async function ensureLocalPages() {
  const about = await readPage("about");
  if (!about) await savePage({ slug: "about", title: "Hakkında" });
  if (slug !== "about" && /^[a-z0-9-]{1,40}$/.test(slug) && !(await readPage(slug))) {
    await savePage({ slug, title: slug });
  }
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
        try {
          await removeConversation(page.slug);
        } catch {
          showError("Konuşma silinemedi.");
          return;
        }
        if (socket?.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: "page-delete", slug: page.slug }));
        }
        if (page.slug === slug) location.href = pageHref("about");
        else renderPages(await listPages());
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

function photoExt(dataUrl) {
  const mime = dataUrl.slice(5, dataUrl.indexOf(";"));
  return mime === "image/jpeg" ? "jpg" : mime.slice("image/".length) || "png";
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
  if (isPhoto(message.image)) {
    const photo = document.createElement("img");
    photo.className = "photo";
    photo.alt = "Fotoğraf";
    photo.src = message.image;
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
  await ensureLocalPages();
  const page = await readPage(slug);
  if (!page) {
    showError("Konuşma bulunamadı.");
    return;
  }
  titleEl.textContent = page.title;
  document.title = page.title;
  renderHistory(await listMessages(slug));
  renderPages(await listPages());
}

async function rememberPages(pages) {
  for (const page of pages) {
    if (!page || typeof page.slug !== "string" || typeof page.title !== "string") continue;
    if (page.slug !== "about" && !validNewSlug(page.slug)) continue;
    const title = page.title.trim();
    if (!title || title.length > 60) continue;
    const current = await readPage(page.slug);
    if (!current) await savePage({ slug: page.slug, title });
  }
  renderPages(await listPages());
}

function connect() {
  const socketHost = onPages ? "portal.ersinterzi.com.tr" : location.host;
  const protocol = onPages || location.protocol === "https:" ? "wss:" : "ws:";
  if (!chatToken) return;
  socket = new WebSocket(`${protocol}//${socketHost}/ws?slug=${encodeURIComponent(slug)}&token=${encodeURIComponent(chatToken)}`);
  socket.addEventListener("open", () => {
    statusEl.textContent = "Canlı bağlantı açık.";
    listPages().then((pages) => {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "pages", pages }));
    });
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
    if (message.type === "pages" && Array.isArray(message.pages)) {
      rememberPages(message.pages).catch(() => showError("Konuşma kaydedilemedi."));
    }
    if (message.type === "page-delete" && typeof message.slug === "string" && message.slug !== "about") {
      removeConversation(message.slug)
        .then(async () => {
          if (message.slug === slug) location.href = pageHref("about");
          else renderPages(await listPages());
        })
        .catch(() => showError("Konuşma silinemedi."));
    }
    if (message.type === "message" && message.slug === slug && message.message) {
      const incoming = { ...message.message, slug };
      addMessage(incoming);
      saveMessage(incoming).catch(() => showError("Mesaj tarayıcıya kaydedilemedi."));
    }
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

function openPhoto(dataUrl) {
  lightboxDownload.dataset.image = dataUrl;
  lightbox.hidden = false;
  lightboxClose.focus();
  lightboxPhoto.src = dataUrl;
}

function closePhoto() {
  lightbox.hidden = true;
  lightboxPhoto.removeAttribute("src");
  lightboxDownload.removeAttribute("href");
}

lightboxDownload.addEventListener("click", (event) => {
  event.preventDefault();
  const dataUrl = lightboxDownload.dataset.image;
  if (!isPhoto(dataUrl)) return;
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = `fotograf.${photoExt(dataUrl)}`;
  link.click();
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

function readPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

composer.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = draft.value.replace(/\r\n/g, "\n");
  if ((!text.trim() && !pendingPhoto) || sending || !socket || socket.readyState !== WebSocket.OPEN) return;
  sending = true;
  let image = "";
  try {
    if (pendingPhoto) {
      image = await readPhoto(pendingPhoto);
      if (!isPhoto(image)) {
        showError("Yalnızca PNG, JPEG, GIF veya WebP gönderilebilir.");
        return;
      }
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
  if (title.length > 60) {
    showError("Konuşma adı 1 ile 60 karakter arasında olmalı.");
    return;
  }
  try {
    const pages = await listPages();
    if (pages.length >= 200) {
      showError("Konuşma sınırına ulaşıldı.");
      return;
    }
    const existing = new Set(pages.map((page) => page.slug));
    let base = slugify(title);
    if (!base || !validNewSlug(base)) base = "konusma";
    let nextSlug = base;
    let suffix = 2;
    while (!validNewSlug(nextSlug) || existing.has(nextSlug)) {
      const tail = `-${suffix}`;
      nextSlug = `${base.slice(0, 40 - tail.length)}${tail}`;
      suffix += 1;
      if (suffix > 200) break;
    }
    const page = { slug: nextSlug, title };
    await savePage(page);
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "page", page }));
    location.href = pageHref(nextSlug);
  } catch {
    showError("Konuşma başlatılamadı.");
  }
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
