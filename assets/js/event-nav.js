// Badge "Event" di navbar: tampil hanya jika ada promo publik yang dibatasi waktu atau kuota.
const link = document.querySelector("#nav-event");
const slow = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);
if (link) {
  try {
    const { supabase } = await slow(import("./supabase.js"), 8000);
    const { data, error } = await slow(supabase.rpc("public_promos"), 8000);
    if (error) throw error;
    const events = (data || []).filter(p => p.valid_until || p.remaining != null);
    if (events.length) {
      const ends = events.filter(p => p.valid_until).map(p => new Date(p.valid_until).getTime()).sort((a, b) => a - b);
      const small = link.querySelector("small");
      const render = () => {
        const left = ends.length ? ends[0] - Date.now() : null;
        if (left !== null && left <= 0) { link.hidden = true; return; }
        let text = "Terbatas";
        if (left !== null) {
          const m = Math.floor(left / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
          text = d ? `${d}h ${h}j` : h ? `${h}j ${m % 60}m` : `${Math.max(1, m)}m`;
        }
        small.textContent = text;
        link.title = `${events.length} promo terbatas aktif`;
        link.hidden = false;
      };
      render();
      setInterval(render, 30000);
    }
  } catch { /* tanpa data event, menu tetap rapi tanpa badge */ }
}
