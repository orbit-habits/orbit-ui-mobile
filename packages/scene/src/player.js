// The frame loop of one stage. It owns the clock, and it stops when nothing moves: a hidden screen, reduced motion or the switch of
// Orbit's motion, a lost context, and a picture that is out of the view.
// The host gives the frame function (`requestAnimationFrame`), the pixels of its drawing buffer and the renderer.
import { devicePace, STILL } from "./pace.js";

const WHOLE = { left: 0, top: 0, width: 1, height: 1 };
/** How long a picture stays out of the view before the player sleeps, in seconds of the scene. The first pictures of an act tell no speed yet. */
const AWAY = 0.5;

/**
 * stage: a built Stage. renderer: a Renderer. pixels(): { width, height, crop } of the drawing buffer, where `crop` is the part of the
 * window that the buffer holds, in fractions. frame(fn) and cancel(id): the host loop. flush(): called after each picture (expo-gl needs
 * `endFrameEXP`). behind(): waits for the graphics thread and gives the time in ms, for a host that does not wait for it by itself.
 * view(): the part of the window that a person sees, in points: { left, top, right, bottom }. The whole window when it is not given.
 * from: the second of the scene at the start, so that a scene that comes back from under a sheet goes on from its last picture.
 */
export class Player {
  constructor({ stage, renderer, pixels, frame, cancel, flush = () => {}, behind = null, pace = devicePace, now = () => performance.now(), view = null, from = 0 }) {
    Object.assign(this, { stage, renderer, pixels, request: frame, abort: cancel, flush, behind, pace, now, view });
    this.calm = false;
    this.paused = false;
    this.asleep = false;
    this.awaySince = null;
    this.stale = true;
    this.id = 0;
    this.began = null;
    this.stoppedAt = null;
    this.stood = -from * 1000;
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
    return !this.still && !this.paused && !this.asleep && !this.renderer.lost;
  }

  /** True when the player asks for no picture until something changes: a still picture, or a picture out of the view. */
  get resting() {
    return this.still || this.asleep;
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
    this.asleep = false;
    this.stale = true;
    this.settle();
  }

  /** `true` when the screen is hidden or in the background. */
  setPaused(paused) {
    if (paused === this.paused) return;
    this.paused = paused;
    if (!paused) this.asleep = false;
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
    if (!this.asleep) return this.wake();
    this.asleep = false;
    this.settle();
  }

  /**
   * True when the last picture is out of the view and nothing in it can come back by itself. A scroll and a new layout call
   * `invalidate`, which wakes the player. It stays awake while a part moves fast, the layout moves or a drawing loads, so an act that
   * brings Orbit in from outside the window plays on. https://rive.app/docs/getting-started/best-practices
   */
  away() {
    const { stage } = this;
    const seen = stage.seen?.();
    const view = seen && (this.view?.() ?? { left: 0, top: 0, right: stage.wide, bottom: stage.high });
    const out = Boolean(view) && !stage.quick && !stage.loading && (seen.right <= view.left || seen.left >= view.right || seen.bottom <= view.top || seen.top >= view.bottom);
    if (!out) this.awaySince = null;
    else this.awaySince ??= stage.t;
    return out && stage.t - this.awaySince >= AWAY;
  }

  loop() {
    this.id = 0;
    if (this.renderer.lost || this.paused) return;
    if (!this.moving && !this.stale) return;
    const began = this.now();
    if (this.moving && began - this.last < (this.stage.quick ? this.pace.gap : this.pace.rest)) {
      this.wake();
      return;
    }
    this.last = began;
    this.draw(began);
    if (this.moving) this.wake();
  }

  draw(began) {
    const { still } = this;
    this.stage.frame(still ? this.stage.still : this.clock(began), { exact: still, top: this.view?.().top ?? 0 });
    const { width, height, crop = WHOLE } = this.pixels();
    if (width <= 1 || height <= 1) return;
    this.stage.render(this.renderer, width, height, crop);
    this.flush();
    this.pictures += 1;
    this.stale = false;
    if (!still && this.away()) {
      this.asleep = true;
      this.stoppedAt ??= this.now();
      return;
    }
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
