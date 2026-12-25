-- Migration 0023: Tambah kolom negara dan mata_uang pada tabel licenses (Nomor 2)
-- Nilai awal diisi dari settings (negara_<KODE>, mata_uang_<KODE>, tz_<KODE>), default MY / MYR.

ALTER TABLE licenses ADD COLUMN negara TEXT NOT NULL DEFAULT '';
ALTER TABLE licenses ADD COLUMN mata_uang TEXT NOT NULL DEFAULT '';

-- Backfill mata_uang dari settings mata_uang_<KODE>, lalu tz_<KODE>, lalu default MYR
UPDATE licenses
SET mata_uang = COALESCE(
  (
    SELECT CASE
      WHEN UPPER(TRIM(CASE WHEN json_valid(s.value) THEN COALESCE(json_extract(s.value, '$.code'), json_extract(s.value, '$.simbol'), json_extract(s.value, '$'), '') ELSE s.value END)) IN ('IDR', 'RP') THEN 'IDR'
      WHEN UPPER(TRIM(CASE WHEN json_valid(s.value) THEN COALESCE(json_extract(s.value, '$.code'), json_extract(s.value, '$.simbol'), json_extract(s.value, '$'), '') ELSE s.value END)) IN ('MYR', 'RM') THEN 'MYR'
      ELSE NULL
    END
    FROM settings s
    WHERE s."key" = 'mata_uang_' || UPPER(TRIM(licenses.kode_warung))
    LIMIT 1
  ),
  (
    SELECT CASE
      WHEN TRIM(CASE WHEN json_valid(s.value) THEN COALESCE(json_extract(s.value, '$.tz'), json_extract(s.value, '$'), '') ELSE s.value END) IN ('Asia/Jakarta', 'Asia/Pontianak', 'Asia/Makassar', 'Asia/Jayapura') THEN 'IDR'
      WHEN TRIM(CASE WHEN json_valid(s.value) THEN COALESCE(json_extract(s.value, '$.tz'), json_extract(s.value, '$'), '') ELSE s.value END) != '' THEN 'MYR'
      ELSE NULL
    END
    FROM settings s
    WHERE s."key" = 'tz_' || UPPER(TRIM(licenses.kode_warung))
    LIMIT 1
  ),
  'MYR'
)
WHERE TRIM(COALESCE(mata_uang, '')) = '';

-- Backfill negara dari settings negara_<KODE>, lalu turunan dari mata_uang, lalu default MY
UPDATE licenses
SET negara = COALESCE(
  (
    SELECT CASE
      WHEN UPPER(TRIM(CASE WHEN json_valid(s.value) THEN COALESCE(json_extract(s.value, '$.negara'), json_extract(s.value, '$.kode'), json_extract(s.value, '$'), '') ELSE s.value END)) IN ('ID', 'INDONESIA', 'IDR', 'RP') THEN 'ID'
      WHEN UPPER(TRIM(CASE WHEN json_valid(s.value) THEN COALESCE(json_extract(s.value, '$.negara'), json_extract(s.value, '$.kode'), json_extract(s.value, '$'), '') ELSE s.value END)) IN ('MY', 'MALAYSIA', 'MS', 'MYR', 'RM') THEN 'MY'
      ELSE NULL
    END
    FROM settings s
    WHERE s."key" = 'negara_' || UPPER(TRIM(licenses.kode_warung))
    LIMIT 1
  ),
  CASE
    WHEN UPPER(TRIM(COALESCE(licenses.mata_uang, ''))) = 'IDR' THEN 'ID'
    ELSE 'MY'
  END
)
WHERE TRIM(COALESCE(negara, '')) = '';
