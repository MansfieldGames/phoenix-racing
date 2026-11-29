-- Phoenix Racing — Store, Inventory & Racing Pass Schema

-- ─────────────────────────────────────────────────────────────
-- Currency: add soft-currency (Phoenix Coins) column to users
-- ─────────────────────────────────────────────────────────────
ALTER TABLE users ADD COLUMN coins INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN xp     INTEGER NOT NULL DEFAULT 0;

-- ─────────────────────────────────────────────────────────────
-- Store items catalog
-- category: 'livery' | 'chassis_skin' | 'badge' | 'track' | 'performance'
-- price_coins: 0 means not available for coins
-- price_usd_cents: 0 means not available for real money
-- metadata_json: free-form JSON (colours, decal paths, stat bonuses…)
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS store_items (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  description     TEXT NOT NULL DEFAULT '',
  category        TEXT NOT NULL,
  rarity          TEXT NOT NULL DEFAULT 'common',  -- common | rare | epic | legendary
  price_coins     INTEGER NOT NULL DEFAULT 0,
  price_usd_cents INTEGER NOT NULL DEFAULT 0,
  is_premium      INTEGER NOT NULL DEFAULT 0,
  is_active       INTEGER NOT NULL DEFAULT 1,
  sort_order      INTEGER NOT NULL DEFAULT 0,
  metadata_json   TEXT NOT NULL DEFAULT '{}',
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_store_items_category ON store_items(category, is_active, sort_order);

-- ─────────────────────────────────────────────────────────────
-- Player inventory (owned items)
-- source: 'purchase_coins' | 'purchase_usd' | 'pass_reward' | 'admin'
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS player_inventory (
  id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id     TEXT NOT NULL,
  item_id     TEXT NOT NULL,
  source      TEXT NOT NULL DEFAULT 'purchase_coins',
  acquired_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, item_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES store_items(id)
);

CREATE INDEX IF NOT EXISTS idx_inventory_user ON player_inventory(user_id);

-- ─────────────────────────────────────────────────────────────
-- Racing Pass tier definitions (seeded below)
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS racing_pass_tiers (
  season_id          TEXT NOT NULL DEFAULT 'season_1',
  tier               INTEGER NOT NULL,            -- 1 .. 50
  xp_required        INTEGER NOT NULL,            -- cumulative XP to reach this tier
  free_reward_json   TEXT NOT NULL DEFAULT '{}',  -- { type, item_id?, coins?, label }
  premium_reward_json TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY (season_id, tier)
);

-- ─────────────────────────────────────────────────────────────
-- Player Racing Pass progress
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS player_pass_progress (
  user_id      TEXT NOT NULL,
  season_id    TEXT NOT NULL DEFAULT 'season_1',
  current_xp   INTEGER NOT NULL DEFAULT 0,
  tier_reached INTEGER NOT NULL DEFAULT 0,
  is_premium   INTEGER NOT NULL DEFAULT 0,
  premium_purchased_at TEXT,
  claimed_free_tiers   TEXT NOT NULL DEFAULT '[]',   -- JSON array of claimed tier numbers
  claimed_premium_tiers TEXT NOT NULL DEFAULT '[]',
  updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, season_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_pass_progress_user ON player_pass_progress(user_id);

-- ─────────────────────────────────────────────────────────────
-- Coin transaction ledger (for auditing / anti-cheat)
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coin_transactions (
  id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id    TEXT NOT NULL,
  delta      INTEGER NOT NULL,         -- positive = earn, negative = spend
  balance    INTEGER NOT NULL,         -- balance AFTER this transaction
  reason     TEXT NOT NULL,            -- 'race_finish' | 'store_purchase' | 'admin'
  meta_json  TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_coin_tx_user ON coin_transactions(user_id, created_at DESC);

-- ─────────────────────────────────────────────────────────────
-- Seed: Season 1 tier definitions (50 tiers)
-- XP per tier: 500 cumulative base, slight ramp after tier 25
-- Free rewards: coins every 5 tiers, cosmetic unlocks at key milestones
-- Premium rewards: exclusive livery items and larger coin drops
-- ─────────────────────────────────────────────────────────────
INSERT OR IGNORE INTO racing_pass_tiers (season_id, tier, xp_required, free_reward_json, premium_reward_json) VALUES
('season_1',  1,   500, '{"type":"coins","coins":100,"label":"100 Phoenix Coins"}', '{"type":"item","item_id":"livery_flame_carbon","label":"Flame Carbon Wrap"}'),
('season_1',  2,  1000, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"coins","coins":200,"label":"200 Phoenix Coins"}'),
('season_1',  3,  1500, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"item","item_id":"badge_rookie","label":"Rookie Badge"}'),
('season_1',  4,  2000, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"coins","coins":200,"label":"200 Phoenix Coins"}'),
('season_1',  5,  2500, '{"type":"item","item_id":"badge_phoenix","label":"Phoenix Badge"}','{"type":"item","item_id":"livery_ember_glow","label":"Ember Glow Livery"}'),
('season_1',  6,  3000, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"coins","coins":250,"label":"250 Phoenix Coins"}'),
('season_1',  7,  3500, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"coins","coins":250,"label":"250 Phoenix Coins"}'),
('season_1',  8,  4000, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"item","item_id":"badge_speed_demon","label":"Speed Demon Badge"}'),
('season_1',  9,  4500, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"coins","coins":250,"label":"250 Phoenix Coins"}'),
('season_1', 10,  5000, '{"type":"coins","coins":200,"label":"200 Phoenix Coins"}','{"type":"item","item_id":"chassis_skin_carbon","label":"Carbon Chassis Skin"}'),
('season_1', 11,  5600, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"coins","coins":300,"label":"300 Phoenix Coins"}'),
('season_1', 12,  6200, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"coins","coins":300,"label":"300 Phoenix Coins"}'),
('season_1', 13,  6800, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"item","item_id":"badge_podium_hunter","label":"Podium Hunter Badge"}'),
('season_1', 14,  7400, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"coins","coins":300,"label":"300 Phoenix Coins"}'),
('season_1', 15,  8000, '{"type":"item","item_id":"track_glacier_peak","label":"Glacier Peak Track"}','{"type":"item","item_id":"livery_arctic_camo","label":"Arctic Camo Livery"}'),
('season_1', 16,  8700, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"coins","coins":350,"label":"350 Phoenix Coins"}'),
('season_1', 17,  9400, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"coins","coins":350,"label":"350 Phoenix Coins"}'),
('season_1', 18, 10100, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"item","item_id":"badge_flame_lord","label":"Flame Lord Badge"}'),
('season_1', 19, 10800, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"coins","coins":350,"label":"350 Phoenix Coins"}'),
('season_1', 20, 11500, '{"type":"coins","coins":300,"label":"300 Phoenix Coins"}','{"type":"item","item_id":"chassis_skin_gold_flake","label":"Gold Flake Chassis"}'),
('season_1', 21, 12300, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"coins","coins":400,"label":"400 Phoenix Coins"}'),
('season_1', 22, 13100, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"coins","coins":400,"label":"400 Phoenix Coins"}'),
('season_1', 23, 13900, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"item","item_id":"badge_circuit_veteran","label":"Circuit Veteran Badge"}'),
('season_1', 24, 14700, '{"type":"coins","coins":50,"label":"50 Phoenix Coins"}',  '{"type":"coins","coins":400,"label":"400 Phoenix Coins"}'),
('season_1', 25, 15500, '{"type":"item","item_id":"livery_lava_pulse","label":"Lava Pulse Livery"}','{"type":"item","item_id":"livery_obsidian_chrome","label":"Obsidian Chrome Livery"}'),
('season_1', 26, 16400, '{"type":"coins","coins":75,"label":"75 Phoenix Coins"}',  '{"type":"coins","coins":450,"label":"450 Phoenix Coins"}'),
('season_1', 27, 17300, '{"type":"coins","coins":75,"label":"75 Phoenix Coins"}',  '{"type":"coins","coins":450,"label":"450 Phoenix Coins"}'),
('season_1', 28, 18200, '{"type":"coins","coins":75,"label":"75 Phoenix Coins"}',  '{"type":"item","item_id":"badge_drift_king","label":"Drift King Badge"}'),
('season_1', 29, 19100, '{"type":"coins","coins":75,"label":"75 Phoenix Coins"}',  '{"type":"coins","coins":450,"label":"450 Phoenix Coins"}'),
('season_1', 30, 20000, '{"type":"coins","coins":400,"label":"400 Phoenix Coins"}','{"type":"item","item_id":"chassis_skin_titanium","label":"Titanium Chassis"}'),
('season_1', 31, 21000, '{"type":"coins","coins":75,"label":"75 Phoenix Coins"}',  '{"type":"coins","coins":500,"label":"500 Phoenix Coins"}'),
('season_1', 32, 22000, '{"type":"coins","coins":75,"label":"75 Phoenix Coins"}',  '{"type":"coins","coins":500,"label":"500 Phoenix Coins"}'),
('season_1', 33, 23000, '{"type":"coins","coins":75,"label":"75 Phoenix Coins"}',  '{"type":"item","item_id":"badge_night_runner","label":"Night Runner Badge"}'),
('season_1', 34, 24000, '{"type":"coins","coins":75,"label":"75 Phoenix Coins"}',  '{"type":"coins","coins":500,"label":"500 Phoenix Coins"}'),
('season_1', 35, 25000, '{"type":"item","item_id":"track_midnight_docks","label":"Midnight Docks Track"}','{"type":"item","item_id":"livery_neon_viper","label":"Neon Viper Livery"}'),
('season_1', 36, 26100, '{"type":"coins","coins":100,"label":"100 Phoenix Coins"}','{"type":"coins","coins":600,"label":"600 Phoenix Coins"}'),
('season_1', 37, 27200, '{"type":"coins","coins":100,"label":"100 Phoenix Coins"}','{"type":"coins","coins":600,"label":"600 Phoenix Coins"}'),
('season_1', 38, 28300, '{"type":"coins","coins":100,"label":"100 Phoenix Coins"}','{"type":"item","item_id":"badge_esports_contender","label":"Esports Contender Badge"}'),
('season_1', 39, 29400, '{"type":"coins","coins":100,"label":"100 Phoenix Coins"}','{"type":"coins","coins":600,"label":"600 Phoenix Coins"}'),
('season_1', 40, 30500, '{"type":"coins","coins":500,"label":"500 Phoenix Coins"}','{"type":"item","item_id":"chassis_skin_inferno","label":"Inferno Chassis"}'),
('season_1', 41, 31700, '{"type":"coins","coins":100,"label":"100 Phoenix Coins"}','{"type":"coins","coins":700,"label":"700 Phoenix Coins"}'),
('season_1', 42, 32900, '{"type":"coins","coins":100,"label":"100 Phoenix Coins"}','{"type":"coins","coins":700,"label":"700 Phoenix Coins"}'),
('season_1', 43, 34100, '{"type":"coins","coins":100,"label":"100 Phoenix Coins"}','{"type":"item","item_id":"badge_phoenix_champion","label":"Phoenix Champion Badge"}'),
('season_1', 44, 35300, '{"type":"coins","coins":100,"label":"100 Phoenix Coins"}','{"type":"coins","coins":700,"label":"700 Phoenix Coins"}'),
('season_1', 45, 36500, '{"type":"item","item_id":"livery_sunrise_circuit","label":"Sunrise Circuit Livery"}','{"type":"item","item_id":"livery_void_runner","label":"Void Runner Livery"}'),
('season_1', 46, 37800, '{"type":"coins","coins":150,"label":"150 Phoenix Coins"}','{"type":"coins","coins":800,"label":"800 Phoenix Coins"}'),
('season_1', 47, 39100, '{"type":"coins","coins":150,"label":"150 Phoenix Coins"}','{"type":"coins","coins":800,"label":"800 Phoenix Coins"}'),
('season_1', 48, 40400, '{"type":"coins","coins":150,"label":"150 Phoenix Coins"}','{"type":"item","item_id":"badge_legend","label":"Legend Badge"}'),
('season_1', 49, 41700, '{"type":"coins","coins":150,"label":"150 Phoenix Coins"}','{"type":"coins","coins":800,"label":"800 Phoenix Coins"}'),
('season_1', 50, 43000, '{"type":"item","item_id":"livery_phoenix_reborn","label":"Phoenix Reborn Livery (Exclusive)"}','{"type":"item","item_id":"livery_apex_predator","label":"Apex Predator Livery (Exclusive)"}');

-- ─────────────────────────────────────────────────────────────
-- Seed: Store item catalog
-- ─────────────────────────────────────────────────────────────

-- Liveries (cosmetic paint schemes)
INSERT OR IGNORE INTO store_items (id, name, description, category, rarity, price_coins, price_usd_cents, sort_order, metadata_json) VALUES
('livery_flame_carbon',   'Flame Carbon',       'Deep carbon weave with crimson flame accents.',      'livery', 'rare',      800,  0,    10, '{"primaryColor":"#1A0A0A","accentColor":"#DC2626","finish":"carbon"}'),
('livery_ember_glow',     'Ember Glow',         'Molten orange fade from nose to tail.',              'livery', 'rare',      800,  0,    11, '{"primaryColor":"#7C1D06","accentColor":"#F97316","finish":"metallic"}'),
('livery_arctic_camo',    'Arctic Camo',        'Icy white and steel blue camouflage.',               'livery', 'epic',     1500,  0,    12, '{"primaryColor":"#E0F2FE","accentColor":"#38BDF8","finish":"matte"}'),
('livery_lava_pulse',     'Lava Pulse',         'Animated-style lava pattern on matte black.',        'livery', 'epic',     1500,  0,    13, '{"primaryColor":"#1C0A03","accentColor":"#EA580C","finish":"matte"}'),
('livery_obsidian_chrome','Obsidian Chrome',    'Mirror-black chrome with gold split.',               'livery', 'legendary',0,    999,  14, '{"primaryColor":"#09090B","accentColor":"#FBBF24","finish":"metallic"}'),
('livery_neon_viper',     'Neon Viper',         'Electric green viper stripe on midnight black.',     'livery', 'epic',     1500,  0,    15, '{"primaryColor":"#052E16","accentColor":"#4ADE80","finish":"matte"}'),
('livery_sunrise_circuit','Sunrise Circuit',    'Warm sunrise gradient — pink to gold.',              'livery', 'rare',      800,  0,    16, '{"primaryColor":"#831843","accentColor":"#FCD34D","finish":"metallic"}'),
('livery_void_runner',    'Void Runner',        'Deep space black with violet nebula accent.',        'livery', 'legendary',0,   1499, 17, '{"primaryColor":"#09090B","accentColor":"#A855F7","finish":"carbon"}'),
('livery_phoenix_reborn', 'Phoenix Reborn',     'Season 1 exclusive — fire gradient, animated glitter.','livery','legendary',0,  0,   99, '{"primaryColor":"#B91C1C","accentColor":"#FBBF24","finish":"metallic","exclusive":true}'),
('livery_apex_predator',  'Apex Predator',      'Season 1 premium exclusive — deep crimson carbon.','livery','legendary',0,    0,   100,'{"primaryColor":"#450A0A","accentColor":"#EF4444","finish":"carbon","exclusive":true}'),

-- Chassis skins (body kit overlays)
('chassis_skin_carbon',   'Carbon Body Kit',   'Full carbon fibre body panel overlay.',              'chassis_skin','rare',  1200, 0,   20, '{"finish":"carbon"}'),
('chassis_skin_gold_flake','Gold Flake Kit',   'Metallic gold flake paint on all body panels.',     'chassis_skin','epic',  2000, 0,   21, '{"finish":"metallic","tint":"#FBBF24"}'),
('chassis_skin_titanium', 'Titanium Kit',      'Brushed titanium finish with blue-shift effect.',   'chassis_skin','epic',  2000, 0,   22, '{"finish":"metallic","tint":"#60A5FA"}'),
('chassis_skin_inferno',  'Inferno Kit',       'Glowing ember panel lines on matte black.',         'chassis_skin','legendary',0,1299,23, '{"finish":"matte","glow":true}'),

-- Driver badges
('badge_rookie',          'Rookie',            'You''re just getting started.',                      'badge','common',   0,    0,   30, '{"icon":"🏁"}'),
('badge_phoenix',         'Phoenix',           'You rose from the ashes.',                           'badge','rare',     0,    0,   31, '{"icon":"🔥"}'),
('badge_speed_demon',     'Speed Demon',       'Nothing can catch you.',                             'badge','rare',     0,    0,   32, '{"icon":"⚡"}'),
('badge_podium_hunter',   'Podium Hunter',     'The podium is your natural habitat.',                'badge','rare',     0,    0,   33, '{"icon":"🥇"}'),
('badge_flame_lord',      'Flame Lord',        'Master of fire and tarmac.',                         'badge','epic',     0,    0,   34, '{"icon":"🌋"}'),
('badge_circuit_veteran', 'Circuit Veteran',   'You''ve seen every corner of every track.',          'badge','epic',     0,    0,   35, '{"icon":"🏆"}'),
('badge_drift_king',      'Drift King',        'Sideways is the only way.',                          'badge','epic',     0,    0,   36, '{"icon":"💨"}'),
('badge_night_runner',    'Night Runner',      'The city lights are your racetrack.',                'badge','epic',     0,    0,   37, '{"icon":"🌙"}'),
('badge_esports_contender','Esports Contender','Ready for the pro circuit.',                         'badge','legendary',0,   0,   38, '{"icon":"🎮"}'),
('badge_phoenix_champion','Phoenix Champion',  'Season 1 legend.',                                   'badge','legendary',0,   0,   39, '{"icon":"👑"}'),
('badge_legend',          'Legend',            'Need we say more?',                                  'badge','legendary',0,   0,   40, '{"icon":"💎"}'),

-- Track unlocks (bonus circuits)
('track_glacier_peak',    'Glacier Peak',      'A treacherous glacier circuit hidden in the Alps.',  'track','epic',     3000, 0,   50, '{"trackId":"glacier_peak_01"}'),
('track_midnight_docks',  'Midnight Docks',    'Industrial docklands under neon-lit skies.',         'track','epic',     3000, 0,   51, '{"trackId":"midnight_docks_01"}'),

-- Performance upgrades (affect stats within chassis bounds)
('perf_nitro_boost_ii',   'Nitro Boost II',    '+8% boost power, +5% boost top-speed.',              'performance','rare',2500, 0,  60, '{"boostPowerBonus":0.08,"boostTopSpeedBonus":0.05}'),
('perf_aero_elite',       'Aero Elite Kit',    '+6% downforce, -2% drag at max speed.',              'performance','epic',4000, 0,  61, '{"downforceBonus":0.06,"dragReduction":0.02}'),
('perf_sticky_tires',     'Sticky Compound',   '+10% lateral grip, +5% braking.',                   'performance','rare',2000, 0,  62, '{"lateralGripBonus":0.10,"brakingBonus":0.05}');
