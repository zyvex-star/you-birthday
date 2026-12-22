import { supabase } from "./supabase.js";

const list = document.querySelector("#promo-list");
const message = document.querySelector("#promo-message");
const rupiah = n => "Rp" + Number(n).toLocaleString("id-ID");

function empty(text) {
  const li = document.createElement("li");
  li.className = "promo-empty"; li.textContent = text;
  list.replaceChildren(li);
}

function card(p) {
  const li = document.createElement("li"); li.className = "promo-card";
  const left = document.createElement("div");
  const code = document.createElement("strong"); code.className = "promo-code"; code.textContent = p.code;
  const off = document.createElement("span"); off.className = "promo-off";
  off.textContent = p.discount_type === "percent" ? `Diskon ${p.discount_value}%` : `Potongan ${rupiah(p.discount_value)}`;
  left.append(code, off);
  if (p.description) { const d = document.createElement("p"); d.textContent = p.description; left.append(d); }
  if (p.valid_until) {
    const v = document.createElement("small");
    v.textContent = "Berlaku sampai " + new Date(p.valid_until).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
    left.append(v);
  }
  const btn = document.createElement("button");
  btn.type = "button"; btn.className = "button button-outline"; btn.textContent = "Salin kode";
  btn.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(p.code); message.textContent = `Kode ${p.code} disalin. Kirimkan ke admin untuk diperiksa.`; }
    catch { message.textContent = `Kode: ${p.code}. Salin manual dan kirim ke admin.`; }
  });
  li.append(left, btn);
  return li;
}

import("./track.js").then(m => m.track("view_promo"));
supabase.rpc("public_events").then(({ data }) => {
  if (!data?.length) return;
  const ul = document.querySelector("#event-list");
  ul.replaceChildren(...data.map(x => {
    const li = document.createElement("li"); li.className = "promo-card";
    const left = document.createElement("div");
    const t = document.createElement("strong"); t.className = "promo-code"; t.textContent = x.title; left.append(t);
    if (x.description) { const d = document.createElement("p"); d.textContent = x.description; left.append(d); }
    const v = document.createElement("small"); v.textContent = "Berakhir " + new Date(x.ends_at).toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short" }); left.append(v);
    li.append(left);
    if (x.promo_code) {
      const b = document.createElement("button"); b.type = "button"; b.className = "button button-outline"; b.textContent = "Salin " + x.promo_code;
      b.addEventListener("click", async () => { try { await navigator.clipboard.writeText(x.promo_code); message.textContent = `Kode ${x.promo_code} disalin.`; } catch { message.textContent = `Kode: ${x.promo_code}`; } });
      li.append(b);
    }
    return li;
  }));
  document.querySelector("#event").hidden = false;
}).catch(() => {});
try {
  const { data, error } = await supabase.rpc("public_promos");
  if (error) throw error;
  if (!data?.length) empty("Belum ada kode promo aktif. Pantau lonceng di pojok atas, kode baru akan diumumkan di sana.");
  else list.replaceChildren(...data.map(card));
} catch {
  empty("Daftar promo belum bisa dimuat. Coba lagi sebentar lagi.");
}
