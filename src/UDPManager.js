const dgram = require('dgram');
const os = require('os');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');

/**
 * Gère les communications UDP, les ACK, et la mémoire des UUIDs pour le projet TARMeule.
 */
class UDPManager {
  constructor(config, bus) {
    this.config = config;
    this.bus = bus;
    this.socket = dgram.createSocket('udp4');
    this.pendingMessages = new Map(); // Messages en attente d'ACK
    this.receivedMessageUUIDs = {};   // Mémoire temporaire des UUIDs reçus
    this.listeners = {};              // Écouteurs d'événements
    this.localIP = this.getLocalIP(); // Récupérer l'adresse IP locale
    this.localPort = this.config.port; // Utiliser le port configuré
    this.setupSocket();
    this.setupCleanupTimer(); // Nettoyage périodique des UUIDs expirés
  }

  /**
   * Nettoie les UUIDs expirés toutes les 5 secondes.
   */
  setupCleanupTimer() {
    setInterval(() => {
      const now = Date.now();
      Object.keys(this.receivedMessageUUIDs).forEach(uuid => {
        if (this.receivedMessageUUIDs[uuid] < now) {
          delete this.receivedMessageUUIDs[uuid];
        }
      });
    }, 5000);
  }

  /**
   * Calcule la durée de mémorisation d'un UUID.
   * @return {number} - Durée en millisecondes.
   */
  getUUIDExpirationDelay() {
    return this.config.ackTimeout * this.config.maxRetries * 1.5;
  }

  /**
   * Vérifie si un message a déjà été reçu.
   * @param {string} messageId - UUID du message.
   * @return {boolean} - Vrai si le message est déjà en mémoire.
   */
  isMessageAlreadyReceived(messageId) {
    const now = Date.now();
    const expirationTime = this.receivedMessageUUIDs[messageId];
    return expirationTime && expirationTime > now;
  }

  /**
   * Ajoute un UUID à la mémoire temporaire.
   * @param {string} messageId - UUID du message.
   */
  addReceivedMessageUUID(messageId) {
    this.receivedMessageUUIDs[messageId] = Date.now() + this.getUUIDExpirationDelay();
  }

  /**
   * Gère un message entrant.
   * @param {Buffer} msg - Message UDP reçu.
   * @param {object} rinfo - Informations sur l'expéditeur.
   */
  handleIncomingMessage(msg, rinfo) {
    try {
      const data = this.decryptMessage(msg);
      if (data.type === 'ACK') {
        this.handleAck(data.messageId);
      } else if (data.type === 'SYNCHRONIZATION') {
        this.handleSynchronization(data);
      } else if (data.type === 'MESSAGE') {
        // Vérifie si le message a déjà été reçu
        if (this.isMessageAlreadyReceived(data.messageId)) {
          console.log(`[Ignoré] Message dupliqué: ${data.messageId}`);
          return;
        }
        // Ajoute l'UUID à la mémoire temporaire
        this.addReceivedMessageUUID(data.messageId);
        // Envoie un ACK pour confirmer la réception
        this.sendAck(data.messageId, rinfo);
        // Émet l'événement 'message'
        this.emit('message', data);
      }
    } catch (e) {
      console.error('Erreur de parsing:', e);
    }
  }

  /**
   * Envoie un ACK pour un message reçu.
   * @param {string} messageId - UUID du message.
   * @param {object} rinfo - Informations sur l'expéditeur.
   */
  sendAck(messageId, rinfo) {
    const ackMessage = {
      type: 'ACK',
      messageId: messageId,
      timestamp: Date.now()
    };
    this.socket.send(
      JSON.stringify(ackMessage),
      rinfo.port,
      rinfo.address
    );
  }

  /**
   * Configure le socket UDP.
   */
  setupSocket() {
    this.socket.on('message', (msg, rinfo) => {
      try {
        this.handleIncomingMessage(msg, rinfo);
      } catch (e) {
        console.error('[Erreur] Dans handleIncomingMessage:', e);
      }
    });

    this.socket.on('listening', () => {
      console.log(`[UDP] Serveur démarré sur ${this.localIP}:${this.localPort}`);
    });

    this.socket.on('error', (err) => {
      console.error(`[Erreur UDP] ${err.message}`);
    });

    this.socket.bind(this.config.port);
  }
  
  /**
   * Récupère l'adresse IP locale de la machine.
   * @return {string} - Adresse IP locale.
   */
  getLocalIP() {
    const networkInterfaces = os.networkInterfaces();
    let localIP = null;

    // Parcourir les interfaces réseau
    for (const interfaceName in networkInterfaces) {
      const interfaces = networkInterfaces[interfaceName];
      for (const iface of interfaces) {
        // Ignorer les adresses internes (loopback) et IPv6
        if (iface.internal || iface.family !== 'IPv4') {
          continue;
        }
        // Prendre la première adresse IPv4 non interne
        localIP = iface.address;
        break;
      }
      if (localIP) break;
    }

    if (!localIP) {
      console.error('[Erreur] Impossible de trouver une adresse IP locale.');
    }

    return localIP;
  }

  /**
   * Chiffre un message.
   * @param {object} message - Message à chiffrer.
   * @return {string} - Message chiffré.
   */
  encryptMessage(message) {
    if (!this.config.encryptionKey) return JSON.stringify(message);
    const cipher = crypto.createCipheriv('aes-256-cbc', this.config.encryptionKey, Buffer.alloc(16, 0));
    return cipher.update(message, 'utf8', 'hex') + cipher.final('hex');
  }

  /**
   * Déchiffre un message.
   * @param {string} encrypted - Message chiffré.
   * @return {object} - Message déchiffré.
   */
  decryptMessage(encrypted) {
    if (!this.config.encryptionKey) return JSON.parse(encrypted);
    const decipher = crypto.createDecipheriv('aes-256-cbc', this.config.encryptionKey, Buffer.alloc(16, 0));
    return decipher.update(encrypted, 'hex', 'utf8') + decipher.final('utf8');
  }

  /**
   * Envoie un message avec ACK.
   * @param {object} topicRef - Référence du topic.
   * @param {object} data - Données du message.
   */
  sendWithAck(topicRef, data) {
    const messageId = uuidv4();
    const payload = { messageId, type: 'MESSAGE', topic: topicRef, data, timestamp: Date.now() };
    this.pendingMessages.set(messageId, {
      payload,
      retries: 0,
      timeout: setTimeout(() => this.retryMessage(messageId), this.config.ackTimeout),
    });
    this.broadcast(payload);
  }

  /**
   * Réessaie l'envoi d'un message.
   * @param {string} messageId - UUID du message.
   */
  retryMessage(messageId) {
    const entry = this.pendingMessages.get(messageId);
    if (!entry) return;
    if (entry.retries >= this.config.maxRetries) {
      this.pendingMessages.delete(messageId);
      this.emit('timeout', messageId);
      return;
    }
    entry.retries++;
    this.broadcast(entry.payload);
    entry.timeout = setTimeout(() => this.retryMessage(messageId), this.config.ackTimeout);
  }

  /**
   * Gère un ACK reçu.
   * @param {string} messageId - UUID du message acquitté.
   */
  handleAck(messageId) {
    const entry = this.pendingMessages.get(messageId);
    if (entry) {
      clearTimeout(entry.timeout);
      this.pendingMessages.delete(messageId);
    }
  }

  /**
   * Diffuse un message à tous les souscripteurs.
   * @param {object} payload - Message à diffuser.
   * @param {boolean} [expectMe=false] - Si vrai, exclut le serveur local dans la diffusion.
   */
  broadcast(payload, expectMe = false) {
    const encrypted = this.encryptMessage(payload);

    if (!this.localIP) {
      console.error('[Erreur] Adresse IP locale non disponible.');
      return;
    }

    let souscriptions;

    // Si le payload n'a pas de topic, envoyer à tous les souscripteurs
    if (!payload.topic) {
      souscriptions = Array.from(this.bus.cache.souscriptions.values())
        .filter(s => !expectMe || !(s.ip === this.localIP && s.port === this.localPort)); // Exclure soi-même sauf si expectMe est vrai
    }
    // Sinon, envoyer uniquement aux souscripteurs du topic
    else {
      const topic = this.bus.cache.topics.get(payload.topic.uuid);
      if (!topic) {
        console.error(`[Erreur] Topic introuvable: ${payload.topic.uuid}`);
        return;
      }
      souscriptions = Array.from(this.bus.cache.souscriptions.values())
        .filter(s => s.topics.includes(topic.nom) && (!expectMe || !(s.ip === this.localIP && s.port === this.localPort)));
    }

    // Envoyer le message chiffré à chaque souscripteur concerné
    souscriptions.forEach(({ ip, port }) => {
      this.socket.send(
        encrypted,
        port,
        ip,
        (err) => {
          if (err) console.error(`[Erreur] Échec de l'envoi à ${ip}:${port}:`, err);
        }
      );
    });
  }

  /**
   * Notifie une synchronisation.
   * @param {string} entityType - Type d'entité ('topic' ou 'souscription').
   * @param {string} uuid - UUID de l'entité.
   */
  notifySynchronization(entityType, uuid) {
    const notification = { type: 'SYNCHRONIZATION', entityType, uuid, timestamp: Date.now() };
    this.broadcast(notification, true);
  }

  /**
   * Gère une notification de synchronisation.
   * @param {object} notification - Notification reçue.
   */
  handleSynchronization(notification) {
    if (notification.entityType === 'topic') {
      this.bus.reloadTopic(notification.uuid);
    } else if (notification.entityType === 'souscription') {
      this.bus.reloadSouscription(notification.uuid);
    }
  }

  /**
   * Émet un événement.
   * @param {string} event - Nom de l'événement.
   * @param {*} data - Données de l'événement.
   */
  emit(event, data) {
    if (this.listeners[event]) {
      this.listeners[event].forEach(callback => callback(data));
    }
  }

  /**
   * Ajoute un écouteur d'événement.
   * @param {string} event - Nom de l'événement.
   * @param {function} callback - Fonction de rappel.
   */
  on(event, callback) {
    if (!this.listeners[event]) this.listeners[event] = [];
    this.listeners[event].push(callback);
  }
}

module.exports = UDPManager;

