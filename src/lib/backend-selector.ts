import "@tensorflow/tfjs-backend-webgpu";
import * as tf from "@tensorflow/tfjs";

/**
 * Initializes TF.js with the best available backend.
 * Falls back: WebGPU → WebGL → TF.js default (CPU).
 * Safe to call from both main thread and Web Worker.
 *
 * @returns The name of the active backend.
 */
export async function initTFBackend(): Promise<string> {
	const backends: string[] = ["webgpu", "webgl"];

	for (const backend of backends) {
		try {
			await tf.setBackend(backend);
			await tf.ready();
			const active = tf.getBackend();
			console.log(`TF.js backend: ${active}`);
			return active;
		} catch (error) {
			console.warn(`TF.js ${backend} backend unavailable`, error);
		}
	}

	// Should never reach here — TF.js always has a CPU fallback
	await tf.ready();
	const active = tf.getBackend();
	console.log(`TF.js backend: ${active}`);
	return active;
}

/** The parts of the active backend that show whether its graphics device is alive. */
const graphics = () =>
	tf.backend() as {
		gpgpu?: { gl: WebGLRenderingContext };
		device?: { lost: Promise<unknown> }; // WebGPU
	};

/** Call `tell` if the active backend loses its graphics device, as after a driver reset. */
export function onGraphicsLost(tell: () => void): void {
	const { gpgpu, device } = graphics();
	gpgpu?.gl.canvas.addEventListener("webglcontextlost", tell);
	void device?.lost.then(tell);
}

/**
 * Throw if the graphics device is gone. Reads from a lost device do not fail,
 * they give zeros, so ask before trusting what was read.
 */
export async function checkGraphics(): Promise<void> {
	const { gpgpu, device } = graphics();
	const later = new Promise((done) => setTimeout(done, 0, "alive"));
	const state = await Promise.race([device?.lost ?? later, later]);
	if (gpgpu?.gl.isContextLost() || state !== "alive")
		throw new Error("The graphics device was lost. Train again.");
}
