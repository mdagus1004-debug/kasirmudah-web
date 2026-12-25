-- Paket E: ambang menipis per bahan & potret nilai uang pergerakan stok
ALTER TABLE bahan ADD COLUMN ambang_menipis REAL;
ALTER TABLE pergerakan_stok ADD COLUMN nilai_uang_sen INTEGER;
