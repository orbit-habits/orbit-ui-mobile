// Orbit. Every number comes from the brand drawing (OrbitMascotGeometry.ts of orbit-ui-mobile), in units of the planet radius, so
// the front view of this rig is the drawing. The face turns as a real ball turns. The ring has no outline: it
// puts a soft tone on the planet under it.
import { clamp, mix } from "./motion.js";
import { DARK, paint, rgb } from "./paint.js";
import { Solid } from "./renderer.js";
import { Geometry, net, sphere } from "./shapes.js";
import { Quaternion, Thing, Vector3 } from "./space.js";

const RING = {
  radius: 1.8,
  width: 0.225,
  thick: 0.075,
  opening: Math.asin(0.29),
  tilt: (18 * Math.PI) / 180,
};
const MOON = { radius: 0.17, rest: 2.6 };
const EYE = { x: 0.35, top: 0.47, bottom: 0.13, radius: 0.11, middle: 0.3 };
/** A sad eye is lower and shorter, and its upper end leans to the other eye. */
const SAD = { lean: 0.115, short: 0.34, low: 0.05 };
const HAPPY = { half: 0.22, foot: 0.22, peak: 0.6, radius: 0.085, x: 0.36 };
/** How far the shade of the ring goes out from it, so that it passes the lowest point of a tall planet. */
const SHADE_REACH = 11;
const SIDE = 16;
const CAP = 10;
const RINGS = 7;

function ringGeometry() {
  const around = 144;
  const section = 14;
  const positions = [];
  for (let i = 0; i <= around; i += 1) {
    const a = (i / around) * Math.PI * 2;
    for (let j = 0; j <= section; j += 1) {
      const b = (j / section) * Math.PI * 2;
      const soft = (v) => Math.sign(v) * Math.abs(v) ** 0.72;
      const r = RING.radius + soft(Math.cos(b)) * (RING.width / 2);
      positions.push(Math.cos(a) * r, soft(Math.sin(b)) * (RING.thick / 2), Math.sin(a) * r);
    }
  }
  return Geometry.of(positions, null, net(around, section, true));
}

const PLANET = () => sphere(1, 72, 44);
const MOON_BALL = () => sphere(MOON.radius, 28, 18);

/** The points of an eye, as the renderer reads them: the way along its line, the way out from its middle, and the turn of the brush. */
function eyeGeometry() {
  const rim = (SIDE + CAP) * 2;
  const positions = [];
  const turns = [];
  const faces = [];
  for (let r = 0; r <= RINGS; r += 1) {
    const way = Math.sin((r / RINGS) * Math.PI * 0.5);
    for (let i = 0; i < rim; i += 1) {
      const second = i >= SIDE + CAP;
      const k = i % (SIDE + CAP);
      const s = k < SIDE ? k / (SIDE - 1) : 1;
      const cap = k < SIDE ? 0 : ((k - SIDE + 1) / (CAP + 1)) * Math.PI;
      const turn = (second ? Math.PI : 0) - Math.PI / 2 + cap;
      positions.push(second ? 1 - s : s, way, 0);
      turns.push(Math.cos(turn), Math.sin(turn), 0);
      if (r === RINGS) continue;
      const a = r * rim + i;
      const b = r * rim + ((i + 1) % rim);
      faces.push(a, a + rim, b, b, a + rim, b + rim);
    }
  }
  return Geometry.of(positions, turns, faces);
}
const eyeInk = (tone) => ({ program: "eye", tone, line: [0, 0, 0, 0], brush: [0, 0], press: [1, 1, 0, 0], twoSided: false, clear: false });

export class Orbit {
  constructor(world = DARK) {
    // The shade of the planet starts where the tone of the ring ends, so the two are one shape.
    this.bodyInk = paint(world.body, { edge: 0.04 });
    this.ringInk = paint(world.body, { edge: -0.75 });
    this.shadeInk = { program: "ringShade", planet: [0, 0, 0, 1], shade: rgb(world.body[1]), squash: 1, lean: [1, 0], reach: [RING.radius, 0], twoSided: false, clear: false };
    this.moonInk = paint(world.moon, { edge: -0.1 });
    this.eyes = [-1, 1].map((side) => ({ side, ink: eyeInk(rgb(world.eyes)) }));
    this.head = new Thing().add(new Solid(PLANET, this.bodyInk), ...this.eyes.map(({ ink }) => new Solid(eyeGeometry, ink)));
    this.body = new Thing().add(this.head);
    this.moon = new Solid(MOON_BALL, this.moonInk);
    this.ring = new Thing().add(new Solid(ringGeometry, this.ringInk), new Solid(ringGeometry, this.shadeInk), this.moon);
    this.ring.rotation.order = "ZXY";
    this.group = new Thing().add(this.body, this.ring);
    this.group.reach = RING.radius + RING.width + MOON.radius;
    this.upright = new Quaternion();
    this.moonPlace = new Vector3();
    this.world = world;
  }

  /** Paints Orbit again for another world: the dark paper, the light paper or the orange one. */
  setWorld(world) {
    if (world === this.world) return;
    this.world = world;
    Object.assign(this.bodyInk, paint(world.body, { edge: 0.04 }));
    Object.assign(this.ringInk, paint(world.body, { edge: -0.75 }));
    this.shadeInk.shade = rgb(world.body[1]);
    for (const { ink } of this.eyes) ink.tone = rgb(world.eyes);
    Object.assign(this.moonInk, paint(world.moon, { edge: -0.1 }));
  }

  /**
   * look: [x, y] from -1 to 1, where the face points. glance: the same for the eyes alone, which lead the head.
   * blink: 0 open, 1 closed. happy: 0 to 1. sad: 0 to 1. wide: the eye height, 1 at rest. squash: 1 at rest, below 1 flat.
   * lean: the body alone, in radians. roll: the body with its ring, so half a turn stands it on its head.
   * tilt: an extra ring tilt in radians. turn: ring turns. moon: the moon angle from its rest place.
   */
  pose({
    at = [0, 0, 0],
    size = 1,
    look = [0, 0],
    glance = [0, 0],
    blink = 0,
    happy = 0,
    sad = 0,
    wide = 1,
    squash = 1,
    lean = 0,
    roll = 0,
    tilt = 0,
    turn = 0,
    moon = 0,
  }) {
    this.group.position.set(...at);
    this.group.scale.setScalar(size);
    this.group.rotation.set(0, 0, roll);
    this.shadeInk.planet = [...at, size];
    this.shadeInk.squash = squash;
    this.shadeInk.lean = [Math.cos(lean + roll), Math.sin(lean + roll)];
    this.shadeInk.reach[1] = SHADE_REACH * Math.max(0, Math.cos(roll));
    this.body.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    this.body.rotation.z = lean;
    this.head.rotation.set(-look[1] * 0.62, look[0] * 0.78, 0, "YXZ");
    this.ring.rotation.set(RING.opening, 0, RING.tilt + tilt + turn * Math.PI * 2);
    const a = MOON.rest + moon;
    // The moon is a whole circle in the drawing: it stands a little in front of the ring, which never cuts it.
    this.moon.position
      .set(0, 0, 0.32)
      .applyQuaternion(this.upright.copy(this.ring.quaternion).invert());
    this.moon.position.add(
      this.moonPlace.set(Math.cos(a) * RING.radius, 0, Math.sin(a) * RING.radius),
    );

    const [gx, gy] = [glance[0] * 0.2, glance[1] * 0.17];
    const shut = clamp(Math.max(blink, happy * 2));
    const arc = clamp(happy * 2 - 1);
    for (const { side, ink } of this.eyes) {
      const { line, brush, press } = ink;
      if (arc > 0) {
        line[0] = side * HAPPY.x + gx;
        line[1] = mix(EYE.middle, HAPPY.foot, arc) + gy;
        line[2] = HAPPY.half * mix(0.6, 1, arc);
        line[3] = 0;
        brush[0] = mix(-0.02, HAPPY.peak - HAPPY.foot, arc);
        brush[1] = mix(0.04, HAPPY.radius, arc);
        press[0] = press[1] = 1;
      } else {
        line[0] = press[2] = side * EYE.x + gx;
        line[1] = press[3] = EYE.middle - SAD.low * sad + gy;
        line[2] = side * SAD.lean * sad;
        line[3] = ((EYE.top - EYE.bottom) / 2) * wide * (1 - SAD.short * sad);
        brush[0] = 0;
        brush[1] = EYE.radius;
        press[0] = 1 + shut * 0.16;
        press[1] = 1 - shut * 0.9;
      }
    }
  }
}
