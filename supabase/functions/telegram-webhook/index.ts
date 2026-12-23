// Webhook bot Telegram. Secrets: TELEGRAM_WEBHOOK_SECRET. Token bot dan chat admin dibaca dari tabel settings.
// Pengaturan fungsi: matikan "Verify JWT" (Telegram tidak mengirim JWT; pengaman = secret token di header).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

function serviceKey(): string {
  const own = Deno.env.get("SB_SECRET_KEY");
  if (own) return own;
  try { const m = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}"); const k = m.default ?? Object.values(m)[0]; if (k) return String(k); } catch { /* lanjut */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}

Deno.serve(async (req) => {
  const ok = new Response("ok");
  const secret = Deno.env.get("TELEGRAM_WEBHOOK_SECRET");
  if (!secret || req.headers.get("x-telegram-bot-api-secret-token") !== secret) return new Response("forbidden", { status: 403 });
  if (req.method !== "POST") return ok;
  const update = await req.json().catch(() => null);
  const msg = update?.message;
  if (!msg || msg.chat?.type !== "private" || typeof msg.text !== "string") return ok;

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey(), { auth: { persistSession: false } });
  const { data: rows } = await sb.from("settings").select("key,value").in("key", ["telegram_token", "telegram_chat"]);
  const cfg = Object.fromEntries((rows ?? []).map((r: { key: string; value: string }) => [r.key, r.value]));
  const token = cfg.telegram_token, admin = cfg.telegram_chat;
  if (!token) return ok;
  const send = (chat: number | string, text: string) => fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chat, text }) }).catch(() => null);

  const chat = msg.chat.id as number;
  const from = msg.from?.username ? `@${msg.from.username}` : [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(" ") || String(chat);
  const link = msg.from?.username ? `https://t.me/${msg.from.username}` : `tg://user?id=${chat}`;
  const text = msg.text.trim().slice(0, 1000);

  const start = text.match(/^\/start\s+(ZVX-[A-Za-z0-9-]{4,30})$/);
  if (start) {
    const { data } = await sb.rpc("bind_telegram", { p_code: start[1], p_chat: chat, p_user: msg.from?.username ?? "" });
    if (data?.ok) {
      await send(chat, `Halo ${data.name}! Pesanan ${start[1].toUpperCase()} sudah tersambung. Status pesanan akan dikirim ke sini otomatis. Kamu juga bisa menulis pesan di sini untuk admin.`);
      if (admin) await send(admin, `Pelanggan menyambungkan Telegram\nPesanan: ${start[1].toUpperCase()} (${data.package ?? "-"})\nDari: ${from}\nBalas: ${link}`);
    } else await send(chat, "Nomor pesanan tidak ditemukan. Gunakan tombol Telegram di halaman pesanan setelah memesan.");
    return ok;
  }
  if (text.startsWith("/start")) { await send(chat, "Halo! Pesan lewat situs, lalu tekan tombol Lanjut di Telegram supaya pesananmu tersambung ke sini."); return ok; }

  const { data: bound } = await sb.from("orders").select("order_code").eq("telegram_chat_id", chat).order("created_at", { ascending: false }).limit(1);
  if (bound?.length && admin) await send(admin, `Pesan dari ${from} (pesanan ${bound[0].order_code}):\n${text}\nBalas: ${link}`);
  else if (!bound?.length) await send(chat, "Belum ada pesanan yang tersambung. Pesan lewat situs lalu tekan tombol Lanjut di Telegram.");
  return ok;
});
