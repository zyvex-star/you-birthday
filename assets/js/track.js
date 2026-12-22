// Statistik kunjungan tanpa cookie dan tanpa identitas: hanya hitungan per nama kejadian per hari.
const slow = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);
export async function track(name) {
  if (navigator.doNotTrack === "1") return;
  try {
    const { supabase } = await slow(import("./supabase.js"), 8000);
    await slow(supabase.rpc("track_event", { p_name: name }), 8000);
  } catch { /* statistik tidak boleh mengganggu pengunjung */ }
}
