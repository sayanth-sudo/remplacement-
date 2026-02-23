import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { fileURLToPath } from 'url';
import { checkbox, confirm, input, select } from '@inquirer/prompts';

import pkg from 'whatsapp-web.js';
const { Client, LocalAuth } = pkg;
import qrcode from 'qrcode-terminal';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(__dirname, '..', 'config', 'config.yaml');

/**
 * Setup interactif pour configurer l'auto-répondeur
 */

console.log('╔════════════════════════════════════════╗');
console.log('║     Configuration Auto-Répondeur       ║');
console.log('╚════════════════════════════════════════╝\n');

// Charger config existante
let config = {};
try {
  const content = fs.readFileSync(CONFIG_PATH, 'utf8');
  config = parseYaml(content);
} catch (e) {
  console.log('📋 Création d\'une nouvelle configuration...\n');
}

// Client WhatsApp
const client = new Client({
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

// Affiche QR code
client.on('qr', (qr) => {
  console.log('\n📱 Scannez ce QR code avec WhatsApp:');
  console.log('   (WhatsApp > Appareils connectés > Connecter un appareil)\n');
  qrcode.generate(qr, { small: true });
});

client.on('authenticated', () => {
  console.log('🔐 Authentifié!');
});

client.on('ready', async () => {
  console.log('✅ WhatsApp connecté!\n');

  try {
    await runSetup();
  } catch (error) {
    console.error('❌ Erreur:', error.message);
  }

  await client.destroy();
  process.exit(0);
});

async function runSetup() {
  // Récupérer tous les chats
  console.log('📥 Chargement de vos conversations...\n');
  const chats = await client.getChats();

  // Séparer groupes et conversations privées
  const groups = chats.filter(c => c.isGroup);
  const privateChats = chats.filter(c => !c.isGroup && c.name);

  console.log(`📊 Trouvé: ${groups.length} groupes, ${privateChats.length} conversations privées\n`);

  // Demander quoi surveiller
  const chatType = await select({
    message: 'Que voulez-vous surveiller ?',
    choices: [
      { name: `Groupes uniquement (${groups.length})`, value: 'groups' },
      { name: `Conversations privées uniquement (${privateChats.length})`, value: 'private' },
      { name: 'Les deux', value: 'both' }
    ]
  });

  let availableChats = [];
  if (chatType === 'groups') availableChats = groups;
  else if (chatType === 'private') availableChats = privateChats;
  else availableChats = [...groups, ...privateChats];

  // Trier par date du dernier message
  availableChats.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  // Sélection des conversations à surveiller
  const selectedChats = await checkbox({
    message: 'Sélectionnez les conversations à surveiller (Espace pour sélectionner, Entrée pour confirmer):',
    choices: availableChats.map(chat => ({
      name: `${chat.isGroup ? '👥' : '👤'} ${chat.name}`,
      value: chat.name,
      checked: config.groupes_surveilles?.includes(chat.name)
    })),
    pageSize: 15
  });

  if (selectedChats.length === 0) {
    console.log('\n⚠️  Aucune conversation sélectionnée!');
    return;
  }

  console.log(`\n✅ ${selectedChats.length} conversation(s) sélectionnée(s)`);

  // Configuration des filtres
  const configureFilters = await confirm({
    message: 'Voulez-vous configurer les filtres (jours, horaires, mots-clés) ?',
    default: true
  });

  if (configureFilters) {
    // Jours disponibles
    const jours = await checkbox({
      message: 'Jours où vous êtes disponible:',
      choices: [
        { name: 'Lundi', value: 'lundi', checked: config.filtres?.jours_disponibles?.includes('lundi') ?? true },
        { name: 'Mardi', value: 'mardi', checked: config.filtres?.jours_disponibles?.includes('mardi') ?? true },
        { name: 'Mercredi', value: 'mercredi', checked: config.filtres?.jours_disponibles?.includes('mercredi') ?? true },
        { name: 'Jeudi', value: 'jeudi', checked: config.filtres?.jours_disponibles?.includes('jeudi') ?? true },
        { name: 'Vendredi', value: 'vendredi', checked: config.filtres?.jours_disponibles?.includes('vendredi') ?? true },
        { name: 'Samedi', value: 'samedi', checked: config.filtres?.jours_disponibles?.includes('samedi') ?? false },
        { name: 'Dimanche', value: 'dimanche', checked: config.filtres?.jours_disponibles?.includes('dimanche') ?? false }
      ]
    });

    // Horaires
    const heureDebut = await input({
      message: 'Heure de début (ex: 07:00):',
      default: config.filtres?.horaires_acceptes?.[0]?.debut || '07:00'
    });

    const heureFin = await input({
      message: 'Heure de fin (ex: 18:00):',
      default: config.filtres?.horaires_acceptes?.[0]?.fin || '18:00'
    });

    // Mots-clés requis
    const motsRequis = await input({
      message: 'Mots-clés requis (séparés par des virgules):',
      default: config.filtres?.mots_cles_requis?.join(', ') || 'remplacement, suppléance, urgent, disponible'
    });

    // Mots-clés exclus
    const motsExclus = await input({
      message: 'Mots-clés à exclure (séparés par des virgules):',
      default: config.filtres?.mots_cles_exclus?.join(', ') || 'maternelle, samedi, dimanche'
    });

    config.filtres = {
      jours_disponibles: jours,
      horaires_acceptes: [{ debut: heureDebut, fin: heureFin }],
      mots_cles_requis: motsRequis.split(',').map(m => m.trim()).filter(m => m),
      mots_cles_exclus: motsExclus.split(',').map(m => m.trim()).filter(m => m)
    };
  }

  // Message de réponse
  const reponse = await input({
    message: 'Message de réponse automatique:',
    default: config.reponse_automatique || 'Bonjour, je suis disponible et intéressé(e) par ce remplacement !'
  });

  // Construire la config finale
  config.groupes_surveilles = selectedChats;
  config.reponse_automatique = reponse;

  if (!config.notifications) {
    config.notifications = {
      pushover_sound: 'siren',
      pushover_priority: 2
    };
  }

  // Sauvegarder
  const yamlContent = stringifyYaml(config, { lineWidth: 0 });
  fs.writeFileSync(CONFIG_PATH, yamlContent);

  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('✅ Configuration sauvegardée!');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('\n📋 Résumé:');
  console.log(`   Conversations surveillées: ${selectedChats.length}`);
  selectedChats.forEach(name => console.log(`   - ${name}`));
  console.log(`\n   Réponse: "${reponse}"`);
  console.log('\n🚀 Pour démarrer: npm start\n');
}

// Lancer
console.log('🚀 Connexion à WhatsApp...\n');
client.initialize();
