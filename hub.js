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

// Draw the detective directly on canvas so it stays sharp at any pixel ratio.
(() => {
  const canvas = document.getElementById("detectiveCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  function draw() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const scale = Math.min(canvas.width / 300, canvas.height / 175);
    ctx.setTransform(scale, 0, 0, scale, (canvas.width - 300 * scale) / 2, canvas.height - 175 * scale);
    function gradient(x, y, w, h, colors) {
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
      return g;
    }
    function ellipse(x, y, rx, ry, fill) {
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    }
    function shape(path, fill, stroke, width = 1) {
      const p = new Path2D(path);
      ctx.fillStyle = fill;
      ctx.fill(p);
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = width;
        ctx.lineJoin = "round";
        ctx.stroke(p);
      }
    }
    const coat = gradient(65, 110, 110, 70, ["#efd5a6", "#bd905a", "#795333"]);
    const hat = gradient(75, 35, 80, 45, ["#ffe4b3", "#c3955c", "#795131"]);
    const shell = gradient(70, 64, 95, 58, ["#ffffff", "#d1f4ff", "#64b2d3"]);
    const blue = gradient(110, 95, 65, 70, ["#71e4ff", "#00aeef", "#006ca8"]);
    // Coat and lapels extend naturally to the bottom of the card artwork.
    shape("M65 175 Q69 133 100 123 L145 123 Q175 134 181 175Z", coat, "#89613e");
    shape("M96 126 L121 169 L146 126Z", "#e9f8ff");
    shape("M120 132 L112 142 L122 163 L130 142Z", blue);
    shape("M94 124 L83 140 L101 145 L95 154 L121 171 L105 126Z M147 124 L160 140 L143 146 L148 154 L123 171 L139 126Z", hat, "#997246");
    // Rotor housings and face.
    shape("M79 87 L54 74 L50 82 L80 98 M156 85 L179 73 L184 81 L159 98Z", shell);
    ellipse(50, 78, 12, 7, blue);
    ellipse(182, 77, 12, 7, blue);
    ellipse(50, 72, 23, 3, "#62d6f4");
    ellipse(182, 71, 23, 3, "#62d6f4");
    shape("M74 88 Q74 63 96 60 L140 60 Q164 63 165 89 L162 108 Q157 128 121 130 Q81 129 77 109Z", shell, "#63a9c6", 2);
    shape("M80 106 Q119 120 161 105 L157 116 Q122 141 83 116Z", blue);
    shape("M83 86 Q86 72 104 71 L139 71 Q157 73 157 89 L154 103 Q148 113 119 113 Q87 112 84 101Z",
      gradient(85, 72, 65, 40, ["#265b79", "#0a273e"]));
    ellipse(104, 91, 8, 11, blue);
    ellipse(138, 91, 8, 11, blue);
    ellipse(102, 87, 3, 4, "#e8ffff");
    ellipse(136, 87, 3, 4, "#e8ffff");
    shape("M114 103 Q122 110 130 102 L129 105 Q121 112 114 105Z", "#6aeaff");
    // Deerstalker hat.
    shape("M80 72 Q82 44 113 39 Q145 35 158 70Z", hat, "#92663b", 2);
    shape("M111 40 Q99 52 98 68 L100 69 Q100 53 113 40Z M114 40 Q133 50 141 68 L143 68 Q134 48 114 40Z", "#987044");
    shape("M80 67 Q120 59 159 67 L162 75 Q121 69 78 77Z", "#735037");
    shape("M81 72 Q64 73 59 81 Q74 86 93 75Z M156 71 Q170 72 177 80 Q165 85 151 75Z", hat);
    ellipse(113, 38, 7, 3, "#94673e");
    // Sleeve, glove and magnifier rise above the placeholder.
    shape("M157 144 Q176 153 189 132 L202 140 Q186 171 161 162Z", coat, "#805b38", 2);
    shape("M190 136 L207 108 Q210 104 215 108 L219 112 L200 142Z",
      gradient(190, 110, 27, 32, ["#68ddff", "#006993"]), "#075b80", 2);
    ellipse(194, 136, 12, 11, blue);
    shape("M187 135 Q188 124 194 124 L200 128 Q207 127 207 132 Q205 141 198 143Z", shell, "#4f9fbe");
    const glass = ctx.createRadialGradient(220, 31, 2, 233, 48, 27);
    glass.addColorStop(0, "#f2ffff");
    glass.addColorStop(.55, "#a3eaff");
    glass.addColorStop(1, "#3db7df");
    ellipse(232, 48, 31, 31, "#086e9b");
    ellipse(230, 45, 29, 29, blue);
    ellipse(230, 45, 23, 23, glass);
    shape("M211 44 Q214 27 230 25 L232 28 Q217 30 214 45Z", "#eaffff");
    ellipse(242, 55, 3, 3, "#d8faff");
  }
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(draw).observe(canvas);
  else window.addEventListener("resize", draw);
  draw();
})();
