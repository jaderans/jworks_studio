import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider, browserLocalPersistence, browserPopupRedirectResolver, connectAuthEmulator, createUserWithEmailAndPassword, inMemoryPersistence, indexedDBLocalPersistence,
  initializeAuth, onAuthStateChanged, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, signInWithRedirect, signOut, updatePassword,
  type Auth, type User,
} from 'firebase/auth';
import {
  Timestamp, collection, connectFirestoreEmulator, deleteField, doc, getDoc, getDocs, initializeFirestore, memoryLocalCache, onSnapshot, query,
  serverTimestamp, setDoc, where, writeBatch, type DocumentSnapshot, type Firestore, type FirestoreError, type QuerySnapshot, type SnapshotMetadata, type Unsubscribe,
} from 'firebase/firestore';
import { liveQuery, type Subscription } from 'dexie';
import { alive, db, MANAGER_TABLES, SYNCED_TABLES, syncedTable, type SyncedTableName } from '../db/db';
import { getLocal, setLocal } from '../db/local';
import { currentDevice, isSeeded } from '../db/write';
import { isNewer } from '../services/backup';
import { getSyncStatus, setSyncStatus, type CloudAccess, type TempAccess } from './useSync';
import { engagementWindow } from '../domain/agreements';
import { agreementSigned } from '../services/agreements';
import type { CloudConfig } from './config';
import type { AppRole, Member, Syncable } from '../db/types';

/**
 * Cloud sync with the team's Firebase project.
 * The on-device database stays the source of truth. Changes made here are
 * uploaded when there's a connection (they wait on the device otherwise);
 * changes from other devices stream in live and the newer copy of each
 * record wins. Assistant chats and the Claude API key never leave the device.
 */

const CONTENT: readonly SyncedTableName[] = ['ideas', 'snippets', 'posts', 'comments', 'trends', 'hooks', 'reports', 'metrics'];
/** Tables a designer receives only their own rows of, through their own listeners. */
const OWN_ROWS: readonly SyncedTableName[] = ['earnings', 'payouts', 'payoutAccounts'];
const READ: Record<AppRole, readonly SyncedTableName[]> = {
  owner: SYNCED_TABLES.filter((t) => t !== 'settings'),
  manager: SYNCED_TABLES.filter((t) => t !== 'settings'),
  designer: ['members', 'clients', 'campaigns', 'funnels', 'jobs', 'jobProgress', ...CONTENT],
};
const WRITE: Record<AppRole, readonly SyncedTableName[]> = {
  owner: SYNCED_TABLES,
  manager: SYNCED_TABLES.filter((t) => t !== 'settings' && t !== 'members'),
  designer: [...CONTENT, 'jobProgress', 'payoutAccounts', 'audit'],
};
/** A temporary designer changes only their project's progress and their own posts, payout details and activity. */
const TEMP_WRITE: readonly SyncedTableName[] = ['posts', 'jobProgress', 'payoutAccounts', 'audit'];
const SETTINGS_READ: Record<AppRole, readonly string[]> = {
  owner: [],
  manager: ['business', 'voice', 'cadence', 'checklist', 'rates', 'ai', 'contract', 'money', 'bir', 'payMethods', 'email', 'rateCard', 'printRates', 'printShop'],
  designer: ['business', 'voice', 'cadence', 'checklist', 'ai'],
};

let cfg: CloudConfig | null = null;
let fbApp: FirebaseApp | null = null;
let auth: Auth | null = null;
let fs: Firestore | null = null;
let authUnsub: Unsubscribe | null = null;
let listeners: Unsubscribe[] = [];
let pendingSub: Subscription | null = null;
let access: CloudAccess | null = null;
let pushing = false;
let again = false;
let timer: number | null = null;
let interval: number | null = null;
let lastPull: Record<string, number> = {};
let started = false;
/**
 * Uploads wait until this device has the team's latest copy (every listener's
 * first answer from the server is in), so a device that was away, or new to
 * the team, never sends old or starter records over the team's work.
 */
let pushReady = false;

const onlineHandler = () => schedulePush(500);

/**
 * A sync step that hasn't finished in this long counts as stuck. Firebase keeps
 * retrying a write it can't send without ever failing it, so without a limit the
 * sync would sit on "busy" for good with no reason given.
 */
export const STUCK_MS = 60_000;

export class StuckError extends Error {}

/** The step, or a StuckError saying which step got stuck. The step itself may still finish later. */
export function withTimeout<T>(p: Promise<T>, what: string, ms = STUCK_MS): Promise<T> {
  let timer = 0;
  const late = new Promise<never>((_, reject) => {
    timer = window.setTimeout(
      () =>
        reject(
          new StuckError(
            `${what} has taken over a minute. Your work is safe on this device and sync tries again by itself. If it keeps happening, close the other JoshWorks Studio tabs and windows, then reload.`,
          ),
        ),
      ms,
    );
  });
  return Promise.race([p, late]).finally(() => window.clearTimeout(timer));
}

/** The owner's studio is under another team name in this Firebase project: the device moves there. */
class MovedStudio extends Error {
  constructor(readonly ws: string) {
    super(`Your studio is under the team name “${ws}”. Switching this device to it…`);
  }
}

/** Bumped for every sign-in change, so a connection that finishes late never sets up an old sign-in. */
let userSeq = 0;
let retryTimer = 0;

async function ensureFirebase(c: CloudConfig) {
  if (fbApp && cfg && JSON.stringify(cfg) === JSON.stringify(c)) return;
  await teardown(false);
  cfg = c;
  const { emulator, ...options } = c.firebase;
  fbApp = initializeApp(options, `jwcamp-${c.firebase.projectId}`);
  auth = initializeAuth(fbApp, { persistence: [indexedDBLocalPersistence, browserLocalPersistence], popupRedirectResolver: browserPopupRedirectResolver });
  fs = initializeFirestore(fbApp, { localCache: memoryLocalCache(), ignoreUndefinedProperties: true });
  if (emulator) {
    connectAuthEmulator(auth, `http://${emulator.host}:${emulator.authPort}`, { disableWarnings: true });
    connectFirestoreEmulator(fs, emulator.host, emulator.firestorePort);
  }
}

async function teardown(signOutUser: boolean) {
  stopListeners();
  authUnsub?.();
  authUnsub = null;
  pendingSub?.unsubscribe();
  pendingSub = null;
  if (interval) window.clearInterval(interval);
  interval = null;
  window.removeEventListener('online', onlineHandler);
  userSeq++;
  window.clearTimeout(retryTimer);
  if (signOutUser && auth) await signOut(auth).catch(() => undefined);
  if (fbApp) await deleteApp(fbApp).catch(() => undefined);
  fbApp = null;
  auth = null;
  fs = null;
  access = null;
  started = false;
}

/** Bumped whenever listeners stop, so a late async listener isn't kept for a signed-out user. */
let listenerGen = 0;

function stopListeners() {
  listenerGen++;
  gateGen++;
  pushReady = false;
  listeners.forEach((u) => u());
  listeners = [];
}

/** The live connection for features outside the synced tables (client links). Null when cloud sync isn't signed in. */
export function cloudContext(): { fs: Firestore; cfg: CloudConfig; role: AppRole; uid: string } | null {
  const uid = auth?.currentUser?.uid;
  if (!fs || !cfg || !access || !uid) return null;
  return { fs, cfg, role: access.role, uid };
}

export async function getCloudConfig(): Promise<CloudConfig | null> {
  return getLocal<CloudConfig | null>('cloudConfig', null);
}

export async function startCloudSync(): Promise<void> {
  const c = await getCloudConfig();
  if (!c) {
    setSyncStatus({ enabled: false, state: 'idle', message: 'Cloud sync is not set up.', access: null, userEmail: null, ws: null });
    return;
  }
  if (started && cfg && JSON.stringify(cfg) === JSON.stringify(c)) return;
  await ensureFirebase(c);
  started = true;
  lastPull = await getLocal<Record<string, number>>('lastPull', {});
  // Firebase answers "signed in or not" in a moment: until then it's connecting, not signed out.
  setSyncStatus({ enabled: true, state: 'syncing', message: 'Connecting to the team…', ws: c.ws });
  authUnsub = onAuthStateChanged(auth!, (u) => void onUser(u));
  const seq = userSeq;
  window.setTimeout(() => {
    if (seq === userSeq && started)
      setSyncStatus({
        state: 'error',
        message: 'Firebase hasn’t said for over a minute whether you’re signed in. Your work is safe on this device. Reload the page; if it keeps happening, close the other JoshWorks Studio tabs and windows.',
      });
  }, STUCK_MS);
  window.addEventListener('online', onlineHandler);
}

/** Save the team's Firebase details on this device and start syncing. */
export async function connectCloud(c: CloudConfig): Promise<void> {
  await setLocal('cloudConfig', c);
  await setLocal('lastPull', {});
  await startCloudSync();
}

/**
 * Start this device over from the team's copy: everything on it that syncs is
 * cleared and downloaded again, as on a new phone. For a device that was set
 * up on its own, or shows old prices or missing work. Changes it hasn't
 * uploaded are lost, so the screen downloads a backup of it first. The
 * sign-in stays.
 */
export async function startOverFromTeam(): Promise<void> {
  const c = await getCloudConfig();
  if (!c) throw new Error('Connect this device to the team first.');
  await teardown(false);
  for (const t of SYNCED_TABLES) await syncedTable(t).clear();
  lastPull = {};
  await setLocal('lastPull', {});
  await setLocal(`joined:${c.firebase.projectId}/${c.ws}`, false);
  await startCloudSync();
}

/** Stop syncing on this device. Its data stays here. */
export async function disconnectCloud(): Promise<void> {
  await teardown(true);
  cfg = null;
  await setLocal('cloudConfig', null);
  await setLocal('lastPull', {});
  setSyncStatus({ enabled: false, state: 'idle', message: 'Cloud sync is not set up.', access: null, userEmail: null, ws: null });
}

const need = () => {
  if (!auth || !fs || !cfg) throw new Error('Cloud sync is not connected on this device.');
  return { auth, fs, cfg };
};

/** The owner's own account, made once when setting up the studio's cloud. No email confirmation. */
export async function signUpCloud(email: string, password: string): Promise<void> {
  const { auth, cfg } = need();
  // A brand-new login has no studio anywhere yet: this device may start the team's cloud.
  await setLocal('createWs', cfg.ws);
  await createUserWithEmailAndPassword(auth, email.trim(), password);
}

/** Start the studio's cloud under this team name from this device (Settings → Cloud sync, when there's none yet). */
export async function startWorkspaceHere(): Promise<void> {
  const { cfg } = need();
  await setLocal('createWs', cfg.ws);
  setSyncStatus({ missingWs: null });
  await syncNow();
}

/** The team name the owner's studio uses in this Firebase project, as their own devices last recorded it. */
async function studioOf(uid: string): Promise<string | null> {
  const { fs } = need();
  const snap = await getDoc(doc(fs, 'owners', uid)).catch(() => null);
  const ws = snap?.exists() ? (snap.data().studio as { ws?: unknown } | undefined)?.ws : null;
  return typeof ws === 'string' && ws ? ws : null;
}

/** Remember where this owner's studio is, so their next device finds it whatever team name it was given. */
async function recordStudio(uid: string): Promise<void> {
  const { fs, cfg } = need();
  const business = (await db.settings.get('business'))?.value as { name?: string } | undefined;
  await setDoc(doc(fs, 'owners', uid), { studio: { ws: cfg.ws, name: business?.name ?? '', at: Date.now() } }, { merge: true }).catch(() => undefined);
}

/**
 * The login an email signs in with. Nobody can change another person's password
 * from the app, so a renewed login is a fresh account on a tagged copy of the
 * email ("kaye+jw4k7p@example.com"). camp/{ws}/signin/{email} points to it and is
 * readable before signing in; the password still decides who gets in.
 */
async function loginEmailFor(email: string): Promise<string> {
  const { fs, cfg } = need();
  const e = email.trim().toLowerCase();
  const snap = await getDoc(doc(fs, 'camp', cfg.ws, 'signin', e)).catch(() => null);
  const login = snap?.exists() ? snap.data().login : null;
  return typeof login === 'string' && login ? login : e;
}

/** "kaye+jw4k7p@example.com" → "kaye@example.com": the person's own email behind a renewed login. */
export const untagged = (login: string) => login.toLowerCase().replace(/\+jw[a-z0-9]{5}@/, '@');

export async function signInCloud(email: string, password: string): Promise<void> {
  const { auth } = need();
  await signInWithEmailAndPassword(auth, await loginEmailFor(email), password);
}

/**
 * Firebase emails a link to choose a new password, for the login this email
 * signs in with. With JoshWorks POS in the same Firebase project it's one
 * login for both apps, so the new password works in both.
 */
export async function sendResetEmail(email: string): Promise<void> {
  const { auth } = need();
  if (!email.trim()) throw new Error('Type your email first.');
  await sendPasswordResetEmail(auth, await loginEmailFor(email));
}

/** Sign in with Google. Google has already checked the email, so no confirmation email is needed. */
export async function signInWithGoogle(loginHint?: string): Promise<void> {
  const { auth } = need();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters(loginHint ? { prompt: 'select_account', login_hint: loginHint } : { prompt: 'select_account' });
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    // Some phones (and installed apps) can't open the Google window: go to Google and come back instead.
    const code = (e as { code?: string })?.code ?? '';
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') await signInWithRedirect(auth, provider);
    else throw e;
  }
}

export async function signOutCloud(): Promise<void> {
  const { auth } = need();
  await signOut(auth);
}

export function friendlyError(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  const map: Record<string, string> = {
    'auth/invalid-credential': 'That email and password don’t match. If you also use JoshWorks POS, it’s the same password as there. Forgot it? Tap “Email me a reset link”.',
    'auth/wrong-password': 'That password is not right. If you also use JoshWorks POS, it’s the same password as there.',
    'auth/missing-email': 'Type your email first.',
    'auth/user-not-found': 'No login with that email yet. Ask the owner to add you in Team.',
    'auth/requires-recent-login': 'For your safety, sign out and sign in again, then choose your password.',
    'auth/email-already-in-use': 'That email already has an account. Sign in instead.',
    'auth/weak-password': 'Use a password of at least 6 characters.',
    'auth/invalid-email': 'That email address doesn’t look right.',
    'auth/network-request-failed': 'No connection. Try again when you’re online.',
    'auth/too-many-requests': 'Too many tries. Wait a few minutes, then try again.',
    'auth/popup-blocked': 'The browser blocked the Google window. Allow pop-ups for this site, or sign in with email.',
    'auth/popup-closed-by-user': 'The Google window was closed before signing in.',
    'auth/cancelled-popup-request': 'The Google window was closed before signing in.',
    'auth/unauthorized-domain': 'This site isn’t allowed to sign in yet. In Firebase, add it under Authentication → Settings → Authorized domains.',
    'auth/operation-not-allowed': 'That sign-in method is off. Turn it on in Firebase → Authentication → Sign-in method.',
    'auth/account-exists-with-different-credential': 'This email already has an account. Sign in with its password first, then use Google next time.',
    'permission-denied': 'This account isn’t allowed to do that. Check its role in Team.',
    unavailable: 'Can’t reach the cloud right now. Your changes keep saving on this device.',
  };
  return map[code] ?? (e instanceof Error ? e.message : 'Something went wrong with cloud sync.');
}

const isDenied = (e: unknown) => (e as { code?: string })?.code === 'permission-denied';

/** Is this login's email confirmed? Checks again with Firebase (they may have just opened the link). */
async function confirmed(user: User): Promise<boolean> {
  if (user.emailVerified) return true;
  await user.reload().catch(() => undefined);
  if (!user.emailVerified) return false;
  // The cloud reads the confirmation from a fresh token.
  await user.getIdToken(true).catch(() => undefined);
  return true;
}

let confirmSentTo = '';
/** Send the confirmation email, once per login per session (Firebase limits how often). */
async function askToConfirm(user: User): Promise<void> {
  if (confirmSentTo === user.uid) return;
  confirmSentTo = user.uid;
  await sendEmailVerification(user).catch(() => undefined);
}

/** The owner member on this device (the account that sets up the workspace). */
async function localOwnerId(): Promise<string | null> {
  const current = await getLocal<string | null>('currentMemberId', null);
  const owners = alive(await db.members.where('appRole').equals('owner').toArray());
  return owners.find((m) => m.id === current)?.id ?? owners[0]?.id ?? null;
}

/** This login made the studio's workspace (its owner, on every device). */
async function createdStudio(user: User): Promise<boolean> {
  const { fs, cfg } = need();
  const ws = await getDoc(doc(fs, 'camp', cfg.ws)).catch(() => null);
  return !!ws?.exists() && ws.data().ownerUid === user.uid;
}

async function resolveAccess(user: User): Promise<CloudAccess | null> {
  const { fs, cfg } = need();
  const email = (user.email ?? '').toLowerCase();
  const accRef = doc(fs, 'camp', cfg.ws, 'access', email);
  const acc = await getDoc(accRef).catch((e) => (isDenied(e) ? null : Promise.reject(e)));
  if (acc?.exists()) {
    const d = acc.data();
    // The owner made this email's login in the app: only that login gets in.
    if (d.uid && d.uid !== user.uid)
      throw new Error(
        `${email} has a Studio login the owner made, with its own temporary password. Use that one, or ask the owner to tap “Fix sign-in” → “Use the same login as JoshWorks POS” for you.`,
      );
    // Access on the login they already have (their JoshWorks POS one): the cloud needs their email confirmed once.
    // Not the studio's creator: the rules let them in as the owner on any device, confirmed or not.
    if (!d.uid && !(await confirmed(user)) && !(await createdStudio(user))) {
      await askToConfirm(user);
      throw new Error(`Confirm your email first: open the link we sent to ${email} (check Spam too), then tap Sync now. It’s once, and counts for JoshWorks POS too.`);
    }
    const temp = readTemp(d);
    return {
      role: d.role as AppRole,
      memberId: (d.memberId as string) ?? null,
      active: d.active !== false,
      mustChangePassword: d.mustChangePassword === true,
      email: typeof d.email === 'string' ? d.email : untagged(email),
      ...(temp ? { temp } : {}),
    };
  }
  const wsRef = doc(fs, 'camp', cfg.ws);
  const ws = await getDoc(wsRef).catch((e) => (isDenied(e) ? null : Promise.reject(e)));
  const ownerId = await localOwnerId();
  const setupDone = await getLocal<boolean>('setupDone', false);
  if (ws && !ws.exists()) {
    // No studio under this team name. The owner's studio may be under another one in this project
    // (their own devices record where): go there, never start a second, empty studio.
    const known = await studioOf(user.uid);
    if (known && known !== cfg.ws) throw new MovedStudio(known);
    // Start the team's cloud only when this device was told to (a new owner account, or "Start it here").
    if ((await getLocal<string>('createWs', '')) !== cfg.ws) {
      setSyncStatus({ missingWs: cfg.ws });
      throw new Error(
        `There’s no studio called “${cfg.ws}” in this Firebase project. If your studio already syncs from another device, use its team name (on that device: Settings → Cloud sync) or the team’s sign-in link. If this is the studio’s very first device, choose “Start the studio’s cloud here”.`,
      );
    }
  }
  // A refused read means the workspace exists and this login has no access (a renewed or paused one), not a new studio.
  if (ws && !ws.exists() && setupDone && ownerId) {
    // First connection from the owner's device: create the team's workspace.
    const business = (await db.settings.get('business'))?.value as { name?: string } | undefined;
    await setDoc(wsRef, { name: business?.name ?? 'JoshWorks', ownerUid: user.uid, ownerEmail: email, createdAt: Date.now() });
    await setDoc(accRef, { role: 'owner', memberId: ownerId, active: true, email, updatedAt: Date.now() });
    const me = await db.members.get(ownerId);
    if (me && me.email !== email) await db.members.put({ ...me, email, updatedAt: Date.now(), _sync: 1 });
    // A new workspace (a first cloud, or Studio moved to another Firebase project): everything goes up,
    // not just what changed since, so the team's other devices get it all.
    await uploadEverything();
    return { role: 'owner', memberId: ownerId, active: true };
  }
  if (ws?.exists() && ws.data().ownerUid === user.uid) {
    await setDoc(accRef, { role: 'owner', memberId: ownerId, active: true, email, updatedAt: Date.now() });
    return { role: 'owner', memberId: ownerId, active: true };
  }
  return null;
}

/** The dated, project-only part of an access entry (a temporary designer). */
function readTemp(d: Record<string, unknown>): TempAccess | undefined {
  if (d.temp !== true) return undefined;
  const ms = (v: unknown) => (v instanceof Timestamp ? v.toMillis() : typeof v === 'number' ? v : 0);
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  return { project: String(d.project ?? ''), from: ms(d.from), until: ms(d.until), jobs: ids(d.jobs), clients: ids(d.clients), signed: d.signed === true, finished: d.finished === true };
}

/**
 * A temporary designer outside their dates (or still to sign): say why, and
 * once it has ended, clear the studio's records from this device.
 */
async function tempLocked(a: CloudAccess, user: User, seq: number): Promise<boolean> {
  const t = a.temp;
  if (!t) return false;
  const now = Date.now();
  // Paused by the owner (signed, inside the dates) reads as any paused login does.
  const state = now >= t.until || t.finished ? 'ended' : !t.signed ? 'unsigned' : now < t.from ? 'upcoming' : !a.active ? 'paused' : null;
  if (!state) {
    setSyncStatus({ tempLock: null });
    await setLocal('tempEnded', null);
    return false;
  }
  if (state === 'ended') {
    await clearStudioRecords(a.memberId);
    // Kept, so the app stays closed on this device even offline.
    await setLocal('tempEnded', { state, project: t.project, from: t.from, until: t.until });
  }
  if (seq !== userSeq) return true;
  const day = (ms: number) => new Date(ms).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' });
  setSyncStatus({
    state: 'error',
    tempLock: { state, project: t.project, from: t.from, until: t.until },
    access: null,
    userEmail: a.email ?? user.email,
    message:
      state === 'ended'
        ? `Your access for ${t.project || 'the project'} ended on ${day(t.until - 1)}. Thank you for working with JoshWorks!`
        : state === 'upcoming'
          ? `Your access for ${t.project || 'the project'} opens on ${day(t.from)}.`
          : state === 'paused'
            ? `JoshWorks paused your access for ${t.project || 'the project'}. Message the studio if you need it back.`
          : `Sign the agreement JoshWorks sent you for ${t.project || 'the project'}. Your access opens once it’s signed.`,
  });
  // Opening soon (or signed in the meantime): look again then.
  window.clearTimeout(retryTimer);
  if (state !== 'ended')
    retryTimer = window.setTimeout(
      () => {
        if (seq === userSeq && auth?.currentUser === user) void onUser(user);
      },
      state === 'upcoming' ? Math.min(Math.max(t.from - now, 5_000), 6 * 3_600_000) : 5 * 60_000,
    );
  return true;
}

/** A temporary designer's access ended: only their own member record and pay stay on this device. */
async function clearStudioRecords(memberId: string | null) {
  for (const t of SYNCED_TABLES) {
    if (t === 'members') await db.members.filter((m) => m.id !== memberId).delete();
    else if (t === 'earnings' || t === 'payouts') await syncedTable(t).filter((r: { memberId?: string }) => r.memberId !== memberId).delete();
    else if (t === 'payoutAccounts') await db.payoutAccounts.filter((r) => r.id !== memberId).delete();
    else if (t !== 'settings') await syncedTable(t).clear();
  }
  lastPull = {};
  await setLocal('lastPull', {});
}

async function onUser(user: User | null) {
  stopListeners();
  access = null;
  const seq = ++userSeq;
  window.clearTimeout(retryTimer);
  if (!user) {
    setSyncStatus({ enabled: true, state: 'signed-out', message: 'Sign in to sync with the team.', userEmail: null, access: null, tempLock: null });
    return;
  }
  setSyncStatus({ enabled: true, state: 'syncing', message: 'Connecting to the team…', userEmail: user.email });
  try {
    await withTimeout(connectUser(user, seq), 'Connecting to the team');
  } catch (e) {
    if (seq !== userSeq) return;
    // The owner's studio is under another team name: this device moves there (and starts over from it).
    if (e instanceof MovedStudio && cfg) {
      setSyncStatus({ state: 'syncing', message: e.message, missingWs: null });
      const next: CloudConfig = { ...cfg, ws: e.ws };
      window.setTimeout(() => void connectCloud(next), 0);
      return;
    }
    // Never left on "busy" with no reason: say what went wrong (Sync now tries again).
    setSyncStatus({ state: 'error', message: friendlyError(e) });
    // Stuck rather than refused: try again in a minute.
    if (e instanceof StuckError)
      retryTimer = window.setTimeout(() => {
        if (seq === userSeq && !access && auth?.currentUser === user) void onUser(user);
      }, STUCK_MS);
  }
}

async function connectUser(user: User, seq: number) {
  const a = await resolveAccess(user);
  if (seq !== userSeq) return;
  // Which temporary designer uses this device (the app stays closed for them offline once it has ended).
  if (a) await setLocal('tempDevice', a.temp ? a.memberId : null);
  if (a && (await tempLocked(a, user, seq))) return;
  if (!a || !a.active) {
    const login = (user.email ?? '').toLowerCase();
    const own = untagged(login);
    // The owner renewed this person's login: the one this device holds no longer works.
    const renewed = !a && (await loginEmailFor(own).catch(() => login)) !== login;
    setSyncStatus({
      state: 'error',
      message: renewed ? `The owner made a new temporary password for ${own}. Sign in again with it.` : `${own} isn’t on the team yet. The owner adds this email in Team, then tap Sync now.`,
      access: null,
      userEmail: own,
    });
    return;
  }
  access = a;
  // Joining the team on this device for the first time (a new phone, or one set up on its own before):
  // the team's copy of settings and starter records wins over this device's (see takesTeamCopy).
  const { cfg: c } = need();
  const joinKey = `joined:${c.firebase.projectId}/${c.ws}`;
  const joining = !(await getLocal<boolean>(joinKey, false)) && Object.keys(lastPull).length === 0;
  if (a.role !== 'owner') {
    if (a.memberId) await setLocal('currentMemberId', a.memberId);
    await setLocal('setupDone', true);
  } else if (a.memberId && (joining || !(await getLocal<string | null>('currentMemberId', null)))) {
    // The owner signing in on a new device: this device is theirs (not an owner a setup here made).
    await setLocal('currentMemberId', a.memberId);
  }
  if (a.role === 'owner') void recordStudio(user.uid);
  // A new role or person on this device reads everything again from the start.
  const who = `${a.role}:${a.memberId ?? ''}`;
  if ((await getLocal<string>('lastPullFor', '')) !== who) {
    lastPull = {};
    await setLocal('lastPull', {});
    await setLocal('lastPullFor', who);
  }
  if (a.role === 'designer') await purgeForDesigner(a.memberId);
  if (a.temp) await purgeForTemp(a.memberId, a.temp);
  if (seq !== userSeq) return;
  setSyncStatus({ access: a, message: joining ? 'Downloading the team’s data…' : 'Syncing…', refused: 0, userEmail: a.email ?? user.email, missingWs: null });
  void openUploads(startListeners(a, joining), a, joining, joinKey);
  // Owner and managers: answers and signatures from client links come in live.
  if (a.role !== 'designer') {
    const gen = ++listenerGen;
    void import('./clientLinks')
      .then((m) => {
        const stop = m.watchClientResponses();
        if (gen === listenerGen && stop) listeners.push(stop);
        else stop?.();
      })
      .catch(() => undefined);
  }
  pendingSub?.unsubscribe();
  let lastCount = -1;
  pendingSub = liveQuery(countPending).subscribe({
    next: (n) => {
      if (n > 0 && n !== lastCount) schedulePush(1200);
      lastCount = n;
    },
  });
  if (interval) window.clearInterval(interval);
  interval = window.setInterval(() => schedulePush(0), 30_000);
  schedulePush(200);
}

/** Bumped when listeners stop, so a download that finishes after a sign-out never opens uploads. */
let gateGen = 0;

/**
 * Uploads start once the team's copy is on this device. A device that was
 * already in the team waits at most a minute (then newer-wins is safe
 * anyway); a device joining waits for the whole download, so its starter
 * prices and templates never go up over the team's.
 */
async function openUploads(firstAnswers: Promise<void>, a: CloudAccess, joining: boolean, joinKey: string) {
  const gen = gateGen;
  const slow = window.setTimeout(() => {
    if (gen !== gateGen || pushReady) return;
    if (joining) setSyncStatus({ state: 'syncing', message: 'Still downloading the team’s data. Changes made on this device wait on it until that’s done.' });
    else {
      pushReady = true;
      schedulePush(0);
    }
  }, STUCK_MS);
  await firstAnswers;
  window.clearTimeout(slow);
  if (gen !== gateGen) return;
  await setLocal(joinKey, true);
  if (joining) await dropSetupOwner(a);
  if (gen !== gateGen) return;
  pushReady = true;
  schedulePush(0);
  // The owner's device: temporary designers' access follows their agreements and dates.
  if (a.role === 'owner') void refreshTempAccess().catch((e) => console.warn('Temporary access not refreshed yet', e));
}

/**
 * A device set up on its own before it joined made its own owner. The team's
 * list has the real people, and that extra owner never reached the cloud, so
 * it goes (only from this device).
 */
async function dropSetupOwner(a: CloudAccess) {
  if (!a.memberId) return;
  const setupOwner = await getLocal<string | null>('setupOwnerId', null);
  const extra = (await db.members.where('appRole').equals('owner').toArray()).filter((m) => m.id !== a.memberId && m._sync === 1 && (m.id === setupOwner || m._dev === currentDevice()));
  if (extra.length) await db.members.bulkDelete(extra.map((m) => m.id));
  await setLocal('setupOwnerId', null);
}

async function countPending(): Promise<number> {
  let n = 0;
  for (const t of SYNCED_TABLES) n += await syncedTable(t).where('_sync').equals(1).count();
  return n;
}

/**
 * A designer's device may hold money and other people's pay from when it was
 * used by the owner or a manager. Clear what a designer doesn't receive.
 */
async function purgeForDesigner(memberId: string | null) {
  for (const t of MANAGER_TABLES) await syncedTable(t).clear();
  await db.earnings.filter((r) => r.memberId !== memberId).delete();
  await db.payouts.filter((r) => r.memberId !== memberId).delete();
  await db.payoutAccounts.filter((r) => r.id !== memberId).delete();
  const keep = new Set(SETTINGS_READ.designer);
  await db.settings.filter((r) => !keep.has(r.id)).delete();
}

/** A temporary designer keeps only their project's jobs and clients and the posts assigned to them. */
async function purgeForTemp(memberId: string | null, t: TempAccess) {
  const jobs = new Set(t.jobs);
  const clients = new Set(t.clients);
  for (const name of ['ideas', 'snippets', 'comments', 'trends', 'hooks', 'reports', 'metrics', 'campaigns', 'funnels'] as const) await syncedTable(name).clear();
  await db.jobs.filter((j) => !jobs.has(j.id)).delete();
  await db.jobProgress.filter((p) => !jobs.has(p.id)).delete();
  await db.clients.filter((c) => !clients.has(c.id)).delete();
  await db.posts.filter((p) => !memberId || !p.assignees.includes(memberId)).delete();
}

function startListeners(a: CloudAccess, joining: boolean): Promise<void> {
  const { fs, cfg } = need();
  const firsts: Promise<void>[] = [];
  /**
   * Listen, and note when the server's first answer has been applied here (an answer from the
   * empty cache doesn't count). Until then a joining device takes the team's copy (`first`).
   */
  function watch<S extends { metadata: SnapshotMetadata }>(
    subscribe: (next: (s: S) => void, fail: (e: FirestoreError) => void) => Unsubscribe,
    apply: (s: S, first: boolean) => unknown,
    fail?: (e: FirestoreError) => void,
  ) {
    let settled = false;
    let done = () => {};
    firsts.push(new Promise<void>((r) => (done = r)));
    const settle = () => {
      if (settled) return;
      settled = true;
      done();
    };
    listeners.push(
      subscribe(
        (s) => {
          const fromServer = !s.metadata.fromCache;
          void Promise.resolve()
            .then(() => apply(s, joining && !settled))
            .catch((e) => console.warn('Sync: couldn’t save what came from the team', e))
            .finally(() => fromServer && settle());
        },
        (e) => {
          fail?.(e);
          settle();
        },
      ),
    );
  }
  const live = { includeMetadataChanges: true };
  const changed = (snap: QuerySnapshot) => snap.docChanges().filter((c) => c.type !== 'removed').map((c) => ({ id: c.doc.id, data: c.doc.data() }));
  // A temporary designer reads the team list in full; their project's records come one by one below.
  const tables = a.temp ? (['members'] as const) : (READ[a.role] ?? []).filter((t) => a.role !== 'designer' || !OWN_ROWS.includes(t));
  for (const t of tables) {
    const q = query(collection(fs, 'camp', cfg.ws, `t_${t}`), where('_srv', '>=', Timestamp.fromMillis(lastPull[t] ?? 0)));
    watch<QuerySnapshot>(
      (next, fail) => onSnapshot(q, live, next, fail),
      (snap, first) => applyRemote(t, changed(snap), t, first),
      (err) =>
        // Agreements are new: until the owner publishes the new rules they just don't sync (the rest does).
        t === 'agreements' && err.code === 'permission-denied'
          ? setSyncStatus({ refusedTables: [...new Set([...getSyncStatus().refusedTables, 'agreements (publish the new Firebase rules)'])] })
          : setSyncStatus({ state: 'error', message: `${friendlyError(err)} (${t})` }),
    );
  }
  if (a.temp && a.memberId) {
    const one = (t: 'jobs' | 'jobProgress' | 'clients', id: string) => {
      const ref = doc(fs, 'camp', cfg.ws, `t_${t}`, id);
      watch<DocumentSnapshot>(
        (next, fail) => onSnapshot(ref, live, next, fail),
        (d, first) => d.exists() && applyRemote(t, [{ id: d.id, data: d.data() }], null, first),
      );
    };
    for (const id of a.temp.jobs) {
      one('jobs', id);
      one('jobProgress', id);
    }
    for (const id of a.temp.clients) one('clients', id);
    // The posts assigned to them (the rules check the same).
    const q = query(collection(fs, 'camp', cfg.ws, 't_posts'), where('assignees', 'array-contains', a.memberId));
    watch<QuerySnapshot>(
      (next, fail) => onSnapshot(q, live, next, fail),
      async (snap, first) => {
        await applyRemote('posts', changed(snap), null, first);
        const gone = snap.docChanges().filter((c) => c.type === 'removed').map((c) => c.doc.id);
        if (gone.length) await db.posts.bulkDelete(gone);
      },
    );
  }
  // A designer's own pay: only rows with their memberId (the rules allow nothing else).
  if (a.role === 'designer' && a.memberId) {
    for (const t of ['earnings', 'payouts'] as const) {
      const q = query(collection(fs, 'camp', cfg.ws, `t_${t}`), where('memberId', '==', a.memberId));
      watch<QuerySnapshot>(
        (next, fail) => onSnapshot(q, live, next, fail),
        async (snap, first) => {
          await applyRemote(t, changed(snap), null, first);
          const gone = snap.docChanges().filter((c) => c.type === 'removed').map((c) => c.doc.id);
          if (gone.length) await syncedTable(t).bulkDelete(gone);
        },
      );
    }
    const ref = doc(fs, 'camp', cfg.ws, 't_payoutAccounts', a.memberId);
    watch<DocumentSnapshot>(
      (next, fail) => onSnapshot(ref, live, next, fail),
      (d, first) => d.exists() && applyRemote('payoutAccounts', [{ id: d.id, data: d.data() }], null, first),
    );
  }
  if (a.role === 'owner') {
    const q = query(collection(fs, 'camp', cfg.ws, 't_settings'), where('_srv', '>=', Timestamp.fromMillis(lastPull.settings ?? 0)));
    watch<QuerySnapshot>(
      (next, fail) => onSnapshot(q, live, next, fail),
      (snap, first) => applyRemote('settings', changed(snap), 'settings', first),
      (err) => setSyncStatus({ state: 'error', message: friendlyError(err) }),
    );
  } else {
    for (const key of SETTINGS_READ[a.role] ?? []) {
      const ref = doc(fs, 'camp', cfg.ws, 't_settings', key);
      watch<DocumentSnapshot>(
        (next, fail) => onSnapshot(ref, live, next, fail),
        (d, first) => d.exists() && applyRemote('settings', [{ id: d.id, data: d.data() }], null, first),
      );
    }
  }
  return Promise.all(firsts).then(() => undefined);
}

let persistTimer: number | null = null;
function persistLastPull() {
  if (persistTimer) window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => void setLocal('lastPull', lastPull), 800);
}

/**
 * Apply records from the cloud. `pullKey` is the bookmark to advance; single-doc
 * and filtered listeners pass null so they never move a full listener's bookmark.
 */
/** Starter records with fixed ids (the shipped price list, contract templates, caption blocks), the same on every device. */
const STARTER_TABLES: readonly SyncedTableName[] = ['packages', 'contractTemplates', 'snippets'];

/**
 * Joining the team: the team's settings, and its copy of any starter record this device never
 * changed (setup or the catalog made it here), replace this device's, even when this device's
 * copy looks newer. Records only this device has, and everything else, follow newer-wins.
 */
function takesTeamCopy(table: SyncedTableName, local: Syncable | undefined): boolean {
  if (!local) return true;
  if (table === 'settings') return true;
  return STARTER_TABLES.includes(table) && (isSeeded(local) || local.createdAt === local.updatedAt);
}

async function applyRemote(table: SyncedTableName, docs: { id: string; data: Record<string, unknown> }[], pullKey: SyncedTableName | null = table, joining = false) {
  if (!docs.length) return;
  let maxSrv = pullKey ? (lastPull[pullKey] ?? 0) : 0;
  const incoming: Syncable[] = docs.map(({ id, data }) => {
    const { _srv, _by, ...rest } = data as { _srv?: unknown; _by?: unknown } & Record<string, unknown>;
    void _by;
    if (_srv instanceof Timestamp) maxSrv = Math.max(maxSrv, _srv.toMillis());
    return { ...(rest as unknown as Syncable), id };
  });
  const t = syncedTable(table);
  let changed: Syncable[] = [];
  await db.transaction('rw', t, async () => {
    const locals = (await t.bulkGet(incoming.map((r) => r.id))) as (Syncable | undefined)[];
    const put = incoming.filter((r, i) => isNewer(r, locals[i]) || (joining && takesTeamCopy(table, locals[i]))).map((r) => ({ ...r, _sync: 0 as const }));
    if (put.length) await t.bulkPut(put);
    changed = put;
  });
  if (pullKey && maxSrv > (lastPull[pullKey] ?? 0)) {
    lastPull[pullKey] = maxSrv;
    persistLastPull();
  }
  // Payments or a split changed on another device: owner and manager devices bring the designers' earnings up to date.
  if (changed.length && (table === 'payments' || table === 'jobMoney') && access && access.role !== 'designer') {
    const jobIds = [...new Set(changed.map((r) => (table === 'payments' ? ((r as unknown as { jobId: string | null }).jobId ?? '') : r.id)).filter(Boolean))];
    if (jobIds.length) void import('../services/money').then((m) => m.recomputeEarnings(jobIds)).catch(() => undefined);
  }
  setSyncStatus({ state: 'ok', lastSyncAt: Date.now(), message: 'Up to date' });
}

function toRemote(r: Syncable, uid: string) {
  const { _sync, ...rest } = r;
  void _sync;
  return { ...rest, _srv: serverTimestamp(), _by: uid };
}

/** Clear the upload flag only if nothing changed the record while it was uploading. */
async function markSynced(table: SyncedTableName, rows: Syncable[]) {
  const t = syncedTable(table);
  await db.transaction('rw', t, async () => {
    const cur = (await t.bulkGet(rows.map((r) => r.id))) as (Syncable | undefined)[];
    const done = cur.filter((c, i): c is Syncable => !!c && c._sync === 1 && c.updatedAt === rows[i].updatedAt).map((c) => ({ ...c, _sync: 0 as const }));
    if (done.length) await t.bulkPut(done);
  });
}

/** Refused uploads (kept on the device). They're tried again every couple of minutes, and on Sync now. */
let refusedIds = new Set<string>();
let refusedAt = 0;
const RETRY_REFUSED_MS = 120_000;

/** "jobs (20), payments (9)": which kinds of records the cloud refused. */
function refusedSummary(): string[] {
  const by = new Map<string, number>();
  for (const k of refusedIds) {
    const t = k.split('/')[0];
    by.set(t, (by.get(t) ?? 0) + 1);
  }
  return [...by.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} (${n})`);
}

async function pushOnce(): Promise<number> {
  const { fs, cfg, auth } = need();
  const a = access;
  const uid = auth.currentUser?.uid;
  if (!a || !uid) return 0;
  // Newly published rules can take a minute to apply: give refused changes another try now and then.
  if (refusedIds.size && Date.now() - refusedAt > RETRY_REFUSED_MS) refusedIds = new Set();
  const writable = new Set(a.temp ? TEMP_WRITE : (WRITE[a.role] ?? []));
  let pushed = 0;
  for (const t of SYNCED_TABLES) {
    const table = syncedTable(t);
    const rows = ((await table.where('_sync').equals(1).limit(400).toArray()) as Syncable[]).filter((r) => !refusedIds.has(`${t}/${r.id}`)).slice(0, 200);
    if (!rows.length) continue;
    if (!writable.has(t)) {
      // This role can't change these in the cloud; keep them on this device only.
      await markSynced(t, rows);
      continue;
    }
    const batch = writeBatch(fs);
    for (const r of rows) batch.set(doc(fs, 'camp', cfg.ws, `t_${t}`, r.id), toRemote(r, uid));
    try {
      await batch.commit();
      pushed += rows.length;
      await markSynced(t, rows);
    } catch (e) {
      if (!isDenied(e)) throw e;
      // One record was older than the cloud copy, or not allowed: send them one by one.
      for (const r of rows) {
        try {
          await setDoc(doc(fs, 'camp', cfg.ws, `t_${t}`, r.id), toRemote(r, uid));
          pushed++;
          await markSynced(t, [r]);
        } catch (e2) {
          if (!isDenied(e2)) throw e2;
          // A newer copy in the cloud wins: take it. Otherwise the rules refused it: keep it and try again later.
          const remote = await getDoc(doc(fs, 'camp', cfg.ws, `t_${t}`, r.id)).catch(() => null);
          const data = remote?.exists() ? (remote.data() as Syncable) : null;
          if (data && (data.updatedAt ?? 0) >= (r.updatedAt ?? 0)) {
            await applyRemote(t, [{ id: r.id, data: data as unknown as Record<string, unknown> }], null);
            await markSynced(t, [r]);
          } else {
            refusedIds.add(`${t}/${r.id}`);
            refusedAt = Date.now();
            console.warn(`Cloud refused ${t}/${r.id}`, (e2 as { code?: string })?.code ?? e2);
          }
        }
      }
    }
  }
  setSyncStatus({ refused: refusedIds.size, refusedTables: refusedSummary() });
  return pushed;
}

export function schedulePush(delay = 0) {
  if (timer) window.clearTimeout(timer);
  timer = window.setTimeout(() => void push(), delay);
}

async function push() {
  // Not before this device has the team's copy (see pushReady).
  if (!access || !auth?.currentUser || !pushReady) return;
  if (pushing) {
    again = true;
    return;
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    setSyncStatus({ state: 'ok', message: 'Offline. Changes wait on this device.' });
    return;
  }
  pushing = true;
  // After a problem the pill keeps saying so while it tries again, until an upload goes through.
  if (getSyncStatus().state !== 'error') setSyncStatus({ state: 'syncing', message: 'Uploading…' });
  try {
    for (let i = 0; i < 50; i++) {
      const n = await withTimeout(pushOnce(), 'Uploading to the team');
      if (n === 0 || (await withTimeout(countPending(), 'Counting the changes to upload')) === 0) break;
    }
    setSyncStatus({ state: 'ok', lastSyncAt: Date.now(), message: 'Up to date' });
  } catch (e) {
    setSyncStatus({ state: 'error', message: friendlyError(e) });
  } finally {
    pushing = false;
    if (again) {
      again = false;
      schedulePush(500);
    }
  }
}

export async function syncNow(): Promise<void> {
  // Try refused changes again (e.g. after the owner republished the rules).
  refusedIds = new Set();
  setSyncStatus({ refused: 0, refusedTables: [] });
  if (auth?.currentUser && !access) await onUser(auth.currentUser);
  else await push();
}

// ----- team access (owner) -----

export interface AccessRow {
  email: string;
  role: AppRole;
  memberId: string | null;
  active: boolean;
  /** Made in the app (email + temporary password). */
  hasLogin: boolean;
  /** Still on the temporary password. */
  mustChangePassword: boolean;
}

export async function listAccess(): Promise<AccessRow[]> {
  const { fs, cfg } = need();
  const snap = await getDocs(collection(fs, 'camp', cfg.ws, 'access'));
  const byEmail = new Map<string, AccessRow>();
  for (const d of snap.docs) {
    const row: AccessRow = {
      email: String(d.data().email ?? untagged(d.id)).toLowerCase(),
      role: d.data().role as AppRole,
      memberId: (d.data().memberId as string) ?? null,
      active: d.data().active !== false,
      hasLogin: !!d.data().uid,
      mustChangePassword: d.data().mustChangePassword === true,
    };
    // An older entry next to a renewed login: the login counts.
    const had = byEmail.get(row.email);
    if (!had || (row.hasLogin && !had.hasLogin)) byEmail.set(row.email, row);
  }
  return [...byEmail.values()];
}

const TEMP_KEYS = ['temp', 'project', 'from', 'until', 'jobs', 'clients', 'signed', 'finished'] as const;

/**
 * What their access entry says. A temporary designer is always a designer, on
 * their project's jobs and clients only, between the first and last day, and
 * only once their agreement is signed (the rules check the dates and lists).
 * `merge`: clears the temporary fields from an entry that had them.
 */
async function accessFields(m: Member, email: string, merge = false) {
  const base = { role: m.engagement ? ('designer' as const) : m.appRole, memberId: m.id, active: m.active === 1, name: m.name, email, updatedAt: Date.now() };
  const e = m.engagement;
  if (!e) return merge ? { ...base, ...Object.fromEntries(TEMP_KEYS.map((k) => [k, deleteField()])) } : base;
  const w = engagementWindow(e);
  const jobs = alive((await db.jobs.bulkGet(e.jobIds)).filter((j): j is NonNullable<typeof j> => !!j));
  const signed = await agreementSigned(m);
  return {
    ...base,
    // Off once the last day is over (on the owner's side too), or while the owner has paused it.
    active: base.active && signed && !e.paused && Date.now() < w.until,
    temp: true,
    project: e.project,
    from: Timestamp.fromMillis(w.from),
    until: Timestamp.fromMillis(w.until),
    jobs: e.jobIds.slice(0, 100),
    clients: [...new Set(jobs.map((j) => j.clientId).filter((c): c is string => !!c))].slice(0, 100),
    signed,
    finished: !!e.finishedAt,
  };
}

/** Give a team member cloud access with their role (or update it), on the login they sign in with. Keeps their login (uid) and password state. */
export async function grantAccess(m: Member): Promise<void> {
  const { fs, cfg } = need();
  const email = m.email.trim().toLowerCase();
  if (!email) throw new Error(`Add ${m.name}'s email first.`);
  await setDoc(doc(fs, 'camp', cfg.ws, 'access', await loginEmailFor(email)), await accessFields(m, email, true), { merge: true });
}

/**
 * The owner's devices keep temporary designers' access in step: opened once
 * the agreement is signed, the project's jobs as they change, and off after
 * the last day. Only entries that already exist (a login was made) are touched.
 */
export async function refreshTempAccess(): Promise<number> {
  if (access?.role !== 'owner') return 0;
  const { fs, cfg } = need();
  const temps = alive(await db.members.toArray()).filter((m) => m.engagement && m.email.trim());
  if (!temps.length) return 0;
  const entries = await getDocs(collection(fs, 'camp', cfg.ws, 'access'));
  let n = 0;
  for (const m of temps) {
    const had = entries.docs.find((d) => d.data().memberId === m.id);
    if (!had) continue;
    const next = (await accessFields(m, m.email.trim().toLowerCase(), true)) as Record<string, any>;
    const d = had.data();
    const same =
      d.active === next.active && d.signed === next.signed && (d.finished === true) === next.finished && d.until?.toMillis?.() === (next.until as Timestamp).toMillis() && d.from?.toMillis?.() === (next.from as Timestamp).toMillis()
      && JSON.stringify(d.jobs ?? []) === JSON.stringify(next.jobs) && JSON.stringify(d.clients ?? []) === JSON.stringify(next.clients) && d.project === next.project;
    if (same) continue;
    await setDoc(had.ref, next, { merge: true });
    n++;
  }
  return n;
}

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const randomCode = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');

/** "JW-K7QF-M2XP": easy to read out or type, no 0/O or 1/I/L mix-ups. */
export function temporaryPassword(): string {
  return `JW-${randomCode(4)}-${randomCode(4)}`;
}

/** "kaye@example.com" → "kaye+jw4k7p@example.com": the same mailbox, a new login. */
function taggedLogin(email: string): string {
  const at = email.lastIndexOf('@');
  return `${email.slice(0, at)}+jw${randomCode(5).toLowerCase()}${email.slice(at)}`;
}

export interface NewLogin {
  email: string;
  /** The account behind it: their email, or a +jw tagged copy once it has been renewed. */
  login: string;
  password: string;
  /**
   * Their email already had a login in this Firebase project (their JoshWorks
   * POS one, when both apps share it): Studio uses that, with the same email
   * and password. No new password to send.
   */
  existing?: boolean;
}

/**
 * Studio access on the login this email already has in the Firebase project —
 * their JoshWorks POS one when both apps share it — so it's one email and one
 * password for both apps. Logins Studio made for them before stop working here.
 * The cloud asks them to confirm their email once (the POS already did).
 */
export async function useOwnLogin(m: Member): Promise<void> {
  const { fs, cfg } = need();
  const email = m.email.trim().toLowerCase();
  if (!email) throw new Error(`Add ${m.name}'s email first.`);
  const access = collection(fs, 'camp', cfg.ws, 'access');
  const older = await getDocs(query(access, where('memberId', '==', m.id)));
  const batch = writeBatch(fs);
  for (const d of older.docs) if (d.id !== email) batch.delete(d.ref);
  // Replaced whole: no uid (any login with this confirmed email), no temporary password.
  batch.set(doc(access, email), await accessFields(m, email));
  batch.delete(doc(fs, 'camp', cfg.ws, 'signin', email));
  await batch.commit();
}

/**
 * Send everything this device has to the cloud again; the cloud keeps whichever
 * copy of each record is newer. For moving Studio to another Firebase project
 * (only changes since the move would go otherwise), or repairing one that
 * missed records. Returns how many records will go up.
 */
export async function uploadEverything(): Promise<number> {
  let n = 0;
  for (const t of SYNCED_TABLES) {
    const table = syncedTable(t);
    const rows = (await table.toArray()) as { _sync?: 0 | 1 }[];
    const done = rows.filter((r) => r._sync !== 1);
    if (!done.length) continue;
    await table.bulkPut(done.map((r) => ({ ...r, _sync: 1 as const })));
    n += done.length;
  }
  schedulePush(0);
  return n;
}

/**
 * Make a team member's login (email + temporary password) and give it access,
 * without signing the owner out: the login is made through a separate,
 * throwaway connection. No email verification is needed: access is tied to
 * this login. Run it again for a new temporary password (lost, or forgotten):
 * the app can't change someone else's password, so it makes a fresh login on a
 * tagged copy of their email and the old one stops working. They still sign in
 * with their own email.
 */
export async function createTeamLogin(m: Member, opts: { studioOnly?: boolean } = {}): Promise<NewLogin> {
  const { fs, cfg } = need();
  const email = m.email.trim().toLowerCase();
  if (!email) throw new Error(`Add ${m.name}'s email first.`);
  const password = temporaryPassword();
  const { emulator, ...options } = cfg.firebase;
  const tmp = initializeApp(options, `jw-login-${Date.now()}-${randomCode(4)}`);
  try {
    const tmpAuth = initializeAuth(tmp, { persistence: inMemoryPersistence });
    if (emulator) connectAuthEmulator(tmpAuth, `http://${emulator.host}:${emulator.authPort}`, { disableWarnings: true });
    let login = email;
    let uid = '';
    for (let tries = 0; !uid; tries++) {
      try {
        uid = (await createUserWithEmailAndPassword(tmpAuth, login, password)).user.uid;
      } catch (e) {
        if ((e as { code?: string })?.code !== 'auth/email-already-in-use' || tries >= 3) throw e;
        // The email already signs in to this Firebase project (JoshWorks POS shares it): use that login,
        // never a second one with another password. Only "Studio-only password" makes a separate login.
        if (!opts.studioOnly && login === email) {
          await useOwnLogin(m);
          return { email, login: email, password: '', existing: true };
        }
        login = taggedLogin(email);
      }
    }
    await signOut(tmpAuth).catch(() => undefined);
    // Retire their older logins and point their email at this one.
    const access = collection(fs, 'camp', cfg.ws, 'access');
    const older = await getDocs(query(access, where('memberId', '==', m.id)));
    const batch = writeBatch(fs);
    for (const d of older.docs) if (d.id !== login) batch.delete(d.ref);
    if (login !== email) batch.delete(doc(access, email));
    batch.set(doc(access, login), { ...(await accessFields(m, email)), uid, mustChangePassword: true });
    const pointer = doc(fs, 'camp', cfg.ws, 'signin', email);
    if (login !== email) batch.set(pointer, { login, updatedAt: Date.now() });
    else batch.delete(pointer);
    await batch.commit();
    return { email, login, password };
  } finally {
    await deleteApp(tmp).catch(() => undefined);
  }
}

/** Replace the temporary password with one of their own (first sign-in). */
export async function changeOwnPassword(newPassword: string): Promise<void> {
  const { auth, fs, cfg } = need();
  const u = auth.currentUser;
  if (!u?.email) throw new Error('Sign in first.');
  await updatePassword(u, newPassword);
  await setDoc(doc(fs, 'camp', cfg.ws, 'access', u.email.toLowerCase()), { mustChangePassword: false, passwordSetAt: Date.now() }, { merge: true });
  if (access) access = { ...access, mustChangePassword: false };
  setSyncStatus({ access });
}

export async function revokeAccess(email: string): Promise<void> {
  const { fs, cfg } = need();
  const e = email.trim().toLowerCase();
  const login = await loginEmailFor(e);
  const batch = writeBatch(fs);
  batch.delete(doc(fs, 'camp', cfg.ws, 'access', e));
  if (login !== e) batch.delete(doc(fs, 'camp', cfg.ws, 'access', login));
  batch.delete(doc(fs, 'camp', cfg.ws, 'signin', e));
  await batch.commit();
}

export const isCloudOwner = () => access?.role === 'owner';
