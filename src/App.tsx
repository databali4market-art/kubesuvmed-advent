import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, Eye, Gift, Music, Share2, Sparkles, Volume2, VolumeX, LogIn, Heart, Leaf, Truck, Award } from 'lucide-react';
import { availableDay, BASE, CONTEST_DAYS, doors as ALL_DOORS } from './content';
import { CONTENT_MODE, DEMO_MODE, LEGAL, LIVE_HOST, NAHLED_BUILD, OPERATOR, PREVIEW_KEY, RULES_URL, TEST_KEY } from './config';
import { backend } from './backend';
import type { Door, Progress, User } from './types';
import { Honeycomb } from './components/Honeycomb';
import { DoorModal } from './components/DoorModal';
import { LoginDialog, EmailConfirmDialog } from './components/LoginDialog';
import { GiftsDrawer } from './components/GiftsDrawer';
import { Bee, Botany, Celebrate, Snow } from './components/Decor';

const A = BASE + 'media/';
/** zmenšené verze fotek pro malé náhledy (plné rozlišení je jen v okénkách) */
const M = A + 'mini/';
const F = A + 'foto/';
const SHOP = 'https://www.kubesuvmed.cz/';
const EVE = Date.parse('2026-12-24T00:00:00+01:00');
const draft = CONTENT_MODE !== 'live';

/** Testovací režim: vrací simulovaný den v prosinci (1–24), nebo 0. */
function readTest(): number {
  if (!import.meta.env.DEV) return 0; // po spuštění jen při vývoji (npm run dev), na webu vypnuto
  try {
    const url = new URL(location.href);
    const k = url.searchParams.get('test');
    if (k !== null) {
      if (k === TEST_KEY) {
        const d = Math.round(Number(url.searchParams.get('datum') || 24));
        sessionStorage.setItem('kmed-test', String(d >= 1 && d <= 24 ? d : 24));
      } else sessionStorage.removeItem('kmed-test');
      url.searchParams.delete('test'); url.searchParams.delete('datum');
      history.replaceState(null, '', url);
    }
    return Number(sessionStorage.getItem('kmed-test')) || 0;
  } catch { return 0; }
}

function readPreview(): boolean {
  if (!import.meta.env.DEV || location.hostname === LIVE_HOST) return false; // po spuštění jen při vývoji
  try {
    const url = new URL(location.href);
    const q = url.searchParams.get('nahled');
    if (q !== null) {
      if (q === PREVIEW_KEY) sessionStorage.setItem('kmed-nahled', '1');
      else sessionStorage.removeItem('kmed-nahled');
      url.searchParams.delete('nahled');
      history.replaceState(null, '', url);
    }
    return sessionStorage.getItem('kmed-nahled') === '1';
  } catch { return false; }
}

function useCountdown() {
  const calc = () => {
    const s = Math.max(0, Math.floor((EVE - Date.now()) / 1000));
    return [Math.floor(s / 86400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60];
  };
  const [v, setV] = useState(calc);
  useEffect(() => { const id = setInterval(() => setV(calc()), 1000); return () => clearInterval(id); }, []);
  return v;
}

const plural = (n: number, one: string, few: string, many: string) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many);

/* Ukázkový režim: host bez přihlášení, postup jen v tomto prohlížeči. */
const GUEST_KEY = 'kmed-demo-host';
const EMPTY: Progress = { opened: {}, entries: [], newsletter: false };
function loadGuest(): Progress { try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(GUEST_KEY) || '{}') }; } catch { return EMPTY; } }
function saveGuest(p: Progress) { try { localStorage.setItem(GUEST_KEY, JSON.stringify(p)); } catch { /* */ } }

export default function App() {
  const [testDay, setTestDay] = useState(() => readTest());
  const [preview, setPreview] = useState(() => DEMO_MODE || testDay > 0 || readPreview());
  const [today, setToday] = useState(() => testDay || availableDay());
  const max = testDay || (preview ? 24 : today);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [progress, setProgress] = useState<Progress>({ opened: {}, entries: [], newsletter: false });
  const [modalDay, setModalDay] = useState<number | null>(null);
  const [opening, setOpening] = useState<number | null>(null);
  const [login, setLogin] = useState<{ open: boolean; reason?: string; pendingDay?: number }>({ open: false });
  const [drawer, setDrawer] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState(false);
  const [toast, setToast] = useState('');
  const [burst, setBurst] = useState(0);
  const [sound, setSound] = useState(false);
  const [gate, setGate] = useState(() => { try { return sessionStorage.getItem('kmed-gate') !== '1'; } catch { return true; } });
  const audio = useRef<HTMLAudioElement | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  const trigger = useRef<HTMLElement | null>(null);
  const countdown = useCountdown();

  const notify = useCallback((s: string) => {
    setToast(s);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 4200);
  }, []);

  // přihlášení
  useEffect(() => {
    let off: (() => void) | undefined;
    backend.completeEmailLink().then((r) => { if (r === 'done') notify('Jste přihlášeni. Krásný advent!'); if (r === 'need-email') setConfirmEmail(true); }).catch((e) => notify((e as Error).message));
    backend.watch((u) => { setUser(u); setAuthReady(true); }).then((f) => { off = f; });
    return () => off?.();
  }, [notify]);

  // postup uživatele
  useEffect(() => {
    if (!user) { setProgress(DEMO_MODE ? loadGuest() : EMPTY); return; }
    backend.load(user, preview).then(setProgress).catch(() => notify('Nepodařilo se načíst vaše okénka. Zkuste obnovit stránku.'));
  }, [user, preview, notify]);

  // půlnoc → nové okénko
  useEffect(() => { const id = setInterval(() => setToday(testDay || availableDay()), 30000); return () => clearInterval(id); }, [testDay]);

  const openedMap = useMemo(() => {
    const m = new Map<number, Door['type']>();
    for (const d of Object.keys(progress.opened).map(Number)) if (d <= max) m.set(d, ALL_DOORS[d - 1]?.type);
    return m;
  }, [progress.opened, max]);
  const openedDoors = useMemo(() => ALL_DOORS.filter((d) => openedMap.has(d.day)), [openedMap]);

  // hudba
  async function music(on: boolean) {
    if (!audio.current) {
      audio.current = new Audio(BASE + 'audio/vanoce.mp3');
      audio.current.loop = true;
      audio.current.volume = 0.38;
    }
    if (on) {
      try { await audio.current.play(); setSound(true); } catch { setSound(false); }
    } else { audio.current.pause(); setSound(false); }
  }
  useEffect(() => {
    const vis = () => { if (!audio.current) return; if (document.hidden) audio.current.pause(); else if (sound) audio.current.play().catch(() => {}); };
    document.addEventListener('visibilitychange', vis);
    return () => document.removeEventListener('visibilitychange', vis);
  }, [sound]);

  function enter(withMusic: boolean) {
    setGate(false);
    try { sessionStorage.setItem('kmed-gate', '1'); } catch { /* */ }
    if (withMusic) void music(true);
  }

  const openDoor = useCallback(async (day: number, el?: HTMLElement) => {
    if (el) trigger.current = el;
    if (day > max) {
      notify(max === 0 ? `Trpělivost, med se nekvapí. Okénko ${day} se otevře ${day}. prosince.` : `Okénko ${day} se otevře ${day}. prosince. Na dobré věci se vyplatí počkat.`);
      return;
    }
    if (!user && !DEMO_MODE) { setLogin({ open: true, reason: 'Přihlaste se a otevřete okénko', pendingDay: day }); return; }
    const already = !!progress.opened[day];
    if (!already) {
      setOpening(day);
      await new Promise((r) => setTimeout(r, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 750));
      setOpening(null);
      setProgress((p) => { const n = { ...p, opened: { ...p.opened, [day]: new Date().toISOString() } }; if (!user) saveGuest(n); return n; });
      if (user) backend.markOpened(user, day, preview).catch(() => notify('Okénko se nepodařilo uložit k účtu. Zkuste to prosím znovu.'));
      setBurst((b) => b + 1);
    }
    setModalDay(day);
    const url = new URL(location.href); url.searchParams.set('den', String(day)); history.replaceState(null, '', url);
  }, [max, user, progress.opened, preview, notify]);

  // po přihlášení otevřít okénko, na které uživatel klikl
  useEffect(() => {
    if (user && login.pendingDay && !login.open) { const d = login.pendingDay; setLogin({ open: false }); void openDoor(d); }
  }, [user, login, openDoor]);

  // odkaz ?den=5
  const deepLinked = useRef(false);
  useEffect(() => {
    if (deepLinked.current || !authReady || gate) return;
    const n = Number(new URLSearchParams(location.search).get('den'));
    if (n >= 1 && n <= 24) { deepLinked.current = true; void openDoor(n); }
  }, [authReady, gate, openDoor]);

  function closeModal() {
    setModalDay(null);
    const url = new URL(location.href); url.searchParams.delete('den'); history.replaceState(null, '', url);
    trigger.current?.focus();
  }

  async function share() {
    const url = new URL(location.origin + BASE);
    if (modalDay) url.searchParams.set('den', String(modalDay));
    try {
      if (navigator.share) { await navigator.share({ title: 'Medový advent s Kubešovými', text: '24 medových překvapení až do Štědrého dne 🍯', url: url.href }); return; }
      await navigator.clipboard.writeText(url.href);
      notify('Odkaz je zkopírovaný. Pošlete trochu medové radosti dál.');
    } catch (e) { if ((e as Error).name !== 'AbortError') notify('Sdílení se nepodařilo. Odkaz zkopírujte z adresního řádku.'); }
  }
  async function copy(code: string) {
    try { await navigator.clipboard.writeText(code); notify(`Kód ${code} je zkopírovaný.`); }
    catch { notify('Kód prosím označte a zkopírujte ručně.'); }
  }
  async function logout() {
    await backend.signOut(); setDrawer(false); notify('Byli jste odhlášeni. Těšíme se zase zítra!');
  }

  useEffect(() => {
    document.body.style.overflow = gate ? 'hidden' : '';
  }, [gate]);

  const door = modalDay ? ALL_DOORS[modalDay - 1] : null;
  const openedCount = openedMap.size;
  const status = testDay ? `Testovací režim – simulace stavu k ${testDay}. prosinci`
    : preview ? 'Režim náhledu – všechna okénka jsou odemčená'
    : max === 0 ? 'První okénko otevřeme 1. prosince o půlnoci'
    : max >= 24 ? 'Všechna okénka jsou odemčená. Veselé Vánoce!'
    : openedMap.has(max) ? `Dnešní okénko máte otevřené. Zítra čeká ${max + 1}.`
    : `Dnes na vás čeká okénko číslo ${max}`;

  return (
    <>
      {testDay > 0 ? (
        <div className="preview-bar test">
          <Eye size={15} /> Testovací režim: simulace {testDay}. prosince · data se ukládají odděleně od ostrých
          <button onClick={() => { try { sessionStorage.removeItem('kmed-test'); sessionStorage.removeItem('kmed-nahled'); } catch { /* */ } setTestDay(0); setPreview(false); setToday(availableDay()); }}>Ukončit</button>
        </div>
      ) : preview && (
        <div className="preview-bar">
          <Eye size={15} /> {NAHLED_BUILD ? 'Náhled ke kontrole – vše odemčené, bez přihlášení' : DEMO_MODE ? 'Ukázková verze pro prezentaci – všechna okénka lze proklikat bez přihlášení' : 'Náhled: všechna okénka odemčená'}{draft && !DEMO_MODE ? ' · žluté poznámky „K potvrzení“ vidí jen náhled' : ''}
          {!DEMO_MODE && <button onClick={() => { try { sessionStorage.removeItem('kmed-nahled'); } catch { /* */ } setPreview(false); }}>Ukončit</button>}
        </div>
      )}

      {/* ------------------------------------------------------------- HERO */}
      <div className="night">
        <Snow count={46} />
        <Botany plant="lipa" className="bt-hero-l" />
        <Botany plant="louka" className="bt-hero-r" />
        <header className="topbar wrap">
          <a href={SHOP} className="brand" target="_blank" rel="noreferrer" aria-label="Kubešova medová manufaktura – e-shop">
            <img src={F + 'logo.webp'} alt="Kubešova medová manufaktura" />
          </a>
          <nav aria-label="Ovládání">
            <button className="chip" onClick={() => music(!sound)} aria-pressed={sound} aria-label={sound ? 'Vypnout hudbu' : 'Zapnout hudbu'}>
              {sound ? <Volume2 size={17} /> : <VolumeX size={17} />}<span className="hide-sm">{sound ? 'Hudba hraje' : 'Hudba'}</span>
            </button>
            <button className="chip hide-xs" onClick={share} aria-label="Sdílet kalendář"><Share2 size={16} /></button>
            {user || DEMO_MODE ? (
              <button className="chip gold" onClick={() => setDrawer(true)}>
                <Gift size={16} /><span>Moje dárky</span>{openedCount > 0 && <b className="badge">{openedCount}</b>}
              </button>
            ) : (
              <button className="chip gold" onClick={() => setLogin({ open: true })}><LogIn size={16} /><span>Přihlásit</span></button>
            )}
          </nav>
        </header>

        <section className="hero wrap">
          <div className="hero-copy">
            <div className="eyebrow"><span className="line" /> Adventní kalendář 2026</div>
            <h1>Vánoce, které<br /><em>chutnají po medu.</em></h1>
            <p>24 dní, 24 malých radostí z naší rodinné včelí farmy. Recepty, slevy, kvízy i soutěž o medoviny – každý den o půlnoci se odemkne jedna buňka medové plástve.</p>
            <div className="hero-cta">
              <a href="#kalendar" className="btn primary big">{user ? 'Otevřít kalendář' : 'Vstoupit do kalendáře'} <ArrowRight size={18} /></a>
              {!user && <button className="btn ghost" onClick={() => setLogin({ open: true })}><LogIn size={17} /> Přihlásit se</button>}
            </div>
            <div className="hero-note"><Heart size={14} /> S láskou od Kubešů z Olomouce</div>
          </div>
          <div className="hero-art" aria-hidden="true">
            <div className="arch"><img src={F + 'uvod-krabice.webp'} alt="" /></div>
            <div className="round r1"><img src={F + 'uvod-vcelar.webp'} alt="" /></div>
            <div className="round r2"><img src={F + 'uvod-medovina.webp'} alt="" /></div>
            <Botany plant="borovice" className="hero-pine" />
            <Bee className="fly f1" />
            <Bee className="fly f2" />
          </div>
        </section>

        <section className="countdown wrap" aria-label="Odpočet do Štědrého dne">
          <div className="cd-label">Do Štědrého večera<br /><b>zbývá</b></div>
          <div className="cd-time">
            {countdown.map((v, i) => (
              <div key={i}><strong>{String(v).padStart(2, '0')}</strong><span>{[plural(v, 'den', 'dny', 'dní'), plural(v, 'hodina', 'hodiny', 'hodin'), plural(v, 'minuta', 'minuty', 'minut'), plural(v, 'sekunda', 'sekundy', 'sekund')][i]}</span></div>
            ))}
          </div>
          <div className="cd-note"><Sparkles size={18} /> To nejhezčí je někdy samotné těšení.</div>
        </section>
      </div>

      {/* --------------------------------------------------------- CALENDAR */}
      <main>
        <Botany plant="malina" className="bt-cal-l" />
        <Botany plant="akat" className="bt-cal-r" />
        <section id="kalendar" className="calendar wrap">
          <div className="cal-head">
            <div>
              <div className="eyebrow">Malé radosti, den za dnem</div>
              <h2>Medová plástev <em>plná překvapení</em></h2>
            </div>
            <p>Za každou buňkou se skrývá recept, tip na dárek, kvíz, dárek ke stažení nebo sleva do e-shopu. Vše, co otevřete, si pamatujeme u vašeho účtu.</p>
          </div>
          <div className="cal-bar">
            <div className="progress">
              <span>{user || DEMO_MODE ? <><b>{openedCount}</b> z 24 radostí objeveno</> : 'Přihlaste se a začněte sbírat radosti'}</span>
              <div className="track"><i style={{ width: `${(openedCount / 24) * 100}%` }} /></div>
            </div>
            <span className="status">{status}</span>
          </div>

          <Honeycomb max={max} opened={openedMap} opening={opening} onOpen={openDoor} />

          <div className="cal-foot">
            {user ? (
              <span>Přihlášeni jako <b>{user.email}</b> · <button className="link" onClick={() => setDrawer(true)}>Moje dárky</button></span>
            ) : (
              <button className="btn primary" onClick={() => setLogin({ open: true })}><LogIn size={17} /> Přihlásit se a začít</button>
            )}
          </div>
        </section>

        {/* ----------------------------------------------------- STORY */}
        <section className="story wrap">
          <Botany plant="javor" className="bt-story" />
          <div className="story-photos" aria-hidden="true">
            <img className="sp1" src={M + 'onas1.webp'} alt="" loading="lazy" />
            <img className="sp2" src={F + 'farma-plastev.webp'} alt="" loading="lazy" />
            <img className="sp3" src={F + 'farma-ule.webp'} alt="" loading="lazy" />
          </div>
          <div className="story-copy">
            <div className="eyebrow">Rodinná včelí farma od roku 2002</div>
            <h2>Od včel až <em>pod stromeček</em></h2>
            <p>O stovky včelstev se staráme v kopcích, lukách a lesích Nízkého Jeseníku a Litovelského Pomoraví. Med i medovinu zpracováváme kousek od domova v Olomouci–Neředíně – s velkým podílem ruční práce a bez přídavku cukru, barviv a éček.</p>
            <ul className="perks">
              <li><Leaf size={18} /> Čisté přírodní produkty</li>
              <li><Award size={18} /> Medovina roku 2019</li>
              <li><Truck size={18} /> Přímo od výrobce</li>
            </ul>
            <a className="text-link" href={SHOP + 'o-nas/'} target="_blank" rel="noreferrer">Přečíst náš příběh <ArrowUpRight size={16} /></a>
          </div>
        </section>

        {/* ------------------------------------------------------ GIFTS */}
        <section className="gifts">
          <div className="wrap">
            <div className="gifts-head">
              <div>
                <div className="eyebrow">Pod stromeček od srdce</div>
                <h2>Darujte něco <em>opravdu dobrého</em></h2>
              </div>
              <a className="text-link" href={SHOP} target="_blank" rel="noreferrer">Celý e-shop <ArrowUpRight size={16} /></a>
            </div>
            <div className="products">
              {[
                { img: M + 'louka.webp', tag: 'Pro sladká rána', name: 'Květový med Rozkvetlá louka', url: SHOP + 'med/', photo: true },
                { img: M + 'zimniset-foto.webp', tag: 'Dárkové sady · 18+', name: 'Zimní set medovin', url: SHOP + 'medovina/', photo: true },
                { img: M + 'dobroty.webp', tag: 'Malé radosti', name: 'Medové dobroty', url: SHOP + 'ostatni-vyrobky-z-medu:kubesuv-med-e-shop/', photo: true },
                { img: M + 'degust-krabice.webp', tag: 'Ochutnávka · 18+', name: 'Degustační set medovin', url: SHOP + 'degustacni-set-6-x-0-35-l/', photo: true },
              ].map((p) => (
                <a className={'product' + (p.photo ? ' photo' : '')} href={p.url} target="_blank" rel="noreferrer" key={p.name}>
                  <div className="product-img"><img src={p.img} alt={p.name} loading="lazy" /></div>
                  <span>{p.tag}</span>
                  <h3>{p.name} <ArrowUpRight size={16} /></h3>
                </a>
              ))}
            </div>
          </div>
        </section>

        <section className="closing">
          <Botany plant="rebricek" className="closing-l" />
          <Botany plant="lipa" className="closing-r" />
          <Bee className="closing-bee" />
          <h2>Ať mají ty nejhezčí chvíle <em>chuť medu.</em></h2>
          <p>Krásný advent přeje Kubešova medová manufaktura.</p>
        </section>
      </main>

      <footer className="footer">
        <div className="wrap">
          <img src={F + 'logo.webp'} alt="Kubešova medová manufaktura" />
          <div className="footer-links">
            <a href={SHOP} target="_blank" rel="noreferrer">E-shop ↗</a>
            <a href="https://www.instagram.com/kubesuvmed/" target="_blank" rel="noreferrer">Instagram ↗</a>
            <a href="https://www.facebook.com/Kubesuvmed/" target="_blank" rel="noreferrer">Facebook ↗</a>
          </div>
          <nav id="soukromi" className="legal-links" aria-label="Právní informace">
            <a href={LEGAL.privacy} target="_blank" rel="noreferrer">Ochrana osobních údajů a cookies ↗</a>
            <a href={LEGAL.terms} target="_blank" rel="noreferrer">Obchodní podmínky ↗</a>
            <a href={RULES_URL} target="_blank" rel="noreferrer">Pravidla soutěže</a>
          </nav>
          <small>© 2026 Kubešova medová manufaktura · Provozovatel: {OPERATOR.name}, IČ {OPERATOR.ico} · Okénka se otevírají o půlnoci (Europe/Prague) · Hudba: vlastní aranžmá koledy Rolničky</small>
        </div>
      </footer>

      {/* ---------------------------------------------------------- LAYERS */}
      {gate && (
        <div className="gate" role="dialog" aria-modal="true" aria-labelledby="gate-title">
          <Snow count={60} />
          <Botany plant="lipa" className="bt-gate-l" />
          <Botany plant="louka" className="bt-gate-r" />
          <div className="gate-card">
            <img className="gate-logo" src={F + 'logo.webp'} alt="Kubešova medová manufaktura" />
            <div className="gate-comb" aria-hidden="true">{Array.from({ length: 7 }, (_, i) => <i key={i} />)}<Bee className="gate-bee" /></div>
            <div className="eyebrow center">Malá radost. Každý den.</div>
            <h2 id="gate-title">Vítejte v našem<br /><em>medovém adventu</em></h2>
            <p>Na chvíli zpomalte. Vánoční kouzlo už na vás čeká.</p>
            <button className="btn primary big" onClick={() => enter(true)} autoFocus><Music size={18} /> Vstoupit s vánoční hudbou</button>
            <button className="btn link" onClick={() => enter(false)}>Vstoupit bez hudby</button>
          </div>
        </div>
      )}

      <DoorModal
        door={door}
        showConfirm={draft && preview && (!DEMO_MODE || NAHLED_BUILD)}
        today={today}
        entered={!!door && progress.entries.includes(door.day)}
        canPrev={!!door && door.day > 1}
        canNext={!!door && door.day < max}
        onPrev={() => door && openDoor(door.day - 1)}
        onNext={() => door && openDoor(door.day + 1)}
        onClose={closeModal}
        onShare={share}
        onCopy={copy}
        onWin={() => setBurst((b) => b + 1)}
        offerNewsletter={(!!user || DEMO_MODE) && !progress.newsletter && !progress.newsletterAsked}
        onNewsletterOffer={(v) => {
          setProgress((p) => { const n = { ...p, newsletter: p.newsletter || v, newsletterAsked: true }; if (!user) saveGuest(n); return n; });
          notify(v ? 'Děkujeme! Medové novinky vám budeme posílat e-mailem.' : 'Dobře, nebudeme otravovat.');
          if (user) backend.answerNewsletterOffer(user, v).catch(() => notify('Nastavení se nepodařilo uložit.'));
        }}
        onEnter={async (day, answer) => {
          if (!user && !DEMO_MODE) throw new Error('Nejste přihlášeni.');
          if (!CONTEST_DAYS.includes(day)) throw new Error('Soutěž v tomto okénku neprobíhá.');
          const until = ALL_DOORS[day - 1]?.contest?.until ?? 0;
          if (!preview && today > until) throw new Error('Soutěž už skončila.');
          const a = answer.trim();
          if (a.length < 3) throw new Error('Odpověď prosím napište alespoň třemi znaky.');
          if (user) await backend.submitEntry(user, day, a, preview);
          setProgress((p) => { const n = { ...p, entries: [...p.entries, day] }; if (!user) saveGuest(n); return n; });
          setBurst((b) => b + 1);
        }}
      />
      <EmailConfirmDialog
        open={confirmEmail}
        onClose={() => setConfirmEmail(false)}
        onDone={() => { setConfirmEmail(false); notify('Jste přihlášeni. Krásný advent!'); }}
      />
      <LoginDialog
        open={login.open}
        reason={login.reason}
        onClose={() => setLogin({ open: false })}
        onSignedIn={() => { setLogin((l) => ({ ...l, open: false })); notify('Jste přihlášeni. Krásný advent!'); }}
      />
      <GiftsDrawer
        open={drawer}
        today={today}
        user={user}
        newsletter={progress.newsletter}
        doors={openedDoors}
        onClose={() => setDrawer(false)}
        onPick={(d) => { setDrawer(false); void openDoor(d); }}
        onCopy={copy}
        onLogout={logout}
        onNewsletter={(v) => { if (!user) return; setProgress((p) => ({ ...p, newsletter: v, newsletterAsked: true })); backend.setNewsletter(user, v).catch(() => notify('Nastavení se nepodařilo uložit.')); }}
      />
      <Celebrate burst={burst} />
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}
