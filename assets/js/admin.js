import { supabase } from "./supabase.js";

const app = document.querySelector("#admin-app");
const logoutBtn = document.querySelector("#logout");

/* ---------- Helper DOM (semua teks lewat textContent, tidak ada innerHTML) ---------- */
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v == null) continue;
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, "");
    else n.setAttribute(k, v);
  }
  for (const c of kids.flat()) { if (c === null || c === undefined || c === false) continue; n.append(c.nodeType ? c : document.createTextNode(String(c))); }
  return n;
}
const rupiah = n => "Rp" + Number(n || 0).toLocaleString("id-ID");
const when = iso => new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
const STATUS = { pending: "Menunggu", confirmed: "Dikonfirmasi", in_progress: "Dikerjakan", completed: "Selesai", cancelled: "Dibatalkan" };
const priceLabel = r => r.total_amount == null ? "Harga belum diisi"
  : r.total_amount === 0 ? "Gratis"
  : (r.original_amount && r.original_amount > r.total_amount ? `${rupiah(r.total_amount)} (normal ${rupiah(r.original_amount)})` : rupiah(r.total_amount));
const SERVICE = { "birthday-website": "Birthday Website", "friendship-website": "Friendship Website", "digital-gift": "Digital Gift", other: "Lainnya" };

function notice(host, text, kind = "ok") {
  host.replaceChildren(el("p", { class: `notice ${kind}`, role: kind === "err" ? "alert" : "status" }, text));
}
const fail = (host, e) => notice(host, e?.message || "Terjadi kesalahan. Coba lagi.", "err");

function field(label, input, hint) {
  return el("label", { class: "field" }, el("span", { class: "field-label" }, label), input, hint ? el("small", {}, hint) : null);
}
const input = (o = {}) => el("input", { class: "field-input", ...o });
const select = (opts, o = {}) => el("select", { class: "field-input", ...o }, Object.entries(opts).map(([v, t]) => el("option", { value: v }, t)));

/* ---------- Auth ---------- */
logoutBtn.addEventListener("click", async () => { await supabase.auth.signOut(); logoutBtn.hidden = true; route(); });

async function route() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return showLogin();
  logoutBtn.hidden = false;
  if (session.user.app_metadata?.role !== "admin") {
    await supabase.auth.signOut(); logoutBtn.hidden = true;
    return showLogin("Akun ini bukan admin.");
  }
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel !== "aal2") {
    const { data: f } = await supabase.auth.mfa.listFactors();
    const totp = f?.totp?.[0];
    return totp ? showMfaChallenge(totp.id) : showMfaEnroll(f);
  }
  showDashboard(session.user);
}

function authCard(title, lead, ...children) {
  app.replaceChildren(el("section", { class: "auth-card" }, el("div", { class: "section-kicker" }, "Private area"), el("h1", { class: "page-title" }, title), el("p", { class: "page-lead" }, lead), ...children));
}

function showLogin(msg) {
  const out = el("div", { "aria-live": "polite" });
  if (msg) notice(out, msg, "err");
  const email = input({ type: "email", required: true, autocomplete: "username", maxlength: "120" });
  const pass = input({ type: "password", required: true, autocomplete: "current-password", maxlength: "200" });
  const btn = el("button", { class: "button button-primary", type: "submit" }, "Masuk");
  const form = el("form", { class: "panel", onsubmit: async e => {
    e.preventDefault(); btn.disabled = true;
    const { error } = await supabase.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
    btn.disabled = false;
    if (error) return notice(out, "Email atau kata sandi salah.", "err");   // pesan sama untuk semua kegagalan
    route();
  } }, field("Email", email), field("Kata sandi", pass), btn, out);
  authCard(["Admin", el("br"), el("em", {}, "workspace")], "Masuk dengan akun admin. Akun wajib memakai verifikasi dua langkah (MFA).", form);
}

function codeForm(label, onSubmit, out) {
  const code = input({ inputmode: "numeric", pattern: "[0-9]{6}", maxlength: "6", autocomplete: "one-time-code", required: true, placeholder: "6 digit" });
  const btn = el("button", { class: "button button-primary", type: "submit" }, label);
  return [el("form", { onsubmit: async e => { e.preventDefault(); btn.disabled = true; await onSubmit(code.value.trim()); btn.disabled = false; } }, field("Kode dari aplikasi autentikator", code), btn), out];
}

function showMfaChallenge(factorId) {
  const out = el("div", { "aria-live": "polite" });
  const [form] = codeForm("Verifikasi", async code => {
    const { data: ch, error: e1 } = await supabase.auth.mfa.challenge({ factorId });
    if (e1) return fail(out, e1);
    const { error: e2 } = await supabase.auth.mfa.verify({ factorId, challengeId: ch.id, code });
    if (e2) return notice(out, "Kode salah atau sudah kedaluwarsa.", "err");
    route();
  }, out);
  authCard(["Verifikasi", el("br"), el("em", {}, "dua langkah")], "Buka aplikasi autentikator lalu masukkan kode 6 digit.", el("div", { class: "panel" }, form, out));
}

async function showMfaEnroll(factors) {
  const out = el("div", { "aria-live": "polite" });
  for (const f of factors?.all || []) if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "ZVX Admin" });
  if (error) return authCard("Tidak bisa menyiapkan MFA", error.message);
  const [form] = codeForm("Aktifkan MFA", async code => {
    const { data: ch, error: e1 } = await supabase.auth.mfa.challenge({ factorId: data.id });
    if (e1) return fail(out, e1);
    const { error: e2 } = await supabase.auth.mfa.verify({ factorId: data.id, challengeId: ch.id, code });
    if (e2) return notice(out, "Kode salah. Pastikan jam perangkatmu akurat.", "err");
    route();
  }, out);
  authCard(["Aktifkan", el("br"), el("em", {}, "verifikasi dua langkah")], "Pindai QR dengan aplikasi autentikator (Google Authenticator, Authy, 1Password), lalu masukkan kode 6 digit. Langkah ini hanya sekali.",
    el("div", { class: "panel mfa-panel" }, el("img", { class: "qr", src: data.totp.qr_code, alt: "Kode QR untuk aplikasi autentikator", width: "180", height: "180" }), el("p", { class: "page-note" }, "Tidak bisa memindai? Masukkan kunci ini manual:"), el("code", { class: "secret" }, data.totp.secret), form, out));
}

/* ---------- Dashboard ---------- */
const TABS = [["ringkasan", "Ringkasan"], ["pesanan", "Pesanan"], ["promo", "Promo"], ["pengumuman", "Pengumuman"], ["saran", "Saran"], ["event", "Event"], ["konten", "Konten"], ["pengaturan", "Pengaturan"], ["log", "Log"]];
let current = "ringkasan";

function showDashboard(user) {
  const body = el("div", { class: "tab-body" });
  const tabs = el("div", { class: "tabs", role: "tablist" }, TABS.map(([id, label]) =>
    el("button", { type: "button", role: "tab", class: "tab" + (id === current ? " active" : ""), "aria-selected": String(id === current), onclick: () => { current = id; showDashboard(user); } }, label)));
  app.replaceChildren(el("div", { class: "admin-top" }, el("div", {}, el("div", { class: "section-kicker" }, "Admin"), el("h1", { class: "admin-title" }, "Panel pengelolaan")), el("span", { class: "chip" }, user.email)), tabs, body);
  ({ ringkasan: viewSummary, pesanan: viewOrders, promo: viewPromos, pengumuman: viewAnnouncements, saran: viewSuggestions, event: viewEvents, konten: viewKonten, pengaturan: viewPengaturan, log: viewLog })[current](body);
  // lencana jumlah saran yang belum dibaca
  supabase.from("suggestions").select("id", { count: "exact", head: true }).eq("is_read", false).then(({ count }) => {
    const tab = [...tabs.children].find(t => t.textContent.startsWith("Saran"));
    if (tab && count) tab.replaceChildren("Saran", el("span", { class: "tab-badge" }, String(count > 99 ? "99+" : count)));
  });
}

async function viewSummary(host) {
  host.append(el("p", { class: "page-note" }, "Memuat…"));
  const [o, p, a] = await Promise.all([
    supabase.from("orders").select("status,total_amount,created_at,package_name").limit(5000),
    supabase.from("promo_codes").select("active").limit(500),
    supabase.from("announcements").select("id", { count: "exact", head: true })
  ]);
  if (o.error) return host.replaceChildren(el("div", { "aria-live": "polite" }, ...[0].map(() => { const d = el("div"); fail(d, o.error); return d; })));
  const orders = o.data, by = s => orders.filter(x => x.status === s).length;
  const revenue = orders.filter(x => x.status === "completed").reduce((t, x) => t + (x.total_amount || 0), 0);
  const stat = (label, value, sub) => el("div", { class: "stat-card" }, el("span", {}, label), el("strong", {}, value), sub ? el("small", {}, sub) : null);
  host.replaceChildren(
    el("div", { class: "stat-grid" }, stat("Total pesanan", String(orders.length)), stat("Menunggu", String(by("pending")), "perlu dikonfirmasi"), stat("Sedang dikerjakan", String(by("in_progress")) ), stat("Selesai", String(by("completed")), rupiah(revenue) + " terkumpul")),
    el("div", { class: "stat-grid two" },
      stat("Promo aktif", String((p.data || []).filter(x => x.active).length), `${(p.data || []).length} kode seluruhnya`),
      stat("Pengumuman terbit", String(a.count ?? 0), "tampil real-time di lonceng pengunjung")));
  // Pendapatan 6 bulan terakhir (pesanan selesai, per bulan pesanan dibuat) + paket terlaris
  const months = [...Array(6)].map((_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 5 + i); return d; });
  const key = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  const sums = months.map(m => orders.filter(x => x.status === "completed" && key(new Date(x.created_at)) === key(m)).reduce((t, x) => t + (x.total_amount || 0), 0));
  const top = Math.max(...sums, 1);
  const bars = el("div", { class: "bars" }, ...months.map((m, i) => { const bar = el("i"); bar.style.setProperty("--h", String(Math.round(sums[i] / top * 100))); return el("div", { class: "bar", title: rupiah(sums[i]) }, el("span", {}, sums[i] ? Math.round(sums[i] / 1000) + "rb" : "0"), bar, el("span", {}, m.toLocaleDateString("id-ID", { month: "short" }))); }));
  const byPkg = {}; orders.forEach(x => { const k = x.package_name || "tanpa paket"; byPkg[k] = (byPkg[k] || 0) + 1; });
  host.append(el("div", { class: "panel" }, el("h3", {}, "Pendapatan 6 bulan terakhir"), bars),
    el("div", { class: "panel" }, el("h3", {}, "Paket terlaris"), el("div", { class: "kv" }, ...Object.entries(byPkg).sort((a, b) => b[1] - a[1]).flatMap(([k, v]) => [el("span", {}, k), el("b", {}, String(v))]))));
  const ev = await supabase.from("site_events").select("name,n").gte("day", new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10));
  if (!ev.error) {
    const sum = {}; (ev.data || []).forEach(x => { sum[x.name] = (sum[x.name] || 0) + x.n; });
    const L = { view_home: "Beranda dilihat", open_order: "Formulir dibuka", pick_basic: "Pilih Basic", pick_interactive: "Pilih Interactive", pick_custom: "Pilih Custom", submit_order: "Pesanan dikirim", view_promo: "Halaman promo dilihat", view_demo: "Demo dibuka" };
    const rate = sum.view_home ? ` · konversi ${(100 * (sum.submit_order || 0) / sum.view_home).toFixed(1)}%` : "";
    host.append(el("div", { class: "panel" }, el("h3", {}, "Kunjungan 30 hari terakhir" + rate), el("div", { class: "kv" }, ...Object.entries(L).flatMap(([k, t]) => [el("span", {}, t), el("b", {}, String(sum[k] || 0))])),
      el("small", {}, "Tanpa cookie dan tanpa identitas pengunjung. Pengunjung dengan Do Not Track tidak dihitung.")));
  }
}

/* ----- Pesanan ----- */
function orderChips(r, art) {
  const meta = art.querySelector(".row-meta");
  if (!meta) return;
  if (r.needed_by) {
    const days = Math.ceil((new Date(r.needed_by + "T00:00") - new Date().setHours(0, 0, 0, 0)) / 864e5);
    const open = ["pending", "confirmed", "in_progress"].includes(r.status);
    meta.append(el("span", { class: "chip" + (open && days <= 3 ? " urgent" : "") }, (open && days <= 3 ? (days < 0 ? "Lewat tenggat " : "Mendesak ") : "Butuh ") + new Date(r.needed_by + "T00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short" })));
  }
  if (r.contact_channel && r.contact_channel !== "whatsapp") meta.append(el("span", { class: "chip" }, (r.contact_channel === "telegram" ? "Telegram @" : "Instagram @") + r.customer_contact));
  if (r.payment_status === "proof_sent") meta.append(el("span", { class: "chip on" }, "Cek bukti bayar"));
  else if (r.payment_status === "paid") meta.append(el("span", { class: "chip" }, "Lunas"));
}

let settingsCache = null;
async function getSettings(force) {
  if (!settingsCache || force) { const { data } = await supabase.from("settings").select("key,value"); settingsCache = Object.fromEntries((data || []).map(x => [x.key, x.value])); }
  return settingsCache;
}
const WA_DEFAULT = [
  { label: "Konfirmasi pesanan", text: "Halo {nama}, pesananmu {kode} sudah kami terima. Total {total}. Kami lanjutkan setelah pembayaran ya. Terima kasih!" },
  { label: "Minta detail", text: "Halo {nama}, untuk pesanan {kode} boleh kirim detail tambahan (foto, ucapan, musik)?" },
  { label: "Pesanan selesai", text: "Halo {nama}, pesanan {kode} sudah selesai! Cek di halaman Cek pesanan. Terima kasih sudah memesan." }
];

async function viewOrders(host) {
  const msg = el("div", { "aria-live": "polite" });
  const list = el("div", { class: "row-list" });
  const q = input({ type: "search", placeholder: "Cari nama, kode, atau kontak", maxlength: "60", "aria-label": "Cari pesanan" });
  const filter = select({ "": "Semua status", ...STATUS }, { "aria-label": "Filter status" });
  const formWrap = el("div");
  const addBtn = el("button", { class: "button button-primary btn-sm", type: "button", onclick: () => { formWrap.hidden = !formWrap.hidden; } }, "Tambah pesanan");
  const sortSel = select({ new: "Terbaru", deadline: "Tenggat terdekat" }, { "aria-label": "Urutkan" });
  let rows = [];

  const draw = () => {
    const term = q.value.trim().toLowerCase();
    const shown = rows.filter(r => (!filter.value || r.status === filter.value) && (!term || [r.order_code, r.customer_name, r.customer_contact].join(" ").toLowerCase().includes(term)));
    if (sortSel.value === "deadline") shown.sort((a, b) => (a.needed_by || "9999").localeCompare(b.needed_by || "9999"));
    list.replaceChildren(...(shown.length ? shown.map(orderRow) : [el("p", { class: "promo-empty" }, "Tidak ada pesanan yang cocok.")]));
  };
  const load = async () => {
    const { data, error } = await supabase.from("orders").select("*").order("created_at", { ascending: false }).limit(300);
    if (error) return fail(msg, error);
    rows = data; draw();
  };

  function orderRow(r) {
    const detail = el("div", { class: "row-detail", hidden: true });
    const st = select(STATUS, { "aria-label": "Status pesanan", onchange: async () => {
      const { error } = await supabase.from("orders").update({ status: st.value }).eq("id", r.id);
      if (error) { fail(msg, error); st.value = r.status; } else { r.status = st.value; notice(msg, `Status ${r.order_code} diubah ke ${STATUS[st.value]}.`); }
    } });
    st.value = r.status;
    const digits = r.customer_contact.replace(/\D/g, "").replace(/^0/, "62");
    const chan = r.contact_channel || "whatsapp";
    const wa = chan === "telegram" ? el("a", { class: "button button-outline btn-sm", href: `https://t.me/${r.customer_contact}`, target: "_blank", rel: "noopener noreferrer" }, "Telegram")
      : chan === "instagram" ? el("a", { class: "button button-outline btn-sm", href: `https://instagram.com/${r.customer_contact}`, target: "_blank", rel: "noopener noreferrer" }, "Instagram")
      : digits.length >= 9 ? el("a", { class: "button button-outline btn-sm", href: `https://wa.me/${digits}`, target: "_blank", rel: "noopener noreferrer" }, "WhatsApp") : null;
    const toggle = el("button", { class: "button button-outline btn-sm", type: "button", "aria-expanded": "false", onclick: async () => {
      detail.hidden = !detail.hidden; toggle.setAttribute("aria-expanded", String(!detail.hidden));
      if (!detail.hidden && !detail.dataset.loaded) { detail.dataset.loaded = "1"; await fillDetail(detail, r, load); }
    } }, "Detail");
    const art = el("article", { class: "row" },
      el("div", { class: "row-main" },
        el("div", {}, el("strong", { class: "mono" }, r.order_code), el("span", {}, r.customer_name)),
        el("div", { class: "row-meta" }, el("span", {}, SERVICE[r.service_type] + (r.package_name ? " · " + r.package_name : "")), (r._priceEl = el("span", { class: r.total_amount === 0 ? "chip on" : "" }, priceLabel(r))), el("span", {}, when(r.created_at)))),
      el("div", { class: "row-actions" }, st, wa, toggle), detail);
    orderChips(r, art);
    return art;
  }

  formWrap.hidden = true;
  const f = { name: input({ required: true, maxlength: "80" }), contact: input({ required: true, maxlength: "120", placeholder: "08xx atau @username" }), service: select(SERVICE), pkg: input({ maxlength: "60" }), amount: input({ type: "number", min: "0", max: "100000000", step: "1000" }), promo: input({ maxlength: "32", class: "field-input upper", autocapitalize: "characters" }), notes: el("textarea", { class: "field-input", rows: "3", maxlength: "2000" }) };
  formWrap.append(el("form", { class: "panel form-grid", onsubmit: async e => {
    e.preventDefault();
    const payload = { customer_name: f.name.value.trim(), customer_contact: f.contact.value.trim(), service_type: f.service.value, package_name: f.pkg.value.trim() || null, total_amount: f.amount.value === "" ? null : Number(f.amount.value), promo_code: f.promo.value.trim().toUpperCase() || null, order_notes: f.notes.value.trim() || null };
    const { data, error } = await supabase.from("orders").insert(payload).select("order_code").single();
    if (error) return fail(msg, error);
    e.target.reset(); formWrap.hidden = true; notice(msg, `Pesanan dibuat dengan nomor ${data.order_code}. Kirim nomor ini ke pelanggan.`); load();
  } }, field("Nama pelanggan", f.name), field("Kontak", f.contact), field("Layanan", f.service), field("Paket", f.pkg), field("Total (Rp)", f.amount), field("Kode promo", f.promo), el("div", { class: "span-2" }, field("Catatan", f.notes)), el("div", { class: "span-2" }, el("button", { class: "button button-primary", type: "submit" }, "Simpan pesanan"))));

  q.addEventListener("input", draw); filter.addEventListener("change", draw); sortSel.addEventListener("change", draw);
  const csvBtn = el("button", { class: "button button-outline btn-sm", type: "button", onclick: () => {
    const cols = ["order_code", "created_at", "customer_name", "customer_contact", "contact_channel", "service_type", "package_name", "status", "total_amount", "promo_code", "order_notes"];
    // awalan ' supaya isian pelanggan tidak dijalankan sebagai rumus di Excel
    const cell = v => { let t = String(v ?? ""); if (/^\s*[=+\-@]|^[\t\r]/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; };
    const url = URL.createObjectURL(new Blob(["\ufeff" + [cols.join(","), ...rows.map(r => cols.map(c => cell(r[c])).join(","))].join("\r\n")], { type: "text/csv" }));
    el("a", { href: url, download: "pesanan-zvx.csv" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } }, "Unduh CSV");
  host.replaceChildren(el("div", { class: "toolbar" }, q, filter, sortSel, addBtn, csvBtn), formWrap, msg, list);
  load();
}

async function fillDetail(host, r, reload) {
  const name = input({ value: r.customer_name, maxlength: "80" }), contact = input({ value: r.customer_contact, maxlength: "120" });
  const amount = input({ type: "number", min: "0", max: "100000000", value: r.total_amount ?? "" });
  const notes = el("textarea", { class: "field-input", rows: "3", maxlength: "2000" }, r.order_notes || "");
  const out = el("div", { "aria-live": "polite" });
  const note = input({ value: r.public_note || "", maxlength: "300", placeholder: "Terlihat pelanggan di Cek pesanan" });
  const hist = el("ol", { class: "history" }, el("li", {}, "Memuat riwayat…"));
  const del = el("button", { class: "button btn-sm btn-danger", type: "button" }, "Hapus pesanan");
  let armed = false;
  del.addEventListener("click", async () => {
    if (!armed) { armed = true; del.textContent = "Yakin? Klik lagi untuk menghapus"; setTimeout(() => { armed = false; del.textContent = "Hapus pesanan"; }, 4000); return; }
    const { error } = await supabase.from("orders").delete().eq("id", r.id);
    if (error) fail(out, error); else reload();
  });
  const priceOut = el("div", { "aria-live": "polite" });
  const priceNow = el("strong", { class: "price-now" });
  const priceNote = el("small", {});
  const cutKind = select({ rp: "Potong (Rp)", pct: "Potong (%)" }, { "aria-label": "Jenis potongan" });
  const cutVal = input({ type: "number", min: "1", step: "1", placeholder: "Nilai potongan", "aria-label": "Nilai potongan" });
  const base = () => r.original_amount ?? r.total_amount;
  const showPrice = () => {
    priceNow.textContent = r.total_amount == null ? "Belum diisi" : r.total_amount === 0 ? "Gratis" : rupiah(r.total_amount);
    priceNote.textContent = r.original_amount != null && r.original_amount !== r.total_amount ? `Harga normal ${rupiah(r.original_amount)}, potongan ${rupiah(r.original_amount - (r.total_amount ?? 0))}` : "Tanpa potongan";
    amount.value = r.total_amount ?? "";
    if (r._priceEl) { r._priceEl.textContent = priceLabel(r); r._priceEl.className = r.total_amount === 0 ? "chip on" : ""; }
    restore.hidden = r.original_amount == null;
  };
  async function savePrice(total, original, doneText) {
    const { error } = await supabase.from("orders").update({ total_amount: total, original_amount: original }).eq("id", r.id);
    if (error) return fail(priceOut, /original_amount/.test(error.message || "") ? { message: "Kolom potongan belum ada. Jalankan supabase/003_price_discount.sql dulu." } : error);
    r.total_amount = total; r.original_amount = original; showPrice(); notice(priceOut, doneText);
  }
  const apply = el("button", { class: "button button-primary btn-sm", type: "button", onclick: async () => {
    const b = base(), v = Number(cutVal.value);
    if (!b) return notice(priceOut, "Isi harga normal dulu di kolom Total, lalu simpan.", "err");
    if (!Number.isFinite(v) || v <= 0) return notice(priceOut, "Isi nilai potongan lebih dari 0.", "err");
    if (cutKind.value === "pct" && v > 100) return notice(priceOut, "Potongan persen maksimal 100.", "err");
    const cut = cutKind.value === "pct" ? Math.round(b * v / 100) : Math.round(v);
    const total = Math.max(0, b - cut);
    await savePrice(total, b, total === 0 ? "Pesanan jadi gratis." : `Harga akhir ${rupiah(total)} (potongan ${rupiah(b - total)}).`);
    cutVal.value = "";
  } }, "Terapkan potongan");
  const free = el("button", { class: "button btn-sm btn-free", type: "button", onclick: async () => {
    const b = base();
    await savePrice(0, b ?? null, "Pesanan digratiskan (Rp0).");
  } }, "Gratiskan");
  const restore = el("button", { class: "button button-outline btn-sm", type: "button", hidden: true, onclick: () => savePrice(r.original_amount, null, "Potongan dibatalkan, harga kembali normal.") }, "Batalkan potongan");
  const priceBox = el("div", { class: "span-2 price-box" },
    el("div", { class: "price-head" }, el("div", {}, el("span", { class: "field-label" }, "Harga akhir"), priceNow, priceNote)),
    el("div", { class: "price-controls" }, cutKind, cutVal, apply, free, restore), priceOut);
  const pay = select({ unpaid: "Belum bayar", proof_sent: "Pelanggan klik sudah bayar", paid: "Lunas" }, { "aria-label": "Status pembayaran" }); pay.value = r.payment_status || "unpaid";
  const result = input({ type: "url", value: r.result_url || "", maxlength: "300", placeholder: "https://… (link website jadi)" });
  const needed = input({ type: "date", value: r.needed_by || "" });
  const info = el("small", {}, `Add-on: ${(r.addons || []).join(", ") || "-"} · Estimasi awal: ${r.estimate_amount == null ? "-" : rupiah(r.estimate_amount)} · Kode referral: ${r.referral_code || "-"} · Telegram: ${r.telegram_chat_id ? "tersambung" + (r.telegram_user ? " (@" + r.telegram_user + ")" : "") : "belum"}`);
  supabase.from("orders").select("id", { count: "exact", head: true }).eq("referred_by", r.id).then(({ count }) => { if (count) info.textContent += ` (dipakai ${count} teman)`; });
  const waBox = el("div", { class: "wa-tpl" });
  const digits = String(r.customer_contact || "").replace(/\D/g, "").replace(/^0/, "62");
  getSettings().then(cfg => {
    let tpls = WA_DEFAULT;
    try { const t = JSON.parse(cfg.wa_templates || ""); if (Array.isArray(t) && t.length) tpls = t.filter(x => x && x.label && x.text).slice(0, 10); } catch {}
    const total = r.total_amount != null ? rupiah(r.total_amount) : r.estimate_amount != null ? rupiah(r.estimate_amount) + " (estimasi)" : "-";
    const fill = t => String(t.text).replace(/\{nama\}/g, r.customer_name).replace(/\{kode\}/g, r.order_code).replace(/\{total\}/g, total);
    const chan = r.contact_channel || "whatsapp";
    if (chan === "whatsapp") waBox.replaceChildren(...tpls.map(t => el("a", { class: "button button-outline btn-sm", target: "_blank", rel: "noopener noreferrer", href: `https://wa.me/${digits}?text=` + encodeURIComponent(fill(t)) }, t.label)));
    else waBox.replaceChildren(el("small", {}, "Pelanggan memesan lewat " + (chan === "telegram" ? "Telegram" : "Instagram") + ". Salin template lalu tempel di chat:"),
      ...tpls.map(t => el("button", { class: "button button-outline btn-sm", type: "button", onclick: async e => { try { await navigator.clipboard.writeText(fill(t)); e.target.textContent = "Tersalin ✓"; } catch { e.target.textContent = "Gagal menyalin"; } } }, t.label)),
      el("a", { class: "button button-outline btn-sm", target: "_blank", rel: "noopener noreferrer", href: chan === "telegram" ? `https://t.me/${r.customer_contact}` : `https://ig.me/m/${r.customer_contact}` }, chan === "telegram" ? "Buka Telegram ↗" : "Buka Instagram ↗"));
  });
  showPrice();
  host.replaceChildren(el("div", { class: "form-grid" },
    field("Nama", name), field("Kontak", contact), field("Harga normal / total (Rp)", amount, "Isi lalu Simpan perubahan, baru terapkan potongan"), field("Paket", el("input", { class: "field-input", value: r.package_name || "", disabled: true })),
    priceBox,
    el("div", { class: "span-2" }, field("Catatan", notes)),
    el("div", { class: "span-2" }, field("Kabar untuk pelanggan", note), r.promo_code ? el("small", {}, `Memakai kode promo ${r.promo_code}. Cek nilainya di tab Promo lalu terapkan potongan.`) : null),
    field("Pembayaran", pay), field("Dibutuhkan tanggal", needed),
    el("div", { class: "span-2" }, field("Link hasil (tampil di Cek pesanan + QR)", result), info),
    el("div", { class: "span-2" }, el("span", { class: "field-label" }, "Balas lewat WhatsApp"), waBox),
    el("div", { class: "span-2 row-actions" }, el("button", { class: "button button-primary btn-sm", type: "button", onclick: async () => {
      const total = amount.value === "" ? null : Number(amount.value);
      const changes = { customer_name: name.value.trim(), customer_contact: contact.value.trim(), total_amount: total, order_notes: notes.value.trim() || null, public_note: note.value.trim() || null, payment_status: pay.value, result_url: result.value.trim() || null, needed_by: needed.value || null };
      // total baru di atas harga normal (atau dikosongkan) berarti potongan lama tidak berlaku lagi
      if (r.original_amount != null && (total == null || total > r.original_amount)) changes.original_amount = null;
      const { error } = await supabase.from("orders").update(changes).eq("id", r.id);
      if (error) fail(out, error); else { notice(out, "Perubahan disimpan."); Object.assign(r, changes); showPrice(); }
    } }, "Simpan perubahan"), del),
    el("div", { class: "span-2" }, out),
    el("div", { class: "span-2" }, el("span", { class: "field-label" }, "Riwayat status"), hist)));
  const { data } = await supabase.from("order_events").select("status,created_at").eq("order_id", r.id).order("created_at", { ascending: false });
  hist.replaceChildren(...((data?.length ? data : [{ status: r.status, created_at: r.created_at }]).map(e => el("li", {}, `${STATUS[e.status] || e.status} · ${when(e.created_at)}`))));
}

/* ----- Promo ----- */
async function viewPromos(host) {
  const msg = el("div", { "aria-live": "polite" });
  const list = el("div", { class: "row-list" });
  const f = { code: input({ required: true, minlength: "3", maxlength: "32", pattern: "[A-Za-z0-9_\\-]{3,32}", class: "field-input upper", autocapitalize: "characters", placeholder: "ZVXFRIEND" }),
    type: select({ percent: "Persen (%)", fixed: "Potongan tetap (Rp)" }), value: input({ type: "number", min: "1", required: true }),
    until: input({ type: "date" }), max: input({ type: "number", min: "1", placeholder: "Tanpa batas" }), desc: input({ maxlength: "200" }),
    pub: input({ type: "checkbox", checked: true }) };
  const form = el("form", { class: "panel form-grid", onsubmit: async e => {
    e.preventDefault();
    const payload = { code: f.code.value.trim().toUpperCase(), discount_type: f.type.value, discount_value: Number(f.value.value), description: f.desc.value.trim() || null, max_redemptions: f.max.value ? Number(f.max.value) : null, valid_until: f.until.value ? new Date(f.until.value + "T23:59:59+07:00").toISOString() : null, is_public: f.pub.checked, active: true };
    const { error } = await supabase.from("promo_codes").insert(payload);
    if (error) return fail(msg, error.code === "23505" ? { message: "Kode itu sudah ada." } : error);
    e.target.reset(); f.pub.checked = true;
    notice(msg, payload.is_public ? "Kode promo dibuat. Pengumuman sistem terkirim otomatis ke semua pengunjung." : "Kode promo dibuat (privat, tidak diumumkan).");
    load();
  } }, field("Kode", f.code), field("Jenis diskon", f.type), field("Nilai", f.value), field("Berlaku sampai", f.until), field("Maks. pemakaian", f.max), field("Deskripsi singkat", f.desc),
    el("label", { class: "check span-2" }, f.pub, el("span", {}, "Umumkan ke publik (otomatis terkirim sebagai pengumuman sistem dan tampil di halaman Promo)")),
    el("div", { class: "span-2" }, el("button", { class: "button button-primary", type: "submit" }, "Buat kode promo")));

  async function load() {
    const { data, error } = await supabase.from("promo_codes").select("*").order("created_at", { ascending: false }).limit(200);
    if (error) return fail(msg, error);
    list.replaceChildren(...(data.length ? data.map(promoRow) : [el("p", { class: "promo-empty" }, "Belum ada kode promo.")]));
  }
  function promoRow(p) {
    const toggle = el("button", { class: "button button-outline btn-sm", type: "button", onclick: async () => {
      const { error } = await supabase.from("promo_codes").update({ active: !p.active }).eq("id", p.id);
      if (error) fail(msg, error); else load();
    } }, p.active ? "Nonaktifkan" : "Aktifkan");
    const del = el("button", { class: "button btn-sm btn-danger", type: "button" }, "Hapus");
    let armed = false;
    del.addEventListener("click", async () => {
      if (!armed) { armed = true; del.textContent = "Yakin?"; setTimeout(() => { armed = false; del.textContent = "Hapus"; }, 3500); return; }
      const { error } = await supabase.from("promo_codes").delete().eq("id", p.id);
      if (error) fail(msg, error); else load();
    });
    return el("article", { class: "row" }, el("div", { class: "row-main" },
      el("div", {}, el("strong", { class: "mono" }, p.code), el("span", {}, p.discount_type === "percent" ? `${p.discount_value}%` : rupiah(p.discount_value))),
      el("div", { class: "row-meta" }, el("span", { class: "chip" + (p.active ? " on" : "") }, p.active ? "Aktif" : "Nonaktif"), el("span", {}, p.is_public ? "Publik" : "Privat"), el("span", {}, `${p.redemption_count}${p.max_redemptions ? " / " + p.max_redemptions : ""} dipakai`), p.valid_until ? el("span", {}, "s.d. " + new Date(p.valid_until).toLocaleDateString("id-ID")) : null)),
      el("div", { class: "row-actions" }, toggle, del));
  }
  host.replaceChildren(form, msg, list); load();
}

/* ----- Pengumuman ----- */
async function viewAnnouncements(host) {
  const msg = el("div", { "aria-live": "polite" });
  const list = el("div", { class: "row-list" });
  const title = input({ required: true, maxlength: "80", placeholder: "Contoh: Libur Natal, pesanan tetap dilayani" });
  const body = el("textarea", { class: "field-input", rows: "3", maxlength: "300", placeholder: "Isi pengumuman (opsional)" });
  const life = select({ "": "Tanpa batas waktu", "1": "Hilang setelah 1 hari", "7": "Hilang setelah 7 hari", "30": "Hilang setelah 30 hari" });
  const form = el("form", { class: "panel form-grid", onsubmit: async e => {
    e.preventDefault();
    const days = Number(life.value);
    const { error } = await supabase.from("announcements").insert({ kind: "admin", source: "admin", title: title.value.trim(), body: body.value.trim() || null, expires_at: days ? new Date(Date.now() + days * 864e5).toISOString() : null });
    if (error) return fail(msg, error);
    e.target.reset(); notice(msg, "Pengumuman terkirim. Pengunjung yang sedang membuka situs langsung melihat notifikasinya."); load();
  } }, el("div", { class: "span-2" }, field("Judul", title)), el("div", { class: "span-2" }, field("Isi", body)), field("Masa tampil", life),
    el("div", { class: "span-2" }, el("button", { class: "button button-primary", type: "submit" }, "Luncurkan pengumuman")));
  async function load() {
    const { data, error } = await supabase.from("announcements").select("*").order("created_at", { ascending: false }).limit(100);
    if (error) return fail(msg, error);
    list.replaceChildren(...(data.length ? data.map(a => {
      const del = el("button", { class: "button btn-sm btn-danger", type: "button" }, "Hapus"); let armed = false;
      del.addEventListener("click", async () => {
        if (!armed) { armed = true; del.textContent = "Yakin?"; setTimeout(() => { armed = false; del.textContent = "Hapus"; }, 3500); return; }
        const { error: e } = await supabase.from("announcements").delete().eq("id", a.id);
        if (e) fail(msg, e); else load();
      });
      return el("article", { class: "row" }, el("div", { class: "row-main" }, el("div", {}, el("strong", {}, a.title), a.body ? el("span", {}, a.body) : null),
        el("div", { class: "row-meta" }, el("span", { class: "chip" }, a.source === "system" ? "Sistem" : "Admin"), el("span", {}, a.kind === "promo" ? "Promo" : "Pengumuman"), el("span", {}, when(a.created_at)), a.expires_at ? el("span", {}, "s.d. " + when(a.expires_at)) : null)), el("div", { class: "row-actions" }, del));
    }) : [el("p", { class: "promo-empty" }, "Belum ada pengumuman.")]));
  }
  host.replaceChildren(form, msg, list); load();
}


/* ----- Saran ----- */
const KIND = { saran: "Saran", kendala: "Kendala", ide: "Ide fitur" };
async function viewSuggestions(host) {
  const msg = el("div", { "aria-live": "polite" });
  const list = el("div", { class: "row-list" });
  const only = select({ "": "Semua", unread: "Belum dibaca" }, { "aria-label": "Filter saran" });
  let rows = [];
  const draw = () => {
    const shown = rows.filter(r => only.value !== "unread" || !r.is_read);
    list.replaceChildren(...(shown.length ? shown.map(row) : [el("p", { class: "promo-empty" }, "Belum ada saran.")]));
  };
  async function load() {
    const { data, error } = await supabase.from("suggestions").select("*").order("created_at", { ascending: false }).limit(200);
    if (error) return fail(msg, error);
    rows = data; draw();
  }
  function row(r) {
    const digits = (r.contact || "").replace(/\D/g, "").replace(/^0/, "62");
    const wa = digits.length >= 9 && !(r.contact || "").includes("@") ? el("a", { class: "button button-outline btn-sm", href: `https://wa.me/${digits}`, target: "_blank", rel: "noopener noreferrer" }, "Balas WhatsApp") : null;
    const read = el("button", { class: "button button-outline btn-sm", type: "button", onclick: async () => {
      const { error } = await supabase.from("suggestions").update({ is_read: !r.is_read }).eq("id", r.id);
      if (error) fail(msg, error); else { r.is_read = !r.is_read; draw(); }
    } }, r.is_read ? "Tandai belum dibaca" : "Tandai dibaca");
    const del = el("button", { class: "button btn-sm btn-danger", type: "button" }, "Hapus"); let armed = false;
    del.addEventListener("click", async () => {
      if (!armed) { armed = true; del.textContent = "Yakin?"; setTimeout(() => { armed = false; del.textContent = "Hapus"; }, 3500); return; }
      const { error } = await supabase.from("suggestions").delete().eq("id", r.id);
      if (error) fail(msg, error); else load();
    });
    return el("article", { class: "row" + (r.is_read ? "" : " unread") },
      el("div", { class: "row-main" },
        el("div", {}, el("strong", {}, r.name || "Tanpa nama"), el("span", { class: "chip" }, KIND[r.kind] || r.kind), r.is_read ? null : el("span", { class: "chip on" }, "Baru")),
        el("p", { class: "sug-text" }, r.message),
        el("div", { class: "row-meta" }, r.contact ? el("span", {}, r.contact) : el("span", {}, "Tanpa kontak"), el("span", {}, when(r.created_at)))),
      el("div", { class: "row-actions" }, wa, read, del));
  }
  only.addEventListener("change", draw);
  host.replaceChildren(el("div", { class: "toolbar" }, only), msg, list); load();
}

supabase.auth.onAuthStateChange(ev => { if (ev === "SIGNED_OUT") logoutBtn.hidden = true; });
route().catch(e => authCard("Tidak bisa memuat panel", e.message || "Periksa koneksi internet lalu muat ulang."));

/* ----- Konten: testimoni dan demo ----- */
async function viewKonten(host) {
  const msg = el("div", { "aria-live": "polite" }), tList = el("div", { class: "row-list" }), dList = el("div", { class: "row-list" });
  const tName = input({ maxlength: "60", required: true }), tBody = el("textarea", { class: "field-input", rows: "2", maxlength: "280", required: true }), tRate = select({ 5: "★★★★★", 4: "★★★★", 3: "★★★" });
  const THEMES = ["Sweet Bloom", "Lavender Note", "Blue Memories"];
  const dTheme = select(Object.fromEntries(THEMES.map(t => [t, t]))), dUrl = input({ type: "url", required: true, maxlength: "300", placeholder: "https://… (halaman demo)" });
  const load = async () => {
    const [t, d] = await Promise.all([supabase.from("testimonials").select("*").order("created_at", { ascending: false }), supabase.from("demos").select("*")]);
    if (t.error || d.error) return fail(msg, t.error || d.error);
    tList.replaceChildren(...(t.data.length ? t.data.map(x => el("article", { class: "row" }, el("div", { class: "row-main" }, el("div", {}, el("strong", {}, x.name), el("span", {}, "★".repeat(x.rating))), el("p", {}, x.body)),
      el("div", { class: "row-actions" },
        el("button", { class: "button button-outline btn-sm", type: "button", onclick: async () => { await supabase.from("testimonials").update({ is_public: !x.is_public }).eq("id", x.id); load(); } }, x.is_public ? "Sembunyikan" : "Tampilkan"),
        el("button", { class: "button btn-sm btn-danger", type: "button", onclick: async () => { await supabase.from("testimonials").delete().eq("id", x.id); load(); } }, "Hapus")))) : [el("p", { class: "promo-empty" }, "Belum ada testimoni.")]));
    dList.replaceChildren(...(d.data.length ? d.data.map(x => el("article", { class: "row" }, el("div", { class: "row-main" }, el("div", {}, el("strong", {}, x.theme), el("span", {}, x.url))),
      el("div", { class: "row-actions" }, el("button", { class: "button btn-sm btn-danger", type: "button", onclick: async () => { await supabase.from("demos").delete().eq("theme", x.theme); load(); } }, "Hapus")))) : [el("p", { class: "promo-empty" }, "Belum ada link demo.")]));
  };
  host.replaceChildren(msg,
    el("h3", {}, "Testimoni"), el("form", { class: "panel form-grid", onsubmit: async e => {
      e.preventDefault();
      const { error } = await supabase.from("testimonials").insert({ name: tName.value.trim(), body: tBody.value.trim(), rating: Number(tRate.value) });
      if (error) return fail(msg, error);
      e.target.reset(); notice(msg, "Testimoni ditambahkan. Tampil di beranda."); load();
    } }, field("Nama", tName), field("Bintang", tRate), el("div", { class: "span-2" }, field("Isi testimoni (5–280 karakter)", tBody)), el("button", { class: "button button-primary btn-sm", type: "submit" }, "Tambah")), tList,
    el("h3", {}, "Link demo template"), el("form", { class: "panel form-grid", onsubmit: async e => {
      e.preventDefault();
      const { error } = await supabase.from("demos").upsert({ theme: dTheme.value, url: dUrl.value.trim() });
      if (error) return fail(msg, { message: "Link demo harus diawali https://" });
      dUrl.value = ""; notice(msg, "Link demo disimpan. Tombol Lihat demo muncul di kartu template."); load();
    } }, field("Template", dTheme), field("URL demo", dUrl), el("button", { class: "button button-primary btn-sm", type: "submit" }, "Simpan")), dList);
  load();
}

/* ----- Pengaturan: harga, pembayaran, notifikasi, template WhatsApp ----- */
async function viewPengaturan(host) {
  const msg = el("div", { "aria-live": "polite" });
  const cfg = await getSettings(true);
  const NUM = [["price_basic", "Harga paket Basic (Rp)", 5000], ["price_interactive", "Harga paket Interactive (Rp)", 15000], ["price_custom", "Harga paket Custom (Rp)", 25000],
    ["addon_music", "Add-on musik (Rp)", 5000], ["addon_photos", "Add-on foto tambahan (Rp)", 3000], ["addon_domain", "Add-on domain khusus (Rp)", 25000], ["addon_rush", "Add-on pengerjaan kilat (Rp)", 10000], ["referral_percent", "Potongan referral (%)", 10]];
  const num = Object.fromEntries(NUM.map(([k, , d]) => [k, input({ type: "number", min: "0", max: k === "referral_percent" ? "90" : "100000000", step: "1", value: cfg[k] ?? d, required: true })]));
  const payInfo = el("textarea", { class: "field-input", rows: "4", maxlength: "600", placeholder: "Contoh: QRIS / DANA 08xx a.n. ... Kirim bukti ke WhatsApp admin." }, cfg.payment_info || "");
  const tgTok = input({ type: "password", autocomplete: "off", value: cfg.telegram_token || "", placeholder: "Token bot dari @BotFather" }), tgChat = input({ value: cfg.telegram_chat || "", placeholder: "Chat ID" });
  const tpl = el("textarea", { class: "field-input", rows: "6", maxlength: "3000", placeholder: "Kosongkan untuk memakai template bawaan" }, cfg.wa_templates || "");
  const chWa = input({ value: cfg.whatsapp || "", placeholder: "62812xxxxxxx" }), chBot = input({ value: cfg.telegram_bot || "", placeholder: "nama_bot (tanpa @)" }), chIg = input({ value: cfg.instagram_user || "", placeholder: "akun_instagram (tanpa @)" });
  host.replaceChildren(msg, el("form", { class: "panel form-grid", onsubmit: async e => {
    e.preventDefault();
    const wa = chWa.value.trim().replace(/\D/g, "").replace(/^0/, "62"), bot = chBot.value.trim().replace(/^@/, ""), ig = chIg.value.trim().replace(/^@/, "").replace(/^https?:\/\/(www\.)?instagram\.com\//, "").replace(/\/.*$/, "");
    if (wa && !/^62\d{8,13}$/.test(wa)) return notice(msg, "Nomor WhatsApp harus berformat 62812xxxxxxx.", "err");
    if (bot && !/^[A-Za-z0-9_]{5,32}$/.test(bot)) return notice(msg, "Username bot Telegram tidak valid (tanpa @, 5–32 huruf/angka/_).", "err");
    if (ig && !/^[A-Za-z0-9_.]{1,30}$/.test(ig)) return notice(msg, "Username Instagram tidak valid.", "err");
    if (tpl.value.trim()) { try { const t = JSON.parse(tpl.value); if (!Array.isArray(t) || t.some(x => !x?.label || !x?.text)) throw 0; } catch { return notice(msg, 'Template WhatsApp harus berformat JSON: [{"label":"...","text":"... {nama} {kode} {total}"}]', "err"); } }
    const rows = [...NUM.map(([k]) => ({ key: k, value: String(Math.max(0, Math.round(Number(num[k].value) || 0))) })),
      { key: "whatsapp", value: wa }, { key: "telegram_bot", value: bot }, { key: "instagram_user", value: ig },
      { key: "payment_info", value: payInfo.value.trim() }, { key: "telegram_token", value: tgTok.value.trim() }, { key: "telegram_chat", value: tgChat.value.trim() }, { key: "wa_templates", value: tpl.value.trim() }];
    const { error } = await supabase.from("settings").upsert(rows);
    if (error) return fail(msg, error);
    await getSettings(true); notice(msg, "Pengaturan disimpan.");
  } },
    ...NUM.map(([k, label]) => field(label, num[k])),
    field("Nomor WhatsApp toko", chWa, "Tombol WhatsApp setelah pesan."), field("Username bot Telegram", chBot, "Tombol Lanjut di Telegram (butuh fungsi telegram-webhook)."), field("Username Instagram resmi", chIg, "Tombol Kirim lewat Instagram (DM)."),
    el("div", { class: "span-2" }, field("Cara pembayaran (tampil di Cek pesanan)", payInfo)),
    field("Telegram bot token", tgTok, "Aktifkan ekstensi pg_net di Supabase (Database → Extensions)."), field("Telegram chat ID", tgChat, "Notifikasi pesanan baru dikirim ke sini."),
    el("div", { class: "span-2" }, field("Template balasan WhatsApp (JSON)", tpl, "Placeholder: {nama} {kode} {total}")),
    el("button", { class: "button button-primary btn-sm", type: "submit" }, "Simpan pengaturan")));
}

/* ----- Log aktivitas ----- */
async function viewLog(host) {
  const { data, error } = await supabase.from("audit_log").select("*").order("at", { ascending: false }).limit(200);
  if (error) { const d = el("div"); fail(d, error); return host.replaceChildren(d); }
  host.replaceChildren(el("p", { class: "page-note" }, "200 aktivitas terakhir pada pesanan."), ...(data.length ? data.map(x => el("article", { class: "row" }, el("div", { class: "row-main" },
    el("div", {}, el("strong", { class: "mono" }, x.order_code || "-"), el("span", {}, x.action)), el("div", { class: "row-meta" }, el("span", {}, x.actor), el("span", {}, when(x.at)), x.detail ? el("span", {}, x.detail) : null)))) : [el("p", { class: "promo-empty" }, "Belum ada aktivitas.")]));
}

/* ----- Event: kampanye berbatas waktu, tampil di badge navbar dan halaman Promo ----- */
async function viewEvents(host) {
  const msg = el("div", { "aria-live": "polite" }), list = el("div", { class: "row-list" });
  const pad = n => String(n).padStart(2, "0"), local = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const title = input({ maxlength: "80", required: true, placeholder: "Contoh: Promo Tahun Baru" });
  const desc = el("textarea", { class: "field-input", rows: "2", maxlength: "300", placeholder: "Penjelasan singkat (opsional)" });
  const starts = input({ type: "datetime-local", required: true, value: local(new Date()) });
  const ends = input({ type: "datetime-local", required: true, value: local(new Date(Date.now() + 7 * 864e5)) });
  const promo = select({ "": "Tanpa kode promo" });
  supabase.from("promo_codes").select("code").order("created_at", { ascending: false }).then(({ data }) => (data || []).forEach(p => promo.append(el("option", { value: p.code }, p.code))));
  const load = async () => {
    const { data, error } = await supabase.from("events").select("*").order("ends_at", { ascending: false }).limit(100);
    if (error) return fail(msg, { message: "Tabel event belum ada. Jalankan 010_events.sql di SQL Editor." });
    const now = Date.now();
    list.replaceChildren(...(data.length ? data.map(x => {
      const state = !x.active ? "Nonaktif" : new Date(x.ends_at) <= now ? "Berakhir" : new Date(x.starts_at) > now ? "Terjadwal" : "Berjalan";
      return el("article", { class: "row" }, el("div", { class: "row-main" },
        el("div", {}, el("strong", {}, x.title), el("span", { class: "chip" + (state === "Berjalan" ? " on" : "") }, state)),
        x.description ? el("p", {}, x.description) : null,
        el("div", { class: "row-meta" }, el("span", {}, when(x.starts_at) + " → " + when(x.ends_at)), x.promo_code ? el("span", {}, "Kode: " + x.promo_code) : null)),
        el("div", { class: "row-actions" },
          el("button", { class: "button button-outline btn-sm", type: "button", onclick: async () => { await supabase.from("events").update({ active: !x.active }).eq("id", x.id); load(); } }, x.active ? "Nonaktifkan" : "Aktifkan"),
          el("button", { class: "button btn-sm btn-danger", type: "button", onclick: async () => { if (!confirm("Hapus event ini?")) return; await supabase.from("events").delete().eq("id", x.id); load(); } }, "Hapus")));
    }) : [el("p", { class: "promo-empty" }, "Belum ada event.")]));
  };
  host.replaceChildren(msg, el("p", { class: "page-note" }, "Event yang sedang berjalan muncul sebagai badge \"Event\" di navbar dengan hitung mundur, dan di halaman Promo."),
    el("form", { class: "panel form-grid", onsubmit: async e => {
      e.preventDefault();
      const s = new Date(starts.value), en = new Date(ends.value);
      if (!(en > s)) return notice(msg, "Waktu selesai harus setelah waktu mulai.", "err");
      const { error } = await supabase.from("events").insert({ title: title.value.trim(), description: desc.value.trim() || null, starts_at: s.toISOString(), ends_at: en.toISOString(), promo_code: promo.value || null });
      if (error) return fail(msg, error);
      title.value = ""; desc.value = ""; notice(msg, "Event dibuat."); load();
    } }, field("Nama event", title), field("Kode promo terkait", promo), field("Mulai", starts), field("Selesai", ends), el("div", { class: "span-2" }, field("Deskripsi", desc)),
      el("button", { class: "button button-primary btn-sm", type: "submit" }, "Buat event")), list);
  load();
}
