// Khusus beranda: formulir pemesanan yang membuka WhatsApp, dan gerak halus pada hadiah di hero.

// Nomor WhatsApp bisnis dalam format internasional (tanpa + dan spasi).
const WHATSAPP_NUMBER = "6285236936481";

// Kunci publik Cloudflare Turnstile (aman ditaruh di sini). Kosongkan untuk mematikan captcha.
const TURNSTILE_SITEKEY = "0x4AAAAAAG8ErYLVAfuZi8dq";

const form = document.querySelector("#order-form");
if (form) {
  const message = document.querySelector("#order-message");
  const promoField = document.querySelector("#promo-field");
  const promoInput = form.elements.promo;
  const PROMO_PATTERN = /^[A-Z0-9_-]{3,32}$/;

  // Hapus karakter kontrol dan rapikan spasi supaya isi pesan tidak berantakan.
  // Batas waktu supaya formulir tidak menggantung jika koneksi atau CDN lambat.
  const slow = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);
  const dialog = document.querySelector("#order-dialog");
  const track = name => import("./track.js").then(m => m.track(name)).catch(() => {});
  let openedAt = 0, widgetId = null, captchaToken = null, turnstileScript = null;
  // Captcha dimuat hanya saat formulir dibuka. Jika gagal dimuat, pesanan tetap bisa dikirim lewat WhatsApp.
  const mountCaptcha = async () => {
    if (!TURNSTILE_SITEKEY || widgetId !== null) return;
    try {
      turnstileScript ||= new Promise((ok, no) => { const t = document.createElement("script"); t.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; t.async = true; t.onload = ok; t.onerror = no; document.head.append(t); });
      await slow(turnstileScript, 10000);
      widgetId = window.turnstile.render("#captcha-box", { sitekey: TURNSTILE_SITEKEY, theme: "auto", language: "id",
        callback: t => { captchaToken = t; }, "expired-callback": () => { captchaToken = null; }, "error-callback": () => { captchaToken = null; } });
    } catch { turnstileScript = null; }
  };
  const openOrder = (pkg, service) => {
    message.textContent = "";
    openedAt = Date.now(); track("open_order"); if (pkg) track("pick_" + pkg);
    if (pkg) form.elements.package.value = pkg;
    if (service) form.elements.service.value = service;
    estimate();
    dialog.showModal();
    import("./supabase.js").catch(() => {});   // siapkan koneksi selagi pengguna mengisi
    mountCaptcha();
    form.elements.buyer.focus();
  };
  document.querySelectorAll("[data-open-order]").forEach(n => n.addEventListener("click", e => { e.preventDefault(); openOrder(n.dataset.package, n.dataset.service); }));
  document.querySelector("#order-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", e => { if (e.target === dialog) dialog.close(); });

  // Harga dari database (admin bisa mengubahnya); nilai awal dipakai jika koneksi belum siap.
  let cfg = { price_basic: 5000, price_interactive: 15000, price_custom: 25000, addon_music: 5000, addon_photos: 3000, addon_domain: 25000, addon_rush: 10000 };
  const rp = n => "Rp" + Number(n).toLocaleString("id-ID");
  const estimate = () => {
    const picked = [...form.querySelectorAll("[name=addon]:checked")].map(x => x.value);
    const total = (cfg["price_" + form.elements.package.value] || 0) + picked.reduce((t, a) => t + (cfg["addon_" + a] || 0), 0);
    document.querySelector("#estimate").textContent = rp(total);
    document.querySelectorAll("[data-addon]").forEach(b => { b.textContent = "+" + rp(cfg["addon_" + b.dataset.addon] || 0); });
    return picked;
  };
  form.addEventListener("change", estimate);
  estimate();
  slow(import("./supabase.js"), 8000).then(({ supabase }) => slow(supabase.rpc("public_settings"), 8000)).then(r => { if (r.data) { cfg = r.data; estimate(); } }).catch(() => {});
  track("view_home");
  // Testimoni dan demo yang diatur admin
  slow(import("./supabase.js"), 8000).then(async ({ supabase }) => {
    const [t, d] = await Promise.all([supabase.rpc("public_testimonials"), supabase.rpc("public_demos")]);
    if (t.data?.length) {
      document.querySelector("#testi-grid").replaceChildren(...t.data.map(x => {
        const card = document.createElement("figure"); card.className = "testi";
        const stars = document.createElement("div"); stars.className = "stars"; stars.textContent = "★".repeat(x.rating) + "☆".repeat(5 - x.rating);
        const q = document.createElement("blockquote"); q.textContent = x.body;
        const n = document.createElement("figcaption"); n.textContent = x.name;
        card.append(stars, q, n); return card;
      }));
      document.querySelector("#testimonials").hidden = false;
    }
    (d.data || []).forEach(x => { const a = document.querySelector(`[data-demo="${CSS.escape(x.theme)}"]`); if (a && /^https:\/\//.test(x.url)) { a.href = x.url; a.hidden = false; a.addEventListener("click", () => track("view_demo")); } });
  }).catch(() => {});

  const clean = (value, multiline = false) => {
    const text = String(value).replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ");
    return (multiline ? text.replace(/[ \t]+/g, " ") : text.replace(/\s+/g, " ")).trim();
  };

  const usePromo = () => form.elements.usepromo.value === "yes";
  form.querySelectorAll("input[name=usepromo]").forEach(radio => radio.addEventListener("change", () => {
    promoField.hidden = !usePromo();
    if (usePromo()) promoInput.focus(); else { promoInput.value = ""; promoInput.classList.remove("invalid"); }
  }));

  form.addEventListener("input", event => { event.target.classList.remove("invalid"); message.textContent = ""; });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    message.textContent = "";
    form.querySelectorAll(".invalid").forEach(n => n.classList.remove("invalid"));

    const buyer = clean(form.elements.buyer.value);
    const contact = clean(form.elements.contact.value);
    const recipient = clean(form.elements.recipient.value);
    const details = clean(form.elements.details.value, true);
    const promo = usePromo() ? clean(promoInput.value).toUpperCase() : "";

    const missing = [["package", form.elements.package.value, "paket"], ["buyer", buyer, "nama kamu"], ["contact", contact, "nomor WhatsApp"], ["recipient", recipient, "penerima hadiah"], ["details", details, "detail pesanan"]].find(([, v]) => !v);
    if (missing) {
      form.elements[missing[0]].classList.add("invalid"); form.elements[missing[0]].focus();
      message.textContent = `Isi ${missing[2]} dulu ya.`; return;
    }
    if (!form.elements.consent.checked) { form.elements.consent.focus(); message.textContent = "Centang persetujuan Syarat & Privasi dulu ya."; return; }
    if (usePromo() && !PROMO_PATTERN.test(promo)) {
      promoInput.classList.add("invalid"); promoInput.focus();
      message.textContent = "Kode promo hanya boleh berisi huruf, angka, tanda hubung, dan garis bawah (3–32 karakter). Pilih Tidak jika tidak punya kode.";
      return;
    }

    if (TURNSTILE_SITEKEY && widgetId !== null && !captchaToken) { message.textContent = "Selesaikan verifikasi captcha dulu ya."; return; }
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    message.textContent = "Menyimpan pesanan…";
    let saved = null;
    const order = { p_buyer: buyer, p_contact: contact, p_recipient: recipient, p_service: form.elements.service.value, p_details: details, p_promo: promo || null, p_package: form.elements.package.value, p_consent: true, p_addons: estimate(), p_needed_by: form.elements.needed.value || null, p_hp: form.elements.website.value, p_elapsed: openedAt ? Date.now() - openedAt : null };
    try {
      const { supabase } = await slow(import("./supabase.js"), 10000);
      if (TURNSTILE_SITEKEY && widgetId !== null) {
        // Jalur resmi: Edge Function memverifikasi captcha di server, baru menyimpan pesanan.
        const res = await slow(supabase.functions.invoke("create-order", { body: { token: captchaToken, order } }), 15000);
        let out = res.data;
        if (res.error) { try { out = await res.error.context.json(); } catch { out = null; } }
        if (out && typeof out.ok === "boolean") saved = out;
      }
      if (!saved) {
        // Cadangan (hanya berhasil sebelum database dikunci): panggil langsung.
        const { data, error } = await slow(supabase.rpc("create_order", order), 10000);
        if (!error) saved = data;
      }
    } catch { /* tanpa koneksi database: tetap bisa pesan lewat WhatsApp */ }
    if (widgetId !== null) { try { window.turnstile.reset(widgetId); } catch {} captchaToken = null; }
    button.disabled = false;
    if (saved && !saved.ok) { message.textContent = saved.error + (saved.code ? ` (kode: ${saved.code})` : ""); return; }

    const text = [
      "Halo ZVX You Birthday, saya mau pesan.",
      "",
      ...(saved ? [`Nomor pesanan: ${saved.order_code}`] : []),
      `Nama pemesan: ${buyer}`,
      `Untuk: ${recipient}`,
      `Paket: ${form.elements.package.selectedOptions[0].text}`,
      `Jenis pesanan: ${form.elements.service.selectedOptions[0].text}`,
      `Detail pesanan: ${details}`,
      `Tambahan: ${estimate().join(", ") || "-"}`,
      `Dibutuhkan tanggal: ${form.elements.needed.value || "-"}`,
      `Kode promo: ${promo || "Tidak pakai"}`
    ].join("\n");
    const link = document.createElement("a");
    link.href = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
    link.target = "_blank"; link.rel = "noopener"; link.className = "button button-outline"; link.textContent = "Kirim ke WhatsApp ↗";
    message.replaceChildren(saved ? `Pesanan tersimpan. Nomor kamu: ${saved.order_code}, estimasi ${rp(saved.estimate)} (catat nomornya untuk cek status). ` : "Pesanan belum tersimpan online, kirim lewat WhatsApp. ", link);
    if (saved) { track("submit_order"); form.reset(); promoField.hidden = true; estimate(); }
  });
}

const gift = document.querySelector("#gift-3d");
if (gift && (!window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("motion-on"))) {
  gift.addEventListener("pointermove", event => {
    const rect = gift.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - .5;
    const y = (event.clientY - rect.top) / rect.height - .5;
    gift.style.transform = `translate(${x * 10}px, ${y * 8}px) rotate(${-8 + x * 5}deg)`;
  });
  gift.addEventListener("pointerleave", () => gift.style.removeProperty("transform"));
}
