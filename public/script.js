const HISTORY_KEY = 'sentinel_analysis_history_v2';
const $ = (id) => document.getElementById(id);
let selectedFile = null;
let currentResultId = null;
let historyItems = loadHistory();

function loadHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); }
  catch { return []; }
}
function saveHistory() {
  historyItems = historyItems.slice(0, 50);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(historyItems));
  $('historyCount').textContent = historyItems.length;
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
}
function openModal(id) { $(id).hidden = false; }
function closeModal(id) { $(id).hidden = true; }

$('helpOpen').addEventListener('click', () => openModal('helpModal'));
$('historyOpen').addEventListener('click', () => { renderHistory(); openModal('historyModal'); });
document.querySelectorAll('[data-close]').forEach(button =>
  button.addEventListener('click', () => closeModal(button.dataset.close))
);
document.querySelectorAll('.overlay').forEach(overlay =>
  overlay.addEventListener('click', event => { if (event.target === overlay) overlay.hidden = true; })
);

$('chartFile').addEventListener('change', event => {
  selectedFile = event.target.files?.[0] || null;
  $('fileName').textContent = selectedFile ? selectedFile.name : 'Choose chart image';
  $('analyseButton').disabled = !selectedFile;
  $('resultPanel').hidden = true;
  $('statusMessage').textContent = '';
  $('previewWrap').hidden = !selectedFile;
  if (selectedFile) {
    $('preview').src = URL.createObjectURL(selectedFile);
  }
});

function prepareImage(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);

      // Vercel functions have a small request-body limit. Compress the screenshot
      // before sending it so the JSON request stays below that limit.
      let maxDimension = 1280;
      let quality = 0.76;
      let dataUrl = '';

      for (let attempt = 0; attempt < 5; attempt++) {
        const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) return reject(new Error('Image processing is unavailable in this browser.'));
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length <= 3_600_000) break;
        maxDimension = Math.round(maxDimension * 0.82);
        quality = Math.max(0.48, quality - 0.07);
      }

      const imageBase64 = dataUrl.split(',')[1] || '';
      if (imageBase64.length > 3_700_000) {
        return reject(new Error('This screenshot is too large to send safely. Please crop the chart and try again.'));
      }
      resolve({ imageBase64, mimeType: 'image/jpeg' });
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('This image could not be opened. Please choose a JPG, PNG or WEBP screenshot.'));
    };
    image.src = objectUrl;
  });
}

function feedbackContext() {
  const rated = historyItems.filter(item => item.feedback || item.accuracy).slice(0, 20);
  return {
    ratedCount: rated.length,
    recentFeedback: rated.map(item => ({
      market: item.market, timeframe: item.timeframe, direction: item.direction,
      confidence: item.confidence, helpfulness: item.feedback, accuracy: item.accuracy
    }))
  };
}

$('analyseButton').addEventListener('click', async () => {
  if (!selectedFile) return;
  const button = $('analyseButton');
  button.disabled = true;
  button.textContent = 'Checking chart…';
  $('statusMessage').textContent = 'Sentinel is reading the visible price action…';
  $('resultPanel').hidden = true;

  try {
    const prepared = await prepareImage(selectedFile);
    const response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        market: $('market').value,
        timeframe: $('timeframe').value,
        ...prepared,
        feedbackContext: feedbackContext()
      })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || `Analysis failed (${response.status}).`);

    const item = {
      id: String(Date.now()),
      createdAt: new Date().toISOString(),
      market: $('market').value,
      timeframe: $('timeframe').value,
      direction: payload.direction || 'UNCERTAIN',
      confidence: Number(payload.confidence) || 0,
      duration: payload.duration || 'Not clear',
      durationReason: payload.durationReason || '',
      setup: payload.signal || 'WAIT',
      analysisProvider: payload.analysisProvider || 'Unknown',
      reason: payload.reason || '',
      feedback: null,
      accuracy: null
    };
    historyItems.unshift(item);
    currentResultId = item.id;
    saveHistory();
    renderResult(payload, item);
    $('statusMessage').textContent = '';
  } catch (error) {
    $('statusMessage').textContent = error.message || 'Could not analyse this chart. Please retry.';
  } finally {
    button.disabled = !selectedFile;
    button.textContent = 'Analyse chart';
  }
});

function renderResult(result, item) {
  $('resultPanel').hidden = false;
  const direction = result.direction || 'UNCERTAIN';
  $('direction').textContent = direction;
  $('direction').className = `direction ${direction.toLowerCase()}`;
  $('analysisProvider').textContent = `Analysis provider: ${result.analysisProvider || 'Gemini'}`;
  const confidence = Math.max(0, Math.min(75, Number(result.confidence) || 0));
  $('confidence').textContent = `${confidence}%`;
  $('meterFill').style.width = `${(confidence / 75) * 100}%`;
  $('duration').textContent = result.duration || 'Not clear';
  $('durationReason').textContent = result.durationReason || '';
  $('setup').textContent = result.signal || 'WAIT';
  $('setup').className = (result.signal || 'WAIT').toLowerCase();
  $('reason').textContent = result.reason || 'The chart did not provide a clear directional explanation.';
  const mismatch = result.assetMismatch || result.timeframeMismatch;
  $('mismatch').hidden = !mismatch;
  $('mismatch').textContent = mismatch
    ? 'The detected market or chart interval differs from your selection. Correct it and analyse again.'
    : '';
  document.querySelectorAll('[data-accuracy]').forEach(button => {
    button.classList.toggle('selected', item.accuracy === button.dataset.accuracy);
  });
  document.querySelectorAll('[data-feedback]').forEach(button => {
    button.classList.toggle('selected', item.feedback === button.dataset.feedback);
  });
  $('accuracySaved').textContent = item.accuracy ? `Saved: ${item.accuracy}.` : '';
}

function updateCurrent(field, value) {
  const item = historyItems.find(entry => entry.id === currentResultId);
  if (!item) return;
  item[field] = value;
  saveHistory();
  if (field === 'accuracy') $('accuracySaved').textContent = `Saved: ${value}.`;
  document.querySelectorAll(`[data-${field}]`).forEach(button => {
    button.classList.toggle('selected', button.dataset[field] === value);
  });
}

document.querySelectorAll('[data-accuracy]').forEach(button =>
  button.addEventListener('click', () => updateCurrent('accuracy', button.dataset.accuracy))
);
document.querySelectorAll('[data-feedback]').forEach(button =>
  button.addEventListener('click', () => updateCurrent('feedback', button.dataset.feedback))
);

function renderHistory() {
  $('historyTotal').textContent = `${historyItems.length} / 50 saved`;
  $('historyCount').textContent = historyItems.length;
  if (!historyItems.length) {
    $('historyList').innerHTML = '<div class="empty">No analyses saved yet. Your chart results will appear here.</div>';
    return;
  }
  $('historyList').innerHTML = `<div class="history-list">${historyItems.map(item => `
    <article class="history-item">
      <div class="history-top"><strong>${escapeHtml(item.market)}</strong><time>${escapeHtml(new Date(item.createdAt).toLocaleString())}</time></div>
      <div class="history-metrics">
        <span>${escapeHtml(item.direction)}</span><span>${escapeHtml(item.confidence)}% confidence</span>
        <span>${escapeHtml(item.duration)}</span><span>${escapeHtml(item.setup)}</span>
        <span>${escapeHtml(item.analysisProvider || 'Gemini')}</span>
      </div>
      <p>${escapeHtml(item.reason)}</p>
      <div><small>Prediction accuracy</small>
        <div class="choice-row">
          ${['correct','incorrect','unsure'].map(value => `<button data-history-accuracy="${escapeHtml(item.id)}" data-value="${value}" class="${item.accuracy === value ? 'selected' : ''}">${value === 'correct' ? '✓ Correct' : value === 'incorrect' ? '✕ Incorrect' : 'Not sure'}</button>`).join('')}
        </div>
      </div>
      <div class="history-footer"><span>${item.feedback === 'up' ? 'Helpful' : item.feedback === 'down' ? 'Not helpful' : 'Rate explanation'}</span>
        <span>${item.accuracy ? `Accuracy: ${escapeHtml(item.accuracy)}` : 'Pending outcome'}</span>
      </div>
    </article>`).join('')}</div>`;

  document.querySelectorAll('[data-history-accuracy]').forEach(button => {
    button.addEventListener('click', () => {
      const item = historyItems.find(entry => entry.id === button.dataset.historyAccuracy);
      if (!item) return;
      item.accuracy = button.dataset.value;
      saveHistory();
      renderHistory();
    });
  });
}

$('clearHistory').addEventListener('click', () => {
  if (!confirm('Clear all saved analyses on this browser?')) return;
  historyItems = [];
  currentResultId = null;
  saveHistory();
  renderHistory();
  $('resultPanel').hidden = true;
});

saveHistory();
