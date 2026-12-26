import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, type Dir, type Me, type Session } from './api';
import { AVATAR } from './art';
import { setChrome, webApp, recall, remember } from './tg';
import { Icon, ICONS, Loading } from './ui';
import { Home } from './screens/Home';
import { Library } from './screens/Library';
import { Chat } from './screens/Chat';
import { Groups } from './screens/Groups';
import { Profile } from './screens/Profile';
import { Admin } from './screens/Admin';
import { MiniPlayer, PlayerProvider } from './player';
import { Welcome } from './screens/Guide';
import { Club } from './screens/Club';
import { Food } from './screens/Food';

export type Tab = 'home' | 'challenges' | 'library' | 'chat' | 'groups' | 'club' | 'profile' | 'admin' | 'food';

const NAV: { id: Tab; label: string; icon: keyof typeof ICONS }[] = [
  { id: 'home', label: 'Главная', icon: 'home' },
  { id: 'library', label: 'Библиотека', icon: 'book' },
  { id: 'groups', label: 'Общение', icon: 'people' },
  { id: 'chat', label: 'Чат', icon: 'chat' },
  { id: 'club', label: 'Клуб', icon: 'heart' }
];

export interface Ctx {
  session: Session;
  me: Me;
  setMe: (m: Me) => void;
  toast: (t: string) => void;
  go: (t: Tab) => void;
  /** Open «Как тут всё устроено» on the home screen, optionally at one direction. */
  openGuide: (dir?: Dir) => void;
  /** Open one material in the library. */
  openMaterial: (id: number) => void;
  /** Run an API call, show its error as a toast, return null on failure. */
  run: <T>(p: Promise<T>) => Promise<T | null>;
}

const BG = { light: '#F3F6F1', dark: '#16111E' };

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (localStorage.getItem('fyc-theme') as 'light' | 'dark') || 'light');
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<{ status: number; text: string } | null>(null);
  const [tab, setTab] = useState<Tab>(() => recall<Tab>('tab') || 'home');
  const [back, setBack] = useState<Tab>('home');
  const [toastText, setToastText] = useState('');
  const [welcome, setWelcome] = useState(() => !localStorage.getItem('fyc-welcomed'));
  const [guide, setGuide] = useState<{ dir?: Dir; n: number } | null>(null);
  const [openId, setOpenId] = useState<{ id: number; n: number } | null>(null);
  const timer = useRef<number>(0);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('fyc-theme', theme);
  }, [theme]);
  useEffect(() => {
    if (tab !== 'admin') remember('tab', tab);
  }, [tab]);
  useEffect(() => {
    setChrome(BG[theme]);
  }, [theme]);

  const load = useCallback(() => {
    setError(null);
    api<Session>('/api/session', { method: 'POST' })
      .then((s) => {
        setSession(s);
        setMe(s.me);
      })
      .catch((e: ApiError) => setError({ status: e.status, text: e.message }));
  }, []);
  useEffect(load, [load]);

  const toast = useCallback((t: string) => {
    setToastText(t);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToastText(''), 2600);
  }, []);

  const run = useCallback(async <T,>(p: Promise<T>) => {
    try {
      return await p;
    } catch (e) {
      toast((e as Error).message);
      return null;
    }
  }, [toast]);

  const go = useCallback((t: Tab) => {
    setTab((cur) => {
      if (t === 'profile' || t === 'admin' || t === 'food') setBack(cur === 'profile' || cur === 'admin' || cur === 'food' ? 'home' : cur);
      return t;
    });
    document.querySelector('.scroll')?.scrollTo(0, 0);
  }, []);

  // Telegram's own back button on the profile and admin screens
  useEffect(() => {
    const bb = webApp?.BackButton;
    if (!bb) return;
    const onBack = () => setTab(back);
    if (tab === 'profile' || tab === 'admin' || tab === 'food') {
      bb.show();
      bb.onClick(onBack);
    } else bb.hide();
    return () => bb.offClick(onBack);
  }, [tab, back]);

  if (error) {
    const locked = error.status === 403;
    return (
      <div className="app">
        <div className="center">
          <img src={AVATAR} alt="" width={84} height={84} style={{ borderRadius: '50%' }} />
          <h2>{locked ? 'Это приложение для участниц клуба' : 'Не получилось открыть'}</h2>
          <p className="muted" style={{ margin: 0 }}>
            {locked ? 'Оно открывается тем, кто подписан на закрытый канал Forever Young Club. Если ты только что оформила подписку, подожди минуту и попробуй снова.' : error.text}
          </p>
          <button className="btn" onClick={load} style={{ minWidth: 200 }}>Попробовать снова</button>
        </div>
      </div>
    );
  }
  if (!session || !me) return <div className="app"><Loading /></div>;

  const openGuide = (dir?: Dir) => {
    setGuide({ dir, n: Date.now() });
    go('home');
  };
  const openMaterial = (id: number) => {
    setOpenId({ id, n: Date.now() });
    go('library');
  };
  const ctx: Ctx = { session, me, setMe, toast, go, run, openGuide, openMaterial };
  const initial = (session.user.firstName || '?').slice(0, 1).toUpperCase();

  return (
    <PlayerProvider mediaToken={session.mediaToken} onEarned={(m, p) => { setMe(m); toast(`Дослушала! +${p} баллов в Энергию`); }}>
    <div className="app">
      <header className="top">
        <div className="brand">
          <img src={AVATAR} alt="Forever Young Club" />
          <span>{tab === 'admin' ? 'FYC · АДМИНКА' : 'FOREVER YOUNG CLUB'}</span>
        </div>
        <div className="top-actions">
          <button className="round-btn" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label={theme === 'light' ? 'Тёмная тема' : 'Светлая тема'}>
            <Icon name={theme === 'light' ? 'moon' : 'sun'} />
          </button>
          <button className={'me-btn' + (tab === 'profile' ? ' on' : '')} onClick={() => go('profile')} aria-label="Профиль и помощь">
            {session.user.photo ? <img src={session.user.photo} alt="" /> : <span>{initial}</span>}
          </button>
        </div>
      </header>

      {tab === 'admin' && session.admin ? (
        <Admin ctx={ctx} onExit={() => setTab(back)} />
      ) : (
        <>
          <main className="scroll">
            {tab === 'home' && <Home ctx={ctx} guide={guide} onGuideShown={() => setGuide(null)} />}
            {tab === 'library' && <Library ctx={ctx} openId={openId?.id} key={openId?.n || 0} onOpened={() => setOpenId(null)} />}
            {tab === 'chat' && <Chat ctx={ctx} />}
            {tab === 'groups' && <Groups ctx={ctx} />}
            {tab === 'club' && <Club ctx={ctx} />}
            {tab === 'profile' && <Profile ctx={ctx} onBack={() => setTab(back)} />}
            {tab === 'food' && <Food ctx={ctx} onBack={() => setTab(back)} />}
          </main>
          <MiniPlayer />
          <nav className="nav">
            {NAV.map((n) => (
              <button key={n.id} className={tab === n.id ? 'on' : ''} onClick={() => go(n.id)} aria-current={tab === n.id ? 'page' : undefined}>
                <Icon name={n.icon} size={22} />
                {n.label}
              </button>
            ))}
          </nav>
        </>
      )}
      {toastText && <div className="toast" role="status">{toastText}</div>}
      {welcome && <Welcome onDone={() => { localStorage.setItem('fyc-welcomed', '1'); setWelcome(false); }} />}
    </div>
    </PlayerProvider>
  );
}
