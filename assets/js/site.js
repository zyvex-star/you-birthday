// Perilaku bersama semua halaman: tema, menu, lonceng, pengumuman gaya iOS, pesan sistem.
const $ = (s, r = document) => r.querySelector(s);
const root = document.documentElement;

/* ---------- Tema ---------- */
const themeBtn = $("#theme-toggle");
function syncThemeButton() {
  if (!themeBtn) return;
  const dark = root.dataset.theme === "dark";
  themeBtn.setAttribute("aria-label", dark ? "Ganti ke tema terang" : "Ganti ke tema gelap");
  themeBtn.setAttribute("aria-pressed", String(dark));
}
themeBtn?.addEventListener("click", () => {
  const next = root.dataset.theme === "dark" ? "light" : "dark";
  root.dataset.theme = next;
  try { localStorage.setItem("zvx-theme", next); } catch {}
  syncThemeButton();
});
syncThemeButton();

/* ---------- Menu mobile ---------- */
const menuBtn = $("#menu-toggle");
const nav = $("#main-nav");
const bellBtn = $("#bell-btn");
const panel = $("#bell-panel");

function setMenu(open) {
  if (!nav || !menuBtn) return;
  nav.classList.toggle("open", open);
  menuBtn.setAttribute("aria-expanded", String(open));
  menuBtn.setAttribute("aria-label", open ? "Tutup navigasi" : "Buka navigasi");
  if (open) setPanel(false);
}
function setPanel(open) {
  if (!panel || !bellBtn) return;
  panel.hidden = !open;
  bellBtn.setAttribute("aria-expanded", String(open));
  if (open) { setMenu(false); markAllRead(); renderPanel(); }
}
menuBtn?.addEventListener("click", () => setMenu(!nav.classList.contains("open")));
nav?.querySelectorAll("a").forEach(a => a.addEventListener("click", () => setMenu(false)));
bellBtn?.addEventListener("click", () => setPanel(panel.hidden));
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (nav?.classList.contains("open")) { setMenu(false); menuBtn.focus(); }
  if (panel && !panel.hidden) { setPanel(false); bellBtn.focus(); }
});
document.addEventListener("click", e => {
  if (nav?.classList.contains("open") && !nav.contains(e.target) && !menuBtn.contains(e.target)) setMenu(false);
  if (panel && !panel.hidden && !panel.contains(e.target) && !bellBtn.contains(e.target)) setPanel(false);
});

/* ---------- Scrollspy ---------- */
const links = [...document.querySelectorAll(".nav-link[href^='#']:not(.nav-cta)")];
const sections = links.map(l => document.querySelector(l.getAttribute("href"))).filter(Boolean);
if ("IntersectionObserver" in window && sections.length) {
  const spy = new IntersectionObserver(entries => entries.forEach(en => {
    if (en.isIntersecting) links.forEach(l => l.classList.toggle("active", l.getAttribute("href") === `#${en.target.id}`));
  }), { rootMargin: "-40% 0px -55% 0px" });
  sections.forEach(s => spy.observe(s));
}

const year = $("#year");
if (year) year.textContent = new Date().getFullYear();

/* ---------- Pesan sistem: sapaan sesuai jam dan hari ---------- */
const DAY_LINES = [
  "Akhir pekan yang pas untuk menyiapkan kejutan.",
  "Awal minggu, saatnya merencanakan kejutan.",
  "Selasa yang tenang, cocok untuk menyusun ide hadiah.",
  "Pertengahan minggu, masih ada waktu menyiapkan kejutan.",
  "Kamis, satu hari lagi menuju akhir pekan.",
  "Jumat, pas untuk memesan kejutan akhir pekan.",
  "Sabtu, hari yang baik untuk merayakan orang tersayang."
];
function greeting(d = new Date()) {
  const h = d.getHours();
  const part = h >= 4 && h < 11 ? "pagi" : h < 15 && h >= 11 ? "siang" : h >= 15 && h < 18 ? "sore" : "malam";
  const date = d.toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const time = d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }).replace(":", ".");
  return { title: `Selamat ${part}, selamat datang`, body: `${date}, pukul ${time}. ${DAY_LINES[d.getDay()]}`, created_at: d.toISOString(), kind: "system", source: "system", id: "welcome" };
}

/* ---------- Pengumuman ---------- */
const SEEN_KEY = "zvx-seen";
let items = [];
const readSeen = () => { try { return Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { return 0; } };
const unread = () => items.filter(i => new Date(i.created_at).getTime() > readSeen()).length;

function markAllRead() { try { localStorage.setItem(SEEN_KEY, String(Date.now())); } catch {} updateBadge(); }
function updateBadge() {
  const badge = $("#bell-badge");
  if (!badge) return;
  const n = unread();
  badge.hidden = n === 0;
  badge.textContent = n > 9 ? "9+" : String(n);
  bellBtn?.setAttribute("aria-label", n ? `Notifikasi, ${n} belum dibaca` : "Notifikasi");
}

const ICONS = {
  promo: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
  admin: '<path d="m3 11 18-7v16L3 13v-2Z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  system: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
};
function svgIcon(kind) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.classList.add("n-icon-svg");
  s.innerHTML = ICONS[kind] || ICONS.admin;   // konstanta statis, bukan input pengguna
  return s;
}
const rtf = new Intl.RelativeTimeFormat("id", { numeric: "auto" });
function ago(iso) {
  const sec = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const abs = Math.abs(sec);
  if (abs < 45) return "sekarang";
  if (abs < 3600) return rtf.format(Math.round(sec / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(sec / 3600), "hour");
  return rtf.format(Math.round(sec / 86400), "day");
}
const LABEL = { promo: "Promo", admin: "Pengumuman", system: "Sistem" };

function renderPanel() {
  const list = $("#bell-list");
  if (!list) return;
  list.replaceChildren();
  const all = [greeting(), ...items];
  all.forEach(item => {
    const kind = item.id === "welcome" ? "system" : item.kind;
    const li = document.createElement("li");
    li.className = `n-item n-${kind}`;
    const ic = document.createElement("span"); ic.className = "n-icon"; ic.append(svgIcon(kind));
    const txt = document.createElement("div"); txt.className = "n-text";
    const head = document.createElement("div"); head.className = "n-head";
    const tag = document.createElement("span"); tag.textContent = item.source === "system" && kind !== "system" ? `${LABEL[kind]} · Sistem` : LABEL[kind];
    const time = document.createElement("time"); time.textContent = ago(item.created_at); time.dateTime = item.created_at;
    head.append(tag, time);
    const title = document.createElement("strong"); title.textContent = item.title;
    txt.append(head, title);
    if (item.body) { const p = document.createElement("p"); p.textContent = item.body; txt.append(p); }
    if (item.promo_code) {
      const a = document.createElement("a"); a.className = "n-link"; a.href = `${PREFIX}promo/`; a.textContent = `Lihat kode ${item.promo_code}`;
      txt.append(a);
    }
    li.append(ic, txt);
    list.append(li);
  });
}
const PREFIX = document.body.dataset.prefix || "./";
$("#bell-read")?.addEventListener("click", markAllRead);
setInterval(() => { if (panel && !panel.hidden) renderPanel(); }, 30000);   // jam dan waktu relatif ikut berjalan

/* ---------- Notifikasi gaya iOS ---------- */
const stack = $("#toast-stack");
const queue = [];
let current = null;                 // { el, close, shownAt }
const MIN_SHOW_MS = 1400;           // notifikasi baru menggantikan yang lama setelah sempat terbaca

function toast(item) {
  queue.push(item);
  if (!current) next();
  else {
    const wait = Math.max(0, MIN_SHOW_MS - (Date.now() - current.shownAt));
    setTimeout(() => current?.close(), wait);   // yang lama naik ke atas, yang baru turun menggantikan
  }
}

function next() {
  const item = queue.shift();
  if (!item) { current = null; return; }
  const el = document.createElement("div");
  el.className = "ios-toast"; el.setAttribute("role", "status");
  const top = document.createElement("div"); top.className = "ios-top";
  const img = document.createElement("img"); img.src = `${PREFIX}assets/img/icon-32.png`; img.alt = ""; img.width = 20; img.height = 20;
  const app = document.createElement("span"); app.textContent = "ZVX You Birthday";
  const t = document.createElement("time"); t.textContent = "sekarang";
  top.append(img, app, t);
  const title = document.createElement("strong"); title.textContent = item.title;
  el.append(top, title);
  if (item.body) { const p = document.createElement("p"); p.textContent = item.body; el.append(p); }
  stack.append(el);
  // dua frame agar transisi masuk (pegas) benar-benar berjalan
  requestAnimationFrame(() => requestAnimationFrame(() => { el.classList.add("in"); try { navigator.vibrate?.(8); } catch {} }));

  let done = false, timer;
  const close = () => {
    if (done) return; done = true; clearTimeout(timer);
    el.classList.remove("dragging", "in"); el.classList.add("out");
    el.style.transform = "";
    setTimeout(() => { el.remove(); current = null; next(); }, 360);
  };
  current = { el, close, shownAt: Date.now() };
  timer = setTimeout(close, 6500);

  // Geser ke atas untuk menutup; tarik ke bawah terasa berat (karet), lalu kembali seperti pegas.
  let y0 = null, dy = 0, lastY = 0, lastT = 0, vy = 0, moved = false;
  el.addEventListener("pointerdown", e => {
    y0 = e.clientY; lastY = y0; lastT = e.timeStamp; dy = 0; vy = 0; moved = false;
    el.setPointerCapture(e.pointerId); clearTimeout(timer); el.classList.add("dragging");
  });
  el.addEventListener("pointermove", e => {
    if (y0 === null) return;
    const raw = e.clientY - y0;
    if (Math.abs(raw) > 6) moved = true;
    dy = raw < 0 ? raw : Math.min(26, raw * 0.22);
    const dt = e.timeStamp - lastT;
    if (dt > 0) vy = (e.clientY - lastY) / dt;
    lastY = e.clientY; lastT = e.timeStamp;
    el.style.transform = `translateY(${dy}px) scale(${1 - Math.min(Math.abs(dy), 80) / 1200})`;
  });
  const release = cancelled => {
    if (y0 === null) return;
    y0 = null; el.classList.remove("dragging");
    if (!cancelled && (dy < -28 || vy < -0.6)) return close();                     // geser atau lempar ke atas
    if (!cancelled && !moved) { close(); if (panel) setPanel(true); return; }        // ketuk: buka daftar notifikasi
    el.style.transform = "";                                                          // kembali ke posisi dengan pegas
    timer = setTimeout(close, 3000);
  };
  el.addEventListener("pointerup", () => release(false));
  el.addEventListener("pointercancel", () => release(true));
}

/* ---------- Data dari Supabase ---------- */
async function loadAnnouncements(supabase, announceNew) {
  const { data, error } = await supabase.from("announcements").select("id,kind,source,title,body,promo_code,created_at,expires_at").order("created_at", { ascending: false }).limit(20);
  if (error || !data) return;
  const known = new Set(items.map(i => i.id));
  const fresh = data.filter(d => !known.has(d.id));
  items = data;
  if (announceNew) fresh.filter(f => new Date(f.created_at).getTime() > readSeen()).reverse().forEach(toast);
  updateBadge(); if (panel && !panel.hidden) { markAllRead(); renderPanel(); }
}

async function startAnnouncements() {
  if (!bellBtn) return;
  let supabase;
  try { ({ supabase } = await import("./supabase.js")); } catch { return; }   // situs tetap berfungsi tanpa koneksi
  await loadAnnouncements(supabase, false);
  supabase.channel("announcements-live")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "announcements" }, p => {
      if (items.some(i => i.id === p.new.id)) return;
      items = [p.new, ...items].slice(0, 20);
      toast(p.new); updateBadge(); if (panel && !panel.hidden) { markAllRead(); renderPanel(); }
    })
    .on("postgres_changes", { event: "DELETE", schema: "public", table: "announcements" }, p => {
      items = items.filter(i => i.id !== p.old.id); updateBadge(); if (panel && !panel.hidden) renderPanel();
    })
    .subscribe();
  setInterval(() => loadAnnouncements(supabase, true), 60000);   // cadangan jika realtime terputus
}

/* ---------- Mulai ---------- */
const splash = $("#splash");
let onSplashDone = cb => cb();
if (splash && !root.classList.contains("no-splash")) {
  // Progres menunggu halaman benar-benar selesai dimuat (event load), minimal tampil sebentar supaya tidak berkedip.
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches && !document.documentElement.classList.contains("motion-on");
  const minMs = reduced ? 300 : 1600, maxMs = 7000, t0 = performance.now();
  const bar = $("#splash .splash-bar i"), pct = $("#splash-pct"), status = $("#splash-status");
  let loaded = document.readyState === "complete", p = 0, finished = false;
  const waiting = [];
  onSplashDone = cb => finished ? cb() : waiting.push(cb);
  addEventListener("load", () => { loaded = true; });
  const tick = now => {
    const spent = now - t0;
    const target = (loaded && spent >= minMs) || spent >= maxMs ? 100 : Math.min(88, (spent / minMs) * 88);
    p += (target - p) * 0.12;
    if (target === 100 && p > 99.4) p = 100;
    const shown = Math.floor(p);
    bar.style.setProperty("--p", p.toFixed(1));
    pct.textContent = shown + "%";
    status.textContent = shown >= 100 ? "Siap! 🎉" : shown >= 70 ? "Hampir siap…" : shown >= 35 ? "Merangkai ucapan…" : "Menyiapkan kejutan…";
    if (p < 100) return requestAnimationFrame(tick);
    setTimeout(() => {
      splash.classList.add("is-done");
      setTimeout(() => { splash.remove(); finished = true; waiting.forEach(cb => cb()); }, 550);
    }, 250);
  };
  requestAnimationFrame(tick);
}
updateBadge();
if (stack && !sessionStorage.getItem("zvx-welcomed")) {
  try { sessionStorage.setItem("zvx-welcomed", "1"); } catch {}
  onSplashDone(() => setTimeout(() => toast(greeting()), 500));
}
startAnnouncements();
import("./effects.js").catch(() => {});
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register(new URL("../../sw.js", import.meta.url)).catch(() => {});
import("./event-nav.js").catch(() => {});
