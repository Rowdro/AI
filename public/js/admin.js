let me = null;

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
function showAlert(message, type = 'error') {
  const box = document.getElementById('alertBox');
  if (!box) return;
  box.innerHTML = `<div class="alert alert-${type === 'error' ? 'error' : 'success'}">${escapeHtml(message)}</div>`;
}

document.getElementById('logoutBtn').addEventListener('click', async (e) => {
  e.preventDefault();
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
  window.location.href = '/login.html';
});

function showSection(name) {
  ['overview', 'users', 'videos'].forEach((s) => {
    document.getElementById(`${s}Section`).style.display = s === name ? 'block' : 'none';
    document.getElementById(`nav${s[0].toUpperCase()}${s.slice(1)}`).classList.toggle('active', s === name);
  });
  if (name === 'users') loadUsers();
  if (name === 'videos') loadVideos();
}
document.getElementById('navOverview').addEventListener('click', (e) => { e.preventDefault(); showSection('overview'); });
document.getElementById('navUsers').addEventListener('click', (e) => { e.preventDefault(); showSection('users'); });
document.getElementById('navVideos').addEventListener('click', (e) => { e.preventDefault(); showSection('videos'); });

async function init() {
  try {
    const meRes = await fetch('/api/auth/me', { credentials: 'include' });
    if (!meRes.ok) return (window.location.href = '/login.html');
    me = (await meRes.json()).user;

    if (me.role !== 'admin' && me.role !== 'owner') {
      document.getElementById('accessDenied').style.display = 'block';
      return;
    }
    document.getElementById('adminContent').style.display = 'block';
    if (me.role !== 'owner') {
      document.getElementById('ownerNote').textContent = 'You are an admin. Only the owner account can change roles or delete accounts.';
    }
    loadStats();
  } catch (e) {
    window.location.href = '/login.html';
  }
}

async function loadStats() {
  const res = await fetch('/api/admin/stats', { credentials: 'include' });
  if (!res.ok) return;
  const s = await res.json();
  const items = [
    ['Total users', s.totalUsers],
    ['Admins + owner', s.totalAdmins],
    ['Total videos', s.totalVideos],
    ['Completed', s.videosDone],
    ['Processing', s.videosProcessing],
    ['Failed', s.videosFailed]
  ];
  document.getElementById('statGrid').innerHTML = items.map(([l, n]) =>
    `<div class="stat-box"><div class="n">${n}</div><div class="l">${l}</div></div>`
  ).join('');
}

async function loadUsers() {
  const body = document.getElementById('usersTableBody');
  body.innerHTML = '<tr><td colspan="6">Loading…</td></tr>';
  const res = await fetch('/api/admin/users', { credentials: 'include' });
  const data = await res.json();
  body.innerHTML = (data.users || []).map(userRowHtml).join('');
}

function userRowHtml(u) {
  const roleClass = u.role === 'owner' ? 'role-owner' : u.role === 'admin' ? 'role-admin' : '';
  let actions = '<span style="color:var(--text-muted); font-size:12px;">—</span>';

  if (me.role === 'owner' && u.role !== 'owner') {
    if (u.role === 'admin') {
      actions = `<button class="btn btn-ghost" data-action="demote" data-id="${u.id}" style="padding:6px 12px; font-size:12px;">Remove admin</button>`;
    } else {
      actions = `<button class="btn btn-ghost" data-action="promote" data-id="${u.id}" style="padding:6px 12px; font-size:12px;">Make admin</button>`;
    }
    actions += ` <button class="btn btn-danger" data-action="delete" data-id="${u.id}" style="padding:6px 12px; font-size:12px;">Delete</button>`;
  }

  return `
    <tr>
      <td>${escapeHtml(u.name)}</td>
      <td>${escapeHtml(u.email)}</td>
      <td>${u.provider === 'google' ? 'Google' : 'Email'}</td>
      <td><span class="role-tag ${roleClass}">${u.role}</span></td>
      <td>${new Date(u.createdAt).toLocaleDateString()}</td>
      <td>${actions}</td>
    </tr>
  `;
}

document.getElementById('usersTableBody').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const { action, id } = btn.dataset;

  if (action === 'delete' && !confirm('Delete this user and all their videos? This cannot be undone.')) return;

  btn.disabled = true;
  try {
    let res;
    if (action === 'promote') res = await fetch(`/api/admin/users/${id}/promote`, { method: 'POST', credentials: 'include' });
    else if (action === 'demote') res = await fetch(`/api/admin/users/${id}/demote`, { method: 'POST', credentials: 'include' });
    else if (action === 'delete') res = await fetch(`/api/admin/users/${id}`, { method: 'DELETE', credentials: 'include' });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Action failed');
    showAlert('Done.', 'success');
    loadUsers();
    loadStats();
  } catch (err) {
    showAlert(err.message);
  } finally {
    btn.disabled = false;
  }
});

async function loadVideos() {
  const body = document.getElementById('videosTableBody');
  body.innerHTML = '<tr><td colspan="5">Loading…</td></tr>';
  const res = await fetch('/api/admin/videos', { credentials: 'include' });
  const data = await res.json();
  body.innerHTML = (data.jobs || []).map((j) => `
    <tr>
      <td style="font-family: var(--font-mono); font-size:12px;">${j.id.slice(0, 8)}…</td>
      <td>${escapeHtml(j.userEmail)}</td>
      <td>${j.type}</td>
      <td><span class="status-pill status-${j.status}">${j.status}</span></td>
      <td>${new Date(j.createdAt).toLocaleString()}</td>
    </tr>
  `).join('');
}

init();
