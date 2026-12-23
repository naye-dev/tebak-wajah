const fs = require("node:fs");
const path = require("node:path");
const output = path.join(__dirname, "site");
fs.mkdirSync(output, { recursive: true });
for (const file of ["index.html", "hub.css", "hub.js", "round-ui.js", "round-ui.css", "round-realtime.js", "frogs-logo.png", "frogs-mascot.svg", "detective-mascot.svg", "tebak-wajah.html", "style.css",
  "script.js", "avatars3d.js", "supabase-config.js"]) {
  fs.copyFileSync(path.join(__dirname, file), path.join(output, file));
}
fs.mkdirSync(path.join(output, "karakter"), { recursive: true });
for (const id of ["titut", "kekeyi", "windah", "kucing", "spons"]) {
  fs.copyFileSync(path.join(__dirname, "karakter", id + ".png"),
    path.join(output, "karakter", id + ".png"));
}
