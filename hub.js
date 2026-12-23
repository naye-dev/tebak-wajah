(() => {
  "use strict";
  const button = document.getElementById("mascotInteract");
  const bubble = document.getElementById("mascotMessage");
  if (!button || !bubble) return;
  const messages = [
    "Halo! Selamat datang di Frogs Play!",
    "Siap untuk Kick Off 2027? Pilih game di Game Arena.",
    "Di Tebak Wajah, Host membuat lobby lalu membagikan kode room.",
    "Peserta bisa masuk dengan kode room dari Host.",
    "Dua game lainnya sedang disiapkan. Sampai jumpa di arena!"
  ];
  let index = 0;
  button.addEventListener("click", () => {
    bubble.textContent = messages[index];
    bubble.classList.add("visible");
    index = (index + 1) % messages.length;
    button.classList.remove("reacting");
    void button.offsetWidth;
    button.classList.add("reacting");
  });
  button.addEventListener("animationend", event => {
    if (event.animationName === "mascot-reaction") button.classList.remove("reacting");
  });
})();
