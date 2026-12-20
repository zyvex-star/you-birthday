/*
 * Supabase browser client.
 * URL dan publishable (anon) key memang dirancang untuk dipakai di browser;
 * data dilindungi oleh RLS di database. JANGAN PERNAH menaruh service_role key di sini.
 * Versi SDK sengaja dipin agar rilis baru tidak langsung berjalan di situs tanpa ditinjau.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

export const SUPABASE_URL = "https://gwnwjrilxhimegaqmsse.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_FswCKdqlCBum90U9ZSKN_g_g5rUjuHc";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: "pkce" },
  realtime: { params: { eventsPerSecond: 5 } }
});
