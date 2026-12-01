/* XStarZG cron dispatcher — versi ringkas untuk editor Cloudflare.
   Tugasnya hanya: minta GitHub menjalankan workflow yang sudah ada.
   - market-sentinel.yml  : setiap kali cron berbunyi (5 menit)
   - screener-refresh.yml : hanya saat menit 0/15/30/45

   Secret yang diperlukan (Settings → Variables and Secrets, tipe "Secret"):
     GH_TOKEN     = fine-grained PAT, repo xstarz28/xstarzg-analysis,
                    izin Actions: Read and write
     TRIGGER_KEY  = string acak Anda sendiri, untuk uji manual lewat ?key=...
*/

const REPO = 'xstarz28/xstarzg-analysis';

async function trigger(env, workflow) {
  const token = env.GH_TOKEN;
  if (!token) return { workflow, ok: false, error: 'GH_TOKEN belum diisi' };

  const res = await fetch(
    'https://api.github.com/repos/' + REPO + '/actions/workflows/' + workflow + '/dispatches',
    {
      method: 'POST',
      headers: {
        // Wajib: GitHub menjawab 403 untuk permintaan tanpa User-Agent,
        // dan Workers tidak mengirim header ini sendiri.
        'user-agent': 'xstarzg-cron-dispatch',
        authorization: 'Bearer ' + token,
        accept: 'application/vnd.github+json',
        'content-type': 'application/json',
        'x-github-api-version': '2022-11-28'
      },
      body: JSON.stringify({ ref: 'main' })
    }
  );

  if (res.status === 204) return { workflow, ok: true };

  let detail = '';
  try { detail = (await res.text()).slice(0, 240); } catch (e) { detail = ''; }
  return { workflow, ok: false, status: res.status, detail };
}

export default {
  async scheduled(event, env) {
    const minute = new Date(event.scheduledTime).getUTCMinutes();
    const hasil = [await trigger(env, 'market-sentinel.yml')];
    if (minute % 15 === 0) hasil.push(await trigger(env, 'screener-refresh.yml'));
    console.log(JSON.stringify(hasil));
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    if (!env.TRIGGER_KEY || url.searchParams.get('key') !== env.TRIGGER_KEY) {
      return new Response('kunci trigger tidak cocok', { status: 403 });
    }
    const hasil = [await trigger(env, 'market-sentinel.yml')];
    return Response.json(hasil);
  }
};
