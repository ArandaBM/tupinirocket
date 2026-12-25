import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: { providerId?: string | null; email?: string | null }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const u = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid,
      email: u?.email,
      emailVerified: u?.emailVerified,
      isAnonymous: u?.isAnonymous,
      tenantId: u?.tenantId,
      providerInfo:
        u?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isEmbeddedContext(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function getStandaloneUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const standaloneUrl = new URL(window.location.href);
    if (standaloneUrl.hostname === '127.0.0.1') {
      standaloneUrl.hostname = 'localhost';
    }
    return standaloneUrl.toString();
  } catch {
    return window.location.href;
  }
}

/**
 * Normaliza 127.0.0.1 para localhost antes de signInWithPopup, pois
 * o host numérico não vem pré-autorizado no provedor de login Google.
 */
export function normalizeLocalhostForAuth(): boolean {
  if (typeof window === 'undefined') return false;
  const standaloneUrl = new URL(window.location.href);
  if (standaloneUrl.hostname === '127.0.0.1') {
    standaloneUrl.hostname = 'localhost';
    window.location.replace(standaloneUrl.toString());
    return true;
  }
  return false;
}

const POPUP_FALLBACK_CODES = new Set([
  'auth/popup-blocked',
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/unauthorized-domain',
]);

export interface SignInResult {
  user: User | null;
  showOpenInBrowserLink: boolean;
  message?: string;
}

export async function signInWithGoogle(): Promise<SignInResult> {
  if (normalizeLocalhostForAuth()) {
    return {
      user: null,
      showOpenInBrowserLink: false,
      message: 'Ajustando endereço para concluir o acesso com Google...',
    };
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const credential = await signInWithPopup(auth, provider);
    return {
      user: credential.user,
      showOpenInBrowserLink: false,
    };
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';

    const needsStandalone = POPUP_FALLBACK_CODES.has(code) || isEmbeddedContext();
    let message = 'Não foi possível concluir o acesso com Google agora.';

    if (code === 'auth/popup-blocked') {
      message = 'A janela de login foi bloqueada pelo navegador. Abra em uma nova aba para entrar.';
    } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      message = 'Login cancelado antes de concluir. Tente novamente ou abra no navegador.';
    } else if (code === 'auth/unauthorized-domain') {
      message = 'Este endereço precisa ser aberto diretamente no navegador para entrar com Google.';
    }

    return {
      user: null,
      showOpenInBrowserLink: needsStandalone,
      message,
    };
  }
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export async function getOptionalIdToken(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken();
  } catch {
    return null;
  }
}
