let currentUser = null;
let currentMode = 'normal';
let sceneCount = 0;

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

async function loadMe() {
  try {
    const res = await fetch('/api/auth/me', { credentials: 'include' });
    if (!res.ok) {
      window.location.href = '/login.html';
      return;
    }
    const data = await res.json();
    currentUser = data.user;
    document.getElementById('userLabel').textContent = `${currentUser.name} · ${currentUser.role}`;
    if (currentUser.role === 'admin' || currentUser.role === 'owner') {
      document.getElementById('navAdmin').style.display = 'flex';
    }
  } catch (e) {
    window.location.href = '/login.html';
  }
}

document.getElementById('logoutBtn').addEventListener('click', async (e) => {
  e.preventDefault();
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
  window.location.href = '/login.html';
});

// ---------- Nav switching ----------
function showSection(name) {
  document.getElementById('createSection').style.display = name === 'create' ? 'block' : 'none';
  document.getElementById('librarySection').style.display = name === 'library' ? 'block' : 'none';
  document.getElementById('navCreate').classList.toggle('active', name === 'create');
  document.getElementById('navLibrary').classList.toggle('active', name === 'library');
  if (name === 'library') loadJobs();
}
document.getElementById('navCreate').addEventListener('click', (e) => { e.preventDefault(); showSection('create'); });
document.getElementById('navLibrary').addEventListener('click', (e) => { e.preventDefault(); showSection('library'); });

// ---------- Mode toggle ----------
document.getElementById('modeNormal').addEventListener('click', () => setMode('normal'));
document.getElementById('modeAnimated').addEventListener('click', () => setMode('animated'));
function setMode(mode) {
  currentMode = mode;
  document.getElementById('modeNormal').classList.toggle('selected', mode === 'normal');
  document.getElementById('modeAnimated').classList.toggle('selected', mode === 'animated');
}

// ---------- Scene rows ----------
function addScene() {
  sceneCount++;
  const tpl = document.getElementById('sceneTemplate');
  const node = tpl.content.cloneNode(true);
  const card = node.querySelector('[data-scene]');
  card.dataset.index = sceneCount;
  node.querySelector('.scene-label').textContent = `Row ${sceneCount}`;
  node.querySelector('.remove-scene').addEventListener('click', () => {
    card.remove();
  });
  document.getElementById('scenesContainer').appendChild(node);
}
document.getElementById('addSceneBtn').addEventListener('click', addScene);

// ---------- Submit ----------
document.getElementById('videoForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const cards = Array.from(document.querySelectorAll('[data-scene]'));
  if (cards.length === 0) {
    showAlert('Add at least one row before generating.');
    return;
  }

  const formData = new FormData();
  const scenesMeta = [];
  let imageIndex = 0;

  for (const card of cards) {
    const text = card.querySelector('.scene-text').value.trim();
    if (!text) {
      showAlert('Every row needs some text.');
      return;
    }
    const duration = parseInt(card.querySelector('.scene-duration').value, 10) || 4;
    const fileInput = card.querySelector('.scene-image');
    const meta = { text, durationSec: duration };

    if (fileInput.files && fileInput.files[0]) {
      formData.append('images', fileInput.files[0]);
      meta.imageIndex = imageIndex;
      imageIndex++;
    }
    scenesMeta.push(meta);
  }

  formData.append('mode', currentMode);
  formData.append('scenes', JSON.stringify(scenesMeta));

  const btn = document.getElementById('generateBtn');
  btn.disabled = true;
  btn.textContent = 'Starting render…';
  showAlert('');
  document.getElementById('alertBox').innerHTML = '';

  try {
    const res = await fetch('/api/video/generate', {
      method: 'POST',
      credentials: 'include',
      body: formData
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not start video generation');

    showAlert('Render started! Check "My videos" to watch its progress.', 'success');
    showSection('library');
    pollJob(data.jobId);
  } catch (err) {
    showAlert(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Generate video';
  }
});

// ---------- Library ----------
async function loadJobs() {
  const list = document.getElementById('jobList');
  list.innerHTML = '<p class="sub">Loading…</p>';
  try {
    const res = await fetch('/api/video/my', { credentials: 'include' });
    const data = await res.json();
    renderJobs(data.jobs || []);
  } catch (e) {
    list.innerHTML = '<p class="sub">Could not load videos.</p>';
  }
}

function renderJobs(jobs) {
  const list = document.getElementById('jobList');
  if (jobs.length === 0) {
    list.innerHTML = '<p class="sub">No videos yet. Create your first one!</p>';
    return;
  }
  list.innerHTML = jobs.map(jobRowHtml).join('');

  jobs.filter((j) => j.status === 'processing').forEach((j) => pollJob(j.id, false));
}

function jobRowHtml(job) {
  const statusClass = job.status === 'done' ? 'status-done' : job.status === 'failed' ? 'status-failed' : 'status-processing';
  const action = job.status === 'done'
    ? `<a class="btn btn-ghost" href="/api/video/download/${job.id}" target="_blank">Download</a>`
    : job.status === 'failed'
      ? `<span style="color:var(--red); font-size:12px;">${escapeHtml(job.error || 'Failed')}</span>`
      : `<span style="font-size:12px; color:var(--text-muted);">Rendering…</span>`;

  return `
    <div class="job-row" id="job-${job.id}">
      <div class="meta">
        <strong>${job.type === 'animated' ? 'Animated video' : 'Normal video'}</strong>
        <span class="id">${job.id}</span>
      </div>
      <span class="status-pill ${statusClass}">${job.status}</span>
      ${action}
    </div>
  `;
}

async function pollJob(jobId, redraw = true) {
  const check = async () => {
    try {
      const res = await fetch(`/api/video/status/${jobId}`, { credentials: 'include' });
      if (!res.ok) return;
      const data = await res.json();
      const job = data.job;
      const rowEl = document.getElementById(`job-${jobId}`);
      if (rowEl) rowEl.outerHTML = jobRowHtml(job);
      if (job.status === 'processing') {
        setTimeout(check, 3000);
      }
    } catch (e) { /* stop polling silently on error */ }
  };
  if (redraw) loadJobs();
  setTimeout(check, 2000);
}

// ---------- Init ----------
addScene();
loadMe();
