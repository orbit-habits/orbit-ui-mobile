// How many pictures a device gets. A scene is a guest on a screen that a person uses, so it never takes the time of a tap. The device
// tells how long a picture takes. A slow device gets half of the pictures, and a device that is still too slow gets one still picture.

/**
 * The shortest time between two pictures, in milliseconds. A quick move gets at most 60 a second (45 to 60 on a screen of 90, 120 or
 * 144). A scene at rest moves less than one point in a picture of 30 a second, so it gets 30, as Apple and Android ask for a slow, small
 * motion: https://developer.apple.com/documentation/quartzcore/optimizing-iphone-and-ipad-apps-to-support-promotion-displays
 */
const SHORTEST = 15;
const HALF = 30;
/** At each pace, the most work of one picture and the longest time that the device lets the scene wait for its turn, in milliseconds. A saving mode of 30 pictures a second is not a slow device. */
const LIMITS = [{ work: 8, wait: 28 }, { work: 16, wait: 50 }];
/** Pictures in one check, and how many bad checks in a row lower the pace. One bad check is a busy moment of the app. */
const CHECK = 30;
const BAD = 3;
const GOOD = 20;

export const FULL = 0;
export const LESS = 1;
export const STILL = 2;

export class Pace {
  constructor() {
    this.level = FULL;
    this.clear();
  }

  clear() {
    this.count = 0;
    this.work = 0;
    this.wait = 0;
    this.bad = 0;
    this.good = 0;
  }

  /** The shortest time between two pictures in a quick move. */
  get gap() {
    return this.level === FULL ? SHORTEST : HALF;
  }

  /** The shortest time between two pictures while the scene rests. */
  get rest() {
    return HALF;
  }

  /**
   * work: the time of the last picture. wait: how long it waited for its turn. behind(): waits for the graphics part and gives its time,
   * one time in each check. Tells if the pace changed.
   */
  add(work, wait, behind) {
    this.count += 1;
    this.work += work;
    this.wait += wait;
    if (this.count < CHECK) return false;
    const each = { work: this.work / this.count + (behind?.() ?? 0), wait: this.wait / this.count };
    this.count = this.work = this.wait = 0;
    const [first] = LIMITS;
    const limit = LIMITS[this.level];
    this.bad = each.work > limit.work || each.wait > limit.wait ? this.bad + 1 : 0;
    this.good = this.level === LESS && each.work < first.work / 2 && each.wait < first.wait ? this.good + 1 : 0;
    if (this.bad >= BAD) this.level += 1;
    else if (this.good >= GOOD) this.level = FULL;
    else return false;
    this.clear();
    return true;
  }

  /** A new scene moves again, at the low pace, on a device that stood still. */
  again() {
    if (this.level === STILL) this.level = LESS;
    this.clear();
  }
}

/** The pace belongs to the device, so each scene starts with what the last one found. */
export const devicePace = new Pace();
