(() => {
  const config = window.MORI_SUPABASE_CONFIG;
  const form = document.querySelector('#adminLoginForm');
  const emailInput = document.querySelector('#adminEmail');
  const passwordInput = document.querySelector('#adminPassword');
  const remember = document.querySelector('#rememberAdmin');
  const submitButton = document.querySelector('#loginSubmit');
  const message = document.querySelector('#authMessage');
  const modeKey = 'moriAuthStorageMode';
  const sessionStorageKey = `sb-${new URL(config?.url || 'https://local.invalid').hostname.split('.')[0]}-auth-token`;

  const authStorage = {
    getItem(key) {
      return (sessionStorage.getItem(modeKey) === 'temporary' ? sessionStorage : localStorage).getItem(key);
    },
    setItem(key, value) {
      (sessionStorage.getItem(modeKey) === 'temporary' ? sessionStorage : localStorage).setItem(key, value);
    },
    removeItem(key) {
      (sessionStorage.getItem(modeKey) === 'temporary' ? sessionStorage : localStorage).removeItem(key);
    },
  };
  const client = window.supabase && config?.url && config?.publishableKey
    ? window.supabase.createClient(config.url, config.publishableKey, { auth: { storage: authStorage } })
    : null;

  emailInput.value = config?.adminEmail || 'admin.moribites@gmail.com';

  function showMessage(text, kind = 'error') {
    message.textContent = text;
    message.classList.toggle('success', kind === 'success');
    message.hidden = false;
  }

  async function goToDashboard(session, rejectCustomerSession = false) {
    const { data: profile, error } = await client
      .from('profiles')
      .select('role,email')
      .eq('id', session.user.id)
      .maybeSingle();
    if (error) throw new Error('Profil admin belum bisa diverifikasi. Pastikan migrasi Supabase sudah dijalankan.');
    if (profile?.role !== 'admin' || session.user.app_metadata?.provider !== 'email') {
      if (rejectCustomerSession) {
        await client.auth.signOut();
        sessionStorage.removeItem(modeKey);
      }
      throw new Error('Akun ini belum memiliki role admin. Hubungi pemilik toko untuk mengaktifkan akses admin.');
    }
    const dashboardUrl = location.protocol === 'file:'
      ? new URL('../dashboard/index.html', location.href).href
      : '/admin/dashboard/';
    location.replace(dashboardUrl);
  }

  document.querySelector('#togglePassword').addEventListener('click', (event) => {
    const visible = passwordInput.type === 'password';
    passwordInput.type = visible ? 'text' : 'password';
    event.currentTarget.textContent = visible ? 'Sembunyikan' : 'Tampilkan';
    event.currentTarget.setAttribute('aria-label', visible ? 'Sembunyikan password' : 'Tampilkan password');
  });

  document.querySelector('#forgotPassword').addEventListener('click', async () => {
    if (location.protocol === 'file:') return showMessage('Reset password perlu website dijalankan lewat http://localhost agar URL kembali Supabase valid.');
    const email = emailInput.value.trim();
    if (!email) return showMessage('Masukkan email admin terlebih dahulu.');
    if (!client) return showMessage('Koneksi autentikasi belum tersedia. Muat ulang halaman saat internet tersedia.');
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/admin/login/` });
    if (error) return showMessage(`Tautan reset gagal dikirim: ${error.message}`);
    showMessage('Tautan reset password dikirim ke email admin.', 'success');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    message.hidden = true;
    if (location.protocol === 'file:') return showMessage('Login Supabase perlu website dijalankan lewat http://localhost. Jalankan php -S localhost:8000 dari folder project, lalu buka http://localhost:8000/admin/login/.');
    if (!client) return showMessage('Supabase belum termuat. Jalankan website dari hosting atau server lokal dengan koneksi internet.');
    const email = emailInput.value.trim().toLowerCase();
    const password = passwordInput.value;
    if (!email || !password) return showMessage('Email dan password wajib diisi.');

    if (remember.checked) {
      sessionStorage.removeItem(modeKey);
      sessionStorage.removeItem(sessionStorageKey);
    } else {
      localStorage.removeItem(sessionStorageKey);
      sessionStorage.setItem(modeKey, 'temporary');
    }
    submitButton.disabled = true;
    submitButton.textContent = 'Memeriksa akses…';
    try {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw new Error('Email atau password tidak cocok.');
      if (!data.session) throw new Error('Sesi login belum terbentuk. Pastikan email akun sudah diverifikasi.');
      await goToDashboard(data.session, true);
    } catch (error) {
      showMessage(error instanceof Error ? error.message : 'Login admin gagal. Coba lagi.');
      submitButton.disabled = false;
      submitButton.textContent = 'Masuk Dashboard';
    }
  });

  if (client) client.auth.getSession().then(async ({ data, error }) => {
    if (error || !data.session) return;
    try { await goToDashboard(data.session); } catch { /* Stay on the dedicated admin login page. */ }
  });
})();
