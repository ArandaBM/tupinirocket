import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFIG_PATH = path.resolve(__dirname, '..', 'firebase-applet-config.json');

let cachedAuth = null;
let lastInitError = null;

function readProjectIdFromConfig() {
  try {
    if (!fs.existsSync(CONFIG_PATH)) {
      return null;
    }
    const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
      return parsed.projectId.trim();
    }
    return null;
  } catch (err) {
    lastInitError = err instanceof Error ? err.message : 'Erro ao ler firebase-applet-config.json';
    return null;
  }
}

export function getFirebaseAuth() {
  if (cachedAuth) {
    return cachedAuth;
  }

  try {
    const existingApps = getApps();
    if (existingApps.length > 0) {
      cachedAuth = getAuth(existingApps[0]);
      lastInitError = null;
      return cachedAuth;
    }

    const projectId =
      readProjectIdFromConfig() ||
      process.env.FIREBASE_PROJECT_ID ||
      process.env.GOOGLE_CLOUD_PROJECT ||
      process.env.GCLOUD_PROJECT ||
      null;

    if (!projectId) {
      return null;
    }

    const app = initializeApp({ projectId });
    cachedAuth = getAuth(app);
    lastInitError = null;
    return cachedAuth;
  } catch (err) {
    lastInitError = err instanceof Error ? err.message : 'Falha ao inicializar Firebase Admin';
    return null;
  }
}

export function getAuthStatus() {
  const auth = getFirebaseAuth();
  return {
    configured: Boolean(auth),
    lastError: auth ? null : lastInitError,
  };
}

function extractBearerToken(req) {
  const header = req.headers?.authorization;
  if (typeof header !== 'string') {
    return null;
  }
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return null;
  }
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

export async function optionalAuth(req, _res, next) {
  req.user = null;
  const token = extractBearerToken(req);
  if (!token) {
    return next();
  }

  const auth = getFirebaseAuth();
  if (!auth) {
    return next();
  }

  try {
    const decoded = await auth.verifyIdToken(token);
    req.user = {
      uid: decoded.uid,
      email: decoded.email || null,
      emailVerified: Boolean(decoded.email_verified),
      name: decoded.name || null,
      picture: decoded.picture || null,
    };
  } catch {
    // Nunca loga tokens e nunca decodifica JWT sem assinatura válida.
    req.user = null;
  }

  return next();
}

export async function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({
      error: 'Autenticação necessária. Envie um token Firebase válido no cabeçalho Authorization.',
      code: 'AUTH_REQUIRED',
    });
  }

  const auth = getFirebaseAuth();
  if (!auth) {
    return res.status(503).json({
      error: 'Serviço de autenticação ainda não está configurado neste ambiente.',
      code: 'AUTH_UNAVAILABLE',
    });
  }

  try {
    const decoded = await auth.verifyIdToken(token);
    req.user = {
      uid: decoded.uid,
      email: decoded.email || null,
      emailVerified: Boolean(decoded.email_verified),
      name: decoded.name || null,
      picture: decoded.picture || null,
    };
    return next();
  } catch {
    return res.status(401).json({
      error: 'Token de autenticação inválido ou expirado. Faça login novamente.',
      code: 'AUTH_INVALID_TOKEN',
    });
  }
}

// Inicialização tolerante no carregamento do módulo (sem bloquear ou derrubar o servidor).
getFirebaseAuth();
