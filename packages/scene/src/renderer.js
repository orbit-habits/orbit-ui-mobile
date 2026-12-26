// A small WebGL 2 renderer for drawings: five programs, solids with a position and a normal, and no light, texture or shadow map.
// The renderer of three is a large script and a heavy cost for the JS thread of a phone, and the scenes use none of what makes it
// large. The same file draws on a canvas and on an expo-gl view.
import { Matrix4, Thing, Vector3 } from "./space.js";

/** The axes of a drawing on the page: right, up, and the way to the eye. `centre` is its middle in view space. */
const pageAxes = /* glsl */ `
  mat3 pageAxes(vec3 centre) {
    vec3 near = normalize(-centre);
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), near));
    return mat3(right, cross(near, right), near);
  }`;
const place = "gl_Position = projection * modelView * vec4(position, 1.0);";

const PROGRAMS = {
  // A plain colour and one darker tone on the side away from the light, with a clean edge between them. The light belongs to the
  // page, so a drawing has the same shade in each corner of the frame.
  paint: {
    ink: { tone: [0, 3], edge: [3, 1], shade: [4, 3], opacity: [7, 1] },
    vertex: `
      out vec3 vSide;
      ${pageAxes}
      void main() {
        mat3 m = mat3(modelView);
        vec3 side = mat3(cross(m[1], m[2]), cross(m[2], m[0]), cross(m[0], m[1])) * normal;
        vSide = side * pageAxes(modelView[3].xyz);
        ${place}
      }`,
    fragment: `
      in vec3 vSide;
      void main() {
        vec3 side = normalize(vSide) * (gl_FrontFacing ? 1.0 : -1.0);
        float lit = dot(side, normalize(vec3(-0.46, 0.62, 0.64)));
        ink = vec4(mix(shade, tone, smoothstep(edge - 0.02, edge + 0.02, lit)), opacity);
      }`,
  },
  flat: {
    ink: { tone: [0, 3] },
    vertex: `void main() { ${place} }`,
    fragment: "void main() { ink = vec4(tone, 1.0); }",
  },
  // One eye of Orbit: a line with a round brush that lies on the ball. A pill, a blink and a happy arc are the same points with
  // another line, so the processor sends three small values for each eye and moves no point. position: the way along the line, the
  // way out from its middle. normal: the turn of the brush at this point.
  eye: {
    ink: { tone: [0, 3], line: [4, 4], brush: [8, 2], press: [12, 4] },
    vertex: `
      vec2 along(float s) {
        return line.xy + vec2((2.0 * s - 1.0) * line.z, (1.0 - 2.0 * s) * line.w + 2.0 * s * (1.0 - s) * brush.x);
      }
      void main() {
        float s = position.x;
        float out1 = position.y;
        vec2 way = normalize(along(min(1.0, s + 0.02)) - along(max(0.0, s - 0.02)));
        vec2 side = vec2(way.x * normal.x - way.y * normal.y, way.x * normal.y + way.y * normal.x);
        vec2 at = clamp(press.zw + (along(s) + side * brush.y * out1 - press.zw) * press.xy, -0.97, 0.97);
        float up = 1.002 + 0.022 * sqrt(max(0.0, 1.0 - out1 * out1)) - (out1 > 0.999 ? 0.014 : 0.0);
        vec3 ball = normalize(vec3(at, sqrt(max(0.02, 1.0 - dot(at, at))))) * up;
        gl_Position = projection * modelView * vec4(ball, 1.0);
      }`,
    fragment: "void main() { ink = vec4(tone, 1.0); }",
  },
  // A soft shadow under a thing that stands.
  ground: {
    ink: { reach: [0, 2], opacity: [2, 1] },
    vertex: `out vec2 vAt; void main() { vAt = position.xy; ${place} }`,
    fragment: `
      in vec2 vAt;
      void main() { ink = vec4(vec3(0.0), opacity * pow(max(0.0, 1.0 - length(vAt / reach)), 1.6)); }`,
  },
  // The tone that the ring of Orbit leaves on the planet: the ring again, a little lower, and only where the planet is. Its outer
  // edge goes out by `reach`, so the planet under the ring has one tone and no light gap at any tilt. The planet can be flat, tall
  // and leaned, so the ray from the eye meets it in the space where it is a ball again.
  ringShade: {
    view: true,
    ink: { planet: [0, 4], shade: [4, 3], squash: [7, 1], lean: [8, 2], reach: [10, 2] },
    vertex: `
      uniform mat4 view;
      flat out vec3 vEye;
      out vec3 vWay;
      ${pageAxes}
      vec3 ball(vec3 seen) {
        vec3 at = seen * mat3(view);
        at.xy = vec2(dot(at.xy, lean), at.y * lean.x - at.x * lean.y);
        float side = sqrt(squash);
        return at * vec3(side, 1.0 / squash, side);
      }
      void main() {
        vec3 at = position;
        at.xz *= 1.0 + reach.y * max(0.0, length(at.xz) - reach.x);
        vec4 seen = modelView * vec4(at, 1.0);
        vec3 centre = (view * vec4(planet.xyz, 1.0)).xyz;
        seen.xyz += pageAxes(centre) * vec3(0.02, -0.13, -0.2) * planet.w;
        vEye = ball(-centre);
        vWay = ball(seen.xyz);
        gl_Position = projection * seen;
      }`,
    fragment: `
      flat in vec3 vEye;
      in vec3 vWay;
      void main() {
        if (length(cross(vEye, normalize(vWay))) > planet.w) discard;
        ink = vec4(shade, 1.0);
      }`,
  },
};
/**
 * What a solid sends: its place in the first 16 numbers, and its ink after them. One array goes to the chip in one call. On a phone
 * each call crosses from script to native code, and that is most of the cost of a picture.
 */
const SENT = 32;
const INK = 16;
const PLACE = 4;
/** The names that a shader uses for the parts of its ink. */
const named = (ink) =>
  Object.entries(ink)
    .map(([name, [at, size]]) => {
      const row = PLACE + Math.floor(at / 4);
      const parts = "xyzw".slice(at % 4, (at % 4) + size);
      return `#define ${name} solid[${row}].${parts}\n`;
    })
    .join("");
const VERTEX_HEAD = `#version 300 es
  layout(location = 0) in vec3 position;
  layout(location = 1) in vec3 normal;
  uniform mat4 projection; uniform vec4 solid[8];
  #define modelView mat4(solid[0], solid[1], solid[2], solid[3])\n`;
const FRAGMENT_HEAD = `#version 300 es
  precision highp float;
  uniform vec4 solid[8];
  out vec4 ink;\n`;
const PROGRAM_NAMES = Object.keys(PROGRAMS);
const ATTRIBUTES = ["position", "normal"];

const made = new WeakMap();
/**
 * A geometry with one ink from paint.js. `geometry` can be a function that makes it: a scene has many solids, and `make` lets the
 * stage make them one at a time. Two solids with the same function have the same geometry.
 */
export class Solid extends Thing {
  constructor(geometry, ink) {
    super();
    this.geometry = geometry;
    this.ink = ink;
  }

  make() {
    if (typeof this.geometry !== "function") return;
    if (!made.has(this.geometry)) made.set(this.geometry, this.geometry());
    this.geometry = made.get(this.geometry);
  }
}

/**
 * The planes of the camera, as shares of its way to the page. The camera stands far away with a narrow view, so planes close to the
 * drawing keep the depth fine: an eye lies a hair over the ball, and with a plane near the camera the two mix on an iPhone.
 */
const NEAR = 0.5;
const FAR = 1.6;
const WHOLE = { left: 0, top: 0, width: 1, height: 1 };
/** Solids of one program and one shape stand together: the depth buffer finds the front, and each change of state costs a call. */
const alikeFirst = (a, b) => a.order - b.order || a.alike - b.alike;
const farthestFirst = (a, b) => a.order - b.order || b.depth - a.depth;

export class Renderer {
  /**
   * gl: a WebGL 2 context of a canvas (web) or of an expo-gl view (phone). The host sizes its drawing buffer.
   * The host calls `lose()` and `restore()` when the system takes the context and returns it.
   */
  constructor(gl, { onLost = () => {}, onBack = () => {} } = {}) {
    this.gl = gl;
    this.onLost = onLost;
    this.onBack = onBack;
    this.camera = new Matrix4();
    this.view = new Matrix4();
    this.projection = new Matrix4();
    this.modelView = new Matrix4();
    this.sent = new Float32Array(16);
    this.solid = new Float32Array(SENT);
    this.queue = { solid: [], clear: [] };
    this.eye = new Vector3();
    this.target = new Vector3();
    this.start();
  }

  get lost() {
    return this.gl.isContextLost?.() ?? false;
  }

  lose() {
    this.onLost();
  }

  restore() {
    this.start();
    this.onBack();
  }

  /** Everything that lives in the context. The browser compiles the programs in the background until the first use. */
  start() {
    const { gl } = this;
    this.shapes = new WeakMap();
    this.names = 0;
    this.state = { cull: null, blend: null, depth: null };
    this.background = gl.getExtension?.("KHR_parallel_shader_compile") ?? null;
    this.programs = Object.fromEntries(
      Object.entries(PROGRAMS).map(([name, { ink, vertex, fragment }]) => {
        const program = gl.createProgram();
        for (const [type, source] of [
          [gl.VERTEX_SHADER, VERTEX_HEAD + named(ink) + vertex],
          [gl.FRAGMENT_SHADER, FRAGMENT_HEAD + named(ink) + fragment],
        ]) {
          const shader = gl.createShader(type);
          gl.shaderSource(shader, source);
          gl.compileShader(shader);
          gl.attachShader(program, shader);
        }
        gl.linkProgram(program);
        return [name, { program, places: null }];
      }),
    );
    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.SCISSOR_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** True when each program can run with no wait. */
  get ready() {
    return (
      !this.background ||
      Object.values(this.programs).every(({ program }) =>
        this.gl.getProgramParameter(program, this.background.COMPLETION_STATUS_KHR),
      )
    );
  }

  use(name) {
    const { gl } = this;
    const entry = this.programs[name];
    gl.useProgram(entry.program);
    entry.places ??= Object.fromEntries(
      ["projection", "view", "solid"].map((uniform) => [uniform, gl.getUniformLocation(entry.program, uniform)]),
    );
    return entry.places;
  }

  /** The buffers of a geometry. A geometry that moves writes its new points here. */
  upload(geometry) {
    const { gl } = this;
    let shape = this.shapes.get(geometry);
    if (!shape) {
      shape = { name: (this.names += 1), array: gl.createVertexArray(), buffers: [], versions: [] };
      this.shapes.set(geometry, shape);
      gl.bindVertexArray(shape.array);
      ATTRIBUTES.forEach((name, i) => {
        const attribute = geometry.attributes[name];
        shape.buffers[i] = gl.createBuffer();
        shape.versions[i] = attribute.version;
        gl.bindBuffer(gl.ARRAY_BUFFER, shape.buffers[i]);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          attribute.array,
          attribute.version ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW,
        );
        gl.enableVertexAttribArray(i);
        const stride = attribute.itemSize * attribute.array.BYTES_PER_ELEMENT;
        gl.vertexAttribPointer(i, 3, this.type(attribute.array), attribute.normalized, stride, 0);
      });
      if (geometry.index) {
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geometry.index.array, gl.STATIC_DRAW);
        shape.type = this.type(geometry.index.array);
      }
      shape.count = (geometry.index ?? geometry.attributes.position).count;
      return shape;
    }
    for (let i = 0; i < ATTRIBUTES.length; i += 1) {
      const attribute = geometry.attributes[ATTRIBUTES[i]];
      if (shape.versions[i] === attribute.version) continue;
      shape.versions[i] = attribute.version;
      gl.bindBuffer(gl.ARRAY_BUFFER, shape.buffers[i]);
      gl.bufferData(gl.ARRAY_BUFFER, attribute.array, gl.DYNAMIC_DRAW);
    }
    return shape;
  }

  type(array) {
    const { gl } = this;
    if (array instanceof Float32Array) return gl.FLOAT;
    if (array instanceof Int16Array) return gl.SHORT;
    if (array instanceof Int8Array) return gl.BYTE;
    return array instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
  }

  /** Puts each visible solid in its line, with its place and what it shares with the others. */
  collect(thing) {
    if (!thing.visible) return;
    const { geometry, ink } = thing;
    if (geometry) {
      this.eye.setFromMatrixPosition(thing.matrixWorld).applyMatrix4(this.view);
      thing.order = thing.renderOrder;
      thing.depth = -this.eye.z;
      thing.alike = PROGRAM_NAMES.indexOf(ink.program) * 4096 + this.upload(geometry).name;
      (ink.clear ? this.queue.clear : this.queue.solid).push(thing);
    }
    for (const child of thing.children) this.collect(child);
  }

  matrix(place, { elements }) {
    this.sent.set(elements);
    this.gl.uniformMatrix4fv(place, false, this.sent);
  }

  /**
   * Draws a part of the window over the whole drawing buffer, which is `width` by `height` pixels. lens: { fov, from, to }, with fov in
   * degrees. window: the width of the window divided by its height. crop: the part to draw, in fractions of the window.
   */
  render(scene, { fov, from, to }, width, height, { window = width / height, crop = WHOLE } = {}) {
    const { gl, camera, view, projection, modelView, queue, solid } = this;
    const way = Math.hypot(from[0] - to[0], from[1] - to[1], from[2] - to[2]);
    const near = NEAR * way;
    const top = near * Math.tan((fov * Math.PI) / 360);
    const right = top * window;
    const x = -right + 2 * right * crop.left;
    const y = top - 2 * top * crop.top;
    projection.makePerspective(x, x + 2 * right * crop.width, y, y - 2 * top * crop.height, near, FAR * way);
    this.eye.set(...from);
    view.invertCamera(camera.lookFrom(this.eye, this.target.set(...to)));

    queue.solid.length = 0;
    queue.clear.length = 0;
    scene.updateMatrixWorld();
    this.collect(scene);
    queue.solid.sort(alikeFirst);
    queue.clear.sort(farthestFirst);

    gl.viewport(0, 0, width, height);
    gl.scissor(0, 0, width, height);
    this.turn("depth", true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    let program = "";
    let places = null;
    let last = null;
    let shape = null;
    for (const line of [queue.solid, queue.clear]) {
      for (const { geometry, ink, matrixWorld } of line) {
        if (ink.program !== program) {
          program = ink.program;
          places = this.use(program);
          last = null;
          this.matrix(places.projection, projection);
          if (PROGRAMS[program].view) this.matrix(places.view, view);
        }
        solid.set(modelView.multiplyMatrices(view, matrixWorld).elements);
        if (ink !== last) {
          last = ink;
          const parts = PROGRAMS[program].ink;
          for (const name in parts) {
            const at = INK + parts[name][0];
            if (typeof ink[name] === "number") solid[at] = ink[name];
            else solid.set(ink[name], at);
          }
          this.turn("cull", !ink.twoSided);
          this.turn("blend", ink.clear);
          this.turn("depth", !ink.clear);
        }
        gl.uniform4fv(places.solid, solid);
        const next = this.upload(geometry);
        if (next !== shape) gl.bindVertexArray((shape = next).array);
        if (shape.type) gl.drawElements(gl.TRIANGLES, shape.count, shape.type, 0);
        else gl.drawArrays(gl.TRIANGLES, 0, shape.count);
      }
    }
    gl.bindVertexArray(null);
  }

  /** Takes the last picture off the surface, so the next scene does not show it while its first picture is on its way. */
  wipe() {
    this.turn("depth", true);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT | this.gl.DEPTH_BUFFER_BIT);
  }

  /** Changes a state of the context only when it is not in that state. */
  turn(name, on) {
    if (this.state[name] === on) return;
    this.state[name] = on;
    const { gl } = this;
    if (name === "depth") gl.depthMask(on);
    else if (on) gl.enable(name === "cull" ? gl.CULL_FACE : gl.BLEND);
    else gl.disable(name === "cull" ? gl.CULL_FACE : gl.BLEND);
  }
}
