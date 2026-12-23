import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { ImageBlob } from "./ui";
import "./image-preview.css";

/** Shows a small server-made preview; the full image is fetched only when it is opened. */
export function SavedImagePreview({ thumbnail, full, alt }: { thumbnail: string; full: string; alt: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="image-preview-trigger" aria-label={`Xem ảnh lớn: ${alt}`} onClick={() => setOpen(true)}>
      <img src={thumbnail} alt={alt} decoding="async" />
    </button>
    {open && <ImageViewer alt={alt} onClose={() => setOpen(false)}><img src={full} alt={alt} /></ImageViewer>}
  </>;
}
export function ImagePreview({ blob, alt }: { blob?: Blob; alt: string }) {
  const [open, setOpen] = useState(false);
  return blob ? <>
    <button type="button" className="image-preview-trigger" aria-label={`Xem ảnh lớn: ${alt}`} onClick={() => setOpen(true)}>
      <ImageBlob blob={blob} alt={alt} />
    </button>
    {open && <ImageViewer alt={alt} onClose={() => setOpen(false)}><ImageBlob blob={blob} alt={alt} /></ImageViewer>}
  </> : null;
}

function ImageViewer({ children, alt, onClose }: { children: ReactNode; alt: string; onClose: () => void }) {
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
    {children}
  </dialog>, document.body);
}
