// Khusus beranda: formulir pemesanan yang membuka WhatsApp, dan gerak halus pada hadiah di hero.

// Nomor WhatsApp bisnis dalam format internasional (tanpa + dan spasi).
const WHATSAPP_NUMBER = "6285236936481";

const form = document.querySelector("#order-form");
if (form) {
  const message = document.querySelector("#order-message");
  const promoField = document.querySelector("#promo-field");
  const promoInput = form.elements.promo;
  const PROMO_PATTERN = /^[A-Z0-9_-]{3,32}$/;

  // Hapus karakter kontrol dan rapikan spasi supaya isi pesan tidak berantakan.
  const dialog = document.querySelector("#order-dialog");
  const openOrder = (pkg, service) => {
    message.textContent = "";
    if (pkg) form.elements.package.value = pkg;
    if (service) form.elements.service.value = service;
    dialog.showModal();
    form.elements.buyer.focus();
  };
  document.querySelectorAll("[data-open-order]").forEach(n => n.addEventListener("click", e => { e.preventDefault(); openOrder(n.dataset.package, n.dataset.service); }));
  document.querySelector("#order-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", e => { if (e.target === dialog) dialog.close(); });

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

    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    message.textContent = "Menyimpan pesanan…";
    let saved = null;
    try {
      const { supabase } = await import("./supabase.js");
      const { data, error } = await supabase.rpc("create_order", { p_buyer: buyer, p_contact: contact, p_recipient: recipient, p_service: form.elements.service.value, p_details: details, p_promo: promo || null, p_package: form.elements.package.value, p_consent: true });
      if (!error) saved = data;
    } catch { /* tanpa koneksi database: tetap bisa pesan lewat WhatsApp */ }
    button.disabled = false;
    if (saved && !saved.ok) { message.textContent = saved.error; return; }

    const text = [
      "Halo ZVX You Birthday, saya mau pesan.",
      "",
      ...(saved ? [`Nomor pesanan: ${saved.order_code}`] : []),
      `Nama pemesan: ${buyer}`,
      `Untuk: ${recipient}`,
      `Paket: ${form.elements.package.selectedOptions[0].text}`,
      `Jenis pesanan: ${form.elements.service.selectedOptions[0].text}`,
      `Detail pesanan: ${details}`,
      `Kode promo: ${promo || "Tidak pakai"}`
    ].join("\n");
    const link = document.createElement("a");
    link.href = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
    link.target = "_blank"; link.rel = "noopener"; link.className = "button button-outline"; link.textContent = "Kirim ke WhatsApp ↗";
    message.replaceChildren(saved ? `Pesanan tersimpan. Nomor kamu: ${saved.order_code} (catat untuk cek status). ` : "Pesanan belum tersimpan online, kirim lewat WhatsApp. ", link);
    if (saved) form.reset(), promoField.hidden = true;
  });
}

const gift = document.querySelector("#gift-3d");
if (gift && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
  gift.addEventListener("pointermove", event => {
    const rect = gift.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - .5;
    const y = (event.clientY - rect.top) / rect.height - .5;
    gift.style.transform = `translate(${x * 10}px, ${y * 8}px) rotate(${-8 + x * 5}deg)`;
  });
  gift.addEventListener("pointerleave", () => gift.style.removeProperty("transform"));
}
