# WhatsApp Auto-Répondeur pour Remplacements Scolaires

Automatise les réponses aux offres de remplacement scolaire sur WhatsApp pour être plus rapide que les autres candidats.

## Fonctionnalités

- **Surveillance 24/7** des groupes WhatsApp configurés
- **Filtrage intelligent** par jour, horaire et mots-clés
- **Réponse automatique** instantanée
- **Notification push** via Pushover (alarme forte)
- **Appel téléphonique** via Twilio si pas de réaction

## Prérequis

- Node.js 18+
- Compte Pushover (~5€ une fois) : https://pushover.net
- Compte Twilio (gratuit + ~0.01€/appel) : https://twilio.com

## Installation locale

```bash
# Cloner et installer
cd whatsappremplacement
npm install

# Configurer
cp .env.example .env
# Éditer .env avec vos clés API

# Éditer config/config.yaml avec vos groupes et filtres

# Lancer
npm start
```

Au premier lancement, scannez le QR code avec WhatsApp (Appareils connectés > Connecter un appareil).

## Configuration

### Fichier `.env`

```bash
# Pushover
PUSHOVER_USER=votre_user_key
PUSHOVER_TOKEN=votre_app_token

# Twilio
TWILIO_ACCOUNT_SID=votre_account_sid
TWILIO_AUTH_TOKEN=votre_auth_token
TWILIO_PHONE_FROM=+1234567890    # Numéro Twilio
TWILIO_PHONE_TO=+33612345678     # Votre numéro

# Délai avant appel (secondes)
CALL_DELAY_SECONDS=120
```

### Fichier `config/config.yaml`

```yaml
groupes_surveilles:
  - "Remplacements Collège Victor Hugo"
  - "Suppléances Lycée Pasteur"

filtres:
  jours_disponibles: [lundi, mardi, mercredi, jeudi, vendredi]
  horaires_acceptes:
    - debut: "07:00"
      fin: "18:00"
  mots_cles_requis: [remplacement, suppléance, urgent]
  mots_cles_exclus: [maternelle, samedi]

reponse_automatique: "Bonjour, je suis disponible !"
```

## Déploiement Oracle Cloud (Gratuit)

### 1. Créer une instance

1. Créer un compte sur https://cloud.oracle.com (toujours gratuit)
2. Compute > Instances > Create Instance
3. Choisir "Always Free" (VM.Standard.E2.1.Micro)
4. OS: Ubuntu 22.04
5. Télécharger la clé SSH

### 2. Se connecter

```bash
ssh -i votre_cle.key ubuntu@IP_INSTANCE
```

### 3. Installer les dépendances

```bash
# Node.js 20
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs

# Chrome headless (pour whatsapp-web.js)
sudo apt-get install -y chromium-browser

# Votre projet
git clone https://github.com/VOTRE_REPO/whatsappremplacement.git
cd whatsappremplacement
npm install
```

### 4. Configurer

```bash
cp .env.example .env
nano .env  # Ajouter vos clés

nano config/config.yaml  # Configurer groupes et filtres
```

### 5. Premier lancement (QR code)

```bash
npm start
# Scanner le QR code avec votre téléphone
# Ctrl+C après connexion réussie
```

### 6. Service systemd (24/7)

```bash
sudo nano /etc/systemd/system/whatsapp-remplacement.service
```

Contenu:

```ini
[Unit]
Description=WhatsApp Auto-Répondeur Remplacements
After=network.target

[Service]
Type=simple
User=ubuntu
WorkingDirectory=/home/ubuntu/whatsappremplacement
ExecStart=/usr/bin/node src/index.js
Restart=always
RestartSec=10
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

Activer:

```bash
sudo systemctl daemon-reload
sudo systemctl enable whatsapp-remplacement
sudo systemctl start whatsapp-remplacement

# Voir les logs
sudo journalctl -u whatsapp-remplacement -f
```

## Dépannage

### QR code ne s'affiche pas sur serveur distant

Utilisez le transfert de port SSH:
```bash
# Pas nécessaire avec cette version (QR en terminal)
```

### Déconnexion WhatsApp

La session reste active ~14 jours sans le téléphone. Le service se reconnecte automatiquement si déconnexion temporaire.

Si déconnexion définitive:
```bash
# Supprimer la session
rm -rf .wwebjs_auth

# Relancer et rescanner
sudo systemctl restart whatsapp-remplacement
sudo journalctl -u whatsapp-remplacement -f
```

### Chromium ne se lance pas

```bash
# Installer les dépendances manquantes
sudo apt-get install -y \
  libnss3 libatk1.0-0 libatk-bridge2.0-0 \
  libcups2 libdrm2 libxkbcommon0 libxcomposite1 \
  libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2
```

## Licence

MIT
