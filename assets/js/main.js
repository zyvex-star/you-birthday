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

  form.addEventListener("submit", event => {
    event.preventDefault();
    message.textContent = "";
    form.querySelectorAll(".invalid").forEach(n => n.classList.remove("invalid"));

    const buyer = clean(form.elements.buyer.value);
    const recipient = clean(form.elements.recipient.value);
    const details = clean(form.elements.details.value, true);
    const promo = usePromo() ? clean(promoInput.value).toUpperCase() : "";

    const missing = [["buyer", buyer, "nama kamu"], ["recipient", recipient, "penerima hadiah"], ["details", details, "detail pesanan"]].find(([, v]) => !v);
    if (missing) {
      form.elements[missing[0]].classList.add("invalid"); form.elements[missing[0]].focus();
      message.textContent = `Isi ${missing[2]} dulu ya.`; return;
    }
    if (usePromo() && !PROMO_PATTERN.test(promo)) {
      promoInput.classList.add("invalid"); promoInput.focus();
      message.textContent = "Kode promo hanya boleh berisi huruf, angka, tanda hubung, dan garis bawah (3–32 karakter). Pilih Tidak jika tidak punya kode.";
      return;
    }

    const text = [
      "Halo ZVX You Birthday, saya mau pesan.",
      "",
      `Nama pemesan: ${buyer}`,
      `Untuk: ${recipient}`,
      `Jenis pesanan: ${form.elements.service.value}`,
      `Detail pesanan: ${details}`,
      `Kode promo: ${promo || "Tidak pakai"}`
    ].join("\n");
    const url = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;

    const win = window.open(url, "_blank", "noopener");
    message.replaceChildren();
    if (win) message.textContent = "WhatsApp dibuka. Tinggal kirim pesannya.";
    else {   // pop-up diblokir: sediakan tautan manual
      const link = document.createElement("a");
      link.href = url; link.target = "_blank"; link.rel = "noopener"; link.textContent = "Buka WhatsApp";
      message.append("Pop-up diblokir. ", link, " untuk mengirim pesanan.");
    }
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
