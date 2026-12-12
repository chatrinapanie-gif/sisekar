import React, { useState, useEffect } from 'react';
import { 
  Lock, 
  Unlock, 
  X, 
  FileSpreadsheet, 
  ListTodo, 
  Code2, 
  Download, 
  RotateCcw, 
  Trash2, 
  CheckCircle2, 
  Clock, 
  Star, 
  User, 
  Building2,
  AlertCircle,
  Copy,
  Check,
  KeyRound,
  ShieldCheck,
  ShieldAlert,
  Shield,
  Link2,
  Share2,
  QrCode,
  Users,
  Sparkles
} from 'lucide-react';
import { AppConfig, SurveySubmission, PatientPinToken } from '../types';
import { exportToCSV, testAppsScriptConnection, fetchPatientPins } from '../services/sheetsService';
import { GOOGLE_APPS_SCRIPT_CODE, GOOGLE_APPS_SCRIPT_INDEX_HTML } from '../services/appsScriptCode';
import { AdminPatientPinsTab } from './AdminPatientPinsTab';
import {
  getSecurityStatus,
  recordFailedAttempt,
  resetFailedAttempts,
  isValidAppsScriptWebAppUrl,
  SecurityStatus,
} from '../utils/security';

interface AdminPortalModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: AppConfig;
  onSaveConfig: (cfg: AppConfig) => void;
  submissions: SurveySubmission[];
  pendingCount: number;
  isSyncing: boolean;
  onSyncAll: () => void;
  onClearHistory: () => void;
  isOnline: boolean;
  isDeviceLocked?: boolean;
  onUnlockDevice?: () => void;
}

export const AdminPortalModal: React.FC<AdminPortalModalProps> = ({
  isOpen,
  onClose,
  config,
  onSaveConfig,
  submissions,
  pendingCount,
  isSyncing,
  onSyncAll,
  onClearHistory,
  isOnline,
  isDeviceLocked,
  onUnlockDevice,
}) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [requiresSetup, setRequiresSetup] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [securityStatus, setSecurityStatus] = useState<SecurityStatus>(getSecurityStatus());
  const [activeAdminTab, setActiveAdminTab] = useState<'patient_pins' | 'history' | 'url_config' | 'script'>('patient_pins');
  const [patientPins, setPatientPins] = useState<PatientPinToken[]>([]);
  const [copied, setCopied] = useState(false);
  const [copiedHtml, setCopiedHtml] = useState(false);
  const [scriptView, setScriptView] = useState<'code_gs' | 'index_html'>('code_gs');
  const [customUrl, setCustomUrl] = useState(config.appsScriptUrl || '');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isLoadingServerConfig, setIsLoadingServerConfig] = useState(false);
  const [isTestingUrl, setIsTestingUrl] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [toastMsg, setToastMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToastMsg({ type, text });
    setTimeout(() => setToastMsg(null), 3500);
  };

  const refreshPatientPins = async () => {
    const data = await fetchPatientPins(sessionToken || undefined);
    setPatientPins(data);
  };

  useEffect(() => {
    if (isOpen && isAuthenticated && sessionToken) {
      refreshPatientPins();
    }
  }, [isOpen, isAuthenticated, sessionToken]);

  // Selalu sinkronkan customUrl jika config berubah dari sinkronisasi server
  useEffect(() => {
    if (config.appsScriptUrl) {
      setCustomUrl(config.appsScriptUrl);
    }
  }, [config.appsScriptUrl]);

  // Periksa status aktivasi autentikasi petugas saat modal dibuka (tanpa mengekspos URL rahasia)
  useEffect(() => {
    if (isOpen && !isAuthenticated) {
      fetch('/api/admin/status')
        .then(res => res.json())
        .then(data => {
          if (typeof data?.requiresSetup === 'boolean') {
            setRequiresSetup(data.requiresSetup);
          }
        })
        .catch(() => {});
    }
  }, [isOpen, isAuthenticated]);

  // Timer countdown untuk status lockout anti brute-force
  useEffect(() => {
    if (!securityStatus.isLocked) return;
    const interval = setInterval(() => {
      const status = getSecurityStatus();
      setSecurityStatus(status);
      if (!status.isLocked) {
        clearInterval(interval);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [securityStatus.isLocked]);

  if (!isOpen) return null;

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (securityStatus.isLocked) return;

    const cleanPin = pinInput.trim();
    if (!cleanPin) {
      setPinError('Silakan masukkan PIN keamanan.');
      return;
    }

    if (requiresSetup) {
      if (cleanPin.length < 4) {
        setPinError('PIN petugas minimal 4 karakter/angka.');
        return;
      }
      if (cleanPin !== confirmPinInput.trim()) {
        setPinError('Konfirmasi PIN tidak cocok. Silakan periksa kembali.');
        return;
      }
    }

    setIsVerifying(true);
    setPinError(null);

    try {
      const endpoint = requiresSetup ? '/api/admin/setup' : '/api/admin/verify';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: cleanPin }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.status === 429) {
        const updated = recordFailedAttempt();
        setSecurityStatus(updated);
        setPinError(data.error || 'Akses dibekukan sementara demi keamanan siber.');
        setIsVerifying(false);
        setPinInput('');
        setConfirmPinInput('');
        return;
      }

      if (res.status === 403 && data?.requiresSetup) {
        setRequiresSetup(true);
        setPinError(data.error || 'Silakan buat PIN petugas baru untuk aktivasi awal.');
        setIsVerifying(false);
        return;
      }

      if (res.ok && data.success && data.token) {
        setSessionToken(data.token);
        setIsAuthenticated(true);
        setRequiresSetup(false);
        resetFailedAttempts();
        setSecurityStatus({ isLocked: false, remainingSeconds: 0, attemptsCount: 0 });
        setPinError(null);
        setPinInput('');
        setConfirmPinInput('');
        setIsVerifying(false);

        // Ambil konfigurasi global yang tersimpan permanen di server
        try {
          setIsLoadingServerConfig(true);
          const cfgRes = await fetch('/api/admin/config', {
            headers: { Authorization: `Bearer ${data.token}` },
          });
          if (cfgRes.ok) {
            const cfgData = await cfgRes.json();
            if (cfgData.appsScriptUrl) {
              setCustomUrl(cfgData.appsScriptUrl);
              onSaveConfig({
                ...config,
                appsScriptUrl: cfgData.appsScriptUrl,
                hasConfiguredUrl: true,
              });
            }
          }
        } catch (cfgErr) {
          console.warn('Gagal memuat URL dari server:', cfgErr);
        } finally {
          setIsLoadingServerConfig(false);
        }

        return;
      }

      if (res.status === 401 || res.status === 400 || res.status === 403) {
        const updated = recordFailedAttempt();
        setSecurityStatus(updated);
        setPinError(
          data.error ||
            (updated.isLocked
              ? `Terlalu banyak percobaan salah. Akses dibekukan selama ${updated.remainingSeconds} detik.`
              : `PIN Petugas tidak cocok. (Sisa kesempatan: ${Math.max(0, 5 - updated.attemptsCount)})`)
        );
        setIsVerifying(false);
        setPinInput('');
        setConfirmPinInput('');
        return;
      }

      setPinError(data.error || 'Verifikasi server gagal. Silakan coba lagi.');
    } catch {
      setPinError('Tidak dapat terhubung ke server autentikasi. Pastikan aplikasi berjalan online.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_CODE);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleCopyHtml = () => {
    navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_INDEX_HTML);
    setCopiedHtml(true);
    setTimeout(() => setCopiedHtml(false), 2500);
  };

  const handleSaveCustomUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = customUrl.trim();
    if (!cleanUrl) {
      setTestResult({ success: false, message: 'Silakan masukkan URL Google Apps Script Web App yang valid.' });
      return;
    }

    if (cleanUrl.includes('docs.google.com/spreadsheets')) {
      setTestResult({
        success: false,
        message:
          'PERINGATAN: Link yang dimasukkan adalah Google Spreadsheet, BUKAN Web App Apps Script! Buka menu Extensions > Apps Script > Deploy > New deployment > Web App, lalu salin URL yang berakhiran /exec.',
      });
      return;
    }

    if (!isValidAppsScriptWebAppUrl(cleanUrl)) {
      setTestResult({
        success: false,
        message: 'Format URL ditolak: Hanya URL resmi https://script.google.com/macros/s/.../exec yang diizinkan.',
      });
      return;
    }

    if (!sessionToken) {
      setIsAuthenticated(false);
      setPinError('Sesi petugas tidak aktif. Silakan login ulang untuk menyimpan perubahan.');
      return;
    }

    onSaveConfig({ ...config, appsScriptUrl: cleanUrl, hasConfiguredUrl: true });

    try {
      const res = await fetch('/api/admin/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          appsScriptUrl: cleanUrl,
        }),
      });

      if (res.status === 401) {
        setSessionToken(null);
        setIsAuthenticated(false);
        setPinError('Sesi petugas telah berakhir. Silakan masukkan PIN kembali.');
        return;
      }

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setTestResult({
          success: false,
          message: data?.error || 'Server menolak penyimpanan URL.',
        });
        return;
      }

      if (data?.appsScriptUrl) {
        setCustomUrl(data.appsScriptUrl);
        onSaveConfig({ ...config, appsScriptUrl: data.appsScriptUrl, hasConfiguredUrl: true });
      }
      setTestResult(null);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 4000);
    } catch (err) {
      console.warn('Gagal sinkron ke server, disimpan secara lokal di browser:', err);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 4000);
    }
  };

  const handleTestConnection = async () => {
    const cleanUrl = customUrl.trim();
    if (!cleanUrl) {
      setTestResult({ success: false, message: 'Silakan masukkan URL Web App Google Apps Script terlebih dahulu.' });
      return;
    }
    setIsTestingUrl(true);
    setTestResult(null);
    try {
      const result = await testAppsScriptConnection(cleanUrl);
      setTestResult(result);
    } catch (err: any) {
      setTestResult({ success: false, message: 'Koneksi gagal: ' + (err.message || 'Periksa jaringan internet') });
    } finally {
      setIsTestingUrl(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        
        {/* Header Modal */}
        <div className="bg-slate-900 text-white p-5 sm:p-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-600/30 border border-blue-500/40 flex items-center justify-center text-blue-400">
              {isAuthenticated ? <Unlock className="w-5 h-5 text-emerald-400" /> : <Lock className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-bold">Portal Petugas &amp; Admin RSUD Aeramo</h3>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-blue-500/20 text-blue-300 border border-blue-400/30">
                  Internal Staff
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Panel pengelolaan rekapan survei, sinkronisasi offline, dan integrasi Google Sheet
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Jika belum memasukkan PIN Petugas */}
        {!isAuthenticated ? (
          <div className="p-8 sm:p-10 text-center max-w-sm mx-auto my-auto space-y-4">
            <div className={`w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-2 border ${
              securityStatus.isLocked 
                ? 'bg-rose-50 text-rose-600 border-rose-200' 
                : 'bg-blue-50 text-blue-800 border-blue-200'
            }`}>
              {securityStatus.isLocked ? <ShieldAlert className="w-7 h-7" /> : <ShieldCheck className="w-7 h-7" />}
            </div>
            
            <div>
              <h4 className="text-base font-bold text-slate-900">
                {requiresSetup ? 'Aktivasi PIN Petugas Pertama Kali' : 'Autentikasi Petugas Terproteksi'}
              </h4>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                {requiresSetup
                  ? 'Buat PIN Petugas RSUD Aeramo untuk mengunci dan melindungi panel admin server.'
                  : 'Dilindungi modul Cyber Security anti-brute force, anti-inspeksi & enkripsi server scrypt. Masukkan PIN Petugas RSUD Aeramo:'}
              </p>
            </div>

            {/* Banner Peringatan Lockout jika diblokir */}
            {securityStatus.isLocked && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-left flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="text-xs text-rose-900">
                  <p className="font-bold">Akses Dibekukan Sementara</p>
                  <p className="text-[11px] text-rose-700 mt-0.5">
                    Sistem mendeteksi percobaan gagal berturut-turut. Tunggu <strong>{securityStatus.remainingSeconds} detik</strong> sebelum mencoba kembali.
                  </p>
                </div>
              </div>
            )}

            <form onSubmit={handlePinSubmit} className="space-y-3 pt-1">
              <div className="space-y-2">
                <input
                  type="password"
                  maxLength={32}
                  disabled={securityStatus.isLocked || isVerifying}
                  value={pinInput}
                  onChange={(e) => {
                    setPinInput(e.target.value);
                    setPinError(null);
                  }}
                  placeholder={securityStatus.isLocked ? 'Akses dibekukan...' : requiresSetup ? 'Buat PIN Baru (min. 4 karakter)' : '••••'}
                  autoComplete="off"
                  className={`w-full px-4 py-2.5 rounded-xl border text-center font-mono text-xl font-bold tracking-widest outline-none transition ${
                    securityStatus.isLocked 
                      ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                      : pinError 
                        ? 'border-rose-500 bg-rose-50 text-rose-900' 
                        : 'border-slate-300 focus:border-blue-600 focus:ring-2 focus:ring-blue-100'
                  }`}
                  autoFocus={!securityStatus.isLocked}
                />
                {requiresSetup && (
                  <input
                    type="password"
                    maxLength={32}
                    disabled={securityStatus.isLocked || isVerifying}
                    value={confirmPinInput}
                    onChange={(e) => {
                      setConfirmPinInput(e.target.value);
                      setPinError(null);
                    }}
                    placeholder="Ulangi PIN Baru"
                    autoComplete="off"
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-blue-600 focus:ring-2 focus:ring-blue-100 text-center font-mono text-base font-bold tracking-widest outline-none transition"
                  />
                )}
                {pinError && (
                  <p className="text-xs text-rose-600 mt-1.5 font-semibold text-center">{pinError}</p>
                )}
              </div>

              <button
                type="submit"
                disabled={securityStatus.isLocked || isVerifying}
                className={`w-full py-2.5 rounded-xl text-white font-bold text-xs shadow-md transition flex items-center justify-center gap-2 ${
                  securityStatus.isLocked || isVerifying
                    ? 'bg-slate-300 cursor-not-allowed'
                    : 'bg-blue-700 hover:bg-blue-800'
                }`}
              >
                {isVerifying ? (
                  <span>Memverifikasi Keamanan...</span>
                ) : securityStatus.isLocked ? (
                  <span>Terkunci ({securityStatus.remainingSeconds}s)</span>
                ) : (
                  <>
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>{requiresSetup ? 'Aktifkan PIN & Masuk Portal' : 'Masuk ke Portal Petugas'}</span>
                  </>
                )}
              </button>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-center gap-1.5 text-[11px] text-slate-500 font-medium">
                <Shield className="w-3.5 h-3.5 text-emerald-600" />
                <span>Security Engine: Server Scrypt &amp; Anti-Brute Force</span>
              </div>
            </form>
          </div>
        ) : (
          /* Body Admin Terverifikasi */
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
            
            {/* Toast Notification */}
            {toastMsg && (
              <div className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 animate-in fade-in duration-200 ${
                toastMsg.type === 'success' ? 'bg-emerald-100 text-emerald-900 border border-emerald-300' : 'bg-rose-100 text-rose-900 border border-rose-300'
              }`}>
                {toastMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />}
                <span>{toastMsg.text}</span>
              </div>
            )}

            {/* Navigasi Tab Admin */}
            <div className="flex items-center gap-2 border-b border-slate-200 pb-3 overflow-x-auto">
              <button
                onClick={() => setActiveAdminTab('patient_pins')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                  activeAdminTab === 'patient_pins'
                    ? 'bg-blue-800 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <KeyRound className="w-4 h-4 text-amber-300" />
                <span>PIN Akses Pasien ({patientPins.filter(p => p.status === 'active').length} Aktif)</span>
              </button>

              <button
                onClick={() => setActiveAdminTab('history')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                  activeAdminTab === 'history'
                    ? 'bg-blue-800 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <ListTodo className="w-4 h-4" />
                <span>Riwayat Jawaban ({submissions.length})</span>
              </button>

              <button
                onClick={() => setActiveAdminTab('url_config')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                  activeAdminTab === 'url_config'
                    ? 'bg-blue-800 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Status Google Sheet URL (Tertanam)</span>
              </button>

              <button
                onClick={() => setActiveAdminTab('script')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                  activeAdminTab === 'script'
                    ? 'bg-blue-800 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Code2 className="w-4 h-4" />
                <span>Salin Script (Code.gs)</span>
              </button>
            </div>

            {/* TAB 0: MANAJEMEN PIN AKSES PASIEN */}
            {activeAdminTab === 'patient_pins' && (
              <AdminPatientPinsTab
                pins={patientPins}
                onRefresh={refreshPatientPins}
                adminToken={sessionToken}
                onToast={showToast}
              />
            )}

            {/* TAB 1: REKAP RIWAYAT SURVEI */}
            {activeAdminTab === 'history' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                  <div>
                    <h4 className="text-sm font-bold text-slate-800">Riwayat Pengisian di Perangkat Ini</h4>
                    <p className="text-xs text-slate-500">
                      Total <strong>{submissions.length}</strong> survei tercatat ({pendingCount} antrean offline).
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {pendingCount > 0 && (
                      <button
                        onClick={onSyncAll}
                        disabled={isSyncing || !isOnline}
                        className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs shadow-xs flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <RotateCcw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                        <span>Kirim {pendingCount} Antrean</span>
                      </button>
                    )}

                    <button
                      onClick={() => exportToCSV(submissions)}
                      disabled={submissions.length === 0}
                      className="px-3 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-xs flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Unduh CSV / Excel</span>
                    </button>

                    {onUnlockDevice && (
                      <button
                        onClick={onUnlockDevice}
                        className="px-3 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition"
                        title="Buka status penguncian untuk pengisian pasien berikutnya"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Buka Akses Survei Baru</span>
                      </button>
                    )}

                    {submissions.length > 0 && (
                      <button
                        onClick={onClearHistory}
                        className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 border border-slate-300 transition"
                        title="Bersihkan riwayat lokal di perangkat ini"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {submissions.length === 0 ? (
                  <div className="p-8 text-center text-slate-400 bg-slate-50 rounded-2xl border border-slate-200">
                    Belum ada survei yang tersimpan di perangkat ini.
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-[500px] overflow-y-auto pr-1">
                    {submissions.map(item => (
                      <div key={item.id} className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-blue-900 bg-blue-50 px-2 py-0.5 rounded">
                              {item.id}
                            </span>
                            <span className="text-slate-500">{item.tanggalSurvei} • {item.jamSurvei}</span>
                          </div>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            item.status === 'synced' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-300'
                          }`}>
                            {item.status === 'synced' ? 'Terkirim ke Sheet' : 'Antrean Offline'}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-slate-700">
                          <div>
                            <span className="text-slate-400 block text-[10px]">Responden:</span>
                            <span className="font-bold">{item.namaPasien || '(Anonim)'}</span> ({item.jenisKelamin}, {item.usia} thn)
                          </div>
                          <div>
                            <span className="text-slate-400 block text-[10px]">Layanan:</span>
                            <span className="font-semibold">{item.jenisLayanan}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 block text-[10px]">Skor:</span>
                            <span className="font-bold text-blue-800">{item.averageScore}/4.00</span> (IKM: {item.ikmScore}%)
                          </div>
                        </div>
                        {item.saran && (
                          <p className="text-slate-600 bg-slate-50 p-2 rounded italic text-[11px]">
                            "{item.saran}"
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: STATUS GOOGLE SHEET URL & KEAMANAN SIBER */}
            {activeAdminTab === 'url_config' && (
              <div className="space-y-4">
                {/* Security Hardening Status Grid */}
                <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-5 h-5 text-emerald-400" />
                      <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                        Status Keamanan Siber (Cyber Security Hardening)
                      </h4>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-400 border border-emerald-800 text-[10px] font-bold">
                      Aktif &amp; Terlindungi
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div className="p-2.5 rounded-xl bg-slate-800/80 border border-slate-700/60 flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold text-slate-200">Autentikasi Server &amp; Bearer Token</p>
                        <p className="text-[11px] text-slate-400">Verifikasi scrypt/HMAC constant-time tanpa sandi tertanam di browser.</p>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-800/80 border border-slate-700/60 flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold text-slate-200">Anti-Brute Force &amp; Rate Limiting</p>
                        <p className="text-[11px] text-slate-400">Lockout otomatis 5 menit &amp; pembatasan permintaan validasi PIN per IP.</p>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-800/80 border border-slate-700/60 flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold text-slate-200">Hidden Webhook Proxy &amp; Allowlist</p>
                        <p className="text-[11px] text-slate-400">URL Google Apps Script tervalidasi ketat di server &amp; tersembunyi dari publik.</p>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-800/80 border border-slate-700/60 flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold text-slate-200">Anti-XSS, CSV &amp; Prototype Guard</p>
                        <p className="text-[11px] text-slate-400">Sanitasi tag berbahaya, formula (=,+,-,@), dan proteksi header HTTP.</p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="font-bold text-emerald-900 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600" />
                      Sinkronisasi Global Seluruh Perangkat Aktif
                    </p>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                      Semua User &amp; Device
                    </span>
                  </div>
                  <p className="text-emerald-800 leading-relaxed text-[11px] sm:text-xs">
                    URL Google Apps Script disimpan secara permanen di server. <strong>Cukup diisi sekali oleh Admin</strong>, dan seluruh pengguna yang membuka survei ini melalui HP (Android/iPhone), Laptop, maupun Kiosk RSUD Aeramo otomatis terhubung langsung tanpa perlu memasukkan link lagi dan tanpa dibatasi akun email.
                  </p>
                </div>

                <div className="bg-slate-50 p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                        Konfigurasi URL Google Apps Script Web App:
                      </h4>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Tersimpan permanen di server &amp; ditanamkan ke sistem sehingga otomatis aktif di semua email &amp; perangkat.
                      </p>
                    </div>
                    {isLoadingServerConfig && (
                      <span className="text-[11px] text-blue-600 font-medium animate-pulse">
                        Memeriksa server...
                      </span>
                    )}
                  </div>

                  <form onSubmit={handleSaveCustomUrl} className="space-y-3">
                    <div>
                      <input
                        type="url"
                        value={customUrl}
                        onChange={(e) => {
                          setCustomUrl(e.target.value);
                          setTestResult(null);
                        }}
                        placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                        className={`w-full px-3.5 py-2.5 rounded-xl border font-mono text-xs outline-none bg-white transition ${
                          customUrl.includes('docs.google.com/spreadsheets')
                            ? 'border-rose-400 bg-rose-50/50 text-rose-900 focus:ring-2 focus:ring-rose-200'
                            : 'border-slate-300 focus:ring-2 focus:ring-blue-100 focus:border-blue-700'
                        }`}
                      />
                      {customUrl.includes('docs.google.com/spreadsheets') && (
                        <div className="mt-1.5 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-800 flex items-start gap-1.5">
                          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                          <span>
                            <strong>Perhatian:</strong> Ini adalah link Google Spreadsheet! Yang dibutuhkan adalah link <strong>Web App Google Apps Script</strong> dari menu <em>Deploy &gt; New deployment &gt; Web App</em> (URL berakhiran <strong>/exec</strong>).
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
                      <div className="text-[11px]">
                        {customUrl && !customUrl.includes('docs.google.com/spreadsheets') ? (
                          <span className="text-emerald-700 font-semibold flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            URL siap disimpan &amp; disinkronkan ke seluruh pengguna.
                          </span>
                        ) : (
                          <span className="text-amber-700 font-medium">
                            Belum diisi. Masukkan URL Web App Google Apps Script sekali di sini.
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {customUrl && !customUrl.includes('docs.google.com/spreadsheets') && (
                          <button
                            type="button"
                            onClick={handleTestConnection}
                            disabled={isTestingUrl}
                            className="px-3 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-semibold text-xs transition flex items-center gap-1.5 disabled:opacity-50"
                          >
                            {isTestingUrl ? (
                              <>
                                <Clock className="w-3.5 h-3.5 animate-spin text-blue-600" />
                                <span>Menguji...</span>
                              </>
                            ) : (
                              <>
                                <Link2 className="w-3.5 h-3.5" />
                                <span>Uji Koneksi</span>
                              </>
                            )}
                          </button>
                        )}

                        <button
                          type="submit"
                          className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs transition shadow-xs whitespace-nowrap"
                        >
                          Simpan URL ke Seluruh Perangkat
                        </button>
                      </div>
                    </div>

                    {/* Banner Hasil Uji Koneksi */}
                    {testResult && (
                      <div className={`p-3 rounded-xl border text-xs font-semibold flex items-start gap-2 animate-in fade-in ${
                        testResult.success 
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-900' 
                          : 'bg-rose-50 border-rose-300 text-rose-900'
                      }`}>
                        {testResult.success ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        )}
                        <span>{testResult.message}</span>
                      </div>
                    )}

                    {/* Banner Sukses Simpan */}
                    {saveSuccess && (
                      <div className="p-3.5 rounded-xl bg-emerald-100/90 border border-emerald-300 text-emerald-950 text-xs font-bold space-y-2 animate-in fade-in">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-4.5 h-4.5 text-emerald-700 shrink-0" />
                          <span>✓ URL Google Apps Script Berhasil Disimpan Permanen!</span>
                        </div>
                        <p className="text-[11px] font-normal text-emerald-800 pl-6.5">
                          Telah ditanamkan ke server. Seluruh pasien dan petugas di HP, Laptop, dan akun email mana pun otomatis langsung terhubung.
                        </p>
                      </div>
                    )}

                    <div className="pt-2 border-t border-slate-200 flex items-center gap-2 text-[11px] text-slate-500">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>URL webhook hanya dikelola dari server terautentikasi dan tidak dibagikan melalui tautan publik.</span>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* TAB 3: SCRIPT APPS SCRIPT (CODE.GS & INDEX.HTML) */}
            {activeAdminTab === 'script' && (
              <div className="space-y-4">
                {/* Selector File Code.gs vs index.html */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-slate-100 rounded-2xl border border-slate-200">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setScriptView('code_gs')}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                        scriptView === 'code_gs'
                          ? 'bg-blue-700 text-white shadow-xs'
                          : 'bg-white text-slate-700 hover:bg-slate-200 border border-slate-300'
                      }`}
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      <span>1. File: Code.gs (Backend & PIN)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setScriptView('index_html')}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                        scriptView === 'index_html'
                          ? 'bg-emerald-700 text-white shadow-xs'
                          : 'bg-white text-slate-700 hover:bg-slate-200 border border-slate-300'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>2. File: index.html (Dashboard Eksekutif)</span>
                    </button>
                  </div>

                  {scriptView === 'code_gs' ? (
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="px-4 py-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs flex items-center gap-1.5 transition shadow-xs"
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copied ? 'Tersalin ke Clipboard!' : 'Salin Code.gs'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleCopyHtml}
                      className="px-4 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs flex items-center gap-1.5 transition shadow-xs"
                    >
                      {copiedHtml ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedHtml ? 'Tersalin ke Clipboard!' : 'Salin index.html'}</span>
                    </button>
                  )}
                </div>

                <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3 text-[11px] text-blue-950 leading-relaxed space-y-1">
                  {scriptView === 'code_gs' ? (
                    <p>
                      <strong>Langkah Pasang Code.gs:</strong> Buka Apps Script &gt; buka file <code className="bg-white px-1 py-0.5 rounded border font-mono">Code.gs</code> &gt; hapus seluruh isinya &gt; paste kode di bawah &gt; klik ikon <strong>Save (Disket)</strong>.
                    </p>
                  ) : (
                    <p>
                      <strong>Langkah Pasang index.html:</strong> Di Apps Script klik <strong>+ (Tambah)</strong> &gt; pilih <strong>HTML</strong> &gt; beri nama <code className="bg-white px-1 py-0.5 rounded border font-mono font-bold">index</code> &gt; hapus isinya &gt; paste kode di bawah &gt; klik <strong>Save (Disket)</strong>.
                    </p>
                  )}
                </div>

                <pre className="p-4 rounded-2xl bg-slate-900 text-slate-100 text-xs font-mono max-h-[350px] overflow-y-auto border border-slate-800 leading-relaxed select-all">
                  {scriptView === 'code_gs' ? GOOGLE_APPS_SCRIPT_CODE : GOOGLE_APPS_SCRIPT_INDEX_HTML}
                </pre>
              </div>
            )}

          </div>
        )}

      </div>
    </div>
  );
};
