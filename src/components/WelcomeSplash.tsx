import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, KeyRound } from 'lucide-react';
import { NagekeoLogo } from './NagekeoLogo';
import { PWAInstallButton } from './PWAInstallButton';

interface WelcomeSplashProps {
  onContinue: () => void;
  requirePin?: boolean;
  hasPrefilledPin?: boolean;
  ctaLabel?: string;
}

interface LeafParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rotation: number;
  rotationSpeed: number;
  swayPhase: number;
  swaySpeed: number;
  swayAmplitude: number;
  tiltPhase: number;
  tiltSpeed: number;
  opacity: number;
  fillColor: string;
  veinColor: string;
  shapeType: 0 | 1 | 2;
}

const GREEN_LEAF_PALETTE = [
  { fill: '#22c55e', vein: '#14532d' },
  { fill: '#16a34a', vein: '#052e16' },
  { fill: '#4ade80', vein: '#166534' },
  { fill: '#15803d', vein: '#064e3b' },
  { fill: '#65a30d', vein: '#365314' },
];

const BROWN_LEAF_PALETTE = [
  { fill: '#b45309', vein: '#451a03' },
  { fill: '#92400e', vein: '#451a03' },
  { fill: '#a16207', vein: '#422006' },
  { fill: '#78350f', vein: '#291206' },
  { fill: '#c2410c', vein: '#431407' },
];

const WindLeavesCanvas: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const createLeaf = (indexInWave: number, waveSize: number): LeafParticle => {
      // Pastikan campuran warna daun hijau & coklat seimbang dan tetap acak
      const isGreen = waveSize > 1 ? (indexInWave % 2 === 0 ? Math.random() < 0.75 : Math.random() < 0.25) : Math.random() < 0.5;
      const palette = isGreen ? GREEN_LEAF_PALETTE : BROWN_LEAF_PALETTE;
      const swatch = palette[Math.floor(Math.random() * palette.length)];
      const shapeType = Math.floor(Math.random() * 3) as 0 | 1 | 2;

      const spawnFromLeft = Math.random() < 0.52;
      const startX = spawnFromLeft
        ? -20 - Math.random() * 45
        : Math.random() * width * 0.78;
      const startY = spawnFromLeft
        ? Math.random() * height * 0.62
        : -20 - Math.random() * 40;

      return {
        x: startX,
        y: startY,
        vx: 1.75 + Math.random() * 1.35,
        vy: 1.15 + Math.random() * 0.95,
        size: 10 + Math.random() * 10,
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 0.045,
        swayPhase: Math.random() * Math.PI * 2,
        swaySpeed: 0.02 + Math.random() * 0.025,
        swayAmplitude: 0.4 + Math.random() * 0.85,
        tiltPhase: Math.random() * Math.PI * 2,
        tiltSpeed: 0.025 + Math.random() * 0.035,
        opacity: 0.7 + Math.random() * 0.25,
        fillColor: swatch.fill,
        veinColor: swatch.vein,
        shapeType,
      };
    };

    const WAVE_PATTERN = [4, 3, 2, 1];
    let waveIndex = 0;
    const leaves: LeafParticle[] = [];

    const spawnWave = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const count = WAVE_PATTERN[waveIndex];
      for (let i = 0; i < count; i++) {
        leaves.push(createLeaf(i, count));
      }
      waveIndex = (waveIndex + 1) % WAVE_PATTERN.length;
    };

    // Mulai langsung gelombang pertama (4 daun), lalu 3, 2, 1 dengan jeda 2 detik
    spawnWave();
    const waveTimer = window.setInterval(spawnWave, 2000);

    const drawLeaf = (leaf: LeafParticle) => {
      const tiltScale = 0.42 + 0.58 * Math.abs(Math.cos(leaf.tiltPhase));
      const s = leaf.size;

      ctx.save();
      ctx.translate(leaf.x, leaf.y);
      ctx.rotate(leaf.rotation);
      ctx.scale(1, tiltScale);
      ctx.globalAlpha = leaf.opacity;

      ctx.beginPath();
      if (leaf.shapeType === 0) {
        // Oval botanical leaf
        ctx.moveTo(0, -s);
        ctx.bezierCurveTo(s * 0.75, -s * 0.45, s * 0.75, s * 0.55, 0, s);
        ctx.bezierCurveTo(-s * 0.75, s * 0.55, -s * 0.75, -s * 0.45, 0, -s);
      } else if (leaf.shapeType === 1) {
        // Pointed tropical leaf
        ctx.moveTo(0, -s * 1.15);
        ctx.quadraticCurveTo(s * 0.9, -s * 0.15, 0, s * 0.95);
        ctx.quadraticCurveTo(-s * 0.9, -s * 0.15, 0, -s * 1.15);
      } else {
        // Slightly curved autumn/breeze leaf
        ctx.moveTo(-s * 0.15, -s * 1.05);
        ctx.bezierCurveTo(s * 0.85, -s * 0.35, s * 0.6, s * 0.65, 0, s);
        ctx.bezierCurveTo(-s * 0.55, s * 0.45, -s * 0.65, -s * 0.45, -s * 0.15, -s * 1.05);
      }
      ctx.closePath();

      ctx.fillStyle = leaf.fillColor;
      ctx.fill();

      // Subtle midrib vein & petiole stem
      ctx.strokeStyle = leaf.veinColor;
      ctx.lineWidth = Math.max(0.8, s * 0.075);
      ctx.lineCap = 'round';
      ctx.globalAlpha = leaf.opacity * 0.55;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.72);
      ctx.lineTo(0, s * 1.18);
      ctx.stroke();

      ctx.restore();
    };

    let timeTick = 0;

    const render = () => {
      timeTick += 0.014;
      ctx.clearRect(0, 0, width, height);

      // Gentle dynamic wind gust across the courtyard
      const windGust = 0.55 + Math.sin(timeTick * 0.9) * 0.35 + Math.sin(timeTick * 2.1) * 0.15;

      for (let i = leaves.length - 1; i >= 0; i--) {
        const leaf = leaves[i];
        leaf.swayPhase += leaf.swaySpeed;
        leaf.tiltPhase += leaf.tiltSpeed;

        const swayX = Math.sin(leaf.swayPhase) * leaf.swayAmplitude;
        const swayY = Math.cos(leaf.swayPhase * 0.8) * (leaf.swayAmplitude * 0.35);

        leaf.x += leaf.vx + windGust * 0.95 + swayX;
        leaf.y += leaf.vy + swayY;
        leaf.rotation += leaf.rotationSpeed + windGust * 0.008;

        if (leaf.x > width + 60 || leaf.y > height + 60) {
          leaves.splice(i, 1);
          continue;
        }

        drawLeaf(leaf);
      }

      animationFrameId = window.requestAnimationFrame(render);
    };

    animationFrameId = window.requestAnimationFrame(render);

    return () => {
      window.clearInterval(waveTimer);
      window.removeEventListener('resize', resize);
      window.cancelAnimationFrame(animationFrameId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-20 h-full w-full"
    />
  );
};

export const WelcomeSplash: React.FC<WelcomeSplashProps> = ({
  onContinue,
  requirePin = true,
  hasPrefilledPin = false,
  ctaLabel,
}) => {
  const [imageFailed, setImageFailed] = useState(false);

  return (
    <section
      aria-label="Halaman Pembuka RSUD Aeramo"
      className="relative min-h-screen w-full overflow-hidden bg-slate-950 text-white flex flex-col justify-between select-none"
    >
      {/* Latar Ambient Lembut untuk Layar HP (< md) agar menyatu alami tanpa tepi hitam */}
      <div className="absolute inset-0 z-0 md:hidden">
        {!imageFailed ? (
          <img
            src="/assets/aistudio/Kunjungan_Ramai_di_RSUD_Aeramo_3351459c.png"
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover object-center blur-2xl scale-110 opacity-45"
          />
        ) : (
          <div className="h-full w-full bg-gradient-to-br from-sky-900 via-blue-950 to-slate-950" />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-slate-950/75 via-slate-950/55 to-slate-950/95"
        />
      </div>

      {/* Gambar Latar Full-Bleed untuk Tablet & Laptop (md+) */}
      <div className="hidden md:block md:absolute md:inset-0 md:z-0">
        {!imageFailed ? (
          <img
            src="/assets/aistudio/Kunjungan_Ramai_di_RSUD_Aeramo_3351459c.png"
            alt="Suasana Kunjungan Ramai di RSUD Aeramo Kabupaten Nagekeo"
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
            className="h-full w-full object-cover object-[center_28%]"
          />
        ) : (
          <div className="h-full w-full bg-gradient-to-br from-sky-900 via-blue-950 to-slate-950" />
        )}

        {/* Scrim Kontras Terukur: menjaga gedung RSUD Aeramo terang dan teks bawah mudah dibaca */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/45 to-slate-950/35"
        />
      </div>

      {/* Animasi Daun Hijau & Coklat Tertiup Angin Secara Acak */}
      <WindLeavesCanvas />

      {/* Top Bar Minimalis */}
      <header className="relative z-30 w-full max-w-6xl mx-auto px-4 sm:px-8 pt-4 sm:pt-7 pb-2 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-white/95 backdrop-blur-md p-1.5 flex items-center justify-center shadow-lg shrink-0">
            <NagekeoLogo className="w-full h-full object-contain" />
          </div>
          <div className="min-w-0">
            <p className="text-sm sm:text-base font-extrabold tracking-tight text-white truncate drop-shadow-xs">
              RSUD AERAMO
            </p>
            <p className="text-[11px] sm:text-xs font-medium text-slate-200/90 truncate">
              Kabupaten Nagekeo
            </p>
          </div>
        </div>

        <div className="shrink-0">
          <PWAInstallButton />
        </div>
      </header>

      {/* Tampilan Gambar Utuh Responsif di Layar HP (< md) agar sama lengkapnya dengan Laptop */}
      <div className="relative z-10 w-full px-4 my-auto py-2 md:hidden">
        <div className="relative w-full aspect-[4/3] rounded-2xl overflow-hidden shadow-2xl ring-1 ring-white/20 bg-slate-900">
          {!imageFailed ? (
            <img
              src="/assets/aistudio/Kunjungan_Ramai_di_RSUD_Aeramo_3351459c.png"
              alt="Suasana Kunjungan Ramai di RSUD Aeramo Kabupaten Nagekeo"
              referrerPolicy="no-referrer"
              onError={() => setImageFailed(true)}
              className="h-full w-full object-cover object-center"
            />
          ) : (
            <div className="h-full w-full bg-gradient-to-br from-sky-900 via-blue-950 to-slate-950" />
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-slate-950/60 to-transparent"
          />
        </div>
      </div>

      {/* Area Utama & Tombol Aksi di Zona Jangkauan Jempol */}
      <main className="relative z-30 w-full max-w-6xl mx-auto px-4 sm:px-8 pb-6 sm:pb-12 pt-3 md:pt-24 flex flex-col lg:flex-row lg:items-end justify-between gap-5 sm:gap-6">
        <div className="max-w-xl space-y-2.5 sm:space-y-4">
          <p className="text-xs sm:text-sm font-semibold tracking-wide text-emerald-300">
            SISEKAR · Survei Kepuasan Pasien &amp; Keluarga
          </p>

          <h1 className="text-2xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight leading-tight text-white text-balance drop-shadow-sm">
            Selamat Datang di RSUD Aeramo
          </h1>

          <p className="text-sm sm:text-base text-slate-200 leading-relaxed max-w-lg">
            Masukan dan penilaian Anda sangat berarti bagi kami untuk terus meningkatkan kualitas pelayanan kesehatan yang ramah, cepat, dan terpercaya.
          </p>
        </div>

        <div className="w-full sm:w-auto lg:min-w-[320px] space-y-3 shrink-0">
          <button
            type="button"
            onClick={onContinue}
            className="w-full min-h-[52px] px-7 py-3.5 rounded-2xl bg-teal-600 hover:bg-teal-500 active:scale-[0.98] text-white font-bold text-sm sm:text-base shadow-xl shadow-slate-950/50 transition-all duration-150 flex items-center justify-center gap-2.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-300"
          >
            <KeyRound className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">
              {ctaLabel || (requirePin ? 'Masuk ke Verifikasi PIN' : 'Mulai Pengisian Survei')}
            </span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>

          <p className="text-xs text-slate-300 text-center lg:text-left">
            {hasPrefilledPin
              ? 'Tautan PIN pasien terdeteksi dan siap diverifikasi.'
              : requirePin
                ? 'Siapkan 6-digit PIN akses yang diberikan petugas.'
                : 'Pengisian survei hanya membutuhkan beberapa menit.'}
          </p>
        </div>
      </main>
    </section>
  );
};
