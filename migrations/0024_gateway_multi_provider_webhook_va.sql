-- 0024_gateway_multi_provider_webhook_va.sql
-- Tambah kolom negara, webhook secret terpisah untuk Midtrans & ToyyibPay,
-- penyimpanan multi-kunci per provider (AES-256-GCM), dan konfigurasi kanal VA Midtrans Tahap 2.
-- Semua kolom lama (api_key_enc, webhook_secret_enc, extra_json_enc) tetap utuh tanpa menghapus data.

ALTER TABLE payment_gateway_config ADD COLUMN negara TEXT NOT NULL DEFAULT '';
ALTER TABLE payment_gateway_config ADD COLUMN midtrans_webhook_secret_enc TEXT NOT NULL DEFAULT '';
ALTER TABLE payment_gateway_config ADD COLUMN toyyibpay_webhook_secret_enc TEXT NOT NULL DEFAULT '';
ALTER TABLE payment_gateway_config ADD COLUMN provider_keys_enc TEXT NOT NULL DEFAULT '';
ALTER TABLE payment_gateway_config ADD COLUMN midtrans_va_channels TEXT NOT NULL DEFAULT '';

-- Isi otomatis kolom negara dari licenses untuk baris yang sudah ada.
UPDATE payment_gateway_config
SET negara = COALESCE(
  NULLIF(UPPER(TRIM((SELECT l.negara FROM licenses l WHERE UPPER(TRIM(l.kode_warung)) = UPPER(TRIM(payment_gateway_config.kedai)) LIMIT 1))), ''),
  CASE WHEN LOWER(provider) IN ('midtrans', 'xendit') THEN 'ID' ELSE 'MY' END
)
WHERE TRIM(COALESCE(negara, '')) = '';
