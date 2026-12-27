import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Globe,
  LoaderCircle,
  LockKeyhole,
  RotateCw,
  Search,
  ShieldAlert,
  Square,
  X,
} from "lucide-react";
import type { BrowserState } from "../../shared/ipc";
import { Glyph } from "./Glyph";

const EMPTY_BROWSER_STATE: BrowserState = {
  url: "",
  title: "",
  loading: false,
  canGoBack: false,
  canGoForward: false,
  error: null,
};

/** A remote web surface mounted only when the search pane is fully expanded. */
export function SearchBrowser({ onClose }: { onClose: () => void }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<BrowserState>(EMPTY_BROWSER_STATE);
  const [address, setAddress] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);

  useEffect(() => {
    const updateState = (next: BrowserState) => {
      setState(next);
      setAddress(next.url === "about:blank" ? "" : next.url);
    };
    const unsubscribe = window.kos.browser.onStateChange(updateState);
    void window.kos.browser.getState().then(updateState).catch(() => undefined);

    const updateBounds = () => {
      const bounds = viewportRef.current?.getBoundingClientRect();
      if (!bounds) return;
      window.kos.browser.setBounds({
        x: bounds.left,
        y: bounds.top,
        width: bounds.width,
        height: bounds.height,
      });
    };
    const viewport = viewportRef.current;
    const observer = new ResizeObserver(updateBounds);
    if (viewport) observer.observe(viewport);
    window.addEventListener("resize", updateBounds);
    window.visualViewport?.addEventListener("resize", updateBounds);
    updateBounds();

    return () => {
      unsubscribe();
      observer.disconnect();
      window.removeEventListener("resize", updateBounds);
      window.visualViewport?.removeEventListener("resize", updateBounds);
      window.kos.browser.hide();
    };
  }, []);

  const navigate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextAddress = address.trim();
    if (!nextAddress) return;
    setInputError(null);
    try {
      await window.kos.browser.navigate(nextAddress);
      const nextState = await window.kos.browser.getState();
      setState(nextState);
      setAddress(nextState.url);
    } catch (error) {
      setInputError(error instanceof Error ? error.message : "The page could not be loaded.");
    }
  };

  const host = (() => {
    try {
      return state.url ? new URL(state.url).host : "";
    } catch {
      return "";
    }
  })();

  return (
    <section className="search-browser" aria-label="Web browser">
      <div className="search-browser__toolbar" role="toolbar" aria-label="Browser controls">
        <button
          type="button"
          className="search-browser__button"
          aria-label="Go back"
          title="Go back"
          disabled={!state.canGoBack}
          onClick={() => window.kos.browser.back()}
        >
          <Glyph icon={ArrowLeft} size={17} />
        </button>
        <button
          type="button"
          className="search-browser__button"
          aria-label="Go forward"
          title="Go forward"
          disabled={!state.canGoForward}
          onClick={() => window.kos.browser.forward()}
        >
          <Glyph icon={ArrowRight} size={17} />
        </button>
        <button
          type="button"
          className="search-browser__button"
          aria-label={state.loading ? "Stop loading" : "Reload page"}
          title={state.loading ? "Stop loading" : "Reload page"}
          onClick={() => state.loading ? window.kos.browser.stop() : window.kos.browser.reload()}
        >
          <Glyph icon={state.loading ? Square : RotateCw} size={15} />
        </button>
        <form className="search-browser__address-form" onSubmit={navigate}>
          {state.url.startsWith("https://")
            ? <Glyph icon={LockKeyhole} size={14} />
            : <Glyph icon={state.url ? ShieldAlert : Globe} size={14} />}
          <input
            className="search-browser__address"
            dir="auto"
            type="text"
            value={address}
            maxLength={2048}
            onChange={(event) => {
              setAddress(event.target.value);
              setInputError(null);
            }}
            placeholder="Enter a website address or search the web"
            aria-label="Website address or search the web"
            autoComplete="url"
            spellCheck={false}
            autoFocus
          />
          <button type="submit" className="search-browser__go" aria-label="Go to address">
            <Glyph icon={Search} size={15} />
          </button>
        </form>
        <span className="search-browser__page-title" title={state.title || host}>
          {state.loading
            ? <><Glyph icon={LoaderCircle} size={13} /><span>Loading…</span></>
            : <span>{state.title || host || "Web"}</span>}
        </span>
        <button
          type="button"
          className="search-browser__close"
          aria-label="Back to note search"
          title="Back to note search"
          onClick={onClose}
        >
          <Glyph icon={X} size={17} />
        </button>
      </div>
      {(inputError || state.error) && (
        <div className="search-browser__error" role="alert">
          {inputError || state.error}
        </div>
      )}
      <div className="search-browser__viewport" ref={viewportRef}>
        {!state.url && !state.loading && (
          <div className="search-browser__welcome">
            <span className="search-browser__welcome-icon"><Glyph icon={Globe} size={26} /></span>
            <strong>Browse the web</strong>
            <span>Enter a website address or type a phrase to search the web.</span>
          </div>
        )}
      </div>
    </section>
  );
}
