const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(require("node:path").join(__dirname, "../avatars3d.js"), "utf8");

function createRenderer(webgl) {
  let draws = 0;
  const checkMatrix = (_, __, values) => {
    assert.ok(Array.from(values).every(Number.isFinite));
  };
  const gl = new Proxy({
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getAttribLocation: () => 0,
    uniformMatrix3fv: checkMatrix,
    uniformMatrix4fv: checkMatrix,
    drawElements: () => { draws++; }
  }, {
    get(target, key) {
      if (key in target) return target[key];
      if (/^[A-Z_]+$/.test(key)) return key;
      return () => ({});
    }
  });
  function canvas() {
    return {
      width: 256, height: 256,
      getContext: type => type === "webgl" ? (webgl ? gl : null) : {
        clearRect() {}, drawImage() {}
      }
    };
  }
  const context = { window: {}, document: { createElement: canvas } };
  vm.runInNewContext(source, context);
  return { api: context.window.TebakAvatars3D, canvas, draws: () => draws };
}

test("all five avatars render and reuse their front previews", () => {
  const r = createRenderer(true);
  for (const id of ["titut", "kekeyi", "windah", "kucing", "spons"]) {
    assert.equal(r.api.render(r.canvas(), id), true);
    const count = r.draws();
    assert.equal(r.api.render(r.canvas(), id, 0, true), true);
    assert.equal(r.draws(), count);
    assert.equal(r.api.render(r.canvas(), id, .6), true);
    assert.ok(r.draws() > count);
  }
});

test("unavailable WebGL permits the photo fallback", () => {
  const r = createRenderer(false);
  assert.equal(r.api.render(r.canvas(), "titut"), false);
});

test("animated poses do not replace the cached front preview", () => {
  const r = createRenderer(true);
  assert.equal(r.api.render(r.canvas(), "windah"), true);
  const before = r.draws();
  assert.equal(r.api.render(r.canvas(), "windah", 0, false, {
    mood: "wrong", headYaw: .5, headPitch: .1, arms: -.1, eyeOpen: .2
  }), true);
  assert.ok(r.draws() > before);
  const after = r.draws();
  assert.equal(r.api.render(r.canvas(), "windah"), true);
  assert.equal(r.draws(), after);
});
