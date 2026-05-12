// === Real-time Formant Analyzer ===

let audioCtx = null;
let analyser = null;
let source = null;
let stream = null;
let animationId = null;
let formantHistory = 5; // seconds of history

// Smoothing buffer for stable formant display
const formantSmoothing = { f1: 0, f2: 0, f3: 0, f4: 0 };
const SMOOTH_FACTOR = 0.3; // lower = smoother

// History buffers for tracks
const MAX_HISTORY_FRAMES = 300;
const f1History = [], f2History = [], f3History = [], f4History = [];

// Templates storage: { phoneme: { f1, f2, f3, f4 } }
let templates = {};

// DOM refs
const spectCanvas = document.getElementById('spectrogram-canvas');
const spectCtx = spectCanvas.getContext('2d');
const formantCanvas = document.getElementById('formant-canvas');
const formantCtx = formantCanvas.getContext('2d');
const vowelCanvas = document.getElementById('vowel-canvas');
const vowelCtx = vowelCanvas.getContext('2d');

// ====== Audio Setup ======
async function enumerateMics() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const mics = devices.filter(d => d.kind === 'audioinput');
    const select = document.getElementById('mic-select');
    select.innerHTML = '<option value="">选择麦克风...</option>';
    mics.forEach((mic, i) => {
      select.innerHTML += `<option value="${mic.deviceId}">${mic.label || 'Mic ' + (i+1)}</option>`;
    });
  } catch (e) { console.warn('Mic enumeration failed:', e); }
}

async function startAnalysis() {
  const deviceId = document.getElementById('mic-select').value;
  
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: deviceId ? { deviceId: { exact: deviceId } } : true
    });
    
    audioCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
    
    // Create analyzer with enough resolution for formants
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 2048; // Good resolution up to 8kHz
    analyser.smoothingTimeConstant = 0.5;
    analyser.minDecibels = -90;
    analyser.maxDecibels = -10;
    
    source = audioCtx.createMediaStreamSource(stream);
    source.connect(analyser);
    
    document.getElementById('btn-start').disabled = true;
    document.getElementById('btn-stop').disabled = false;
    updateStatus('running', '● 分析中');
    
    // Init canvases
    initCanvases();
    
    // Start loop
    processAudioFrame();
    
    enumerateMics();
  } catch (e) {
    alert('麦克风访问失败: ' + e.message);
  }
}

function stopAnalysis() {
  if (animationId) cancelAnimationFrame(animationId);
  if (source) source.disconnect();
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  if (audioCtx) { audioCtx.close(); audioCtx = null; }
  analyser = null; source = null;
  
  document.getElementById('btn-start').disabled = false;
  document.getElementById('btn-stop').disabled = true;
  updateStatus('idle', '⏸ 待机');
}

function setSmoothing(val) {
  if (analyser) analyser.smoothingTimeConstant = parseFloat(val);
}

async function switchMic() {
  if (stream) {
    stopAnalysis();
    await startAnalysis();
  }
}

function updateStatus(status, text) {
  const badge = document.getElementById('status-badge');
  badge.className = 'status-badge ' + status;
  badge.textContent = text;
}

// ====== Canvas Init ======
function initCanvases() {
  const w = spectCanvas.parentElement.clientWidth - 24;
  [spectCanvas, formantCanvas, vowelCanvas].forEach(c => {
    c.width = w || 800;
    c.height = c === vowelCanvas ? 250 : 180;
  });
}

// ====== Formant Extraction ======
function getFormants(frequencyData, sampleRate, fftSize) {
  // Find spectral peaks as formant candidates
  const peaks = [];
  const binWidth = sampleRate / fftSize;
  
  // Scan 0-5000 Hz range
  const maxBin = Math.floor(5000 / binWidth);
  
  for (let i = 1; i < maxBin - 1; i++) {
    const freq = i * binWidth;
    const mag = frequencyData[i];
    const prev = frequencyData[i - 1];
    const next = frequencyData[i + 1];
    
    // Peak detection
    if (mag > prev && mag > next && mag > 0) {
      peaks.push({ freq, mag, bin: i });
    }
  }
  
  // Sort by magnitude
  peaks.sort((a, b) => b.mag - a.mag);
  
  // Select formants: F1-F4
  // F1: 200-1000 Hz, F2: 800-2500 Hz, F3: 2000-3500 Hz, F4: 3000-5000 Hz
  const ranges = [
    { min: 200, max: 1000 },  // F1
    { min: 800, max: 2500 },  // F2
    { min: 2000, max: 3500 }, // F3
    { min: 3000, max: 5000 }, // F4
  ];
  
  const formants = [];
  for (const range of ranges) {
    const candidates = peaks.filter(p => p.freq >= range.min && p.freq <= range.max);
    if (candidates.length > 0) {
      formants.push(candidates[0].freq);
    } else {
      // Fallback: center of range
      formants.push((range.min + range.max) / 2);
    }
  }
  
  return formants;
}

// ====== Process Loop ======
function processAudioFrame() {
  if (!analyser) return;
  
  const fftSize = analyser.fftSize;
  const sampleRate = audioCtx.sampleRate;
  const frequencyData = new Uint8Array(fftSize / 2);
  
  analyser.getByteFrequencyData(frequencyData);
  
  // Extract formants
  const [f1, f2, f3, f4] = getFormants(frequencyData, sampleRate, fftSize);
  
  // Smooth formants
  formantSmoothing.f1 = formantSmoothing.f1 * (1 - SMOOTH_FACTOR) + f1 * SMOOTH_FACTOR;
  formantSmoothing.f2 = formantSmoothing.f2 * (1 - SMOOTH_FACTOR) + f2 * SMOOTH_FACTOR;
  formantSmoothing.f3 = formantSmoothing.f3 * (1 - SMOOTH_FACTOR) + f3 * SMOOTH_FACTOR;
  formantSmoothing.f4 = formantSmoothing.f4 * (1 - SMOOTH_FACTOR) + f4 * SMOOTH_FACTOR;
  
  // Update display values
  document.getElementById('fv-f1').textContent = Math.round(formantSmoothing.f1);
  document.getElementById('fv-f2').textContent = Math.round(formantSmoothing.f2);
  document.getElementById('fv-f3').textContent = Math.round(formantSmoothing.f3);
  document.getElementById('fv-f4').textContent = Math.round(formantSmoothing.f4);
  
  // Add to history
  f1History.push(formantSmoothing.f1);
  f2History.push(formantSmoothing.f2);
  f3History.push(formantSmoothing.f3);
  f4History.push(formantSmoothing.f4);
  
  const maxFrames = formantHistory * 30; // ~30 fps
  while (f1History.length > maxFrames) { f1History.shift(); f2History.shift(); f3History.shift(); f4History.shift(); }
  
  // Draw everything
  drawSpectrogram(frequencyData, sampleRate, fftSize);
  drawFormantTracks();
  drawVowelSpace();
  
  // Compare with template
  compareWithTemplate(formantSmoothing);
  
  // Generate feedback
  generateFeedback(formantSmoothing);
  
  animationId = requestAnimationFrame(processAudioFrame);
}

// ====== Drawing ======
function drawSpectrogram(freqData, sampleRate, fftSize) {
  const w = spectCanvas.width;
  const h = spectCanvas.height;
  const ctx = spectCtx;
  
  // Scroll existing image left
  const imageData = ctx.getImageData(0, 0, w, h);
  ctx.putImageData(imageData, -1, 0);
  
  // Draw new column
  const maxFreq = 5000;
  const maxBin = Math.floor(maxFreq / (sampleRate / fftSize));
  const colWidth = 1;
  
  for (let i = 0; i < h; i++) {
    const bin = Math.floor((i / h) * maxBin);
    const mag = freqData[bin] || 0;
    const intensity = Math.floor((mag / 255) * 255);
    ctx.fillStyle = `rgb(${intensity}, ${Math.floor(intensity*0.3)}, ${Math.floor(intensity*0.6)})`;
    ctx.fillRect(w - colWidth, h - 1 - i, colWidth, 1);
  }
  
  // Draw formant overlay
  const formants = [
    { val: formantSmoothing.f1, color: '#ff6b6b' },
    { val: formantSmoothing.f2, color: '#4ecdc4' },
    { val: formantSmoothing.f3, color: '#ffe66d' },
    { val: formantSmoothing.f4, color: '#a78bfa' },
  ];
  
  formants.forEach(f => {
    const y = h - (f.val / maxFreq) * h;
    ctx.fillStyle = f.color;
    ctx.fillRect(w - 2, y - 1, 3, 2);
  });
  
  // Frequency labels
  ctx.fillStyle = '#5a6070';
  ctx.font = '9px JetBrains Mono';
  for (let freq = 1000; freq <= 5000; freq += 1000) {
    const y = h - (freq / maxFreq) * h;
    ctx.fillText(freq + ' Hz', 4, y - 2);
  }
}

function drawFormantTracks() {
  const w = formantCanvas.width;
  const h = formantCanvas.height;
  const ctx = formantCtx;
  
  ctx.fillStyle = '#1a1d27';
  ctx.fillRect(0, 0, w, h);
  
  // Grid
  ctx.strokeStyle = '#2d3240';
  ctx.lineWidth = 0.5;
  for (let freq = 500; freq <= 5000; freq += 500) {
    const y = h - (freq / 5000) * h;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    ctx.fillStyle = '#5a6070'; ctx.font = '8px JetBrains Mono';
    ctx.fillText(freq, 2, y - 2);
  }
  
  // Draw tracks
  const tracks = [
    { data: f1History, color: '#ff6b6b' },
    { data: f2History, color: '#4ecdc4' },
    { data: f3History, color: '#ffe66d' },
    { data: f4History, color: '#a78bfa' },
  ];
  
  tracks.forEach(track => {
    if (track.data.length < 2) return;
    ctx.strokeStyle = track.color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const xStep = w / Math.max(track.data.length - 1, 1);
    track.data.forEach((val, i) => {
      const x = i * xStep;
      const y = h - (val / 5000) * h;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  });
}

function drawVowelSpace() {
  const w = vowelCanvas.width;
  const h = vowelCanvas.height;
  const ctx = vowelCtx;
  const margin = 30;
  
  ctx.fillStyle = '#0f1117';
  ctx.fillRect(0, 0, w, h);
  
  // F1 axis (inverted Y), F2 axis (inverted X)
  const f1Range = [1000, 200]; // Inverted: top = low F1 = open vowel
  const f2Range = [2500, 500]; // Inverted: left = low F2 = back vowel
  
  const plotW = w - margin * 2;
  const plotH = h - margin * 2;
  
  // Axes
  ctx.strokeStyle = '#2d3240';
  ctx.lineWidth = 1;
  ctx.strokeRect(margin, margin, plotW, plotH);
  
  // Labels
  ctx.fillStyle = '#5a6070';
  ctx.font = '10px Inter';
  ctx.fillText('F1 (Hz) →', margin, margin - 6);
  ctx.fillText('← F2 (Hz)', w - margin - 50, h - 4);
  
  // Vowel reference points (typical English)
  const vowels = [
    { label: 'i', f1: 280, f2: 2250, color: '#888' },
    { label: 'ɪ', f1: 400, f2: 1920, color: '#888' },
    { label: 'e', f1: 450, f2: 2100, color: '#888' },
    { label: 'æ', f1: 700, f2: 1750, color: '#888' },
    { label: 'ɑ', f1: 750, f2: 1100, color: '#888' },
    { label: 'ɔ', f1: 550, f2: 850, color: '#888' },
    { label: 'u', f1: 300, f2: 800, color: '#888' },
    { label: 'ʊ', f1: 410, f2: 1000, color: '#888' },
    { label: 'ʌ', f1: 600, f2: 1300, color: '#888' },
    { label: 'ə', f1: 500, f2: 1500, color: '#888' },
  ];
  
  vowels.forEach(v => {
    const x = margin + ((v.f2 - f2Range[1]) / (f2Range[0] - f2Range[1])) * plotW;
    const y = margin + ((v.f1 - f1Range[1]) / (f1Range[0] - f1Range[1])) * plotH;
    ctx.fillStyle = v.color;
    ctx.font = '11px Inter';
    ctx.fillText(v.label, x - 6, y + 4);
    ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI*2); ctx.fill();
  });
  
  // Current point
  const cx = margin + ((formantSmoothing.f2 - f2Range[1]) / (f2Range[0] - f2Range[1])) * plotW;
  const cy = margin + ((formantSmoothing.f1 - f1Range[1]) / (f1Range[0] - f1Range[1])) * plotH;
  
  if (formantSmoothing.f1 > 0) {
    ctx.fillStyle = '#4ecdc4';
    ctx.beginPath();
    ctx.arc(clamp(cx, margin, margin+plotW), clamp(cy, margin, margin+plotH), 5, 0, Math.PI*2);
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  
  // Template points
  Object.entries(templates).forEach(([phoneme, t]) => {
    const tx = margin + ((t.f2 - f2Range[1]) / (f2Range[0] - f2Range[1])) * plotW;
    const ty = margin + ((t.f1 - f1Range[1]) / (f1Range[0] - f1Range[1])) * plotH;
    ctx.fillStyle = '#ff6b6b';
    ctx.beginPath();
    ctx.arc(clamp(tx, margin, margin+plotW), clamp(ty, margin, margin+plotH), 6, 0, Math.PI*2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '9px Inter';
    ctx.fillText(phoneme, clamp(tx, margin, margin+plotW) + 8, clamp(ty, margin, margin+plotH) + 4);
  });
}

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

// ====== Template Recording ======
function recordTemplate() {
  if (!audioCtx) { alert('请先开始分析！'); return; }
  
  const phoneme = document.getElementById('template-phoneme').value;
  
  // Average current formants over next 1 second
  const samples = { f1: [], f2: [], f3: [], f4: [] };
  const startTime = Date.now();
  
  document.getElementById('btn-record-template').disabled = true;
  document.getElementById('btn-record-template').textContent = '🔴 录制中...';
  
  const collect = setInterval(() => {
    samples.f1.push(formantSmoothing.f1);
    samples.f2.push(formantSmoothing.f2);
    samples.f3.push(formantSmoothing.f3);
    samples.f4.push(formantSmoothing.f4);
    
    if (Date.now() - startTime > 1000) {
      clearInterval(collect);
      
      const avg = arr => Math.round(arr.reduce((a,b)=>a+b,0) / arr.length);
      templates[phoneme] = {
        f1: avg(samples.f1), f2: avg(samples.f2),
        f3: avg(samples.f3), f4: avg(samples.f4)
      };
      
      document.getElementById('btn-record-template').disabled = false;
      document.getElementById('btn-record-template').textContent = '🔴 录制模版';
      
      updateTemplateList();
    }
  }, 100);
}

function updateTemplateList() {
  const list = document.getElementById('template-list');
  if (Object.keys(templates).length === 0) {
    list.innerHTML = '<p style="font-size:0.75rem;color:var(--text-muted);">暂无模版。录制后显示。</p>';
    return;
  }
  
  list.innerHTML = Object.entries(templates).map(([phoneme, t]) => `
    <div class="template-item">
      <span class="phoneme">/${phoneme}/</span>
      <span class="values">F1:${t.f1} F2:${t.f2} F3:${t.f3}</span>
      <button class="btn btn-sm" onclick="deleteTemplate('${phoneme}')" style="padding:2px 6px;font-size:0.65rem;">✕</button>
    </div>
  `).join('');
}

function deleteTemplate(phoneme) {
  delete templates[phoneme];
  updateTemplateList();
}

// ====== Comparison ======
function compareWithTemplate(current) {
  const comparisonDiv = document.getElementById('comparison-result');
  if (Object.keys(templates).length === 0) return;
  
  // Find closest template
  let bestPhoneme = null;
  let bestDist = Infinity;
  
  Object.entries(templates).forEach(([phoneme, t]) => {
    const dist = Math.sqrt(
      Math.pow((current.f1 - t.f1) / t.f1, 2) +
      Math.pow((current.f2 - t.f2) / t.f2, 2)
    );
    if (dist < bestDist) { bestDist = dist; bestPhoneme = phoneme; }
  });
  
  if (bestPhoneme) {
    const t = templates[bestPhoneme];
    const diff1 = Math.round(current.f1 - t.f1);
    const diff2 = Math.round(current.f2 - t.f2);
    const diff3 = Math.round(current.f3 - t.f3);
    
    const f1Class = Math.abs(diff1) < 100 ? 'good' : Math.abs(diff1) < 200 ? 'warn' : 'bad';
    const f2Class = Math.abs(diff2) < 100 ? 'good' : Math.abs(diff2) < 200 ? 'warn' : 'bad';
    
    comparisonDiv.innerHTML = `
      <p style="font-size:0.72rem;color:var(--text-secondary);margin-bottom:8px;">最接近母语者 /${bestPhoneme}/</p>
      <div style="font-size:0.75rem;line-height:1.8;">
        <div class="comparison-bar">
          <span class="comp-label">F1</span>
          <span class="comp-template">${t.f1}Hz</span>
          <span class="comp-learner">→ ${Math.round(current.f1)}Hz</span>
          <span class="comp-diff ${f1Class}">${diff1 > 0 ? '+' : ''}${diff1}</span>
        </div>
        <div class="comparison-bar">
          <span class="comp-label">F2</span>
          <span class="comp-template">${t.f2}Hz</span>
          <span class="comp-learner">→ ${Math.round(current.f2)}Hz</span>
          <span class="comp-diff ${f2Class}">${diff2 > 0 ? '+' : ''}${diff2}</span>
        </div>
      </div>
    `;
  }
}

// ====== Feedback ======
function generateFeedback(current) {
  if (Object.keys(templates).length === 0) return;
  
  // Find closest template
  let bestPhoneme = null, bestDist = Infinity;
  Object.entries(templates).forEach(([phoneme, t]) => {
    const dist = Math.sqrt(Math.pow((current.f1 - t.f1) / t.f1, 2) + Math.pow((current.f2 - t.f2) / t.f2, 2));
    if (dist < bestDist) { bestDist = dist; bestPhoneme = phoneme; }
  });
  
  if (!bestPhoneme) return;
  
  const t = templates[bestPhoneme];
  const diff1 = Math.round(current.f1 - t.f1);
  const diff2 = Math.round(current.f2 - t.f2);
  
  let feedback = '';
  
  if (Math.abs(diff1) < 80 && Math.abs(diff2) < 150) {
    feedback = `✅ 发音很好！/${bestPhoneme}/ 的共振峰与母语者非常接近。`;
  } else {
    feedback = `⚠️ /${bestPhoneme}/ 的发音可能需要调整：\n`;
    if (diff1 > 100) feedback += '• F1偏高 → 舌头可能太低（口型太开）\n';
    if (diff1 < -100) feedback += '• F1偏低 → 舌头可能太高（口型太闭）\n';
    if (diff2 > 200) feedback += '• F2偏高 → 舌头可能太前（偏前元音）\n';
    if (diff2 < -200) feedback += '• F2偏低 → 舌头可能太后（偏后元音）\n';
    feedback += `\n参考：母语者 F1=${t.f1} F2=${t.f2} | 你 F1=${Math.round(current.f1)} F2=${Math.round(current.f2)}`;
  }
  
  document.getElementById('feedback-area').innerHTML = `<p style="font-size:0.78rem;line-height:1.6;white-space:pre-line;">${feedback}</p>`;
}

// ====== Init ======
document.addEventListener('DOMContentLoaded', () => {
  enumerateMics();
  initCanvases();
  
  // Handle window resize
  window.addEventListener('resize', initCanvases);
});
