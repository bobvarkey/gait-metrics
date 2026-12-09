import { useRef, useState, useEffect, useCallback } from 'react';
import { Camera, Square, Circle, SwitchCamera } from 'lucide-react';

export interface RecordingResult {
  blob: Blob;
  mimeType: string;
  durationSeconds: number;
}

interface CameraRecorderProps {
  onRecordingComplete: (result: RecordingResult) => void;
  guide?: 'full-body' | 'hand';
  maxSeconds?: number;
}

// Pick the first container the browser can record (Chrome/Firefox: webm; Safari: mp4).
function pickMimeType(): string {
  const candidates = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  return candidates.find(t => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) ?? '';
}

export default function CameraRecorder({ onRecordingComplete, guide = 'full-body', maxSeconds }: CameraRecorderProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('environment');
  const [hasCamera, setHasCamera] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
        setHasCamera(true);
        setError(null);
      } catch (err) {
        setHasCamera(false);
        setError(err instanceof Error ? err.message : 'Camera unavailable');
      }
    })();
    return () => {
      cancelled = true;
      stopStream();
    };
  }, [facingMode, stopStream]);

  useEffect(() => () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
  }, []);

  const stop = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    if (timerRef.current) window.clearInterval(timerRef.current);
    setIsRecording(false);
  }, []);

  const start = () => {
    if (!streamRef.current) return;
    const mimeType = pickMimeType();
    const recorder = new MediaRecorder(streamRef.current, mimeType ? { mimeType } : undefined);
    chunksRef.current = [];
    recorder.ondataavailable = e => {
      if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      const type = recorder.mimeType || mimeType || 'video/webm';
      const blob = new Blob(chunksRef.current, { type });
      const durationSeconds = (Date.now() - startedAtRef.current) / 1000;
      onRecordingComplete({ blob, mimeType: type, durationSeconds });
    };
    recorderRef.current = recorder;
    startedAtRef.current = Date.now();
    recorder.start(1000);
    setElapsed(0);
    setIsRecording(true);
    timerRef.current = window.setInterval(() => {
      const secs = (Date.now() - startedAtRef.current) / 1000;
      setElapsed(secs);
      if (maxSeconds && secs >= maxSeconds) stop();
    }, 200);
  };

  const fmt = (s: number) => `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`;

  return (
    <div className="relative w-full max-w-3xl mx-auto">
      <div className="relative bg-black rounded-2xl overflow-hidden shadow-xl">
        <video ref={videoRef} autoPlay playsInline muted className="w-full h-auto" />

        {hasCamera && (
          <>
            <svg className="absolute inset-0 w-full h-full pointer-events-none">
              <rect
                x={guide === 'full-body' ? '25%' : '30%'}
                y={guide === 'full-body' ? '10%' : '30%'}
                width={guide === 'full-body' ? '50%' : '40%'}
                height={guide === 'full-body' ? '80%' : '40%'}
                fill="none"
                stroke="rgba(59, 130, 246, 0.9)"
                strokeWidth="4"
                strokeDasharray="20,10"
                rx="16"
              />
            </svg>
            <div className="absolute top-4 left-4 bg-black/70 px-3 py-2 rounded-lg">
              <p className="text-white text-sm">
                Side view, whole body in the frame, walk parallel to the camera
              </p>
            </div>
            {!isRecording && (
              <button
                onClick={() => setFacingMode(m => (m === 'user' ? 'environment' : 'user'))}
                className="absolute top-4 right-4 bg-black/70 p-2 rounded-lg hover:bg-black/90"
                title="Switch camera"
              >
                <SwitchCamera className="w-5 h-5 text-white" />
              </button>
            )}
            {isRecording && (
              <div className="absolute top-4 right-4 bg-red-600 px-3 py-1.5 rounded-lg flex items-center gap-2">
                <Circle className="w-3 h-3 fill-white animate-pulse" />
                <span className="text-white font-mono font-bold">{fmt(elapsed)}</span>
              </div>
            )}
          </>
        )}

        {!hasCamera && (
          <div className="absolute inset-0 flex items-center justify-center bg-gray-900">
            <div className="text-center text-white px-6">
              <Camera className="w-12 h-12 mx-auto mb-3 opacity-50" />
              <p className="text-lg">Camera not available</p>
              <p className="text-sm text-gray-400 mt-2">{error ?? 'Allow camera access in the browser'}</p>
            </div>
          </div>
        )}
      </div>

      <div className="flex justify-center mt-4">
        {!isRecording ? (
          <button
            onClick={start}
            disabled={!hasCamera}
            className="bg-red-600 text-white px-6 py-3 rounded-xl font-semibold hover:bg-red-700 disabled:opacity-50 flex items-center gap-2"
          >
            <Circle className="w-5 h-5" />
            <span>Start recording</span>
          </button>
        ) : (
          <button
            onClick={stop}
            className="bg-blue-600 text-white px-6 py-3 rounded-xl font-semibold hover:bg-blue-700 flex items-center gap-2"
          >
            <Square className="w-5 h-5" />
            <span>Stop recording</span>
          </button>
        )}
      </div>
    </div>
  );
}
