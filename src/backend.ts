/**
 * Přihlášení a ukládání postupu.
 *  - S Firebase: přihlášení přes Google nebo odkazem do e-mailu + Firestore (users/{uid}, entries/{uid}_{den}).
 *  - Bez Firebase (ukázkový režim): přihlášení e-mailem bez ověření, data v localStorage.
 */
import { FIREBASE, NEWSLETTER_CONSENT, firebaseEnabled } from './config';
import type { Progress, User } from './types';

const NEWSLETTER_KEY = 'kmed-newsletter-optin';
const EMAIL_KEY = 'kmed-email-for-signin';
const LOCAL_USER = 'kmed-local-user';
const localKey = (uid: string, preview: boolean) => `kmed-progress-${preview ? 'nahled' : 'live'}-${uid}`;

export interface Backend {
  mode: 'firebase' | 'local';
  /** spustí sledování přihlášení; vrací funkci pro odhlášení odběru */
  watch(cb: (u: User | null) => void): Promise<() => void>;
  signInGoogle(newsletter: boolean): Promise<void>;
  /** Firebase: pošle přihlašovací odkaz do e-mailu ('sent'); ukázkový režim: rovnou přihlásí ('signed-in') */
  signInEmail(email: string, newsletter: boolean): Promise<'sent' | 'signed-in'>;
  /**
   * Dokončí přihlášení, pokud byla stránka otevřena z odkazu v e-mailu.
   * 'need-email' = odkaz otevřený v jiném prohlížeči/zařízení – web se zeptá na e-mail vlastním oknem
   * a zavolá completeEmailLink(email).
   */
  completeEmailLink(email?: string): Promise<'none' | 'done' | 'need-email'>;
  signOut(): Promise<void>;
  load(u: User, preview: boolean): Promise<Progress>;
  markOpened(u: User, day: number, preview: boolean): Promise<void>;
  submitEntry(u: User, day: number, answer: string, preview: boolean): Promise<void>;
  setNewsletter(u: User, v: boolean): Promise<void>;
  /** odpověď na jednorázovou nabídku newsletteru po otevření okénka */
  answerNewsletterOffer(u: User, v: boolean): Promise<void>;
  /** jen pro správce (ADMIN_EMAILS + firestore.rules): všechny kontakty a soutěžní odpovědi */
  exportData(): Promise<ExportData>;
}

export interface ContactRow { email: string; name: string; newsletter: boolean; consentStatus: string; newsletterAt: string; newsletterConsent: string; revokedAt: string; createdAt: string; lastSeenAt: string; opened: number }
export interface EntryRow { day: number; email: string; name: string; answer: string; createdAt: string }
export interface ExportData { contacts: ContactRow[]; entries: EntryRow[] }

/* ------------------------------------------------------------------ local */
function localBackend(): Backend {
  let listener: ((u: User | null) => void) | null = null;
  const read = (): User | null => { try { return JSON.parse(localStorage.getItem(LOCAL_USER) || 'null'); } catch { return null; } };
  const getP = (u: User, p: boolean): Progress => {
    try { return { opened: {}, entries: [], newsletter: false, ...JSON.parse(localStorage.getItem(localKey(u.uid, p)) || '{}') }; }
    catch { return { opened: {}, entries: [], newsletter: false }; }
  };
  const setP = (u: User, p: boolean, v: Progress) => { try { localStorage.setItem(localKey(u.uid, p), JSON.stringify(v)); } catch { /* */ } };
  return {
    mode: 'local',
    async watch(cb) { listener = cb; cb(read()); return () => { listener = null; }; },
    async signInGoogle() { throw new Error('Přihlášení přes Google zatím není nastavené.'); },
    async signInEmail(email, newsletter) {
      const u: User = { uid: 'local:' + email.toLowerCase(), email: email.toLowerCase(), name: null };
      try { localStorage.setItem(LOCAL_USER, JSON.stringify(u)); } catch { /* */ }
      const p = getP(u, false); p.newsletter = p.newsletter || newsletter; setP(u, false, p);
      listener?.(u);
      return 'signed-in';
    },
    async completeEmailLink() { return 'none' as const; },
    async signOut() { try { localStorage.removeItem(LOCAL_USER); } catch { /* */ } listener?.(null); },
    async load(u, preview) { return getP(u, preview); },
    async markOpened(u, day, preview) { const p = getP(u, preview); p.opened[day] ||= new Date().toISOString(); setP(u, preview, p); },
    async submitEntry(u, day, _answer, preview) {
      const p = getP(u, preview);
      if (p.entries.includes(day)) throw new Error('V tomto okénku už vaši odpověď máme. Držíme palce!');
      p.entries.push(day); setP(u, preview, p);
    },
    async setNewsletter(u, v) { const p = getP(u, false); p.newsletter = v; setP(u, false, p); },
    async answerNewsletterOffer(u, v) { const p = getP(u, false); p.newsletter = p.newsletter || v; p.newsletterAsked = true; setP(u, false, p); },
    async exportData() { throw new Error('Export funguje až s nastaveným Firebase.'); },
  };
}

/* --------------------------------------------------------------- firebase */
function firebaseBackend(): Backend {
  const sdk = (async () => {
    const [{ initializeApp, getApps }, auth, fs] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore/lite')]);
    const app = getApps()[0] || initializeApp(FIREBASE);
    const a = auth.getAuth(app);
    a.languageCode = 'cs';
    const db = fs.getFirestore(app);
    return { a, auth, db, fs };
  })();

  const toUser = (u: { uid: string; email: string | null; displayName: string | null }): User => ({ uid: u.uid, email: (u.email || '').toLowerCase(), name: u.displayName });
  const userField = (preview: boolean) => (preview ? 'openedPreview' : 'opened');
  const entriesField = (preview: boolean) => (preview ? 'entriesPreview' : 'entries');

  /** pole, která se uloží při udělení / odvolání souhlasu s newsletterem */
  async function consentFields(v: boolean) {
    const { fs } = await sdk;
    return v
      ? { newsletter: true, newsletterAt: fs.serverTimestamp(), newsletterConsent: `${NEWSLETTER_CONSENT.version}: ${NEWSLETTER_CONSENT.text}` }
      : { newsletter: false, newsletterRevokedAt: fs.serverTimestamp() };
  }

  async function ensureProfile(u: User, newsletter: boolean) {
    const { db, fs } = await sdk;
    const ref = fs.doc(db, 'users', u.uid);
    const snap = await fs.getDoc(ref);
    const now = fs.serverTimestamp();
    const consent = newsletter ? { ...(await consentFields(true)), newsletterAsked: true } : {};
    if (!snap.exists()) await fs.setDoc(ref, { email: u.email, name: u.name, newsletter: false, createdAt: now, lastSeenAt: now, opened: {}, entries: [], ...consent });
    else await fs.updateDoc(ref, { email: u.email, name: u.name, lastSeenAt: now, ...consent });
  }
  /** odkaz z e-mailu čekající na zadání adresy (otevřený v jiném prohlížeči) */
  let pendingLink: string | null = null;
  const pendingNewsletter = () => { try { return localStorage.getItem(NEWSLETTER_KEY) === '1'; } catch { return false; } };

  return {
    mode: 'firebase',
    async watch(cb) {
      const { a, auth } = await sdk;
      // dokončení případného Google redirectu (když prohlížeč blokuje popup)
      auth.getRedirectResult(a).then((r) => r?.user && ensureProfile(toUser(r.user), pendingNewsletter())).catch(() => {});
      return auth.onAuthStateChanged(a, (u) => cb(u ? toUser(u) : null));
    },
    async signInGoogle(newsletter) {
      const { a, auth } = await sdk;
      const provider = new auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      try {
        const res = await auth.signInWithPopup(a, provider);
        await ensureProfile(toUser(res.user), newsletter);
      } catch (e) {
        const code = (e as { code?: string }).code || '';
        if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
          try { localStorage.setItem(NEWSLETTER_KEY, newsletter ? '1' : '0'); } catch { /* */ }
          await auth.signInWithRedirect(a, provider);
          return;
        }
        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') throw new Error('Přihlášení bylo zrušeno.');
        throw new Error(humanError(code));
      }
    },
    async signInEmail(email, newsletter) {
      const { a, auth } = await sdk;
      // po kliknutí na odkaz se uživatel vrátí na úvod kalendáře (doména musí být v Authorized domains).
      // Kratší odkaz: ve Firebase → Authentication → Templates → „Customize action URL“ nastavte https://advent.kubesuvmed.cz/
      // – odkaz pak vede rovnou na web a ten si přihlášení dokončí sám (completeEmailLink).
      const url = location.origin + import.meta.env.BASE_URL;
      try { await auth.sendSignInLinkToEmail(a, email, { url, handleCodeInApp: true }); }
      catch (e) { throw new Error(humanError((e as { code?: string }).code || '')); }
      try { localStorage.setItem(EMAIL_KEY, email); localStorage.setItem(NEWSLETTER_KEY, newsletter ? '1' : '0'); } catch { /* */ }
      return 'sent';
    },
    async completeEmailLink(typedEmail) {
      const { a, auth } = await sdk;
      if (!pendingLink) {
        const href = location.href;
        if (!auth.isSignInWithEmailLink(a, href)) return 'none';
        pendingLink = href;
        const clean = new URL(href);
        ['apiKey', 'oobCode', 'mode', 'lang', 'continueUrl', 'prihlaseni', 'tenantId'].forEach((k) => clean.searchParams.delete(k));
        history.replaceState(null, '', clean);
      }
      let email = typedEmail?.trim() || null;
      if (!email) { try { email = localStorage.getItem(EMAIL_KEY); } catch { /* */ } }
      if (!email) return 'need-email';
      try {
        const res = await auth.signInWithEmailLink(a, email, pendingLink);
        pendingLink = null;
        await ensureProfile(toUser(res.user), pendingNewsletter());
        try { localStorage.removeItem(EMAIL_KEY); } catch { /* */ }
        return 'done';
      } catch (e) {
        const code = (e as { code?: string }).code || '';
        if (code === 'auth/invalid-email') throw new Error('Tenhle e-mail nesouhlasí s adresou, na kterou přišel odkaz. Zkuste to prosím znovu.');
        pendingLink = null;
        throw new Error(humanError(code));
      }
    },
    async signOut() { const { a, auth } = await sdk; await auth.signOut(a); },
    async load(u, preview) {
      const { db, fs } = await sdk;
      const snap = await fs.getDoc(fs.doc(db, 'users', u.uid));
      if (!snap.exists()) { await ensureProfile(u, false); return { opened: {}, entries: [], newsletter: false }; }
      const d = snap.data();
      const raw = (d[userField(preview)] || {}) as Record<string, { toDate?: () => Date } | string>;
      const opened: Record<number, string> = {};
      for (const [k, v] of Object.entries(raw)) opened[Number(k)] = typeof v === 'string' ? v : v?.toDate?.().toISOString() || '';
      return { opened, entries: (d[entriesField(preview)] || []) as number[], newsletter: !!d.newsletter, newsletterAsked: !!d.newsletterAsked };
    },
    async markOpened(u, day, preview) {
      const { db, fs } = await sdk;
      await fs.setDoc(fs.doc(db, 'users', u.uid), { [userField(preview)]: { [day]: new Date().toISOString() } }, { merge: true });
    },
    async submitEntry(u, day, answer, preview) {
      const { db, fs } = await sdk;
      const id = `${u.uid}_${preview ? 'nahled_' : ''}${day}`;
      const ref = fs.doc(db, 'entries', id);
      try {
        await fs.setDoc(ref, { uid: u.uid, email: u.email, name: u.name, day, answer, preview, createdAt: fs.serverTimestamp() });
      } catch (e) {
        if ((e as { code?: string }).code === 'permission-denied') throw new Error('V tomto okénku už vaši odpověď máme. Držíme palce!');
        throw new Error('Odpověď se nepodařilo uložit. Zkuste to prosím znovu.');
      }
      await fs.setDoc(fs.doc(db, 'users', u.uid), { [entriesField(preview)]: fs.arrayUnion(day) }, { merge: true });
    },
    async setNewsletter(u, v) {
      const { db, fs } = await sdk;
      await fs.setDoc(fs.doc(db, 'users', u.uid), { ...(await consentFields(v)), newsletterAsked: true }, { merge: true });
    },
    async answerNewsletterOffer(u, v) {
      const { db, fs } = await sdk;
      await fs.setDoc(fs.doc(db, 'users', u.uid), { ...(v ? await consentFields(true) : {}), newsletterAsked: true }, { merge: true });
    },
    async exportData() {
      const { db, fs } = await sdk;
      const iso = (v: unknown) => (v && typeof (v as { toDate?: () => Date }).toDate === 'function' ? (v as { toDate: () => Date }).toDate().toISOString() : typeof v === 'string' ? v : '');
      let users, entries;
      try { [users, entries] = await Promise.all([fs.getDocs(fs.collection(db, 'users')), fs.getDocs(fs.collection(db, 'entries'))]); }
      catch (e) {
        if ((e as { code?: string }).code === 'permission-denied') throw new Error('Tento účet nemá přístup ke kontaktům. Přidejte ho do ADMIN_EMAILS v config.ts i ve firestore.rules.');
        throw new Error('Data se nepodařilo načíst.');
      }
      const contacts: ContactRow[] = users.docs.map((d) => {
        const x = d.data();
        const consentStatus = x.newsletter ? 'souhlas' : x.newsletterRevokedAt ? 'odvolal' : x.newsletterAsked ? 'odmítl' : 'neodpověděl';
        return { email: x.email || '', name: x.name || '', newsletter: !!x.newsletter, consentStatus, newsletterAt: x.newsletter ? iso(x.newsletterAt) : '', newsletterConsent: x.newsletter ? x.newsletterConsent || '' : '', revokedAt: !x.newsletter ? iso(x.newsletterRevokedAt) : '', createdAt: iso(x.createdAt), lastSeenAt: iso(x.lastSeenAt), opened: Object.keys(x.opened || {}).length };
      }).sort((p, q) => p.createdAt.localeCompare(q.createdAt));
      const rows: EntryRow[] = entries.docs.map((d) => d.data()).filter((x) => !x.preview)
        .map((x) => ({ day: x.day, email: x.email || '', name: x.name || '', answer: x.answer || '', createdAt: iso(x.createdAt) }))
        .sort((p, q) => p.day - q.day || p.createdAt.localeCompare(q.createdAt));
      return { contacts, entries: rows };
    },
  };
}

function humanError(code: string) {
  switch (code) {
    case 'auth/invalid-email': return 'Tahle e-mailová adresa nevypadá správně.';
    case 'auth/missing-email': return 'Zadejte prosím e-mail.';
    case 'auth/invalid-action-code':
    case 'auth/expired-action-code': return 'Odkaz pro přihlášení už vypršel nebo byl použit. Pošlete si prosím nový.';
    case 'auth/unauthorized-continue-uri': return 'Tato doména zatím není ve Firebase povolená (Authentication → Settings → Authorized domains).';
    case 'auth/operation-not-allowed': return 'Přihlášení e-mailem zatím není ve Firebase zapnuté.';
    case 'auth/network-request-failed': return 'Nepodařilo se připojit. Zkontrolujte připojení k internetu.';
    case 'auth/too-many-requests':
    case 'auth/quota-exceeded': return 'Příliš mnoho pokusů. Zkuste to prosím za chvíli.';
    case 'auth/unauthorized-domain': return 'Tato doména zatím není ve Firebase povolená (Authentication → Settings → Authorized domains).';
    case 'auth/operation-not-allowed': return 'Tento způsob přihlášení není ve Firebase zapnutý.';
    default: return 'Přihlášení se nepodařilo. Zkuste to prosím znovu.';
  }
}

export const backend: Backend = firebaseEnabled() ? firebaseBackend() : localBackend();
