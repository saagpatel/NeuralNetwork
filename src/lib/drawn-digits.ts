/**
 * Digits drawn from a few strokes with a seeded random generator.
 *
 * The renderer uses only add, subtract, multiply, divide and square root, so a
 * seed gives the same bytes in every browser and in Node. Do not add sin, cos,
 * pow, exp or log here: engines round those differently.
 */

export const DIGIT_SIZE = 28;
export const DIGIT_PIXELS = DIGIT_SIZE * DIGIT_SIZE;
/**
 * Target length of the longest side, measured with the pen at its usual width.
 * Pressure adds up to 0.2 pen widths and the soft edge adds 1, so at the widest
 * pen (3 * 1.6 * 1.15) ink covers under 22.2 pixels. That touches 23 at most.
 */
export const INK_BOX = 20;
export const INK_REACH = 23;
/** Digits whose ink is further than this from the middle are moved back. */
export const CENTER_TOLERANCE = 1.5;
const CENTER = DIGIT_SIZE / 2;

/** wobble: 0 tidy to 1 loose. slant: shear, positive leans right. thickness: pen width multiplier. */
export interface DrawParams {
	wobble: number;
	slant: number;
	thickness: number;
}

/** The pen settings drawDigit accepts, lowest and highest. */
export const DRAW_LIMITS: Readonly<
	Record<keyof DrawParams, readonly [number, number]>
> = {
	wobble: [0, 1],
	slant: [-0.5, 0.5],
	thickness: [0.6, 1.6],
};

export const DEFAULT_DRAW_PARAMS: DrawParams = {
	wobble: 0.7,
	slant: 0.1,
	thickness: 1,
};

/** A stroke is a closed flag (1 or 0), then anchors as x y x y ..., in one string. */
type Stroke = string;
type Shape = readonly Stroke[];

/** Two or three ways to write each digit. Anchors are smoothed into curves. */
const SHAPES: readonly (readonly Shape[])[] = [
	// 0: oval, and an open one that overshoots where it started
	[
		["1 0.3 0 0.55 0.1 0.62 0.5 0.55 0.9 0.3 1 0.05 0.9 -0.02 0.5 0.05 0.1"],
		[
			"0 0.42 0.02 0.12 0.12 0 0.5 0.12 0.92 0.38 1 0.6 0.85 0.66 0.5 0.58 0.15 0.44 0.02 0.36 0.1",
		],
	],
	// 1: plain, with a flag, with a flag and a base
	[
		["0 0.28 0 0.3 0.5 0.32 1"],
		["0 0.05 0.22 0.2 0.08 0.33 0 0.32 0.5 0.3 1"],
		["0 0.05 0.22 0.2 0.08 0.33 0 0.32 0.5 0.3 1", "0 0.05 1 0.3 1 0.55 1"],
	],
	// 2: curved base, and flat base
	[
		[
			"0 0.02 0.2 0.12 0.04 0.33 0 0.55 0.07 0.6 0.27 0.5 0.45 0.2 0.75 0 1 0.3 0.98 0.65 1",
		],
		["0 0.05 0.22 0.3 0 0.55 0.15 0.45 0.5 0.02 1 0.02 1 0.35 1 0.65 1"],
	],
	// 3: round top, and flat top
	[
		[
			"0 0.05 0.12 0.28 0 0.52 0.1 0.5 0.32 0.2 0.48 0.2 0.48 0.5 0.58 0.62 0.78 0.4 1 0.15 0.98 0 0.85",
		],
		[
			"0 0 0.05 0.3 0 0.6 0 0.35 0.4 0.35 0.4 0.55 0.5 0.62 0.78 0.4 1 0.1 0.95 0 0.82",
		],
	],
	// 4: open top, and closed top
	[
		[
			"0 0.45 0 0.1 0.55 0.1 0.55 0.02 0.68 0.35 0.68 0.65 0.68",
			"0 0.5 0.15 0.5 0.6 0.5 1",
		],
		["0 0.5 0 0 0.7 0 0.7 0.35 0.72 0.65 0.72", "0 0.5 0 0.5 0.5 0.5 1"],
		[
			"0 0.1 0 0.08 0.35 0.12 0.7 0.12 0.7 0.4 0.72 0.65 0.7",
			"0 0.45 0 0.46 0.5 0.47 1",
		],
	],
	// 5: two strokes, and one stroke
	[
		[
			"0 0.58 0.02 0.3 0.01 0.1 0",
			"0 0.1 0 0.06 0.25 0.04 0.45 0.04 0.45 0.3 0.4 0.55 0.5 0.62 0.72 0.45 0.95 0.2 1 0 0.88",
		],
		[
			"0 0.6 0 0.1 0.02 0.1 0.02 0.05 0.45 0.05 0.45 0.35 0.4 0.6 0.55 0.6 0.8 0.35 1 0.1 0.95 0 0.85",
		],
	],
	// 6: closed loop, and open loop
	[
		[
			"0 0.5 0 0.2 0.2 0.05 0.55 0.1 0.88 0.35 1 0.58 0.88 0.58 0.62 0.35 0.5 0.12 0.62",
		],
		[
			"0 0.55 0.05 0.25 0.25 0.05 0.6 0.15 0.95 0.4 1 0.6 0.8 0.5 0.58 0.25 0.55 0.1 0.7",
		],
	],
	// 7: plain, and crossed
	[
		["0 0 0.02 0.3 0 0.62 0 0.5 0.35 0.3 0.7 0.2 1"],
		[
			"0 0 0.05 0.3 0 0.62 0 0.5 0.35 0.3 0.7 0.2 1",
			"0 0.12 0.52 0.3 0.52 0.5 0.5",
		],
	],
	// 8: one stroke that crosses, and two stacked loops
	[
		[
			"0 0.52 0.12 0.3 0 0.1 0.12 0.12 0.35 0.3 0.48 0.55 0.65 0.55 0.88 0.3 1 0.05 0.88 0.08 0.65 0.3 0.48 0.5 0.35 0.52 0.12",
		],
		[
			"1 0.3 0 0.5 0.08 0.5 0.3 0.3 0.5 0.1 0.3 0.1 0.08",
			"1 0.3 0.46 0.58 0.58 0.6 0.85 0.3 1 0 0.85 0.02 0.58",
		],
	],
	// 9: straight tail, and one-stroke curved tail
	[
		[
			"1 0.32 0 0.58 0.12 0.58 0.4 0.32 0.58 0.06 0.4 0.06 0.12",
			"0 0.58 0.28 0.55 0.65 0.45 1",
		],
		[
			"0 0.58 0.25 0.4 0 0.12 0.1 0.08 0.4 0.35 0.55 0.58 0.3 0.56 0.7 0.4 1 0.25 0.98",
		],
	],
];

/** Small seeded generator (mulberry32). Integer maths only until the last divide. */
export function makeRng(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Mix a seed and an index into one 32-bit seed. */
export function mixSeed(seed: number, index: number): number {
	let h = Math.imul((seed >>> 0) ^ 0x9e3779b9, 0x85ebca6b);
	h = Math.imul(h ^ (index >>> 0) ^ (h >>> 15), 0xc2b2ae35);
	return (h ^ (h >>> 13)) >>> 0;
}

/** Roughly normal, mean 0, spread 1. Sum of uniforms, no log or cos. */
function gauss(rng: () => number): number {
	return (rng() + rng() + rng() + rng() - 2) * 1.7320508;
}

interface XY {
	x: number;
	y: number;
}

/** Turn anchors into a smooth polyline (quadratic B-spline through midpoints). */
function smooth(pts: readonly XY[], closed: boolean): XY[] {
	const q: XY[] = closed ? [...pts] : [pts[0], ...pts, pts[pts.length - 1]];
	const out: XY[] = [];
	const steps = 6;
	const count = closed ? q.length : q.length - 2;
	for (let i = 0; i < count; i++) {
		const a = q[i];
		const b = q[(i + 1) % q.length];
		const c = q[(i + 2) % q.length];
		const sx = (a.x + b.x) / 2;
		const sy = (a.y + b.y) / 2;
		const ex = (b.x + c.x) / 2;
		const ey = (b.y + c.y) / 2;
		for (let k = 0; k <= steps; k++) {
			const t = k / steps;
			const u = 1 - t;
			out.push({
				x: u * u * sx + 2 * u * t * b.x + t * t * ex,
				y: u * u * sy + 2 * u * t * b.y + t * t * ey,
			});
		}
	}
	return out;
}

/** Paint a soft line segment into the image, keeping the strongest value. */
function paintSegment(img: Float64Array, a: XY, b: XY, half: number): void {
	const reach = half + 1;
	const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - reach));
	const x1 = Math.min(DIGIT_SIZE - 1, Math.ceil(Math.max(a.x, b.x) + reach));
	const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - reach));
	const y1 = Math.min(DIGIT_SIZE - 1, Math.ceil(Math.max(a.y, b.y) + reach));
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const len2 = dx * dx + dy * dy;
	for (let py = y0; py <= y1; py++) {
		for (let px = x0; px <= x1; px++) {
			const cx = px + 0.5 - a.x;
			const cy = py + 0.5 - a.y;
			let t = len2 > 0 ? (cx * dx + cy * dy) / len2 : 0;
			t = t < 0 ? 0 : t > 1 ? 1 : t;
			const ex = cx - t * dx;
			const ey = cy - t * dy;
			const d = Math.sqrt(ex * ex + ey * ey);
			let v = half + 0.5 - d;
			v = v < 0 ? 0 : v > 1 ? 1 : v;
			const i = py * DIGIT_SIZE + px;
			if (v > img[i]) img[i] = v;
		}
	}
}

/**
 * Draw one digit. The same label, seed and params always give the same bytes.
 * Ink is 0 to 255, about 20 pixels on its longest side and never more than 23,
 * with its center of mass within 1.5 pixels of the middle, across and down.
 * Throws a RangeError for settings outside DRAW_LIMITS.
 */
export function drawDigit(
	label: number,
	seed: number,
	params: DrawParams = DEFAULT_DRAW_PARAMS,
): Uint8Array {
	for (const key of ["wobble", "slant", "thickness"] as const) {
		const [low, high] = DRAW_LIMITS[key];
		if (!(params[key] >= low && params[key] <= high)) {
			throw new RangeError(`${key} must be from ${low} to ${high}`);
		}
	}
	const rng = makeRng(seed);
	const variants = SHAPES[label];
	if (!variants) throw new RangeError(`No shape for digit ${label}`);
	const shape = variants[Math.floor(rng() * variants.length)];
	const wobble = params.wobble;

	// Per-digit proportions, lean and tilt.
	const widthScale = 0.78 + rng() * 0.4;
	const lean = params.slant + gauss(rng) * (0.04 + 0.08 * wobble);
	const tilt = gauss(rng) * 0.06 * wobble;
	const sigma = 0.06 * wobble;
	const bend = 0.04 * wobble;

	const lines: XY[][] = [];
	const pressure: number[][] = [];
	for (const stroke of shape) {
		const shiftX = gauss(rng) * bend;
		const shiftY = gauss(rng) * bend;
		const nums = stroke.split(" ").map(Number);
		const anchors: XY[] = [];
		for (let k = 1; k < nums.length; k += 2) {
			const px = nums[k];
			const py = nums[k + 1];
			let x = px + shiftX + gauss(rng) * sigma;
			let y = py + shiftY + gauss(rng) * sigma;
			x = (x - 0.3) * widthScale;
			y -= 0.5;
			// Small-angle tilt, then shear for the lean.
			const rx = x - tilt * y;
			const ry = y + tilt * x;
			anchors.push({ x: rx - lean * ry, y: ry });
		}
		let line = smooth(anchors, nums[0] === 1);
		if (nums[0] === 0 && wobble > 0) {
			// Pens start and stop a little early or late.
			const trimStart = Math.floor(rng() * wobble * 2.5);
			const trimEnd = Math.floor(rng() * wobble * 2.5);
			if (line.length - trimStart - trimEnd >= 4) {
				line = line.slice(trimStart, line.length - trimEnd);
			}
		}
		lines.push(line);
		pressure.push([0.8 + rng() * 0.4, 0.8 + rng() * 0.4, 0.8 + rng() * 0.4]);
	}

	const penWidth = 3 * params.thickness * (0.85 + rng() * 0.3);

	// Bounding box and center of mass (length-weighted midpoints).
	let minX = Infinity;
	let maxX = -Infinity;
	let minY = Infinity;
	let maxY = -Infinity;
	let mass = 0;
	let mx = 0;
	let my = 0;
	for (const line of lines) {
		for (let i = 0; i < line.length; i++) {
			const p = line[i];
			if (p.x < minX) minX = p.x;
			if (p.x > maxX) maxX = p.x;
			if (p.y < minY) minY = p.y;
			if (p.y > maxY) maxY = p.y;
			if (i > 0) {
				const q = line[i - 1];
				const w = Math.sqrt(
					(p.x - q.x) * (p.x - q.x) + (p.y - q.y) * (p.y - q.y),
				);
				mass += w;
				mx += w * (p.x + q.x) * 0.5;
				my += w * (p.y + q.y) * 0.5;
			}
		}
	}
	const span = Math.max(maxX - minX, maxY - minY, 1e-6);
	const scale = (INK_BOX - penWidth) / span;
	// Put the center of mass at the middle, then keep the ink inside the frame.
	let offX = CENTER - (mass > 0 ? mx / mass : (minX + maxX) / 2) * scale;
	let offY = CENTER - (mass > 0 ? my / mass : (minY + maxY) / 2) * scale;
	const margin = 1 + penWidth / 2;
	offX = Math.min(
		Math.max(offX, margin - minX * scale),
		DIGIT_SIZE - margin - maxX * scale,
	);
	offY = Math.min(
		Math.max(offY, margin - minY * scale),
		DIGIT_SIZE - margin - maxY * scale,
	);

	const img = new Float64Array(DIGIT_PIXELS);
	for (let s = 0; s < lines.length; s++) {
		const line = lines[s];
		const [p0, p1, p2] = pressure[s];
		for (let i = 1; i < line.length; i++) {
			// Pen pressure drifts along the stroke between three random values.
			const t = (i / (line.length - 1)) * 2;
			const press = t < 1 ? p0 + (p1 - p0) * t : p1 + (p2 - p1) * (t - 1);
			paintSegment(
				img,
				{ x: line[i - 1].x * scale + offX, y: line[i - 1].y * scale + offY },
				{ x: line[i].x * scale + offX, y: line[i].y * scale + offY },
				(penWidth * press) / 2,
			);
		}
	}

	const out = new Uint8Array(DIGIT_PIXELS);
	for (let i = 0; i < DIGIT_PIXELS; i++) out[i] = Math.round(img[i] * 255);
	return recenter(out);
}

/**
 * The strokes are centered by length, and a heavy pen or crossing strokes can
 * pull the ink itself away from there. Move such a digit by whole pixels, which
 * keeps its shape. The others are returned as they are.
 */
function recenter(img: Uint8Array): Uint8Array {
	let mass = 0;
	let mx = 0;
	let my = 0;
	for (let i = 0; i < DIGIT_PIXELS; i++) {
		mass += img[i];
		mx += img[i] * ((i % DIGIT_SIZE) + 0.5);
		my += img[i] * (Math.floor(i / DIGIT_SIZE) + 0.5);
	}
	const move = (at: number) =>
		Math.abs(at - CENTER) > CENTER_TOLERANCE ? Math.round(CENTER - at) : 0;
	const dx = move(mx / mass);
	const dy = move(my / mass);
	if (dx === 0 && dy === 0) return img;
	const out = new Uint8Array(DIGIT_PIXELS);
	for (let i = 0; i < DIGIT_PIXELS; i++) {
		if (img[i] === 0) continue;
		out[
			(Math.floor(i / DIGIT_SIZE) + dy) * DIGIT_SIZE + (i % DIGIT_SIZE) + dx
		] = img[i];
	}
	return out;
}

/** images: count × 784 values in 0..255. labels: 0 to 9 in rotation, so any prefix is balanced. */
export interface DigitSet {
	images: Uint8Array;
	labels: Uint8Array;
}

/** Draw `count` digits. Digit i depends only on seed, i and params. */
export function generateDrawnSet(
	count: number,
	seed: number,
	params: DrawParams = DEFAULT_DRAW_PARAMS,
): DigitSet {
	const images = new Uint8Array(count * DIGIT_PIXELS);
	const labels = new Uint8Array(count);
	for (let i = 0; i < count; i++) {
		const label = i % 10;
		labels[i] = label;
		images.set(drawDigit(label, mixSeed(seed, i), params), i * DIGIT_PIXELS);
	}
	return { images, labels };
}

/** FNV-1a over bytes, as 8 hex digits. For pixel-hash tests. */
export function hashBytes(bytes: Uint8Array): string {
	let h = 0x811c9dc5;
	for (let i = 0; i < bytes.length; i++) {
		h = Math.imul(h ^ bytes[i], 0x01000193) >>> 0;
	}
	return h.toString(16).padStart(8, "0");
}
