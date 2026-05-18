import { useEffect, useRef } from "react";
import { Html5QrcodeScanner } from "html5-qrcode";

interface ScannerProps {
  onScanSuccess: (decodedText: string) => void;
  onScanFailure?: (error: string) => void;
}

export default function Scanner({ onScanSuccess, onScanFailure }: ScannerProps) {
  const scannerRef = useRef<Html5QrcodeScanner | null>(null);

  useEffect(() => {
    scannerRef.current = new Html5QrcodeScanner(
      "reader",
      { fps: 10, qrbox: { width: 250, height: 250 } },
      /* verbose= */ false
    );

    scannerRef.current.render(onScanSuccess, onScanFailure);

    return () => {
      if (scannerRef.current) {
        scannerRef.current.clear().catch(error => {
          console.error("Failed to clear scanner:", error);
        });
      }
    };
  }, [onScanSuccess, onScanFailure]);

  return (
    <div className="w-full max-w-md mx-auto overflow-hidden rounded-2xl border-2 border-black bg-white shadow-[8px_8px_0px_rgba(0,0,0,1)]">
      <div id="reader" className="w-full"></div>
      <div className="p-4 bg-zinc-50 border-t border-black">
        <p className="text-center text-sm font-medium text-zinc-600">
          Point your camera at the library QR code
        </p>
      </div>
    </div>
  );
}
