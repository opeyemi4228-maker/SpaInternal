const $ = (id) => document.getElementById(id);
const mode = () => document.querySelector('[name=m]:checked').value;
const show = () => { $('u').classList.toggle('on', mode() === 'server'); $('e').textContent = ''; };
document.querySelectorAll('[name=m]').forEach((r) => r.addEventListener('change', () => { show(); if (mode() === 'server') $('url').focus(); }));
window.esbSetup.get().then((c) => { if (c?.mode) document.querySelector(`[value=${c.mode}]`).checked = true; if (c?.url) $('url').value = c.url; show(); });
$('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('b').disabled = true; $('b').textContent = mode() === 'server' ? 'Connecting…' : 'Starting…';
  const r = await window.esbSetup.save({ mode: mode(), url: $('url').value });
  if (r.error) { $('e').textContent = r.error; $('b').disabled = false; $('b').textContent = 'Start'; }
});
