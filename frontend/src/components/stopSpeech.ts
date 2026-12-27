/// <reference types="onnxruntime-web" />
import FFT from "fft.js";
import { InferenceSession, Tensor } from "onnxruntime-web/webgpu";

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

async function asset(name: string) {
  const url = root + name;
  const cache = await caches.open("dbars-stop-model-v1").catch(() => undefined);
  const saved = await cache?.match(url);
  if (saved) return saved;
  const response = await fetch(url, { credentials: "omit" });
  if (!response.ok) throw new Error("Speech model download failed");
  await cache?.put(url, response.clone()).catch(() => undefined);
  return response;
}

let current: { lang: string; session: InferenceSession; tokens: string[] } | undefined;

export async function recognizeStop(audio: Float32Array, lang: "en" | "kn") {
  if (current?.lang !== lang) {
    await current?.session.release();
    current = undefined;
    const vocab = await asset(lang === "kn" ? "tokens.txt" : "tokens_en.txt");
    const tokens = (await vocab.text()).trim().split(/\r?\n/).map(line => line.split(" ")[0]);
    const model = await asset("indic_conformer_" + lang + ".onnx");
    const session = await InferenceSession.create(new Uint8Array(await model.arrayBuffer()), { executionProviders: ["wasm"] });
    current = { session, tokens, lang };
  }
  self.postMessage({ status: "transcribing" });
  const { session, tokens } = current;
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
