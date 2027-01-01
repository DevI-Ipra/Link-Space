"use client";
import { useState, useEffect, useRef, useSyncExternalStore } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { links } from "./data";
import { createSound } from "./audio";
import { animateRoom } from "./scene";

const motionQuery = "(prefers-reduced-motion: reduce)";
function watchMotion(change: () => void) {
  const media = matchMedia(motionQuery);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}
export default function Room() {
  const [showHints, setShowHints] = useState(true);
  const [entered, setEntered] = useState(false);
  const reduced = useSyncExternalStore(
    watchMotion,
    () => matchMedia(motionQuery).matches,
    () => false,
  );
  const [manualPause, setPaused] = useState<boolean | null>(null),
    paused = manualPause ?? reduced,
    [audible, setAudible] = useState(false),
    [failed, setFailed] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const ctl = useRef<ReturnType<typeof animateRoom> | null>(null);
  const sound = useRef<ReturnType<typeof createSound> | null>(null);
  useEffect(() => {
    const audio = createSound((v, err) => {
      setAudible(v);
      setFailed(!!err);
    });
    sound.current = audio;
    const room = animateRoom(
      stage.current!,
      audio.gravity,
      () => setEntered(true),
      audio.hover,
    );
    ctl.current = room;
    return () => {
      room.stop();
      audio.stop();
    };
  }, []);
  useEffect(() => {
    ctl.current?.pause(paused);
  }, [paused]);
  useEffect(() => {
    if (!entered) return;
    function shortcuts(e: KeyboardEvent) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) return;
      if (e.target instanceof HTMLButtonElement) return;
      if (e.code === "Space") {
        e.preventDefault();
        setPaused((previous) => !(previous ?? reduced));
      } else if (e.key === "Home") {
        e.preventDefault();
        ctl.current?.reset();
      }
    }
    window.addEventListener("keydown", shortcuts);
    return () => window.removeEventListener("keydown", shortcuts);
  }, [entered, reduced]);
  useEffect(() => {
    if (!entered) return;
    const timer = window.setTimeout(() => setShowHints(false), 6200);
    return () => clearTimeout(timer);
  }, [entered]);
  function enter() {
    ctl.current?.enter();
    setEntered(true);
  }
  const label = failed
    ? "Retry sound"
    : audible
      ? "Mute sound"
      : "Enable sound";
  return (
    <main className={entered ? "playing" : ""}>
      <div className="scene" ref={stage}>
        <canvas aria-hidden="true" />
        {links.map(({ name, type, url }) => (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            key={name}
            aria-label={name}
            className="node"
            draggable={false}
            tabIndex={entered ? 0 : -1}
            aria-description={type}
          />
        ))}
        {!entered && (
          <button
            className="intro"
            onClick={enter}
            aria-label="Enter Dev’s link space"
          >
            <span className="desktop">Click to play around</span>
            <span className="mobile">Tap to play around</span>
          </button>
        )}
      </div>
      <header>
        <span className="brand">DEV</span>
        {entered && (
          <button
            aria-label={label}
            title={label}
            aria-pressed={audible}
            className="side audio"
            onClick={() => sound.current?.toggle()}
          >
            {audible ? <Volume2 /> : <VolumeX />}
          </button>
        )}
      </header>
      {entered && showHints && (
        <div className="hints" aria-hidden="true">
          <span className="desktop">Hover to discover · Click to open</span>
          <span className="mobile">Tap to discover · Tap again to open</span>
          Drag to fling · Hold empty space to attract
        </div>
      )}
    </main>
  );
}
