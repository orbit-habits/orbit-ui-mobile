// The places of a scene: vectors, turns, matrices, and things that hold other things. The formulas and the names are those of
// three.js (MIT License, Copyright 2010-2026 three.js authors, https://github.com/mrdoob/three.js), and `space.test.ts` compares the
// two. A page downloads only what the scenes use, and three as a whole does not let a bundler take a class apart.
export class Vector3 {
  constructor(x = 0, y = 0, z = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
  }

  set(x, y, z = this.z) {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }

  setScalar(value) {
    return this.set(value, value, value);
  }

  copy({ x, y, z }) {
    return this.set(x, y, z);
  }

  add({ x, y, z }) {
    return this.set(this.x + x, this.y + y, this.z + z);
  }

  sub({ x, y, z }) {
    return this.set(this.x - x, this.y - y, this.z - z);
  }

  normalize() {
    const long = Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z) || 1;
    return this.set(this.x / long, this.y / long, this.z / long);
  }

  distanceTo({ x, y, z }) {
    return Math.sqrt((this.x - x) ** 2 + (this.y - y) ** 2 + (this.z - z) ** 2);
  }

  applyQuaternion({ x: qx, y: qy, z: qz, w }) {
    const { x, y, z } = this;
    const tx = 2 * (qy * z - qz * y);
    const ty = 2 * (qz * x - qx * z);
    const tz = 2 * (qx * y - qy * x);
    return this.set(x + w * tx + qy * tz - qz * ty, y + w * ty + qz * tx - qx * tz, z + w * tz + qx * ty - qy * tx);
  }

  /** For a matrix that moves, turns and sizes. A matrix with a perspective needs one more division. */
  applyMatrix4({ elements: e }) {
    const { x, y, z } = this;
    return this.set(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
  }

  setFromMatrixPosition({ elements: e }) {
    return this.set(e[12], e[13], e[14]);
  }
}

/** Which of the four products of a turn has the other sign, for each order that the scenes use. */
const ORDERS = { XYZ: [1, -1, 1, -1], YXZ: [1, -1, -1, 1], ZXY: [-1, 1, 1, -1] };

export class Quaternion {
  constructor() {
    this.x = this.y = this.z = 0;
    this.w = 1;
  }

  set(x, y, z, w) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    return this;
  }

  copy({ x, y, z, w }) {
    return this.set(x, y, z, w);
  }

  invert() {
    return this.set(-this.x, -this.y, -this.z, this.w);
  }

  /** Angles in radians around each axis, in the given order. */
  turn(x, y, z, order = "XYZ") {
    const [c1, c2, c3] = [Math.cos(x / 2), Math.cos(y / 2), Math.cos(z / 2)];
    const [s1, s2, s3] = [Math.sin(x / 2), Math.sin(y / 2), Math.sin(z / 2)];
    const [a, b, c, d] = ORDERS[order];
    return this.set(
      s1 * c2 * c3 + a * c1 * s2 * s3,
      c1 * s2 * c3 + b * s1 * c2 * s3,
      c1 * c2 * s3 + c * s1 * s2 * c3,
      c1 * c2 * c3 + d * s1 * s2 * s3,
    );
  }

  premultiply({ x: ax, y: ay, z: az, w: aw }) {
    const { x, y, z, w } = this;
    return this.set(
      ax * w + aw * x + ay * z - az * y,
      ay * w + aw * y + az * x - ax * z,
      az * w + aw * z + ax * y - ay * x,
      aw * w - ax * x - ay * y - az * z,
    );
  }

  /** The turn from one direction to another. The two are never opposite: a thing never stands behind the eye. */
  setFromUnitVectors(from, to) {
    const [x, y, z] = [from.y * to.z - from.z * to.y, from.z * to.x - from.x * to.z, from.x * to.y - from.y * to.x];
    const w = from.x * to.x + from.y * to.y + from.z * to.z + 1;
    const long = Math.sqrt(x * x + y * y + z * z + w * w);
    return this.set(x / long, y / long, z / long, w / long);
  }
}

/** Sixteen numbers, one column after the other, as the graphics chip reads them. */
export class Matrix4 {
  constructor() {
    this.elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  }

  copy({ elements }) {
    for (let i = 0; i < 16; i += 1) this.elements[i] = elements[i];
    return this;
  }

  compose(position, { x, y, z, w }, scale) {
    const e = this.elements;
    const [x2, y2, z2] = [x + x, y + y, z + z];
    const [xx, xy, xz, yy, yz, zz, wx, wy, wz] = [x * x2, x * y2, x * z2, y * y2, y * z2, z * z2, w * x2, w * y2, w * z2];
    e[0] = (1 - (yy + zz)) * scale.x;
    e[1] = (xy + wz) * scale.x;
    e[2] = (xz - wy) * scale.x;
    e[4] = (xy - wz) * scale.y;
    e[5] = (1 - (xx + zz)) * scale.y;
    e[6] = (yz + wx) * scale.y;
    e[8] = (xz + wy) * scale.z;
    e[9] = (yz - wx) * scale.z;
    e[10] = (1 - (xx + yy)) * scale.z;
    e[12] = position.x;
    e[13] = position.y;
    e[14] = position.z;
    return this;
  }

  multiplyMatrices({ elements: a }, { elements: b }) {
    const e = this.elements;
    for (let column = 0; column < 16; column += 4) {
      const [x, y, z, w] = [b[column], b[column + 1], b[column + 2], b[column + 3]];
      for (let row = 0; row < 4; row += 1) e[column + row] = a[row] * x + a[4 + row] * y + a[8 + row] * z + a[12 + row] * w;
    }
    return this;
  }

  /** The camera at `from`, which looks at `to`. The page is never seen from straight above. */
  lookFrom(from, to) {
    const near = new Vector3().copy(from).sub(to).normalize();
    const right = new Vector3(near.z, 0, -near.x).normalize();
    const e = this.elements;
    [e[0], e[1], e[2]] = [right.x, right.y, right.z];
    [e[4], e[5], e[6]] = [near.y * right.z - near.z * right.y, near.z * right.x - near.x * right.z, near.x * right.y - near.y * right.x];
    [e[8], e[9], e[10]] = [near.x, near.y, near.z];
    [e[12], e[13], e[14]] = [from.x, from.y, from.z];
    return this;
  }

  /** The other way of a matrix that only turns and moves, such as a camera. */
  invertCamera({ elements: c }) {
    const e = this.elements;
    for (let row = 0; row < 3; row += 1) {
      for (let column = 0; column < 3; column += 1) e[column * 4 + row] = c[row * 4 + column];
      e[12 + row] = -(c[row * 4] * c[12] + c[row * 4 + 1] * c[13] + c[row * 4 + 2] * c[14]);
    }
    return this;
  }

  makePerspective(left, right, top, bottom, near, far) {
    const e = this.elements;
    e[0] = (2 * near) / (right - left);
    e[5] = (2 * near) / (top - bottom);
    e[8] = (right + left) / (right - left);
    e[9] = (top + bottom) / (top - bottom);
    e[10] = -(far + near) / (far - near);
    e[11] = -1;
    e[14] = (-2 * far * near) / (far - near);
    e[15] = 0;
    return this;
  }

  getMaxScaleOnAxis() {
    const e = this.elements;
    return Math.sqrt(Math.max(...[0, 4, 8].map((i) => e[i] * e[i] + e[i + 1] * e[i + 1] + e[i + 2] * e[i + 2])));
  }
}

/** The angles of a thing. Each change turns the thing. */
class Rotation {
  constructor(quaternion) {
    this.quaternion = quaternion;
    this.angles = [0, 0, 0];
    this.way = "XYZ";
  }

  set(x, y, z, order = this.way) {
    this.angles = [x, y, z];
    this.way = order;
    this.quaternion.turn(x, y, z, order);
  }

  set order(order) {
    this.set(...this.angles, order);
  }

  set x(x) {
    this.set(x, this.angles[1], this.angles[2]);
  }

  set z(z) {
    this.set(this.angles[0], this.angles[1], z);
  }
}

/** A place in the scene. It holds other things, and they move with it. */
export class Thing {
  constructor() {
    this.position = new Vector3();
    this.quaternion = new Quaternion();
    this.rotation = new Rotation(this.quaternion);
    this.scale = new Vector3(1, 1, 1);
    this.matrix = new Matrix4();
    this.matrixWorld = new Matrix4();
    this.parent = null;
    this.children = [];
    this.visible = true;
    this.renderOrder = 0;
  }

  add(...things) {
    for (const thing of things) {
      thing.parent = this;
      this.children.push(thing);
    }
    return this;
  }

  traverse(visit) {
    visit(this);
    for (const child of this.children) child.traverse(visit);
  }

  updateMatrixWorld() {
    this.matrix.compose(this.position, this.quaternion, this.scale);
    if (this.parent) this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
    else this.matrixWorld.copy(this.matrix);
    for (const child of this.children) child.updateMatrixWorld();
  }
}
