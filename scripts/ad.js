#!/usr/bin/env node
/**
 * Render a direct-response ad: 1080x1920, about 25 seconds.
 *
 *   node scripts/ad.js render temper [--no-gen] [--voice=say]
 *
 * A Short earns attention for a fact. An ad has a different job: say who it is
 * for in the first three seconds, show the product by the eighth, and end on
 * the offer. So this is its own renderer rather than another entry in
 * shorts-scripts.js, whose validator exists to tie every line to a
 * misattribution entry. It borrows the Shorts' voice, footage, caption and
 * loudness code unchanged.
 *
 * RULES THAT CARRY OVER. Generated footage shows no faces and no legible text.
 * Nothing is quoted in narration or captions; the only quotations on screen are
 * the ones on real app screens. The offer line is fixed (OFFER), because "no
 * card" is only true of the days before the trial.
 *
 * VISUALS, per beat:
 *   { gen: '...' }                   a generated clip (fal), as in the Shorts
 *   { art: key, zoom, focus }        a painting from scripts/site-artwork.js
 *   { clip: file, ss, shift }        real app footage, from `ss` seconds in, moved up
 *                                    `shift` pixels so the caption does not cover it
 *   { frame: file, at, zoom, ax, ay } one frame of app footage, slowly enlarged,
 *                                    anchored `ax` across and `ay` down the picture
 */
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const S = require('./shorts');
const { ff, duration, hash, esc, FPS, BG, CREAM, GOLD, FONTS, CHROME } = S;

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'shorts-out', 'ads');
const W = 1080, H = 1920;
const END_CARD = 3.2;
const OFFER = 'Nearly two weeks free. No card to start.';

// Seconds 8 to 22 are the same in every ad, so a test of three ads is a test of
// three hooks. Only the wording of the four product lines varies.
const SCREENS = path.join(ROOT, 'shorts-out', 'ads', 'app-screens');
const screen = (name, zoom, ax, ay) => ({ frame: path.join(SCREENS, name + '.png'), at: 0, zoom, ax, ay });
// The screens are captures of the shipping build with a day's practice in it:
// a reading the app generated, and a journal answer already written.
const body = (intro, morning, question, night, privacy) => [
  { say: intro, visual: screen('home', [1.0, 1.06], 0.5, 0) },
  { say: morning, visual: screen('passage', [1.0, 1.05], 0.5, 0) },
  { say: question, visual: screen('journal', [1.08, 1.16], 0.5, 0.04) },
  { say: night, visual: screen('evening', [1.0, 1.06], 0.5, 0) },
  { say: 'Every line is traced to its source.', visual: screen('citation', [1.4, 1.48], 0.02, 0.25) },
  { say: privacy, visual: screen('journal', [1.16, 1.24], 0.5, 0.04) },
  { say: OFFER, offer: true },
];
const WRITING = 'Close view of a hand holding a pen, writing in an open notebook on a dark desk by warm lamplight ' +
  'before dawn, seen from behind the shoulder, the page out of focus, slow gentle camera drift, cinematic, ' +
  'dark background with gold highlights.';
const MUSIC = 'Dark, warm cinematic underscore for a 25-second film. A low cello drone and soft felt piano, ' +
  'a slow steady pulse that gathers slightly and resolves at the end. Restrained and confident. ' +
  'No drums, no vocals, no melody that competes with speech. ' +
  'Begins immediately at full presence from the very first second: no fade-in, no intro.';

const ADS = {
  temper: {
    hook: 'Read the Meditations. Still lose your temper by 9 a.m.',
    segments: [
      { say: 'Most people who read the Meditations still lose their temper by 9 a.m.',
        visual: { gen: 'A worn, cloth-bound old book lying closed on a dark wooden table beside a cold cup of coffee, ' +
          'grey early-morning window light, shallow depth of field, slow push in, cinematic, moody, muted warm tones. ' +
          'The cover is plain and blank.' } },
      { say: "The book isn't the problem.", visual: { art: 'philosopher-in-meditation', zoom: 'in', focus: 0.35 } },
      { say: "The Stoics didn't just read. They practiced, every day.", visual: { gen: WRITING } },
      ...body('The Marcus app gives you that practice.', 'One passage each morning.', 'One question to answer.',
        'A review each night, the way Seneca did it.', 'Your journal never leaves your phone.'),
    ],
    music: MUSIC,
  },
  notes: {
    hook: 'Marcus Aurelius never collected quotes.',
    segments: [
      { say: 'Marcus Aurelius never collected Stoic quotes.',
        visual: { gen: 'Close view of a hand holding a smartphone in a dark room, the thumb flicking upward through an ' +
          'out-of-focus glowing feed of small picture cards, the screen a soft blur of light, cool blue glow on the ' +
          'fingers, shallow depth of field, cinematic.' } },
      { say: 'He wrote notes to himself, and he practiced.', visual: { gen: WRITING } },
      { say: 'Every day, for years.', visual: { art: 'marcus-bread', zoom: 'in', focus: 0.3 } },
      ...body('The Marcus app is that practice on your phone.', 'A passage in the morning.', 'One question to answer.',
        'A review at night.', 'Your journal stays on your phone.'),
    ],
    music: MUSIC,
  },
  practice: {
    hook: "Stoic quotes don't change you.",
    segments: [
      { say: "Stoic quotes don't change you. A practice does.",
        visual: { gen: 'Dozens of small blank cream paper cards drifting and tumbling slowly downward through darkness, ' +
          'lit from one side by warm gold light, slow motion, shallow depth of field, black background, cinematic.' } },
      { say: 'You can save a hundred of them and have the same Tuesday.',
        visual: { gen: 'A smartphone lying face down on a wooden nightstand beside an unmade bed in a dim bedroom, ' +
          'grey dawn light through curtains, nothing moving but dust in the light, slow push in, cinematic, muted tones.' } },
      { say: 'The Stoics worked at it daily.', visual: { art: 'philosopher-in-meditation', zoom: 'in', focus: 0.35 } },
      ...body('The Marcus app sets it out for you.', 'Prepare in the morning.', 'Answer one question.',
        'Examine the day at night.', 'Your journal never leaves your phone.'),
    ],
    music: MUSIC,
  },
};

const FONT_CSS = `
@font-face{font-family:Cinzel;font-weight:600;src:url(file://${FONTS}/cinzel/600SemiBold/Cinzel_600SemiBold.ttf)}
@font-face{font-family:Cinzel;font-weight:400;src:url(file://${FONTS}/cinzel/400Regular/Cinzel_400Regular.ttf)}
@font-face{font-family:Inter;font-weight:400;src:url(file://${FONTS}/inter/400Regular/Inter_400Regular.ttf)}
@font-face{font-family:Inter;font-weight:500;src:url(file://${FONTS}/inter/500Medium/Inter_500Medium.ttf)}
@font-face{font-family:Inter;font-weight:600;src:url(file://${FONTS}/inter/600SemiBold/Inter_600SemiBold.ttf)}
html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;background:transparent}
*{box-sizing:border-box}
.abs{position:absolute;left:0;right:0}
.shadow{text-shadow:0 2px 14px rgba(0,0,0,.9),0 0 2px rgba(0,0,0,.7)}`;

function png(body, file) {
  const html = file.replace(/\.png$/, '.html');
  fs.writeFileSync(html, `<!doctype html><html><head><meta charset="utf-8"><style>${FONT_CSS}</style></head><body>${body}</body></html>`);
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars',
    '--default-background-color=00000000', `--window-size=${W},${H}`,
    `--screenshot=${file}`, 'file://' + html], { stdio: 'ignore' });
  if (!fs.existsSync(file)) throw new Error('Chrome did not render ' + file);
}

// Lower third, clear of the buttons Reels and Stories draw over the bottom.
const CAPTION_BOX = 'top:1150px;height:330px;display:flex;align-items:center;justify-content:center;padding:0 100px;text-align:center';

async function render(id, opts) {
  const ad = ADS[id];
  if (!ad) throw new Error('no ad "' + id + '"');
  const eleven = opts.voice !== 'say' && process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_VOICE_ID;
  const voice = eleven ? 'elevenlabs' : 'say';
  const canGen = !opts.noGen && !!process.env.FAL_KEY;
  const work = path.join(OUT, '.work', id);
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  const silence = secs => {
    const f = path.join(work, `sil${hash([secs, Math.random()])}.wav`);
    ff(['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', secs.toFixed(3), f]);
    return f;
  };

  // 1. Voice.
  const parts = [], timeline = [];
  let t = 0;
  for (const [i, seg] of ad.segments.entries()) {
    const { wav, words } = await S.voiceSegment(ad.segments, i, voice);
    const d = duration(wav);
    const faded = path.join(work, `voice${i}.wav`);
    ff(['-i', wav, '-af', `afade=t=in:d=0.015,afade=t=out:st=${Math.max(0, d - 0.04).toFixed(3)}:d=0.04`, faded]);
    parts.push(faded);
    timeline.push({ seg, start: t, end: t + d, words });
    t += d;
    // The offer gets a beat of air before it; everything else moves.
    const next = ad.segments[i + 1];
    const gap = next && next.offer ? 0.4 : 0.16;
    parts.push(silence(gap));
    t += gap;
  }
  const offerAt = timeline.find(x => x.seg.offer).start;
  const voEnd = t, total = Math.max(voEnd + 1.2, offerAt + END_CARD);
  const list = path.join(work, 'parts.txt');
  fs.writeFileSync(list, parts.map(p => `file '${p}'`).join('\n'));
  const vo = path.join(work, 'vo.wav');
  ff(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', vo]);

  // 2. Pictures, cut as each sentence starts. The offer has no picture of its
  //    own: the end card covers it.
  const frame = x => Math.round(x * FPS);
  const shots = timeline.filter(x => !x.seg.offer);
  const cuts = shots.map((x, i) => (i === 0 ? 0 : frame(x.start)));
  cuts.push(frame(offerAt));
  const visParts = [];
  let generated = 0;
  for (const [i, { seg }] of shots.entries()) {
    const n = Math.max(1, cuts[i + 1] - cuts[i]);
    const v = seg.visual;
    const f = path.join(work, `vis${i}.mp4`);
    const enc = ['-frames:v', String(n), '-r', String(FPS), '-an', '-c:v', 'libx264', '-crf', '16',
      '-preset', 'medium', '-pix_fmt', 'yuv420p', f];
    const still = (src, z0, z1, ax, ay) => ff(['-loop', '1', '-framerate', String(FPS), '-i', src, '-vf',
      `scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase,crop=${W * 2}:${H * 2}:(iw-${W * 2})*${ax}:(ih-${H * 2})*${ay},` +
      `zoompan=z='${z0}+(${z1 - z0})*on/${n}':x='(iw-iw/zoom)*${ax}':y='(ih-ih/zoom)*${ay}':d=1:s=${W}x${H}:fps=${FPS}`,
      ...enc]);
    if (v.gen && (canGen || fs.existsSync(S.clipPath(v.gen, v.negative, n / FPS)))) {
      const clip = await S.generateClip(v.gen, n / FPS, v.negative);
      generated++;
      const k = Math.min(Math.max((n / FPS) / duration(clip), 1), 1.5);
      const slow = k > 1.02 ? `setpts=${k.toFixed(4)}*PTS,minterpolate=fps=${FPS}:mi_mode=mci:mc_mode=aobmc:vsbmc=1` : `fps=${FPS}`;
      ff(['-i', clip, '-vf',
        `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},${slow},tpad=stop_mode=clone:stop_duration=10`, ...enc]);
    } else if (v.gen) {
      still(S.artFile('philosopher-in-meditation'), 1.0, 1.08, 0.5, 0.3);
    } else if (v.art) {
      still(S.artFile(v.art), v.zoom === 'out' ? 1.08 : 1.0, v.zoom === 'out' ? 1.0 : 1.08, 0.5, v.focus ?? 0.3);
    } else if (v.clip) {
      ff(['-ss', String(v.ss), '-i', v.clip, '-vf',
        `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}` +
        (v.shift ? `,crop=${W}:${H - v.shift}:0:${v.shift},pad=${W}:${H}:0:0:color=0x0c0b0f` : '') +
        (v.slow ? `,setpts=${v.slow}*PTS` : '') +
        `,fps=${FPS},tpad=stop_mode=clone:stop_duration=10`, ...enc]);
    } else if (v.frame) {
      const shot = path.join(work, `frame${i}.png`);
      ff(['-ss', String(v.at), '-i', v.frame, '-frames:v', '1',
        ...(v.shift ? ['-vf', `crop=${W}:${H - v.shift}:0:${v.shift},pad=${W}:${H}:0:0:color=0x0c0b0f`] : []), shot]);
      still(shot, v.zoom[0], v.zoom[1], v.ax ?? 0.5, v.ay ?? 0.3);
    }
    visParts.push(f);
  }
  const visList = path.join(work, 'vis.txt');
  fs.writeFileSync(visList, visParts.map(p => `file '${p}'`).join('\n'));
  const vis = path.join(work, 'vis.mp4');
  ff(['-f', 'concat', '-safe', '0', '-i', visList, '-c', 'copy', vis]);

  // 3. Text: a gradient under the captions, the hook held over the opening
  //    shots, a caption state per spoken word, and the end card.
  const states = [];
  let pn = 0;
  const shot = body => { const f = path.join(work, `T${pn++}.png`); png(body, f); return f; };
  const GRAD = `<div class="abs" style="bottom:0;height:1040px;background:linear-gradient(to top,rgba(12,11,15,.97) 0,rgba(12,11,15,.9) 560px,rgba(12,11,15,0) 1040px)"></div>`;
  const firstBody = timeline.findIndex(x => x.seg.visual && (x.seg.visual.clip || x.seg.visual.frame));
  const hookUntil = timeline[firstBody].start;
  const HOOK = `<div class="abs" style="top:0;height:760px;background:linear-gradient(to bottom,rgba(12,11,15,.95) 0,rgba(12,11,15,.75) 380px,rgba(12,11,15,0) 760px)"></div>
    <div class="abs shadow" style="top:150px;height:330px;display:flex;align-items:center;justify-content:center;padding:0 80px;text-align:center;font:600 64px/1.2 Cinzel;color:${CREAM}">${esc(ad.hook)}</div>`;
  for (const [i, { seg, start, end, words }] of timeline.entries()) {
    if (seg.offer) continue;
    const until = timeline[i + 1].start;
    const cards = S.chunk(seg.say).map(c => c.split(/ +/));
    if (cards.flat().length !== words.length) throw new Error(`caption tokens and voice words disagree in "${seg.say}"`);
    let w = 0;
    for (const [ci, card] of cards.entries()) {
      for (let k = 0; k < card.length; k++, w++) {
        const from = ci === 0 && k === 0 ? start : start + words[w].start;
        const to = w + 1 < words.length ? start + words[w + 1].start : Math.min(until, end + 0.3);
        const html = card.map((tok, j) => (j === k ? `<span style="color:${GOLD}">${esc(tok)}</span>` : esc(tok))).join(' ');
        states.push({ from, to, f: shot(`${GRAD}${start < hookUntil ? HOOK : ''}
          <div class="abs shadow" style="${CAPTION_BOX};font:600 66px/1.2 Inter;color:${CREAM}"><div>${html}</div></div>`) });
      }
    }
  }
  // The end card. The wordmark carries the registration mark: this is
  // advertising, which is where the notice has to appear.
  states.push({ from: offerAt, to: total, f: shot(`<div style="width:${W}px;height:${H}px;background:${BG};display:flex;flex-direction:column;align-items:center;justify-content:center;padding:0 90px;text-align:center">
      <img src="file://${path.join(ROOT, 'public', 'skull-gold.png')}" style="width:170px;height:auto;object-fit:contain">
      <div style="margin-top:44px;font:400 96px Cinzel;color:${CREAM};letter-spacing:.06em">MARCUS<sup style="font:400 30px Inter;vertical-align:top;position:relative;top:18px;margin-left:6px">&reg;</sup></div>
      <div style="margin-top:14px;font:500 26px Inter;color:${GOLD};letter-spacing:.32em">A DAILY STOIC PRACTICE</div>
      <div style="margin-top:90px;font:600 60px/1.25 Inter;color:${CREAM}">Nearly two weeks free.<br>No card to start.</div>
      <div style="margin-top:70px;padding:26px 54px;border-radius:999px;background:${GOLD};font:600 40px Inter;color:#14120f">Download on the App Store</div></div>`) });

  const blank = shot('');
  const seq = [];
  let at = 0;
  for (const s of states.sort((a, b) => a.from - b.from)) {
    const f0 = frame(s.from), f1 = frame(s.to);
    if (f0 > at) { seq.push({ f: blank, n: f0 - at }); at = f0; }
    if (f1 > at) { seq.push({ f: s.f, n: f1 - at }); at = f1; }
  }
  const framesDir = path.join(work, 'frames');
  fs.mkdirSync(framesDir, { recursive: true });
  let fi = 0;
  for (const s of seq) for (let k = 0; k < s.n; k++) fs.symlinkSync(s.f, path.join(framesDir, `f${String(fi++).padStart(6, '0')}.png`));
  const text = path.join(work, 'text.mov');
  ff(['-framerate', String(FPS), '-i', path.join(framesDir, 'f%06d.png'), '-c:v', 'png', '-pix_fmt', 'rgba', text]);

  // 4. Sound, as in the Shorts: mix, measure, apply one gain.
  const audioIn = ['-i', vo];
  const mix = ['[0:a]apad[v]'];
  const labels = ['[v]'];
  if (eleven) {
    const music = await S.elevenAudio('music', { prompt: ad.music, music_length_ms: Math.ceil(total + 12) * 1000 }, '.music-cache');
    audioIn.push('-i', music);
    const off = S.musicStart(music, total);
    mix.push(`[1:a]aresample=44100,atrim=start=${off.toFixed(2)},asetpts=PTS-STARTPTS,volume=0.22,afade=t=in:d=0.3,afade=t=out:st=${(total - 1.6).toFixed(2)}:d=1.6[m]`);
    labels.push('[m]');
  }
  mix.push(`${labels.join('')}amix=inputs=${labels.length}:normalize=0:duration=longest[aout]`);
  const premix = path.join(work, 'premix.wav');
  ff([...audioIn, '-filter_complex', mix.join(';'), '-map', '[aout]', '-t', total.toFixed(3), '-ar', '44100', '-c:a', 'pcm_s16le', premix]);
  const meas = spawnSync('ffmpeg', ['-v', 'info', '-i', premix, '-af', 'loudnorm=I=-14:TP=-1.5:LRA=20:print_format=json', '-f', 'null', '-'], { maxBuffer: 1 << 26 });
  const blocks = String(meas.stderr).match(/\{[^{}]*\}/g) || [];
  const gain = -14 - Number(JSON.parse(blocks[blocks.length - 1]).input_i);

  fs.mkdirSync(OUT, { recursive: true });
  const mp4 = path.join(OUT, `ad-${id}.mp4`);
  ff(['-i', vis, '-i', text, '-i', premix, '-filter_complex', [
    `[0:v]tpad=stop_mode=clone:stop_duration=${END_CARD + 2}[bg]`,
    '[bg][1:v]overlay=0:0:eof_action=repeat[b]', '[b]format=yuv420p[vout]',
    `[2:a]volume=${gain.toFixed(2)}dB,alimiter=limit=0.84:attack=5:release=50:level=false,aresample=44100[aout]`].join(';'),
    '-map', '[vout]', '-map', '[aout]', '-t', total.toFixed(3), '-r', String(FPS),
    '-c:v', 'libx264', '-profile:v', 'high', '-crf', '18', '-preset', 'medium',
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', mp4]);
  fs.writeFileSync(path.join(OUT, `ad-${id}.timeline.json`), JSON.stringify(timeline.map(x => ({
    text: x.seg.say, start: x.start, end: x.end })), null, 1));
  return { mp4, total, voice, generated };
}

async function main() {
  const [cmd, id, ...flags] = process.argv.slice(2);
  if (cmd !== 'render' || !id) { console.log('usage: node scripts/ad.js render <id> [--no-gen] [--voice=say]\n  ads: ' + Object.keys(ADS).join(', ')); return; }
  const r = await render(id, { noGen: flags.includes('--no-gen'), voice: flags.includes('--voice=say') ? 'say' : undefined });
  console.log(`✓ ${id}  ${r.total.toFixed(1)}s  voice=${r.voice}  ${r.generated} generated clip(s)  → ${path.relative(ROOT, r.mp4)}`);
}

module.exports = { ADS, OFFER };
if (require.main === module) main().catch(e => { console.error('✗ ' + e.message); process.exit(1); });
