import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, CameraOff, ImageUp, RefreshCw } from 'lucide-react';

interface QrScannerProps {
  onScan: (decodedText: string) => void;
  disabled?: boolean;
}

interface CameraDevice {
  id: string;
  label: string;
}

export function QrScanner({ onScan, disabled = false }: QrScannerProps) {
  const [cameraActive, setCameraActive] = useState(false);
  const [cameras, setCameras] = useState<CameraDevice[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scanHandledRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    return () => {
      if (scannerRef.current?.isScanning) {
        scannerRef.current.stop().catch(() => {});
      }
    };
  }, []);

  const getOrCreateScanner = () => {
    if (!scannerRef.current) {
      scannerRef.current = new Html5Qrcode('qr-reader', {
        verbose: false,
        experimentalFeatures: {
          useBarCodeDetectorIfSupported: true,
        },
      });
    }
    return scannerRef.current;
  };

  const stopCamera = async () => {
    try {
      if (scannerRef.current?.isScanning) {
        await scannerRef.current.stop();
      }
    } catch {
      // ignore stop errors
    } finally {
      setCameraActive(false);
    }
  };

  const startCamera = async (overrideDeviceId?: string) => {
    if (disabled) return;
    setErrorMsg(null);
    setStatusMsg('Starting camera...');
    scanHandledRef.current = false;

    try {
      const scanner = getOrCreateScanner();
      if (scanner.isScanning) {
        await scanner.stop();
      }

      let deviceList = cameras;
      if (deviceList.length === 0) {
        try {
          deviceList = await Html5Qrcode.getCameras();
          setCameras(deviceList);
        } catch {
          deviceList = [];
        }
      }

      const targetDeviceId =
        overrideDeviceId ||
        selectedCameraId ||
        (deviceList.length > 0 ? deviceList[deviceList.length - 1].id : undefined);

      if (targetDeviceId && !selectedCameraId) {
        setSelectedCameraId(targetDeviceId);
      }

      const cameraConfig: string | MediaTrackConstraints = targetDeviceId
        ? targetDeviceId
        : { facingMode: 'environment' };

      await scanner.start(
        cameraConfig,
        {
          fps: 15,
          aspectRatio: 1.333,
          qrbox: (viewfinderWidth, viewfinderHeight) => {
            const edge = Math.max(
              180,
              Math.floor(Math.min(viewfinderWidth, viewfinderHeight) * 0.78)
            );
            return { width: edge, height: edge };
          },
          videoConstraints: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            ...(targetDeviceId ? { deviceId: { exact: targetDeviceId } } : { facingMode: 'environment' }),
          },
        },
        (decodedText) => {
          if (scanHandledRef.current) return;
          scanHandledRef.current = true;
          setStatusMsg(`Scanned: ${decodedText}`);
          stopCamera().finally(() => {
            onScanRef.current(decodedText);
          });
        },
        () => {
          // ignore per-frame scan misses
        }
      );

      setCameraActive(true);
      setStatusMsg('Hold QR code steady (avoid screen glare, or use Scan Image below).');
    } catch (err) {
      setCameraActive(false);
      setStatusMsg(null);
      setErrorMsg(
        err instanceof Error
          ? `Camera unavailable (${err.message}). Try "Scan QR Image" or paste the reference below.`
          : 'Camera unavailable. Try "Scan QR Image" or paste the reference below.'
      );
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || disabled) return;

    setErrorMsg(null);
    setStatusMsg('Decoding QR image...');
    try {
      await stopCamera();
      const scanner = getOrCreateScanner();
      const decodedText = await scanner.scanFile(file, false);
      setStatusMsg(`Scanned from image: ${decodedText}`);
      onScanRef.current(decodedText);
    } catch (err) {
      setStatusMsg(null);
      setErrorMsg(
        err instanceof Error
          ? `Could not detect a QR code in that image (${err.message}). Try cropping closer to the QR.`
          : 'Could not detect a QR code in that image.'
      );
    }
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Receipt QR Camera
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileUpload}
            className="hidden"
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition"
          >
            <ImageUp className="h-3.5 w-3.5 text-sky-400" />
            Scan QR Image
          </button>

          {cameraActive ? (
            <button
              type="button"
              onClick={stopCamera}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/30 transition"
            >
              <CameraOff className="h-3.5 w-3.5" />
              Stop Camera
            </button>
          ) : (
            <button
              type="button"
              disabled={disabled}
              onClick={() => startCamera()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-50 transition"
            >
              <Camera className="h-3.5 w-3.5" />
              Open QR Scanner
            </button>
          )}
        </div>
      </div>

      {cameras.length > 1 && (
        <div className="flex items-center gap-2">
          <select
            value={selectedCameraId}
            onChange={(e) => {
              const id = e.target.value;
              setSelectedCameraId(id);
              if (cameraActive) startCamera(id);
            }}
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
          >
            {cameras.map((cam, idx) => (
              <option key={cam.id} value={cam.id}>
                {cam.label || `Camera ${idx + 1}`}
              </option>
            ))}
          </select>
          {cameraActive && (
            <button
              type="button"
              onClick={() => startCamera(selectedCameraId)}
              className="rounded-lg border border-slate-700 bg-slate-950 p-1.5 text-slate-300 hover:bg-slate-800"
              title="Restart camera"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      <div
        id="qr-reader"
        className={`w-full overflow-hidden rounded-lg bg-slate-950 ${
          cameraActive ? 'min-h-[260px]' : 'h-0'
        }`}
      />

      {!cameraActive && !errorMsg && !statusMsg && (
        <p className="text-xs text-slate-500">
          Tap <span className="text-slate-300 font-medium">Open QR Scanner</span>, upload a screenshot via{' '}
          <span className="text-slate-300 font-medium">Scan QR Image</span>, or paste the reference below.
        </p>
      )}

      {statusMsg && <p className="text-xs text-emerald-300 break-all">{statusMsg}</p>}
      {errorMsg && <p className="text-xs text-amber-400">{errorMsg}</p>}
    </div>
  );
}
