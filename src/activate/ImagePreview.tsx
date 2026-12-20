import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { ImageBlob } from "./ui";
import "./image-preview.css";

export function ImagePreview({ blob, alt }: { blob?: Blob; alt: string }) {
  const [open, setOpen] = useState(false);
  return blob ? <>
    <button type="button" className="image-preview-trigger" aria-label={`Xem ảnh lớn: ${alt}`} onClick={() => setOpen(true)}>
      <ImageBlob blob={blob} alt={alt} />
    </button>
    {open && <ImageViewer blob={blob} alt={alt} onClose={() => setOpen(false)} />}
  </> : null;
}

function ImageViewer({ blob, alt, onClose }: { blob: Blob; alt: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    element.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      element.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(<dialog ref={dialog} className="image-lightbox" aria-label={`Ảnh đầy đủ: ${alt}`}
    onCancel={(event) => { event.preventDefault(); event.stopPropagation(); onClose(); }}
    onClick={(event) => { event.stopPropagation(); if (event.target === event.currentTarget) onClose(); }}>
    <button type="button" className="image-lightbox-close" aria-label="Đóng ảnh" onClick={onClose} autoFocus><X size={26} aria-hidden="true" /></button>
    <ImageBlob blob={blob} alt={alt} />
  </dialog>, document.body);
}
