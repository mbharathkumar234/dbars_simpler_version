import { spokenCandidates } from "../services/stopSearch";
import { Mic, MicOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLanguage, type Language } from "../contexts/LanguageContext";

type Props = {
  field?: string;
  onTranscript: (value: string) => void;
};

type RecognitionErrorEvent = { error: string };

type SpeechResult = ArrayLike<{ transcript: string }> & { isFinal?: boolean };

type SpeechRecognitionInstance = {
  maxAlternatives: number;
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: { results: ArrayLike<SpeechResult> }) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
};

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

type SpeechWindow = Window & {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
};

function getRecognition(): SpeechRecognitionConstructor | undefined {
  const w = window as SpeechWindow;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

// The app ships four languages; recognition was previously pinned to en-IN
// regardless, so a Kannada speaker got their stop name transcribed as English.
const RECOGNITION_LANG: Record<Language, string> = {
  en: "en-IN",
  kn: "kn-IN",
  hi: "hi-IN",
  te: "te-IN",
};

// Spoken back to the user, so each one says what to actually do about it.
function messageForError(code: string): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access was blocked. Allow it in your browser's site settings to search by voice.";
    case "no-speech":
      return "Didn't catch anything. Tap the mic and say the stop name again.";
    case "audio-capture":
      return "No microphone found. Check that one is connected and not in use by another app.";
    case "network":
      return "Voice recognition needs a network connection and couldn't reach the service.";
    case "aborted":
      return "";
    default:
      return "Voice input failed. Please type the stop names instead.";
  }
}

let preferredSpeech: Language | "auto" = "auto";

export function VoiceButton({ field, onTranscript }: Props) {
  const { lang } = useLanguage();
  const [language, setLanguage] = useState<Language | "auto">("auto");
  const [matches, setMatches] = useState<string[]>([]);
  const kn = lang === "kn";
  const title = field ? (kn ? "ಧ್ವನಿ ಹುಡುಕಾಟ" : "Search by voice") + " — " + field : "Search by voice";
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<AbortController | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const keyboard = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState("");
  const [deviceMode, setDeviceMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const Recognition = getRecognition();
  const originalSize = import.meta.env.DEV || import.meta.env.VITE_API_URL === "/dbars-api";
  const stopModel = field && ["kn", "en"].includes(language === "auto" ? lang : language);
  const canRecord = typeof navigator.mediaDevices?.getUserMedia === "function" && "MediaRecorder" in window && "Worker" in window;

  useEffect(() => () => cancel.current?.abort(), []);

  function finish() {
    cancel.current?.abort();
    cancel.current = null;
    stop.current = null;
    setBusy(false);
    setListening(false);
  }

  function showStops(text: string, alternatives: string[] = [], interim = false) {
    const options = spokenCandidates([text, ...alternatives]);
    setMatches(options);
    const hint = options.length ? (kn ? "ನಿಲ್ದಾಣ ಆಯ್ಕೆಮಾಡಿ" : "Choose a stop") : (kn ? "ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ" : "No match. Try again or type the stop.");
    setStatus(interim ? "“" + text + "”…" : "“" + text + "” · " + hint);
  }

  function start(local: boolean, choice = language, compact = false) {
    setMatches([]);
    if (keyboard.current) keyboard.current.value = "";
    finish();
    const controller = new AbortController();
    cancel.current = controller;
    const { signal } = controller;
    const fail = (message: string) => {
      if (signal.aborted) return;
      finish();
      setStatus(message);
    };
    const accept = (raw: string, others: string[] = []) => {
      if (signal.aborted) return;
      const text = raw.trim();
      if (!text) return fail(messageForError("no-speech"));
      finish();
      if (field) {
        showStops(text, others);
        return;
      }
      dialog.current?.close();
      onTranscript(text);
    };
    const capture = (end: () => void) => {
      setStatus(field ? (kn ? "ಒಂದು ನಿಲ್ದಾಣದ ಹೆಸರು ಹೇಳಿ" : "Listening… Say one stop name.") : "Listening... Say two stops, for example Silk Board to Marathahalli.");
      setListening(true);
      stop.current = end;
    };
    setDeviceMode(local);
    setBusy(true);
    const timer = window.setTimeout(() => fail("Voice input timed out. Retry or type your stops."), local ? 300000 : 16000);
    signal.onabort = () => clearTimeout(timer);
    if (local) {
      setStatus("Allow microphone access to record up to 8 seconds.");
      void recordSpeech(signal, capture, message => { setListening(false); setStatus(message); }, choice === "auto" ? lang : choice, !!field && !compact, accept, fail).catch(error =>
        fail(error.name === "NotAllowedError" ? messageForError("not-allowed") : messageForError("audio-capture")));
      return;
    }
    if (!Recognition) return fail("Browser speech recognition is unavailable.");
    try {
      const recognizer = new Recognition();
      recognizer.continuous = false;
      recognizer.interimResults = !!field;
      recognizer.lang = RECOGNITION_LANG[choice === "auto" ? lang : choice];
      recognizer.maxAlternatives = 3;
      let latest = "";
      let alternatives: string[] = [];
      recognizer.onresult = event => {
        if (signal.aborted) return;
        const results = Array.from(event.results);
        const last = results[results.length - 1];
        if (!last?.[0]) return;
        const prefix = results.slice(0, -1).map(item => item[0].transcript.trim()).join(" ");
        const [first, ...rest] = Array.from(last, item => (prefix + " " + item.transcript).trim());
        if (!first) return;
        if (!field || results.every(result => result.isFinal !== false)) return accept(first, rest);
        // A partial result is a preview. Only a tap can select a stop.
        if (latest === first) return;
        latest = first;
        alternatives = rest;
        showStops(latest, alternatives, true);
      };
      recognizer.onerror = event => fail(messageForError(event.error) || "Listening stopped. Try again.");
      recognizer.onend = () => latest ? accept(latest, alternatives) : fail(messageForError("no-speech"));
      signal.addEventListener("abort", () => recognizer.abort());
      capture(() => recognizer.stop());
      recognizer.start();
    } catch {
      fail("Browser voice search could not start. Try on-device speech or type your stops.");
    }
  }

  return (
    <>
      <button type="button" className="voice-btn" aria-label={title} title={title}
        onClick={() => {
          setMatches([]);
          if (keyboard.current) keyboard.current.value = "";
          dialog.current?.showModal();
          if (field) setLanguage(preferredSpeech);
          if (Recognition) start(false, field ? preferredSpeech : "auto");
          else setStatus("Browser speech recognition is unavailable.");
        }}>
        <Mic size={20} />
      </button>
      <dialog className="voice-dialog" ref={dialog} aria-label="Voice search" onClose={finish} onCancel={finish}>
        <h2>{field || "Voice search"}</h2>
        {field && <label>{kn ? "ಭಾಷೆ" : "Speech language"}
          <select value={language} disabled={busy && deviceMode} onChange={event => {
            const next = event.target.value as typeof language;
            preferredSpeech = next;
            setLanguage(next);
            if (Recognition) start(false, next);
          }}>
            <option value="auto">{kn ? "ಆ್ಯಪ್ ಭಾಷೆ" : "App language"} ({RECOGNITION_LANG[lang]})</option>
            <option value="en">English</option>
            <option value="kn">ಕನ್ನಡ</option>
          </select>
        </label>}
        <p role="status" className={listening ? "listening" : undefined}>{status}</p>
        {matches.map(name => <button key={name} type="button" className="secondary-button voice-match"
          onClick={() => { finish(); dialog.current?.close(); onTranscript(name); }}>{name}</button>)}
        {listening && <button type="button" className="primary-button" onClick={() => {
          setListening(false);
          setStatus("Converting speech to text...");
          stop.current?.();
        }}><MicOff size={18} /> {kn ? "ಮಾತು ಮುಗಿಸಿ" : "Finish speaking"}</button>}
        {!busy && Recognition && <button type="button" className="primary-button" onClick={() => start(false)}>{kn ? "ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ" : "Try again"}</button>}
        {field && (!busy || !deviceMode) && <label className="voice-keyboard">
          {kn ? "ಕೀಬೋರ್ಡ್ ಮೈಕ್ ಬಳಸಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ" : "Use your keyboard mic or type a stop"}
          <input ref={keyboard} className="smart-input" type="text" autoComplete="off"
            onFocus={() => {
              if (busy) finish();
              setStatus(kn ? "ಕೀಬೋರ್ಡ್ ಮೈಕ್ ಒತ್ತಿ" : "Tap the microphone on your keyboard, then say a stop.");
            }}
            onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }}
            onChange={event => {
              const value = event.currentTarget.value.trim();
              if (value) showStops(value);
              else { setMatches([]); setStatus(""); }
            }} />
        </label>}
        {canRecord && (!busy || (listening && !deviceMode)) && <>
          <p>{stopModel && originalSize ? "English 175 MB, Kannada 198 MB." : stopModel
            ? (kn ? "ಮೊದಲ ಡೌನ್‌ಲೋಡ್‌ಗೆ ವೈಫೈ ಬಳಸಿ. ಇಂಗ್ಲಿಷ್ 72 MB, ಕನ್ನಡ 79 MB." : "First download per language: English 72 MB, Kannada 79 MB. Shared runtime up to 15 MB. Use Wi-Fi.")
            : "Whisper first download: about 70 MB."} Audio stays on this device.</p>
          <button type="button" className="secondary-button" onClick={() => start(true)}>{kn ? "ಈ ಸಾಧನದಲ್ಲಿ ಗುರುತಿಸಿ" : "Use on-device speech"}</button>
          {stopModel && <button type="button" className="secondary-button" onClick={() => start(true, language, true)}>
            {kn ? "ಕಡಿಮೆ ಡೇಟಾ" : "Smaller download"} · Whisper (70 MB)
          </button>}
        </>}
        <button type="button" className="secondary-button" onClick={() => {
          finish();
          dialog.current?.close();
        }}>{kn ? "ರದ್ದುಮಾಡಿ" : "Cancel"}</button>
      </dialog>
    </>
  );
}

// Retain the loaded model across both fields, then release its memory.
let cachedWorker: Worker | undefined;
let idleTimer: number;
let workerMode = "";
function releaseWorker() {
  cachedWorker?.terminate();
  cachedWorker = undefined;
}

async function recordSpeech(
  signal: AbortSignal, capture: (end: () => void) => void, status: (message: string) => void,
  lang: Language, single: boolean, accept: (text: string) => void, fail: (message: string) => void,
) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const release = () => stream.getTracks().forEach(track => track.stop());
  if (signal.aborted) return release();
  signal.addEventListener("abort", release);
  const recorder = new MediaRecorder(stream);
  clearTimeout(idleTimer);
  const mode = single && (lang === "kn" || lang === "en") ? lang : "whisper";
  if (workerMode !== mode) releaseWorker();
  workerMode = mode;
  const worker = cachedWorker ??= mode === "whisper"
    ? new Worker(new URL("./speech.worker.ts", import.meta.url), { type: "module" })
    : new Worker(new URL("./stopSpeech.ts", import.meta.url), { type: "module" });
  let processing = false;
  signal.addEventListener("abort", releaseWorker);
  worker.onerror = () => fail("On-device speech could not load. Retry or type your stops.");
  worker.onmessage = ({ data }) => {
    if (data.progress) {
      if (processing) status("Loading speech model… " + data.progress + "%");
    } else if (data.error) fail(data.error);
    else if (data.status) status("Converting speech to text...");
    else {
      signal.removeEventListener("abort", releaseWorker);
      worker.onmessage = worker.onerror = null;
      idleTimer = window.setTimeout(releaseWorker, 120000);
      accept(data.text);
    }
  };

  const parts: Blob[] = [];
  recorder.ondataavailable = e => parts.push(e.data);
  const recorded = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve();
    recorder.onerror = reject;
    recorder.start();
  });
  const end = () => { if (recorder.state === "recording") recorder.stop(); };
  capture(end);
  if (mode !== "whisper") worker.postMessage({ lang });
  const timer = window.setTimeout(end, 8000);
  try {
    await recorded;
  } finally {
    clearTimeout(timer);
    release();
  }
  if (signal.aborted) return;
  status("Loading on-device speech...");
  const buffer = await new Blob(parts).arrayBuffer();
  const audio = (await new OfflineAudioContext(1, 1, 16000).decodeAudioData(buffer)).getChannelData(0);
  if (signal.aborted) return;
  if (!audio.some(sample => Math.abs(sample) > 0.01)) return fail(messageForError("no-speech"));
  processing = true;
  worker.postMessage({ audio, lang, single }, [audio.buffer]);
}
