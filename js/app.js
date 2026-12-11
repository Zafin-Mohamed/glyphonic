// app.js
// This file connects the HTML page to our other JS files.

const MAX_FILE_BYTES = 100 * 1024 * 1024; // refuse files bigger than 100 MB
const MAX_SONG_SECONDS = 10 * 60;         // and songs longer than 10 minutes

const fileInput = document.getElementById('file-input');
const fileDropLabel = document.getElementById('file-drop-label');
const editorPanel = document.getElementById('editor-panel');
const exportPanel = document.getElementById('export-panel');
const transport = document.getElementById('transport');
const playBtn = document.getElementById('play-btn');
const timeReadout = document.getElementById('time-readout');
const playhead = document.getElementById('playhead');
const autoGenerateBtn = document.getElementById('auto-generate-btn');
const compositionTitle = document.getElementById('composition-title');
const exportBtn = document.getElementById('export-btn');
const exportStatus = document.getElementById('export-status');

// Finds out how long an audio file is without loading all of it, so a huge
// file can be refused before it uses a lot of memory. Gives NaN if the
// browser can't tell.
function readDuration(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const probe = new Audio();
    probe.preload = 'metadata';
    const finish = (value) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    probe.onloadedmetadata = () => finish(probe.duration);
    probe.onerror = () => finish(NaN);
    probe.src = url;
  });
}

// Shows a message in the file box and hides everything that needs a song.
function refuseSong(message) {
  fileDropLabel.textContent = message;
  editorPanel.hidden = true;
  exportPanel.hidden = true;
  transport.hidden = true;
}

const TOO_LONG_MESSAGE = 'That song is longer than 10 minutes. Ringtones are usually well under a minute, so please pick a shorter clip.';

fileInput.addEventListener('change', async (event) => {
  const file = event.target.files[0]; // the file the user picked
  fileInput.value = ''; // so choosing the same file again still works

  if (!file) return; // they clicked but picked nothing, so do nothing

  if (file.size > MAX_FILE_BYTES) {
    refuseSong('That file is very large. Please choose one under 100 MB.');
    return;
  }

  // Check the length first, before the song is loaded into memory.
  const length = await readDuration(file);
  if (length > MAX_SONG_SECONDS) {
    refuseSong(TOO_LONG_MESSAGE);
    return;
  }

  // Starting fresh: stop any playback and clear hits left over from a previous song.
  pauseAudio();
  playStartOffset = 0;
  playBtn.textContent = '▶';
  zoneHits = [[], [], [], [], [], [], []];
  lastAnalysis = null; // a new song: forget the light show of the old one
  autoGenerateBtn.disabled = true; // switched back on once the song has loaded

  fileDropLabel.textContent = file.name; // show the filename instead of the placeholder text
  editorPanel.hidden = false; // reveal BEFORE loading, so the canvas has real size to measure

  try {
    await loadAudioFile(file); // defined in waveform.js
  } catch (error) {
    console.error(error);
    refuseSong("Couldn't read that file. Try another MP3, WAV or OGG.");
    return;
  }

  // Some files don't tell their length up front, so check again now.
  if (audioBuffer.duration > MAX_SONG_SECONDS) {
    refuseSong(TOO_LONG_MESSAGE);
    return;
  }

  transport.hidden = false;   // now that audio is loaded, show the play button
  exportPanel.hidden = false; // and the export section
  autoGenerateBtn.disabled = false;
  compositionTitle.value = file.name.replace(/\.[^.]+$/, ''); // default title = file name without extension
  setExportStatus('');
  renderZones();              // build the zone lanes now that we know the song's duration
  updateTimeReadout();
});

// Turns seconds into "00:00.00" style text.
function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = (seconds % 60).toFixed(2).padStart(5, '0');
  return `${String(m).padStart(2, '0')}:${s}`;
}

function updateTimeReadout() {
  const current = getCurrentPlaybackTime();
  const duration = audioBuffer ? audioBuffer.duration : 0;
  timeReadout.textContent = `${formatTime(current)} / ${formatTime(duration)}`;

  const waveformWrap = document.querySelector('.waveform-wrap');
  if (waveformWrap) {
    playhead.style.left = secondsToPixel(current, waveformWrap.clientWidth) + 'px';
  }

  updateGlyphPreview(current); // light up the Glyph Bar preview (defined in preview.js)
}

playBtn.addEventListener('click', () => {
  if (isPlaying) {
    pauseAudio();
    playBtn.textContent = '▶';
    updateTimeReadout(); // refresh so the preview switches off when you pause
  } else {
    playAudio(getCurrentPlaybackTime());
    playBtn.textContent = '⏸';
    requestAnimationFrame(playbackLoop);
  }
});

// Runs repeatedly while playing, to keep the time readout live.
function playbackLoop() {
  if (!isPlaying) return;

  updateTimeReadout();

  if (getCurrentPlaybackTime() >= audioBuffer.duration) {
    pauseAudio();
    playBtn.textContent = '▶';
    playStartOffset = 0;
    updateTimeReadout();
    return;
  }

  requestAnimationFrame(playbackLoop);
}

autoGenerateBtn.addEventListener('click', async () => {
  autoGenerateBtn.textContent = 'Analyzing...';
  autoGenerateBtn.disabled = true;

  try {
    await autoGenerateLightShow(
      document.getElementById('light-density').value,
      document.getElementById('drop-sweeps').checked,
      document.getElementById('follow-mode').value
    );
  } catch (error) {
    console.error(error);
    setExportStatus("Couldn't analyse this song. Try another file.", 'error');
  } finally {
    autoGenerateBtn.textContent = 'Auto-generate light show';
    autoGenerateBtn.disabled = false;
  }
});

// --- Export ---

function setExportStatus(message, kind) {
  exportStatus.textContent = message;
  exportStatus.className = 'status' + (kind ? ' ' + kind : '');
}

// Makes the browser "download" a file we built in memory.
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

exportBtn.addEventListener('click', async () => {
  const title = compositionTitle.value.trim() || 'Glyphonic composition';
  exportBtn.disabled = true;

  try {
    const blob = await exportComposition(title, (message) => setExportStatus(message));
    const safeName = title.replace(/[\\/:*?"<>|]+/g, '').trim() || 'glyphonic-composition';
    downloadBlob(blob, safeName + '.ogg');
    setExportStatus(`Done. Saved "${safeName}.ogg" (${(blob.size / 1024 / 1024).toFixed(2)} MB). See "Put it on your phone" below.`, 'ok');
  } catch (error) {
    console.error(error);
    setExportStatus(error.message || 'Export failed.', 'error');
  } finally {
    exportBtn.disabled = false;
  }
});

// --- Jumping around the song: click or drag on the waveform ---

const waveformArea = document.querySelector('.waveform-wrap');
let isScrubbing = false;
let wasPlayingBeforeScrub = false;

// Moves the playhead to where the pointer is.
function moveToPointer(event) {
  const rect = waveformArea.getBoundingClientRect();
  const width = waveformArea.clientWidth;
  const x = Math.min(Math.max(event.clientX - rect.left - waveformArea.clientLeft, 0), width);
  playStartOffset = Math.min((x / width) * audioBuffer.duration, audioBuffer.duration - 0.01);
  updateTimeReadout();
}

waveformArea.addEventListener('pointerdown', (event) => {
  if (!audioBuffer || event.button !== 0) return;
  isScrubbing = true;
  wasPlayingBeforeScrub = isPlaying;
  if (isPlaying) pauseAudio(); // the sound stops while you drag
  waveformArea.setPointerCapture(event.pointerId);
  moveToPointer(event);
});

waveformArea.addEventListener('pointermove', (event) => {
  if (isScrubbing) moveToPointer(event);
});

function stopScrubbing() {
  if (!isScrubbing) return;
  isScrubbing = false;
  if (wasPlayingBeforeScrub) {
    playAudio(getCurrentPlaybackTime()); // carry on playing from the new spot
    requestAnimationFrame(playbackLoop);
  }
}

waveformArea.addEventListener('pointerup', stopScrubbing);
waveformArea.addEventListener('pointercancel', stopScrubbing);

// Exporting needs the browser's built-in Opus encoder (Chrome, Edge). Say so up front if it's missing.
if (typeof AudioEncoder === 'undefined') document.getElementById('browser-note').hidden = false;