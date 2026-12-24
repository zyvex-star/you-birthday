import { supabase } from "./supabase.js";

const form = document.querySelector("#lookup-form"), message = document.querySelector("#lookup-message"), out = document.querySelector("#lookup-result");
const STATUS = { pending: "Menunggu konfirmasi", confirmed: "Dikonfirmasi", in_progress: "Sedang dikerjakan", completed: "Selesai", cancelled: "Dibatalkan" };
const ADDON = { music: "Musik latar", photos: "Foto tambahan", domain: "Domain khusus", rush: "Pengerjaan kilat" };
const rp = n => "Rp" + Number(n).toLocaleString("id-ID");
const slow = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);
const add = (tag, text, cls) => { const n = document.createElement(tag); n.textContent = text; if (cls) n.className = cls; out.append(n); return n; };
form.elements.order.value = location.hash.slice(1, 21);
const VIA = { whatsapp: ["Nomor WhatsApp", "tel", "08xxxxxxxxxx"], telegram: ["Username Telegram", "text", "@usernamekamu"], instagram: ["Username Instagram", "text", "@usernamekamu"] };
const applyVia = () => {
  const [label, type, ph] = VIA[form.elements.via.value];
  document.querySelector("#contact-label").textContent = label; form.elements.contact.type = type; form.elements.contact.placeholder = ph; form.elements.contact.value = "";
};
form.querySelectorAll("[name=via]").forEach(r => r.addEventListener("change", applyVia));
let channelCfg = null;
const loadCfg = () => channelCfg ||= slow(supabase.rpc("public_settings"), 8000).then(r => r.data || {}).catch(() => ({}));

async function load() {
  out.hidden = true;
  message.textContent = "Mencari…";
  let data, error;
  try { ({ data, error } = await slow(supabase.rpc("lookup_order", { p_code: form.elements.order.value, p_contact: form.elements.contact.value }), 12000)); }
  catch { error = true; }
  if (error || !data?.ok) { message.textContent = data?.error || "Belum bisa memuat. Coba lagi atau hubungi admin."; return; }
  message.textContent = "";
  out.replaceChildren();
  add("h2", STATUS[data.status]);
  add("p", data.total != null ? "Total: " + rp(data.total) : data.estimate != null ? "Estimasi: " + rp(data.estimate) + " (menunggu konfirmasi admin)" : "Harga menunggu konfirmasi admin.");
  if (data.addons?.length) add("p", "Tambahan: " + data.addons.map(a => ADDON[a] || a).join(", "));
  if (data.needed_by) add("p", "Dibutuhkan tanggal: " + new Date(data.needed_by + "T00:00").toLocaleDateString("id-ID", { dateStyle: "long" }));
  if (data.note) add("p", "Kabar dari admin: " + data.note);
  {
    const cfg = await loadCfg(), via = document.createElement("div"); via.className = "via-box"; out.append(via);
    const put = (tag, text) => { const n = document.createElement(tag); n.textContent = text; via.append(n); return n; };
    const btn = (c, href, label) => { const a = document.createElement("a"); a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.className = "button button-outline btn-sm channel-link"; const i = document.createElement("img"); i.src = `../assets/img/brand/${c}.svg`; i.alt = ""; i.width = i.height = 20; a.append(i, label); via.append(a); };
    put("strong", "Saluran: " + { whatsapp: "WhatsApp", telegram: "Telegram", instagram: "Instagram" }[data.channel]);
    if (data.channel === "telegram") {
      if (data.telegram_bound) put("p", "Status pesanan dikirim otomatis ke Telegram-mu.");
      else if (cfg.telegram_bot) { put("p", "Telegram-mu belum tersambung. Tekan tombol, lalu tekan Start di bot supaya status dikirim otomatis."); btn("telegram", `https://t.me/${cfg.telegram_bot}?start=${encodeURIComponent(data.order_code)}`, "Sambungkan Telegram ↗"); }
    } else if (data.channel === "instagram") { if (cfg.instagram_user) btn("instagram", `https://ig.me/m/${cfg.instagram_user}`, "Chat admin di Instagram ↗"); }
    else if (cfg.whatsapp) btn("whatsapp", `https://wa.me/${cfg.whatsapp}?text=${encodeURIComponent("Halo, saya mau tanya pesanan " + data.order_code)}`, "Chat admin di WhatsApp ↗");
  }

  if (data.status !== "cancelled") {
    const box = document.createElement("div"); box.className = "pay-box"; out.append(box);
    const put = (tag, text) => { const n = document.createElement(tag); n.textContent = text; box.append(n); return n; };
    if (data.payment_status === "paid") put("strong", "Pembayaran lunas ✓");
    else if (data.payment_status === "proof_sent") put("strong", "Menunggu admin memverifikasi pembayaranmu");
    else {
      put("strong", "Pembayaran");
      put("p", data.payment_info || "Admin akan mengirim cara pembayaran lewat WhatsApp.").className = "pay-info";
      const b = put("button", "Saya sudah bayar"); b.type = "button"; b.className = "button button-primary";
      b.addEventListener("click", async () => {
        b.disabled = true;
        const r = await supabase.rpc("mark_payment_sent", { p_code: form.elements.order.value, p_contact: form.elements.contact.value });
        if (r.data?.ok) { await load(); message.textContent = "Terima kasih! Kirim bukti pembayaran ke admin lewat WhatsApp."; }
        else { b.disabled = false; message.textContent = r.data?.error || "Belum bisa diperbarui."; }
      });
    }
  }
  if (data.result_url) {
    const box = document.createElement("div"); box.className = "result-box"; out.append(box);
    const a = document.createElement("a"); a.href = data.result_url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.className = "button button-primary"; a.textContent = "Buka hasil websitenya ↗";
    box.append(a);
    slow(import("https://esm.sh/qrcode@1.5.4"), 8000).then(async m => {
      const img = document.createElement("img"); img.alt = "QR code menuju website hasil"; img.width = img.height = 180;
      img.src = await (m.default || m).toDataURL(data.result_url, { margin: 1, width: 180 }); box.append(img);
    }).catch(() => {});
  }
  if (data.referral_code) {
    const box = document.createElement("div"); box.className = "ref-box"; out.append(box);
    const p = document.createElement("p"); p.textContent = `Ajak teman! Mereka memakai kode ${data.referral_code} saat memesan dan dapat potongan. Sudah dipakai ${data.referral_uses}x.`; box.append(p);
    const b = document.createElement("button"); b.type = "button"; b.className = "button button-outline btn-sm"; b.textContent = "Salin kode";
    b.addEventListener("click", async () => { try { await navigator.clipboard.writeText(data.referral_code); b.textContent = "Tersalin ✓"; } catch { b.textContent = data.referral_code; } });
    box.append(b);
  }
  const list = add("ol", "", "history");
  data.history.forEach(h => { const li = document.createElement("li"); li.textContent = `${STATUS[h.status]} · ${new Date(h.at).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}`; list.append(li); });
  out.hidden = false;
}
form.addEventListener("submit", e => { e.preventDefault(); load(); });
