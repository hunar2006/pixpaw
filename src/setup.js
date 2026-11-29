const acct = document.getElementById('acct');
const token = document.getElementById('token');
const statusEl = document.getElementById('status');

setup.current().then((c) => {
  acct.value = c.accountId || '';
  if (c.hasToken) token.placeholder = 'saved (leave blank to keep it)';
});

document.getElementById('cancel').onclick = () => window.close();
document.getElementById('save').onclick = async () => {
  const id = acct.value.trim(),
    tok = token.value.trim();
  if (!/^[0-9a-f]{32}$/i.test(id)) {
    statusEl.className = 'bad';
    statusEl.textContent = 'The Account ID should be 32 letters and numbers (0-9, a-f).';
    return;
  }
  statusEl.className = '';
  statusEl.textContent = 'Saving...';
  const r = await setup.save(id, tok);
  if (r.ok) window.close();
  else {
    statusEl.className = 'bad';
    statusEl.textContent = r.error;
  }
};
