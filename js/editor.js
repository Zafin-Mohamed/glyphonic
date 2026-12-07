// editor.js
// Turns the 6 (or 7) Glyph zones into clickable lanes where you add light hits
// by hand, and wires up the controls for them.

const ZONE_LABELS = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5', 'Z6', 'CAM'];
const STANDARD_ZONE_COUNT = 6;
const FRAME_SECONDS = 1 / 60; // the Glyph format works in 60Hz frames (16.666ms each)

// zoneHits[i] is an array of hits for zone i. Index 6 is the unofficial
// red camera light, only used if the user ticks its box.
let zoneHits = [[], [], [], [], [], [], []];
let includeCameraZone = false;

// How bright all the lights are, from 0 to 1. It scales the preview and the exported file.
let brightnessScale = 1;

// How long a light stays on, in frames (60 frames = 1 second), with the hint
// shown for each choice. It applies to the automatic lights (6 frames is their
// normal length) and to the hits you add by hand.
const HIT_LENGTH_HINTS = {
  3: 'Sharp, quick flashes. Best for fast songs.',
  6: 'Works well for most songs.',
  12: 'Softer flashes that linger a little.',
  18: 'Long glows. Best for slow songs.',
};
let hitFrames = 6;

const zonesContainer = document.getElementById('zones');
const hitLengthButtons = document.querySelectorAll('#hit-length-options .seg');
const hitLengthHint = document.getElementById('hit-length-hint');
const hitBrightnessInput = document.getElementById('hit-brightness');
const hitBrightnessOut = document.getElementById('hit-brightness-out');
const clearBtn = document.getElementById('clear-btn');
const cameraToggle = document.getElementById('camera-zone-toggle');
const dropEffectsToggle = document.getElementById('drop-sweeps');

// Converts a click's x position inside a lane into a time in seconds,
// based on how wide the lane is and how long the whole song is.
function pixelToSeconds(x, laneWidth) {
  const duration = audioBuffer.duration; // audioBuffer comes from waveform.js
  return (x / laneWidth) * duration;
}

function secondsToPixel(seconds, laneWidth) {
  const duration = audioBuffer.duration;
  return (seconds / duration) * laneWidth;
}

// Builds the zone lanes from scratch. Called once audio loads, and
// again whenever the camera light box is ticked or unticked.
function renderZones() {
  zonesContainer.innerHTML = '';
  const zoneCount = includeCameraZone ? 7 : STANDARD_ZONE_COUNT;

  for (let i = 0; i < zoneCount; i++) {
    const lane = document.createElement('div');
    lane.className = 'zone-lane';
    lane.dataset.zone = i;

    const label = document.createElement('span');
    label.className = 'zone-label';
    label.textContent = ZONE_LABELS[i];
    lane.appendChild(label);

    lane.addEventListener('click', (e) => {
      // If the click landed on an existing hit (or its resize handle),
      // that element's own listener handles it, so don't also add a new one.
      if (e.target.closest('.zone-hit')) return;

      const rect = lane.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const startSeconds = pixelToSeconds(x, rect.width);
      placeHit(i, startSeconds);
    });

    zonesContainer.appendChild(lane);
  }

  renderAllHits();
}

// Adds a new hit to a zone at the given start time, using the chosen hit length.
function placeHit(zoneIndex, startSeconds) {
  const lengthSeconds = hitFrames * FRAME_SECONDS;

  zoneHits[zoneIndex].push({
    start: startSeconds,
    end: startSeconds + lengthSeconds,
    brightness: 4095, // full brightness: the Brightness slider scales every light together
  });

  renderAllHits();
}

// Redraws every hit block in every visible lane, based on zoneHits.
// We clear and rebuild instead of tracking individual elements, which is
// simpler, and there are never enough hits for this to be slow.
function renderAllHits() {
  const lanes = zonesContainer.querySelectorAll('.zone-lane');

  lanes.forEach((lane) => {
    lane.querySelectorAll('.zone-hit').forEach((el) => el.remove());

    const zoneIndex = parseInt(lane.dataset.zone, 10);
    const laneWidth = lane.clientWidth;

    zoneHits[zoneIndex].forEach((hit, hitIndex) => {
      const hitEl = document.createElement('div');
      hitEl.className = 'zone-hit';
      hitEl.style.left = secondsToPixel(hit.start, laneWidth) + 'px';
      hitEl.style.width = Math.max(2, secondsToPixel(hit.end - hit.start, laneWidth)) + 'px';
      hitEl.style.opacity = hit.brightness / 4095;

      // Click a hit to remove it.
      hitEl.addEventListener('click', (e) => {
        e.stopPropagation(); // don't let this bubble up and add a new hit too
        zoneHits[zoneIndex].splice(hitIndex, 1);
        renderAllHits();
      });

      // Drag the right edge to resize.
      const handle = document.createElement('div');
      handle.className = 'resize-handle';
      handle.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        startResize(zoneIndex, hitIndex, lane);
      });
      hitEl.appendChild(handle);

      lane.appendChild(hitEl);
    });
  });
}

// Handles dragging a hit's resize handle to change its length.
function startResize(zoneIndex, hitIndex, lane) {
  function onMouseMove(e) {
    const rect = lane.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const newEnd = pixelToSeconds(x, rect.width);
    const hit = zoneHits[zoneIndex][hitIndex];

    hit.end = Math.max(hit.start + FRAME_SECONDS, newEnd); // keep a minimum length
    renderAllHits();
  }

  function onMouseUp() {
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
  }

  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('mouseup', onMouseUp);
}

// If a light show has been generated, rebuilds it with the current settings
// (hit length, drop effects, camera light). Nothing happens before the first generate.
function refreshAutoLights() {
  if (!lastAnalysis) return; // lastAnalysis comes from glyphFormat.js
  showAutoLights({ sweeps: dropEffectsToggle.checked, camera: includeCameraZone, lengthScale: hitFrames / 6 });
}

// --- Hit length buttons ---

function chooseHitLength(frames) {
  hitFrames = frames;
  hitLengthButtons.forEach((button) => {
    const isChosen = Number(button.dataset.frames) === frames;
    button.classList.toggle('is-on', isChosen);
    button.setAttribute('aria-pressed', String(isChosen));
  });
  hitLengthHint.textContent = HIT_LENGTH_HINTS[frames];
  refreshAutoLights();
}

hitLengthButtons.forEach((button) => {
  button.addEventListener('click', () => chooseHitLength(Number(button.dataset.frames)));
});

chooseHitLength(hitFrames); // show the right hint from the start

// --- Brightness, clear, camera light and drop effects ---

hitBrightnessInput.addEventListener('input', () => {
  brightnessScale = hitBrightnessInput.value / 4095;
  hitBrightnessOut.textContent = Math.round(brightnessScale * 100) + '%';
  showBrightnessSample(); // preview.js: light the preview bar so you can see this brightness
});

clearBtn.addEventListener('click', () => {
  zoneHits = [[], [], [], [], [], [], []];
  lastAnalysis = null; // starting over, so the old light show is forgotten too
  renderAllHits();
});

cameraToggle.addEventListener('change', () => {
  includeCameraZone = cameraToggle.checked;
  renderZones();
  refreshAutoLights();
});

dropEffectsToggle.addEventListener('change', refreshAutoLights);