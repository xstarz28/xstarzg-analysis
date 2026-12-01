/* ============================================================================
   XSTARZG CRON DISPATCHER — Worker kecil, bukan bagian dari situs
   ----------------------------------------------------------------------------
   Kenapa ini ada:
     GitHub Actions TIDAK menjalankan jadwal tiap-5-menit dengan patuh. Bukti dari
     30 run terakhir (lihat riwayat market-sentinel.yml): setiap run hanya
     butuh 0,2–0,7 menit, tetapi jarak antar-run 5–14 JAM. Artinya masalahnya
     bukan durasi, melainkan penjadwal GitHub yang menunda/membuang jadwal.

   Yang dilakukan Worker ini (tiap 5 menit):
     1. POST workflow_dispatch → market-sentinel.yml   (pemantauan posisi + alarm)
     2. Tiap 15 menit: POST workflow_dispatch → screener-refresh.yml
        (snapshot TradFi H4 + katalog)

   Yang TIDAK dilakukan: tidak menghitung apa pun, tidak menyentuh D1, tidak
   menggantikan skrip sentinel. Semua logika tetap di repo, jadi tidak ada
   risiko site down kalau Worker ini mati — hanya ritme kembali seperti dulu.

   Biaya: 288 invocation/hari (gratis sampai 100.000/hari). Run GitHub tetap
   memakai Actions repo publik = tanpa biaya menit.

   Secret yang dibutuhkan:
     GH_TOKEN      — fine-grained PAT, hanya repo xstarzg-analysis,
                     izin "Actions: Read and write" (tidak butuh izin lain)
     TRIGGER_KEY   — sembarang string acak, hanya untuk memicu manual lewat
                     https://<worker>.workers.dev/?key=<TRIGGER_KEY>
   ========================================================================== */

const OWNER = 'xstarz28';
const REPO = 'xstarzg-analysis';
const REF = 'main';
const SENTINEL_WORKFLOW = 'market-sentinel.yml';
const SCREENER_WORKFLOW = 'screener-refresh.yml';

const API = `https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows`;

async function dispatch(env, workflow) {
  const token = String((env && env.GH_TOKEN) || '').trim();
  if (!token) return { workflow, ok: false, error: 'GH_TOKEN belum dipasang di Worker' };

  const res = await fetch(`${API}/${workflow}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'XStarZG-CronDispatch/1.0',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ ref: REF })
  });

  if (res.status === 204) return { workflow, ok: true };
  const detail = await res.text().catch(() => '');
  return { workflow, ok: false, status: res.status, error: detail.slice(0, 300) };
}

export default {
  async scheduled(event, env, ctx) {
    const minute = new Date(event.scheduledTime || Date.now()).getUTCMinutes();
    const jobs = [dispatch(env, SENTINEL_WORKFLOW)];
    // screener-refresh cukup tiap 15 menit; menjalankannya tiap 5 menit hanya
    // membuang waktu build karena snapshot H4 memang jarang berubah.
    if (minute % 15 === 0) jobs.push(dispatch(env, SCREENER_WORKFLOW));

    const results = await Promise.all(jobs);
    for (const r of results) {
      if (r.ok) console.log(`[cron] dispatched ${r.workflow}`);
      else console.error(`[cron] GAGAL ${r.workflow}: ${r.status || ''} ${r.error || ''}`);
    }
    ctx.waitUntil(Promise.resolve());
  },

  // Uji manual: buka https://<worker>.workers.dev/?key=<TRIGGER_KEY>
  async fetch(request, env) {
    const url = new URL(request.url);
    const key = String((env && env.TRIGGER_KEY) || '').trim();
    if (!key || url.searchParams.get('key') !== key) {
      return Response.json({ ok: false, error: 'Kunci trigger tidak cocok' }, { status: 403 });
    }
    const jobs = [dispatch(env, SENTINEL_WORKFLOW)];
    if (url.searchParams.get('screener') === '1') jobs.push(dispatch(env, SCREENER_WORKFLOW));
    const results = await Promise.all(jobs);
    return Response.json({ ok: results.every(r => r.ok), results }, { status: results.every(r => r.ok) ? 200 : 502 });
  }
};
