import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cookieParser from 'cookie-parser';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Module serveur web pour le dashboard
 * Fournit une interface web pour surveiller et configurer l'auto-répondeur
 */

let io = null;
let app = null;
let httpServer = null;

// État partagé (sera injecté depuis index.js)
let sharedState = {
  status: 'disconnected',
  qrCode: null,
  chats: [],
  recentMessages: [],
  config: null,
  configPath: null,
  saveConfig: null,
  isSystemActive: true  // Toggle état: true = actif, false = en pause
};

// Token de session simple
const SESSION_TOKEN = crypto.randomBytes(32).toString('hex');
const AUTH_COOKIE_NAME = 'whatsapp_dash_auth';

/**
 * Vérifie si la requête est authentifiée
 */
function isAuthenticated(req) {
  const token = req.cookies[AUTH_COOKIE_NAME];
  return token === SESSION_TOKEN;
}

/**
 * Middleware d'authentification
 */
function requireAuth(req, res, next) {
  if (isAuthenticated(req)) {
    next();
  } else {
    res.redirect('/login');
  }
}

/**
 * Initialise le serveur web
 * @param {Object} state - État partagé avec l'application principale
 * @returns {Object} - { app, io, httpServer }
 */
export function initServer(state = {}) {
  Object.assign(sharedState, state);

  app = express();
  httpServer = createServer(app);
  io = new Server(httpServer);

  // Middleware
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  // Page de login (non protégée)
  app.get('/login', (req, res) => {
    if (isAuthenticated(req)) {
      return res.redirect('/');
    }
    res.sendFile(path.join(__dirname, 'public', 'login.html'));
  });

  // Traitement du login
  app.post('/login', (req, res) => {
    const { password } = req.body;
    const expectedPassword = process.env.DASHBOARD_PASSWORD || 'admin';

    if (password === expectedPassword) {
      res.cookie(AUTH_COOKIE_NAME, SESSION_TOKEN, {
        httpOnly: true,
        sameSite: 'strict',
        maxAge: 24 * 60 * 60 * 1000 // 24 heures
      });
      res.redirect('/');
    } else {
      res.redirect('/login?error=1');
    }
  });

  // Déconnexion
  app.get('/logout', (req, res) => {
    res.clearCookie(AUTH_COOKIE_NAME);
    res.redirect('/login');
  });

  // Routes protégées
  app.get('/', requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });

  // API: Statut
  app.get('/api/status', requireAuth, (req, res) => {
    res.json({
      status: sharedState.status,
      hasQr: !!sharedState.qrCode,
      chatCount: sharedState.chats.length,
      messageCount: sharedState.recentMessages.length
    });
  });

  // API: Liste des chats
  app.get('/api/chats', requireAuth, (req, res) => {
    res.json(sharedState.chats);
  });

  // API: Messages récents
  app.get('/api/messages', requireAuth, (req, res) => {
    res.json(sharedState.recentMessages);
  });

  // API: Configuration
  app.get('/api/config', requireAuth, (req, res) => {
    res.json(sharedState.config || {});
  });

  // API: Sauvegarder la configuration
  app.post('/api/config', requireAuth, async (req, res) => {
    try {
      const newConfig = req.body;

      if (sharedState.saveConfig) {
        await sharedState.saveConfig(newConfig);
        sharedState.config = newConfig;

        // Notifier tous les clients
        io.emit('config:updated', newConfig);

        res.json({ success: true });
      } else {
        res.status(500).json({ error: 'saveConfig non disponible' });
      }
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // API: QR Code (image base64)
  app.get('/api/qr', requireAuth, (req, res) => {
    if (sharedState.qrCode) {
      res.json({ qr: sharedState.qrCode });
    } else {
      res.json({ qr: null });
    }
  });

  // API: État du système (actif/pause)
  app.get('/api/system/status', requireAuth, (req, res) => {
    res.json({ active: sharedState.isSystemActive });
  });

  // API: Toggle état du système
  app.post('/api/system/toggle', requireAuth, (req, res) => {
    sharedState.isSystemActive = !sharedState.isSystemActive;
    io.emit('system:status', sharedState.isSystemActive);
    console.log(`🔄 Système ${sharedState.isSystemActive ? 'ACTIVÉ' : 'EN PAUSE'}`);
    res.json({ active: sharedState.isSystemActive });
  });

  // Fichiers statiques
  app.use(express.static(path.join(__dirname, 'public')));

  // Socket.IO avec authentification
  io.use((socket, next) => {
    const cookies = socket.handshake.headers.cookie;
    if (cookies) {
      const match = cookies.match(new RegExp(`${AUTH_COOKIE_NAME}=([^;]+)`));
      if (match && match[1] === SESSION_TOKEN) {
        return next();
      }
    }
    next(new Error('Non autorisé'));
  });

  io.on('connection', (socket) => {
    console.log('📺 Dashboard client connecté');

    // Envoyer l'état actuel
    socket.emit('status', sharedState.status);
    socket.emit('system:status', sharedState.isSystemActive);

    if (sharedState.qrCode) {
      socket.emit('qr', sharedState.qrCode);
    }

    socket.emit('chats', sharedState.chats);
    socket.emit('messages', sharedState.recentMessages);

    if (sharedState.config) {
      socket.emit('config', sharedState.config);
    }

    socket.on('disconnect', () => {
      console.log('📺 Dashboard client déconnecté');
    });

    // Demande de mise à jour des chats
    socket.on('refresh:chats', async () => {
      if (sharedState.refreshChats) {
        const chats = await sharedState.refreshChats();
        socket.emit('chats', chats);
      }
    });
  });

  return { app, io, httpServer };
}

/**
 * Démarre le serveur
 */
export function startServer() {
  const port = parseInt(process.env.DASHBOARD_PORT) || 3000;

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`\n🌐 Dashboard web disponible sur:`);
    console.log(`   Local:  http://localhost:${port}`);
    console.log(`   Réseau: http://<votre-ip>:${port}\n`);
  });
}

/**
 * Émet un événement à tous les clients connectés
 */
export function emit(event, data) {
  if (io) {
    io.emit(event, data);
  }
}

/**
 * Met à jour l'état partagé
 */
export function updateState(key, value) {
  sharedState[key] = value;
}

/**
 * Ajoute un message à l'historique récent
 */
export function addMessage(message) {
  sharedState.recentMessages.unshift(message);

  // Garder seulement les 50 derniers messages
  if (sharedState.recentMessages.length > 50) {
    sharedState.recentMessages = sharedState.recentMessages.slice(0, 50);
  }

  emit('message', message);
}

/**
 * Vérifie si le système est actif (non en pause)
 */
export function isSystemActive() {
  return sharedState.isSystemActive;
}

/**
 * Ferme le serveur
 */
export function closeServer() {
  if (httpServer) {
    httpServer.close();
  }
}
