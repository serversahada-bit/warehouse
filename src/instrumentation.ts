// Generate Order otomatis: tarik pesanan POS "processing" ke Data Rekap tiap AUTO_GENERATE_MINUTES menit.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (process.env.NEXT_PHASE === 'phase-production-build') return;
  const minutes = Number(process.env.AUTO_GENERATE_MINUTES ?? 0);
  if (!minutes || minutes < 1) return;

  const { generateOrders } = await import('./lib/generate');
  const runOnce = async () => {
    try {
      const r = await generateOrders(null, 'AUTO');
      if (r.baru) console.log(`[auto-generate] ${r.baru} pesanan baru masuk batch ${r.batch?.kode}`);
    } catch (e) {
      console.error('[auto-generate] gagal:', e instanceof Error ? e.message : e);
    }
  };
  setTimeout(runOnce, 20_000);
  setInterval(runOnce, minutes * 60_000);
}
