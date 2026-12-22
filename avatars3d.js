/* Small, dependency-free WebGL toy avatars. One renderer is shared by all cards. */
(() => {
  "use strict";
  let gl, surface, program, meshes, locations, failed = false;
  let activePose = null, headEnabled = false;
  const colors = new Map(), previews = new Map();
  function rgb(hex) {
    if (!colors.has(hex)) {
      const n = parseInt(hex.replace("#", ""), 16);
      colors.set(hex, [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]);
    }
    return colors.get(hex);
  }
  function mesh(positions, normals, indices) {
    const buffer = (target, data) => {
      const b = gl.createBuffer();
      gl.bindBuffer(target, b);
      gl.bufferData(target, data, gl.STATIC_DRAW);
      return b;
    };
    return {
      p: buffer(gl.ARRAY_BUFFER, new Float32Array(positions)),
      n: buffer(gl.ARRAY_BUFFER, new Float32Array(normals)),
      i: buffer(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices)),
      count: indices.length
    };
  }
  function surfaceMesh(kind) {
    const p = [], n = [], ix = [], rows = 18, cols = 28;
    const power = (x, e) => Math.sign(x) * Math.pow(Math.abs(x), e);
    for (let y = 0; y <= rows; y++) {
      const lat = -Math.PI / 2 + Math.PI * y / rows;
      for (let x = 0; x <= cols; x++) {
        const lon = 2 * Math.PI * x / cols;
        const v = [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
        if (kind === "box") {
          const q = v.map(a => power(a, .32));
          p.push(...q);
          const normal = q.map(a => power(a, 5.25));
          const len = Math.hypot(...normal) || 1;
          n.push(...normal.map(a => a / len));
        } else {
          p.push(...v);
          n.push(...v);
        }
        if (y < rows && x < cols) {
          const a = y * (cols + 1) + x, b = a + cols + 1;
          ix.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
    return mesh(p, n, ix);
  }
  function init() {
    if (gl) return true;
    if (failed) return false;
    try {
      surface = document.createElement("canvas");
      surface.width = surface.height = 256;
      gl = surface.getContext("webgl", { alpha: true, antialias: true, preserveDrawingBuffer: true });
      if (!gl) throw new Error("WebGL unavailable");
      const compile = (type, source) => {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
        return shader;
      };
      const vertex = compile(gl.VERTEX_SHADER, `
        attribute vec3 a_position;
        attribute vec3 a_normal;
        uniform mat4 u_model;
        uniform mat3 u_normal;
        uniform mat3 u_view;
        varying vec3 v_normal;
        varying vec3 v_position;
        void main() {
          vec3 p = u_view * (u_model * vec4(a_position, 1.0)).xyz;
          v_position = p;
          v_normal = normalize(u_view * u_normal * a_normal);
          gl_Position = vec4(p.x * .76, p.y * .76, -p.z * .22, 1.0 - p.z * .08);
        }`);
      const fragment = compile(gl.FRAGMENT_SHADER, `
        precision mediump float;
        uniform vec3 u_color;
        varying vec3 v_normal;
        varying vec3 v_position;
        void main() {
          vec3 n = normalize(v_normal);
          vec3 light = normalize(vec3(-.55, .85, 1.0));
          float diffuse = max(dot(n, light), 0.0);
          float rim = pow(1.0 - max(n.z, 0.0), 2.5);
          float shine = pow(max(dot(n, normalize(light + vec3(0.,0.,1.))), 0.0), 28.0);
          vec3 col = u_color * (.48 + .57 * diffuse) + vec3(.10,.14,.22) * rim + .16 * shine;
          gl_FragColor = vec4(col, 1.0);
        }`);
      program = gl.createProgram();
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      locations = {};
      for (const key of ["model", "normal", "view", "color"])
        locations[key] = gl.getUniformLocation(program, "u_" + key);
      locations.position = gl.getAttribLocation(program, "a_position");
      locations.vertexNormal = gl.getAttribLocation(program, "a_normal");
      gl.enableVertexAttribArray(locations.position);
      gl.enableVertexAttribArray(locations.vertexNormal);
      gl.enable(gl.DEPTH_TEST);
      meshes = { sphere: surfaceMesh("sphere"), box: surfaceMesh("box") };
      return true;
    } catch (err) {
      failed = true;
      gl = null;
      return false;
    }
  }
  function rotate(v, r) {
    let [x, y, z] = v;
    let c = Math.cos(r[0]), s = Math.sin(r[0]);
    [y, z] = [y*c-z*s, y*s+z*c];
    c = Math.cos(r[1]); s = Math.sin(r[1]);
    [x, z] = [x*c+z*s, -x*s+z*c];
    c = Math.cos(r[2]); s = Math.sin(r[2]);
    [x, y] = [x*c-y*s, x*s+y*c];
    return [x,y,z];
  }
  function shape(kind, pos, scale, color, rotation = [0,0,0]) {
    let axes = [[1,0,0],[0,1,0],[0,0,1]].map(v => rotate(v, rotation));
    if (activePose) {
      if (headEnabled && pos[1] > .10) {
        const turn = [activePose.headPitch || 0, activePose.headYaw || 0, activePose.headRoll || 0];
        const p = rotate([pos[0],pos[1]-.08,pos[2]],turn);
        pos = [p[0],p[1]+.08,p[2]];
        axes = axes.map(axis=>rotate(axis,turn));
      }
      pos = [pos[0],pos[1]+(activePose.lift || 0),pos[2]];
    }
    const model = new Float32Array([
      ...axes[0].map(v => v*scale[0]),0,
      ...axes[1].map(v => v*scale[1]),0,
      ...axes[2].map(v => v*scale[2]),0,
      ...pos,1
    ]);
    const normal = new Float32Array(axes.flatMap((axis,i) => axis.map(v => v / scale[i])));
    gl.uniformMatrix4fv(locations.model, false, model);
    gl.uniformMatrix3fv(locations.normal, false, normal);
    gl.uniform3fv(locations.color, rgb(color));
    const m = meshes[kind];
    gl.bindBuffer(gl.ARRAY_BUFFER, m.p);
    gl.vertexAttribPointer(locations.position, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.n);
    gl.vertexAttribPointer(locations.vertexNormal, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.i);
    gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
  }
  const ball = (p,s,c,r) => shape("sphere",p,s,c,r);
  const box = (p,s,c,r) => shape("box",p,s,c,r);
  function smile(y, z, color, width = .13) {
    const mood = activePose && activePose.mood === "wrong" ? -1 : 1;
    for (let i=0;i<=10;i++) {
      const t = i/5-1;
      ball([t*width,y+mood*.065*t*t,z-.025*t*t],[.027,.023,.025],color);
    }
  }
  function humanFace(skin, cheek) {
    ball([0,.49,.13],[.44,.48,.39],skin);
    const eyeOpen = activePose ? Math.max(.08,activePose.eyeOpen ?? 1) : 1;
    const sad = activePose && activePose.mood === "wrong";
    for (const side of [-1,1]) {
      ball([side*.185,.52,.468],[.069,.097*eyeOpen,.049],"#fff3e6");
      ball([side*.185,.515,.507],[.043,.072*eyeOpen,.032],"#302437");
      ball([side*.185-.012,.515+.035*eyeOpen,.53],[.014,.019*eyeOpen,.012],"#ffffff");
      ball([side*.285,.36,.415],[.085,.039,.038],cheek);
      ball([side*.18,.665,.455],[.094,.024,.035],"#4a3030",[0,0,side*(sad?-.32:.1)]);
    }
    ball([0,.425,.51],[.057,.063,.062],skin);
    smile(.28,.457,"#713938",.12);
  }
  function body(outfit, trim, hands) {
    headEnabled = false;
    // Shoes, legs, body, sleeves and hands.
    for (const side of [-1,1]) {
      ball([side*.20,-.84,.015],[.14,.27,.15],outfit);
      box([side*.20,-1.025,.12],[.18,.105,.27],"#f1e9dc");
      ball([side*.20,-.99,.13],[.17,.09,.24],trim);
      const raise = activePose ? (activePose.arms || 0) : 0;
      const angle = .48 + raise * 2.05;
      const shoulder = [side*.36,-.18,.02];
      ball([shoulder[0]+side*Math.sin(angle)*.21,shoulder[1]-Math.cos(angle)*.21,.02],
        [.145,.30,.16],outfit,[0,0,side*angle]);
      ball([shoulder[0]+side*Math.sin(angle)*.44,shoulder[1]-Math.cos(angle)*.44,.08],
        [.13,.145,.14],hands);
    }
    ball([0,-.38,.015],[.43,.46,.29],outfit);
    headEnabled = true;
  }
  function draw(id) {
    if (id === "titut" || id === "kekeyi") {
      const isTitut = id === "titut";
      const cloth = isTitut ? "#e5e9f8" : "#268caa";
      const edge = isTitut ? "#aab8dc" : "#135f83";
      const skin = isTitut ? "#a86240" : "#b87650";
      body(cloth,edge,skin);
      ball([0,.41,.035],[.57,.64,.45],edge);
      ball([0,.43,.07],[.55,.61,.44],cloth);
      // Draped scarf across the shoulders.
      ball([0,-.025,.17],[.43,.25,.27],cloth);
      humanFace(skin,"#d58b73");
      if (!isTitut) {
        ball([-.32,-.24,.265],[.10,.20,.055],"#e3a85b",[0,0,-.4]);
        ball([.31,-.23,.265],[.10,.19,.055],"#db7780",[0,0,.4]);
      }
    } else if (id === "windah") {
      body("#353949","#565e77","#c98b69");
      ball([0,.05,-.16],[.48,.28,.26],"#50586a");
      humanFace("#c98b69","#d68a77");
      ball([0,.82,.08],[.47,.24,.41],"#252331");
      for (let i=0;i<6;i++)
        ball([-.33+i*.13,.82+i*.012,.32],[.15,.13,.14],"#302b36",[0,0,-.5]);
      for (const s of [-1,1]) ball([s*.40,.60,.15],[.09,.20,.19],"#302b36");
      for (const s of [-1,1]) ball([s*.11,-.13,.28],[.018,.19,.018],"#adb1c4");
    } else if (id === "kucing") {
      body("#e9ddc9","#af6853","#f1e7d9");
      ball([0,.47,.10],[.50,.46,.40],"#e9dfcd");
      const eyeOpen = activePose ? Math.max(.08,activePose.eyeOpen ?? 1) : 1;
      for (const s of [-1,1]) {
        ball([s*.35,.79,.02],[.14,.25,.13],"#e9dfcd",[0,0,-s*.42]);
        ball([s*.35,.81,.105],[.075,.15,.055],"#c48a82",[0,0,-s*.42]);
        ball([s*.20,.51,.438],[.092,.066*eyeOpen,.047],"#586948");
        ball([s*.20,.51,.477],[.028,.06*eyeOpen,.02],"#25262a");
        ball([s*.11,.34,.443],[.12,.095,.10],"#f6e8d7");
      }
      ball([0,.39,.53],[.065,.045,.045],"#bc7d82");
      for (const s of [-1,1]) for(let i=0;i<3;i++)
        ball([s*.34,.32+i*.043,.40],[.17,.009,.012],"#877c71",[0,0,s*(i-1)*.12]);
      // Folded red and gold headdress.
      ball([0,.84,.01],[.51,.13,.35],"#812d41");
      for (const s of [-1,1]) {
        ball([s*.34,.92,.01],[.31,.13,.28],"#902f46",[0,0,s*.48]);
        for (let i=0;i<4;i++)
          ball([s*(.19+i*.095),.88+i*.042,.24-i*.022],[.04,.033,.024],"#e4ad56");
      }
    } else if (id === "spons") {
      body("#313846","#626b7a","#e8bf32");
      box([0,.48,.05],[.49,.48,.35],"#f3cd32");
      for (const [x,y] of [[-.39,.73],[.38,.69],[-.40,.36],[.35,.25],[-.22,.12],[.05,.84]])
        ball([x,y,.34],[.055,.07,.035],"#c29821");
      const eyeOpen = activePose ? Math.max(.08,activePose.eyeOpen ?? 1) : 1;
      for (const s of [-1,1]) {
        ball([s*.18,.55,.365],[.17,.19*eyeOpen,.11],"#fff5e3");
        ball([s*.18,.55,.46],[.09,.12*eyeOpen,.052],"#499fc1");
        ball([s*.18,.55,.498],[.048,.075*eyeOpen,.033],"#252535");
        ball([s*.18-.023,.55+.04*eyeOpen,.522],[.018,.022*eyeOpen,.014],"#ffffff");
      }
      ball([0,.40,.43],[.065,.09,.07],"#d5a725");
      smile(.24,.40,"#765121",.15);
      box([-.062,.23,.433],[.052,.067,.035],"#fff0cf");
      box([.062,.23,.433],[.052,.067,.035],"#fff0cf");
      ball([0,.88,-.15],[.53,.19,.38],"#394353");
    }
  }
  window.TebakAvatars3D = {
    render(canvas, id, yaw = 0, portrait = false, pose = null) {
      if (!init()) return false;
      try {
        if (!pose && yaw === 0 && previews.has(id)) {
          const ctx = canvas.getContext("2d"), preview = previews.get(id);
          ctx.clearRect(0,0,canvas.width,canvas.height);
          if (portrait) ctx.drawImage(preview,62,12,132,132,0,0,canvas.width,canvas.height);
          else ctx.drawImage(preview,0,0,canvas.width,canvas.height);
          return true;
        }
        gl.viewport(0,0,256,256);
        gl.clearColor(0,0,0,0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        const r = [.035, yaw, 0];
        const view = new Float32Array([[1,0,0],[0,1,0],[0,0,1]].flatMap(v=>rotate(v,r)));
        gl.uniformMatrix3fv(locations.view,false,view);
        activePose = null;
        headEnabled = false;
        ball([0,-1.15,0],[.66,.065,.45],"#8495c4");
        activePose = pose;
        draw(id);
        activePose = null;
        if (!pose && yaw === 0) {
          const preview = document.createElement("canvas");
          preview.width = preview.height = 256;
          preview.getContext("2d").drawImage(surface,0,0);
          previews.set(id,preview);
        }
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0,0,canvas.width,canvas.height);
        if (portrait) ctx.drawImage(surface,62,12,132,132,0,0,canvas.width,canvas.height);
        else ctx.drawImage(surface,0,0,canvas.width,canvas.height);
        return true;
      } catch (err) { return false; }
    }
  };
})();
