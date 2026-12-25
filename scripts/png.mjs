// Minimal grayscale PNG writer for contact sheets. No dependencies.
import { deflateSync } from "node:zlib";

const table = new Uint32Array(256).map((_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});

function crc32(bytes) {
	let c = 0xffffffff;
	for (const b of bytes) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
	const out = Buffer.alloc(12 + data.length);
	out.writeUInt32BE(data.length, 0);
	out.write(type, 4, "ascii");
	data.copy(out, 8);
	out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
	return out;
}

export function encodeGrayPng(pixels, width, height) {
	const raw = Buffer.alloc((width + 1) * height);
	for (let y = 0; y < height; y++) {
		raw.set(pixels.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
	}
	const head = Buffer.alloc(13);
	head.writeUInt32BE(width, 0);
	head.writeUInt32BE(height, 4);
	head[8] = 8; // 8-bit grayscale
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk("IHDR", head),
		chunk("IDAT", deflateSync(raw)),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

/** Tile 28x28 digits (0..255 ink) into a sheet: dark ink on a light page. */
export function digitSheet(images, count, cols, scale = 4, gap = 4) {
	const cell = 28 * scale + gap;
	const rows = Math.ceil(count / cols);
	const w = cols * cell + gap;
	const h = rows * cell + gap;
	const px = new Uint8Array(w * h).fill(245);
	for (let n = 0; n < count; n++) {
		const ox = gap + (n % cols) * cell;
		const oy = gap + Math.floor(n / cols) * cell;
		for (let y = 0; y < 28 * scale; y++) {
			for (let x = 0; x < 28 * scale; x++) {
				const v =
					images[n * 784 + Math.floor(y / scale) * 28 + Math.floor(x / scale)];
				px[(oy + y) * w + ox + x] = 255 - Math.round((v * 235) / 255) - 10;
			}
		}
	}
	return { pixels: px, width: w, height: h };
}
