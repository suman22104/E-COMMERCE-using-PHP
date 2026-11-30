-- ============================================================================
-- Kora — Trust-First AI Commerce Platform
-- Production MySQL 8.0 Schema, Indexes, Constraints & Seed Data
-- Designed for Prisma / Knex migrations + Redis caching layer
-- ============================================================================

CREATE DATABASE IF NOT EXISTS kora_commerce
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE kora_commerce;

-- 1. Users & Role-Based Access Control
CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  full_name VARCHAR(120) NOT NULL,
  password_hash VARCHAR(255) NOT NULL, -- Argon2id or scrypt salted hash
  role ENUM('customer', 'seller', 'admin') NOT NULL DEFAULT 'customer',
  failed_login_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  ai_personalization_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ai_profile_json JSON NULL, -- Voluntary height/weight/fit/past returns only (no PII sent to LLM)
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_role (role)
) ENGINE=InnoDB;

-- Rotating Refresh Tokens (HttpOnly Secure SameSite cookies)
CREATE TABLE IF NOT EXISTS refresh_tokens (
  token_hash CHAR(64) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_rt_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_rt_user_exp (user_id, expires_at)
) ENGINE=InnoDB;

-- 2. Verified Sellers & Scam Shield Reputation
CREATE TABLE IF NOT EXISTS sellers (
  id CHAR(36) PRIMARY KEY,
  owner_user_id CHAR(36) NULL,
  business_name VARCHAR(140) NOT NULL,
  location VARCHAR(120) NOT NULL,
  gstin_verified BOOLEAN NOT NULL DEFAULT FALSE,
  trust_score TINYINT UNSIGNED NOT NULL DEFAULT 80,
  fulfillment_rate DECIMAL(5,2) NOT NULL DEFAULT 98.00,
  dispute_rate DECIMAL(5,2) NOT NULL DEFAULT 0.50,
  status ENUM('verified', 'trusted', 'under_review', 'suspended') NOT NULL DEFAULT 'trusted',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_seller_owner FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_sellers_trust (trust_score DESC, status)
) ENGINE=InnoDB;

-- 3. Products, Variants, Embeddings & Price History
CREATE TABLE IF NOT EXISTS products (
  id CHAR(36) PRIMARY KEY,
  seller_id CHAR(36) NOT NULL,
  slug VARCHAR(160) NOT NULL UNIQUE,
  title VARCHAR(180) NOT NULL,
  subtitle VARCHAR(260) NOT NULL,
  category VARCHAR(80) NOT NULL,
  collection_name VARCHAR(80) NOT NULL,
  description TEXT NOT NULL,
  price_paise INT UNSIGNED NOT NULL, -- Stored in minor units (INR * 100) to avoid float drift
  mrp_paise INT UNSIGNED NOT NULL,
  gst_bps SMALLINT UNSIGNED NOT NULL DEFAULT 1200, -- 12.00% = 1200 basis points
  delivery_paise INT UNSIGNED NOT NULL DEFAULT 0,
  primary_image_url VARCHAR(512) NOT NULL, -- S3 / Cloudflare R2 object URL
  specs_json JSON NOT NULL,
  eco_impact_json JSON NULL,
  tags_json JSON NOT NULL,
  embedding_vector JSON NULL, -- Stored float[] embedding for semantic retrieval
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_prod_seller FOREIGN KEY (seller_id) REFERENCES sellers(id),
  INDEX idx_products_cat_price (category, active, price_paise),
  FULLTEXT INDEX ft_products_search (title, subtitle, description)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS product_variants (
  id CHAR(36) PRIMARY KEY,
  product_id CHAR(36) NOT NULL,
  label VARCHAR(80) NOT NULL,
  kind ENUM('size', 'finish', 'edition') NOT NULL,
  sku VARCHAR(64) NOT NULL UNIQUE,
  price_delta_paise INT NOT NULL DEFAULT 0,
  stock_qty INT UNSIGNED NOT NULL DEFAULT 0,
  CONSTRAINT fk_var_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  INDEX idx_variants_product (product_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS price_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  product_id CHAR(36) NOT NULL,
  recorded_date DATE NOT NULL,
  price_paise INT UNSIGNED NOT NULL,
  event_note VARCHAR(160) NULL,
  CONSTRAINT fk_ph_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  UNIQUE KEY uq_ph_product_date (product_id, recorded_date),
  INDEX idx_ph_lookup (product_id, recorded_date DESC)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS price_alerts (
  id CHAR(36) PRIMARY KEY,
  product_id CHAR(36) NOT NULL,
  email VARCHAR(255) NOT NULL,
  target_price_paise INT UNSIGNED NOT NULL,
  notified_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_pa_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  INDEX idx_pa_active (product_id, notified_at, target_price_paise)
) ENGINE=InnoDB;

-- 4. Reviews & Review Truth Score Signals
CREATE TABLE IF NOT EXISTS reviews (
  id CHAR(36) PRIMARY KEY,
  product_id CHAR(36) NOT NULL,
  user_id CHAR(36) NULL,
  author_name VARCHAR(80) NOT NULL,
  rating TINYINT UNSIGNED NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title VARCHAR(140) NOT NULL,
  body TEXT NOT NULL,
  verified_purchase BOOLEAN NOT NULL DEFAULT FALSE,
  flagged_suspicious BOOLEAN NOT NULL DEFAULT FALSE,
  flag_reasons_json JSON NULL,
  burst_group_id VARCHAR(64) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_rev_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_rev_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_reviews_product_created (product_id, created_at DESC),
  INDEX idx_reviews_burst (burst_group_id)
) ENGINE=InnoDB;

-- 5. Collaborative Shared Carts & Voting
CREATE TABLE IF NOT EXISTS shared_carts (
  code VARCHAR(24) PRIMARY KEY,
  title VARCHAR(100) NOT NULL,
  created_by VARCHAR(60) NOT NULL,
  split_mode ENUM('equal', 'assigned') NOT NULL DEFAULT 'equal',
  participants_json JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS shared_cart_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  cart_code VARCHAR(24) NOT NULL,
  product_id CHAR(36) NOT NULL,
  variant_id CHAR(36) NOT NULL,
  quantity SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  assigned_to VARCHAR(60) NULL,
  votes_up_json JSON NOT NULL,
  votes_down_json JSON NOT NULL,
  CONSTRAINT fk_sci_cart FOREIGN KEY (cart_code) REFERENCES shared_carts(code) ON DELETE CASCADE,
  CONSTRAINT fk_sci_product FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB;

-- 6. Idempotent Orders, Payments & Returns (NEVER stores raw card data)
CREATE TABLE IF NOT EXISTS orders (
  id VARCHAR(32) PRIMARY KEY,
  idempotency_key VARCHAR(96) NOT NULL UNIQUE,
  user_id CHAR(36) NULL,
  customer_email VARCHAR(255) NOT NULL,
  customer_name VARCHAR(120) NOT NULL,
  shipping_address TEXT NOT NULL,
  payment_method ENUM('upi', 'card', 'cod') NOT NULL,
  payment_status ENUM('pending', 'paid', 'cod_pending', 'refunded') NOT NULL DEFAULT 'pending',
  provider_payment_ref VARCHAR(120) NULL, -- Razorpay / Stripe reference token only
  coupon_code VARCHAR(32) NULL,
  subtotal_paise INT UNSIGNED NOT NULL,
  tax_paise INT UNSIGNED NOT NULL,
  delivery_paise INT UNSIGNED NOT NULL,
  discount_paise INT UNSIGNED NOT NULL,
  grand_total_paise INT UNSIGNED NOT NULL,
  status ENUM('confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'return_requested', 'refunded') NOT NULL DEFAULT 'confirmed',
  return_reason VARCHAR(300) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ord_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_orders_email_created (customer_email, created_at DESC)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS order_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id VARCHAR(32) NOT NULL,
  product_id CHAR(36) NOT NULL,
  variant_label VARCHAR(80) NOT NULL,
  quantity SMALLINT UNSIGNED NOT NULL,
  unit_price_paise INT UNSIGNED NOT NULL,
  CONSTRAINT fk_oi_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_oi_product FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB;

-- 7. Moderation, AI Decision Logs & Security Audit Trail
CREATE TABLE IF NOT EXISTS listing_reports (
  id CHAR(36) PRIMARY KEY,
  product_id CHAR(36) NOT NULL,
  seller_id CHAR(36) NOT NULL,
  reason ENUM('counterfeit_suspect', 'misleading_price', 'fake_reviews', 'phishing_link', 'other') NOT NULL,
  details TEXT NOT NULL,
  reporter_email VARCHAR(255) NOT NULL,
  status ENUM('open', 'investigating', 'resolved') NOT NULL DEFAULT 'open',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_lr_product FOREIGN KEY (product_id) REFERENCES products(id),
  INDEX idx_lr_status (status, created_at DESC)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS ai_decision_logs (
  id CHAR(36) PRIMARY KEY,
  feature ENUM('concierge', 'visual_search', 'compare', 'bundle', 'review_truth') NOT NULL,
  prompt_snippet VARCHAR(280) NOT NULL,
  recommended_ids_json JSON NOT NULL,
  provider_name VARCHAR(80) NOT NULL,
  cached BOOLEAN NOT NULL DEFAULT FALSE,
  latency_ms INT UNSIGNED NOT NULL,
  estimated_cost_paise INT UNSIGNED NOT NULL DEFAULT 0,
  user_feedback ENUM('up', 'down') NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ai_logs_feature_date (feature, created_at DESC)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor VARCHAR(160) NOT NULL,
  action VARCHAR(80) NOT NULL,
  target VARCHAR(160) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_audit_created (created_at DESC)
) ENGINE=InnoDB;

-- Sample Seed Seller & Product
INSERT IGNORE INTO sellers (id, business_name, location, gstin_verified, trust_score, status)
VALUES ('sel-meerut-craft', 'Meerut Willow & Leather Co.', 'Meerut, Uttar Pradesh', TRUE, 96, 'verified');

INSERT IGNORE INTO products (
  id, seller_id, slug, title, subtitle, category, collection_name, description,
  price_paise, mrp_paise, gst_bps, delivery_paise, primary_image_url, specs_json, tags_json
) VALUES (
  'prod-cricket-ball-stand',
  'sel-meerut-craft',
  'heritage-cricket-ball-teak-stand',
  'Heritage Match Cricket Ball & Teak Stand',
  'Hand-stitched alum-tanned crimson leather ball on solid Burma teak and brass cradle',
  'Gifts & Sport',
  'Father’s Day & Cricket',
  'Crafted in Meerut using 4-piece alum-tanned leather and 78 hand-sewn linen stitches.',
  129000, 165000, 1200, 7900,
  '/src/assets/images/cricket_ball_stand_1795752479802.jpg',
  JSON_OBJECT('Origin', 'Meerut, India', 'Weight', '410 g'),
  JSON_ARRAY('cricket', 'dad', 'birthday', 'gift', 'under 2000')
);
