import {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import type { SessionAI } from "./types";
import { DEFAULT_AI } from "./concepts";
import { getEventConfiguration, saveEventConfiguration, saveInvitationBackground } from "./db";
type ContextValue = {
  ai: SessionAI;
  setAI: (ai: SessionAI) => Promise<void>;
  setBackground: (background?: Blob) => Promise<void>;
  aiReady: boolean;
  aiError: string;
  configOpen: boolean;
  openConfig: () => void;
  closeConfig: () => void;
};
const Context = createContext<ContextValue | undefined>(undefined);
export function ActivateProvider({ children }: { children: ReactNode }) {
  const [ai, setAI] = useState<SessionAI>(DEFAULT_AI);
  const [aiReady, setAIReady] = useState(false);
  const [aiError, setAIError] = useState("");
  const [configOpen, setConfigOpen] = useState(false);
  const configurationEpoch = useRef(0);
  useEffect(() => {
    let active = true, reading = false, queued = false;
    let revision: string | undefined;
    async function refresh() {
      if (!active) return;
      if (reading) { queued = true; return; }
      reading = true;
      const epoch = configurationEpoch.current;
      try {
        const next = await getEventConfiguration(revision);
        if (active && !queued && epoch === configurationEpoch.current) {
          if (next.settings) setAI(next.settings);
          revision = next.revision;
          setAIReady(true);
          setAIError("");
        }
      } catch {
        if (active) setAIError("Không đọc được cấu hình sự kiện. Hãy tải lại trang.");
      } finally {
        reading = false;
        if (queued) { queued = false; void refresh(); }
      }
    }
    const wake = () => { void refresh(); };
    window.addEventListener("activate-data", wake);
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    const timer = window.setInterval(wake, 1500);
    wake();
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("activate-data", wake);
      window.removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, []);
  return (
    <Context.Provider
      value={{
        ai,
        setAI: async (settings) => {
          await saveEventConfiguration(settings);
          // Read authoritative settings before closing the dialog so immediate
          // creation uses the new concept. Discard an older in-flight poll.
          const next = await getEventConfiguration();
          configurationEpoch.current++;
          if (next.settings) setAI(next.settings);
          setAIReady(true);
          setAIError("");
        },
        setBackground: async (background) => {
          await saveInvitationBackground(background);
          const next = await getEventConfiguration();
          configurationEpoch.current++;
          if (next.settings) setAI(next.settings);
          setAIReady(true); setAIError("");
        },
        aiReady,
        aiError,
        configOpen,
        openConfig: () => setConfigOpen(true),
        closeConfig: () => setConfigOpen(false),
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useActivate() {
  const value = useContext(Context);
  if (!value) throw new Error("Thiếu cấu hình ứng dụng.");
  return value;
}
export function useObjectURL(blob?: Blob) {
  const [url, setURL] = useState("");
  useEffect(() => {
    if (!blob) {
      setURL("");
      return;
    }
    const u = URL.createObjectURL(blob);
    setURL(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}
