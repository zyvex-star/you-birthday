import { supabase } from "./supabase.js";

const form = document.querySelector("#lookup-form"), message = document.querySelector("#lookup-message"), out = document.querySelector("#lookup-result");
const STATUS = { pending: "Menunggu konfirmasi", confirmed: "Dikonfirmasi", in_progress: "Sedang dikerjakan", completed: "Selesai", cancelled: "Dibatalkan" };
const add = (tag, text) => { const n = document.createElement(tag); n.textContent = text; out.append(n); return n; };
form.elements.order.value = location.hash.slice(1, 21);

form.addEventListener("submit", async event => {
  event.preventDefault();
  out.hidden = true;
  message.textContent = "Mencari…";
  const { data, error } = await supabase.rpc("lookup_order", { p_code: form.elements.order.value, p_contact: form.elements.contact.value });
  if (error || !data.ok) { message.textContent = data?.error || "Belum bisa memuat. Coba lagi atau hubungi admin."; return; }
  message.textContent = "";
  out.replaceChildren();
  add("h2", STATUS[data.status]);
  add("p", data.total == null ? "Harga menunggu konfirmasi admin." : "Total: Rp" + data.total.toLocaleString("id-ID"));
  if (data.note) add("p", "Kabar dari admin: " + data.note);
  const list = add("ol", "");
  list.className = "history";
  data.history.forEach(h => { const li = document.createElement("li"); li.textContent = `${STATUS[h.status]} · ${new Date(h.at).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}`; list.append(li); });
  out.hidden = false;
});
