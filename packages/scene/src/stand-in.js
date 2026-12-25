// The Orbit that a device shows while its scene has no picture: the device cannot draw in 3D, or it needs a long time to start.
// The places come from the act itself, so the flat Orbit stands where the scene puts it. The host draws it.
import { Stage } from "./stage.js";

/** A scene that starts in this time shows no flat Orbit first, so that a common phone sees one Orbit only. */
const WAIT = 700;

/** A page slides in and gets its last layout in this time, and no part tells that it moved. */
const READ_AGAIN = [160, 400, 800];

export class StandIn {
  /** show(seat): `seat` is the middle and the radius of the planet in points of the window, or null to show nothing. place(rect) and home(on): see `orbitPlace` and `home` of the stage. */
  constructor({ adapter, act, show, place = () => {}, home = () => {}, wait = WAIT }) {
    this.stage = new Stage({ adapter, act, dry: true });
    this.show = show;
    this.on = false;
    this.reads = [];
    this.home = false;
    this.tell = home;
    this.stage.listen("home", (on) => { this.home = on; if (this.on) home(on); }).listen("orbitPlace", (rect) => this.on && place(rect));
    this.timer = setTimeout(() => this.start(), wait);
  }

  /** The scene cannot draw: do not wait. */
  start() {
    clearTimeout(this.timer);
    this.reads.forEach(clearTimeout);
    this.on = true;
    if (this.home) this.tell(true);
    this.moved();
    this.reads = READ_AGAIN.map((time) => setTimeout(() => this.follow(), time));
  }

  /** Reads the places again, and shows the seat only when it is another one. */
  follow() {
    if (!this.on) return;
    this.stage.invalidate();
    const seat = this.stage.settle();
    if (seat && this.seat && ["x", "y", "radius"].every((key) => seat[key] === this.seat[key])) return;
    this.seat = seat;
    this.show(seat);
  }

  /** The parts of the screen moved. */
  moved() {
    if (!this.on) return;
    this.stage.invalidate();
    this.seat = this.stage.settle();
    this.show(this.seat);
  }

  /** The scene has its picture, or the screen goes away. */
  stop() {
    clearTimeout(this.timer);
    this.reads.forEach(clearTimeout);
    if (this.on) this.show(null);
    this.on = false;
  }
}
