const TARMeule = require('./src/TARMeule');

// Initialiser le bus
const bus = new TARMeule('./config');

// Écouter les messages entrants
bus.onMessageReceived(message => {
  console.log('[Message reçu]', message);
});

// Écouter les timeouts
bus.onTimeout(messageId => {
  console.error('[Timeout]', messageId);
});

// Exemple : Créer un topic
const topicUuid = bus.upsertTopic(
  null,
  "temperature",
  1,
  { valeur: "number", unite: "string" },
  "Version initiale"
);

// Exemple : Créer une souscription
const souscriptionUuid = bus.upsertSouscription({
  ip: '192.168.1.143',
  port: 5000,
  topics: ['temperature']
});

for (let i = 0; i < 10000; i++) {
// Exemple : Envoyer un message
bus.sendMessage(
  { uuid: topicUuid, version: 1 },
  { valeur: 25, unite: 'C' }
);
}
