// The frame loop of one stage. It owns the clock, and it stops when nothing moves: a hidden screen, reduced motion, a lost context.
// The host gives the frame function (`requestAnimationFrame`), the pixels of its drawing buffer and the renderer.
import { devicePace, STILL } from "./pace.js";

const WHOLE = { left: 0, top: 0, width: 1, height: 1 };

/**
 * stage: a built Stage. renderer: a Renderer. pixels(): { width, height, crop } of the drawing buffer, where `crop` is the part of the
 * window that the buffer holds, in fractions. frame(fn) and cancel(id): the host loop. flush(): called after each picture (expo-gl needs
 * `endFrameEXP`). behind(): waits for the graphics thread and gives the time in ms, for a host that does not wait for it by itself.
 */
export class Player {
  constructor({ stage, renderer, pixels, frame, cancel, flush = () => {}, behind = null, pace = devicePace, now = () => performance.now() }) {
    Object.assign(this, { stage, renderer, pixels, request: frame, abort: cancel, flush, behind, pace, now });
    this.calm = false;
    this.paused = false;
    this.stale = true;
    this.id = 0;
    this.began = null;
    this.stoppedAt = null;
    this.stood = 0;
    this.pictures = 0;
    this.last = -Infinity;
    this.pace.again();
    this.loop = this.loop.bind(this);
  }

  /** True when a picture has been drawn: the host takes its still picture away then. */
  get drawn() {
    return this.pictures > 0;
  }

  /** True when the scene shows its one still picture. */
  get still() {
    return this.calm || this.pace.level === STILL;
  }

  get moving() {
    return !this.still && !this.paused && !this.renderer.lost;
  }

  start() {
    this.began ??= this.now();
    this.wake();
    return this;
  }

  wake() {
    if (this.id || this.paused) return;
    this.asked = this.now();
    this.id = this.request(this.loop);
  }

  /** The clock stands while nothing can move, so a scene goes on from the picture that the person saw last. */
  clock(now) {
    return ((this.stoppedAt ?? now) - this.began - this.stood) / 1000;
  }

  /** Runs after each change of what lets the scene move. */
  settle() {
    const now = this.now();
    if (!this.moving) this.stoppedAt ??= now;
    else if (this.stoppedAt !== null) {
      this.stood += now - this.stoppedAt;
      this.stoppedAt = null;
    }
    this.wake();
  }

  setCalm(calm) {
    if (calm === this.calm) return;
    this.calm = calm;
    this.stale = true;
    this.settle();
  }

  /** `true` when the screen is hidden or in the background. */
  setPaused(paused) {
    if (paused === this.paused) return;
    this.paused = paused;
    if (paused && this.id) {
      this.abort(this.id);
      this.id = 0;
    }
    this.settle();
  }

  /** Asks for a new picture, also when nothing moves: the layout or the size changed. */
  invalidate(seconds = 0) {
    this.stage.invalidate(seconds);
    this.stale = true;
    this.wake();
  }

  loop() {
    this.id = 0;
    if (this.renderer.lost || this.paused) return;
    if (!this.moving && !this.stale) return;
    const began = this.now();
    if (this.moving && began - this.last < this.pace.gap) {
      this.wake();
      return;
    }
    this.last = began;
    this.draw(began);
    if (this.moving) this.wake();
  }

  draw(began) {
    const { still } = this;
    this.stage.frame(still ? this.stage.still : this.clock(began), { exact: still });
    const { width, height, crop = WHOLE } = this.pixels();
    if (width <= 1 || height <= 1) return;
    this.stage.render(this.renderer, width, height, crop);
    this.flush();
    this.pictures += 1;
    this.stale = false;
    if (still || !this.pace.add(this.now() - began, began - this.asked, this.behind) || !this.still) return;
    this.stale = true;
    this.settle();
  }

  dispose() {
    if (this.id) this.abort(this.id);
    this.id = 0;
    this.paused = true;
  }
}
