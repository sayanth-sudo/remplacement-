/**
 * Module de filtrage des messages
 * Vérifie si un message correspond aux critères configurés
 */

// Mapping des jours français vers les indices JavaScript (0 = dimanche)
const JOURS_MAP = {
  'dimanche': 0,
  'lundi': 1,
  'mardi': 2,
  'mercredi': 3,
  'jeudi': 4,
  'vendredi': 5,
  'samedi': 6
};

/**
 * Vérifie si le jour actuel est dans la liste des jours disponibles
 * @param {string[]} joursDisponibles - Liste des jours (ex: ["lundi", "mardi"])
 * @returns {boolean}
 */
export function checkJour(joursDisponibles) {
  if (!joursDisponibles || joursDisponibles.length === 0) {
    return true; // Pas de filtre = tous les jours OK
  }

  const aujourdHui = new Date().getDay();
  const joursIndices = joursDisponibles.map(j => JOURS_MAP[j.toLowerCase()]);

  return joursIndices.includes(aujourdHui);
}

/**
 * Vérifie si l'heure actuelle est dans une des plages horaires acceptées
 * @param {Array<{debut: string, fin: string}>} horaires - Plages horaires
 * @returns {boolean}
 */
export function checkHoraire(horaires) {
  if (!horaires || horaires.length === 0) {
    return true; // Pas de filtre = toutes les heures OK
  }

  const maintenant = new Date();
  const heureActuelle = maintenant.getHours() * 60 + maintenant.getMinutes();

  return horaires.some(plage => {
    const [debutH, debutM] = plage.debut.split(':').map(Number);
    const [finH, finM] = plage.fin.split(':').map(Number);

    const debut = debutH * 60 + debutM;
    const fin = finH * 60 + finM;

    return heureActuelle >= debut && heureActuelle <= fin;
  });
}

/**
 * Vérifie si le message contient au moins un mot-clé requis
 * @param {string} message - Contenu du message
 * @param {string[]} motsCles - Liste des mots-clés requis
 * @returns {boolean}
 */
export function checkMotsClesRequis(message, motsCles) {
  if (!motsCles || motsCles.length === 0) {
    return true; // Pas de filtre = tous les messages OK
  }

  const messageLower = message.toLowerCase();
  return motsCles.some(mot => messageLower.includes(mot.toLowerCase()));
}

/**
 * Vérifie si le message contient un mot-clé exclu
 * @param {string} message - Contenu du message
 * @param {string[]} motsCles - Liste des mots-clés exclus
 * @returns {boolean} - true si le message est OK (pas de mot exclu)
 */
export function checkMotsClesExclus(message, motsCles) {
  if (!motsCles || motsCles.length === 0) {
    return true; // Pas de filtre = tous les messages OK
  }

  const messageLower = message.toLowerCase();
  return !motsCles.some(mot => messageLower.includes(mot.toLowerCase()));
}

/**
 * Vérifie si un message correspond à tous les critères de filtrage
 * @param {string} message - Contenu du message
 * @param {Object} filtres - Configuration des filtres
 * @returns {{match: boolean, raison: string|null}}
 */
export function filterMessage(message, filtres) {
  // Vérification du jour
  if (!checkJour(filtres.jours_disponibles)) {
    const jourActuel = Object.keys(JOURS_MAP).find(
      j => JOURS_MAP[j] === new Date().getDay()
    );
    return {
      match: false,
      raison: `Jour non disponible (${jourActuel})`
    };
  }

  // Vérification de l'horaire
  if (!checkHoraire(filtres.horaires_acceptes)) {
    const heure = new Date().toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit'
    });
    return {
      match: false,
      raison: `Horaire non accepté (${heure})`
    };
  }

  // Vérification des mots-clés requis
  if (!checkMotsClesRequis(message, filtres.mots_cles_requis)) {
    return {
      match: false,
      raison: 'Aucun mot-clé requis trouvé'
    };
  }

  // Vérification des mots-clés exclus
  if (!checkMotsClesExclus(message, filtres.mots_cles_exclus)) {
    const motExclu = filtres.mots_cles_exclus.find(
      mot => message.toLowerCase().includes(mot.toLowerCase())
    );
    return {
      match: false,
      raison: `Mot-clé exclu trouvé: "${motExclu}"`
    };
  }

  return { match: true, raison: null };
}

/**
 * Extrait les informations clés d'un message de remplacement
 * @param {string} message - Contenu du message
 * @returns {Object} - Informations extraites
 */
export function extractInfo(message) {
  const info = {
    date: null,
    heure: null,
    lieu: null,
    matiere: null
  };

  // Patterns de date (ex: "15/03", "15 mars", "demain", "lundi")
  const datePatterns = [
    /(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/,
    /(\d{1,2}\s+(?:janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre))/i,
    /(demain|aujourd'hui|lundi|mardi|mercredi|jeudi|vendredi)/i
  ];

  for (const pattern of datePatterns) {
    const match = message.match(pattern);
    if (match) {
      info.date = match[1];
      break;
    }
  }

  // Pattern d'heure (ex: "8h", "8h30", "08:30")
  const heureMatch = message.match(/(\d{1,2}[h:]\d{0,2})/i);
  if (heureMatch) {
    info.heure = heureMatch[1];
  }

  return info;
}
