'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { api, getToken, setToken } from '@/lib/client/api';
import { tg } from '@/lib/client/telegram';
import { Button, Spinner, Toaster } from './ui';
import { MiniPlayer } from './Player';
import { AdminLogin } from './AdminLogin';

/* ───────────── Вход ───────────── */

export interface Me {
  id: string;
  telegramId: number;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  artistName: string | null;
  photoUrl: string | null;
  role: 'artist' | 'engineer' | 'manager' | 'owner';
}

type AuthStatus = 'loading' | 'ready' | 'outside' | 'error';
interface AuthCtx {
  status: AuthStatus;
  user: Me | null;
  error: string | null;
  retry: () => void;
}

const AuthContext = createContext<AuthCtx>({ status: 'loading', user: null, error: null, retry: () => {} });
export const useAuth = () => useContext(AuthContext);
export const useMe = () => useContext(AuthContext).user!;

/* ───────────── Плеер ───────────── */

export interface Track {
  id: string;
  title: string;
  url: string;
  cover?: string | null;
  subtitle?: string | null;
}

interface PlayerCtx {
  track: Track | null;
  playing: boolean;
  progress: number;
  duration: number;
  play: (t: Track) => void;
  toggle: () => void;
  seek: (fraction: number) => void;
  stop: () => void;
}

const PlayerContext = createContext<PlayerCtx | null>(null);
export const usePlayer = () => useContext(PlayerContext)!;

function usePlayerState(): PlayerCtx {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const counted = useRef(new Set<string>());
  const [track, setTrack] = useState<Track | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    const a = new Audio();
    a.preload = 'metadata';
    audioRef.current = a;
    const onTime = () => setProgress(a.duration ? a.currentTime / a.duration : 0);
    const onMeta = () => setDuration(a.duration || 0);
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('loadedmetadata', onMeta);
    a.addEventListener('play', onPlay);
    a.addEventListener('pause', onPause);
    a.addEventListener('ended', onPause);
    return () => {
      a.pause();
      a.src = '';
    };
  }, []);

  const trackRef = useRef<Track | null>(null);

  const play = useCallback((t: Track) => {
    const a = audioRef.current;
    if (!a) return;
    if (trackRef.current?.id === t.id) {
      if (a.paused) void a.play().catch(() => {});
      else a.pause();
      return;
    }
    trackRef.current = t;
    setTrack(t);
    setProgress(0);
    a.src = t.url;
    void a.play().catch(() => {});
    if (!counted.current.has(t.id)) {
      counted.current.add(t.id);
      void fetch(`/api/beats/${t.id}/play`, { method: 'POST' }).catch(() => {});
    }
  }, []);

  const toggle = useCallback(() => {
    const a = audioRef.current;
    if (!a || !a.src) return;
    if (a.paused) void a.play().catch(() => {});
    else a.pause();
  }, []);

  const seek = useCallback((fraction: number) => {
    const a = audioRef.current;
    if (a?.duration) a.currentTime = Math.max(0, Math.min(1, fraction)) * a.duration;
  }, []);

  const stop = useCallback(() => {
    const a = audioRef.current;
    if (a) {
      a.pause();
      a.removeAttribute('src');
      a.load();
    }
    trackRef.current = null;
    setTrack(null);
    setPlaying(false);
  }, []);

  return { track, playing, progress, duration, play, toggle, seek, stop };
}

/* ───────────── Обёртка приложения ───────────── */

const PUBLIC_PREFIXES = ['/pay/'];

export function Providers({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isPublic = PUBLIC_PREFIXES.some((p) => pathname.startsWith(p));
  const [auth, setAuth] = useState<Omit<AuthCtx, 'retry'>>({ status: 'loading', user: null, error: null });
  const player = usePlayerState();

  // Внешний вид внутри Telegram
  useEffect(() => {
    const app = tg();
    if (!app) return;
    try {
      app.ready();
      app.expand();
      app.setHeaderColor?.('#0a0a0a');
      app.setBackgroundColor?.('#0a0a0a');
      app.setBottomBarColor?.('#0a0a0a');
    } catch {
      /* старые клиенты */
    }
  }, []);

  // Кнопка «Назад» в шапке Telegram
  useEffect(() => {
    const app = tg();
    if (!app?.initData) return;
    const onBack = () => router.back();
    if (pathname === '/') app.BackButton.hide();
    else app.BackButton.show();
    app.BackButton.onClick(onBack);
    return () => app.BackButton.offClick(onBack);
  }, [pathname, router]);

  const login = useCallback(async () => {
    setAuth({ status: 'loading', user: null, error: null });
    try {
      const app = tg();
      if (app?.initData) {
        const r = await api<{ token: string; user: Me }>('/api/auth/telegram', { body: { initData: app.initData } });
        setToken(r.token);
        setAuth({ status: 'ready', user: r.user, error: null });
        return;
      }
      if (getToken()) {
        try {
          const r = await api<{ user: Me }>('/api/me');
          setAuth({ status: 'ready', user: r.user, error: null });
          return;
        } catch {
          setToken(null);
        }
      }
      try {
        const r = await api<{ token: string; user: Me }>('/api/auth/dev', { body: {} });
        setToken(r.token);
        setAuth({ status: 'ready', user: r.user, error: null });
        return;
      } catch {
        /* не режим разработки */
      }
      setAuth({ status: 'outside', user: null, error: null });
    } catch (e) {
      setAuth({ status: 'error', user: null, error: (e as Error).message });
    }
  }, []);

  useEffect(() => {
    if (!isPublic) void login();
  }, [isPublic, login]);

  let content: ReactNode = children;
  if (!isPublic) {
    if (auth.status === 'loading') content = <Splash />;
    else if (auth.status === 'outside' && pathname.startsWith('/admin'))
      content = (
        <div className="splash">
          <Logo />
          <AdminLogin onSuccess={(user) => setAuth({ status: 'ready', user, error: null })} />
        </div>
      );
    else if (auth.status === 'outside') content = <OutsideTelegram />;
    else if (auth.status === 'error')
      content = (
        <div className="splash">
          <Logo />
          <p className="muted">{auth.error}</p>
          <Button variant="primary" onClick={() => void login()}>
            Попробовать снова
          </Button>
        </div>
      );
  }

  return (
    <AuthContext.Provider value={{ ...auth, retry: () => void login() }}>
      <PlayerContext.Provider value={player}>
        <div className={`app${player.track ? ' has-player' : ''}`}>{content}</div>
        {player.track ? <MiniPlayer /> : null}
        <Toaster />
      </PlayerContext.Provider>
    </AuthContext.Provider>
  );
}

export function Logo({ small }: { small?: boolean }) {
  return (
    <div className={`logo${small ? ' logo-sm' : ''}`} aria-label="RIOT DOGS CLIQUE">
      <span>RIOT</span>
      <span>DOGS</span>
      <span className="logo-accent">CLIQUE</span>
    </div>
  );
}

function Splash() {
  return (
    <div className="splash">
      <Logo />
      <Spinner />
    </div>
  );
}

function OutsideTelegram() {
  return (
    <div className="splash">
      <Logo />
      <h2>Открой через Telegram</h2>
      <p className="muted">
        Биты, заказы и личный кабинет работают внутри нашего бота. Найди бота в Telegram и нажми кнопку «RDC» слева от поля
        ввода.
      </p>
      <a href="/admin" className="link small">
        Вход для команды
      </a>
    </div>
  );
}
