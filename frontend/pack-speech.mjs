// Render build only. Model weights never enter Git or the PWA precache.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import protobuf from "protobufjs/minimal.js";

const root = "https://huggingface.co/remiai3/STT_MODELS_FOR_APP/resolve/667748c1d78e6d9265e8c4cba804095842e99047/";
const hashes = {
  "indic_conformer_en.onnx": "28b9261a53028a7c99ff0799f44fb53f19c78b68cc4cf40637ac9c16cb1fbc6f",
  "indic_conformer_kn.onnx": "b226ce7e4ea35b0dd66991964bd00e011b6b14b0fcdf4f7d1cccd777781c94dc",
  "tokens_en.txt": "88e3f9f3a5ea2b0bec820be9adcc6d1cb191d8bccd6e93e458edfecc9d6d802d",
  "tokens.txt": "ee60967630213f31951817ac8b402b92ec18cce80718a24a49b388e56672dfb2",
};
const digest = data => createHash("sha256").update(data).digest("hex");

async function source(file) {
  for (let attempt = 1; ; attempt++) {
    try {
      const bytes = process.env.SPEECH_SOURCE
        ? await readFile(process.env.SPEECH_SOURCE + "/" + file)
        : Buffer.from(await (await fetch(root + file, { signal: AbortSignal.timeout(150000) })).arrayBuffer());
      if (digest(bytes) !== hashes[file]) throw new Error("Speech asset checksum mismatch: " + file);
      return bytes;
    } catch (error) {
      if (attempt >= 3 || process.env.SPEECH_SOURCE) throw error;
    }
  }
}

// Inspect ModelProto.graph (7), GraphProto.initializer (5) and TensorProto
// data_type (2), raw_data (9). Keep the graph and small tensors byte-for-byte.
function* fields(bytes, wanted) {
  const reader = protobuf.Reader.create(bytes);
  while (reader.pos < reader.len) {
    const tag = reader.uint32();
    if (tag >>> 3 === wanted) yield reader.bytes();
    else reader.skipType(tag & 7);
  }
}

function pack(source) {
  const output = Buffer.allocUnsafe(source.length);
  const ranges = [];
  let start = 0, cursor = 0;
  const [graph] = fields(source, 7);
  const tensors = [...fields(graph, 5)];
  // Constant nodes can also hold a large positional encoding tensor.
  for (const node of fields(graph, 1)) {
    if (node.length < 32768) continue;
    for (const attribute of fields(node, 5)) tensors.push(...fields(attribute, 5));
  }
  for (const tensor of tensors.sort((a, b) => a.byteOffset - b.byteOffset)) {
    const reader = protobuf.Reader.create(tensor);
    let type, raw;
    while (reader.pos < reader.len) {
      const tag = reader.uint32();
      if (tag >>> 3 === 2) type = reader.uint32();
      else if (tag >>> 3 === 9) raw = reader.bytes();
      else reader.skipType(tag & 7);
    }
    if (!raw || raw.length < 32768 || ![1, 2].includes(type)) continue;
    const offset = raw.byteOffset - source.byteOffset;
    const width = type === 1 ? 4 : 1;
    if (raw.length % (128 * width)) throw new Error("Unexpected tensor length");
    ranges.push([offset, raw.length, width]);
    cursor += source.copy(output, cursor, start, offset);
    start = offset + raw.length;
    // Each 128-weight group has its own scale so outliers stay local.
    for (let i = 0; i < raw.length; i += 128 * width) {
      if (width === 4) {
        let peak = 0;
        for (let j = i; j < i+512; j += 4) peak = Math.max(peak, Math.abs(raw.readFloatLE(j)));
        const scale = peak / 127 || 1;
        cursor = output.writeFloatLE(scale, cursor);
        for (let j = i; j < i+512; j += 4) output[cursor++] = Math.round(raw.readFloatLE(j) / scale);
      } else {
        let low = 255, high = 0;
        for (let j = i; j < i+128; j++) {
          low = Math.min(low, raw[j]);
          high = Math.max(high, raw[j]);
        }
        output[cursor++] = low;
        output[cursor++] = high - low;
        const gain = 15 / (high - low || 1);
        for (let j = i; j < i+128; j += 2) {
          output[cursor++] = Math.round((raw[j]-low)*gain) | Math.round((raw[j+1]-low)*gain) << 4;
        }
      }
    }
  }
  cursor += source.copy(output, cursor, start);
  if (cursor > 85000000) throw new Error("Unexpected speech download size");
  return { bytes: output.subarray(0, cursor), ranges };
}

for (const lang of ["en", "kn"]) {
  const dir = "dist/speech-v1/" + lang + "/";
  await mkdir(dir, { recursive: true });
  const tokens = await source(lang === "en" ? "tokens_en.txt" : "tokens.txt");
  const model = await source("indic_conformer_" + lang + ".onnx");
  const { bytes, ranges } = pack(model);
  const parts = [];
  const size = 4 * 1024 * 1024;
  for (let i = 0; i < bytes.length; i += size) {
    const chunk = bytes.subarray(i, i+size);
    const hash = digest(chunk);
    parts.push(hash);
    await writeFile(dir + hash + ".bin", chunk);
  }
  await writeFile(dir + "model.json", JSON.stringify({
    length: model.length, ranges, parts, tokens: tokens.toString("utf8"),
  }));
  console.log(lang, bytes.length, "packed bytes");
}
