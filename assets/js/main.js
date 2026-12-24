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
  // Langkah 1: pilih saluran. Langkah 2: isi formulir.
  let channel = "whatsapp";
  const stepEl = document.querySelector("#channel-step"), titleEl = document.querySelector("#order-title"), subEl = titleEl.nextElementSibling;
  const CHANNEL_NAME = { whatsapp: "WhatsApp", telegram: "Bot Telegram", instagram: "Instagram" };
  const CHANNEL_DESC = { whatsapp: "Chat langsung dengan admin", telegram: "Status pesanan dikirim otomatis", instagram: "DM ke akun resmi kami" };
  // Isian kontak menyesuaikan saluran: nomor WhatsApp, username Telegram, atau username Instagram.
  const CHANNEL_FIELD = {
    whatsapp: { label: "Nomor WhatsApp kamu", short: "nomor WhatsApp", type: "tel", mode: "tel", ph: "08xxxxxxxxxx", max: 20, ac: "tel", hint: "Admin menghubungi lewat nomor ini. Nomor ini juga dipakai untuk Cek pesanan." },
    telegram: { label: "Username Telegram kamu", short: "username Telegram", type: "text", mode: "text", ph: "@usernamekamu", max: 33, ac: "off", hint: "Wajib punya username (Telegram: Pengaturan, Username). Setelah kirim, tekan Lanjut di Telegram agar status pesanan dikirim bot otomatis." },
    instagram: { label: "Username Instagram kamu", short: "username Instagram", type: "text", mode: "text", ph: "@usernamekamu", max: 31, ac: "off", hint: "Admin membalas lewat DM Instagram. Username ini juga dipakai untuk Cek pesanan." }
  };
  let fieldChannel = null;
  const applyChannelField = () => {
    const f = CHANNEL_FIELD[channel], input = form.elements.contact;
    if (fieldChannel !== channel) { input.value = ""; fieldChannel = channel; }
    document.querySelector("#contact-label").textContent = f.label;
    document.querySelector("#contact-hint").textContent = f.hint;
    input.type = f.type; input.inputMode = f.mode; input.placeholder = f.ph; input.maxLength = f.max; input.autocomplete = f.ac;
  };
  const showStep = s => {
    stepEl.hidden = s !== "channel"; form.hidden = s !== "form";
    titleEl.textContent = s === "channel" ? "Pesan lewat mana?" : "Isi pesananmu";
    subEl.textContent = s === "channel" ? "Pilih saluran yang paling nyaman. Pesananmu tetap tercatat di sistem." : "Setelah dikirim, kamu mendapat nomor pesanan.";
  };
  const refreshChannels = () => document.querySelectorAll(".channel").forEach(b => {
    const c = b.dataset.channel, on = c === "whatsapp" || (c === "telegram" && cfg.telegram_bot) || (c === "instagram" && cfg.instagram_user);
    b.disabled = !on; b.querySelector("small").textContent = on ? CHANNEL_DESC[c] : "Belum tersedia";
  });
  document.querySelectorAll(".channel").forEach(b => b.addEventListener("click", () => {
    channel = b.dataset.channel; document.querySelector("#channel-label").textContent = CHANNEL_NAME[channel];
    applyChannelField(); showStep("form"); form.elements.buyer.focus();
  }));
  document.querySelector("#channel-change").addEventListener("click", () => showStep("channel"));
  const openOrder = (pkg, service) => {
    message.textContent = "";
    refreshChannels(); showStep("channel");
    openedAt = Date.now(); track("open_order"); if (pkg) track("pick_" + pkg);
    if (pkg) form.elements.package.value = pkg;
    if (service) form.elements.service.value = service;
    estimate();
    dialog.showModal();
    import("./supabase.js").catch(() => {});   // siapkan koneksi selagi pengguna mengisi
    mountCaptcha();
    stepEl.querySelector(".channel:not(:disabled)")?.focus();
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
  slow(import("./supabase.js"), 8000).then(({ supabase }) => slow(supabase.rpc("public_settings"), 8000)).then(r => { if (r.data) { cfg = r.data; estimate(); refreshChannels(); footerSocial(); } }).catch(() => {});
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

  // Ikon sosial di footer: hanya yang sudah diatur admin
  const footerSocial = () => {
    const wa = cfg.whatsapp && /^62\d{8,13}$/.test(cfg.whatsapp) ? cfg.whatsapp : WHATSAPP_NUMBER;
    const url = { whatsapp: `https://wa.me/${wa}`, telegram: cfg.telegram_bot && `https://t.me/${cfg.telegram_bot}`, instagram: cfg.instagram_user && `https://instagram.com/${cfg.instagram_user}` };
    document.querySelectorAll("[data-social]").forEach(a => { const u = url[a.dataset.social]; a.hidden = !u; if (u) a.href = u; });
  };
  footerSocial();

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
    let contact = clean(form.elements.contact.value);
    if (channel !== "whatsapp") contact = contact.replace(/^https?:\/\/(www\.)?(t\.me|instagram\.com)\//i, "").replace(/[/?].*$/, "").replace(/^@/, "");
    const recipient = clean(form.elements.recipient.value);
    const details = clean(form.elements.details.value, true);
    const promo = usePromo() ? clean(promoInput.value).toUpperCase() : "";

    if (channel === "telegram" && contact && !/^[A-Za-z0-9_]{5,32}$/.test(contact)) { message.textContent = "Username Telegram tidak valid (5 sampai 32 huruf, angka, atau garis bawah)."; return; }
    if (channel === "instagram" && contact && !/^[A-Za-z0-9_.]{1,30}$/.test(contact)) { message.textContent = "Username Instagram tidak valid."; return; }
    const missing = [["package", form.elements.package.value, "paket"], ["buyer", buyer, "nama kamu"], ["contact", contact, CHANNEL_FIELD[channel].short], ["recipient", recipient, "penerima hadiah"], ["details", details, "detail pesanan"]].find(([, v]) => !v);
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
    const order = { p_buyer: buyer, p_contact: contact, p_recipient: recipient, p_service: form.elements.service.value, p_details: details, p_promo: promo || null, p_package: form.elements.package.value, p_consent: true, p_addons: estimate(), p_needed_by: form.elements.needed.value || null, p_hp: form.elements.website.value, p_elapsed: openedAt ? Date.now() - openedAt : null, p_channel: channel };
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
      `Saluran: ${CHANNEL_NAME[channel]}${channel === "whatsapp" ? "" : " (@" + contact + ")"}`,
      `Nama pemesan: ${buyer}`,
      `Untuk: ${recipient}`,
      `Paket: ${form.elements.package.selectedOptions[0].text}`,
      `Jenis pesanan: ${form.elements.service.selectedOptions[0].text}`,
      `Detail pesanan: ${details}`,
      `Tambahan: ${estimate().join(", ") || "-"}`,
      `Dibutuhkan tanggal: ${form.elements.needed.value || "-"}`,
      `Kode promo: ${promo || "Tidak pakai"}`
    ].join("\n");
    const wa = cfg.whatsapp && /^62\d{8,13}$/.test(cfg.whatsapp) ? cfg.whatsapp : WHATSAPP_NUMBER;
    const mk = (c, href, label, onclick) => {
      const a = document.createElement("a"); a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.className = "button button-outline channel-link";
      const i = document.createElement("img"); i.src = `./assets/img/brand/${c}.svg`; i.alt = ""; i.width = i.height = 22; a.append(i, label);
      if (onclick) a.addEventListener("click", onclick); return a;
    };
    const defs = {
      whatsapp: () => mk("whatsapp", `https://wa.me/${wa}?text=${encodeURIComponent(text)}`, "Kirim ke WhatsApp ↗"),
      telegram: () => saved && cfg.telegram_bot ? mk("telegram", `https://t.me/${cfg.telegram_bot}?start=${encodeURIComponent(saved.order_code)}`, "Lanjut di Telegram ↗") : null,
      instagram: () => cfg.instagram_user ? mk("instagram", `https://ig.me/m/${cfg.instagram_user}`, "Kirim lewat Instagram ↗", () => { navigator.clipboard?.writeText(text).catch(() => {}); }) : null
    };
    // saluran pilihan tampil pertama dan menonjol
    const links = [channel, ...Object.keys(defs).filter(c => c !== channel)].map(c => defs[c]()).filter(Boolean);
    links[0]?.classList.replace("button-outline", "button-primary");
    const hint = document.createElement("small");
    hint.textContent = (channel === "instagram" && cfg.instagram_user ? "Isi pesan otomatis tersalin saat tombol Instagram ditekan: tempel di DM. " : "") + (saved && cfg.telegram_bot ? "Lewat Telegram, status pesanan dikirim otomatis." : "");
    message.replaceChildren(saved ? `Pesanan tersimpan. Nomor kamu: ${saved.order_code}, estimasi ${rp(saved.estimate)} (catat nomornya untuk cek status). ` : "Pesanan belum tersimpan online, kirim lewat salah satu pilihan ini. ", ...links, hint);
    message.scrollIntoView({ block: "center", behavior: "smooth" });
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
