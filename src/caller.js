import twilio from 'twilio';

/**
 * Module d'appels téléphoniques Twilio
 * Appelle l'utilisateur si pas de réaction à la notification
 */

let twilioClient = null;
let phoneFrom = null;
let phoneTo = null;

/**
 * Initialise le client Twilio
 * @param {Object} config - Configuration Twilio
 * @param {string} config.accountSid - Account SID Twilio
 * @param {string} config.authToken - Auth Token Twilio
 * @param {string} config.phoneFrom - Numéro Twilio (expéditeur)
 * @param {string} config.phoneTo - Numéro à appeler (destinataire)
 * @returns {boolean}
 */
export function initTwilio({ accountSid, authToken, phoneFrom: from, phoneTo: to }) {
  if (!accountSid || !authToken || !from || !to) {
    console.warn('⚠️  Twilio non configuré (paramètres manquants)');
    return false;
  }

  try {
    twilioClient = twilio(accountSid, authToken);
    phoneFrom = from;
    phoneTo = to;
    console.log('📞 Twilio initialisé');
    return true;
  } catch (error) {
    console.error('❌ Erreur initialisation Twilio:', error);
    return false;
  }
}

/**
 * Passe un appel téléphonique avec message vocal
 * @param {string} message - Message à lire (TTS)
 * @returns {Promise<boolean>}
 */
export async function makeCall(message) {
  if (!twilioClient) {
    console.warn('⚠️  Twilio non initialisé, appel ignoré');
    return false;
  }

  // TwiML pour le message vocal
  const twiml = `
    <Response>
      <Say language="fr-FR" voice="alice">
        ${escapeXml(message)}
      </Say>
      <Pause length="1"/>
      <Say language="fr-FR" voice="alice">
        Je répète.
      </Say>
      <Pause length="1"/>
      <Say language="fr-FR" voice="alice">
        ${escapeXml(message)}
      </Say>
    </Response>
  `.trim();

  try {
    const call = await twilioClient.calls.create({
      twiml: twiml,
      to: phoneTo,
      from: phoneFrom
    });

    console.log('📞 Appel en cours, SID:', call.sid);
    return true;
  } catch (error) {
    console.error('❌ Erreur appel Twilio:', error.message);
    return false;
  }
}

/**
 * Appelle pour une alerte de remplacement
 * @param {Object} details - Détails du remplacement
 * @param {string} details.groupe - Nom du groupe
 * @param {string} details.expediteur - Nom de l'expéditeur
 * @returns {Promise<boolean>}
 */
export async function callForRemplacement({ groupe, expediteur }) {
  const message = `
    Attention! Un remplacement est disponible.
    Message de ${expediteur} dans le groupe ${groupe}.
    Vérifiez votre téléphone immédiatement.
  `.replace(/\s+/g, ' ').trim();

  return makeCall(message);
}

/**
 * Planifie un appel après un délai si pas de confirmation
 * @param {Object} details - Détails du remplacement
 * @param {number} delaySeconds - Délai avant l'appel en secondes
 * @returns {{cancel: Function, promise: Promise}}
 */
export function scheduleCall(details, delaySeconds = 120) {
  let timeoutId = null;
  let cancelled = false;

  const promise = new Promise((resolve) => {
    console.log(`⏰ Appel programmé dans ${delaySeconds} secondes`);

    timeoutId = setTimeout(async () => {
      if (!cancelled) {
        console.log('⏰ Délai écoulé, appel en cours...');
        const success = await callForRemplacement(details);
        resolve(success);
      } else {
        resolve(false);
      }
    }, delaySeconds * 1000);
  });

  const cancel = () => {
    if (timeoutId) {
      clearTimeout(timeoutId);
      cancelled = true;
      console.log('✋ Appel annulé');
    }
  };

  return { cancel, promise };
}

/**
 * Échappe les caractères XML spéciaux
 * @param {string} text - Texte à échapper
 * @returns {string}
 */
function escapeXml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Teste la configuration Twilio avec un appel court
 * @returns {Promise<boolean>}
 */
export async function testCall() {
  const message = 'Ceci est un test du système d\'alerte pour les remplacements. Le système fonctionne correctement.';
  return makeCall(message);
}
