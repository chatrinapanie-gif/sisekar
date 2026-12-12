/**
 * Tipe data untuk Aplikasi SISEKAR
 * (Sistem Evaluasi Kepuasan Pasien dan Keluarga)
 * RSUD Aeramo - Kabupaten Nagekeo
 */

export type JamSurvei = '08.00 – 14.00 WITA' | '14.00 – 20.00 WITA';

export type JenisKelamin = 'L' | 'P';

export type Pendidikan = 'SD' | 'SMP' | 'SMA' | 'S1' | 'S2';

export type Pekerjaan = 'PNS' | 'TNI' | 'POLRI' | 'SWASTA' | 'WIRAUSAHA' | 'LAINNYA';

export type SkalaKepuasan = 1 | 2 | 3 | 4;

export interface SkalaOptionItem {
  value: 1 | 2 | 3 | 4;
  label: string;
  shortLabel?: string;
  emoji?: string;
  description?: string;
}

export interface QuestionItem {
  id: string;
  aspek: string;
  uraian: string;
  options?: SkalaOptionItem[];
  targetPoint?: 'q1' | 'q2' | 'q3' | 'q4' | 'q5' | 'q6' | 'q7' | 'q8' | 'q9'; // Penugasan point penilaian Q1 - Q9
}

export interface QuestionSection {
  id: string;
  title: string;
  description?: string;
  questions: QuestionItem[];
}

export interface AnswerDetail {
  qIndex: number;
  id: string;
  aspek: string;
  uraian: string;
  score: number;
  label: string;
}

export interface SurveySubmission {
  id: string;
  timestamp: string;
  localDateFormatted: string;
  
  // Sesuai Gambar 2:
  tanggalSurvei: string;
  jamSurvei: JamSurvei | string;
  namaPasien: string; // Opsional
  jenisKelamin: JenisKelamin | string;
  pendidikan: Pendidikan | string;
  usia: string | number;
  pekerjaan: Pekerjaan | string;
  pekerjaanLainnya?: string;
  jenisLayanan: string; // misal: Rawat Inap, Rawat Jalan, Farmasi, dll.
  ruangan?: string; // misal: Kamar Mawar 102, Poli Dalam, Bed 03
  
  // Jawaban Aspek Survei:
  answers: Record<string, SkalaKepuasan>; // map question id -> skala (1..4)
  answeredDetails?: AnswerDetail[];
  
  // Nilai Langsung Q1 s/d Q9 (0 jika pertanyaan tidak ada di unit/ruangan tersebut)
  q1?: number;
  q2?: number;
  q3?: number;
  q4?: number;
  q5?: number;
  q6?: number;
  q7?: number;
  q8?: number;
  q9?: number;

  // Statistik
  averageScore: number; // Skala 1 - 4
  ikmScore: number;     // Skala 0 - 100
  mutuLayanan: string;  // Sangat Baik (A), Baik (B), Kurang Baik (C), Tidak Baik (D)
  saran?: string;

  status: 'synced' | 'pending' | 'failed';
  syncedAt?: string;
  errorMessage?: string;
  devicePlatform: string;
  patientPin?: string;
}

export interface PatientPinToken {
  id: string;
  pin: string; // 6 digit unik, misal: '849102'
  status: 'active' | 'used' | 'revoked';
  createdAt: string;
  registeredPatientName?: string; // Nama pasien terdaftar, misal: 'CHATRINA HERLOFINA PANIE'
  registeredService?: string; // Layanan terdaftar, misal: 'Rawat Inap', 'IGD 24 Jam', 'Poli Gigi'
  registeredRoom?: string; // Kamar/Ruang, misal: 'Kamar Mawar 102'
  usedAt?: string;
  usedBy?: {
    namaPasien?: string;
    jenisLayanan?: string;
    submissionId?: string;
    ikmScore?: number;
  };
  label?: string; // misal: "Pasien Kamar 203" / "Poli Penyakit Dalam"
  notes?: string;
}

export interface AppConfig {
  appsScriptUrl: string;
  hasConfiguredUrl?: boolean;
  hospitalName: string;
  hospitalSubTitle: string;
  kioskMode: boolean;
  autoResetSeconds: number;
  requirePatientPin: boolean; // Mengharuskan PIN satu kali pakai untuk setiap pasien
}

export interface OneTimeSubmissionLock {
  isSubmitted: boolean;
  submissionId?: string;
  submittedAt?: string;
  namaPasien?: string;
  jenisLayanan?: string;
  mutuLayanan?: string;
  ikmScore?: number;
  usedPin?: string;
}

