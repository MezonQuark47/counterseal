// The front page's film: 190 stills that follow the scroll bar.
const COUNT = 190;
const KEPT = 26; // decoded stills are 8 MB each, so only the ones around the present one stay in memory
const [WIDTH, HEIGHT] = [1920, 1080];

const address = (i: number) => `${import.meta.env.BASE_URL}scene/film/${String(i).padStart(3, "0")}.webp`;

/** First the stills the opening needs, then the rest from coarse to fine, so that a quick scroller sees something. */
function loadingOrder(first: number): number[] {
  const order = new Set([first]);
  for (let i = 0; i < 36; i += 2) order.add(i);
  for (const step of [12, 6, 3, 1]) for (let i = 0; i < COUNT; i += step) order.add(i);
  order.add(COUNT - 1);
  return [...order];
}

export class Film {
  readonly last = COUNT - 1;
  private canvas: HTMLCanvasElement;
  private files: (Blob | undefined)[] = new Array(COUNT);
  private decoded = new Map<number, ImageBitmap>();
  private decoding = new Set<number>();
  private shown = -1;
  private stopped = false;

  constructor(canvas: HTMLCanvasElement, first: number) {
    this.canvas = canvas;
    this.fit();
    const queue = loadingOrder(first);
    for (let i = 0; i < 8; i++) void this.load(queue);
  }

  private async load(queue: number[]) {
    for (let i = queue.shift(); i !== undefined && !this.stopped; i = queue.shift()) {
      try {
        const answer = await fetch(address(i));
        if (answer.ok) this.files[i] = await answer.blob();
      } catch {
        // the neighbours stand in for a still that did not arrive
      }
    }
  }

  fit = () => {
    const scale = Math.min(devicePixelRatio, 1920 / innerWidth, 1.5);
    this.canvas.width = Math.round(innerWidth * Math.max(scale, 0.5));
    this.canvas.height = Math.round(innerHeight * Math.max(scale, 0.5));
    this.shown = -1;
  };

  /** Shows the loaded still closest to `at`. */
  show(at: number) {
    const wanted = this.closest(Math.round(at), (i) => this.files[i] !== undefined);
    if (wanted === undefined) return;
    for (const ahead of [0, 1, -1, 2, -2, 3, 4]) this.decode(wanted + ahead);
    const ready = this.closest(wanted, (i) => this.decoded.has(i));
    if (ready === undefined || ready === this.shown) return;
    this.draw(this.decoded.get(ready)!);
    this.shown = ready;
    this.forget(wanted);
  }

  private closest(from: number, has: (i: number) => boolean): number | undefined {
    for (let d = 0; d < COUNT; d++) {
      if (from - d >= 0 && has(from - d)) return from - d;
      if (from + d < COUNT && has(from + d)) return from + d;
    }
    return undefined;
  }

  private decode(i: number) {
    const file = this.files[i];
    if (!file || this.decoded.has(i) || this.decoding.has(i)) return;
    this.decoding.add(i);
    void createImageBitmap(file).then((picture) => {
      this.decoding.delete(i);
      if (this.stopped) picture.close();
      else this.decoded.set(i, picture);
    });
  }

  private forget(around: number) {
    if (this.decoded.size <= KEPT) return;
    const far = [...this.decoded.keys()].sort((a, b) => Math.abs(b - around) - Math.abs(a - around));
    for (const i of far.slice(0, this.decoded.size - KEPT)) {
      this.decoded.get(i)!.close();
      this.decoded.delete(i);
    }
  }

  private draw(picture: ImageBitmap) {
    const { width, height } = this.canvas;
    const scale = Math.max(width / WIDTH, height / HEIGHT);
    const [w, h] = [WIDTH * scale, HEIGHT * scale];
    // on narrow windows the empty left side is cut first, never the seal
    this.canvas.getContext("2d")!.drawImage(picture, (width - w) * 0.78, (height - h) / 2, w, h);
  }

  stop() {
    this.stopped = true;
    for (const picture of this.decoded.values()) picture.close();
    this.decoded.clear();
  }
}
