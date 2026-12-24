// Edge Function: verifikasi Cloudflare Turnstile di server, lalu buat pesanan.
// Secret: TURNSTILE_SECRET (Supabase > Edge Functions > Secrets). SUPABASE_URL tersedia otomatis; kunci rahasia dicari oleh serviceKey().
// Pengaturan fungsi: matikan "Verify JWT" (situs memakai kunci sb_publishable_, bukan JWT; captcha yang menjadi penjaganya).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const ORIGIN = "https://zyvex-star.github.io";
const cors = { "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const KEYS = ["p_buyer", "p_contact", "p_recipient", "p_service", "p_details", "p_promo", "p_package", "p_consent", "p_addons", "p_needed_by", "p_hp", "p_elapsed", "p_channel"];

// Kunci rahasia Supabase: nama lama, nama baru (JSON), atau secret buatan sendiri bernama SB_SECRET_KEY.
function serviceKey(): string {
  const own = Deno.env.get("SB_SECRET_KEY");
  if (own) return own;
  try { const m = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}"); const k = m.default ?? Object.values(m)[0]; if (k) return String(k); } catch { /* lanjut ke kunci lama */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ ok: false, error: "Metode tidak didukung." }, 405);
  const body = await req.json().catch(() => null);
  const token = body?.token, input = body?.order;
  if (typeof token !== "string" || token.length === 0 || token.length > 2048 || typeof input !== "object" || input === null)
    return reply({ ok: false, error: "Verifikasi captcha belum selesai." });

  const verify = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret: Deno.env.get("TURNSTILE_SECRET"), response: token, remoteip: req.headers.get("cf-connecting-ip") ?? undefined }),
  }).then(r => r.json()).catch(() => ({ success: false }));
  if (!verify.success) return reply({ ok: false, error: "Verifikasi captcha gagal. Muat ulang formulir lalu coba lagi." });

  const order = Object.fromEntries(KEYS.filter(k => k in input).map(k => [k, input[k]]));   // hanya parameter yang dikenal
  const key = serviceKey();
  if (!key) return reply({ ok: false, error: "Server belum dikonfigurasi (kunci rahasia Supabase tidak ditemukan)." }, 500);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, key, { auth: { persistSession: false } });
  const { data, error } = await sb.rpc("create_order", order);
  if (error) {
    console.error("create_order gagal:", error.code, error.message);   // lihat di Edge Functions > create-order > Logs
    return reply({ ok: false, error: "Belum bisa menyimpan pesanan.", code: error.code || String(error.message).slice(0, 40) }, 500);
  }
  return reply(data);
});
