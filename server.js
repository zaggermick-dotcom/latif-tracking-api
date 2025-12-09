/**
 * =====================================================
 * LATIF TRACKING API
 * Système de suivi de commande en temps réel
 * =====================================================
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const mysql = require('mysql2/promise');

const app = express();
const PORT = process.env.PORT || 3000;

// =====================================================
// MIDDLEWARE
// =====================================================
app.use(helmet());
app.use(cors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') || '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json());

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // 100 requêtes par IP
  message: { error: 'Trop de requêtes, réessayez plus tard' }
});
app.use('/api/', limiter);

// =====================================================
// DATABASE CONNECTION
// =====================================================
let pool;

async function initDatabase() {
  try {
    pool = mysql.createPool({
      host: process.env.MYSQL_HOST || 'localhost',
      port: process.env.MYSQL_PORT || 3306,
      user: process.env.MYSQL_USER || 'root',
      password: process.env.MYSQL_PASSWORD || '',
      database: process.env.MYSQL_DATABASE || 'latif_tracking',
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0
    });

    // Test connection
    const connection = await pool.getConnection();
    console.log('✅ Base de données connectée');
    connection.release();

    // Créer les tables si elles n'existent pas
    await createTables();

  } catch (error) {
    console.error('❌ Erreur connexion BDD:', error.message);
    // En mode dev, continuer sans BDD
    if (process.env.NODE_ENV !== 'production') {
      console.log('⚠️ Mode DEMO activé (sans base de données)');
    }
  }
}

async function createTables() {
  const queries = [
    `CREATE TABLE IF NOT EXISTS customers (
      id INT PRIMARY KEY AUTO_INCREMENT,
      name VARCHAR(255) NOT NULL,
      email VARCHAR(255),
      phone VARCHAR(50),
      address TEXT,
      city VARCHAR(100),
      postal_code VARCHAR(20),
      country VARCHAR(100) DEFAULT 'France',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS drivers (
      id INT PRIMARY KEY AUTO_INCREMENT,
      name VARCHAR(255) NOT NULL,
      phone VARCHAR(50),
      vehicle VARCHAR(100),
      license_plate VARCHAR(20),
      current_lat DECIMAL(10, 8),
      current_lng DECIMAL(11, 8),
      last_update TIMESTAMP,
      active BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS orders (
      id INT PRIMARY KEY AUTO_INCREMENT,
      order_number VARCHAR(50) UNIQUE NOT NULL,
      shopify_order_id VARCHAR(100),
      customer_id INT,
      driver_id INT,
      status ENUM('pending', 'confirmed', 'preparing', 'shipped', 'in_transit', 'out_for_delivery', 'delivered', 'failed', 'cancelled') DEFAULT 'pending',
      carrier VARCHAR(100) DEFAULT 'Colissimo',
      tracking_number VARCHAR(100),
      dest_lat DECIMAL(10, 8),
      dest_lng DECIMAL(11, 8),
      estimated_delivery DATE,
      delivered_at TIMESTAMP NULL,
      notes TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
      FOREIGN KEY (driver_id) REFERENCES drivers(id) ON DELETE SET NULL
    )`,
    `CREATE TABLE IF NOT EXISTS order_events (
      id INT PRIMARY KEY AUTO_INCREMENT,
      order_id INT NOT NULL,
      title VARCHAR(255) NOT NULL,
      description TEXT,
      location VARCHAR(255),
      completed BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    )`
  ];

  for (const query of queries) {
    await pool.execute(query);
  }
  console.log('✅ Tables créées/vérifiées');
}

// =====================================================
// DONNÉES DEMO (quand pas de BDD)
// =====================================================
function getDemoData(orderNumber) {
  const now = new Date();
  const yesterday = new Date(now - 24 * 60 * 60 * 1000);
  
  return {
    order_id: '12345',
    order_number: orderNumber.toUpperCase(),
    status: 'out_for_delivery',
    customer_name: 'Client LATIF',
    delivery_address: '15 Rue de la Paix, 75002 Paris',
    carrier: 'Colissimo Express',
    tracking_number: '6A' + Math.random().toString().slice(2, 13),
    estimated_delivery: now.toISOString().split('T')[0],
    destination_coords: [48.8680, 2.3320],
    driver_coords: [48.8550, 2.3400],
    driver: {
      name: 'Matthieu D.',
      phone: '+33 6 12 34 56 78',
      vehicle: 'Renault Kangoo',
      license_plate: 'AB-123-CD'
    },
    events: [
      { title: 'Commande confirmée', timestamp: yesterday.toISOString(), completed: true },
      { title: 'En préparation', timestamp: new Date(yesterday.getTime() + 4 * 3600000).toISOString(), completed: true },
      { title: 'Expédiée', timestamp: new Date(yesterday.getTime() + 8 * 3600000).toISOString(), completed: true },
      { title: 'En transit', timestamp: new Date(now.getTime() - 6 * 3600000).toISOString(), completed: true },
      { title: 'En livraison', timestamp: new Date(now.getTime() - 1 * 3600000).toISOString(), completed: false },
      { title: 'Livré', timestamp: null, completed: false }
    ]
  };
}

// =====================================================
// API ROUTES
// =====================================================

// Health check
app.get('/', (req, res) => {
  res.json({ 
    status: 'ok', 
    service: 'LATIF Tracking API',
    version: '1.0.0',
    timestamp: new Date().toISOString()
  });
});

app.get('/health', (req, res) => {
  res.json({ status: 'healthy' });
});

// =====================================================
// GET /api/tracking/:orderNumber
// Récupérer les infos de suivi d'une commande
// =====================================================
app.get('/api/tracking/:orderNumber', async (req, res) => {
  try {
    const { orderNumber } = req.params;

    if (!orderNumber || orderNumber.length < 3) {
      return res.status(400).json({ error: 'Numéro de commande invalide' });
    }

    // Si pas de pool (mode demo)
    if (!pool) {
      return res.json(getDemoData(orderNumber));
    }

    // Rechercher la commande
    const [orders] = await pool.execute(
      `SELECT o.*, 
              c.name as customer_name, c.email as customer_email, c.phone as customer_phone,
              c.address as delivery_address, c.city, c.postal_code,
              d.name as driver_name, d.phone as driver_phone, d.vehicle as driver_vehicle,
              d.license_plate, d.current_lat as driver_lat, d.current_lng as driver_lng
       FROM orders o
       LEFT JOIN customers c ON o.customer_id = c.id
       LEFT JOIN drivers d ON o.driver_id = d.id
       WHERE o.order_number = ? OR o.shopify_order_id = ?`,
      [orderNumber.toUpperCase(), orderNumber]
    );

    if (orders.length === 0) {
      // Mode demo si commande non trouvée
      return res.json(getDemoData(orderNumber));
    }

    const order = orders[0];

    // Récupérer l'historique des événements
    const [events] = await pool.execute(
      `SELECT title, description, location, completed, created_at as timestamp
       FROM order_events 
       WHERE order_id = ? 
       ORDER BY created_at ASC`,
      [order.id]
    );

    // Formater la réponse
    const response = {
      order_id: order.id,
      order_number: order.order_number,
      status: order.status,
      customer_name: order.customer_name || 'Client',
      customer_email: order.customer_email,
      customer_phone: order.customer_phone,
      delivery_address: [order.delivery_address, order.postal_code, order.city].filter(Boolean).join(', '),
      carrier: order.carrier || 'Standard',
      tracking_number: order.tracking_number,
      estimated_delivery: order.estimated_delivery,
      delivered_at: order.delivered_at,
      destination_coords: order.dest_lat ? [parseFloat(order.dest_lat), parseFloat(order.dest_lng)] : null,
      driver_coords: order.driver_lat ? [parseFloat(order.driver_lat), parseFloat(order.driver_lng)] : null,
      driver: order.driver_name ? {
        name: order.driver_name,
        phone: order.driver_phone,
        vehicle: order.driver_vehicle,
        license_plate: order.license_plate
      } : null,
      events: events.length > 0 ? events : [
        { title: 'Commande reçue', timestamp: order.created_at, completed: true }
      ],
      created_at: order.created_at,
      updated_at: order.updated_at
    };

    res.json(response);

  } catch (error) {
    console.error('Erreur tracking:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// =====================================================
// GET /api/tracking/:orderId/location
// Position en temps réel du livreur
// =====================================================
app.get('/api/tracking/:orderId/location', async (req, res) => {
  try {
    const { orderId } = req.params;

    if (!pool) {
      // Mode demo
      return res.json({
        coords: [48.8550 + Math.random() * 0.01, 2.3400 - Math.random() * 0.01],
        speed: Math.floor(20 + Math.random() * 30),
        updated_at: new Date().toISOString()
      });
    }

    const [results] = await pool.execute(
      `SELECT d.current_lat, d.current_lng, d.last_update
       FROM drivers d
       JOIN orders o ON o.driver_id = d.id
       WHERE o.id = ? OR o.order_number = ?`,
      [orderId, orderId]
    );

    if (results.length === 0 || !results[0].current_lat) {
      return res.json({ coords: null });
    }

    res.json({
      coords: [parseFloat(results[0].current_lat), parseFloat(results[0].current_lng)],
      updated_at: results[0].last_update
    });

  } catch (error) {
    console.error('Erreur location:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// =====================================================
// POST /api/driver/location
// Mise à jour position livreur (depuis app mobile)
// =====================================================
app.post('/api/driver/location', async (req, res) => {
  try {
    const { driver_id, lat, lng, speed } = req.body;

    if (!driver_id || !lat || !lng) {
      return res.status(400).json({ error: 'Paramètres manquants' });
    }

    if (!pool) {
      return res.json({ success: true, message: 'Mode demo' });
    }

    await pool.execute(
      `UPDATE drivers 
       SET current_lat = ?, current_lng = ?, last_update = NOW() 
       WHERE id = ?`,
      [lat, lng, driver_id]
    );

    res.json({ success: true });

  } catch (error) {
    console.error('Erreur update location:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// =====================================================
// POST /api/orders
// Créer une nouvelle commande
// =====================================================
app.post('/api/orders', async (req, res) => {
  try {
    const { 
      customer_name, customer_email, customer_phone,
      address, city, postal_code,
      dest_lat, dest_lng,
      carrier, estimated_delivery,
      shopify_order_id
    } = req.body;

    if (!customer_name || !address) {
      return res.status(400).json({ error: 'Nom et adresse requis' });
    }

    if (!pool) {
      const orderNumber = 'CMD-' + new Date().getFullYear() + '-' + Math.floor(Math.random() * 10000);
      return res.json({ success: true, order_number: orderNumber, message: 'Mode demo' });
    }

    // Créer le client
    const [customerResult] = await pool.execute(
      `INSERT INTO customers (name, email, phone, address, city, postal_code)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [customer_name, customer_email || null, customer_phone || null, address, city || null, postal_code || null]
    );

    // Générer numéro de commande
    const orderNumber = 'CMD-' + new Date().getFullYear() + '-' + Date.now().toString().slice(-6);

    // Créer la commande
    const [orderResult] = await pool.execute(
      `INSERT INTO orders (order_number, shopify_order_id, customer_id, status, carrier, dest_lat, dest_lng, estimated_delivery)
       VALUES (?, ?, ?, 'confirmed', ?, ?, ?, ?)`,
      [orderNumber, shopify_order_id || null, customerResult.insertId, carrier || 'Colissimo', dest_lat || null, dest_lng || null, estimated_delivery || null]
    );

    // Ajouter événement initial
    await pool.execute(
      `INSERT INTO order_events (order_id, title, completed) VALUES (?, 'Commande confirmée', TRUE)`,
      [orderResult.insertId]
    );

    res.status(201).json({
      success: true,
      order_id: orderResult.insertId,
      order_number: orderNumber
    });

  } catch (error) {
    console.error('Erreur création commande:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// =====================================================
// PUT /api/orders/:orderNumber/status
// Mettre à jour le statut d'une commande
// =====================================================
app.put('/api/orders/:orderNumber/status', async (req, res) => {
  try {
    const { orderNumber } = req.params;
    const { status, driver_id, event_title } = req.body;

    const validStatuses = ['pending', 'confirmed', 'preparing', 'shipped', 'in_transit', 'out_for_delivery', 'delivered', 'failed', 'cancelled'];
    
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: 'Statut invalide' });
    }

    if (!pool) {
      return res.json({ success: true, message: 'Mode demo' });
    }

    // Mettre à jour la commande
    let updateQuery = `UPDATE orders SET status = ?`;
    const params = [status];

    if (driver_id) {
      updateQuery += `, driver_id = ?`;
      params.push(driver_id);
    }

    if (status === 'delivered') {
      updateQuery += `, delivered_at = NOW()`;
    }

    updateQuery += ` WHERE order_number = ?`;
    params.push(orderNumber);

    const [result] = await pool.execute(updateQuery, params);

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Commande non trouvée' });
    }

    // Ajouter un événement
    const [orderRows] = await pool.execute('SELECT id FROM orders WHERE order_number = ?', [orderNumber]);
    
    if (orderRows.length > 0) {
      const statusTitles = {
        'preparing': 'En préparation',
        'shipped': 'Expédiée',
        'in_transit': 'En transit',
        'out_for_delivery': 'En cours de livraison',
        'delivered': 'Livrée',
        'failed': 'Échec de livraison',
        'cancelled': 'Annulée'
      };

      await pool.execute(
        `INSERT INTO order_events (order_id, title, completed) VALUES (?, ?, TRUE)`,
        [orderRows[0].id, event_title || statusTitles[status] || status]
      );
    }

    res.json({ success: true, status });

  } catch (error) {
    console.error('Erreur update status:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// =====================================================
// POST /api/shopify/webhook
// Webhook Shopify pour nouvelles commandes
// =====================================================
app.post('/api/shopify/webhook', async (req, res) => {
  try {
    const order = req.body;

    console.log('📦 Webhook Shopify reçu:', order.order_number || order.id);

    if (!pool) {
      console.log('⚠️ Mode demo - webhook ignoré');
      return res.json({ success: true, message: 'Mode demo' });
    }

    // Extraire les infos
    const shipping = order.shipping_address || {};
    
    // Créer le client
    const [customerResult] = await pool.execute(
      `INSERT INTO customers (name, email, phone, address, city, postal_code, country)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), address = VALUES(address)`,
      [
        shipping.name || order.customer?.first_name + ' ' + order.customer?.last_name || 'Client',
        order.email || order.customer?.email || null,
        shipping.phone || order.customer?.phone || null,
        shipping.address1 || '',
        shipping.city || '',
        shipping.zip || '',
        shipping.country || 'France'
      ]
    );

    // Générer numéro de suivi
    const orderNumber = 'CMD-' + new Date().getFullYear() + '-' + (order.order_number || order.id);

    // Créer la commande
    await pool.execute(
      `INSERT INTO orders (order_number, shopify_order_id, customer_id, status, carrier)
       VALUES (?, ?, ?, 'confirmed', 'Colissimo')
       ON DUPLICATE KEY UPDATE status = 'confirmed'`,
      [orderNumber, order.id.toString(), customerResult.insertId]
    );

    console.log('✅ Commande créée:', orderNumber);

    res.json({ success: true, order_number: orderNumber });

  } catch (error) {
    console.error('❌ Erreur webhook:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// =====================================================
// GET /api/drivers
// Liste des livreurs
// =====================================================
app.get('/api/drivers', async (req, res) => {
  try {
    if (!pool) {
      return res.json([
        { id: 1, name: 'Matthieu D.', phone: '+33 6 12 34 56 78', vehicle: 'Renault Kangoo', active: true }
      ]);
    }

    const [drivers] = await pool.execute(
      `SELECT id, name, phone, vehicle, license_plate, active, 
              current_lat, current_lng, last_update
       FROM drivers WHERE active = TRUE`
    );

    res.json(drivers);

  } catch (error) {
    console.error('Erreur drivers:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// =====================================================
// POST /api/drivers
// Créer un livreur
// =====================================================
app.post('/api/drivers', async (req, res) => {
  try {
    const { name, phone, vehicle, license_plate } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'Nom requis' });
    }

    if (!pool) {
      return res.json({ success: true, driver_id: 1, message: 'Mode demo' });
    }

    const [result] = await pool.execute(
      `INSERT INTO drivers (name, phone, vehicle, license_plate) VALUES (?, ?, ?, ?)`,
      [name, phone || null, vehicle || null, license_plate || null]
    );

    res.status(201).json({ success: true, driver_id: result.insertId });

  } catch (error) {
    console.error('Erreur création driver:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// =====================================================
// 404 Handler
// =====================================================
app.use((req, res) => {
  res.status(404).json({ error: 'Route non trouvée' });
});

// =====================================================
// Error Handler
// =====================================================
app.use((err, req, res, next) => {
  console.error('Erreur:', err);
  res.status(500).json({ error: 'Erreur serveur interne' });
});

// =====================================================
// START SERVER
// =====================================================
async function start() {
  await initDatabase();
  
  app.listen(PORT, () => {
    console.log(`
╔═══════════════════════════════════════════════════╗
║                                                   ║
║   🚚 LATIF TRACKING API                          ║
║                                                   ║
║   ✅ Serveur démarré sur le port ${PORT}            ║
║   📡 API prête à recevoir des requêtes           ║
║                                                   ║
╚═══════════════════════════════════════════════════╝
    `);
  });
}

start();
