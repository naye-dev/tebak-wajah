const fs = require("node:fs");
const path = require("node:path");
const output = path.join(__dirname, "site");
fs.mkdirSync(output, { recursive: true });
for (const file of ["index.html", "hub.css", "hub.js", "round-ui.js", "round-ui.css", "round-realtime.js", "qrcode.js", "THIRD-PARTY-LICENSES.txt", "frogs-logo.png", "frogs-mascot.svg", "detective-mascot.svg", "detective-card.svg", "tebak-wajah.html", "style.css",
  "script.js", "host-lobby.css", "projector-board.css", "frogs-header.js", "frogs-header.css", "frogs-favicon.svg", "supabase-config.js"]) {
  fs.copyFileSync(path.join(__dirname, file), path.join(output, file));
}

function copyDirectory(source, destination) {
  if (!fs.existsSync(source)) return;
  fs.mkdirSync(destination, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (entry.isDirectory()) copyDirectory(from, to);
    else if (entry.isFile()) fs.copyFileSync(from, to);
  }
}

copyDirectory(path.join(__dirname, "sounds"), path.join(output, "sounds"));
