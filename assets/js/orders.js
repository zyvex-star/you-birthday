const form = document.querySelector("#lookup-form");
const message = document.querySelector("#lookup-message");
const ORDER_PATTERN = /^ZVX-[A-Z0-9]{8,16}$/;

form.addEventListener("submit", event => {
  event.preventDefault();
  const code = form.elements.order.value.trim().toUpperCase();
  if (!ORDER_PATTERN.test(code)) {
    message.textContent = "Format nomor pesanan tidak sesuai. Contoh: ZVX-8F3A21C94B7D";
    return;
  }
  // textContent, bukan innerHTML, agar input tidak pernah dieksekusi sebagai HTML.
  message.textContent = "Pelacakan online belum aktif. Silakan hubungi admin untuk konfirmasi status pesanan.";
});
