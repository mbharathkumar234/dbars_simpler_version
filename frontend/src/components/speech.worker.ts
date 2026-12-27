import { recognizeStop } from "./stopSpeech";
import { env, pipeline } from "@huggingface/transformers";

import runtime from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";

// Use the same pinned runtime as the bundle. Only model data comes from the Hub.
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.wasmPaths = {
    mjs: new URL(runtime, self.location.href).href,
    wasm: new URL(wasm, self.location.href).href,
  };
}
env.allowLocalModels = false;
env.useBrowserCache = true;

const loadModel = () => pipeline("automatic-speech-recognition", "Xenova/whisper-tiny", {
  device: "wasm",
  dtype: "q8",
  revision: "5332fcc35e32a33b86612b9a57a89be7906102b1",
});
let model: ReturnType<typeof loadModel> | undefined;

self.onmessage = async ({ data }) => {
  try {
    if (data.single && (data.lang === "kn" || data.lang === "en")) {
      const text = await recognizeStop(data.audio, data.lang);
      self.postMessage({ text });
      return;
    }
    const transcribe = await (model ??= loadModel());
    self.postMessage({ status: "transcribing" });
    const result = await transcribe(data.audio, {
      language: data.lang,
      task: "transcribe",
      max_new_tokens: data.single ? 20 : 48,
    });
    self.postMessage({ text: (Array.isArray(result) ? result[0] : result).text.trim() });
  } catch {
    self.postMessage({ error: "Speech model unavailable. Check your connection or type the stops." });
  }
};
