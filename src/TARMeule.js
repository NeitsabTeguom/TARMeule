const UDPManager = require('./UDPManager');
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

/**
 * Classe principale du bus de données pour le projet TARMeule.
 * Gère le cache en RAM, les souscriptions, les topics et la synchronisation.
 */
class TARMeule {
  constructor(configPath) {
    this.config = this.loadConfig(configPath);
    this.cache = {
      souscriptions: new Map(), // { uuid: { ip, port, topics } }
      topics: new Map(),         // { uuid: { nom, versionActuelle, structure, date } }
    };
    this.udpManager = new UDPManager(this.config, this);
    this.loadSouscriptions();
    this.loadTopics();
  }

  /**
   * Charge la configuration depuis config.json.
   */
  loadConfig(configPath) {
    const config = JSON.parse(fs.readFileSync(path.join(configPath, 'config.json'), 'utf8'));
    if (!config.encryptionKey) config.encryptionKey = null;
    return config;
  }

  /**
   * Charge les souscriptions depuis les fichiers.
   */
  loadSouscriptions() {
    const dir = path.join(this.config.sharedDir, 'souscriptions');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.readdirSync(dir).forEach(file => {
      const uuid = path.basename(file, '.json');
      const data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      this.cache.souscriptions.set(uuid, data);
    });
  }

  /**
   * Charge les topics depuis les fichiers.
   */
  loadTopics() {
    const dir = path.join(this.config.sharedDir, 'topics');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.readdirSync(dir).forEach(file => {
      const uuid = path.basename(file, '.json');
      const topic = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      this.cache.topics.set(uuid, {
        nom: topic.nom,
        versionActuelle: topic.versionActuelle,
        structure: topic.versions[topic.versionActuelle].structure,
        date: topic.versions[topic.versionActuelle].date
      });
    });
  }

  /**
   * Crée ou met à jour un topic.
   * @param {string} uuid - UUID du topic (généré si absent).
   * @param {string} nom - Nom du topic.
   * @param {number} version - Numéro de version.
   * @param {object} structure - Structure du topic.
   * @param {string} description - Description de la version.
   * @return {string} - UUID du topic.
   */
  upsertTopic(uuid, nom, version, structure, description = "") {
    // Rechercher un topic existant avec le même nom dans le cache
    let existingTopic = null;
    for (const [topicUuid, topic] of this.cache.topics) {
      if (topic.nom === nom) {
        existingTopic = { uuid: topicUuid, ...topic };
        break;
      }
    }

    // Si un topic avec le même nom existe, utiliser son UUID
    if (existingTopic) {
      uuid = existingTopic.uuid; // Utiliser l'UUID du topic existant
    } else if (!uuid) {
      // Sinon, générer un nouvel UUID si aucun n'est fourni
      uuid = uuidv4();
      version = 1; // Réinitialiser la version à 1 pour un nouveau topic
    }
    
    const topicFilePath = path.join(this.config.sharedDir, 'topics', `${uuid}.json`);
    let topic = { nom, versions: {} };
    
    // Charger le topic existant si le fichier existe
    if (fs.existsSync(topicFilePath)) {
      topic = JSON.parse(fs.readFileSync(topicFilePath, 'utf8'));
    }
    
    // Mettre à jour les informations du topic
    topic.nom = nom;
    topic.versions[version] = { structure, date: new Date().toISOString(), description };
    topic.versionActuelle = version;
    
    // Sauvegarder le fichier du topic
    fs.writeFileSync(topicFilePath, JSON.stringify(topic, null, 2));
    // Mettre à jour le cache
    this.cache.topics.set(uuid, {
      nom,
      versionActuelle: version,
      structure,
      date: new Date().toISOString()
    });
    // Notifier les autres serveurs de la mise à jour
    this.udpManager.notifySynchronization('topic', uuid);
    return uuid;
  }

  /**
   * Crée ou met à jour une souscription.
   * @param {object} data - Données de la souscription ({ ip, port, topics }).
   * @return {string} - UUID de la souscription.
   */
  upsertSouscription(data) {
    // Vérifier si une souscription avec la même IP et le même port existe déjà dans le cache
    let existingSouscriptionUuid = null;
    for (const [uuid, souscription] of this.cache.souscriptions) {
      if (souscription.ip === data.ip && souscription.port === data.port) {
        existingSouscriptionUuid = uuid;
        break;
      }
    }

    // Si une souscription existe déjà, utiliser son UUID
    let uuid;
    if (existingSouscriptionUuid) {
      uuid = existingSouscriptionUuid;
    } else {
      // Sinon, générer un nouvel UUID
      uuid = uuidv4();
    }

    // Sauvegarder la souscription dans un fichier
    const dir = path.join(this.config.sharedDir, 'souscriptions');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${uuid}.json`), JSON.stringify(data, null, 2));

    // Mettre à jour le cache
    this.cache.souscriptions.set(uuid, data);

    // Notifier les autres serveurs de la mise à jour
    this.udpManager.notifySynchronization('souscription', uuid);
    return uuid;
  }

  /**
   * Envoie un message.
   * @param {object} topicRef - Référence du topic (UUID + version).
   * @param {object} data - Données du message.
   */
  sendMessage(topicRef, data) {
    this.udpManager.sendWithAck(topicRef, data);
  }

  /**
   * Recharge un topic depuis le fichier.
   * @param {string} uuid - UUID du topic.
   */
  reloadTopic(uuid) {
    const topicFilePath = path.join(this.config.sharedDir, 'topics', `${uuid}.json`);
    if (fs.existsSync(topicFilePath)) {
      const topic = JSON.parse(fs.readFileSync(topicFilePath, 'utf8'));
      this.cache.topics.set(uuid, {
        nom: topic.nom,
        versionActuelle: topic.versionActuelle,
        structure: topic.versions[topic.versionActuelle].structure,
        date: topic.versions[topic.versionActuelle].date
      });
    }
  }

  /**
   * Recharge une souscription depuis le fichier.
   * @param {string} uuid - UUID de la souscription.
   */
  reloadSouscription(uuid) {
    const souscriptionFilePath = path.join(this.config.sharedDir, 'souscriptions', `${uuid}.json`);
    if (fs.existsSync(souscriptionFilePath)) {
      const souscription = JSON.parse(fs.readFileSync(souscriptionFilePath, 'utf8'));
      this.cache.souscriptions.set(uuid, souscription);
    }
  }

  /**
   * Écoute les messages entrants.
   * @param {function} callback - Fonction de rappel.
   */
  onMessageReceived(callback) {
    this.udpManager.on('message', callback);
  }

  /**
   * Écoute les timeouts.
   * @param {function} callback - Fonction de rappel.
   */
  onTimeout(callback) {
    this.udpManager.on('timeout', callback);
  }
}

module.exports = TARMeule;

