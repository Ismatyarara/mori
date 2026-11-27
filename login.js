(() => {
  const config = window.MORI_SUPABASE_CONFIG;
  const button = document.querySelector('#customerGoogleLogin');
  const message = document.querySelector('#customerAuthMessage');
  const modeKey = 'moriAuthStorageMode';
  const authStorage = {
    getItem(key) { return (sessionStorage.getItem(modeKey) === 'temporary' ? sessionStorage : localStorage).getItem(key); },
    setItem(key, value) { (sessionStorage.getItem(modeKey) === 'temporary' ? sessionStorage : localStorage).setItem(key, value); },
    removeItem(key) { (sessionStorage.getItem(modeKey) === 'temporary' ? sessionStorage : localStorage).removeItem(key); },
  };
  const client = window.supabase && config?.url && config?.publishableKey
    ? window.supabase.createClient(config.url, config.publishableKey, { auth: { storage: authStorage } }) : null;
  const showError = (text) => { message.textContent = text; message.hidden = false; };

  if (!client) showError('Koneksi akun belum tersedia. Muat ulang halaman saat koneksi internet aktif.');
  button.addEventListener('click', async () => {
    message.hidden = true;
    if (location.protocol === 'file:') return showError('Google Login tidak dapat kembali ke halaman file://. Jalankan website lewat http://localhost, lalu pastikan provider Google aktif di Supabase.');
    if (!client) return showError('Koneksi Supabase belum tersedia.');
    button.disabled = true;
    try {
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${location.origin}/`, queryParams: { access_type: 'offline', prompt: 'consent' } },
      });
      if (error) throw error;
    } catch (error) {
      const detail = error instanceof Error ? error.message : '';
      showError(/provider is not enabled|unsupported provider/i.test(detail)
        ? 'Provider Google belum diaktifkan di Supabase: Authentication → Providers → Google. Tambahkan OAuth Client ID dan Client Secret, lalu simpan.'
        : `Login Google gagal${detail ? `: ${detail}` : '. Silakan coba lagi.'}`);
      button.disabled = false;
    }
  });

  if (client) client.auth.getSession().then(({ data }) => {
    // An existing customer or admin session belongs at the storefront. The
    // admin dashboard still checks the email provider and database role itself.
    if (data.session) location.replace(location.protocol === 'file:' ? new URL('index.html', document.baseURI).href : `${location.origin}/`);
  }).catch(() => {});
})();
