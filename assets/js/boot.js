// Dijalankan sebelum halaman digambar: tema tersimpan (atau ikut sistem) dan splash sekali per sesi.
(function () {
  var root = document.documentElement;
  try {
    var theme = localStorage.getItem("zvx-theme");
    if (theme !== "light" && theme !== "dark") theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    root.dataset.theme = theme;
    if (localStorage.getItem("zvx-motion") === "on") root.classList.add("motion-on");
    if (sessionStorage.getItem("zvx-splash")) root.classList.add("no-splash");
    else sessionStorage.setItem("zvx-splash", "1");
  } catch (e) { root.dataset.theme = "light"; root.classList.add("no-splash"); }
})();
