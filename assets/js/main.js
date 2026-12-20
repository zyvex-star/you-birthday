// Khusus beranda: tautan WhatsApp dan gerak halus pada hadiah di hero.

// Replace with the business WhatsApp number in international format, without + or spaces.
const WHATSAPP_NUMBER = "6280000000000";
const orderLink = document.querySelector("#whatsapp-order");
if (orderLink) {
  const message = "Halo ZVX You Birthday! Saya tertarik memesan hadiah/website custom. Boleh minta informasi layanan dan cara pemesanannya?";
  orderLink.href = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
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
