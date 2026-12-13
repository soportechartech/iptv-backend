// Página /activar: el cliente vincula su TV desde el celular con el código de 6 números.
const f = document.getElementById('f');
const msg = document.getElementById('msg');
const btn = document.getElementById('btn');
const themeBtn = document.getElementById('themeBtn');
function applyTheme(next) {
  const theme = next || localStorage.getItem('panel.theme') || 'dark';
  if (theme === 'light') document.documentElement.dataset.theme = 'light';
  else document.documentElement.removeAttribute('data-theme');
  localStorage.setItem('panel.theme', theme);
  if (themeBtn) themeBtn.textContent = theme === 'light' ? '🌙 Oscuro' : '☀️ Claro';
}
applyTheme();
themeBtn?.addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'));
const pre = new URLSearchParams(location.search).get('code');
if (pre) f.code.value = pre.replace(/\D/g, '').slice(0, 6);

const captchaImg = document.getElementById('captchaImg');
const captchaId = document.getElementById('captchaId');
const captchaInput = document.getElementById('captchaInput');
const refreshCaptchaBtn = document.getElementById('refreshCaptchaBtn');

async function loadCaptcha() {
  if (refreshCaptchaBtn) refreshCaptchaBtn.disabled = true;
  try {
    const r = await fetch('/api/captcha', { cache: 'no-store' });
    const d = await r.json();
    if (r.ok && d.captchaId && d.image) {
      captchaId.value = d.captchaId;
      captchaImg.src = d.image;
      captchaInput.value = '';
    }
  } catch { /* sin conexión */ } finally {
    if (refreshCaptchaBtn) refreshCaptchaBtn.disabled = false;
  }
}
refreshCaptchaBtn?.addEventListener('click', loadCaptcha);
loadCaptcha();

function show(text, ok) {
  msg.textContent = text;
  msg.classList.remove('hidden');
  msg.style.borderLeft = `4px solid ${ok ? 'var(--ok)' : 'var(--bad)'}`;
}

f.addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = f.code.value.replace(/\D/g, '');
  if (code.length !== 6) return show('El código tiene 6 números.', false);
  btn.disabled = true;
  try {
    const res = await fetch('/api/pair/activate', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        code,
        username: f.username.value.trim().toLowerCase(),
        password: f.password.value,
        captchaId: captchaId.value,
        captchaAnswer: captchaInput.value.trim(),
        website: f.website?.value || '',
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || 'No se pudo activar');
    f.password.value = '';
    show(`✔ ¡Listo! ${data.deviceName ? `"${data.deviceName}" quedó activada.` : 'Tu TV quedó activada.'} En unos segundos arranca sola.`, true);
  } catch (err) {
    show(err.message, false);
  } finally {
    btn.disabled = false;
    await loadCaptcha();
  }
});
