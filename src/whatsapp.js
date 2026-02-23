import pkg from 'whatsapp-web.js';
const { Client, LocalAuth } = pkg;
import qrcode from 'qrcode-terminal';
import QRCode from 'qrcode';
import EventEmitter from 'events';

/**
 * Module de connexion WhatsApp
 * Gère l'authentification, la session et la surveillance des messages
 */

let client = null;
let messageHandler = null;

// Event emitter pour communiquer avec le serveur web
export const whatsappEvents = new EventEmitter();

// État actuel
let currentStatus = 'disconnected';

/**
 * Initialise le client WhatsApp
 * @param {Function} onMessage - Callback appelé pour chaque message reçu
 * @returns {Promise<void>}
 */
export async function initWhatsApp(onMessage) {
  messageHandler = onMessage;

  client = new Client({
    authStrategy: new LocalAuth({
      dataPath: '.wwebjs_auth'
    }),
    puppeteer: {
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--no-first-run',
        '--no-zygote',
        '--disable-gpu'
      ]
    }
  });

  // Affiche le QR code pour l'authentification
  client.on('qr', async (qr) => {
    console.log('\n📱 Scannez ce QR code avec WhatsApp:');
    console.log('   (WhatsApp > Appareils connectés > Connecter un appareil)\n');
    qrcode.generate(qr, { small: true });

    // Générer QR code en base64 pour le dashboard
    try {
      const qrDataUrl = await QRCode.toDataURL(qr, {
        width: 256,
        margin: 2,
        color: {
          dark: '#000000',
          light: '#ffffff'
        }
      });
      whatsappEvents.emit('qr', qrDataUrl);
    } catch (err) {
      console.error('Erreur génération QR:', err);
    }
  });

  // Connexion réussie
  client.on('ready', async () => {
    currentStatus = 'ready';
    console.log('\n✅ WhatsApp connecté avec succès!');
    console.log('🔍 Surveillance des messages en cours...\n');
    whatsappEvents.emit('status', 'ready');

    // Charger la liste des chats après connexion
    try {
      const chats = await getAllChats();
      whatsappEvents.emit('chats', chats);
    } catch (err) {
      console.error('Erreur chargement chats:', err);
    }
  });

  // Authentification réussie (session existante)
  client.on('authenticated', () => {
    currentStatus = 'authenticated';
    console.log('🔐 Session WhatsApp authentifiée');
    whatsappEvents.emit('status', 'authenticated');
  });

  // Échec d'authentification
  client.on('auth_failure', (msg) => {
    currentStatus = 'auth_failure';
    console.error('❌ Échec d\'authentification:', msg);
    console.log('   Supprimez le dossier .wwebjs_auth et réessayez');
    whatsappEvents.emit('status', 'auth_failure');
  });

  // Déconnexion
  client.on('disconnected', (reason) => {
    currentStatus = 'disconnected';
    console.log('⚠️  WhatsApp déconnecté:', reason);
    console.log('   Tentative de reconnexion...');
    whatsappEvents.emit('status', 'disconnected');

    // Tentative de reconnexion après 5 secondes
    setTimeout(() => {
      client.initialize().catch(console.error);
    }, 5000);
  });

  // Réception de message
  client.on('message', async (msg) => {
    if (messageHandler) {
      try {
        await messageHandler(msg);
      } catch (error) {
        console.error('❌ Erreur lors du traitement du message:', error);
      }
    }
  });

  // Initialisation
  console.log('🚀 Démarrage de WhatsApp...');
  whatsappEvents.emit('status', 'initializing');
  await client.initialize();
}

/**
 * Vérifie si un message provient d'une conversation surveillée (groupe ou privée)
 * @param {Message} msg - Message WhatsApp
 * @param {string[]} chatsToWatch - Liste des noms de conversations à surveiller
 * @returns {Promise<{isWatched: boolean, chatName: string|null, isGroup: boolean}>}
 */
export async function checkMessageChat(msg, chatsToWatch) {
  try {
    const chat = await msg.getChat();
    const chatName = chat.name;

    const isWatched = chatsToWatch.some(
      name => chatName.toLowerCase().includes(name.toLowerCase())
    );

    return { isWatched, chatName, isGroup: chat.isGroup };
  } catch (error) {
    console.error('❌ Erreur lors de la vérification du chat:', error);
    return { isWatched: false, chatName: null, isGroup: false };
  }
}

// Alias pour compatibilité
export const checkMessageGroup = checkMessageChat;

/**
 * Envoie une réponse dans un chat
 * @param {Message} msg - Message original (pour obtenir le chat)
 * @param {string} response - Texte de la réponse
 * @returns {Promise<void>}
 */
export async function sendResponse(msg, response) {
  try {
    const chat = await msg.getChat();
    await chat.sendMessage(response);
    console.log('✉️  Réponse envoyée dans:', chat.name);
  } catch (error) {
    console.error('❌ Erreur lors de l\'envoi de la réponse:', error);
    throw error;
  }
}

/**
 * Récupère les informations de l'expéditeur
 * @param {Message} msg - Message WhatsApp
 * @returns {Promise<{name: string, number: string}>}
 */
export async function getSenderInfo(msg) {
  try {
    const contact = await msg.getContact();
    return {
      name: contact.pushname || contact.name || 'Inconnu',
      number: contact.number || 'Inconnu'
    };
  } catch (error) {
    return { name: 'Inconnu', number: 'Inconnu' };
  }
}

/**
 * Récupère toutes les conversations (groupes et privées)
 * @returns {Promise<Array<{id: string, name: string, isGroup: boolean, lastMessage: string}>>}
 */
export async function getAllChats() {
  if (!client) {
    return [];
  }

  try {
    const chats = await client.getChats();

    return chats
      .filter(chat => chat.name) // Ignorer les chats sans nom
      .map(chat => ({
        id: chat.id._serialized,
        name: chat.name,
        isGroup: chat.isGroup,
        lastMessage: chat.lastMessage?.body?.substring(0, 50) || ''
      }))
      .sort((a, b) => {
        // Groupes en premier, puis par nom
        if (a.isGroup !== b.isGroup) return b.isGroup - a.isGroup;
        return a.name.localeCompare(b.name);
      });
  } catch (error) {
    console.error('❌ Erreur lors de la récupération des chats:', error);
    return [];
  }
}

/**
 * Retourne le statut actuel de la connexion
 */
export function getStatus() {
  return currentStatus;
}

/**
 * Ferme proprement la connexion WhatsApp
 */
export async function closeWhatsApp() {
  if (client) {
    await client.destroy();
    currentStatus = 'disconnected';
    whatsappEvents.emit('status', 'disconnected');
    console.log('👋 WhatsApp déconnecté proprement');
  }
}
