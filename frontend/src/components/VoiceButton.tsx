import { Mic, MicOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLanguage, type Language } from "../contexts/LanguageContext";

type Props = {
  onTranscript: (value: string) => void;
};

type RecognitionErrorEvent = { error: string };

type SpeechRecognitionInstance = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: { results: { [index: number]: { [index: number]: { transcript: string } } } }) => void) | null;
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
      return "Didn't catch anything. Tap the mic and say, for example, \"Silk Board to Marathahalli\".";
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

export function VoiceButton({ onTranscript }: Props) {
  const { lang } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<AbortController | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const [status, setStatus] = useState("");
  const [deviceMode, setDeviceMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const Recognition = getRecognition();
  const canRecord = typeof navigator.mediaDevices?.getUserMedia === "function" && "MediaRecorder" in window && "Worker" in window;

  useEffect(() => () => cancel.current?.abort(), []);

  function finish() {
    cancel.current?.abort();
    cancel.current = null;
    stop.current = null;
    setBusy(false);
    setListening(false);
  }

  function start(local: boolean) {
    finish();
    const controller = new AbortController();
    cancel.current = controller;
    const { signal } = controller;
    const fail = (message: string) => {
      if (signal.aborted) return;
      finish();
      setStatus(message);
    };
    const accept = (raw: string) => {
      if (signal.aborted) return;
      const text = raw.trim();
      if (!text) return fail(messageForError("no-speech"));
      finish();
      dialog.current?.close();
      onTranscript(text);
    };
    const capture = (end: () => void) => {
      setStatus("Listening... Say two stops, for example Silk Board to Marathahalli.");
      setListening(true);
      stop.current = end;
    };
    setDeviceMode(local);
    setBusy(true);
    const timer = window.setTimeout(() => fail("Voice input timed out. Retry or type your stops."), local ? 180000 : 16000);
    signal.onabort = () => clearTimeout(timer);
    if (local) {
      setStatus("Allow microphone access to record up to 8 seconds.");
      void recordSpeech(signal, capture, message => { setListening(false); setStatus(message); }, lang, accept, fail).catch(error =>
        fail(error.name === "NotAllowedError" ? messageForError("not-allowed") : messageForError("audio-capture")));
      return;
    }
    if (!Recognition) return fail("Browser speech recognition is unavailable.");
    try {
      const recognizer = new Recognition();
      recognizer.continuous = false;
      recognizer.interimResults = false;
      recognizer.lang = RECOGNITION_LANG[lang];
      recognizer.onresult = event => accept(event.results[0]?.[0]?.transcript ?? "");
      recognizer.onerror = event => fail(messageForError(event.error) || "Listening stopped. Try again.");
      recognizer.onend = () => fail(messageForError("no-speech"));
      signal.addEventListener("abort", () => recognizer.abort());
      capture(() => recognizer.stop());
      recognizer.start();
    } catch {
      fail("Browser voice search could not start. Try on-device speech or type your stops.");
    }
  }

  return (
    <>
      <button type="button" className="voice-btn" aria-label="Search by voice" title="Search by voice"
        onClick={() => {
          dialog.current?.showModal();
          if (Recognition) start(false);
          else setStatus("Browser speech recognition is unavailable.");
        }}>
        <Mic size={20} />
      </button>
      <dialog className="voice-dialog" ref={dialog} aria-label="Voice search" onClose={finish} onCancel={finish}>
        <h2>Voice search</h2>
        <p role="status">{status}</p>
        {listening && <button type="button" className="primary-button" onClick={() => {
          setListening(false);
          setStatus("Converting speech to text...");
          stop.current?.();
        }}><MicOff size={18} /> Finish speaking</button>}
        {!busy && Recognition && <button type="button" className="primary-button" onClick={() => start(false)}>Try again</button>}
        {canRecord && (!busy || (listening && !deviceMode)) && <>
          <p>On-device speech uses Whisper. The first download is about 70 MB. Audio stays on this device.</p>
          <button type="button" className="secondary-button" onClick={() => start(true)}>Use on-device speech</button>
        </>}
        <button type="button" className="secondary-button" onClick={() => {
          finish();
          dialog.current?.close();
        }}>Cancel</button>
      </dialog>
    </>
  );
}

async function recordSpeech(
  signal: AbortSignal, capture: (end: () => void) => void, status: (message: string) => void,
  lang: Language, accept: (text: string) => void, fail: (message: string) => void,
) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const release = () => stream.getTracks().forEach(track => track.stop());
  if (signal.aborted) return release();
  signal.addEventListener("abort", release);
  const recorder = new MediaRecorder(stream);
  const parts: Blob[] = [];
  recorder.ondataavailable = e => parts.push(e.data);
  const recorded = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve();
    recorder.onerror = reject;
    recorder.start();
  });
  const end = () => { if (recorder.state === "recording") recorder.stop(); };
  capture(end);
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
  const worker = new Worker(new URL("./speech.worker.ts", import.meta.url), { type: "module" });
  signal.addEventListener("abort", () => worker.terminate());
  worker.onerror = () => fail("On-device speech could not load. Retry or type your stops.");
  worker.onmessage = ({ data }) => {
    if (data.error) fail(data.error);
    else if (data.status) status("Converting speech to text...");
    else accept(data.text);
  };
  worker.postMessage({ audio, lang }, [audio.buffer]);
}
