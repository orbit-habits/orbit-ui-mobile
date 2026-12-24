// The Orbit that a device shows while its scene has no picture: the device cannot draw in 3D, or it needs a long time to start.
// The places come from the act itself, so the flat Orbit stands where the scene puts it. The host draws it.
import { Stage } from "./stage.js";

/** A scene that starts in this time shows no flat Orbit first, so that a common phone sees one Orbit only. */
const WAIT = 700;

export class StandIn {
  /** show(seat): `seat` is the middle and the radius of the planet in points of the window, or null to show nothing. place(rect): see `orbitPlace` of the stage. */
  constructor({ adapter, act, show, place = () => {}, wait = WAIT }) {
    this.stage = new Stage({ adapter, act, dry: true });
    this.show = show;
    this.on = false;
    this.home = false;
    this.stage.listen("home", (home) => (this.home = home)).listen("orbitPlace", (rect) => this.on && !this.home && place(rect));
    this.timer = setTimeout(() => this.start(), wait);
  }

  /** The scene cannot draw: do not wait. */
  start() {
    clearTimeout(this.timer);
    this.on = true;
    this.moved();
  }

  /** The parts of the screen moved. */
  moved() {
    if (!this.on) return;
    this.stage.invalidate();
    const seat = this.stage.settle();
    // On the create button of the bar, the button shows its own sign.
    this.show(this.home ? null : seat);
  }

  /** The scene has its picture, or the screen goes away. */
  stop() {
    clearTimeout(this.timer);
    if (this.on) this.show(null);
    this.on = false;
  }
}
