// The part of the window that a drawing surface holds. A surface as large as the window costs a phone and an old computer most of
// their work, and Orbit is small. The box holds what the picture covers with some room round it, and it changes as seldom as it can.
const ROOM = 48;
const STEP = 32;
/** A place in steps of 8 points is a whole number of pixels on almost each screen, so the picture stays sharp. */
const SEAT = 8;
/** A box this many times larger than its picture needs gets smaller, after some pictures. */
const LOOSE = 3;
const PATIENCE = 90;

const up = (v) => Math.ceil(v / STEP) * STEP;
const seat = (middle, side, all) => Math.min(Math.max(0, Math.round((middle - side / 2) / SEAT) * SEAT), all - side);

export class Box {
  constructor() {
    this.left = this.top = this.width = this.height = 0;
    this.idle = 0;
  }

  /** need: { left, top, right, bottom } in points of the window, or null when nothing shows. window: { width, height }. Tells if the box changed. */
  hold(need, window) {
    if (!need) return false;
    const left = Math.max(0, need.left);
    const top = Math.max(0, need.top);
    const right = Math.min(window.width, need.right);
    const bottom = Math.min(window.height, need.bottom);
    if (right <= left || bottom <= top) return false;
    const inside = left >= this.left && top >= this.top && right <= this.left + this.width && bottom <= this.top + this.height;
    const small = { width: Math.min(window.width, up(right - left + ROOM * 2)), height: Math.min(window.height, up(bottom - top + ROOM * 2)) };
    const loose = this.width * this.height > small.width * small.height * LOOSE;
    this.idle = loose ? this.idle + 1 : 0;
    if (inside && this.idle < PATIENCE && this.left + this.width <= window.width && this.top + this.height <= window.height) return false;
    // The surface keeps its size when it is large enough: a new size costs a new buffer, and a new place costs nothing.
    const fits = !loose && this.width >= small.width && this.height >= small.height && this.width <= window.width && this.height <= window.height;
    if (!fits) Object.assign(this, small);
    this.idle = 0;
    this.left = seat((left + right) / 2, this.width, window.width);
    this.top = seat((top + bottom) / 2, this.height, window.height);
    return true;
  }
}
