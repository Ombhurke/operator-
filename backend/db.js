const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

// Load backend/.env first, then workspace root .env, then fallback
dotenv.config({ path: path.resolve(__dirname, '.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config();

const dbConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: parseInt(process.env.DB_PORT || '3306', 10),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'tractor_seva',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  charset: 'utf8mb4',
};

let urlRequiresSsl = false;
if (process.env.DATABASE_URL) {
  try {
    const dbUrl = new URL(process.env.DATABASE_URL);
    dbConfig.host = dbUrl.hostname;
    dbConfig.port = parseInt(dbUrl.port || '3306', 10);
    dbConfig.user = decodeURIComponent(dbUrl.username || '');
    dbConfig.password = decodeURIComponent(dbUrl.password || '');
    const parsedDb = dbUrl.pathname.replace(/^\/+/, '');
    if (parsedDb) {
      dbConfig.database = parsedDb;
    }
    const sslMode = (dbUrl.searchParams.get('ssl-mode') || dbUrl.searchParams.get('sslmode') || '').toLowerCase();
    if (sslMode && sslMode !== 'disable') {
      urlRequiresSsl = true;
    }
  } catch (e) {
    dbConfig.uri = process.env.DATABASE_URL;
  }
}

// Auto-detect MySQL SSL CA certificate (supports Aiven Cloud MySQL, AWS RDS MySQL, etc.)
const caCertCandidates = [
  process.env.DB_SSL_CA_PATH,
  path.join(__dirname, 'ca.pem'),
  path.join(__dirname, '../ca.pem'),
  path.join(__dirname, 'rds-ca-bundle.pem'),
  path.join(__dirname, '../rds-ca-bundle.pem'),
].filter(Boolean);

let caCertPath = null;
for (const p of caCertCandidates) {
  if (fs.existsSync(p)) {
    caCertPath = p;
    break;
  }
}

const inlineCaPem = process.env.DB_SSL_CA_PEM
  ? process.env.DB_SSL_CA_PEM.replace(/\\n/g, '\n')
  : null;

if (process.env.DB_SSL_REQUIRED === 'false' || process.env.DB_SSL === 'false') {
  // SSL explicitly disabled (e.g. local Docker MySQL)
} else if (process.env.DB_SSL_REJECT_UNAUTHORIZED === 'false') {
  dbConfig.ssl = { rejectUnauthorized: false };
} else if (inlineCaPem) {
  dbConfig.ssl = {
    rejectUnauthorized: true,
    ca: inlineCaPem,
  };
} else if (caCertPath) {
  try {
    dbConfig.ssl = {
      rejectUnauthorized: true,
      ca: fs.readFileSync(caCertPath).toString(),
    };
  } catch (e) {
    dbConfig.ssl = { rejectUnauthorized: false };
  }
} else if (process.env.DB_SSL_REQUIRED === 'true' || process.env.DB_SSL === 'true' || urlRequiresSsl) {
  dbConfig.ssl = {
    rejectUnauthorized: false,
  };
}

let pool = null;

async function getPool() {
  if (pool) return pool;

  try {
    const mysqlPool = mysql.createPool(dbConfig);

    // Verify pool connection
    const conn = await mysqlPool.getConnection();
    conn.release();

    pool = mysqlPool;
    return pool;
  } catch (error) {
    pool = null;
    throw error;
  }
}

async function initializeDatabase() {
  const activePool = await getPool();

  try {
    // 1. Create Users Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(36) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        email VARCHAR(255) NOT NULL UNIQUE,
        password VARCHAR(255) NOT NULL,
        role VARCHAR(50) DEFAULT 'user',
        state VARCHAR(100) DEFAULT NULL,
        phone VARCHAR(20) DEFAULT NULL,
        whatsapp_number VARCHAR(20) DEFAULT NULL,
        bio TEXT DEFAULT NULL,
        image_path VARCHAR(255) DEFAULT NULL,
        is_blocked TINYINT DEFAULT 0,
        notifications_email TINYINT DEFAULT 1,
        notifications_sms TINYINT DEFAULT 1,
        do_not_disturb_start TIME DEFAULT NULL,
        do_not_disturb_end TIME DEFAULT NULL,
        profile_visibility VARCHAR(20) DEFAULT 'public',
        show_contact_info TINYINT DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 2. Create Operators Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS operators (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) UNIQUE,
        name VARCHAR(255) NOT NULL,
        location VARCHAR(255) NOT NULL,
        state VARCHAR(100) NOT NULL,
        experience INT NOT NULL,
        machine_expertise TEXT NOT NULL,
        availability VARCHAR(50) DEFAULT 'Available',
        phone VARCHAR(20) DEFAULT NULL,
        whatsapp VARCHAR(20) DEFAULT NULL,
        description TEXT DEFAULT NULL,
        description_translations JSON DEFAULT NULL,
        image_path VARCHAR(255) DEFAULT NULL,
        selfie_image_path VARCHAR(255) DEFAULT NULL,
        license_front_path VARCHAR(255) DEFAULT NULL,
        license_back_path VARCHAR(255) DEFAULT NULL,
        consent_signature VARCHAR(255) DEFAULT NULL,
        consent_timestamp DATETIME DEFAULT NULL,
        verification_status VARCHAR(50) DEFAULT 'Unverified',
        verification_feedback TEXT DEFAULT NULL,
        is_profile_completed TINYINT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_operators_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 3. Create Harvesters Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS harvesters (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36),
        machine_name VARCHAR(255) NOT NULL,
        company VARCHAR(100) NOT NULL,
        model VARCHAR(100) NOT NULL,
        serial_no VARCHAR(100) DEFAULT NULL,
        chassis_no VARCHAR(100) DEFAULT NULL,
        mfg_month_year VARCHAR(100) DEFAULT NULL,
        engine_no VARCHAR(100) DEFAULT NULL,
        engine_power VARCHAR(100) DEFAULT NULL,
        engine_make VARCHAR(100) DEFAULT NULL,
        engine_model VARCHAR(100) DEFAULT NULL,
        service_hotline_no VARCHAR(100) DEFAULT NULL,
        year INT DEFAULT NULL,
        location VARCHAR(255) NOT NULL,
        state VARCHAR(100) NOT NULL,
        phone VARCHAR(20) DEFAULT NULL,
        whatsapp VARCHAR(20) DEFAULT NULL,
        description TEXT DEFAULT NULL,
        description_translations JSON DEFAULT NULL,
        image_path TEXT DEFAULT NULL,
        verification_status VARCHAR(50) DEFAULT 'Pending',
        verification_feedback TEXT DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_harvesters_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 4. Create Requests Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS requests (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        type VARCHAR(50) NOT NULL,
        location VARCHAR(255) NOT NULL,
        state VARCHAR(100) NOT NULL,
        machine_type VARCHAR(255) NOT NULL,
        duration VARCHAR(100) DEFAULT NULL,
        start_date DATE DEFAULT NULL,
        status VARCHAR(50) DEFAULT 'Open',
        description TEXT DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_requests_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 5. Create Messages Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS messages (
        id VARCHAR(36) PRIMARY KEY,
        sender_id VARCHAR(36) NOT NULL,
        receiver_id VARCHAR(36) NOT NULL,
        content TEXT NOT NULL,
        is_read TINYINT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_messages_sender FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_messages_receiver FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 6. Create User Push Subscriptions Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS user_push_subscriptions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        endpoint TEXT NOT NULL,
        p256dh VARCHAR(255) NOT NULL,
        auth VARCHAR(255) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_push_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 7. Create Blog Categories Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS blog_categories (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) NOT NULL UNIQUE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 8. Create Blogs Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS blogs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        category VARCHAR(100) NOT NULL,
        short_description TEXT NOT NULL,
        content TEXT NOT NULL,
        date VARCHAR(50) DEFAULT NULL,
        image_url VARCHAR(255) DEFAULT NULL,
        views INT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 9. Create Blog Likes Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS blog_likes (
        id INT AUTO_INCREMENT PRIMARY KEY,
        blog_id INT NOT NULL,
        user_id VARCHAR(36) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT unique_user_blog_like UNIQUE (user_id, blog_id),
        CONSTRAINT fk_blog_likes_blog FOREIGN KEY (blog_id) REFERENCES blogs(id) ON DELETE CASCADE,
        CONSTRAINT fk_blog_likes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 10. Create Blog Comments Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS blog_comments (
        id INT AUTO_INCREMENT PRIMARY KEY,
        blog_id INT NOT NULL,
        user_id VARCHAR(36) NOT NULL,
        user_name VARCHAR(255) NOT NULL,
        content TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_blog_comments_blog FOREIGN KEY (blog_id) REFERENCES blogs(id) ON DELETE CASCADE,
        CONSTRAINT fk_blog_comments_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 11. Create Enquiries Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS enquiries (
        id VARCHAR(36) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        phone VARCHAR(20) NOT NULL,
        location VARCHAR(255) NOT NULL,
        requirement TEXT NOT NULL,
        message TEXT DEFAULT NULL,
        date_needed DATE DEFAULT NULL,
        status VARCHAR(50) DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 12. Create Ratings Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS ratings (
        id VARCHAR(36) PRIMARY KEY,
        rater_id VARCHAR(36) NOT NULL,
        target_type VARCHAR(50) NOT NULL,
        target_id VARCHAR(36) NOT NULL,
        rating INT NOT NULL,
        review TEXT DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT unique_rater_target UNIQUE (rater_id, target_type, target_id),
        CONSTRAINT fk_ratings_user FOREIGN KEY (rater_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 13. Create Login Logs Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS login_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        login_date DATE NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT unique_user_date UNIQUE (user_id, login_date),
        CONSTRAINT fk_login_logs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 14. Create Admin Audit Logs Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS admin_audit_logs (
        id VARCHAR(36) PRIMARY KEY,
        admin_id VARCHAR(36) NOT NULL,
        admin_email VARCHAR(255) NOT NULL,
        action VARCHAR(100) NOT NULL,
        ip_address VARCHAR(45) NOT NULL,
        user_agent TEXT,
        status VARCHAR(50) NOT NULL,
        details TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_audit_admin FOREIGN KEY (admin_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 15. Create FAQs Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS faqs (
        id VARCHAR(36) PRIMARY KEY,
        question TEXT NOT NULL,
        answer TEXT DEFAULT NULL,
        status VARCHAR(50) DEFAULT 'Pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 16. Create Notifications Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS notifications (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        type VARCHAR(50) NOT NULL,
        message TEXT NOT NULL,
        target_id VARCHAR(36) DEFAULT NULL,
        is_read TINYINT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 17. Create Site Settings Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS site_settings (
        setting_key VARCHAR(100) PRIMARY KEY,
        setting_value TEXT NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await activePool.query(`
      INSERT IGNORE INTO site_settings (setting_key, setting_value)
      VALUES ('enquiry_background', '/enquiry_background/background.png')
    `);

    // 18. Create Translation Overrides Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS translation_overrides (
        id INT AUTO_INCREMENT PRIMARY KEY,
        lang VARCHAR(10) NOT NULL,
        namespace VARCHAR(50) NOT NULL,
        key_path VARCHAR(255) NOT NULL,
        value TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT unique_translation UNIQUE (lang, namespace, key_path)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 19. Create Dynamic Translations Cache Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS dynamic_translations (
        id INT AUTO_INCREMENT PRIMARY KEY,
        source_hash VARCHAR(64) NOT NULL,
        source_text TEXT NOT NULL,
        lang VARCHAR(10) NOT NULL,
        translated_text TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT unique_dyn_trans UNIQUE (source_hash, lang)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 20. Create Security Logs Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS security_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        event_type VARCHAR(100) NOT NULL,
        severity VARCHAR(20) NOT NULL,
        username VARCHAR(255) DEFAULT NULL,
        ip_address VARCHAR(45) DEFAULT NULL,
        request_url TEXT DEFAULT NULL,
        user_agent TEXT DEFAULT NULL,
        description TEXT NOT NULL,
        metadata TEXT DEFAULT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 21. Create Operator Consent Logs Table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS operator_consent_logs (
        id VARCHAR(50) PRIMARY KEY,
        user_id VARCHAR(50) NOT NULL,
        operator_id VARCHAR(50) NOT NULL,
        consent_text TEXT NOT NULL,
        selfie_hash VARCHAR(64) NOT NULL,
        license_front_hash VARCHAR(64) NOT NULL,
        license_back_hash VARCHAR(64) NOT NULL,
        ip_address VARCHAR(45) NOT NULL,
        user_agent TEXT NOT NULL,
        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        signature VARCHAR(64) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    try {
      await activePool.query('CREATE INDEX idx_consent_user_id ON operator_consent_logs (user_id)');
    } catch (err) {}
    try {
      await activePool.query('CREATE INDEX idx_consent_op_timestamp ON operator_consent_logs (operator_id, timestamp)');
    } catch (err) {}

    // Synchronize administrator account dynamically with .env
    try {
      const adminEmail = (process.env.DEFAULT_ADMIN_EMAIL || 'tractorsewaadmin@gmail.com').toLowerCase().trim();
      const adminPass = process.env.DEFAULT_ADMIN_PASSWORD;

      if (adminPass) {
        const bcrypt = require('bcryptjs');
        const salt = await bcrypt.genSalt(10);
        const hashedAdminPassword = await bcrypt.hash(adminPass, salt);

        const [existingAdmin] = await activePool.query('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', [adminEmail]);

        if (existingAdmin.length > 0) {
          await activePool.query(
            "UPDATE users SET password = ?, role = 'admin', is_blocked = 0 WHERE id = ?",
            [hashedAdminPassword, existingAdmin[0].id]
          );
        } else {
          const adminId = require('crypto').randomUUID();
          await activePool.query(
            "INSERT INTO users (id, name, email, password, role, state, phone, is_blocked) VALUES (?, ?, ?, ?, 'admin', 'Maharashtra', '9999999999', 0)",
            [adminId, 'System Administrator', adminEmail, hashedAdminPassword]
          );
        }
      }
    } catch (err) {
      // Admin sync fallback
    }

    // Seed default tables if empty
    await seedData(activePool);

    // Seed translations if empty
    await seedTranslations(activePool);

  } catch (error) {
    throw error;
  }
}

async function seedData(activePool) {
  // Check Blogs Count
  try {
    const [blogs] = await activePool.query('SELECT COUNT(*) as count FROM blogs');
    if (blogs.length > 0 && parseInt(blogs[0].count) === 0) {
      const mockBlogs = [
        { title: "5 Tips to Maintain Your Combine Harvester Before Rabi Season", category: "Machine Maintenance", short_description: "Proper maintenance before the harvest season ensures your machine performs at its best and avoids costly breakdowns during peak time.", content: "Proper maintenance is key to a smooth harvest. Make sure to: 1. Clean the combine thoroughly inside and out. 2. Inspect belts and chains for wear. 3. Lubricate all grease fittings. 4. Change engine oil and filters. 5. Inspect and sharpen the cutter bar components.", date: "Mar 15, 2025", image_url: "/blog-punjab-farmers.png" },
        { title: "How Farmers in Punjab are Using Tech to Find Operators Faster", category: "Success Stories", short_description: "A look at how digital platforms like Tractor Seva are helping farmers in Punjab reduce harvest delays by connecting with verified machine operators.", content: "In recent years, harvesting has become heavily dependent on timing. Digital tools are making it easier for farmers and harvester owners to find skilled workers during the peak Rabi and Kharif seasons. By connecting through peer-to-peer networks, search times have decreased by over 60%, saving both time and money.", date: "Feb 28, 2025", image_url: "https://images.unsplash.com/photo-1589923188900-85dae523342b?auto=format&fit=crop&q=80&w=800" },
        { title: "Kharif Harvesting Guide: Crop-by-Crop Breakdown for 2025", category: "Harvesting Tips", short_description: "Complete guide to Kharif crop harvesting — including paddy, soybean, maize, and sugarcane — with the right machines and timing for each.", content: "Harvesting Kharif crops requires careful attention. Paddy requires harvesting when the grain moisture is around 20-22%. Soybeans should be harvested when pods are dry to prevent shattering. Sugarcane harvesting requires careful alignment to maintain sugar content, and using specialized harvesters is highly recommended.", date: "Jan 10, 2025", image_url: "https://images.unsplash.com/photo-1500382017468-9049fed747ef?auto=format&fit=crop&q=80&w=800" }
      ];

      for (const b of mockBlogs) {
        await activePool.query(
          'INSERT INTO blogs (title, category, short_description, content, date, image_url) VALUES (?, ?, ?, ?, ?, ?)',
          [b.title, b.category, b.short_description, b.content, b.date, b.image_url]
        );
      }
    }
  } catch (err) {}

  // Seed default categories if empty
  try {
    const [catCount] = await activePool.query('SELECT COUNT(*) as count FROM blog_categories');
    if (catCount.length > 0 && parseInt(catCount[0].count) === 0) {
      const defaultCategories = [
        "Harvesting Tips",
        "Machine Maintenance",
        "Success Stories",
        "Agri News",
        "Weather & Season"
      ];
      for (const cat of defaultCategories) {
        await activePool.query('INSERT IGNORE INTO blog_categories (name) VALUES (?)', [cat]);
      }
    }
  } catch (err) {}
}

async function seedTranslations(activePool) {
  try {
    const [countRow] = await activePool.query('SELECT COUNT(*) as count FROM translation_overrides');
    if (countRow.length > 0 && parseInt(countRow[0].count) > 0) {
      return;
    }

    const localesCandidates = [
      path.resolve(__dirname, 'locales'),
      path.resolve(__dirname, '../frontend/src/locales')
    ];
    const localesDir = localesCandidates.find((dir) => fs.existsSync(dir));
    if (!localesDir) return;

    const entriesToInsert = [];
    const langs = fs.readdirSync(localesDir);
    for (const lang of langs) {
      const langPath = path.join(localesDir, lang);
      if (!fs.statSync(langPath).isDirectory()) continue;

      const files = fs.readdirSync(langPath);
      for (const file of files) {
        if (!file.endsWith('.json')) continue;
        const namespace = file.replace('.json', '');
        const filePath = path.join(langPath, file);
        const fileContent = JSON.parse(fs.readFileSync(filePath, 'utf8'));

        const flatTranslations = flattenObject(fileContent);
        for (const [keyPath, value] of Object.entries(flatTranslations)) {
          entriesToInsert.push([
            lang,
            namespace,
            keyPath,
            typeof value === 'string' ? value : JSON.stringify(value)
          ]);
        }
      }
    }

    const batchSize = 200;
    for (let i = 0; i < entriesToInsert.length; i += batchSize) {
      const chunk = entriesToInsert.slice(i, i + batchSize);
      await activePool.query(
        'INSERT INTO translation_overrides (lang, namespace, key_path, value) VALUES ? ON DUPLICATE KEY UPDATE value = VALUES(value)',
        [chunk]
      );
    }
  } catch (err) {}
}

function flattenObject(obj, prefix = '') {
  return Object.keys(obj).reduce((acc, k) => {
    const pre = prefix.length ? prefix + '.' : '';
    if (typeof obj[k] === 'object' && obj[k] !== null && !Array.isArray(obj[k])) {
      Object.assign(acc, flattenObject(obj[k], pre + k));
    } else {
      acc[pre + k] = obj[k];
    }
    return acc;
  }, {});
}

module.exports = {
  getPool,
  initializeDatabase,
  query: async (sql, params) => {
    const activePool = await getPool();
    return activePool.query(sql, params);
  }
};
