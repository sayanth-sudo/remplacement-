import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { fileURLToPath } from 'url';

import { initWhatsApp, checkMessageChat, sendResponse, getSenderInfo, closeWhatsApp, whatsappEvents, getAllChats, getStatus } from './whatsapp.js';
import { filterMessage, extractInfo } from './filter.js';
import { initPushover, alertRemplacement } from './notifier.js';
import { initTwilio, scheduleCall } from './caller.js';
import { initServer, startServer, emit, updateState, addMessage, closeServer, isSystemActive } from './server.js';

// Chemin du fichier de config
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(__dirname, '..', 'config', 'config.yaml');

// État global
let config = null;
let pendingCalls = new Map(); // Messages en attente d'appel

/**
 * Charge la configuration depuis config.yaml
 */
function loadConfig() {
  try {
    const content = fs.readFileSync(CONFIG_PATH, 'utf8');
    config = parseYaml(content);
    console.log('📋 Configuration chargée:');
    console.log(`   - ${config.groupes_surveilles?.length || 0} conversation(s) surveillée(s)`);
    config.groupes_surveilles?.forEach(name => console.log(`     • ${name}`));
    console.log(`   - Jours: ${config.filtres?.jours_disponibles?.join(', ') || 'tous'}`);
    return true;
  } catch (error) {
    console.error('❌ Erreur chargement config:', error.message);
    // Créer une config par défaut si elle n'existe pas
    config = {
      groupes_surveilles: [],
      filtres: {
        jours_disponibles: ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi'],
        horaires_acceptes: [{ debut: '07:00', fin: '18:00' }],
        mots_cles_requis: [],
        mots_cles_exclus: []
      },
      reponse_automatique: '',
      notifications: {}
    };
    return false;
  }
}

/**
 * Sauvegarde la configuration dans config.yaml
 */
async function saveConfig(newConfig) {
  try {
    // Créer le dossier config s'il n'existe pas
    const configDir = path.dirname(CONFIG_PATH);
    if (!fs.existsSync(configDir)) {
      fs.mkdirSync(configDir, { recursive: true });
    }

    fs.writeFileSync(CONFIG_PATH, stringifyYaml(newConfig), 'utf8');
    config = newConfig;
    console.log('💾 Configuration sauvegardée');
    return true;
  } catch (error) {
    console.error('❌ Erreur sauvegarde config:', error.message);
    throw error;
  }
}

/**
 * Initialise les services de notification
 */
function initNotifications() {
  // Pushover
  const pushoverOk = initPushover(
    process.env.PUSHOVER_USER,
    process.env.PUSHOVER_TOKEN
  );

  // Twilio
  const twilioOk = initTwilio({
    accountSid: process.env.TWILIO_ACCOUNT_SID,
    authToken: process.env.TWILIO_AUTH_TOKEN,
    phoneFrom: process.env.TWILIO_PHONE_FROM,
    phoneTo: process.env.TWILIO_PHONE_TO
  });

  if (!pushoverOk && !twilioOk) {
    console.warn('⚠️  Aucun système de notification configuré!');
    console.warn('   Configurez Pushover et/ou Twilio dans .env');
  }
}

/**
 * Traite un message entrant
 * @param {Message} msg - Message WhatsApp
 */
async function handleMessage(msg) {
  // Ignorer les messages envoyés par nous-mêmes
  if (msg.fromMe) return;

  // Ignorer les messages sans texte
  const messageText = msg.body;
  if (!messageText || messageText.trim() === '') return;

  // Obtenir info expéditeur et chat
  const sender = await getSenderInfo(msg);
  const { isWatched, chatName, isGroup } = await checkMessageChat(
    msg,
    config.groupes_surveilles || []
  );

  // Créer l'objet message pour le dashboard
  const messageData = {
    id: msg.id._serialized,
    chatName: chatName,
    sender: sender.name,
    body: messageText,
    isGroup: isGroup,
    timestamp: Date.now(),
    status: 'received'
  };

  // Vérifier si le système est en pause
  if (!isSystemActive()) {
    messageData.status = 'paused';
    messageData.reason = 'Système en pause';
    addMessage(messageData);
    return;
  }

  if (!isWatched) {
    messageData.status = 'skipped';
    messageData.reason = 'Conversation non surveillée';
    addMessage(messageData);
    return;
  }

  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`📨 Message reçu dans: ${chatName} ${isGroup ? '(groupe)' : '(privé)'}`);
  console.log(`👤 De: ${sender.name}`);
  console.log(`📝 Message: ${messageText.substring(0, 100)}...`);

  // Appliquer les filtres
  const { match, raison } = filterMessage(messageText, config.filtres || {});

  if (!match) {
    console.log(`❌ Filtré: ${raison}`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    messageData.status = 'filtered';
    messageData.reason = raison;
    addMessage(messageData);
    return;
  }

  console.log('✅ Critères OK - Traitement en cours...');

  // Marquer comme correspondant
  messageData.status = 'matched';
  addMessage(messageData);

  // Extraire les infos du message
  const infos = extractInfo(messageText);
  if (infos.date) console.log(`📅 Date détectée: ${infos.date}`);
  if (infos.heure) console.log(`⏰ Heure détectée: ${infos.heure}`);

  // 1. Envoyer la réponse automatique
  if (config.reponse_automatique) {
    try {
      await sendResponse(msg, config.reponse_automatique);
      console.log('✉️  Réponse automatique envoyée');
    } catch (error) {
      console.error('❌ Échec envoi réponse:', error.message);
    }
  }

  // 2. Envoyer notification push
  const details = {
    groupe: chatName,
    expediteur: sender.name,
    message: messageText
  };

  await alertRemplacement(details, config.notifications || {});

  // 3. Programmer l'appel téléphonique
  const delaySeconds = parseInt(process.env.CALL_DELAY_SECONDS) || 120;
  const { cancel, promise } = scheduleCall(details, delaySeconds);

  // Stocker pour pouvoir annuler si nécessaire
  const msgId = msg.id._serialized;
  pendingCalls.set(msgId, { cancel, promise });

  // Nettoyer après l'appel
  promise.then(() => {
    pendingCalls.delete(msgId);
  });

  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
}

/**
 * Gestion propre de l'arrêt
 */
async function shutdown() {
  console.log('\n🛑 Arrêt en cours...');

  // Annuler tous les appels en attente
  for (const [id, { cancel }] of pendingCalls) {
    cancel();
  }
  pendingCalls.clear();

  // Fermer le serveur web
  closeServer();

  // Fermer WhatsApp
  await closeWhatsApp();

  console.log('👋 Au revoir!');
  process.exit(0);
}

/**
 * Point d'entrée principal
 */
async function main() {
  console.log('╔════════════════════════════════════════╗');
  console.log('║  WhatsApp Auto-Répondeur Remplacements ║');
  console.log('╚════════════════════════════════════════╝\n');

  // Charger la configuration
  loadConfig();

  // Initialiser le serveur web avec l'état partagé
  initServer({
    status: 'initializing',
    qrCode: null,
    chats: [],
    recentMessages: [],
    config: config,
    configPath: CONFIG_PATH,
    saveConfig: saveConfig,
    refreshChats: getAllChats
  });

  // Connecter les événements WhatsApp au serveur
  whatsappEvents.on('qr', (qrDataUrl) => {
    updateState('qrCode', qrDataUrl);
    emit('qr', qrDataUrl);
  });

  whatsappEvents.on('status', (status) => {
    updateState('status', status);
    emit('status', status);

    if (status === 'ready') {
      updateState('qrCode', null);
    }
  });

  whatsappEvents.on('chats', (chats) => {
    updateState('chats', chats);
    emit('chats', chats);
  });

  // Démarrer le serveur web
  startServer();

  // Initialiser les notifications
  initNotifications();

  // Gestionnaires d'arrêt
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  // Démarrer WhatsApp
  try {
    await initWhatsApp(handleMessage);
  } catch (error) {
    console.error('❌ Erreur fatale:', error);
    process.exit(1);
  }
}

// Lancer l'application
main();
