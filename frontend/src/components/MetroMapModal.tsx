import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, ZoomIn, ZoomOut } from "lucide-react";

type Props = { isOpen: boolean; onClose: () => void };

export function MetroMapModal({ isOpen, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [zoom, setZoom] = useState(100);

  useEffect(() => {
    if (!isOpen) return;
    const viewer = dialog.current!;
    viewer.showModal();
    setZoom(100);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      viewer.close();
      document.body.style.overflow = overflow;
    };
  }, [isOpen]);

  if (!isOpen) return null;
  return createPortal(
    <dialog ref={dialog} className="metro-viewer" onCancel={onClose} aria-label="Bengaluru Metro Map 2025">
      <header>
        <strong>Metro map 2025</strong>
        <button type="button" aria-label="Zoom out" disabled={zoom <= 100} onClick={() => setZoom(zoom - 50)}><ZoomOut /></button>
        <button type="button" aria-label="Reset zoom" onClick={() => setZoom(100)}>{zoom}%</button>
        <button type="button" aria-label="Zoom in" disabled={zoom >= 600} onClick={() => setZoom(zoom + 50)}><ZoomIn /></button>
        <button type="button" aria-label="Close map" onClick={onClose}><X /></button>
      </header>
      <div className="metro-scroll">
        <img src="/metro-map.png" alt="Bengaluru Metro lines and stations, 2025" style={{ width: zoom + "%" }} />
      </div>
    </dialog>,
    document.body
  );
}
