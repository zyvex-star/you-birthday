const slow = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);
import("./supabase.js").catch(() => {});

const form = document.querySelector("#saran-form");
const message = document.querySelector("#saran-message");
const count = document.querySelector("#saran-count");
const COOLDOWN_MS = 60000;
const KEY = "zvx-saran-last";

const clean = (v, multiline = false) => {
  const t = String(v).replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ");
  return (multiline ? t.replace(/[ \t]+/g, " ") : t.replace(/\s+/g, " ")).trim();
};

form.elements.message.addEventListener("input", e => { count.textContent = `${e.target.value.length} / 600`; });
form.addEventListener("input", e => { e.target.classList.remove("invalid"); message.textContent = ""; message.className = "form-message"; });

function say(text, kind) { message.textContent = text; message.className = "form-message " + (kind || ""); }

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (form.elements.website.value) return say("Terima kasih!", "ok");   // honeypot: bot mengisi kolom tersembunyi

  const last = Number(localStorage.getItem(KEY) || 0);
  if (Date.now() - last < COOLDOWN_MS) return say("Tunggu sebentar sebelum mengirim lagi.", "err");

  const text = clean(form.elements.message.value, true);
  if (text.length < 10) { form.elements.message.classList.add("invalid"); form.elements.message.focus(); return say("Pesan minimal 10 karakter.", "err"); }

  const payload = {
    kind: form.elements.kind.value,
    name: clean(form.elements.name.value) || null,
    contact: clean(form.elements.contact.value) || null,
    message: text
  };
  if (payload.contact && payload.contact.length < 3) { form.elements.contact.classList.add("invalid"); return say("Kontak terlalu pendek. Kosongkan jika tidak ingin dibalas.", "err"); }

  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  // Tanpa .select(): pengunjung hanya boleh mengirim, tidak boleh membaca kembali.
  let error = null;
  try {
    const { supabase } = await slow(import("./supabase.js"), 10000);
    ({ error } = await slow(supabase.from("suggestions").insert(payload), 10000));
  } catch (e) { error = e; }
  button.disabled = false;
  if (error) return say("Belum bisa terkirim. Coba lagi sebentar lagi.", "err");

  try { localStorage.setItem(KEY, String(Date.now())); } catch {}
  form.reset(); count.textContent = "0 / 600";
  say("Terkirim. Terima kasih atas masukanmu!", "ok");
});
