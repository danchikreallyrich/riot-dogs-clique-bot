'use client';

import { usePlayer, type Track } from './Providers';

function fmt(sec: number) {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function PlayButton({ track, size = 'md' }: { track: Track | null; size?: 'md' | 'lg' }) {
  const p = usePlayer();
  const active = !!track && p.track?.id === track.id;
  const isPlaying = active && p.playing;
  return (
    <button
      type="button"
      className={`play-btn play-${size}${active ? ' active' : ''}`}
      disabled={!track}
      aria-label={isPlaying ? 'Пауза' : 'Слушать'}
      onClick={(e) => {
        e.stopPropagation();
        if (track) p.play(track);
      }}
    >
      {isPlaying ? <PauseIcon /> : <PlayIcon />}
    </button>
  );
}

export function MiniPlayer() {
  const p = usePlayer();
  if (!p.track) return null;
  return (
    <div className="player" role="region" aria-label="Плеер">
      <div
        className="player-progress"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          p.seek((e.clientX - r.left) / r.width);
        }}
      >
        <div style={{ width: `${p.progress * 100}%` }} />
      </div>
      <div className="player-row">
        {p.track.cover ? <img className="player-cover" src={p.track.cover} alt="" /> : <div className="player-cover cover-empty" />}
        <div className="player-meta">
          <strong>{p.track.title}</strong>
          <span className="muted small">
            {p.track.subtitle ? `${p.track.subtitle} · ` : ''}
            {fmt(p.progress * p.duration)} / {fmt(p.duration)}
          </span>
        </div>
        <button className="play-btn" aria-label={p.playing ? 'Пауза' : 'Слушать'} onClick={p.toggle}>
          {p.playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <button className="icon-btn" aria-label="Закрыть плеер" onClick={p.stop}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}

export function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
      <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
    </svg>
  );
}

export function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
      <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" />
    </svg>
  );
}
