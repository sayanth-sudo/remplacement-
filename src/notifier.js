import Push from 'pushover-notifications';

/**
 * Module de notifications Pushover
 * Envoie des alertes push sur le téléphone
 */

let pushClient = null;

/**
 * Initialise le client Pushover
 * @param {string} user - Clé utilisateur Pushover
 * @param {string} token - Token d'application Pushover
 */
export function initPushover(user, token) {
  if (!user || !token) {
    console.warn('⚠️  Pushover non configuré (PUSHOVER_USER ou PUSHOVER_TOKEN manquant)');
    return false;
  }

  pushClient = new Push({
    user: user,
    token: token
  });

  console.log('🔔 Pushover initialisé');
  return true;
}

/**
 * Envoie une notification push
 * @param {Object} options - Options de la notification
 * @param {string} options.title - Titre de la notification
 * @param {string} options.message - Corps du message
 * @param {string} options.sound - Son de notification (siren, pushover, etc.)
 * @param {number} options.priority - Priorité (0=normal, 1=haute, 2=urgente)
 * @param {string} options.url - URL optionnelle
 * @returns {Promise<boolean>}
 */
export async function sendNotification({ title, message, sound = 'siren', priority = 2, url = '' }) {
  if (!pushClient) {
    console.warn('⚠️  Pushover non initialisé, notification ignorée');
    return false;
  }

  const notification = {
    title: title,
    message: message,
    sound: sound,
    priority: priority
  };

  // Pour priorité urgente (2), nécessite retry et expire
  if (priority === 2) {
    notification.retry = 30;   // Réessayer toutes les 30 secondes
    notification.expire = 300; // Expirer après 5 minutes
  }

  if (url) {
    notification.url = url;
  }

  return new Promise((resolve) => {
    pushClient.send(notification, (err, result) => {
      if (err) {
        console.error('❌ Erreur Pushover:', err);
        resolve(false);
      } else {
        console.log('🔔 Notification envoyée:', title);
        resolve(true);
      }
    });
  });
}

/**
 * Envoie une alerte de remplacement
 * @param {Object} details - Détails du remplacement
 * @param {string} details.groupe - Nom du groupe WhatsApp
 * @param {string} details.expediteur - Nom de l'expéditeur
 * @param {string} details.message - Contenu du message
 * @param {Object} config - Configuration des notifications
 * @returns {Promise<boolean>}
 */
export async function alertRemplacement({ groupe, expediteur, message }, config = {}) {
  const title = '🚨 REMPLACEMENT DISPONIBLE';

  // Tronquer le message s'il est trop long
  const messageTronque = message.length > 200
    ? message.substring(0, 200) + '...'
    : message;

  const body = `📍 ${groupe}\n👤 ${expediteur}\n\n${messageTronque}`;

  return sendNotification({
    title: title,
    message: body,
    sound: config.pushover_sound || 'siren',
    priority: config.pushover_priority ?? 2
  });
}

/**
 * Envoie une notification de test
 * @returns {Promise<boolean>}
 */
export async function testNotification() {
  return sendNotification({
    title: '✅ Test WhatsApp Auto-Répondeur',
    message: 'Les notifications fonctionnent correctement!',
    sound: 'pushover',
    priority: 0
  });
}
