-- 0028_payment_proof_index.sql - Tabel indeks ringan untuk cek duplikat bukti transfer (tanpa base64)
-- Catatan: Data lama di tabel settings (pay_meta_*) TIDAK dihapus atau diubah.

CREATE TABLE IF NOT EXISTS payment_proof_index (
  id TEXT PRIMARY KEY,
  pesanan_id TEXT NOT NULL,
  jenis TEXT NOT NULL CHECK (jenis IN ('perpanjang', 'addon')),
  kode_warung TEXT NOT NULL,
  nomor_pesanan TEXT NOT NULL DEFAULT '',
  bukti_hash TEXT NOT NULL DEFAULT '',
  nomor_rujukan_normalisasi TEXT NOT NULL DEFAULT '',
  nominal REAL,
  tarikh_resit TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Menunggu Verifikasi',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (jenis, pesanan_id)
);

CREATE INDEX IF NOT EXISTS idx_ppi_bukti_hash ON payment_proof_index (bukti_hash);
CREATE INDEX IF NOT EXISTS idx_ppi_rujukan_norm ON payment_proof_index (nomor_rujukan_normalisasi);
CREATE INDEX IF NOT EXISTS idx_ppi_status ON payment_proof_index (status);
CREATE INDEX IF NOT EXISTS idx_ppi_kode_warung ON payment_proof_index (kode_warung);
