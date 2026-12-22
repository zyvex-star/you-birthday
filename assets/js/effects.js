// Efek interaktif: header pintar, tombol magnetik, kartu spotlight, kartu tilt.
// Semua efek pointer hanya aktif di perangkat dengan mouse dan mati jika pengguna memilih "kurangi gerakan".
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches && !document.documentElement.classList.contains("motion-on");
const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;
const isAdmin = location.pathname.includes("/admin");

/* ---------- Header: menyusut saat scroll, sembunyi saat scroll turun, muncul saat scroll naik ---------- */
const header = document.querySelector(".site-header");
if (header) {
  let lastY = scrollY, ticking = false;
  const update = () => {
    const y = Math.max(0, scrollY), delta = y - lastY;
    header.classList.toggle("is-scrolled", y > 16);
    const busy = document.querySelector("#main-nav.open, #bell-panel:not([hidden])") || header.matches(":focus-within");
    if (!reduced && !busy && delta > 6 && y > 260) header.classList.add("is-hidden");
    else if (delta < -4 || y <= 260 || busy) header.classList.remove("is-hidden");
    if (Math.abs(delta) > 4) lastY = y;
    ticking = false;
  };
  addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  update();
}

if (!reduced && !isAdmin) {
  const spotSel = ".service-card,.price-card,.template-card,.promo-card,.digital-card";
  const tiltSel = ".service-card,.price-card,.template-card";
  const cards = [...document.querySelectorAll(spotSel)];
  cards.forEach(c => { c.classList.add("fx-spot"); if (c.matches(tiltSel)) c.classList.add("fx-tilt"); });

  /* ---------- Spotlight + tilt (mouse: mengikuti kursor; sentuh: saat ditekan) ---------- */
  cards.forEach(card => {
    const aim = e => {
      const r = card.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      card.style.setProperty("--sx", x + "px");
      card.style.setProperty("--sy", y + "px");
      if (card.classList.contains("fx-tilt")) {
        card.style.setProperty("--ry", ((x / r.width - .5) * 8).toFixed(2) + "deg");
        card.style.setProperty("--rx", ((.5 - y / r.height) * 8).toFixed(2) + "deg");
      }
    };
    const rest = () => { card.classList.remove("fx-press"); card.style.removeProperty("--rx"); card.style.removeProperty("--ry"); };
    card.addEventListener("pointerdown", e => { if (e.pointerType !== "mouse") { card.classList.add("fx-press"); aim(e); } });
    card.addEventListener("pointermove", e => { if (e.pointerType === "mouse" || card.classList.contains("fx-press")) aim(e); });
    ["pointerup", "pointercancel", "pointerleave"].forEach(t => card.addEventListener(t, rest));
  });

  /* ---------- Tombol magnetik ---------- */
  const magnets = !finePointer ? [] : [...document.querySelectorAll(".button,.nav-cta")].filter(b => !b.closest("dialog,form"));
  let frame = 0, px = 0, py = 0;
  const pull = () => {
    frame = 0;
    for (const m of magnets) {
      const r = m.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const dx = px - cx, dy = py - cy;
      const near = Math.abs(dx) < r.width / 2 + 40 && Math.abs(dy) < r.height / 2 + 40;
      m.style.setProperty("--mx", near ? Math.max(-9, Math.min(9, dx * .22)).toFixed(1) + "px" : "0px");
      m.style.setProperty("--my", near ? Math.max(-7, Math.min(7, dy * .3)).toFixed(1) + "px" : "0px");
    }
  };
  addEventListener("pointermove", e => { px = e.clientX; py = e.clientY; if (!frame) frame = requestAnimationFrame(pull); }, { passive: true });
  document.addEventListener("pointerleave", () => { px = py = -9999; pull(); });
  magnets.forEach(m => m.classList.add("fx-magnet"));
}

/* ---------- Tombol untuk menyalakan animasi jika perangkat meminta "kurangi gerakan" ---------- */
const systemReduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const bottom = document.querySelector(".footer-bottom");
if (bottom && systemReduced) {
  const on = document.documentElement.classList.contains("motion-on");
  const btn = document.createElement("button");
  btn.type = "button"; btn.className = "motion-toggle";
  btn.textContent = on ? "Animasi: aktif (ikuti pengaturan perangkat)" : "Animasi dimatikan oleh perangkatmu. Nyalakan di sini";
  btn.addEventListener("click", () => { try { on ? localStorage.removeItem("zvx-motion") : localStorage.setItem("zvx-motion", "on"); } catch {} location.reload(); });
  bottom.append(btn);
}
