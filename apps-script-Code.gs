/**
 * LAYANAN PERMOHONAN — Gizi-Link, Jurusan Gizi Poltekkes Kemenkes Makassar
 *
 * Mahasiswa (sudah masuk lewat Gizi-Link) mengisi form permohonan:
 *   1. Relaksasi Pembayaran UKT (unggah surat ortu/wali, KK, SKTM → 1 PDF di Drive)
 *      → admin unduh nota dinas Kajur ke Direktur (.docx) + lampiran → Srikandi; tombol WA Direktorat tetap ada
 *   2. Surat Keterangan Tidak Sedang Menerima Beasiswa → draf .docx per mahasiswa → Srikandi (TTE Kajur)
 *   2b. Surat Keterangan Aktif Kuliah (TTE Ketua Jurusan, sambil menunggu layanan Direktorat)
 *   3. Surat Izin Pengambilan Data Awal        → admin unduh draf .docx → Srikandi
 *   4. Pengembalian ke Instansi (D4 RPL, Profesi Reguler/RPL) → admin gabung jadi 1 nota dinas
 *      usulan Kajur ke Direktur (.docx, menu Usulan Kolektif) → Srikandi → surat per mahasiswa di Cari Surat
 *   5. Komplain Nilai (SOP 113/SOP-AP/4.1/PKMS, jalur Kaprodi):
 *      mahasiswa → Kaprodi/admin prodi "Kirim ke Dosen" → dosen pengampu menanggapi → Kaprodi memutuskan
 *      & menyampaikan ke mahasiswa. Daftar dosen diambil dari sheet Staf portal (Properti Skrip PORTAL_SHEET_ID).
 * Data tersimpan di sheet (satu tab per jenis) sebagai arsip; Kaprodi/admin
 * memantau & mengubah kolom Status langsung di Google Sheet. Setelah tersimpan,
 * mahasiswa menekan tombol "Kirim ke WA" — pesan sudah terisi otomatis.
 *
 * CARA PASANG (lengkapnya di README.md):
 *  1. Buat Google Sheet baru "Layanan Permohonan Gizi-Link" → Ekstensi → Apps Script
 *     → hapus isi Code.gs → tempel file ini → Simpan.
 *  2. Setelan Project (roda gigi) → Properti Skrip → tambahkan
 *       SSO_SECRET = (salin dari Apps Script portal Gizi-Link)
 *  3. Pilih fungsi `setup` → Jalankan → izinkan akses.
 *     Terbentuk: tab per jenis permohonan + tab "Pengaturan" (nomor WA tujuan per jenis).
 *  4. Terapkan → Deployment baru → Aplikasi web → Jalankan sebagai: Saya,
 *     Yang memiliki akses: Siapa saja → salin URL /exec ke config.js.
 *
 * MENGUBAH NOMOR WA TUJUAN: cukup edit tab "Pengaturan" (tidak perlu deploy ulang).
 * PEMANTAUAN: isi kolom "Permohonan" di sheet Staf portal, campuran prodi & jenis.
 *   Kaprodi D3 → "D3, UKT, BSW, KNL" · Kepala Unit Lab → "DATA, IZP" · Tim akademik → "KMB" · Kajur → "semua"
 * REKAP EMAIL PAGI: isi email di tab "Rekap Email", lalu jalankan fungsi pasangRekapEmail SEKALI.
 * MENAMBAH/MENGUBAH ISIAN FORM: ubah daftar JENIS di bawah, Simpan, jalankan setup,
 * lalu Kelola deployment → Versi baru.
 */

var CONFIG = {
  ZONA: 'Asia/Makassar',
  WA_DEFAULT: '6285255549979',   // nomor uji coba; ganti per jenis di tab "Pengaturan"
  STATUS: ['Diajukan', 'Diproses', 'Selesai', 'Ditolak'],
  MAKS_TEKS: 1000,
  URL_APLIKASI: 'https://jurusan-gizi.github.io/layanan-permohonan/',
  BATAS_KOMPLAIN_JAM: 72          // SOP Komplain Nilai: maksimal 3x24 jam setelah nilai diumumkan
};
var STATUS_KOMPLAIN = ['Diajukan', 'Dikirim ke Dosen', 'Ditanggapi Dosen', 'Selesai', 'Ditolak'];

/* Isian umum yang selalu ada di akhir setiap form */
var FIELD_HP = { id: 'no_hp', label: 'No. HP/WA aktif', tipe: 'hp', wajib: true };
var SEMESTER = { id: 'semester', label: 'Semester', tipe: 'pilih', opsi: ['1', '2', '3', '4', '5', '6', '7', '8'], wajib: true };

/**
 * Daftar jenis permohonan. Urutan di sini = urutan tombol di aplikasi.
 * tipe: teks | panjang | angka | rupiah | tanggal | pilih | hp | berkas (unggah → 1 PDF di Drive)
 */
var JENIS = [
  {
    // Tab tetap "Angsuran UKT" agar data lama tidak hilang.
    kode: 'UKT', tab: 'Angsuran UKT', ikon: '💰', warna: '#0F766E',
    nama: 'Permohonan Relaksasi Pembayaran UKT',
    ringkas: 'Angsuran UKT · unggah surat orang tua/wali, KK & SKTM',
    surat: 'relaksasi-ukt.docx',  // admin unduh nota dinas Kajur → Direktur (.docx) + lampiran PDF → Srikandi
    waDirektorat: true,           // tombol "Teruskan ke WA admin Direktorat" tetap ada
    field: [
      SEMESTER,
      { id: 'nominal_ukt', label: 'Besaran UKT per semester', tipe: 'rupiah', wajib: true },
      { id: 'angsuran', label: 'Jumlah angsuran yang diminta', tipe: 'pilih', opsi: ['2 kali', '3 kali'], wajib: true },
      { id: 'alasan', label: 'Alasan permohonan', tipe: 'panjang', wajib: true, bantu: 'Jelaskan singkat kondisi yang membuat perlu mengangsur.' },
      { id: 'berkas', label: 'Berkas lampiran (PDF)', tipe: 'berkas', wajib: true,
        bantu: 'Foto atau scan yang jelas (JPG, PNG, atau PDF). Ketiga berkas otomatis digabung menjadi satu PDF.',
        bagian: [
          { id: 'surat_ortu', label: 'Surat permohonan relaksasi UKT', catatan: 'Wajib bertanda tangan orang tua/wali' },
          { id: 'kk', label: 'Kartu Keluarga (KK)' },
          { id: 'sktm', label: 'Surat Keterangan Tidak Mampu (SKTM)' }
        ] },
      FIELD_HP
    ]
  },
  {
    kode: 'BSW', tab: 'Ket Tidak Terima Beasiswa', ikon: '🎓', warna: '#B45309',
    nama: 'Surat Keterangan Tidak Sedang Menerima Beasiswa',
    ringkas: 'Syarat pendaftaran beasiswa · diterbitkan Ketua Jurusan Gizi',
    surat: 'suket-beasiswa.docx',            // Surat Keterangan per mahasiswa, TTE Ketua Jurusan lewat Srikandi
    cariSurat: true,                         // (sejak 23/10/2026 tidak lagi diusulkan ke Direktur)
    pesanUsulan: 'Masuk usulan kolektif Ketua Jurusan ke Direktur ({no}, {tgl}). Surat sedang diproses Direktorat.',
    pesanSelesai: 'Surat sudah terbit. Silakan unduh di aplikasi Cari Surat.',
    field: [
      SEMESTER,
      { id: 'beasiswa', label: 'Nama beasiswa yang akan dilamar', tipe: 'teks', wajib: true, contoh: 'mis. Program Beasiswa Pemerintah Provinsi Sulawesi Selatan' },
      { id: 'penyelenggara', label: 'Penyelenggara beasiswa', tipe: 'teks', wajib: false },
      { id: 'batas_waktu', label: 'Batas waktu pendaftaran', tipe: 'tanggal', wajib: true },
      { id: 'tempat_lahir', label: 'Tempat lahir', tipe: 'teks', wajib: true },
      { id: 'tanggal_lahir', label: 'Tanggal lahir', tipe: 'tanggal', wajib: true },
      { id: 'agama', label: 'Agama', tipe: 'pilih', opsi: ['Islam', 'Kristen Protestan', 'Katolik', 'Hindu', 'Buddha', 'Konghucu'], wajib: true },
      { id: 'nik', label: 'NIK (sesuai KTP)', tipe: 'angka', wajib: true, contoh: '16 digit', bantu: 'Hanya dipakai untuk surat keterangan ini.' },
      { id: 'alamat_ktp', label: 'Alamat sesuai KTP', tipe: 'panjang', wajib: true },
      { id: 'ipk', label: 'IPK terakhir', tipe: 'teks', wajib: false, contoh: 'mis. 3,65', bantu: 'Mahasiswa semester 1 boleh dikosongkan.' },
      FIELD_HP
    ],
    kolomAdmin: ['No. Usulan']
  },
  {
    kode: 'SKA', tab: 'Suket Aktif Kuliah', ikon: '🎒', warna: '#0E7490',
    nama: 'Surat Keterangan Aktif Kuliah',
    ringkas: 'Diterbitkan Ketua Jurusan Gizi · lebih cepat sambil menunggu layanan Direktorat',
    surat: 'suket-aktif.docx',               // draf .docx → Srikandi (TTE Ketua Jurusan) → PDF di Cari Surat
    cariSurat: true,
    // semester & tahun akademik dihitung otomatis dari angkatan + tanggal (dapat dikoreksi admin saat unduh draf)
    field: [
      { id: 'tempat_lahir', label: 'Tempat lahir', tipe: 'teks', wajib: true },
      { id: 'tanggal_lahir', label: 'Tanggal lahir', tipe: 'tanggal', wajib: true },
      FIELD_HP
    ]
  },
  {
    kode: 'DATA', tab: 'Pengambilan Data Awal', ikon: '📋', warna: '#1D4ED8',
    nama: 'Surat Izin Pengambilan Data Awal',
    ringkas: 'Draf surat dibuat otomatis, terbit lewat Srikandi',
    surat: 'data-awal.docx',     // admin mengunduh draf .docx → Srikandi → PDF muncul di Cari Surat
    field: [
      { id: 'tempat_lahir', label: 'Tempat lahir', tipe: 'teks', wajib: true },
      { id: 'tanggal_lahir', label: 'Tanggal lahir', tipe: 'tanggal', wajib: true },
      { id: 'kelamin', label: 'Jenis kelamin', tipe: 'pilih', opsi: ['Laki-laki', 'Perempuan'], wajib: true },
      { id: 'alamat_mhs', label: 'Alamat tempat tinggal', tipe: 'panjang', wajib: true },
      { id: 'judul', label: 'Judul penelitian', tipe: 'panjang', wajib: true },
      { id: 'data_diminta', label: 'Data yang akan diambil', tipe: 'panjang', wajib: true, contoh: 'mis. Data prevalensi balita umur 6–24 bulan' },
      { id: 'lokasi', label: 'Lokasi pengambilan data', tipe: 'teks', wajib: true, contoh: 'mis. Puskesmas Paccerakkang' },
      { id: 'ditujukan', label: 'Surat ditujukan kepada', tipe: 'teks', wajib: true, contoh: 'mis. Kepala Puskesmas Paccerakkang' },
      { id: 'alamat_tujuan', label: 'Alamat instansi tujuan', tipe: 'panjang', wajib: true, contoh: 'mis. Jl. Paccerakkang No. 1, Kec. Biringkanaya, Kota Makassar' },
      FIELD_HP
    ]
  },
  {
    kode: 'IZP', tab: 'Izin Penelitian', ikon: '🔬', warna: '#0F766E',
    nama: 'Surat Izin Penelitian',
    ringkas: 'Permohonan izin penelitian ke instansi · terbit lewat Srikandi',
    surat: 'izin-penelitian.docx',   // draf .docx → Srikandi (TTE Ketua Jurusan) → PDF muncul di Cari Surat
    cariSurat: true,
    field: [
      { id: 'tempat_lahir', label: 'Tempat lahir', tipe: 'teks', wajib: true },
      { id: 'tanggal_lahir', label: 'Tanggal lahir', tipe: 'tanggal', wajib: true },
      { id: 'kelamin', label: 'Jenis kelamin', tipe: 'pilih', opsi: ['Laki-laki', 'Perempuan'], wajib: true },
      { id: 'alamat_mhs', label: 'Alamat tempat tinggal', tipe: 'panjang', wajib: true },
      { id: 'judul', label: 'Judul penelitian', tipe: 'panjang', wajib: true },
      { id: 'waktu', label: 'Waktu penelitian', tipe: 'teks', wajib: true, contoh: 'mis. Oktober–November 2026' },
      { id: 'lokasi', label: 'Lokasi penelitian', tipe: 'teks', wajib: true, contoh: 'mis. UPT Puskesmas Mangarabombang' },
      { id: 'ditujukan', label: 'Surat ditujukan kepada', tipe: 'teks', wajib: true, contoh: 'mis. Kepala Puskesmas Mangarabombang Kabupaten Takalar' },
      { id: 'alamat_tujuan', label: 'Alamat instansi tujuan', tipe: 'panjang', wajib: true, contoh: 'mis. Jl. Poros Takalar-Jeneponto KM.47' },
      FIELD_HP
    ]
  },
  {
    kode: 'KMB', tab: 'Usulan Pengembalian', ikon: '↩️', warna: '#7C3AED',
    nama: 'Pengembalian ke Instansi (Tugas/Izin Belajar)',
    ringkas: 'Mahasiswa tugas belajar/izin belajar · diusulkan kolektif ke Direktur',
    prodi: ['d4', 'prof'],        // hanya prodi ini yang melihat layanan ini
    kolektif: true,               // admin menggabungkan banyak mahasiswa jadi 1 nota dinas usulan
    cariSurat: true,              // surat terbit (per mahasiswa) diunduh di Cari Surat
    templatKolektif: 'usulan-pengembalian.docx',
    pesanUsulan: 'Masuk usulan Ketua Jurusan ke Direktur ({no}, {tgl}). Surat pengembalian sedang diproses.',
    pesanSelesai: 'Surat pengembalian sudah terbit. Silakan unduh di aplikasi Cari Surat.',
    field: [
      { id: 'jalur', label: 'Jalur', tipe: 'pilih', opsi: ['Reguler', 'RPL'], wajib: true,
        opsiProdi: { d4: ['RPL'] }, bantu: 'Sarjana Terapan hanya jalur RPL.' },
      { id: 'instansi_1', label: 'Instansi tujuan 1', tipe: 'teks', wajib: true, grup: 1, contoh: 'mis. RSUD Datu Pancaitana Kab. Bone' },
      { id: 'alamat_1', label: 'Alamat instansi tujuan 1', tipe: 'panjang', wajib: true, grup: 1, contoh: 'Jalan, kelurahan, kecamatan, kab/kota, provinsi, kode pos' },
      { id: 'instansi_2', label: 'Instansi tujuan 2', tipe: 'teks', grup: 2, contoh: 'mis. BKD Provinsi Kalimantan Selatan' },
      { id: 'alamat_2', label: 'Alamat instansi tujuan 2', tipe: 'panjang', grup: 2 },
      { id: 'instansi_3', label: 'Instansi tujuan 3', tipe: 'teks', grup: 3 },
      { id: 'alamat_3', label: 'Alamat instansi tujuan 3', tipe: 'panjang', grup: 3 },
      { id: 'instansi_4', label: 'Instansi tujuan 4', tipe: 'teks', grup: 4 },
      { id: 'alamat_4', label: 'Alamat instansi tujuan 4', tipe: 'panjang', grup: 4 },
      FIELD_HP
    ],
    kolomAdmin: ['No. Usulan']    // diisi otomatis saat admin membuat nota dinas usulan
  },
  {
    kode: 'KNL', tab: 'Komplain Nilai', ikon: '📊', warna: '#DC2626',
    nama: 'Komplain Nilai Mata Kuliah',
    ringkas: 'Nilai dianggap tidak sesuai · diperiksa Kaprodi bersama dosen pengampu',
    komplain: true,
    status: STATUS_KOMPLAIN,
    field: [
      { id: 'tanggal_nilai', label: 'Tanggal nilai diumumkan', tipe: 'tanggal', wajib: true,
        bantu: 'Sesuai SOP, komplain diajukan paling lambat 3×24 jam setelah nilai diumumkan (LMS, WA grup, mading, dll).' },
      SEMESTER,
      { id: 'tahun_akademik', label: 'Tahun akademik', tipe: 'teks', wajib: true, contoh: 'mis. 2026/2027' },
      { id: 'mata_kuliah', label: 'Nama mata kuliah', tipe: 'teks', wajib: true },
      { id: 'kode_mk', label: 'Kode mata kuliah', tipe: 'teks', wajib: false },
      { id: 'dosen', label: 'Dosen pengampu', tipe: 'dosen', wajib: true, bantu: 'Dosen yang memberi nilai tersebut.' },
      { id: 'komponen', label: 'Komponen nilai yang dikomplain', tipe: 'pilih', opsi: ['Nilai akhir', 'UTS', 'UAS', 'Tugas', 'Praktikum', 'Lainnya'], wajib: true },
      { id: 'nilai_tertera', label: 'Nilai yang tertera', tipe: 'teks', wajib: true, contoh: 'mis. C (62)' },
      { id: 'alasan', label: 'Alasan komplain', tipe: 'panjang', wajib: true, bantu: 'Jelaskan mengapa nilai dianggap tidak sesuai.' },
      { id: 'bukti', label: 'Tautan bukti (opsional)', tipe: 'teks', wajib: false, contoh: 'mis. link Google Drive tangkapan layar KHS/LMS' },
      FIELD_HP
    ],
    kolomAdmin: ['ID Dosen', 'Batas 3x24 Jam', 'Catatan untuk Dosen', 'Dikirim ke Dosen',
      'Hasil Tanggapan Dosen', 'Nilai Baru', 'Penjelasan Dosen', 'Ditanggapi Dosen']
  }
];

var KOLOM_AWAL = ['No. Registrasi', 'Waktu Pengajuan', 'NIM', 'Nama', 'Prodi', 'Kelas', 'Angkatan'];
var KOLOM_AKHIR = ['Status', 'Catatan Admin', 'Diperbarui'];
function adminField_(j) { return j.adminField || []; }

/** Layanan hanya untuk prodi tertentu? (j.prodi = ['d4','prof']) */
function prodiBoleh_(j, prodi) {
  if (!j.prodi) return true;
  var p = String(prodi || '').toLowerCase();
  return j.prodi.some(function (x) { return p.indexOf(x) >= 0; });
}
function opsiUntuk_(f, prodi) {
  if (!f.opsiProdi) return f.opsi;
  var p = String(prodi || '').toLowerCase();
  for (var k in f.opsiProdi) if (p.indexOf(k) >= 0) return f.opsiProdi[k];
  return f.opsi;
}

/* ===================== SETUP ===================== */
function setup() {
  var ss = SpreadsheetApp.getActive();

  JENIS.forEach(function (j) {
    var sh = ss.getSheetByName(j.tab) || ss.insertSheet(j.tab);
    var header = headerJenis_(j);
    if (sh.getLastRow() === 0) {
      sh.appendRow(header);
      sh.getRange(1, 1, 1, header.length).setFontWeight('bold').setBackground('#d9f2f1');
      sh.setFrozenRows(1);
      sh.getRange('C:C').setNumberFormat('@');
    } else {
      // Tambahkan kolom baru (bila isian form ditambah) tanpa mengganggu data lama
      var lama = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
      header.forEach(function (h) {
        if (lama.indexOf(h) < 0) {
          sh.getRange(1, sh.getLastColumn() + 1).setValue(h).setFontWeight('bold').setBackground('#d9f2f1');
          lama.push(h);
        }
      });
    }
    // Dropdown status untuk Kaprodi/admin
    var kolStatus = kolom_(sh, 'Status');
    var aturan = SpreadsheetApp.newDataValidation().requireValueInList(j.status || CONFIG.STATUS, true).build();
    sh.getRange(2, kolStatus, Math.max(sh.getMaxRows() - 1, 1), 1).setDataValidation(aturan);
  });

  var p = ss.getSheetByName('Pengaturan') || ss.insertSheet('Pengaturan');
  if (p.getLastRow() === 0) {
    p.appendRow(['kode', 'jenis', 'wa_tujuan', 'aktif']);
    p.getRange(1, 1, 1, 4).setFontWeight('bold').setBackground('#d9f2f1');
    p.getRange('C:C').setNumberFormat('@');
    p.setFrozenRows(1);
  }
  var ada = p.getDataRange().getValues().map(function (r) { return String(r[0]); });
  JENIS.forEach(function (j) {
    if (ada.indexOf(j.kode) < 0) p.appendRow([j.kode, j.nama, CONFIG.WA_DEFAULT, 'YA']);
  });

  var re = ss.getSheetByName('Rekap Email') || ss.insertSheet('Rekap Email');
  if (re.getLastRow() === 0) {
    re.appendRow(['lingkup', 'email', 'keterangan']);
    re.getRange(1, 1, 1, 3).setFontWeight('bold').setBackground('#d9f2f1');
    re.setFrozenRows(1);
    re.appendRow(['D3', '', 'isi email Kaprodi D3 (boleh beberapa, pisahkan koma)']);
    re.appendRow(['D4', '', 'isi email Kaprodi D4']);
    re.appendRow(['Prof', '', 'isi email Kaprodi Profesi']);
    re.appendRow(['semua', '', 'menerima rekap semua prodi']);
    re.appendRow(['DATA', '', 'Kepala Unit Lab: rekap surat data awal']);
    re.appendRow(['KMB', '', 'Tim akademik: rekap surat pengembalian']);
  }
  var ko = ss.getSheetByName('Komplain Nilai');
  if (ko) ko.getRange(1, kolom_(ko, 'ID Dosen'), ko.getMaxRows(), 1).setNumberFormat('@');
  if (!PropertiesService.getScriptProperties().getProperty('PORTAL_SHEET_ID')) {
    Logger.log('PERHATIAN: Properti Skrip PORTAL_SHEET_ID belum diisi (ID Google Sheet portal Gizi-Link, untuk daftar dosen Komplain Nilai).');
  }

  folderLampiran_();   // folder lampiran (sekaligus meminta izin Google Drive)

  if (!PropertiesService.getScriptProperties().getProperty('SSO_SECRET')) {
    Logger.log('PERHATIAN: Properti Skrip SSO_SECRET belum diisi. Salin dari Apps Script portal Gizi-Link.');
  }
  Logger.log('Setup selesai. Tab dibuat: ' + JENIS.map(function (j) { return j.tab; }).join(', ') + ', Pengaturan.');
}

function headerJenis_(j) {
  return KOLOM_AWAL.concat(j.field.map(function (f) { return f.label; }),
    adminField_(j).map(function (f) { return f.label; }), j.kolomAdmin || [], KOLOM_AKHIR);
}

/* ===================== WEB APP ===================== */
function doGet() {
  return json_({ ok: true, layanan: 'Layanan Permohonan Gizi-Link', status: 'aktif' });
}

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);

    // Dosen/staf (Kaprodi, admin): mode pantau
    var staf = verifikasiStafSSO_(req.token);
    if (staf) {
      var lingkup = lingkupStaf_(staf);
      if (req.aksi === 'badge') return json_({ ok: true, jumlah: (lingkup.length ? hitungBaru_(lingkup) : 0) + hitungDosen_(staf), label: 'baru' });
      // Semua dosen: kotak masuk Komplain Nilai yang dikirim Kaprodi kepadanya
      if (req.aksi === 'pantau') return json_(pantau_(staf, lingkup));
      if (req.aksi === 'tanggapi') return json_(tanggapi_(staf, req));
      if (!lingkup.length) return json_({ ok: false, kode: 'AKSES', pesan: 'Akun Anda belum diberi akses pemantauan permohonan. Hubungi admin jurusan.' });
      if (req.aksi === 'kirimDosen') return json_(kirimDosen_(staf, lingkup, req));
      if (req.aksi === 'ubahStatus') return json_(ubahStatus_(staf, lingkup, req));
      if (req.aksi === 'teruskan') return json_(teruskan_(staf, lingkup, req));
      if (req.aksi === 'usulkan') return json_(usulkan_(staf, lingkup, req));
      if (req.aksi === 'aturUsulan') return json_(aturUsulan_(staf, lingkup, req));
      if (req.aksi === 'berkas') return json_(ambilBerkas_(staf, lingkup, req));
      return json_({ ok: false, pesan: 'Aksi tidak dikenal.' });
    }

    var mhs = verifikasiSSO_(req.token);
    if (!mhs) return json_({ ok: false, kode: 'AUTH', pesan: 'Sesi Gizi-Link berakhir. Silakan masuk lagi.' });
    if (req.aksi === 'badge') return json_({ ok: true, jumlah: 0 });
    if (req.aksi === 'muat') return json_(muat_(mhs));
    if (req.aksi === 'ajukan') return json_(ajukan_(mhs, req));
    return json_({ ok: false, pesan: 'Aksi tidak dikenal.' });
  } catch (err) {
    return json_({ ok: false, pesan: 'Terjadi gangguan di server: ' + (err.message || err) });
  }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ===================== MUAT: daftar layanan + riwayat ===================== */
function muat_(mhs) {
  var atur = pengaturan_();
  var dosen = null;
  try { dosen = daftarDosen_().map(function (d) { return d.nama; }); } catch (e) { Logger.log(e.message); }
  var layanan = JENIS.filter(function (j) {
    if (j.field.some(function (f) { return f.tipe === 'dosen'; }) && !(dosen && dosen.length)) return false;   // daftar dosen belum tersambung
    return (!atur[j.kode] || atur[j.kode].aktif) && prodiBoleh_(j, mhs.prodi);
  }).map(function (j) {
    var field = j.field.map(function (f) {
      if (f.tipe === 'dosen') return Object.assign({}, f, { tipe: 'pilih', opsi: dosen });
      return f.opsiProdi ? Object.assign({}, f, { opsi: opsiUntuk_(f, mhs.prodi), opsiProdi: undefined }) : f;
    });
    return { kode: j.kode, nama: j.nama, ringkas: j.ringkas, ikon: j.ikon, warna: j.warna, field: field, surat: !!(j.surat || j.kolektif), kolektif: !!j.kolektif };
  });
  return { ok: true, profil: profilPublik_(mhs), layanan: layanan, riwayat: riwayat_(mhs.nim) };
}

function riwayat_(nim) {
  var ss = SpreadsheetApp.getActive(), target = normNim_(nim), out = [];
  var tz = CONFIG.ZONA;
  var atur = pengaturan_();
  JENIS.forEach(function (j) {
    var sh = ss.getSheetByName(j.tab);
    if (!sh || sh.getLastRow() < 2) return;
    var data = sh.getDataRange().getValues(), h = data[0].map(String);
    var iNo = h.indexOf('No. Registrasi'), iW = h.indexOf('Waktu Pengajuan'), iN = h.indexOf('NIM'),
      iS = h.indexOf('Status'), iC = h.indexOf('Catatan Admin');
    for (var r = 1; r < data.length; r++) {
      if (normNim_(data[r][iN]) !== target) continue;
      var w = data[r][iW];
      out.push({
        no: String(data[r][iNo]), kode: j.kode, jenis: j.nama, ikon: j.ikon,
        waktu: w instanceof Date ? Utilities.formatDate(w, tz, 'yyyy-MM-dd HH:mm') : String(w),
        status: String(data[r][iS] || 'Diajukan'), catatan: iC >= 0 ? String(data[r][iC] || '') : ''
      });
      // Pesan WA disusun ulang dari baris tersimpan → mahasiswa bisa mengirim (ulang) kapan saja
      var isi = {};
      j.field.forEach(function (f) { var k = h.indexOf(f.label); isi[f.id] = k >= 0 ? nilaiSel_(data[r][k]) : ''; });
      var mhs = { nim: String(data[r][iN]), nama: String(data[r][h.indexOf('Nama')] || ''), prodi: String(data[r][h.indexOf('Prodi')] || ''), kelas: String(data[r][h.indexOf('Kelas')] || '') };
      var item = out[out.length - 1];
      // WA ke Direktorat hanya dikirim Kaprodi dari menu pantau (fungsi kontrol), bukan oleh mahasiswa.
      if (j.surat || j.cariSurat) item.surat = true;
    }
  });
  out.sort(function (a, b) { return a.waktu < b.waktu ? 1 : -1; });
  return out;
}

/* ===================== AJUKAN ===================== */
function ajukan_(mhs, req) {
  var j = JENIS.filter(function (x) { return x.kode === req.kode; })[0];
  if (!j) return { ok: false, pesan: 'Jenis permohonan tidak dikenal.' };
  var atur = pengaturan_()[j.kode] || { wa: CONFIG.WA_DEFAULT, aktif: true };
  if (!atur.aktif) return { ok: false, pesan: 'Layanan ini sedang ditutup sementara.' };
  if (!prodiBoleh_(j, mhs.prodi)) return { ok: false, pesan: 'Layanan ini tidak tersedia untuk prodi Anda.' };

  // Validasi isian di server
  var isi = {}, data = req.data || {}, dosenTerpilih = null;
  for (var i = 0; i < j.field.length; i++) {
    var f = j.field[i];
    if (f.tipe === 'berkas') {   // berkas dikirim terpisah (req.berkas), disimpan ke Drive di bawah
      var adaBerkas = (req.berkas || []).some(function (b) { return b && b.id === f.id && b.data; });
      if (f.wajib && !adaBerkas) return { ok: false, pesan: f.label + ' wajib diunggah.' };
      isi[f.id] = '';
      continue;
    }
    var v = String(data[f.id] == null ? '' : data[f.id]).trim().slice(0, CONFIG.MAKS_TEKS);
    if (f.wajib && !v) return { ok: false, pesan: f.label + ' wajib diisi.' };
    if (v && f.tipe === 'dosen') {
      dosenTerpilih = cariDosen_(v);
      if (!dosenTerpilih) return { ok: false, pesan: 'Dosen pengampu tidak ditemukan. Muat ulang halaman lalu pilih lagi.' };
    }
    if (v && f.tipe === 'pilih' && opsiUntuk_(f, mhs.prodi).indexOf(v) < 0) return { ok: false, pesan: f.label + ' tidak valid.' };
    if (v && (f.tipe === 'angka' || f.tipe === 'rupiah')) { v = v.replace(/[^\d]/g, ''); if (!v) return { ok: false, pesan: f.label + ' harus berupa angka.' }; }
    if (v && f.tipe === 'tanggal' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return { ok: false, pesan: f.label + ' tidak valid.' };
    if (v && f.tipe === 'hp') { v = v.replace(/[^\d+]/g, ''); if (v.replace(/\D/g, '').length < 9) return { ok: false, pesan: 'Nomor HP tidak valid.' }; }
    if (v && f.id === 'nik' && v.length !== 16) return { ok: false, pesan: 'NIK harus 16 digit.' };
    if (v && f.id === 'nik') v = "'" + v;                      // simpan sebagai teks (16 digit melebihi presisi angka Sheet)
    if (/^[=+\-@]/.test(v) && f.tipe !== 'hp') v = "'" + v;   // cegah isian dibaca sebagai rumus
    isi[f.id] = v;
  }
  var batas = '';
  if (j.komplain) {
    var tglNilai = new Date(isi.tanggal_nilai + 'T00:00:00+08:00');
    if (tglNilai.getTime() > Date.now()) return { ok: false, pesan: 'Tanggal nilai diumumkan tidak boleh di masa depan.' };
    batas = labelBatas_(isi.tanggal_nilai, new Date());
  }
  // Isian berpasangan (instansi_n + alamat_n): bila salah satu diisi, pasangannya wajib
  for (var g = 1; g <= 4; g++) {
    if (!('instansi_' + g in isi)) continue;
    if (!!isi['instansi_' + g] !== !!isi['alamat_' + g]) return { ok: false, pesan: 'Lengkapi nama dan alamat instansi tujuan ' + g + '.' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = SpreadsheetApp.getActive().getSheetByName(j.tab);
    if (!sh) throw new Error('Tab "' + j.tab + '" belum ada. Jalankan fungsi setup.');
    var h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);

    // Cegah dobel: permohonan jenis yang sama masih berstatus Diajukan
    // (Komplain Nilai: boleh beberapa, asal mata kuliahnya berbeda / komplain lama sudah diputuskan)
    if (sh.getLastRow() > 1) {
      var lama = sh.getRange(2, 1, sh.getLastRow() - 1, h.length).getValues();
      var iN = h.indexOf('NIM'), iS = h.indexOf('Status'), iNo = h.indexOf('No. Registrasi');
      var iMk = h.indexOf('Nama mata kuliah'), normMk = function (x) { return String(x || '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
      for (var r = 0; r < lama.length; r++) {
        if (normNim_(lama[r][iN]) !== normNim_(mhs.nim)) continue;
        if (j.komplain) {
          var st = String(lama[r][iS] || 'Diajukan');
          if (st !== 'Selesai' && st !== 'Ditolak' && normMk(lama[r][iMk]) === normMk(isi.mata_kuliah)) {
            return { ok: false, pesan: 'Komplain nilai mata kuliah ini (' + lama[r][iNo] + ') masih diproses.' };
          }
          continue;
        }
        if (String(lama[r][iS] || 'Diajukan') === 'Diajukan') {
          return { ok: false, pesan: 'Anda masih punya permohonan yang sama (' + lama[r][iNo] + ') dengan status Diajukan. Tunggu sampai diproses.' };
        }
      }
    }

    var now = new Date();
    var no = nomorBaru_(sh, h, j.kode, now);

    // Simpan berkas lampiran (PDF gabungan) ke folder Drive jurusan — privat, hanya dibuka lewat aplikasi
    var berkasF = j.field.filter(function (x) { return x.tipe === 'berkas'; });
    for (var bi = 0; bi < berkasF.length; bi++) {
      var bf = berkasF[bi];
      if (h.indexOf(bf.label) < 0) throw new Error('Kolom "' + bf.label + '" belum ada di tab ' + j.tab + '. Jalankan fungsi setup.');
      var kiriman = (req.berkas || []).filter(function (b) { return b && b.id === bf.id && b.data; })[0];
      if (!kiriman) continue;
      var hasil = simpanBerkas_(kiriman.data, no + ' Lampiran ' + j.nama.replace(/^Permohonan\s+/i, '') + ' - ' + (mhs.nama || mhs.nim) + '.pdf');
      if (!hasil.ok) return hasil;
      isi[bf.id] = hasil.url;
    }

    var baris = h.map(function (kol) {
      switch (kol) {
        case 'No. Registrasi': return no;
        case 'Waktu Pengajuan': return now;
        case 'NIM': return mhs.nim;
        case 'Nama': return mhs.nama || '';
        case 'Prodi': return mhs.prodi || '';
        case 'Kelas': return mhs.kelas || '';
        case 'Angkatan': return mhs.angkatan ? "'" + mhs.angkatan : '';
        case 'Status': return 'Diajukan';
        case 'Catatan Admin': return '';
        case 'Diperbarui': return '';
        case 'ID Dosen': return dosenTerpilih ? "'" + dosenTerpilih.id : '';
        case 'Batas 3x24 Jam': return batas;
      }
      var f = j.field.filter(function (x) { return x.label === kol; })[0];
      return f ? isi[f.id] : '';
    });
    sh.appendRow(baris);
    sh.getRange(sh.getLastRow(), h.indexOf('Waktu Pengajuan') + 1).setNumberFormat('dd/MM/yyyy HH:mm');

    if (j.komplain) return { ok: true, no: no, komplain: true, lewat: batas.indexOf('LEWAT') === 0, batas: batas };
    if (j.surat || j.kolektif) return { ok: true, no: no, surat: true, kolektif: !!j.kolektif };
    return { ok: true, no: no };
  } finally {
    lock.releaseLock();
  }
}

function nomorBaru_(sh, h, kode, now) {
  var prefix = kode + '-' + Utilities.formatDate(now, CONFIG.ZONA, 'yyMM') + '-';
  var max = 0;
  if (sh.getLastRow() > 1) {
    sh.getRange(2, h.indexOf('No. Registrasi') + 1, sh.getLastRow() - 1, 1).getValues().forEach(function (r) {
      var v = String(r[0]);
      if (v.indexOf(prefix) === 0) max = Math.max(max, Number(v.slice(prefix.length)) || 0);
    });
  }
  return prefix + ('00' + (max + 1)).slice(-3);
}

/* ===================== PANTAU (KAPRODI / ADMIN) ===================== */
/**
 * Wewenang seorang staf, dari kolom "Permohonan" di sheet Staf portal (ikut di dalam token).
 * Isinya boleh campuran PRODI dan JENIS, dipisah koma:
 *   Prodi : D3, D4, Prof, semua
 *   Jenis : UKT, BSW, DATA, KMB   (kode di daftar JENIS)
 * Aturan: jenis tidak ditulis = semua jenis; prodi tidak ditulis = semua prodi.
 * Contoh:
 *   "D3, UKT, BSW" → Kaprodi D3, hanya angsuran UKT & ket. beasiswa prodi D3
 *   "DATA"         → Kepala Unit Lab, semua surat data awal dari semua prodi
 *   "KMB"          → Tim akademik, semua surat pengembalian dari semua prodi
 *   "semua"        → Ketua Jurusan, semuanya
 */
function lingkupStaf_(staf) {
  return String(staf.permohonan || '').split(/[,;]/).map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean);
}

function kodeJenis_() {
  return JENIS.map(function (j) { return j.kode.toLowerCase(); });
}

function pisahLingkup_(lingkup) {
  var kode = kodeJenis_();
  return {
    jenis: lingkup.filter(function (l) { return kode.indexOf(l) >= 0; }),
    prodi: lingkup.filter(function (l) { return kode.indexOf(l) < 0; })
  };
}

/** o = baris permohonan (punya o['Prodi'] dan o._j), atau teks prodi saja. */
function dalamLingkup_(lingkup, o) {
  if (!lingkup.length) return false;
  var b = pisahLingkup_(lingkup);
  var prodi = typeof o === 'object' ? o['Prodi'] : o;
  var kode = typeof o === 'object' && o._j ? o._j.kode.toLowerCase() : '';
  var p = String(prodi || '').toLowerCase();
  var okJenis = !b.jenis.length || (kode && b.jenis.indexOf(kode) >= 0);
  var okProdi = !b.prodi.length || b.prodi.some(function (l) { return l === 'semua' || p.indexOf(l) >= 0; });
  return okJenis && okProdi;
}

/** Teks wewenang untuk ditampilkan di aplikasi, mis. "Prodi D3 · Angsuran UKT, Ket. Beasiswa". */
function labelLingkup_(lingkup) {
  var b = pisahLingkup_(lingkup);
  var prodi = !b.prodi.length || b.prodi.indexOf('semua') >= 0 ? 'Semua prodi'
    : 'Prodi ' + b.prodi.map(function (x) { return x === 'prof' ? 'Profesi' : x.toUpperCase(); }).join(', ');
  var jenis = b.jenis.length ? JENIS.filter(function (j) { return b.jenis.indexOf(j.kode.toLowerCase()) >= 0; })
    .map(function (j) { return j.nama; }).join(', ') : 'Semua jenis';
  return prodi + ' · ' + jenis;
}

function jenisLingkup_(lingkup) {
  var b = pisahLingkup_(lingkup);
  return JENIS.filter(function (j) { return !b.jenis.length || b.jenis.indexOf(j.kode.toLowerCase()) >= 0; });
}

/** Semua baris permohonan (seluruh jenis) dalam bentuk objek. */
function semuaBaris_() {
  var ss = SpreadsheetApp.getActive(), out = [];
  JENIS.forEach(function (j) {
    var sh = ss.getSheetByName(j.tab);
    if (!sh || sh.getLastRow() < 2) return;
    var data = sh.getDataRange().getValues(), h = data[0].map(String);
    for (var r = 1; r < data.length; r++) {
      var o = { _j: j, _sh: sh, _row: r + 1, _h: h };
      h.forEach(function (k, i) { o[k] = data[r][i]; });
      if (!o['No. Registrasi']) continue;
      out.push(o);
    }
  });
  return out;
}

function hitungBaru_(lingkup) {
  return semuaBaris_().filter(function (o) {
    var st = String(o['Status'] || 'Diajukan');
    return dalamLingkup_(lingkup, o) && (st === 'Diajukan' || (o._j.komplain && st === 'Ditanggapi Dosen'));
  }).length;
}

/** Nilai sel → teks; tanggal (yang otomatis jadi Date di Sheet) → yyyy-MM-dd. */
function nilaiSel_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, CONFIG.ZONA, 'yyyy-MM-dd');
  return String(v == null ? '' : v).replace(/^'/, '');
}

function fmtWaktu_(w) {
  return w instanceof Date ? Utilities.formatDate(w, CONFIG.ZONA, 'yyyy-MM-dd HH:mm') : String(w || '');
}

function pantau_(staf, lingkup) {
  var atur = pengaturan_();
  var list = semuaBaris_().filter(function (o) { return dalamLingkup_(lingkup, o); }).map(function (o) {
    var j = o._j, isi = {};
    j.field.forEach(function (f) { isi[f.id] = nilaiSel_(o[f.label]); });
    var mhs = { nim: String(o['NIM']), nama: String(o['Nama'] || ''), prodi: String(o['Prodi'] || ''), kelas: String(o['Kelas'] || '') };
    var waktu = o['Waktu Pengajuan'] instanceof Date ? o['Waktu Pengajuan'] : new Date();
    return {
      no: String(o['No. Registrasi']), kode: j.kode, jenis: j.nama, ikon: j.ikon,
      waktu: fmtWaktu_(o['Waktu Pengajuan']), nim: mhs.nim, nama: mhs.nama, prodi: mhs.prodi, kelas: mhs.kelas,
      status: String(o['Status'] || 'Diajukan'), catatan: String(o['Catatan Admin'] || ''),
      diperbarui: String(o['Diperbarui'] || ''),
      rincian: j.field.filter(function (f) { return !(f.grup && !isi[f.id]) && f.tipe !== 'berkas'; })
        .map(function (f) { return { label: f.label, nilai: nilaiTampil_(f, isi[f.id]) }; }),
      kolektif: !!j.kolektif,
      komplain: !!j.komplain,
      statusOpsi: j.status || CONFIG.STATUS,
      batas: String(o['Batas 3x24 Jam'] || ''),
      catatanDosen: String(o['Catatan untuk Dosen'] || ''),
      dikirim: String(o['Dikirim ke Dosen'] || ''),
      hasil: String(o['Hasil Tanggapan Dosen'] || ''),
      nilaiBaru: nilaiSel_(o['Nilai Baru']),
      penjelasan: String(o['Penjelasan Dosen'] || ''),
      ditanggapi: String(o['Ditanggapi Dosen'] || ''),
      angkatan: nilaiSel_(o['Angkatan']),
      noUsulan: String(o['No. Usulan'] || ''),
      hp: normWa_(isi.no_hp),
      berkas: j.field.some(function (f) { return f.tipe === 'berkas' && isi[f.id]; }),
      waDirektorat: tanpaWa_(j) ? '' : normWa_((atur[j.kode] || {}).wa || CONFIG.WA_DEFAULT),
      pesanDirektorat: tanpaWa_(j) ? '' : pesanWa_(j, mhs, isi, String(o['No. Registrasi']), waktu, staf),
      surat: j.surat || '',
      isi: isi,
      adminField: adminField_(j),
      adminIsi: adminField_(j).reduce(function (a, f) {
        a[f.id] = nilaiSel_(o[f.label]);
        return a;
      }, {})
    };
  });
  list.sort(function (a, b) { return a.waktu < b.waktu ? 1 : -1; });
  var jenis = lingkup.length ? jenisLingkup_(lingkup) : [];
  var adaKomplain = jenis.some(function (j) { return j.komplain; });
  var status = adaKomplain
    ? (jenis.every(function (j) { return j.komplain; }) ? STATUS_KOMPLAIN : ['Diajukan', 'Dikirim ke Dosen', 'Ditanggapi Dosen', 'Diproses', 'Selesai', 'Ditolak'])
    : CONFIG.STATUS;
  var dosen = [];
  if (adaKomplain) { try { dosen = daftarDosen_().map(function (d) { return d.nama; }); } catch (e) { Logger.log(e.message); } }
  return {
    ok: true,
    staf: { nama: staf.nama, lingkup: lingkup, label: lingkup.length ? labelLingkup_(lingkup) : 'Dosen' },
    jenis: jenis.map(function (j) { return { kode: j.kode, nama: j.nama, ikon: j.ikon }; }),
    status: status,
    data: list,
    daftarDosen: dosen,
    komplainSaya: komplainDosen_(staf)
  };
}

function ubahStatus_(staf, lingkup, req) {
  var status = String(req.status || '');
  var catatan = String(req.catatan || '').trim().slice(0, 500);
  if (/^[=+\-@]/.test(catatan)) catatan = "'" + catatan;

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var o = semuaBaris_().filter(function (x) { return String(x['No. Registrasi']) === String(req.no); })[0];
    if (!o) return { ok: false, pesan: 'Permohonan tidak ditemukan.' };
    if (!dalamLingkup_(lingkup, o)) return { ok: false, pesan: 'Permohonan ini di luar wewenang Anda.' };
    if ((o._j.status || CONFIG.STATUS).indexOf(status) < 0) return { ok: false, pesan: 'Status tidak valid.' };
    var h = o._h, sh = o._sh;
    var jejak = Utilities.formatDate(new Date(), CONFIG.ZONA, 'dd/MM/yyyy HH:mm') + ' · ' + (staf.nama || staf.id);
    sh.getRange(o._row, h.indexOf('Status') + 1).setValue(status);
    sh.getRange(o._row, h.indexOf('Catatan Admin') + 1).setValue(catatan);
    if (h.indexOf('Diperbarui') >= 0) sh.getRange(o._row, h.indexOf('Diperbarui') + 1).setValue(jejak);
    var adm = req.admin || {};
    adminField_(o._j).forEach(function (f) {
      if (!(f.id in adm)) return;
      var k = h.indexOf(f.label);
      if (k < 0) return;
      var v = String(adm[f.id] || '').trim().slice(0, 300);
      if (/^[=+\-@]/.test(v)) v = "'" + v;
      sh.getRange(o._row, k + 1).setNumberFormat('@').setValue(v);
    });
    return { ok: true, status: status, catatan: catatan.replace(/^'/, ''), diperbarui: jejak };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Kaprodi menekan "Teruskan ke admin Direktorat" → dicatat otomatis:
 * status Diajukan → Diproses, catatan untuk mahasiswa, dan jejak siapa yang meneruskan.
 */
function teruskan_(staf, lingkup, req) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var o = semuaBaris_().filter(function (x) { return String(x['No. Registrasi']) === String(req.no); })[0];
    if (!o) return { ok: false, pesan: 'Permohonan tidak ditemukan.' };
    if (!dalamLingkup_(lingkup, o)) return { ok: false, pesan: 'Permohonan ini di luar wewenang Anda.' };
    if (tanpaWa_(o._j)) return { ok: false, pesan: 'Jenis ini diproses lewat Srikandi.' };
    var h = o._h, sh = o._sh, sekarang = new Date();
    var tgl = Utilities.formatDate(sekarang, CONFIG.ZONA, 'dd/MM/yyyy');
    var jejak = Utilities.formatDate(sekarang, CONFIG.ZONA, 'dd/MM/yyyy HH:mm') + ' · ' + (staf.nama || staf.id) + ' · diteruskan ke Direktorat';
    var status = String(o['Status'] || 'Diajukan');
    var catatan = String(o['Catatan Admin'] || '');
    if (status === 'Diajukan') {
      status = 'Diproses';
      catatan = 'Sudah diteruskan Kaprodi ke bagian akademik Direktorat (' + tgl + ').';
      sh.getRange(o._row, h.indexOf('Status') + 1).setValue(status);
      sh.getRange(o._row, h.indexOf('Catatan Admin') + 1).setValue(catatan);
    }
    if (h.indexOf('Diperbarui') >= 0) sh.getRange(o._row, h.indexOf('Diperbarui') + 1).setValue(jejak);
    return { ok: true, status: status, catatan: catatan, diperbarui: jejak };
  } finally {
    lock.releaseLock();
  }
}

/* ===================== USULAN KOLEKTIF (Pengembalian ke instansi) ===================== */
/**
 * Admin memilih beberapa permohonan (1 prodi + 1 jalur) → diberi No. Usulan yang sama,
 * status Diproses. Nota dinas .docx dibuat di aplikasi dari data yang sama.
 */
function usulkan_(staf, lingkup, req) {
  var nos = (req.nos || []).map(String);
  if (!nos.length) return { ok: false, pesan: 'Pilih minimal satu mahasiswa.' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var semua = semuaBaris_();
    var pilih = semua.filter(function (o) { return nos.indexOf(String(o['No. Registrasi'])) >= 0; });
    if (pilih.length !== nos.length) return { ok: false, pesan: 'Sebagian permohonan tidak ditemukan. Muat ulang halaman.' };
    var kunci = '';
    for (var i = 0; i < pilih.length; i++) {
      var o = pilih[i];
      if (!o._j.kolektif) return { ok: false, pesan: o['No. Registrasi'] + ' bukan permohonan pengembalian.' };
      if (!dalamLingkup_(lingkup, o)) return { ok: false, pesan: o['No. Registrasi'] + ' di luar wewenang Anda.' };
      if (o['No. Usulan']) return { ok: false, pesan: o['Nama'] + ' sudah masuk usulan ' + o['No. Usulan'] + '.' };
      if (String(o['Status'] || 'Diajukan') !== 'Diajukan') return { ok: false, pesan: o['Nama'] + ' berstatus ' + o['Status'] + ' (sudah diproses).' };
      var k = o._j.kode === 'KMB' ? 'KMB|' + kelompokProdi_(o['Prodi']) + '|' + nilaiSel_(o['Jalur']) : o._j.kode;
      if (kunci && k !== kunci) return { ok: false, pesan: o._j.kode === 'KMB' || kunci.indexOf('KMB') === 0 ? 'Satu usulan hanya untuk satu jenis, satu prodi, dan satu jalur.' : 'Satu usulan hanya untuk satu jenis permohonan.' };
      kunci = k;
    }
    var now = new Date();
    var prefix = 'USUL-' + Utilities.formatDate(now, CONFIG.ZONA, 'yyMM') + '-', max = 0;
    semua.forEach(function (o) {
      var v = String(o['No. Usulan'] || '');
      if (v.indexOf(prefix) === 0) max = Math.max(max, Number(v.slice(prefix.length)) || 0);
    });
    var noUsulan = prefix + ('0' + (max + 1)).slice(-2);
    var tgl = Utilities.formatDate(now, CONFIG.ZONA, 'dd/MM/yyyy');
    var catatan = String(pilih[0]._j.pesanUsulan || 'Masuk usulan kolektif ({no}, {tgl}).').replace('{no}', noUsulan).replace('{tgl}', tgl);
    var jejak = Utilities.formatDate(now, CONFIG.ZONA, 'dd/MM/yyyy HH:mm') + ' · ' + (staf.nama || staf.id) + ' · ' + noUsulan;
    pilih.forEach(function (o) { tulis_(o, { 'No. Usulan': noUsulan, 'Status': 'Diproses', 'Catatan Admin': catatan, 'Diperbarui': jejak }); });
    return { ok: true, noUsulan: noUsulan, status: 'Diproses', catatan: catatan, diperbarui: jejak };
  } finally {
    lock.releaseLock();
  }
}

/** aksi: 'selesai' (semua anggota usulan → Selesai) atau 'batal' (lepas No. Usulan, kembali Diajukan). */
function aturUsulan_(staf, lingkup, req) {
  var noUsulan = String(req.noUsulan || '');
  if (!noUsulan) return { ok: false, pesan: 'No. usulan kosong.' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var anggota = semuaBaris_().filter(function (o) { return String(o['No. Usulan'] || '') === noUsulan && dalamLingkup_(lingkup, o); });
    if (!anggota.length) return { ok: false, pesan: 'Usulan tidak ditemukan.' };
    var now = new Date();
    var jejak = Utilities.formatDate(now, CONFIG.ZONA, 'dd/MM/yyyy HH:mm') + ' · ' + (staf.nama || staf.id);
    var ubah;
    if (req.aksiUsulan === 'selesai') {
      ubah = { 'Status': 'Selesai', 'Catatan Admin': anggota[0]._j.pesanSelesai || 'Surat sudah terbit.', 'Diperbarui': jejak + ' · selesai' };
    } else if (req.aksiUsulan === 'batal') {
      ubah = { 'No. Usulan': '', 'Status': 'Diajukan', 'Catatan Admin': '', 'Diperbarui': jejak + ' · batal ' + noUsulan };
    } else return { ok: false, pesan: 'Aksi tidak dikenal.' };
    anggota.forEach(function (o) { tulis_(o, ubah); });
    return { ok: true, jumlah: anggota.length, ubah: ubah };
  } finally {
    lock.releaseLock();
  }
}

/* ===================== KOMPLAIN NILAI (jalur Kaprodi) ===================== */
/** "Tepat waktu" atau "LEWAT n hari" dihitung dari tanggal nilai diumumkan (akhir hari itu + 3x24 jam). */
function labelBatas_(tglIso, waktu) {
  var batas = new Date(tglIso + 'T23:59:59+08:00').getTime() + CONFIG.BATAS_KOMPLAIN_JAM * 3600 * 1000;
  if (waktu.getTime() <= batas) return 'Tepat waktu';
  return 'LEWAT ' + Math.ceil((waktu.getTime() - batas) / 86400000) + ' hari';
}

/**
 * Daftar dosen dari sheet Staf portal Gizi-Link (kolom ID & Nama).
 * Bila sheet Staf punya kolom "Dosen", baris berisi TIDAK tidak ikut (mis. PLP/admin).
 * Butuh Properti Skrip PORTAL_SHEET_ID = ID Google Sheet portal (bagian URL di antara /d/ dan /edit).
 */
function daftarDosen_() {
  var cache = CacheService.getScriptCache(), kunci = 'daftar_dosen_v1', ada = cache.get(kunci);
  if (ada) return JSON.parse(ada);
  var id = PropertiesService.getScriptProperties().getProperty('PORTAL_SHEET_ID');
  if (!id) throw new Error('Properti Skrip PORTAL_SHEET_ID belum diisi.');
  var sh = SpreadsheetApp.openById(String(id).trim()).getSheetByName('Staf');
  if (!sh || sh.getLastRow() < 2) return [];
  var data = sh.getDataRange().getDisplayValues();
  var head = data[0].map(function (x) { return String(x).trim().toLowerCase(); });
  var cari = function (pred) { for (var k = 0; k < head.length; k++) if (pred(head[k])) return k; return -1; };
  var iId = cari(function (x) { return x === 'id' || x.indexOf('nip') >= 0 || x.indexOf('id') === 0; });
  var iNama = cari(function (x) { return x.indexOf('nama') === 0; });
  var iDosen = cari(function (x) { return x === 'dosen'; });
  var list = [];
  for (var r = 1; r < data.length; r++) {
    var nama = String(data[r][iNama] || '').trim(), nip = String(data[r][iId] || '').trim().replace(/^'/, '');
    if (!nama || !nip) continue;
    if (iDosen >= 0 && String(data[r][iDosen]).trim().toUpperCase() === 'TIDAK') continue;
    list.push({ id: nip, nama: nama });
  }
  list.sort(function (a, b) { return a.nama.localeCompare(b.nama, 'id'); });
  cache.put(kunci, JSON.stringify(list), 600);
  return list;
}

function cariDosen_(nama) {
  var n = String(nama || '').trim().toLowerCase();
  return daftarDosen_().filter(function (d) { return d.nama.toLowerCase() === n; })[0] || null;
}

function normIdStaf_(v) {
  return String(v || '').replace(/['\s]/g, '').toLowerCase();
}

/** Komplain yang sudah dikirim Kaprodi ke dosen ini (kotak masuk dosen). */
function komplainDosen_(staf) {
  var saya = normIdStaf_(staf.id);
  return semuaBaris_().filter(function (o) {
    return o._j.komplain && normIdStaf_(o['ID Dosen']) === saya && String(o['Status'] || 'Diajukan') !== 'Diajukan' && o['Dikirim ke Dosen'];
  }).map(function (o) {
    var j = o._j, isi = {};
    j.field.forEach(function (f) { isi[f.id] = nilaiSel_(o[f.label]); });
    var st = String(o['Status'] || '');
    return {
      no: String(o['No. Registrasi']), waktu: fmtWaktu_(o['Waktu Pengajuan']),
      nama: String(o['Nama'] || ''), nim: String(o['NIM'] || ''), prodi: String(o['Prodi'] || ''), kelas: String(o['Kelas'] || ''),
      status: st,
      rincian: j.field.filter(function (f) { return f.id !== 'no_hp' && f.id !== 'dosen'; })
        .map(function (f) { return { label: f.label, nilai: nilaiTampil_(f, isi[f.id]), link: f.id === 'bukti' && /^https?:\/\//.test(isi[f.id]) }; }),
      catatanDosen: String(o['Catatan untuk Dosen'] || ''), dikirim: String(o['Dikirim ke Dosen'] || ''),
      hasil: String(o['Hasil Tanggapan Dosen'] || ''), nilaiBaru: nilaiSel_(o['Nilai Baru']),
      penjelasan: String(o['Penjelasan Dosen'] || ''), ditanggapi: String(o['Ditanggapi Dosen'] || ''),
      keputusan: st === 'Selesai' || st === 'Ditolak' ? String(o['Catatan Admin'] || '') : ''
    };
  }).sort(function (a, b) { return a.waktu < b.waktu ? 1 : -1; });
}

function hitungDosen_(staf) {
  try {
    return komplainDosen_(staf).filter(function (d) { return d.status === 'Dikirim ke Dosen'; }).length;
  } catch (e) { return 0; }
}

function bersih_(v, maks) {
  v = String(v == null ? '' : v).trim().slice(0, maks || 500);
  return /^[=+\-@]/.test(v) ? "'" + v : v;
}

/** Kaprodi/admin prodi: kirim komplain ke dosen pengampu (boleh ganti dosen / kirim ulang). */
function kirimDosen_(staf, lingkup, req) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var o = semuaBaris_().filter(function (x) { return String(x['No. Registrasi']) === String(req.no); })[0];
    if (!o || !o._j.komplain) return { ok: false, pesan: 'Komplain tidak ditemukan.' };
    if (!dalamLingkup_(lingkup, o)) return { ok: false, pesan: 'Komplain ini di luar wewenang Anda.' };
    var st = String(o['Status'] || 'Diajukan');
    if (st === 'Selesai' || st === 'Ditolak') return { ok: false, pesan: 'Komplain ini sudah diputuskan (' + st + ').' };
    var dosen = cariDosen_(req.dosen);
    if (!dosen) return { ok: false, pesan: 'Pilih dosen pengampu dari daftar.' };
    var now = new Date();
    var tgl = Utilities.formatDate(now, CONFIG.ZONA, 'dd/MM/yyyy');
    var jejak = Utilities.formatDate(now, CONFIG.ZONA, 'dd/MM/yyyy HH:mm') + ' · ' + (staf.nama || staf.id);
    var gantiDosen = normIdStaf_(o['ID Dosen']) !== normIdStaf_(dosen.id);
    var ubah = {
      'ID Dosen': "'" + dosen.id, 'Dosen pengampu': dosen.nama,
      'Catatan untuk Dosen': bersih_(req.catatanDosen, 500),
      'Dikirim ke Dosen': jejak + ' → ' + dosen.nama,
      'Status': 'Dikirim ke Dosen',
      'Catatan Admin': 'Komplain sedang dimintakan tanggapan dosen pengampu (' + tgl + ').',
      'Diperbarui': jejak + ' · dikirim ke dosen'
    };
    if (gantiDosen || st === 'Diajukan') {
      ubah['Hasil Tanggapan Dosen'] = ''; ubah['Nilai Baru'] = ''; ubah['Penjelasan Dosen'] = ''; ubah['Ditanggapi Dosen'] = '';
    }
    tulis_(o, ubah);
    return { ok: true, status: ubah['Status'], catatan: ubah['Catatan Admin'], diperbarui: ubah['Diperbarui'],
      dikirim: ubah['Dikirim ke Dosen'], dosen: dosen.nama, catatanDosen: String(ubah['Catatan untuk Dosen']).replace(/^'/, ''),
      reset: !!(gantiDosen || st === 'Diajukan') };
  } finally {
    lock.releaseLock();
  }
}

/** Dosen pengampu mengirim tanggapan ke Kaprodi. */
function tanggapi_(staf, req) {
  var hasil = String(req.hasil || '');
  if (['Nilai diubah', 'Nilai tetap'].indexOf(hasil) < 0) return { ok: false, pesan: 'Pilih hasil tanggapan.' };
  var nilaiBaru = bersih_(req.nilaiBaru, 50), penjelasan = bersih_(req.penjelasan, 1000);
  if (hasil === 'Nilai diubah' && !nilaiBaru) return { ok: false, pesan: 'Isi nilai setelah dikoreksi.' };
  if (!penjelasan) return { ok: false, pesan: 'Isi penjelasan untuk Kaprodi.' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var o = semuaBaris_().filter(function (x) { return String(x['No. Registrasi']) === String(req.no); })[0];
    if (!o || !o._j.komplain) return { ok: false, pesan: 'Komplain tidak ditemukan.' };
    if (normIdStaf_(o['ID Dosen']) !== normIdStaf_(staf.id)) return { ok: false, pesan: 'Komplain ini tidak ditujukan kepada Anda.' };
    var st = String(o['Status'] || '');
    if (st === 'Diajukan' || !o['Dikirim ke Dosen']) return { ok: false, pesan: 'Komplain ini belum dikirim Kaprodi kepada Anda.' };
    if (st !== 'Dikirim ke Dosen' && st !== 'Ditanggapi Dosen') return { ok: false, pesan: 'Komplain ini sudah diputuskan Kaprodi (' + st + ').' };
    var jejak = Utilities.formatDate(new Date(), CONFIG.ZONA, 'dd/MM/yyyy HH:mm') + ' · ' + (staf.nama || staf.id);
    var ubah = {
      'Hasil Tanggapan Dosen': hasil, 'Nilai Baru': hasil === 'Nilai diubah' ? nilaiBaru : '',
      'Penjelasan Dosen': penjelasan, 'Ditanggapi Dosen': jejak,
      'Status': 'Ditanggapi Dosen',
      'Catatan Admin': 'Dosen pengampu sudah memberi tanggapan. Menunggu keputusan Kaprodi.',
      'Diperbarui': jejak + ' · tanggapan dosen'
    };
    tulis_(o, ubah);
    return { ok: true, status: ubah['Status'], hasil: hasil, nilaiBaru: String(ubah['Nilai Baru']).replace(/^'/, ''),
      penjelasan: penjelasan.replace(/^'/, ''), ditanggapi: jejak };
  } finally {
    lock.releaseLock();
  }
}

/**
 * SEKALI JALAN (23/10/2026): permohonan Ket. Tidak Menerima Beasiswa yang sudah masuk usulan ke Direktur
 * tetapi belum Selesai dialihkan ke jalur baru (Surat Keterangan dari Jurusan).
 * No. Usulan dikosongkan, catatan mahasiswa diganti. Permohonan berstatus Selesai/Ditolak tidak diubah.
 */
function alihkanBeasiswaKeJurusan() {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var jejak = Utilities.formatDate(new Date(), CONFIG.ZONA, 'dd/MM/yyyy HH:mm') + ' · dialihkan ke Surat Keterangan Jurusan';
    var n = 0;
    semuaBaris_().forEach(function (o) {
      if (o._j.kode !== 'BSW') return;
      var st = String(o['Status'] || 'Diajukan');
      if (st === 'Selesai' || st === 'Ditolak') return;
      if (!o['No. Usulan'] && st === 'Diajukan') return;
      tulis_(o, {
        'No. Usulan': '', 'Status': 'Diproses',
        'Catatan Admin': 'Surat keterangan diterbitkan langsung oleh Jurusan Gizi (tidak lagi melalui Direktorat).',
        'Diperbarui': jejak + (o['No. Usulan'] ? ' (dari ' + o['No. Usulan'] + ')' : '')
      });
      n++;
    });
    Logger.log(n + ' permohonan beasiswa dialihkan ke jalur Surat Keterangan Jurusan.');
    return n;
  } finally {
    lock.releaseLock();
  }
}

function kelompokProdi_(prodi) {
  var p = String(prodi || '').toLowerCase();
  return p.indexOf('prof') >= 0 ? 'prof' : p.indexOf('d4') >= 0 ? 'd4' : p.indexOf('d3') >= 0 ? 'd3' : p;
}

/** Tulis beberapa kolom (berdasarkan judul kolom) pada satu baris permohonan. */
function tulis_(o, nilai) {
  Object.keys(nilai).forEach(function (kol) {
    var k = o._h.indexOf(kol);
    if (k < 0) return;
    var sel = o._sh.getRange(o._row, k + 1);
    if (kol === 'Nilai Baru' || kol === 'ID Dosen') sel.setNumberFormat('@');
    sel.setValue(nilai[kol]);
  });
}

/* ===================== REKAP EMAIL HARIAN ===================== */
/** Jalankan SEKALI untuk memasang jadwal rekap email tiap pagi pukul 07.00. */
function pasangRekapEmail() {
  ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'rekapHarian'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('rekapHarian').timeBased().everyDays(1).atHour(7).inTimezone(CONFIG.ZONA).create();
  Logger.log('Rekap email terpasang: setiap hari sekitar pukul 07.00 WITA.');
}

/** Kirim email rekap permohonan 24 jam terakhir ke Kaprodi (tab "Rekap Email"). */
function rekapHarian() {
  var sh = SpreadsheetApp.getActive().getSheetByName('Rekap Email');
  if (!sh || sh.getLastRow() < 2) return;
  var sejak = Date.now() - 24 * 3600 * 1000;
  var baru = semuaBaris_().filter(function (o) {
    var w = o['Waktu Pengajuan'];
    return w instanceof Date && w.getTime() >= sejak;
  });
  var menunggu = semuaBaris_().filter(function (o) { return String(o['Status'] || 'Diajukan') === 'Diajukan'; });

  sh.getDataRange().getValues().slice(1).forEach(function (r) {
    var lingkup = String(r[0] || '').split(/[,;]/).map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean);
    var email = String(r[1] || '').trim();
    if (!lingkup.length || !email) return;
    var milik = baru.filter(function (o) { return dalamLingkup_(lingkup, o); });
    if (!milik.length) return;   // tidak ada permohonan baru → tidak kirim email
    var tunggu = menunggu.filter(function (o) { return dalamLingkup_(lingkup, o); }).length;

    var baris = milik.map(function (o) {
      return '<tr><td style="padding:6px 8px;border-bottom:1px solid #e5eeee">' + esc_(o['No. Registrasi']) + '</td>' +
        '<td style="padding:6px 8px;border-bottom:1px solid #e5eeee">' + esc_(o._j.nama) + '</td>' +
        '<td style="padding:6px 8px;border-bottom:1px solid #e5eeee">' + esc_(o['Nama']) + '<br><small>' + esc_(o['NIM']) + ' · ' + esc_(o['Prodi']) + '</small></td>' +
        '<td style="padding:6px 8px;border-bottom:1px solid #e5eeee">' + esc_(o['Status'] || 'Diajukan') + '</td></tr>';
    }).join('');
    var html = '<div style="font-family:Arial,sans-serif;color:#12302f">' +
      '<h2 style="color:#00807e;margin:0 0 4px">Rekap Permohonan Mahasiswa</h2>' +
      '<p style="margin:0 0 12px;color:#5d7473">' + milik.length + ' permohonan baru dalam 24 jam terakhir · ' + tunggu + ' masih berstatus Diajukan</p>' +
      '<table style="border-collapse:collapse;font-size:13px;width:100%"><tr style="background:#e3f2f1;text-align:left">' +
      '<th style="padding:6px 8px">No.</th><th style="padding:6px 8px">Jenis</th><th style="padding:6px 8px">Mahasiswa</th><th style="padding:6px 8px">Status</th></tr>' +
      baris + '</table>' +
      '<p style="margin-top:16px"><a href="' + CONFIG.URL_APLIKASI + '" style="background:#00807e;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">Buka Layanan Permohonan</a></p>' +
      '<p style="color:#94a3b8;font-size:11px">Email otomatis dari Gizi-Link – Jurusan Gizi Poltekkes Kemenkes Makassar.</p></div>';
    MailApp.sendEmail({
      to: email,
      subject: '[Gizi-Link] ' + milik.length + ' permohonan mahasiswa baru',
      htmlBody: html
    });
  });
}

function esc_(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
}

/* ===================== PESAN WA ===================== */
var BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function tglIndo_(iso) {
  var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? Number(m[3]) + ' ' + BULAN[Number(m[2]) - 1] + ' ' + m[1] : iso;
}

function nilaiTampil_(f, v) {
  if (!v) return '-';
  v = String(v).replace(/^'/, '');
  if (f.tipe === 'rupiah') return 'Rp ' + String(v).replace(/\D/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  if (f.tipe === 'tanggal') return tglIndo_(v);
  return v;
}

function pesanWa_(j, mhs, isi, no, now, staf) {
  var waktu = Number(Utilities.formatDate(now, CONFIG.ZONA, 'd')) + ' ' +
    BULAN[Number(Utilities.formatDate(now, CONFIG.ZONA, 'M')) - 1] + ' ' +
    Utilities.formatDate(now, CONFIG.ZONA, 'yyyy, HH.mm') + ' WITA';
  var baris = [
    "Assalamu'alaikum, Bapak/Ibu Admin Akademik Direktorat.",
    'Bersama ini kami teruskan permohonan mahasiswa Jurusan Gizi berikut:',
    '',
    '📩 *' + j.nama.toUpperCase() + '*',
    'No. Registrasi : ' + no,
    'Tanggal        : ' + waktu,
    '',
    '👤 *Data Mahasiswa*',
    'Nama  : ' + (mhs.nama || '-'),
    'NIM   : ' + mhs.nim,
    'Prodi : ' + (mhs.prodi || '-') + (mhs.kelas ? ' – ' + mhs.kelas : ''),
    '',
    '📝 *Rincian*'
  ];
  j.field.forEach(function (f) {
    if (f.id === 'no_hp') return;
    if (f.tipe === 'berkas') {
      baris.push('Lampiran : ' + (f.bagian || []).map(function (b) { return b.label; }).join(', ') + ' (tersimpan di arsip jurusan)');
      return;
    }
    baris.push(f.label + ' : ' + nilaiTampil_(f, isi[f.id]));
  });
  baris.push('No. HP/WA : ' + (isi.no_hp || '-'));
  baris.push('', 'Mohon kiranya dapat diproses. Terima kasih.');
  if (staf && staf.nama) baris.push('', 'Hormat kami,', staf.nama);
  baris.push('',
    '_Dikirim melalui Gizi-Link – Jurusan Gizi Poltekkes Kemenkes Makassar_');
  return baris.join('\n');
}

/* ===================== BERKAS LAMPIRAN (Drive) ===================== */
/** Jenis yang tidak memakai tombol WA Direktorat: surat jurusan (Srikandi), usulan kolektif & komplain nilai. */
function tanpaWa_(j) {
  return !!j.kolektif || !!j.komplain || (!!j.surat && !j.waDirektorat);
}

/**
 * Folder "Lampiran Layanan Permohonan" di samping Google Sheet ini (dibuat otomatis).
 * Boleh diganti: isi Properti Skrip FOLDER_LAMPIRAN dengan ID folder lain.
 */
function folderLampiran_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('FOLDER_LAMPIRAN');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* folder dihapus → buat lagi */ } }
  var file = DriveApp.getFileById(SpreadsheetApp.getActive().getId());
  var induk = file.getParents().hasNext() ? file.getParents().next() : DriveApp.getRootFolder();
  var nama = 'Lampiran Layanan Permohonan';
  var ada = induk.getFoldersByName(nama);
  var folder = ada.hasNext() ? ada.next() : induk.createFolder(nama);
  props.setProperty('FOLDER_LAMPIRAN', folder.getId());
  return folder;
}

/** Simpan PDF (base64) ke folder lampiran. Berkas tetap privat (tidak dibagikan ke publik). */
function simpanBerkas_(b64, namaFile) {
  var bytes;
  try { bytes = Utilities.base64Decode(String(b64)); } catch (e) { return { ok: false, pesan: 'Berkas rusak. Coba unggah ulang.' }; }
  if (bytes.length > 15 * 1024 * 1024) return { ok: false, pesan: 'Berkas terlalu besar (maks. 15 MB).' };
  var kepala = Utilities.newBlob(bytes.slice(0, 5)).getDataAsString();
  if (kepala !== '%PDF-') return { ok: false, pesan: 'Berkas harus berupa PDF.' };
  var nama = String(namaFile).replace(/[\\\/:*?"<>|]/g, '-');
  var f = folderLampiran_().createFile(Utilities.newBlob(bytes, 'application/pdf', nama));
  return { ok: true, url: f.getUrl() };
}

/** Kaprodi/admin mengambil lampiran PDF sebuah permohonan (dicek sesuai wewenangnya). */
function ambilBerkas_(staf, lingkup, req) {
  var o = semuaBaris_().filter(function (x) { return String(x['No. Registrasi']) === String(req.no); })[0];
  if (!o) return { ok: false, pesan: 'Permohonan tidak ditemukan.' };
  if (!dalamLingkup_(lingkup, o)) return { ok: false, pesan: 'Permohonan ini di luar wewenang Anda.' };
  var f = o._j.field.filter(function (x) { return x.tipe === 'berkas'; })[0];
  var url = f ? String(o[f.label] || '') : '';
  var m = url.match(/[-\w]{25,}/);
  if (!m) return { ok: false, pesan: 'Permohonan ini tidak memiliki lampiran.' };
  var file;
  try { file = DriveApp.getFileById(m[0]); } catch (e) { return { ok: false, pesan: 'Berkas lampiran tidak ditemukan di Drive (mungkin terhapus).' }; }
  return { ok: true, nama: file.getName(), data: Utilities.base64Encode(file.getBlob().getBytes()) };
}


/* ===================== UTILITAS ===================== */
function pengaturan_() {
  var sh = SpreadsheetApp.getActive().getSheetByName('Pengaturan');
  var out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getDataRange().getDisplayValues().slice(1).forEach(function (r) {
    out[String(r[0]).trim()] = {
      wa: String(r[2] || '').trim() || CONFIG.WA_DEFAULT,
      aktif: String(r[3] || '').trim().toUpperCase() !== 'TIDAK'
    };
  });
  return out;
}

/** 0852… / +62852… / 62852… → 62852… */
function normWa_(v) {
  var s = String(v || '').replace(/\D/g, '');
  if (s.indexOf('0') === 0) s = '62' + s.slice(1);
  return s;
}

function kolom_(sh, nama) {
  return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String).indexOf(nama) + 1;
}

function normNim_(v) {
  return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0');
}

function profilPublik_(m) {
  return { nim: m.nim, nama: m.nama, prodi: m.prodi, kelas: m.kelas };
}

/** Verifikasi token Gizi-Link DOSEN/STAF. {id, nama, permohonan, ...} atau null. */
function verifikasiStafSSO_(token) {
  try {
    var rahasia = PropertiesService.getScriptProperties().getProperty('SSO_SECRET');
    var bagian = String(token || '').split('.');
    if (!rahasia || bagian.length !== 2) return null;
    var sig = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(bagian[0], rahasia));
    if (sig !== bagian[1]) return null;
    var p = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(bagian[0])).getDataAsString('UTF-8'));
    if (!p || p.jenis !== 'staf' || !p.id || !p.exp || Date.now() > Number(p.exp)) return null;
    return p;
  } catch (e) {
    return null;
  }
}

/**
 * Verifikasi token Gizi-Link MAHASISWA (sama dengan aplikasi lain).
 * Butuh Properti Skrip "SSO_SECRET" yang sama dengan Apps Script portal.
 */
function verifikasiSSO_(token) {
  try {
    var rahasia = PropertiesService.getScriptProperties().getProperty('SSO_SECRET');
    var bagian = String(token || '').split('.');
    if (!rahasia || bagian.length !== 2) return null;
    var sig = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(bagian[0], rahasia));
    if (sig !== bagian[1]) return null;
    var p = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(bagian[0])).getDataAsString('UTF-8'));
    if (!p || !p.nim || p.jenis === 'staf' || !p.exp || Date.now() > Number(p.exp)) return null;
    return p;
  } catch (e) {
    return null;
  }
}
