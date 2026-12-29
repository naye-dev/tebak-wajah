const fs = require("node:fs");
const path = require("node:path");
const output = path.join(__dirname, "site");
fs.mkdirSync(output, { recursive: true });
for (const file of ["index.html", "hub.css", "hub.js", "game1-design.html", "game1-design.css", "game1-classic.html", "game1-classic.css", "game1.html", "game1.css", "game1.js", "round-ui.js", "round-ui.css", "round-realtime.js", "qrcode.js", "THIRD-PARTY-LICENSES.txt", "frogs-logo.png", "frogs-mascot.svg", "detective-mascot.svg", "detective-card.svg", "tebak-wajah.html", "style.css",
  "script.js", "host-lobby.css", "projector-board.css", "frogs-header.js", "frogs-header.css", "frogs-favicon.svg", "supabase-config.js"]) {
  fs.copyFileSync(path.join(__dirname, file), path.join(output, file));
}
