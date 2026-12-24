import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { BrowserRouter, Routes, Route } from "react-router-dom";

import "./workspace.css";

import DanceControls from "../components/DanceControls";
import {
  isFullscreenShortcut,
  isPlaybackShortcut,
} from "../components/playbackShortcut.mts";
import FullscreenBar, {
  EnterFullscreenIcon,
} from "../components/FullscreenBar";
import { useControlsIdle } from "../hooks/useControlsIdle.mts";
import type { Dance } from "../libs/dance/dance.mts";
import { emptyDance } from "../libs/dance/persistence.mts";
import { danceFromURL } from "../libs/browser/danceLink.mts";
import { entriesToSequence } from "../libs/dance/serialize.mts";
import Toolbar, { type ViewMode } from "../components/Toolbar";
import StepLibrary from "../components/StepLibrary";
import MusicPanel from "../components/MusicPanel";
import MusicControls from "../components/MusicControls";
import MusicPlaybackFeedback from "../components/MusicPlaybackFeedback";
import { useMusicWaiting } from "../hooks/useMusicWaiting.mts";
import type { YouTubePlayerHandle } from "../components/YouTubePlayer";
import type { YouTubeSong } from "../libs/browser/youtube.mts";
import {
  songElapsedAtPosition,
  songPositionAtElapsed,
} from "../libs/browser/songClock.mts";
import Canvas2D from "../components/Canvas2D";
import Canvas3D from "../components/Canvas3D";
import Sequence from "../components/Sequence";
import Timeline from "../components/Timeline";
import ActiveStep from "../components/ActiveStep";
import TempoControls from "../components/TempoControls";
import SettingsOverlay from "../components/SettingsOverlay";
import { useSequenceBuilder } from "../hooks/useSequenceBuilder.mts";
import { playbackStartBeat, usePlayback } from "../hooks/usePlayback.mts";
import { useTempo } from "../hooks/useTempo.mts";
import { useMetronome } from "../hooks/useMetronome.mts";
import { useTangoTiming } from "../hooks/useTangoTiming.mts";
import { useSequenceExport } from "../hooks/useSequenceExport.mts";
import type { Partner } from "../libs/dance/step.mts";
import {
  sequenceDurationBeats,
  sequenceEntryIndexAtBeat,
  sequenceEntrySpans,
} from "../libs/dance/fold.mts";
import { type ClickDivision, metronomeClicks } from "../libs/dance/tempo.mts";

interface StudioProps {
  initialDance: Dance | null;
  localId?: string;
  onOpen: (dance: Dance | null, localId?: string) => void;
}

interface MusicLoadSnapshot {
  song: YouTubeSong | null;
  expanded: boolean;
  beat: number;
  playing: boolean;
  message: string | null;
  completedSeconds: number;
  durationSeconds: number | null;
}

const Studio = ({ initialDance, localId, onOpen }: StudioProps) => {
  const [original, setOriginal] = useState(() => initialDance ?? emptyDance());
  const [name, setName] = useState(original.name);
  const [notes, setNotes] = useState(original.notes ?? "");
  const { entries, addFigure, removeFigure, loading, error } =
    useSequenceBuilder(original.sequence.entries);
  const totalBeats = sequenceDurationBeats(entries);
  const [clickDivision, setClickDivision] = useState<ClickDivision>("beat");
  const tempo = useTempo(entries, clickDivision, initialDance?.tempo);
  const [song, setSong] = useState<YouTubeSong | null>(null);
  const [musicExpanded, setMusicExpanded] = useState(false);
  const [musicRequested, setMusicRequested] = useState(false);
  const [musicMessage, setMusicMessage] = useState<string | null>(null);
  const { waiting: musicWaiting, setWaiting: setMusicWaiting } =
    useMusicWaiting();
  const musicPlayer = useRef<YouTubePlayerHandle>(null);
  const completedSongSeconds = useRef(0);
  const restartingSong = useRef(false);
  const songDurationSeconds = useRef<number | null>(null);
  const pendingMusicLoad = useRef<MusicLoadSnapshot | null>(null);
  // Only defer cueing, not a saved beat or play/pause choice: user actions
  // during a reload must win when YouTube eventually becomes ready.
  const cueMusicOnReady = useRef(false);
  const { beat, playing, play, pause, toggle, seek, stepBy } = usePlayback(
    totalBeats,
    tempo.bpm,
    song
      ? () => {
          const seconds = musicPlayer.current?.currentTime();
          const duration = musicPlayer.current?.duration();
          if (duration && duration > song.startSeconds)
            songDurationSeconds.current = duration;
          return seconds == null || restartingSong.current
            ? null
            : (songElapsedAtPosition(
                seconds,
                song.startSeconds,
                completedSongSeconds.current,
              ) *
                tempo.bpm) /
                60;
        }
      : undefined,
  );
  const [metronomeOn, setMetronomeOn] = useState(false);
  const tangoTiming = useTangoTiming();
  const clicks = useMemo(
    () => metronomeClicks(entries, clickDivision),
    [entries, clickDivision],
  );
  const { prime: primeMetronome } = useMetronome({
    enabled: metronomeOn,
    playing,
    beat,
    bpm: tempo.bpm,
    clicks,
  });
  const songTimeAtBeat = (targetBeat: number) => {
    if (!song) return 0;
    const duration = musicPlayer.current?.duration();
    if (duration && duration > song.startSeconds)
      songDurationSeconds.current = duration;
    const position = songPositionAtElapsed(
      (targetBeat * 60) / tempo.bpm,
      song.startSeconds,
      songDurationSeconds.current,
    );
    completedSongSeconds.current = position.completedSeconds;
    restartingSong.current = false;
    return position.videoSeconds;
  };
  // Audio can only start from a user gesture, so the play button and the
  // metronome switch both start it before doing their own thing.
  const togglePlayback = () => {
    if (metronomeOn) primeMetronome();
    if (!song) return toggle();
    if (playing || musicRequested) {
      stopMusic(true);
    } else {
      const startBeat = playbackStartBeat(beat, totalBeats);
      seek(startBeat);
      setMusicMessage(null);
      setMusicWaiting(musicPlayer.current?.isReady() ? "starting" : "loading");
      setMusicRequested(true);
      setMusicExpanded(true);
      musicPlayer.current?.playAt(songTimeAtBeat(startBeat));
    }
  };
  const stopMusic = (keepLoading = false) => {
    setMusicWaiting(
      keepLoading && song && musicExpanded && !musicPlayer.current?.isReady()
        ? "loading"
        : null,
    );
    restartingSong.current = false;
    setMusicRequested(false);
    musicPlayer.current?.pause();
    pause();
  };

  // Full-screen playback: the dance view card fills the screen, with the
  // active step along the top and the sequence, timeline and view controls
  // along the bottom, both fading while the dance plays. "native" uses the
  // browser's Fullscreen API on the card; where that isn't available
  // (iPhone Safari only allows it for videos) or is refused, "window"
  // fills the browser window instead. The card's DOM stays the same in all
  // three states, so the renderers keep running.
  const cardRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState<"off" | "native" | "window">(
    "off",
  );
  const [barSlot, setBarSlot] = useState<HTMLSpanElement | null>(null);
  const enterFullscreen = () => {
    const card = cardRef.current;
    if (!card) return;
    if (document.fullscreenEnabled && card.requestFullscreen) {
      card.requestFullscreen().then(
        () => setFullscreen("native"),
        () => setFullscreen("window"),
      );
    } else {
      setFullscreen("window");
    }
  };
  const exitFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    setFullscreen("off");
  };
  const toggleFullscreen = () =>
    fullscreen === "off" ? enterFullscreen() : exitFullscreen();
  // Esc (or the browser's own control) leaving native full screen.
  const syncFullscreen = useEffectEvent(() => {
    if (fullscreen === "native" && !document.fullscreenElement)
      setFullscreen("off");
  });
  useEffect(() => {
    const handler = () => syncFullscreen();
    document.addEventListener("fullscreenchange", handler);
    return () => document.removeEventListener("fullscreenchange", handler);
  }, []);
  const controlsIdle = useControlsIdle(
    cardRef,
    fullscreen !== "off",
    playing || musicRequested,
  );

  // The space bar plays and pauses, like the playback button (and, being
  // a key press, it counts as the user gesture audio needs). Not while a
  // dialog is open, and not when the key went to a control that uses
  // space itself (isPlaybackShortcut). preventDefault stops a focused
  // button from also being pressed and the page from scrolling.
  // F enters and leaves full screen, as in video players, with the same
  // exceptions as the space bar (typing in the search types the f). In
  // window mode Esc leaves too; native full screen handles Esc itself.
  const playbackShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    if (document.querySelector(".modal.show")) return;
    const key = {
      key: event.key,
      repeat: event.repeat,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      altKey: event.altKey,
      shiftKey: event.shiftKey,
      target: event.target instanceof HTMLElement ? event.target : null,
    };
    if (isFullscreenShortcut(key)) {
      event.preventDefault();
      toggleFullscreen();
      return;
    }
    if (event.key === "Escape" && fullscreen === "window") {
      if (document.querySelector("[data-keeps-controls]")) return;
      exitFullscreen();
      return;
    }
    if (!isPlaybackShortcut(key) || totalBeats <= 0) return;
    event.preventDefault();
    togglePlayback();
  });
  useEffect(() => {
    const handler = (event: KeyboardEvent) => playbackShortcut(event);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const cancelMusicWait = () => {
    const previous = pendingMusicLoad.current;
    pendingMusicLoad.current = null;
    cueMusicOnReady.current = false;
    // Destroy synchronously: late ready/state/error callbacks from this request
    // must not start playback or change the restored editor state.
    musicPlayer.current?.unload();
    stopMusic();
    if (previous) {
      completedSongSeconds.current = previous.completedSeconds;
      songDurationSeconds.current = previous.durationSeconds;
      setSong(previous.song ? { ...previous.song } : null);
      setMusicMessage(previous.message);
      setMusicExpanded(previous.expanded);
      seek(previous.beat);
      if (previous.song && previous.expanded) {
        cueMusicOnReady.current = true;
        setMusicRequested(previous.playing);
        setMusicWaiting("loading");
      } else if (previous.playing && !previous.song) {
        play();
      }
    } else {
      // A cancelled start/buffering wait keeps the chosen song and dance
      // position, but removes its iframe so network loading cannot continue.
      setMusicExpanded(false);
    }
  };
  const seekPlayback = (target: number) => {
    if (!song) return seek(target);
    const next = Math.min(totalBeats, Math.max(0, target));
    stopMusic(true);
    seek(next);
    cueMusicOnReady.current = !musicPlayer.current?.isReady();
    musicPlayer.current?.cueAt(songTimeAtBeat(next));
  };
  // The media clock drives the dance while music is selected. Stop the video
  // when the finite dance ends, even if the song has more audio remaining.
  useEffect(() => {
    if (song && !playing && totalBeats > 0 && beat >= totalBeats)
      musicPlayer.current?.pause();
  }, [song, playing, totalBeats, beat]);
  const toggleMetronome = () => {
    if (!metronomeOn) primeMetronome();
    setMetronomeOn((on) => !on);
  };
  const timelineSegments = useMemo(
    () =>
      sequenceEntrySpans(entries).map((span, index) => ({
        ...span,
        label: entries[index].figure.name,
      })),
    [entries],
  );
  const currentSegment = sequenceEntryIndexAtBeat(entries, beat);
  const dance = useMemo<Dance>(
    () => ({
      ...original,
      name,
      notes,
      tempo: tempo.bpm,
      sequence: {
        ...entriesToSequence(entries),
        id: original.sequence.id,
        name,
      },
    }),
    [original, name, notes, tempo.bpm, entries],
  );
  const {
    shareStatus,
    share,
    exportSequence,
    exportError,
    clearFeedback: clearExportFeedback,
  } = useSequenceExport(dance);
  const [view, setView] = useState<ViewMode>("2d");
  // Which dancers the 2D canvas draws (see PartnerToggle). Kept here
  // rather than in Canvas2D so it survives switching to 3D and back.
  const [shownPartners, setShownPartners] = useState<Record<Partner, boolean>>({
    lead: true,
    follow: true,
  });
  const toggleShownPartner = (partner: Partner) =>
    setShownPartners((shown) => ({ ...shown, [partner]: !shown[partner] }));

  // Over the dance view, with the menu for the dance's first figure.
  const settingsOverlay = entries.length > 0 && (
    <SettingsOverlay
      style={entries[0].figure.style}
      tangoTiming={tangoTiming.timing}
      onTangoTimingChange={tangoTiming.setTiming}
      onReset={tangoTiming.reset}
    />
  );

  // The timeline below the dance view, or stacked in the full-screen bar;
  // `trailing` goes at the end of its transport row.
  const renderTimeline = (trailing: ReactNode, stacked: boolean) => (
    <Timeline
      beat={beat}
      segments={timelineSegments}
      currentSegment={currentSegment}
      totalBeats={totalBeats}
      playing={playing || musicRequested}
      onToggle={togglePlayback}
      onSeek={seekPlayback}
      onStepBy={(delta) => (song ? seekPlayback(beat + delta) : stepBy(delta))}
      trailing={trailing}
      stacked={stacked}
    />
  );

  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="*"
          element={
            <div className="app">
              <Toolbar view={view} onViewChange={setView}>
                <DanceControls
                  dance={dance}
                  initialLocalId={localId}
                  building={loading}
                  onSaved={(saved) => {
                    setName(saved.name);
                    setNotes(saved.notes ?? "");
                    setOriginal((previous) => ({
                      ...previous,
                      id: saved.id,
                      createdAt: saved.createdAt,
                      updatedAt: saved.updatedAt,
                    }));
                  }}
                  onNameChange={setName}
                  onNotesChange={setNotes}
                  onOpen={onOpen}
                  onShare={share}
                  onExport={exportSequence}
                  shareStatus={shareStatus}
                  exportError={exportError}
                  onDismissExportFeedback={clearExportFeedback}
                  canExport={entries.length > 0 && !loading}
                  musicMenu={
                    <MusicControls
                      song={song}
                      onOpen={(next) => {
                        // Replacing another pending request still rolls back to
                        // the last committed selection, not an unfinished load.
                        pendingMusicLoad.current ??= {
                          song,
                          expanded: musicExpanded,
                          beat,
                          playing,
                          message: musicMessage,
                          completedSeconds: completedSongSeconds.current,
                          durationSeconds: songDurationSeconds.current,
                        };
                        cueMusicOnReady.current = false;
                        stopMusic();
                        completedSongSeconds.current = 0;
                        songDurationSeconds.current = null;
                        setSong(next);
                        setMusicWaiting("loading");
                        setMusicMessage(null);
                        setMusicExpanded(true);
                      }}
                      onClose={() => {
                        pendingMusicLoad.current = null;
                        cueMusicOnReady.current = false;
                        stopMusic();
                        completedSongSeconds.current = 0;
                        songDurationSeconds.current = null;
                        setSong(null);
                        setMusicMessage(null);
                        setMusicExpanded(false);
                      }}
                    />
                  }
                />
              </Toolbar>
              <div className="studio-content">
                <div className="studio-layout">
                  <div className="studio-sidebar">
                    <StepLibrary
                      onSelectFigure={addFigure}
                      sequenceEnd={
                        entries.length > 0
                          ? entries[entries.length - 1].resolvedEndPose
                          : null
                      }
                    />
                    <MusicPanel
                      song={song}
                      expanded={musicExpanded}
                      onExpandedChange={(expanded) => {
                        // Controlled disclosure changes already performed their
                        // playback transition (including a cancelled load).
                        if (expanded === musicExpanded) return;
                        if (!expanded) {
                          pendingMusicLoad.current = null;
                          cueMusicOnReady.current = false;
                          stopMusic();
                        } else if (!musicExpanded && song)
                          setMusicWaiting("loading");
                        setMusicExpanded(expanded);
                      }}
                      playerRef={musicPlayer}
                      message={musicMessage}
                      onReady={() => {
                        pendingMusicLoad.current = null;
                        const shouldCue = cueMusicOnReady.current;
                        cueMusicOnReady.current = false;
                        setMusicWaiting(musicRequested ? "starting" : null);
                        if (song && musicRequested)
                          musicPlayer.current?.playAt(songTimeAtBeat(beat));
                        else if (song && shouldCue)
                          musicPlayer.current?.cueAt(songTimeAtBeat(beat));
                      }}
                      onStateChange={(state) => {
                        if (state === 1) {
                          setMusicWaiting(null);
                          restartingSong.current = false;
                          if (totalBeats <= 0) {
                            musicPlayer.current?.pause();
                            setMusicMessage(
                              "Add figures to the dance before playing music.",
                            );
                            return;
                          }
                          setMusicMessage(null);
                          setMusicRequested(true);
                          play();
                        } else if (state === 3) {
                          if (musicRequested)
                            setMusicWaiting(
                              musicPlayer.current?.isReady()
                                ? "buffering"
                                : "loading",
                            );
                          pause();
                        } else if (
                          state === 0 &&
                          song &&
                          musicRequested &&
                          beat < totalBeats
                        ) {
                          if (restartingSong.current) return;
                          // Carry the finished cycle into the continuous dance
                          // clock before rewinding only the video. Freeze clock
                          // reads until YouTube confirms the restart has begun.
                          const videoEnd =
                            musicPlayer.current?.duration() ||
                            songDurationSeconds.current ||
                            musicPlayer.current?.currentTime() ||
                            song.startSeconds;
                          const cycleSeconds = videoEnd - song.startSeconds;
                          if (cycleSeconds <= 0) {
                            stopMusic();
                            setMusicMessage(
                              "This song can’t repeat from that timestamp. Try an earlier starting time.",
                            );
                            return;
                          }
                          const elapsed =
                            completedSongSeconds.current + cycleSeconds;
                          const nextBeat = (elapsed * tempo.bpm) / 60;
                          // Keep the media clock at the completed cycle even if
                          // a final frame runs before React commits the pause.
                          completedSongSeconds.current = elapsed;
                          pause();
                          seek(Math.min(nextBeat, totalBeats));
                          if (nextBeat >= totalBeats) {
                            stopMusic();
                            return;
                          }
                          songDurationSeconds.current = videoEnd;
                          restartingSong.current = true;
                          setMusicWaiting("starting");
                          musicPlayer.current?.playAt(song.startSeconds);
                        } else if (state === 0 || state === 2 || state === 5) {
                          setMusicWaiting(null);
                          setMusicRequested(false);
                          pause();
                        }
                      }}
                      onError={(message) => {
                        pendingMusicLoad.current = null;
                        cueMusicOnReady.current = false;
                        stopMusic();
                        setMusicMessage(message);
                      }}
                    />
                  </div>
                  <div className="studio-workspace" style={{ minWidth: 0 }}>
                    <div
                      ref={cardRef}
                      className={
                        "card overflow-hidden dance-view-card" +
                        (fullscreen === "off" ? "" : " is-fullscreen") +
                        (fullscreen === "window" ? " window-fullscreen" : "") +
                        (controlsIdle ? " controls-idle" : "")
                      }>
                      {view === "2d" ? (
                        <Canvas2D
                          entries={entries}
                          currentBeat={beat}
                          shown={shownPartners}
                          tangoTiming={tangoTiming.timing}
                          overlay={settingsOverlay}
                          onToggleShown={toggleShownPartner}
                          fullscreen={fullscreen !== "off"}
                        />
                      ) : (
                        <Canvas3D
                          entries={entries}
                          currentBeat={beat}
                          shown={shownPartners}
                          tangoTiming={tangoTiming.timing}
                          overlay={settingsOverlay}
                          onToggleShown={toggleShownPartner}
                          fullscreen={fullscreen !== "off"}
                          barSlot={barSlot}
                        />
                      )}
                      {song &&
                        musicExpanded &&
                        musicWaiting &&
                        !musicMessage && (
                          <MusicPlaybackFeedback
                            onCancel={cancelMusicWait}
                            message={
                              musicWaiting === "loading"
                                ? "Loading music…"
                                : musicWaiting === "starting"
                                  ? "Starting music…"
                                  : "Buffering music…"
                            }
                          />
                        )}
                      <ActiveStep entries={entries} currentBeat={beat} />
                      {fullscreen !== "off" && (
                        <FullscreenBar
                          entries={entries}
                          currentEntry={currentSegment}
                          onSelect={(index) =>
                            seekPlayback(timelineSegments[index].startBeat)
                          }
                          renderTimeline={(trailing) =>
                            renderTimeline(trailing, true)
                          }
                          shown={shownPartners}
                          onToggleShown={toggleShownPartner}
                          view={view}
                          onViewChange={setView}
                          barSlotRef={setBarSlot}
                          onExit={exitFullscreen}
                        />
                      )}
                    </div>
                    <Sequence
                      entries={entries}
                      currentEntry={currentSegment}
                      onSelect={(index) =>
                        seekPlayback(timelineSegments[index].startBeat)
                      }
                      loading={loading}
                      error={error}
                      onRemove={removeFigure}
                    />
                    {renderTimeline(
                      <button
                        type="button"
                        className="btn btn-outline-light transport-btn p-2 d-flex align-items-center justify-content-center"
                        title="Full screen (F)"
                        aria-label="Full screen"
                        disabled={totalBeats <= 0}
                        onClick={enterFullscreen}>
                        <EnterFullscreenIcon />
                      </button>,
                      false,
                    )}
                    <TempoControls
                      bpm={tempo.bpm}
                      defaultBpm={tempo.defaultBpm}
                      adjusted={tempo.adjusted}
                      onBpmChange={tempo.setBpm}
                      onTap={tempo.tap}
                      onReset={tempo.reset}
                      metronomeOn={metronomeOn}
                      onMetronomeToggle={toggleMetronome}
                      clickDivision={clickDivision}
                      onClickDivisionChange={setClickDivision}
                    />
                  </div>
                </div>
              </div>
            </div>
          }
        />
      </Routes>
    </BrowserRouter>
  );
};

/** A fresh editor per opened dance resets playback, tempo and pending figure
 * requests together. Startup links are decoded before mounting it; invalid
 * links show a recoverable error and never write to local storage. */
const App = () => {
  const [session, setSession] = useState<{
    key: number;
    dance: Dance | null;
    localId?: string;
  }>({ key: 0, dance: null });
  const [starting, setStarting] = useState(true);
  const [linkError, setLinkError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void danceFromURL(window.location.href)
      .then((dance) => {
        if (!cancelled) setSession({ key: 0, dance });
      })
      .catch((error: unknown) => {
        if (!cancelled)
          setLinkError(
            error instanceof Error
              ? error.message
              : "Couldn’t open this dance link.",
          );
      })
      .finally(() => {
        if (!cancelled) setStarting(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const open = (dance: Dance | null, localId?: string) => {
    // Consume the preload parameter on navigation so reloading a later local
    // dance doesn't unexpectedly reopen the original shared snapshot.
    const url = new URL(window.location.href);
    url.searchParams.delete("dance");
    window.history.replaceState(null, "", url);
    setLinkError(null);
    setSession((previous) => ({ key: previous.key + 1, dance, localId }));
  };
  if (starting)
    return (
      <p className="p-4" role="status">
        Opening dance…
      </p>
    );
  return (
    <>
      {linkError && (
        <p role="alert" className="text-danger px-4 pt-3">
          {linkError} You can open a preset, local save or JSON file below.
        </p>
      )}
      <Studio
        key={session.key}
        initialDance={session.dance}
        localId={session.localId}
        onOpen={open}
      />
    </>
  );
};
export default App;
