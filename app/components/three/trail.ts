/**
 * The pencil line down the page: one smooth ribbon that swings from side to
 * side. Elements with [data-draw] are what it draws on, in page order:
 *
 *   under   a stroke below the words, going right
 *   under-back   the same, going left
 *   round, round-back   once round the element, arriving underneath going left,
 *                       or on top going left
 *   rise    a climbing score line, going right
 *
 * Each drawing begins heading away from one edge of the page and ends heading
 * for the other, so the line never turns a corner. Keep them alternating:
 * right, left, right.
 *
 * Elements with [data-ink] set the line's colour while it is over them. An
 * element with [data-fill] inside a drawing gets --fill, 0 to 1, as it is drawn.
 *
 * The line goes into an <svg> above the section colours and below the content.
 * It works without WebGL: the 3D pencil only follows `head`.
 */

type Point = [x: number, y: number];
interface Piece {
  path: SVGPathElement;
  points: Point[];
  /** Distance along the whole line at each point. */
  at: number[];
  fill: HTMLElement | null;
}

export interface Trail {
  /** The pencil's tip in page pixels, its length, and its speed in pixels a second. */
  head: { x: number; y: number; size: number; speed: { x: number; y: number } };
  dispose(): void;
}

const SVG = "http://www.w3.org/2000/svg";
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const smooth = (t: number) => t * t * (3 - 2 * t);

function curve(a: Point, b: Point, c: Point, d: Point, steps = 48): Point[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const u = 1 - t;
    const mix = (k: 0 | 1) => u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k];
    return [mix(0), mix(1)];
  });
}

/** Round an oval from `start` (0 is the right, a quarter turn is the bottom), widening a little so the ends don't meet. */
function round(x: number, y: number, w: number, h: number, start: number, direction: 1 | -1): Point[] {
  return Array.from({ length: 97 }, (_, i) => {
    const t = i / 96;
    const angle = start + direction * t * Math.PI * 2;
    const grow = 1 + smooth(t) * 0.07;
    return [x + w / 2 + Math.cos(angle) * w * 0.5 * grow, y + h / 2 + Math.sin(angle) * h * 0.5 * grow];
  });
}

const DRAWINGS: Record<string, (x: number, y: number, w: number, h: number) => Point[]> = {
  under: (x, y, w, h) =>
    Array.from({ length: 49 }, (_, i) => {
      const t = i / 48;
      // Level at both ends, with a slight sag between.
      return [x + w * t, y + h * 0.97 + Math.sin(Math.PI * t) ** 2 * clamp(h * 0.07, 4, 10)];
    }),
  "under-back": (x, y, w, h) => DRAWINGS.under(x, y, w, h).reverse(),
  round: (x, y, w, h) => round(x - w * 0.07 - 10, y - h * 0.02, w * 1.14 + 20, h * 1.14, Math.PI / 2, 1),
  "round-back": (x, y, w, h) => round(x - 12, y - 12, w + 24, h + 24, -Math.PI / 2, -1),
  rise: (x, y, w, h) => [
    ...curve([x, y + h], [x + w * 0.22, y + h], [x + w * 0.24, y + h * 0.62], [x + w * 0.42, y + h * 0.62]),
    ...curve([x + w * 0.42, y + h * 0.62], [x + w * 0.66, y + h * 0.62], [x + w * 0.76, y + h * 0.3], [x + w, y]),
  ],
};

/** How far a quarter-circle's handles reach. */
const ROUND = 0.55;

/** From one drawing to the next: a sweep out to the edge, a run down it, and a sweep back in. */
function link(a: Point, b: Point, edge: number, climbing: boolean): [Point[], Point[], Point[]] {
  const fall = b[1] - a[1];
  // Bends about as tall as they are wide, so they clear the words above and below.
  const bend = (width: number) => Math.min(fall * 0.46, clamp(Math.abs(width) * 0.9, 110, 380));
  const leaving = bend(edge - a[0]);
  const arriving = bend(edge - b[0]);
  const out: Point = [edge, a[1] + leaving];
  const back: Point = [edge, b[1] - arriving];
  const dx = edge - a[0];
  return [
    climbing
      ? // Over the top, like a ball thrown up and to the side.
        curve(a, [a[0] + dx * 0.5, a[1] - Math.abs(dx) * 0.62], [edge, a[1] - Math.abs(dx) * 0.3], out)
      : curve(a, [a[0] + dx * ROUND, a[1]], [edge, out[1] - leaving * ROUND], out),
    [out, back],
    curve(back, [edge, back[1] + arriving * ROUND], [b[0] + (edge - b[0]) * ROUND, b[1]], b),
  ];
}

/**
 * A smooth, never-falling curve through (x, y) pairs (Fritsch and Carlson), so
 * the pencil speeds up and slows down gradually as it passes each one.
 */
function monotone(xs: number[], ys: number[]): (x: number) => number {
  const n = xs.length;
  const slope = xs.slice(1).map((x, i) => (ys[i + 1] - ys[i]) / (x - xs[i]));
  const tangent = xs.map((_, i) => {
    if (i === 0) return slope[0];
    if (i === n - 1) return slope[n - 2];
    const [p, q] = [slope[i - 1], slope[i]];
    return p + q > 0 ? (2 * p * q) / (p + q) : 0;
  });
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    const i = xs.findIndex((edge) => edge > x) - 1;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const u = 1 - t;
    return (
      ys[i] * (1 + 2 * t) * u * u + h * tangent[i] * t * u * u + ys[i + 1] * t * t * (3 - 2 * t) - h * tangent[i + 1] * t * t * u
    );
  };
}

/** With `still` the whole line is there from the start and nothing moves. */
export function createTrail(root: HTMLElement, svg: SVGSVGElement, picture: HTMLElement, still: boolean): Trail | null {
  if (!root.querySelector("[data-draw]")) return null;

  const head: Trail["head"] = { x: 0, y: 0, size: 0, speed: { x: 0, y: 0 } };
  let pieces: Piece[] = [];
  let total = 0;
  /** Length of line that belongs at each distance down the page. */
  let lengthAt: (y: number) => number = () => 0;
  let firstEnd = 0;
  let lastKey = 0;
  let offset = 0;
  let drawn = 0;
  let pace = 0;
  let frame = 0;
  let last = 0;

  const measure = () => {
    const box = root.getBoundingClientRect();
    const width = root.clientWidth;
    if (!width) return;
    offset = box.top + window.scrollY;
    const small = width < 768;
    head.size = small ? 100 : 170;
    const gutter = Math.max((width - 1152) / 2 - 60, small ? 9 : 26);

    // One gradient with hard edges, so the line changes colour exactly where the page does.
    const defs = document.createElementNS(SVG, "defs");
    const gradient = document.createElementNS(SVG, "linearGradient");
    gradient.id = "trail-ink";
    gradient.setAttribute("gradientUnits", "userSpaceOnUse");
    for (const [name, value] of Object.entries({ x1: 0, y1: 0, x2: 0, y2: box.height })) gradient.setAttribute(name, `${value}`);
    for (const element of root.querySelectorAll<HTMLElement>("[data-ink]")) {
      const area = element.getBoundingClientRect();
      for (const y of [area.top, area.bottom]) {
        const stop = document.createElementNS(SVG, "stop");
        stop.setAttribute("offset", `${clamp((y - box.top) / box.height, 0, 1)}`);
        stop.setAttribute("stop-color", element.dataset.ink!);
        gradient.append(stop);
      }
    }
    defs.append(gradient);

    pieces = [];
    total = 0;
    const add = (points: Point[], fill: HTMLElement | null = null) => {
      const start = total;
      const at = points.map((point, i) => {
        if (i) total += Math.hypot(point[0] - points[i - 1][0], point[1] - points[i - 1][1]);
        return total;
      });
      const path = document.createElementNS(SVG, "path");
      path.setAttribute("d", `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}`);
      path.setAttribute("stroke", "url(#trail-ink)");
      path.setAttribute("stroke-width", small ? "4" : "6");
      path.setAttribute("stroke-dasharray", `${total - start} ${total - start + 50}`);
      pieces.push({ path, points, at, fill });
    };

    // Where on the page the pencil should be at certain lengths of line.
    const keys: number[] = [];
    const lengths: number[] = [];
    const pin = (y: number) => {
      const since = total - (lengths.at(-1) ?? 0);
      if (keys.length && since < 1) return;
      // Never more than about four times as fast as the page.
      keys.push(keys.length ? Math.max(y, keys.at(-1)! + since / 4) : y);
      lengths.push(total);
    };

    let from: { point: Point; climbing: boolean } | null = null;
    for (const element of root.querySelectorAll<HTMLElement>("[data-draw]")) {
      const area = element.getBoundingClientRect();
      if (!area.width) continue;
      const kind = element.dataset.draw!;
      const points = DRAWINGS[kind](area.left - box.left, area.top - box.top, area.width, area.height);
      if (from) {
        const rightwards = kind === "under" || kind === "rise";
        for (const part of link(from.point, points[0], rightwards ? gutter : width - gutter, from.climbing)) {
          add(part);
          pin(part[part.length - 1][1]);
        }
      } else {
        pin(points[0][1]);
      }
      add(points, element.querySelector<HTMLElement>("[data-fill]"));
      pin(points[points.length - 1][1]);
      if (!from) firstEnd = keys.at(-1)!;
      from = { point: points[points.length - 1], climbing: kind === "rise" };
    }
    lastKey = keys.at(-1)!;
    lengthAt = monotone(keys, lengths);
    svg.replaceChildren(defs, ...pieces.map((piece) => piece.path));
    drawn = Math.min(drawn, total);
    paint();
    wake();
  };

  /** How much of the line should be drawn at this scroll position. */
  const goal = () => {
    if (still) return total;
    const vh = window.innerHeight;
    const scroll = Math.max(window.scrollY - offset, 0);
    const end = Math.max(document.documentElement.scrollHeight - vh - offset, 1);
    // The pencil works a little below the middle of the window. It starts with
    // the first drawing done, and reaches the last one at the foot of the page.
    const place = vh * 0.62;
    const begin = firstEnd + (place - firstEnd) * smooth(clamp(scroll / vh, 0, 1));
    const finish = smooth(clamp((scroll - (end - vh)) / (vh * 0.95), 0, 1));
    return lengthAt(scroll + begin + (Math.max(lastKey - end, place) + 1 - place) * finish);
  };

  const paint = () => {
    const tip = still ? pieces[0].at[pieces[0].at.length - 1] : drawn;
    let placed = false;
    for (const { path, points, at, fill } of pieces) {
      const start = at[0];
      const end = at[at.length - 1];
      const done = clamp(drawn - start, 0, end - start);
      path.style.strokeDashoffset = `${end - start - done}`;
      // Round ends would leave a dot where a line hasn't begun.
      path.style.visibility = done > 0 ? "visible" : "hidden";
      fill?.style.setProperty("--fill", (done / (end - start)).toFixed(3));
      if (!placed && tip <= end) {
        placed = true;
        const i = Math.max(at.findIndex((d) => d >= tip), 1);
        const t = clamp((tip - at[i - 1]) / (at[i] - at[i - 1] || 1), 0, 1);
        head.x = points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t;
        head.y = points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t + offset;
      }
    }
    picture.style.width = `${head.size}px`;
    picture.style.transform = `translate(${head.x - head.size * PICTURE_TIP[0]}px, ${head.y - offset - head.size * PICTURE_TIP[1]}px)`;
  };

  const step = (now: number) => {
    const delta = clamp((now - last) / 1000, 0, 0.12);
    last = now;
    const target = goal();
    const { x, y } = head;
    if (still) {
      drawn = target;
    } else {
      // A weight on a soft spring that never overshoots: it gathers speed and
      // slows down, so jumpy scrolling still gives one gliding stroke.
      const pull = (pace + STIFFNESS * (drawn - target)) * delta;
      const decay = Math.exp(-STIFFNESS * delta);
      const gap = drawn - target;
      drawn = target + (gap + pull) * decay;
      pace = (pace - STIFFNESS * pull) * decay;
    }
    drawn = clamp(drawn, 0, total);
    const settled = Math.abs(target - drawn) < 0.3 && Math.abs(pace) < 4;
    if (settled) {
      drawn = target;
      pace = 0;
    }
    paint();
    head.speed = settled || !delta ? { x: 0, y: 0 } : { x: (head.x - x) / delta, y: (head.y - y) / delta };
    frame = settled ? 0 : requestAnimationFrame(step);
  };
  const wake = () => {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(step);
  };

  measure();
  const resizing = new ResizeObserver(measure);
  resizing.observe(root);
  // Headlines change width when their font arrives.
  void document.fonts.ready.then(() => svg.isConnected && measure());
  window.addEventListener("scroll", wake, { passive: true });

  return {
    head,
    dispose() {
      cancelAnimationFrame(frame);
      resizing.disconnect();
      window.removeEventListener("scroll", wake);
      svg.replaceChildren();
    },
  };
}

/** How quickly the pencil catches up with the page. */
const STIFFNESS = 8;
/** Where the tip is in public/3d/pencil.webp, as fractions of its size. */
const PICTURE_TIP = [0.15, 0.94] as const;
