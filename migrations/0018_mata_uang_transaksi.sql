-- Migration 0018: Tambah kolom mata_uang pada tabel transaksi keuangan & backfill data lama
-- Mengikuti pola migrasi kolom aditif (seperti 0005_order_batal_alasan.sql dan 0017_einvoice_myinvois.sql).
-- Tabel payment_transactions sudah memiliki kolom `currency` (DEFAULT 'MYR').
-- Nilai mata_uang memakai kode ternormalisasi (RM/MYR -> 'MYR', Rp/IDR -> 'IDR', selain itu UPPER(simbol)).

ALTER TABLE orders ADD COLUMN mata_uang TEXT NOT NULL DEFAULT '';
ALTER TABLE payment_parts ADD COLUMN mata_uang TEXT NOT NULL DEFAULT '';
ALTER TABLE pembelian ADD COLUMN mata_uang TEXT NOT NULL DEFAULT '';
ALTER TABLE pembelian_bayar ADD COLUMN mata_uang TEXT NOT NULL DEFAULT '';
ALTER TABLE akun_mutasi ADD COLUMN mata_uang TEXT NOT NULL DEFAULT '';
ALTER TABLE biaya ADD COLUMN mata_uang TEXT NOT NULL DEFAULT '';

-- Backfill orders dengan mata uang efektif warung saat migrasi berjalan
UPDATE orders
SET mata_uang = COALESCE(
  (
    SELECT CASE
      WHEN json_valid(s.value) THEN
        CASE
          WHEN UPPER(TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'), ''))) IN ('RM', 'MYR') THEN 'MYR'
          WHEN UPPER(TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'), ''))) IN ('RP', 'IDR') THEN 'IDR'
          WHEN TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'), '')) != ''
            THEN UPPER(TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'))))
          ELSE NULL
        END
      ELSE NULL
    END
    FROM settings s
    WHERE s."key" = 'mata_uang_' || UPPER(TRIM(orders.kedai))
    LIMIT 1
  ),
  (
    SELECT CASE
      WHEN json_valid(stz.value) AND LOWER(TRIM(COALESCE(json_extract(stz.value, '$.tz'), ''))) IN (
        'asia/jakarta', 'asia/pontianak', 'asia/makassar', 'asia/jayapura', 'wib', 'wita', 'wit'
      ) THEN 'IDR'
      ELSE 'MYR'
    END
    FROM settings stz
    WHERE stz."key" = 'tz_' || UPPER(TRIM(orders.kedai))
    LIMIT 1
  ),
  'MYR'
)
WHERE TRIM(COALESCE(mata_uang, '')) = '';

-- Backfill payment_parts: prioritaskan mata_uang dari order terkait, lalu fallback ke mata uang efektif warung
UPDATE payment_parts
SET mata_uang = COALESCE(
  (
    SELECT NULLIF(TRIM(o.mata_uang), '')
    FROM orders o
    WHERE o.id = payment_parts.order_id
    LIMIT 1
  ),
  (
    SELECT CASE
      WHEN json_valid(s.value) THEN
        CASE
          WHEN UPPER(TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'), ''))) IN ('RM', 'MYR') THEN 'MYR'
          WHEN UPPER(TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'), ''))) IN ('RP', 'IDR') THEN 'IDR'
          WHEN TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'), '')) != ''
            THEN UPPER(TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'))))
          ELSE NULL
        END
      ELSE NULL
    END
    FROM settings s
    WHERE s."key" = 'mata_uang_' || UPPER(TRIM(payment_parts.kedai))
    LIMIT 1
  ),
  (
    SELECT CASE
      WHEN json_valid(stz.value) AND LOWER(TRIM(COALESCE(json_extract(stz.value, '$.tz'), ''))) IN (
        'asia/jakarta', 'asia/pontianak', 'asia/makassar', 'asia/jayapura', 'wib', 'wita', 'wit'
      ) THEN 'IDR'
      ELSE 'MYR'
    END
    FROM settings stz
    WHERE stz."key" = 'tz_' || UPPER(TRIM(payment_parts.kedai))
    LIMIT 1
  ),
  'MYR'
)
WHERE TRIM(COALESCE(mata_uang, '')) = '';

-- Backfill pembelian
UPDATE pembelian
SET mata_uang = COALESCE(
  (
    SELECT CASE
      WHEN json_valid(s.value) THEN
        CASE
          WHEN UPPER(TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'), ''))) IN ('RM', 'MYR') THEN 'MYR'
          WHEN UPPER(TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'), ''))) IN ('RP', 'IDR') THEN 'IDR'
          WHEN TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'), '')) != ''
            THEN UPPER(TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'))))
          ELSE NULL
        END
      ELSE NULL
    END
    FROM settings s
    WHERE s."key" = 'mata_uang_' || UPPER(TRIM(pembelian.kedai))
    LIMIT 1
  ),
  (
    SELECT CASE
      WHEN json_valid(stz.value) AND LOWER(TRIM(COALESCE(json_extract(stz.value, '$.tz'), ''))) IN (
        'asia/jakarta', 'asia/pontianak', 'asia/makassar', 'asia/jayapura', 'wib', 'wita', 'wit'
      ) THEN 'IDR'
      ELSE 'MYR'
    END
    FROM settings stz
    WHERE stz."key" = 'tz_' || UPPER(TRIM(pembelian.kedai))
    LIMIT 1
  ),
  'MYR'
)
WHERE TRIM(COALESCE(mata_uang, '')) = '';

-- Backfill pembelian_bayar: prioritaskan mata_uang nota pembelian terkait, lalu fallback ke mata uang efektif warung
UPDATE pembelian_bayar
SET mata_uang = COALESCE(
  (
    SELECT NULLIF(TRIM(p.mata_uang), '')
    FROM pembelian p
    WHERE p.id = pembelian_bayar.pembelian_id
    LIMIT 1
  ),
  (
    SELECT CASE
      WHEN json_valid(s.value) THEN
        CASE
          WHEN UPPER(TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'), ''))) IN ('RM', 'MYR') THEN 'MYR'
          WHEN UPPER(TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'), ''))) IN ('RP', 'IDR') THEN 'IDR'
          WHEN TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'), '')) != ''
            THEN UPPER(TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'))))
          ELSE NULL
        END
      ELSE NULL
    END
    FROM settings s
    WHERE s."key" = 'mata_uang_' || UPPER(TRIM(pembelian_bayar.kedai))
    LIMIT 1
  ),
  (
    SELECT CASE
      WHEN json_valid(stz.value) AND LOWER(TRIM(COALESCE(json_extract(stz.value, '$.tz'), ''))) IN (
        'asia/jakarta', 'asia/pontianak', 'asia/makassar', 'asia/jayapura', 'wib', 'wita', 'wit'
      ) THEN 'IDR'
      ELSE 'MYR'
    END
    FROM settings stz
    WHERE stz."key" = 'tz_' || UPPER(TRIM(pembelian_bayar.kedai))
    LIMIT 1
  ),
  'MYR'
)
WHERE TRIM(COALESCE(mata_uang, '')) = '';

-- Backfill akun_mutasi
UPDATE akun_mutasi
SET mata_uang = COALESCE(
  (
    SELECT CASE
      WHEN json_valid(s.value) THEN
        CASE
          WHEN UPPER(TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'), ''))) IN ('RM', 'MYR') THEN 'MYR'
          WHEN UPPER(TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'), ''))) IN ('RP', 'IDR') THEN 'IDR'
          WHEN TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'), '')) != ''
            THEN UPPER(TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'))))
          ELSE NULL
        END
      ELSE NULL
    END
    FROM settings s
    WHERE s."key" = 'mata_uang_' || UPPER(TRIM(akun_mutasi.kedai))
    LIMIT 1
  ),
  (
    SELECT CASE
      WHEN json_valid(stz.value) AND LOWER(TRIM(COALESCE(json_extract(stz.value, '$.tz'), ''))) IN (
        'asia/jakarta', 'asia/pontianak', 'asia/makassar', 'asia/jayapura', 'wib', 'wita', 'wit'
      ) THEN 'IDR'
      ELSE 'MYR'
    END
    FROM settings stz
    WHERE stz."key" = 'tz_' || UPPER(TRIM(akun_mutasi.kedai))
    LIMIT 1
  ),
  'MYR'
)
WHERE TRIM(COALESCE(mata_uang, '')) = '';

-- Backfill biaya
UPDATE biaya
SET mata_uang = COALESCE(
  (
    SELECT CASE
      WHEN json_valid(s.value) THEN
        CASE
          WHEN UPPER(TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'), ''))) IN ('RM', 'MYR') THEN 'MYR'
          WHEN UPPER(TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'), ''))) IN ('RP', 'IDR') THEN 'IDR'
          WHEN TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'), '')) != ''
            THEN UPPER(TRIM(COALESCE(json_extract(s.value, '$.simbol'), json_extract(s.value, '$.kode'), json_extract(s.value, '$.currency'))))
          ELSE NULL
        END
      ELSE NULL
    END
    FROM settings s
    WHERE s."key" = 'mata_uang_' || UPPER(TRIM(biaya.kedai))
    LIMIT 1
  ),
  (
    SELECT CASE
      WHEN json_valid(stz.value) AND LOWER(TRIM(COALESCE(json_extract(stz.value, '$.tz'), ''))) IN (
        'asia/jakarta', 'asia/pontianak', 'asia/makassar', 'asia/jayapura', 'wib', 'wita', 'wit'
      ) THEN 'IDR'
      ELSE 'MYR'
    END
    FROM settings stz
    WHERE stz."key" = 'tz_' || UPPER(TRIM(biaya.kedai))
    LIMIT 1
  ),
  'MYR'
)
WHERE TRIM(COALESCE(mata_uang, '')) = '';
