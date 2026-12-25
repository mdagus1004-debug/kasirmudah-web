-- Migration 0022: Masa berlaku add-on (Nomor 1)
-- 1) Simpan peta tanggal kedaluwarsa add-on aktif per jenis pada licenses.addon_expires_json
-- 2) Simpan tanggal kedaluwarsa 30 hari per pembelian pada addon_requests.sampai_tanggal

ALTER TABLE licenses ADD COLUMN addon_expires_json TEXT NOT NULL DEFAULT '';
ALTER TABLE addon_requests ADD COLUMN sampai_tanggal TEXT NOT NULL DEFAULT '';
