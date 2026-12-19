import React, { useEffect, useRef, useState, useCallback } from 'react';

const CloseIcon = ({ className }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <line x1="18" y1="6" x2="6" y2="18"></line>
    <line x1="6" y1="6" x2="18" y2="18"></line>
  </svg>
);

const RotateCcwIcon = ({ className }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
  </svg>
);

const CheckIcon = ({ className }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <polyline points="20 6 9 17 4 12"></polyline>
  </svg>
);

interface CameraModalProps {
  onCapture: (files: File[]) => void;
  onClose: () => void;
}

export const CameraModal: React.FC<CameraModalProps> = ({ onCapture, onClose }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nativeInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const currentDeviceIdRef = useRef<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [isSlowStart, setIsSlowStart] = useState(false);
  const [capturedImages, setCapturedImages] = useState<File[]>([]);
  const [isFlashing, setIsFlashing] = useState(false);

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  // Only changes when the user explicitly switches cameras
  const [requestedDeviceId, setRequestedDeviceId] = useState<string | null>(null);

  const ensureVideoPlays = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    try {
      await video.play();
    } catch (err) {
      console.warn('Video play() failed:', err);
    }
  }, []);

  useEffect(() => {
    let currentStream: MediaStream | null = null;
    let mounted = true;

    setIsReady(false);
    setIsSlowStart(false);

    const slowTimer = window.setTimeout(() => {
      if (mounted) {
        setIsSlowStart(true);
      }
    }, 3500);

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (mounted) {
          setError('Браузер не поддерживает встроенную камеру. Используйте системную камеру.');
        }
        return;
      }

      try {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((track) => track.stop());
          streamRef.current = null;
        }

        const constraints: MediaStreamConstraints = {
          video: requestedDeviceId
            ? { deviceId: { exact: requestedDeviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
            : { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        };

        let newStream: MediaStream;
        try {
          newStream = await navigator.mediaDevices.getUserMedia(constraints);
        } catch (err) {
          console.warn('Preferred constraints failed, retrying with basic video:', err);
          newStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        if (!mounted) {
          newStream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = newStream;
        currentStream = newStream;
        setError(null);

        const videoTrack = newStream.getVideoTracks()[0];
        const trackSettings = videoTrack?.getSettings();
        if (trackSettings?.deviceId) {
          currentDeviceIdRef.current = trackSettings.deviceId;
        }

        const video = videoRef.current;
        if (video) {
          video.srcObject = newStream;
          await ensureVideoPlays();
          if (video.videoWidth > 0 && mounted) {
            setIsReady(true);
          }
        }

        try {
          const deviceList = await navigator.mediaDevices.enumerateDevices();
          const videoInputs = deviceList.filter((d) => d.kind === 'videoinput');
          if (mounted) {
            setDevices(videoInputs);
          }
        } catch {
          // Device enumeration is optional
        }
      } catch (err) {
        console.error('Error accessing camera:', err);
        if (mounted) {
          setError('Не удалось получить доступ к камере. Проверьте разрешения или откройте системную камеру.');
        }
      }
    };

    void startCamera();

    return () => {
      mounted = false;
      window.clearTimeout(slowTimer);
      if (currentStream) {
        currentStream.getTracks().forEach((track) => track.stop());
      }
      if (streamRef.current === currentStream) {
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };
  }, [requestedDeviceId, ensureVideoPlays]);

  const handleVideoReady = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void ensureVideoPlays();
    }
    if (video.videoWidth > 0 && video.videoHeight > 0) {
      setIsReady(true);
      setIsSlowStart(false);
    }
  }, [ensureVideoPlays]);

  const handleCapture = useCallback(() => {
    if (!videoRef.current || !canvasRef.current) return;

    const video = videoRef.current;
    if (video.videoWidth === 0 || video.videoHeight === 0) return;

    const canvas = canvasRef.current;
    const context = canvas.getContext('2d');
    if (!context) return;

    setIsFlashing(true);
    setTimeout(() => setIsFlashing(false), 150);

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (blob) {
          const fileName = `camera_photo_${Date.now()}.jpg`;
          const file = new File([blob], fileName, { type: 'image/jpeg' });
          setCapturedImages((prev) => [...prev, file]);
        }
      },
      'image/jpeg',
      0.9
    );
  }, []);

  const handleNativeCapture = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files ? Array.from(event.target.files) : [];
    if (event.target) {
      event.target.value = '';
    }
    if (files.length > 0) {
      onCapture([...capturedImages, ...files]);
      onClose();
    }
  };

  const handleDone = () => {
    if (capturedImages.length > 0) {
      onCapture(capturedImages);
    }
    onClose();
  };

  const switchCamera = () => {
    if (devices.length < 2) return;

    const currentIndex = devices.findIndex((d) => d.deviceId === currentDeviceIdRef.current);
    const nextIndex = (currentIndex + 1) % devices.length;
    const nextDeviceId = devices[nextIndex].deviceId;
    currentDeviceIdRef.current = nextDeviceId;
    setRequestedDeviceId(nextDeviceId);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black flex flex-col animate-fade-in">
      <input
        ref={nativeInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleNativeCapture}
      />

      {/* Main Camera View */}
      <div className="relative flex-1 overflow-hidden bg-black rounded-b-xl">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          onLoadedMetadata={handleVideoReady}
          onCanPlay={handleVideoReady}
          onPlaying={handleVideoReady}
          className={`absolute inset-0 w-full h-full object-cover ${error ? 'hidden' : ''}`}
        />

        {error ? (
          <div className="absolute inset-0 flex items-center justify-center text-white p-6 text-center">
            <div className="space-y-4 max-w-xs">
              <p className="text-red-400 text-sm">{error}</p>
              <div className="flex flex-col gap-2">
                <button
                  onClick={() => nativeInputRef.current?.click()}
                  className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 rounded-lg text-sm font-semibold"
                >
                  Открыть системную камеру
                </button>
                <button
                  onClick={onClose}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-sm"
                >
                  Закрыть
                </button>
              </div>
            </div>
          </div>
        ) : (
          !isReady && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-white p-6 text-center gap-4 bg-black/70">
              <div className="w-10 h-10 border-4 border-white/20 border-t-white rounded-full animate-spin" />
              <p className="text-sm text-white/90">Запуск камеры...</p>
              {isSlowStart && (
                <button
                  onClick={() => nativeInputRef.current?.click()}
                  className="mt-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 rounded-lg text-sm font-semibold"
                >
                  Открыть системную камеру
                </button>
              )}
            </div>
          )
        )}

        {/* Flash overlay */}
        <div
          className={`absolute inset-0 bg-white pointer-events-none transition-opacity duration-150 ${
            isFlashing ? 'opacity-50' : 'opacity-0'
          }`}
        />

        {/* Top Controls */}
        <div className="absolute top-0 left-0 right-0 p-4 flex justify-between items-start bg-gradient-to-b from-black/50 to-transparent">
          <button
            onClick={onClose}
            className="p-2 text-white hover:bg-white/20 rounded-full transition-colors"
            aria-label="Закрыть камеру"
          >
            <CloseIcon className="w-8 h-8" />
          </button>
          <div className="flex items-center gap-2">
            {capturedImages.length > 0 && (
              <div className="bg-black/50 backdrop-blur-sm px-3 py-1.5 rounded-full text-white text-xs font-medium border border-white/10">
                {capturedImages.length} фото
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Controls */}
      <div className="bg-black text-white p-6 pb-8 flex items-center justify-between gap-6">
        {/* Switch Camera */}
        <div className="w-16 flex justify-center">
          {!error && devices.length > 1 && (
            <button
              onClick={switchCamera}
              className="p-3 bg-slate-800/80 rounded-full hover:bg-slate-700 transition-colors"
              aria-label="Переключить камеру"
            >
              <RotateCcwIcon className="w-6 h-6 text-white" />
            </button>
          )}
        </div>

        {/* Shutter Button */}
        <div className="flex-1 flex justify-center">
          {!error && (
            <button
              onClick={handleCapture}
              disabled={!isReady}
              className="w-20 h-20 rounded-full border-4 border-white flex items-center justify-center relative active:scale-95 transition-transform group disabled:opacity-40"
              aria-label="Сделать снимок"
            >
              <div className="w-16 h-16 bg-white rounded-full group-hover:bg-slate-200 transition-colors"></div>
            </button>
          )}
        </div>

        {/* Done Button */}
        <div className="w-16 flex justify-center">
          {capturedImages.length > 0 ? (
            <button
              onClick={handleDone}
              className="p-3 bg-indigo-600 rounded-full hover:bg-indigo-500 transition-colors shadow-lg shadow-indigo-900/50"
              aria-label="Готово"
            >
              <CheckIcon className="w-6 h-6" />
            </button>
          ) : (
            <div className="w-12" />
          )}
        </div>
      </div>

      {/* Hidden Canvas for Capture */}
      <canvas ref={canvasRef} className="hidden" />
    </div>
  );
};