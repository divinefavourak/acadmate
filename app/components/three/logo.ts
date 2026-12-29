import { Shape } from "three";

/**
 * The Acadmate figure as outlines to extrude, one per part. Drawn over
 * public/brand/mark-dark.svg on a 700 x 700 grid (y down), because that file is
 * a trace whose parts are split into overlapping slivers.
 */
type Part = { name: string; d: string; from: string; to: string };

export const LOGO_PARTS: Part[] = [
  {
    name: "body",
    d: "M169 186 C168 160 200 158 212 182 C244 236 284 276 334 304  C392 331 421 366 421 418 C420 494 366 556 302 604 C246 646 186 662 120 635 C232 588 331 494 331 425 C331 350 248 342 203 278 C182 248 170 216 169 186 Z",
    from: "#0a78ee",
    to: "#2bce93",
  },
  {
    name: "arm",
    d: "M403 333 C458 308 504 252 536 184 C546 163 567 167 567 190 C564 278 494 386 432 451 C441 404 434 362 403 333 Z",
    from: "#54ce63",
    to: "#a3e73a",
  },
  {
    name: "leg",
    d: "M174 677 C284 640 344 588 398 518 C436 468 486 458 532 480 C562 495 576 512 570 540 C562 590 504 648 454 680 C466 644 497 596 497 574 C497 556 478 556 456 562 C372 584 316 660 174 677 Z",
    from: "#12b8c3",
    to: "#a3e73a",
  },
  { name: "head", d: "M333 260 C333 195 431 195 431 260 C431 325 333 325 333 260 Z", from: "#0a78ee", to: "#34d97d" },
  { name: "cap", d: "M282 204 L368 148 L456 183 L417 206 L418 213 C392 194 350 196 330 228 L327 220 Z", from: "#0a78ee", to: "#98e530" },
  { name: "tassel", d: "M445 186 L453 184 L457 211 L461 215 L467 252 L447 255 L445 215 L449 211 Z", from: "#ffc14d", to: "#feb12c" },
  {
    name: "halo",
    d: "M286 140 C250 136 238 100 316 80 C380 64 478 64 485 88 C470 74 384 76 328 91 C274 106 262 126 286 140 Z",
    from: "#ffc14d",
    to: "#feb12c",
  },
  { name: "spark", d: "M523 20 C527 44 534 51 557 55 C534 59 527 66 523 90 C519 66 512 59 489 55 C512 51 519 44 523 20 Z", from: "#ffd166", to: "#feb12c" },
];

/** Reads the M, L, C and Z commands above into a Shape: 1 unit is 100 grid squares, centred, y up. */
export function logoShape(d: string): Shape {
  const shape = new Shape();
  const x = (n: number) => (n - 350) / 100;
  const y = (n: number) => (350 - n) / 100;
  for (const [, command, args] of d.matchAll(/([MLC])([^MLCZ]*)/g)) {
    const n = args.trim().split(/\s+/).map(Number);
    if (command === "M") shape.moveTo(x(n[0]), y(n[1]));
    else if (command === "L") shape.lineTo(x(n[0]), y(n[1]));
    else shape.bezierCurveTo(x(n[0]), y(n[1]), x(n[2]), y(n[3]), x(n[4]), y(n[5]));
  }
  shape.closePath();
  return shape;
}
