# 🚚 LATIF Tracking API

API de suivi de commande en temps réel pour LATIF Cosmos.

## 🚀 Déploiement sur Railway (5 minutes)

### Étape 1 : Créer un compte Railway
1. Va sur [railway.app](https://railway.app)
2. Clique sur **"Start a New Project"**
3. Connecte-toi avec **GitHub**

### Étape 2 : Créer le projet
1. Clique sur **"New Project"**
2. Sélectionne **"Deploy from GitHub repo"**
3. Autorise Railway à accéder à ton GitHub
4. Sélectionne ce repository

### Étape 3 : Ajouter la base de données
1. Dans ton projet Railway, clique sur **"+ New"**
2. Sélectionne **"Database"** → **"MySQL"**
3. Railway crée automatiquement la base de données
4. Les variables d'environnement sont ajoutées automatiquement !

### Étape 4 : Configurer les variables
1. Clique sur ton service (pas la BDD)
2. Va dans l'onglet **"Variables"**
3. Ajoute :
   ```
   ALLOWED_ORIGINS=https://latifcosmos.com,https://www.latifcosmos.com
   ```

### Étape 5 : Déployer
1. Railway déploie automatiquement !
2. Clique sur **"Settings"** → **"Generate Domain"**
3. Tu obtiens une URL comme : `latif-tracking-api.up.railway.app`

---

## 📡 Endpoints API

### Suivi de commande
```
GET /api/tracking/:orderNumber
```
Retourne les infos de suivi d'une commande.

### Position livreur (temps réel)
```
GET /api/tracking/:orderId/location
```
Retourne la position GPS du livreur.

### Mise à jour position livreur
```
POST /api/driver/location
Body: { driver_id, lat, lng }
```

### Créer une commande
```
POST /api/orders
Body: { customer_name, address, city, postal_code, ... }
```

### Mettre à jour statut
```
PUT /api/orders/:orderNumber/status
Body: { status: "delivered" }
```

### Webhook Shopify
```
POST /api/shopify/webhook
```

---

## 🔧 Intégration Shopify

### 1. Ajouter le webhook
1. Va dans **Shopify Admin** → **Paramètres** → **Notifications**
2. Descends jusqu'à **Webhooks**
3. Clique **"Créer un webhook"**
4. Configure :
   - **Événement** : Création de commande
   - **URL** : `https://ton-api.up.railway.app/api/shopify/webhook`
   - **Format** : JSON

### 2. Ajouter la page de suivi
1. Va dans **Boutique en ligne** → **Pages**
2. Crée une nouvelle page "Suivre ma commande"
3. Dans le HTML personnalisé, colle le code du frontend

---

## 🧪 Tester l'API

```bash
# Health check
curl https://ton-api.up.railway.app/

# Suivi commande (mode demo)
curl https://ton-api.up.railway.app/api/tracking/CMD-2025-1234
```

---

## 📱 App Livreur

L'app mobile du livreur doit envoyer sa position :

```javascript
// Toutes les 30 secondes
navigator.geolocation.watchPosition((pos) => {
  fetch('https://ton-api.up.railway.app/api/driver/location', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      driver_id: 1,
      lat: pos.coords.latitude,
      lng: pos.coords.longitude
    })
  });
});
```

---

## 💰 Coûts Railway

- **Gratuit** : $5 de crédit/mois (suffisant pour commencer)
- **Hobby** : $5/mois (plus de ressources)
- **Pro** : $20/mois (pour production)

---

## 🆘 Support

Des questions ? Contacte-moi !
