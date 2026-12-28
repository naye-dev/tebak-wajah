const test = require("node:test");
const assert = require("node:assert/strict");
const qrcode = require("../qrcode.js");

test("room invite produces a QR matrix with finder patterns", () => {
  const qr = qrcode(0, "M");
  qr.addData("https://example.workers.dev/tebak-wajah?room=ABC123");
  qr.make();
  const size = qr.getModuleCount();
  assert.ok(size >= 21 && (size - 21) % 4 === 0);
  for (const [row, col] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
    assert.equal(qr.isDark(row, col), true);
    assert.equal(qr.isDark(row + 1, col + 1), false);
    assert.equal(qr.isDark(row + 3, col + 3), true);
  }
});
