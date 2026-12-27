/// <reference types="onnxruntime-web" />
import FFT from "fft.js";
import { env, InferenceSession, Tensor } from "onnxruntime-web/wasm";
import runtime from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";

env.wasm.numThreads = 1;
env.wasm.wasmPaths = { mjs: new URL(runtime, self.location.href).href, wasm: new URL(wasm, self.location.href).href };

const root = "https://huggingface.co/remiai3/STT_MODELS_FOR_APP/resolve/667748c1d78e6d9265e8c4cba804095842e99047/";
const fft = new FFT(512);
const windowWeights = Float64Array.from({ length: 320 }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / 319));

// NeMo uses 80 area-normalized Slaney mel filters from 0 to 8 kHz.
const edges = Array.from({ length: 82 }, (_, i) => {
  const mel = (15 + 27 * Math.log(8) / Math.log(6.4)) * i / 81;
  return mel < 15 ? mel / 0.015 : 1000 * 6.4 ** ((mel - 15) / 27);
});
const filters = edges.slice(0, 80).map((left, band) => {
  const center = edges[band + 1], right = edges[band + 2];
  const weights = [];
  for (let bin = Math.ceil(left / 31.25); bin * 31.25 < right; bin++) {
    const hz = bin * 31.25;
    const scale = Math.min((hz - left) / (center - left), (right - hz) / (right - center));
    weights.push({ bin, weight: 2 * scale / (right - left) });
  }
  return weights;
});

function features(audio: Float32Array) {
  // Long pauses before tapping Finish distort per-band normalization.
  // Keep 100 ms around quiet consonants before adding the fixed padding.
  let start = 0, end = audio.length;
  while (start < end && Math.abs(audio[start]) < .005) start++;
  while (end > start && Math.abs(audio[end - 1]) < .005) end--;
  const samples = audio.subarray(Math.max(0, start - 1600), end + 1600);
  // Center 20 ms frames every 10 ms. Pad both ends for short stop names.
  const padded = new Float32Array(samples.length + 8000);
  for (let i = 0; i < samples.length; i++) padded[i + 4000] = samples[i] - 0.97 * (samples[i-1] ?? 0);
  const frames = 1 + Math.floor(padded.length / 160);
  const values = new Float32Array(80 * frames);
  const input = new Float64Array(512), power = new Float64Array(257);
  const spectrum = fft.createComplexArray();
  for (let t = 0; t < frames; t++) {
    const offset = t * 160 - 160;
    for (let i = 0; i < 320; i++) input[96+i] = (padded[offset+i] ?? 0) * windowWeights[i];
    fft.realTransform(spectrum, input);
    for (let i = 0; i < power.length; i++) power[i] = spectrum[2*i] ** 2 + spectrum[2*i+1] ** 2;
    filters.forEach((filter, band) => {
      let energy = 2 ** -24;
      for (const { bin, weight } of filter) energy += power[bin] * weight;
      values[band * frames + t] = Math.log(energy);
    });
  }
  for (let i = 0; i < values.length; i += frames) {
    const band = values.subarray(i, i + frames);
    const mean = band.reduce((sum, x) => sum + x, 0) / frames;
    const std = Math.sqrt(band.reduce((sum, x) => sum + (x - mean) ** 2, 0) / frames);
    for (let j = 0; j < frames; j++) band[j] = (band[j] - mean) / (std + 1e-5);
  }
  return { audio_signal: new Tensor("float32", values, [1, 80, frames]), length: new Tensor("int64", BigInt64Array.of(BigInt(frames)), [1]) };
}

type Manifest = {
  length: number;
  parts: string[];
  tokens: string;
  ranges: [number, number, number][];
};

// Reverse pack-speech.mjs in the worker. Only the downloaded representation is cached.
function unpack(bytes: Uint8Array, manifest: Manifest) {
  const result = new Uint8Array(manifest.length);
  const input = new DataView(bytes.buffer), output = new DataView(result.buffer);
  let cursor = 0, target = 0;
  for (const [offset, length, width] of manifest.ranges) {
    result.set(bytes.subarray(cursor, cursor + offset - target), target);
    cursor += offset - target;
    target = offset;
    while (target < offset + length) {
      if (width === 4) {
        const scale = input.getFloat32(cursor, true);
        cursor += 4;
        for (let j = 0; j < 128; j++) {
          output.setFloat32(target, scale * input.getInt8(cursor++), true);
          target += 4;
        }
      } else {
        const low = bytes[cursor++], step = bytes[cursor++] / 15;
        for (let j = 0; j < 64; j++) {
          const pair = bytes[cursor++];
          result[target++] = low + Math.round((pair & 15) * step);
          result[target++] = low + Math.round((pair >> 4) * step);
        }
      }
    }
  }
  if (target + bytes.length - cursor !== result.length) throw new Error("Incomplete speech model");
  result.set(bytes.subarray(cursor), target);
  return result;
}

async function loadAssets(lang: string) {
  const cache = await self.caches?.open("dbars-stop-model-v1").catch(() => undefined);
  // Reuse previous installations without requesting the original files over the network.
  const existing = async (file: string) => {
    const url = root + file;
    const saved = await cache?.match(url);
    // The standalone Docker image and dev server do not run the packing step.
    if (saved || (!import.meta.env.DEV && import.meta.env.VITE_API_URL !== "/dbars-api")) return saved;
    const original = await fetch(url, { credentials: "omit" });
    if (!original.ok) throw new Error("Speech download failed");
    await cache?.put(url, original.clone()).catch(() => undefined);
    return original;
  };
  const model = await existing("indic_conformer_" + lang + ".onnx");
  const vocab = await existing(lang === "kn" ? "tokens.txt" : "tokens_en.txt");
  if (model && vocab) return { weights: new Uint8Array(await model.arrayBuffer()), text: await vocab.text() };

  const base = new URL("/speech-v1/" + lang + "/", self.location.href);
  const index = new URL("model.json", base);
  const response = await cache?.match(index) ?? await fetch(index);
  const manifest: Manifest = await response.json();
  if (manifest.length !== (lang === "en" ? 174610057 : 197595728) || manifest.parts.length > 24) {
    throw new Error("Invalid speech manifest");
  }
  const size = 4194304;
  const packed = new Uint8Array(manifest.parts.length * size);
  let next = 0, length = 0, loaded = 0;
  async function download() {
    while (next < manifest.parts.length) {
      const i = next++, hash = manifest.parts[i];
      if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("Invalid speech file");
      const url = new URL(hash + ".bin", base);
      const saved = await cache?.match(url);
      const data = await (saved ?? await fetch(url)).arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
      if (Array.from(digest, x => x.toString(16).padStart(2, "0")).join("") !== hash) {
        await cache?.delete(url);
        throw new Error("Speech file damaged");
      }
      packed.set(new Uint8Array(data), i * size);
      length += data.byteLength;
      self.postMessage({ progress: Math.round(++loaded * 100 / manifest.parts.length) });
      if (!saved) await cache?.put(url, new Response(data)).catch(() => undefined);
    }
  }
  await Promise.all(Array.from({ length: 4 }, download));
  await cache?.put(index, new Response(JSON.stringify(manifest))).catch(() => undefined);
  return { weights: unpack(packed.subarray(0, length), manifest), text: manifest.tokens };
}

async function loadSession(lang: string) {
  const { weights, text } = await loadAssets(lang);
  const tokens = text.trim().split(/\r?\n/).map(line => line.split(" ")[0]);
  const session = await InferenceSession.create(weights, { executionProviders: ["wasm"] });
  return { session, tokens };
}

let pending: ReturnType<typeof loadSession> | undefined;

async function recognizeStop(audio: Float32Array) {
  const { session, tokens } = await pending!;
  self.postMessage({ status: "transcribing" });
  const { logprobs } = await session.run(features(audio));
  if (logprobs.dims[2] !== tokens.length || tokens[tokens.length - 1] !== "<blk>") throw new Error("Unexpected vocabulary");
  const scores = logprobs.data as Float32Array;
  // Greedy CTC decoding collapses repeats before removing blanks.
  let previous = -1, text = "";
  for (let i = 0; i < scores.length; i += tokens.length) {
    let best = 0;
    for (let j = 1; j < tokens.length; j++) if (scores[i+j] > scores[i+best]) best = j;
    if (best !== previous && best > 0 && best < tokens.length - 1) text += tokens[best];
    previous = best;
  }
  return text.replace(/\u2581/g, " ").trim();
}

self.onmessage = async ({ data }) => {
  try {
    pending ??= loadSession(data.lang);
    if (data.audio) self.postMessage({ text: await recognizeStop(data.audio) });
    else await pending;
  } catch {
    self.postMessage({ error: "Could not load speech. Retry to resume or type the stop." });
  }
};
