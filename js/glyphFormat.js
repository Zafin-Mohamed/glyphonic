// glyphFormat.js
// Automatically creates a light show from the song.
//
// The idea: the lights should react to everything you hear, and the same kind
// of sound should always light the same zone. So we
//   1. turn the song into a picture of its sound over time (a spectrogram),
//   2. split it into 6 pitch ranges, one for each zone of the Glyph Bar
//      (low sounds at the bottom of the bar, high sounds at the top). The ranges
//      shift a little for each song, towards where its sound lives,
//   3. in every range, find the moments where a new sound starts (a drum hit,
//      a bass note, a piece of melody, a word),
//   4. when most ranges hit at once, flash the whole bar,
//   5. find drops (the bass slamming back in, or the music starting with a
//      bang). At a drop all zones light up together and let go one by one,
//      with a style and speed that fit the song, and
//   6. make the lights dimmer in quiet parts and fade-outs.

// ---------- settings ----------

const ANALYSIS_RATE = 22050;  // we analyse a smaller copy of the song, it's faster
const FFT_SIZE = 1024;        // length of each "slice" of sound we look at (about 46 ms)
const HOP_SIZE = 256;         // how far we move between slices (about 11.6 ms)
const MAX_BIN = 480;          // ignore anything above about 10 kHz
const ONSET_OFFSET = 0.0;     // seconds to move every detected hit earlier (timing fine-tune)
const HELD_NOTE_HALF = 15;    // "drums only" mode: how far (in slices) we look sideways to spot held notes
const DRUM_HIT_HALF = 8;      // "drums only" mode: how far (in frequency bins) we look to spot drum hits
const SLICES_PER_SECOND = ANALYSIS_RATE / HOP_SIZE;

// The 6 pitch ranges, from the lowest sounds to the highest. "bins" says which
// frequencies belong to the range (one bin is about 21.5 Hz). "sensitivity":
// a higher number means fewer hits. "hitFrames": how long a light stays on.
const REGIONS = [
  { name: 'sub bass',  bins: [2, 4],     sensitivity: 1.8, peakRadius: 4, minGap: 0.12, hitFrames: 7, brightness: 3300 }, // about 45-90 Hz
  { name: 'bass',      bins: [5, 11],    sensitivity: 1.8, peakRadius: 4, minGap: 0.12, hitFrames: 6, brightness: 3700 }, // about 110-250 Hz
  { name: 'low mid',   bins: [12, 27],   sensitivity: 1.9, peakRadius: 3, minGap: 0.10, hitFrames: 5, brightness: 4095 }, // about 260-600 Hz
  { name: 'mid',       bins: [28, 69],   sensitivity: 2.0, peakRadius: 3, minGap: 0.09, hitFrames: 4, brightness: 4095 }, // about 600-1500 Hz
  { name: 'high mid',  bins: [70, 185],  sensitivity: 2.1, peakRadius: 3, minGap: 0.08, hitFrames: 3, brightness: 4095 }, // about 1.5-4 kHz
  { name: 'treble',    bins: [186, 465], sensitivity: 2.2, peakRadius: 2, minGap: 0.07, hitFrames: 3, brightness: 4095 }, // about 4-10 kHz
];
const LOW_SOUNDS_AT_BOTTOM = true;     // false = low sounds light the top of the bar instead
const NEIGHBOR_GLOW = 0.25;            // strong hits also softly light the zones next to them (a gradient look)
const NEIGHBOR_GLOW_MIN_STRENGTH = 1.6;
const CAMERA_MIN_STRENGTH = 2.2;       // red camera light: flashes on the strongest low hits

// "Calm" gives fewer lights, "Busy" gives more.
const DENSITY_FACTOR = { calm: 1.25, balanced: 1.0, busy: 0.7 };

// Weaker hits are a bit dimmer, clear hits are full brightness. This is the
// share of full brightness the weakest hits get. Set it to 1 to make every
// hit equally bright.
const MIN_BRIGHTNESS_SHARE = 0.5;

// The drop effect: every zone lights up together at the drop, then lets go one
// by one (a style learned from a well-made light show). How long it lasts
// follows the song's tempo, and which zones glow longest depends on how the
// drop sounds.
const DROP_FIRST_HOLD = 0.15;          // seconds the first zone stays lit before letting go
const DROP_HOLD_BRIGHTNESS = 3700;     // brightness while the zones are held
const DROP_FADE = [0.75, 0.5, 0.3, 0.15]; // how a zone fades once it lets go (share of the hold brightness)
const DROP_FADE_FRAMES = 4;            // each step of the fade lasts this many frames
const DROP_STYLE_MARGIN_DB = 4;        // how much stronger low (or high) sounds must be to choose "drain" (or "rise")

// "All together" moments: when most pitch ranges hit at once, the whole bar flashes.
const TOGETHER_MIN_RANGES = 5;         // at least this many of the 6 ranges must hit within a moment
const TOGETHER_KEEP_SHARE = 0.25;      // only the strongest part of these moments (0.25 = the top 25%) become flashes
const TOGETHER_MIN_GAP = 0.5;          // seconds between two flashes, at least
const TOGETHER_FOCUS_SHARE = 0.6;      // in a moment where many ranges hit, ordinary hits keep only the ranges at least this strong (compared with the strongest)
const TOGETHER_MAX_KEPT = 3;           // ... and at most this many ranges

// Zones adapted to each song: the 6 zones split what you hear into equal shares of loudness.
const ADAPTIVE_ZONES = true;           // false = always use the fixed pitch ranges above
const ADAPTIVE_BLEND = 0.5;            // 0 = the fixed ranges, 1 = fully split by loudness, in between = a mix

// Hits that fall on the beat are a bit brighter than hits between beats.
const OFF_BEAT_SHARE = 0.85;

const DROP_HUGE_JUMP_DB = 11;          // a jump in volume this big (in decibels) counts as a drop
const SUB_BASS_BINS = [2, 5];          // the very low sounds (about 45-110 Hz) whose return marks a drop
const DROP_BASS_RETURN_DB = 10;        // the low bass coming back this much louder counts as a drop
const DROP_MIN_GAP = 5;                // seconds between two drop effects, at least
const DROP_ALSO_LOUDER_DB = 6;         // at a drop the whole song must get at least this much louder too
const REPEAT_EASIER = 0.75;            // hits that fit the repeating pattern need less proof
const REPEAT_HARDER = 1.3;             // one-off hits need more proof
const USE_REPEAT_PRIOR = true;         // use the repeating pattern to tidy up the hits

// ---------- FFT: turns a slice of sound into its frequencies ----------

function makeFFT(n) {
  const levels = Math.log2(n);
  const cosTable = new Float64Array(n / 2);
  const sinTable = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    cosTable[i] = Math.cos((2 * Math.PI * i) / n);
    sinTable[i] = Math.sin((2 * Math.PI * i) / n);
  }
  const reversed = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < levels; b++) if (i & (1 << b)) r |= 1 << (levels - 1 - b);
    reversed[i] = r;
  }

  return function fft(re, im) {
    for (let i = 0; i < n; i++) {
      const j = reversed[i];
      if (j > i) {
        const tr = re[i]; re[i] = re[j]; re[j] = tr;
        const ti = im[i]; im[i] = im[j]; im[j] = ti;
      }
    }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2;
      const step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = i, k = 0; j < i + half; j++, k += step) {
          const l = j + half;
          const tre = re[l] * cosTable[k] + im[l] * sinTable[k];
          const tim = -re[l] * sinTable[k] + im[l] * cosTable[k];
          re[l] = re[j] - tre; im[l] = im[j] - tim;
          re[j] += tre; im[j] += tim;
        }
      }
    }
  };
}

const waitForBrowser = () => new Promise((resolve) => setTimeout(resolve, 0));

// Builds the spectrogram: for every slice of sound, how strong each frequency is.
// Result: a flat list, frames x MAX_BIN, row by row. We also note how loud each
// slice is overall ("energy") and how loud its very lowest sounds are, for
// finding quiet parts and drops.
async function computeSpectrogram(samples) {
  const frames = Math.max(0, Math.floor((samples.length - FFT_SIZE) / HOP_SIZE) + 1);
  const spec = new Float32Array(frames * MAX_BIN);
  const energy = new Float32Array(frames);
  const subEnergy = new Float32Array(frames); // loudness of the very lowest sounds only
  const fft = makeFFT(FFT_SIZE);
  const window = new Float64Array(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT_SIZE);

  const re = new Float64Array(FFT_SIZE);
  const im = new Float64Array(FFT_SIZE);
  for (let t = 0; t < frames; t++) {
    const start = t * HOP_SIZE;
    for (let i = 0; i < FFT_SIZE; i++) { re[i] = samples[start + i] * window[i]; im[i] = 0; }
    fft(re, im);
    const row = t * MAX_BIN;
    let power = 0, subPower = 0;
    for (let k = 0; k < MAX_BIN; k++) {
      const magnitude = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      spec[row + k] = magnitude;
      if (k > 0) power += magnitude * magnitude;
      if (k >= SUB_BASS_BINS[0] && k <= SUB_BASS_BINS[1]) subPower += magnitude * magnitude;
    }
    energy[t] = power;
    subEnergy[t] = subPower;
    if (t % 1500 === 1499) await waitForBrowser(); // keep the page responsive
  }
  return { spec, frames, energy, subEnergy };
}

// ---------- "drums only" mode: keep only the drum-like part of the sound ----------

// Sliding median along one line of numbers (a row or a column of the spectrogram).
function medianAlong(src, start, stride, length, half, dst, dstStart, dstStride, win) {
  let count = 0;
  const insert = (v) => {
    let lo = 0, hi = count;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (win[mid] < v) lo = mid + 1; else hi = mid; }
    win.copyWithin(lo + 1, lo, count); win[lo] = v; count++;
  };
  const remove = (v) => {
    let lo = 0, hi = count;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (win[mid] < v) lo = mid + 1; else hi = mid; }
    win.copyWithin(lo, lo + 1, count); count--;
  };
  for (let i = 0; i <= Math.min(half, length - 1); i++) insert(src[start + i * stride]);
  for (let i = 0; i < length; i++) {
    dst[dstStart + i * dstStride] = win[(count - 1) >> 1];
    const add = i + half + 1;
    if (add < length) insert(src[start + add * stride]);
    const rem = i - half;
    if (rem >= 0) remove(src[start + rem * stride]);
  }
}

// Keeps only the drum-like (percussive) part of the spectrogram.
//  - A held note (vocal, pad) is long in time: smoothing along TIME keeps it and removes drums.
//  - A drum hit is tall in frequency: smoothing along FREQUENCY keeps it and removes held notes.
// Comparing the two tells us how "drum-like" each point is.
async function keepPercussive(spec, frames) {
  const timeHalf = HELD_NOTE_HALF;
  const freqHalf = DRUM_HIT_HALF;
  const held = new Float32Array(spec.length);
  const winTime = new Float32Array(timeHalf * 2 + 2);
  for (let k = 0; k < MAX_BIN; k++) {
    medianAlong(spec, k, MAX_BIN, frames, timeHalf, held, k, MAX_BIN, winTime);
    if (k % 120 === 119) await waitForBrowser();
  }

  const winFreq = new Float32Array(freqHalf * 2 + 2);
  const drumRow = new Float32Array(MAX_BIN);
  for (let t = 0; t < frames; t++) {
    const row = t * MAX_BIN;
    medianAlong(spec, row, 1, MAX_BIN, freqHalf, drumRow, 0, 1, winFreq);
    for (let k = 0; k < MAX_BIN; k++) {
      const h = held[row + k];
      const p = drumRow[k];
      spec[row + k] *= (p * p) / (h * h + p * p + 1e-12); // soft mask: 1 = drum-like, 0 = held note
    }
    if (t % 1500 === 1499) await waitForBrowser();
  }
}

// ---------- finding the hits ----------

// For each slice, how much did the sound in this pitch range just increase?
// We compare with the loudest neighbour in the previous slice, so a wobbling
// note (vibrato, a singer) is not mistaken for a new note.
function regionFlux(spec, frames, bins) {
  const [fromBin, toBin] = bins;
  const flux = new Float32Array(frames);
  const GAIN = 20; // squashes loud and quiet parts closer together (like hearing does)
  for (let t = 1; t < frames; t++) {
    let sum = 0;
    const row = t * MAX_BIN;
    const prev = (t - 1) * MAX_BIN;
    for (let k = fromBin; k <= toBin; k++) {
      let before = Math.log1p(GAIN * spec[prev + k]);
      if (k > 0) before = Math.max(before, Math.log1p(GAIN * spec[prev + k - 1]));
      if (k < MAX_BIN - 1) before = Math.max(before, Math.log1p(GAIN * spec[prev + k + 1]));
      const diff = Math.log1p(GAIN * spec[row + k]) - before;
      if (diff > 0) sum += diff;
    }
    flux[t] = sum;
  }
  return flux;
}

const frameToSeconds = (frame) => (frame * HOP_SIZE + FFT_SIZE / 2) / ANALYSIS_RATE;

// Picks the moments where the flux jumps up clearly higher than it normally is nearby.
function pickHits(flux, settings, densityFactor, multiplier = null) {
  const { sensitivity, peakRadius, minGap } = settings;
  const frames = flux.length;
  const frameSeconds = HOP_SIZE / ANALYSIS_RATE;

  // running average and spread of the flux over about +/- 0.75 s
  const radius = Math.round(0.75 / frameSeconds);
  const sum = new Float64Array(frames + 1);
  const sumSq = new Float64Array(frames + 1);
  for (let i = 0; i < frames; i++) { sum[i + 1] = sum[i] + flux[i]; sumSq[i + 1] = sumSq[i] + flux[i] * flux[i]; }

  const sorted = Float32Array.from(flux).sort();
  const loudFloor = 0.08 * sorted[Math.floor(frames * 0.99)]; // never react to near-silence

  const hits = [];
  let lastIndex = -1e9;
  for (let t = 1; t < frames - 1; t++) {
    const a = Math.max(0, t - radius), b = Math.min(frames, t + radius + 1);
    const n = b - a;
    const mean = (sum[b] - sum[a]) / n;
    const std = Math.sqrt(Math.max(0, (sumSq[b] - sumSq[a]) / n - mean * mean));
    const pickiness = multiplier ? multiplier[t] : 1;
    const threshold = Math.max(mean + sensitivity * densityFactor * std * pickiness, loudFloor);
    if (flux[t] <= threshold) continue;

    let isPeak = true;
    for (let j = Math.max(1, t - peakRadius); j <= Math.min(frames - 1, t + peakRadius); j++) {
      if (flux[j] > flux[t]) { isPeak = false; break; }
    }
    if (!isPeak) continue;

    // Refine the time between frames (parabola through the 3 points around the peak).
    const l = flux[t - 1], c = flux[t], r = flux[t + 1];
    const denom = l - 2 * c + r;
    const shift = denom !== 0 ? (0.5 * (l - r)) / denom : 0;
    const seconds = frameToSeconds(t + shift) - ONSET_OFFSET;

    const strength = flux[t] / threshold; // 1 = just above the bar, 2 = twice as high
    if ((t - lastIndex) * frameSeconds < minGap) {
      // too close to the previous hit: keep only the stronger one
      if (hits.length && strength > hits[hits.length - 1].strength) hits[hits.length - 1] = { seconds, strength };
    } else {
      hits.push({ seconds, strength });
    }
    lastIndex = t;
  }
  return hits.map((h) => ({ seconds: Math.max(0, h.seconds), strength: h.strength }));
}

// ---------- finding the beat ----------

// One curve that is high wherever something starts, in any range.
function buildOnsetEnvelope(flux) {
  const frames = flux.bass.length;
  const raw = new Float32Array(frames);
  for (const name of ['bass', 'mid', 'treble']) {
    const sorted = Float32Array.from(flux[name]).sort();
    const scale = sorted[Math.floor(frames * 0.95)] || 1;
    for (let t = 0; t < frames; t++) raw[t] += flux[name][t] / scale;
  }
  // subtract the local average so only the peaks remain
  const radius = 21;
  const cumulative = new Float64Array(frames + 1);
  for (let i = 0; i < frames; i++) cumulative[i + 1] = cumulative[i] + raw[i];
  const out = new Float32Array(frames);
  let sumSq = 0;
  for (let t = 0; t < frames; t++) {
    const a = Math.max(0, t - radius), b = Math.min(frames, t + radius + 1);
    const value = Math.max(0, raw[t] - (cumulative[b] - cumulative[a]) / (b - a));
    out[t] = value; sumSq += value * value;
  }
  const spread = Math.sqrt(sumSq / frames) || 1;
  for (let t = 0; t < frames; t++) out[t] /= spread;
  return out;
}

// How many slices are there between two beats? Found by checking after how
// long the pattern of onsets repeats itself (autocorrelation).
function estimateBeatPeriod(onset) {
  const n = onset.length;
  const minLag = Math.round((SLICES_PER_SECOND * 60) / 190); // fastest tempo we look for: 190 BPM
  const maxLag = Math.round((SLICES_PER_SECOND * 60) / 65);  // slowest: 65 BPM
  const longest = Math.min(n - 1, Math.round(maxLag * 5.5));
  if (longest < maxLag * 4) return 0;

  const similarity = new Float64Array(longest + 2);
  for (let lag = minLag; lag <= longest; lag++) {
    let sum = 0;
    for (let t = 0; t + lag < n; t++) sum += onset[t] * onset[t + lag];
    similarity[lag] = sum / (n - lag);
  }
  const similarAt = (lag) => { // similarity at a lag that may fall between two whole numbers
    const low = Math.floor(lag), fraction = lag - low;
    return similarity[low] * (1 - fraction) + (similarity[low + 1] || 0) * fraction;
  };

  let bestLag = 0, bestScore = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (SLICES_PER_SECOND * 60) / lag;
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 115) / 0.75, 2)); // everyday tempos are more likely
    const score = (similarity[lag] + 0.5 * (similarity[2 * lag] || 0) + 0.25 * (similarity[4 * lag] || 0)) * prior;
    if (score > bestScore) { bestScore = score; bestLag = lag; }
  }
  if (bestLag <= minLag || bestLag >= maxLag) return bestLag;
  const l = similarity[bestLag - 1], c = similarity[bestLag], r = similarity[bestLag + 1];
  const denom = l - 2 * c + r;
  const period = bestLag + (denom !== 0 ? (0.5 * (l - r)) / denom : 0);

  // Double check: a tempo that is out by a simple ratio (like 4/3) can look right.
  // The right one makes a whole bar (4 beats) repeat the most strongly.
  let chosen = period, chosenScore = similarAt(4 * period);
  for (const ratio of [4 / 3, 3 / 4, 2, 0.5]) {
    const candidate = period * ratio;
    if (candidate < minLag || candidate > maxLag || 4 * candidate > longest) continue;
    const score = similarAt(4 * candidate);
    if (score > chosenScore * 1.1) { chosen = candidate; chosenScore = score; }
  }
  return chosen;
}

// Places beats along the song so that they land on onsets and stay about one
// beat apart (dynamic programming: it finds the best chain over the whole song).
function trackBeats(onset, period) {
  const n = onset.length;
  const smooth = new Float32Array(n);
  for (let t = 0; t < n; t++) {
    let sum = 0;
    for (let i = -3; i <= 3; i++) if (t + i >= 0 && t + i < n) sum += onset[t + i] * Math.exp(-0.5 * (i / 1.5) * (i / 1.5));
    smooth[t] = sum;
  }

  const best = new Float64Array(n);
  const from = new Int32Array(n).fill(-1);
  const TIGHTNESS = 100; // how strongly beats are pulled towards equal spacing
  for (let t = 0; t < n; t++) {
    const lo = Math.max(0, Math.round(t - 2 * period));
    const hi = Math.round(t - period / 2);
    let top = 0, topIndex = -1;
    for (let u = lo; u <= hi; u++) {
      const d = Math.log((t - u) / period);
      const value = best[u] - TIGHTNESS * d * d;
      if (value > top) { top = value; topIndex = u; }
    }
    best[t] = smooth[t] + top;
    from[t] = topIndex;
  }

  let end = Math.max(0, n - Math.round(period));
  for (let t = end; t < n; t++) if (best[t] > best[end]) end = t;
  const chain = [];
  for (let t = end; t >= 0; t = from[t]) { chain.push(t); if (from[t] < 0) break; }
  return chain.reverse();
}

// Finds the beats and works out where in a 4-beat bar every moment falls.
function findBeats(flux) {
  const onset = buildOnsetEnvelope(flux);
  const period = estimateBeatPeriod(onset);
  if (!period) return { confident: false };

  const chain = trackBeats(onset, period);
  if (chain.length < 8) return { confident: false };
  const times = chain.map(frameToSeconds);
  const periodSeconds = period / SLICES_PER_SECOND;

  // how regular are the beats, and do they land on real onsets?
  let regular = 0;
  for (let i = 1; i < times.length; i++) if (Math.abs(times[i] - times[i - 1] - periodSeconds) < 0.2 * periodSeconds) regular++;
  const regularity = regular / (times.length - 1);
  let onBeat = 0, overall = 0;
  for (const t of chain) onBeat += onset[t];
  for (let t = 0; t < onset.length; t++) overall += onset[t];
  const strength = (onBeat / chain.length) / (overall / onset.length || 1);
  const confident = regularity >= 0.7 && strength >= 1.3;

  // beat numbers: 0, 1, 2, ... (a missing beat in the chain counts as a gap)
  const numbers = [0];
  for (let i = 1; i < times.length; i++) {
    numbers.push(numbers[i - 1] + Math.max(1, Math.round((times[i] - times[i - 1]) / periodSeconds)));
  }

  // which of the 4 beats in a bar has the strongest low sounds? call it beat 1
  const weight = [0, 0, 0, 0];
  chain.forEach((t, i) => { weight[numbers[i] % 4] += flux.bass[t] + flux.mid[t]; });
  const barStart = weight.indexOf(Math.max(...weight));

  return { confident, times, numbers, barStart, periodSeconds, bpm: 60 / periodSeconds, regularity, strength };
}

// Which beat of the song is this moment? (a number with decimals, 12.5 = halfway between beat 12 and 13)
function beatNumberAt(seconds, beats) {
  const { times, numbers } = beats;
  const last = times.length - 1;
  if (seconds <= times[0]) return numbers[0] - (times[0] - seconds) / (times[1] - times[0]);
  if (seconds >= times[last]) return numbers[last] + (seconds - times[last]) / (times[last] - times[last - 1]);
  let lo = 0, hi = last;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= seconds) lo = mid; else hi = mid; }
  return numbers[lo] + ((seconds - times[lo]) / (times[hi] - times[lo])) * (numbers[hi] - numbers[lo]);
}

// Which bar is this moment in, and which sixteenth note of that bar (0 to 15)?
function barAndSlot(seconds, beats) {
  const sixteenths = Math.round((beatNumberAt(seconds, beats) - beats.barStart) * 4);
  return { bar: Math.floor(sixteenths / 16), slot: ((sixteenths % 16) + 16) % 16 };
}

// Repeat-aware detection. If a slot of the bar has had a hit in most of the
// nearby bars, a hit there is very likely real, so we make it easier to
// accept. If hardly any nearby bar has a hit there, it is probably a one-off,
// so we make it harder. Returns a number for every slice that scales how
// picky pickHits is.
function repeatMultipliers(hits, beats, frames) {
  const barRows = new Map();
  for (const hit of hits) {
    const { bar, slot } = barAndSlot(hit.seconds, beats);
    if (!barRows.has(bar)) barRows.set(bar, new Uint8Array(16));
    barRows.get(bar)[slot] = 1;
  }
  const isActive = (row) => row && row.reduce((a, b) => a + b, 0) >= 3; // a bar with a real pattern in it

  const multiplier = new Float32Array(frames).fill(1);
  for (let t = 0; t < frames; t++) {
    const { bar, slot } = barAndSlot(frameToSeconds(t), beats);
    let seen = 0, total = 0;
    for (let b = bar - 4; b <= bar + 4; b++) {
      if (b === bar) continue; // a hit must not vouch for itself
      const row = barRows.get(b);
      if (!isActive(row)) continue;
      total++;
      seen += row[slot];
    }
    if (total < 3) continue;
    const rate = seen / total;
    if (rate >= 0.7) multiplier[t] = REPEAT_EASIER;
    else if (rate <= 0.15) multiplier[t] = REPEAT_HARDER;
  }
  return multiplier;
}

// ---------- finding big moments and quiet parts ----------

// Loudness over time, in decibels, from the energy of each slice.
function levelDb(cumulative, from, to) {
  const a = Math.max(0, Math.min(cumulative.length - 1, from));
  const b = Math.max(0, Math.min(cumulative.length - 1, to));
  if (b <= a) return -100;
  return 10 * Math.log10((cumulative[b] - cumulative[a]) / (b - a) + 1e-9);
}

// Finds moments where a loudness curve suddenly gets much higher than it was
// just before, and stays there.
function findJumps(series, minJumpDb) {
  const frames = series.length;
  const fps = SLICES_PER_SECOND;
  const cumulative = new Float64Array(frames + 1);
  for (let i = 0; i < frames; i++) cumulative[i + 1] = cumulative[i] + series[i];

  const before = Math.round(2.5 * fps), gap = Math.round(0.15 * fps), after = Math.round(1.0 * fps);
  const jump = new Float32Array(frames).fill(-100);
  for (let t = before; t < frames - after; t++) {
    jump[t] = levelDb(cumulative, t + Math.round(0.1 * fps), t + after) - levelDb(cumulative, t - before, t - gap);
  }

  // it must lead to a really loud part of the song, not just a bit louder than silence
  const levels = [];
  for (let t = 0; t < frames; t += Math.round(fps)) levels.push(levelDb(cumulative, t, t + Math.round(fps)));
  levels.sort((x, y) => x - y);
  const loudReference = levels[Math.floor(levels.length * 0.9)] || 0;

  const found = [];
  const lookAround = Math.round(1.0 * fps);
  const short = Math.round(0.1 * fps);
  for (let t = Math.round(3 * fps); t < frames - Math.round(2 * fps); t++) {
    if (jump[t] < minJumpDb) continue;
    let isPeak = true;
    for (let j = Math.max(0, t - lookAround); j <= Math.min(frames - 1, t + lookAround); j++) if (jump[j] > jump[t]) { isPeak = false; break; }
    if (!isPeak) continue;
    if (levelDb(cumulative, t, t + after) < loudReference - 15) continue;

    // pin down the exact moment: where does it get louder fastest around here?
    let bestT = t, bestRise = -100;
    for (let j = Math.max(short, t - Math.round(0.6 * fps)); j <= Math.min(frames - short - 1, t + Math.round(0.6 * fps)); j++) {
      const rise = levelDb(cumulative, j, j + short) - levelDb(cumulative, j - short, j);
      if (rise > bestRise) { bestRise = rise; bestT = j; }
    }
    found.push({ seconds: frameToSeconds(bestT), jump: jump[t] });
  }
  return found;
}

// Finds the moments where the very low bass comes back with a bang after
// being missing or weak for a moment. A build-up often cuts the bass, and the
// drop is where it slams back in.
function findBassReturns(subEnergy, energy, minJumpDb) {
  const frames = subEnergy.length;
  const fps = SLICES_PER_SECOND;
  const cumulative = new Float64Array(frames + 1);
  const cumulativeAll = new Float64Array(frames + 1);
  for (let i = 0; i < frames; i++) { cumulative[i + 1] = cumulative[i] + subEnergy[i]; cumulativeAll[i + 1] = cumulativeAll[i] + energy[i]; }

  const before = Math.round(1.0 * fps), gap = Math.round(0.1 * fps), after = Math.round(1.0 * fps);
  const jump = new Float32Array(frames).fill(-100);
  for (let t = before; t < frames - after; t++) {
    jump[t] = levelDb(cumulative, t + gap, t + after) - levelDb(cumulative, t - before, t - gap);
  }

  // the bass must come back to its normal loud level, not just to a bit above nothing
  const levels = [];
  for (let t = 0; t < frames; t += Math.round(fps)) levels.push(levelDb(cumulative, t, t + Math.round(fps)));
  levels.sort((x, y) => x - y);
  const loudReference = levels[Math.floor(levels.length * 0.9)] || 0;

  const found = [];
  const lookAround = Math.round(1.0 * fps);
  const short = Math.round(0.1 * fps);
  for (let t = Math.round(1.5 * fps); t < frames - Math.round(1.5 * fps); t++) {
    if (jump[t] < minJumpDb) continue;
    let isPeak = true;
    for (let j = Math.max(0, t - lookAround); j <= Math.min(frames - 1, t + lookAround); j++) if (jump[j] > jump[t]) { isPeak = false; break; }
    if (!isPeak) continue;
    if (levelDb(cumulative, t + gap, t + after) < loudReference - 6) continue;
    // a bass note that just changes pitch is not a drop: the whole song must get louder too
    if (levelDb(cumulativeAll, t + gap, t + after) - levelDb(cumulativeAll, t - before, t - gap) < DROP_ALSO_LOUDER_DB) continue;

    // pin down the exact moment: where does the bass get louder fastest? (the
    // jump is noticed up to a second before the bass actually slams in)
    let bestT = t, bestRise = -100;
    for (let j = Math.max(short, t - Math.round(0.2 * fps)); j <= Math.min(frames - short - 1, t + Math.round(1.1 * fps)); j++) {
      const rise = levelDb(cumulative, j, j + short) - levelDb(cumulative, j - short, j);
      if (rise > bestRise) { bestRise = rise; bestT = j; }
    }
    found.push({ seconds: frameToSeconds(bestT), jump: jump[t], loud: levelDb(cumulativeAll, t + gap, t + after) - levelDb(cumulativeAll, t - before, t - gap) });
  }
  return found;
}

// A "drop" is the music coming in with a bang: the low bass slamming back
// in after being cut (the usual build-up and drop), or a really huge jump in
// volume (music starting after near silence). Each drop says when it happens
// and by how many decibels the whole song got louder.
function findDrops(energy, subEnergy, beats) {
  const candidates = [];
  for (const back of findBassReturns(subEnergy, energy, DROP_BASS_RETURN_DB)) candidates.push({ seconds: back.seconds, loud: back.loud, score: 100 + back.jump });
  for (const jump of findJumps(energy, DROP_HUGE_JUMP_DB)) candidates.push({ seconds: jump.seconds, loud: jump.jump, score: jump.jump });

  const drops = [];
  for (const c of candidates.sort((x, y) => y.score - x.score)) {
    let seconds = c.seconds;
    if (beats && beats.confident) { // line it up with the nearest beat if one is close
      const near = beats.times.reduce((best, bt) => (Math.abs(bt - seconds) < Math.abs(best - seconds) ? bt : best), beats.times[0]);
      if (Math.abs(near - seconds) < 0.2) seconds = near;
    }
    if (drops.every((d) => Math.abs(d.seconds - seconds) >= DROP_MIN_GAP)) drops.push({ seconds, loud: c.loud });
  }
  return drops.sort((x, y) => x.seconds - y.seconds);
}

// Do low sounds or high sounds dominate in the second after a drop? That decides the style of the effect.
function dropStyle(spec, frames, seconds) {
  const from = Math.max(0, Math.round((seconds + 0.1) * SLICES_PER_SECOND));
  const to = Math.min(frames, Math.round((seconds + 1.1) * SLICES_PER_SECOND));
  let low = 1e-9, high = 1e-9;
  for (let t = from; t < to; t++) {
    const row = t * MAX_BIN;
    for (let k = 2; k <= 13; k++) low += spec[row + k] * spec[row + k];
    for (let k = 70; k < MAX_BIN; k++) high += spec[row + k] * spec[row + k];
  }
  const balanceDb = 10 * Math.log10(low / high);
  if (balanceDb >= DROP_STYLE_MARGIN_DB) return 'drain';
  if (balanceDb <= -DROP_STYLE_MARGIN_DB) return 'rise';
  return 'collapse';
}

// How loud is the song around each moment, compared with its loud parts?
// Used to make the lights dimmer in quiet parts and fade-outs.
function buildLoudness(energy) {
  const frames = energy.length;
  const fps = SLICES_PER_SECOND;
  const cumulative = new Float64Array(frames + 1);
  for (let i = 0; i < frames; i++) cumulative[i + 1] = cumulative[i] + energy[i];
  const half = Math.round(0.5 * fps);
  const db = new Float32Array(frames);
  for (let t = 0; t < frames; t++) db[t] = levelDb(cumulative, t - half, t + half);
  const sorted = Float32Array.from(db).sort();
  return { db, reference: sorted[Math.floor(frames * 0.9)] || 0 };
}

// ---------- splitting the sound into zones ----------

// How sensitive human hearing is at a frequency (the "A-weighting" curve), as a power ratio.
// Very low and very high sounds seem quieter than middle ones of the same strength.
function earWeight(hz) {
  const f2 = hz * hz;
  const response = (12194 * 12194 * f2 * f2) / ((f2 + 20.6 * 20.6) * Math.sqrt((f2 + 107.7 * 107.7) * (f2 + 737.9 * 737.9)) * (f2 + 12194 * 12194));
  return response * response;
}

// Cuts the sound into 6 pitch ranges, one per zone, so that each range holds the
// same share of what a listener hears. A bass-heavy song gets more zones on the
// low sounds, a song built around a voice gets more zones around the voice.
function adaptiveRegions(spec, frames) {
  if (!ADAPTIVE_ZONES || frames < 50) return REGIONS;
  const first = 2, last = 465;

  const loudness = new Float64Array(MAX_BIN);
  let total = 0;
  for (let k = first; k <= last; k++) {
    let power = 0;
    for (let t = 0; t < frames; t++) power += spec[t * MAX_BIN + k] * spec[t * MAX_BIN + k];
    // loudness grows with about the 0.3th power of the strength of a sound
    loudness[k] = Math.pow((power / frames) * earWeight((k * ANALYSIS_RATE) / FFT_SIZE), 0.3);
    total += loudness[k];
  }
  if (!(total > 0)) return REGIONS;

  const edges = []; // the last bin of each range except the highest one
  let running = 0;
  for (let k = first; k <= last && edges.length < 5; k++) {
    running += loudness[k];
    if (running >= (total * (edges.length + 1)) / 6) edges.push(k);
  }
  if (edges.length < 5) return REGIONS;
  // blend with the fixed ranges, so the bass keeps its own zone(s) even in a song full of mids
  for (let i = 0; i < 5; i++) edges[i] = Math.round(Math.exp((1 - ADAPTIVE_BLEND) * Math.log(REGIONS[i].bins[1]) + ADAPTIVE_BLEND * Math.log(edges[i])));

  // every range needs a minimum width, to be able to notice notes in it
  const minWidth = [3, 3, 4, 6, 10, 20];
  let from = first;
  const bins = [];
  for (let i = 0; i < 6; i++) {
    let to = i === 5 ? last : edges[i];
    const roomNeeded = minWidth.slice(i + 1).reduce((a, b) => a + b, 0);
    to = Math.max(to, from + minWidth[i] - 1);
    to = Math.min(to, last - roomNeeded);
    bins.push([from, to]);
    from = to + 1;
  }
  bins[5][1] = last;
  return REGIONS.map((region, i) => ({ ...region, bins: bins[i] }));
}

// ---------- the whole analysis ----------

const sumOf = (a, b) => a.map((v, i) => v + b[i]);

// "samples" is the song as mono numbers at ANALYSIS_RATE.
// focus: 'all' = every sound counts, 'drums' = only the drum-like sounds.
async function analyzeRhythm(samples, density = 'balanced', focus = 'all') {
  const factor = DENSITY_FACTOR[density] || 1;
  const { spec, frames, energy, subEnergy } = await computeSpectrogram(samples);
  if (focus === 'drums') await keepPercussive(spec, frames);
  await waitForBrowser();

  const zoneRegions = adaptiveRegions(spec, frames);
  const fluxes = zoneRegions.map((region) => regionFlux(spec, frames, region.bins));
  const beats = findBeats({ bass: sumOf(fluxes[0], fluxes[1]), mid: sumOf(fluxes[2], fluxes[3]), treble: sumOf(fluxes[4], fluxes[5]) });

  const regions = zoneRegions.map((region, i) => {
    let hits = pickHits(fluxes[i], region, factor);
    if (USE_REPEAT_PRIOR && beats.confident) {
      hits = pickHits(fluxes[i], region, factor, repeatMultipliers(hits, beats, frames)); // second look, now that we know the repeating pattern
    }
    return hits;
  });

  const drops = findDrops(energy, subEnergy, beats).map((drop) => ({ ...drop, style: dropStyle(spec, frames, drop.seconds) }));
  return { regions, zoneRegions, beats, drops, loudness: buildLoudness(energy) };
}

// Makes a mono, smaller copy of the song for the analysis (browser only).
async function downmixForAnalysis(buffer) {
  const length = Math.ceil(buffer.duration * ANALYSIS_RATE);
  const offlineCtx = new OfflineAudioContext(1, length, ANALYSIS_RATE);
  const source = offlineCtx.createBufferSource();
  source.buffer = buffer;
  source.connect(offlineCtx.destination);
  source.start(0);
  const rendered = await offlineCtx.startRendering();
  return rendered.getChannelData(0);
}

// ---------- sending everything to the zones ----------

// The zone (0 = top of the bar, 5 = bottom) that a pitch range lights up.
const zoneForRegion = (regionIndex) => (LOW_SOUNDS_AT_BOTTOM ? 5 - regionIndex : regionIndex);

// The drop effect: all zones light up together, then let go one by one.
//   'drain'     low sounds dominate: the top lets go first, the bottom glows longest
//   'rise'      bright sounds dominate: the bottom lets go first, the top glows longest
//   'collapse'  balanced: the outer zones let go first, the middle glows longest
// Returns the light hits, and for each zone the moment it is free again for normal lights.
function makeDropEffect(drop, beats, camera) {
  const zoneCount = camera ? 7 : 6;
  const beat = beats && beats.confident ? beats.periodSeconds : 0.5;
  const sizeFactor = Math.min(1.2, Math.max(0.8, 0.8 + (drop.loud - 6) / 20)); // bigger drops last a bit longer
  const step = Math.min(0.5, Math.max(0.2, 0.66 * beat)) * sizeFactor;         // time between one zone letting go and the next
  const frame = FRAME_SECONDS;

  const rankOf = (zone) => {
    if (zone === 6) return 6; // the red camera light lets go last
    if (drop.style === 'rise') return 5 - zone;
    if (drop.style === 'collapse') return Math.min(zone, 5 - zone) * 2;
    return zone;
  };

  const hits = [];
  const freeAt = [];
  for (let zone = 0; zone < zoneCount; zone++) {
    const letGo = drop.seconds + DROP_FIRST_HOLD + rankOf(zone) * step;
    hits.push({ zone, start: drop.seconds, end: drop.seconds + 3 * frame, brightness: 4095 });                  // the flash
    hits.push({ zone, start: drop.seconds + 3 * frame, end: letGo, brightness: DROP_HOLD_BRIGHTNESS });         // held
    DROP_FADE.forEach((share, i) => {                                                                            // then fading out
      const start = letGo + i * DROP_FADE_FRAMES * frame;
      hits.push({ zone, start, end: start + DROP_FADE_FRAMES * frame, brightness: Math.round(DROP_HOLD_BRIGHTNESS * share) });
    });
    freeAt[zone] = letGo + DROP_FADE.length * DROP_FADE_FRAMES * frame;
  }
  return { hits, freeAt };
}

// Finds the moments where most pitch ranges hit at the same time.
//  - The strongest of them become flashes of the whole bar ("moments").
//  - In all the other crowded moments only the strongest ranges keep a light
//    ("quiet"), so ordinary hits keep their zones apart and the flash of the
//    whole bar stays special.
function findTogetherMoments(events) {
  const clusters = [];
  let current = null;
  for (const event of events) {
    if (current && event.seconds - current.last <= 0.04 && event.seconds - current.first <= 0.08) {
      current.events.push(event); current.last = event.seconds;
    } else {
      current = { first: event.seconds, last: event.seconds, events: [event] };
      clusters.push(current);
    }
  }
  const crowded = clusters
    .map((c) => ({ ...c, ranges: new Set(c.events.map((e) => e.regionIndex)).size, score: c.events.reduce((sum, e) => sum + Math.min(e.strength, 3), 0) }))
    .filter((c) => c.ranges >= TOGETHER_MIN_RANGES);
  if (crowded.length === 0) return { moments: [], used: new Set(), quiet: new Set() };

  const scores = crowded.map((c) => c.score).sort((a, b) => a - b);
  const bar = scores[Math.floor(scores.length * (1 - TOGETHER_KEEP_SHARE))];
  const moments = [];
  const chosen = new Set();
  for (const c of crowded.filter((c) => c.score >= bar).sort((a, b) => b.score - a.score)) {
    if (moments.every((m) => Math.abs(m.seconds - c.first) >= TOGETHER_MIN_GAP)) { moments.push({ seconds: c.first, events: c.events }); chosen.add(c); }
  }

  const used = new Set();
  moments.forEach((m) => m.events.forEach((e) => used.add(e)));

  const quiet = new Set();
  for (const c of crowded) {
    if (chosen.has(c)) continue;
    const ranked = [...c.events].sort((a, b) => b.strength - a.strength);
    ranked.forEach((e, i) => { if (i >= TOGETHER_MAX_KEPT || e.strength < TOGETHER_FOCUS_SHARE * ranked[0].strength) quiet.add(e); });
  }
  return { moments: moments.sort((a, b) => a.seconds - b.seconds), used, quiet };
}

// Turns the analysis into the light hits for every zone (a list of 7 lists).
// lengthScale makes every light stay on longer (above 1) or shorter (below 1).
function buildLightShow(analysis, { sweeps = true, camera = false, lengthScale = 1 } = {}) {
  const lights = [[], [], [], [], [], [], []];
  const { loudness, beats, zoneRegions } = analysis;
  const drops = sweeps ? analysis.drops : [];
  const effects = drops.map((drop) => makeDropEffect(drop, beats, camera));
  const flashSeconds = Math.max(3, Math.round(5 * lengthScale)) * FRAME_SECONDS;  // the flash of the whole bar
  const cameraSeconds = Math.max(2, Math.round(3 * lengthScale)) * FRAME_SECONDS; // the red camera light

  // while a drop effect holds a zone, normal lights leave it alone
  const isHeld = (zone, seconds) => drops.some((drop, i) => seconds >= drop.seconds && seconds < (effects[i].freeAt[zone] === undefined ? -1 : effects[i].freeAt[zone]));
  const add = (zone, start, end, brightness) => { if (zone >= 0 && zone <= 6 && !isHeld(zone, start)) lights[zone].push({ start, end, brightness }); };

  // quiet parts and fade-outs make the lights dimmer
  const quietShare = (seconds) => {
    const frame = Math.min(loudness.db.length - 1, Math.max(0, Math.round(seconds * SLICES_PER_SECOND)));
    return Math.min(1, Math.max(0.4, 1 + (loudness.db[frame] - loudness.reference) / 24));
  };

  const events = [];
  analysis.regions.forEach((hits, regionIndex) => hits.forEach((hit) => events.push({ ...hit, regionIndex })));
  events.sort((a, b) => a.seconds - b.seconds);

  // moments where everything hits together: the whole bar flashes
  const { moments, used, quiet } = findTogetherMoments(events);
  moments.forEach((moment) => {
    const brightness = Math.round(4095 * Math.max(0.7, quietShare(moment.seconds)));
    for (let zone = 0; zone < (camera ? 7 : 6); zone++) add(zone, moment.seconds, moment.seconds + flashSeconds, brightness);
  });

  events.forEach((hit) => {
    if (used.has(hit) || quiet.has(hit)) return; // part of a flash of the whole bar, or too weak in a crowded moment
    const region = zoneRegions[hit.regionIndex];
    const zone = zoneForRegion(hit.regionIndex);
    const lengthSeconds = region.hitFrames * lengthScale * FRAME_SECONDS;

    // strength 1 = just above the bar, 2.2 or more = a clear, strong hit
    const power = Math.min(1, Math.max(0, (hit.strength - 1) / 1.2));
    let share = MIN_BRIGHTNESS_SHARE + (1 - MIN_BRIGHTNESS_SHARE) * power;
    share *= quietShare(hit.seconds);

    // hits on the beat are a little brighter than hits between beats
    if (beats.confident) {
      const beatNumber = beatNumberAt(hit.seconds, beats);
      const secondsFromBeat = Math.abs(beatNumber - Math.round(beatNumber)) * beats.periodSeconds;
      if (secondsFromBeat > 0.045) share *= OFF_BEAT_SHARE;
    }

    const brightness = Math.round(region.brightness * share);
    add(zone, hit.seconds, hit.seconds + lengthSeconds, brightness);

    // a strong hit also lights the zones next to it a little: a soft gradient
    if (hit.strength >= NEIGHBOR_GLOW_MIN_STRENGTH && NEIGHBOR_GLOW > 0) {
      for (const next of [zone - 1, zone + 1]) {
        if (next >= 0 && next <= 5) add(next, hit.seconds, hit.seconds + lengthSeconds, Math.round(brightness * NEIGHBOR_GLOW));
      }
    }

    // the red camera light flashes on the strongest low hits
    if (camera && hit.regionIndex <= 1 && hit.strength >= CAMERA_MIN_STRENGTH) add(6, hit.seconds, hit.seconds + cameraSeconds, 4095);
  });

  effects.forEach((effect) => effect.hits.forEach((h) => lights[h.zone].push({ start: h.start, end: h.end, brightness: h.brightness })));
  return lights;
}

// The most recent analysis of the song. We keep it so the light show can be
// rebuilt with different settings (hit length, drop effects, camera light)
// straight away, without analysing the song again.
let lastAnalysis = null;

// Builds the automatic lights from the last analysis and puts them in the
// editor. Lights you added by hand stay where they are.
function showAutoLights({ sweeps, camera, lengthScale }) {
  if (!lastAnalysis) return;
  const lights = buildLightShow(lastAnalysis, { sweeps, camera, lengthScale });
  lights.forEach((zone) => zone.forEach((hit) => { hit.auto = true; }));
  zoneHits = zoneHits.map((zone, i) => zone.filter((hit) => !hit.auto).concat(lights[i]));
  renderAllHits();
}

async function autoGenerateLightShow(density = 'balanced', sweeps = true, focus = 'all') {
  const samples = await downmixForAnalysis(audioBuffer);
  lastAnalysis = await analyzeRhythm(samples, density, focus);
  showAutoLights({ sweeps, camera: includeCameraZone, lengthScale: hitFrames / 6 });
}