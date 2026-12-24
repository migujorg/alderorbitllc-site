import { optics } from './optics.js';
import { fingerKey } from './hand-render.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => Array.from(document.querySelectorAll(selector));
const video = $('#hero'), player = $('#player'), seek = $('#seek');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const names = ['', 'e', 'B', 'G', 'D', 'A', 'E'];
const tuning = [0,64,59,55,50,45,40];
const chromatic = ['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
const pitch = key => chromatic[key % 12] + (Math.floor(key/12)-1);
const describe = n => (n.string === 1 ? 'High E' : n.string === 6 ? 'Low E' : names[n.string]) +
  ' string · ' + (n.fret ? 'fret '+n.fret : 'open');
const clamp = (v,min,max) => Math.min(max,Math.max(min,v));
const setPressed = (el,on) => el.setAttribute('aria-pressed', on);

function icon(button,label,symbol) {
  button.setAttribute('aria-label',label);
  button.title = label;
  button.querySelector('use').setAttribute('href','#'+symbol);
}

function status(message) {
  $('#status').textContent = message;
  $('#status').hidden = !message;
}

function studio(data, mesh) {
  const {notesWithVideo,notesAudioOnly,sourceStart,duration,fps} = data.heroClip;
  const {draw,resize} = optics(video,data,mesh);
  const staff = $('#staff'), notes = $('#notes'), editor = $('#editor');
  const play = $('#play'), sound = $('#sound'), cursor = $('.cursor');
  const sources = {video:notesWithVideo,audio:notesAudioOnly};
  const history = {video:[],audio:[]};
  const changes = {video:new Map(),audio:new Map()};
  const layers = {mesh:true,joints:true,strings:true};
  fingerKey($('.digits'));
  const times = notesWithVideo.map(n => n.start-sourceStart);
  const lastFrame = data.framesGeometry.length-1;
  let mode = 'video', editing = -1, animation, presented = -1;
  let runningWidth, staffWidth, shownSecond;
  const get = i => changes[mode].get(i) || sources[mode][i];
  const different = i => mode === 'audio' && get(i).string !== notesWithVideo[i].string;
  const buttons = times.map((time,i) => {
    const button = document.createElement('button');
    button.className = 'note';
    button.setAttribute('aria-haspopup','dialog');
    button.append(document.createElement('span'));
    button.onclick = () => inspect(i);
    button.onfocus = () => {
      if (button.matches(':focus-visible') && editing < 0) {
        video.pause();
        cue(i);
      }
    };
    notes.append(button);
    return button;
  });

  function arrange() {
    for (const [i,b] of buttons.entries()) {
      const note = get(i);
      b.style.left = 100*times[i]/duration+'%';
      b.style.top = 100*(note.string-.5)/6+'%';
      b.firstChild.textContent = note.fret;
      const label = pitch(note.pitch)+', '+describe(note)+', '+times[i].toFixed(2)+' seconds. Edit position';
      b.setAttribute('aria-label',label);
      b.title = label;
      b.classList.toggle('different',different(i));
      b.classList.toggle('changed',changes[mode].has(i));
    }
    $('#undo').hidden = !history[mode].length;
    $('#instruction').hidden = !$('#undo').hidden;
  }

  // The opening chord sustains through the first quarter of the clip.
  // Let the playhead cross it before scrolling the staff, so ringing
  // notes stay visible even in a narrow viewport.
  function offsetAt(progress) {
    return (runningWidth - staffWidth)*Math.max(0,(progress-.25)/.75);
  }
  function render() {
    const t = clamp(video.currentTime,0,duration);
    const progress = t/duration;
    const offset = offsetAt(progress);
    notes.style.transform = 'translateX('+(-offset)+'px)';
    cursor.style.left = (progress*runningWidth-offset)+'px';
    seek.value = t;
    seek.style.setProperty('--progress',progress*100+'%');
    if (shownSecond !== Math.floor(t)) {
      shownSecond = Math.floor(t);
      $('#elapsed').textContent = '0:0'+shownSecond;
    }

    const active = [];
    for (const [i,b] of buttons.entries()) {
      const note = get(i);
      const ringing = t+.001 >= times[i] && t < note.end-sourceStart;
      if (ringing) {
        active.push({...note,different:different(i)});
        if (!b.hasAttribute('aria-current')) b.setAttribute('aria-current','true');
      } else b.removeAttribute('aria-current');
    }

    // Keep occlusion and the native close-ups on the presented video frame.
    // Interpolate poses around its temporal center, at most half a frame
    // either way. A stopped frame always uses its exact observation.
    const now = t*fps;
    const stopped = video.paused || video.seeking;
    const index = clamp(!stopped && presented >= 0 && Math.abs(presented-now) < 2
      ? presented : Math.floor(now+.0001), 0, lastFrame);
    const sample = stopped ? index : clamp(now-.5, Math.max(0,index-.5), Math.min(lastFrame,index+.5));
    draw(index,sample,active,layers);
  }

  function refresh() {
    resize();
    staffWidth = staff.clientWidth;
    runningWidth = notes.clientWidth;
    render();
    if (editing >= 0) placeEditor();
  }

  function onFrame(_,meta) {
    presented = Math.round(meta.mediaTime*fps);
    video.requestVideoFrameCallback(onFrame);
  }
  video.requestVideoFrameCallback?.(onFrame);

  function tick() {
    if (video.paused) return;
    render();
    animation = requestAnimationFrame(tick);
  }
  function transport() {
    cancelAnimationFrame(animation);
    icon(play, video.paused ? 'Play' : 'Pause',video.paused ? 'triangle' : 'pause');
    if (video.paused) render();
    else tick();
  }
  function start() {
    status('');
    video.play().catch(error => {
      if (error.name !== 'AbortError') {
        transport();
        if (error.name !== 'NotAllowedError') status('Video unavailable. Reload to try again.');
      }
    });
  }
  function seekTo(t) {
    presented = -1;
    video.currentTime = clamp(t,0,duration);
    render();
  }
  function cue(i) {
    // Onsets within a millisecond of a frame boundary belong to that frame.
    const at = times[i], boundary = Math.round(at*fps)/fps;
    seekTo(Math.abs(at-boundary) < .001 ? boundary : at);
  }

  video.addEventListener('play',transport);
  video.addEventListener('pause',transport);
  video.addEventListener('seeked',refresh);
  video.addEventListener('loadeddata',refresh);
  video.addEventListener('error',() => status('Video unavailable. Reload to try again.'));
  play.onclick = () => {
    closeEditor();
    if (!video.paused) video.pause();
    else {
      if (video.currentTime >= duration-.001) seekTo(0);
      start();
    }
  };
  sound.onclick = () => {
    closeEditor();
    video.muted = !video.muted;
    const label = video.muted ? 'Unmute' : 'Mute';
    icon(sound, label, video.muted ? 'silent' : 'volume');
    sound.querySelector('span').textContent = label;
    sound.classList.toggle('audible',!video.muted);
    if (!video.muted) {
      seekTo(0);
      start();
    }
  };
  seek.oninput = () => {
    closeEditor();
    video.pause();
    seekTo(Number(seek.value));
  };
  seek.onkeydown = e => {
    const direction = {ArrowLeft:-1,ArrowRight:1,ArrowDown:-1,ArrowUp:1}[e.key];
    if (!direction) return;
    e.preventDefault();
    video.pause();
    seekTo((Math.round(video.currentTime*fps) + direction)/fps);
  };
  staff.onclick = event => {
    if (event.target.closest('.note')) return;
    video.pause();
    const x = event.clientX - notes.getBoundingClientRect().left;
    seekTo(duration*x/runningWidth);
  };
  for (const b of $$('[data-rate]')) b.onclick = () => {
    video.playbackRate = Number(b.dataset.rate);
    for (const item of $$('[data-rate]')) setPressed(item,item === b);
  };
  for (const b of $$('[data-layer]')) b.onclick = () => {
    const key = b.dataset.layer;
    layers[key] = !layers[key];
    setPressed(b,layers[key]);
    const raw = !Object.values(layers).some(Boolean);
    player.classList.toggle('raw',raw);
    $('.digits').hidden = !layers.joints;
    $('#main-label').textContent = raw ? 'Original video' : 'Live tracking';
    render();
  };
  for (const b of $$('[data-mode]')) b.onclick = () => {
    closeEditor();
    mode = b.dataset.mode;
    for (const item of $$('[data-mode]')) setPressed(item,item === b);
    arrange();
    render();
  };

  function closeEditor(restore = false) {
    if (editing < 0) return;
    editor.hidden = true;
    if (restore) buttons[editing].focus({preventScroll:true});
    editing = -1;
  }
  function placeEditor() {
    const progress = times[editing]/duration;
    const x = staff.offsetLeft + progress*runningWidth - offsetAt(progress);
    const limit = editor.parentElement.clientWidth-editor.offsetWidth-8;
    editor.style.left = clamp(x-editor.offsetWidth/2,8,limit)+'px';
  }
  function inspect(i) {
    video.pause();
    editing = i;
    cue(i);
    const note = get(i);
    $('#which-note').textContent = pitch(note.pitch)+' · '+describe(note);
    const options = $('#alternates');
    options.replaceChildren();
    for (let string = 1; string <= 6; string++) {
      const fret = note.pitch-tuning[string];
      if (fret < 0 || fret > 19) continue;
      const b = document.createElement('button');
      b.textContent = names[string]+'·'+fret;
      b.setAttribute('aria-label',describe({string,fret}));
      setPressed(b,string === note.string);
      b.disabled = times.some((t,j) => i !== j && Math.abs(times[i]-t) < .082 && get(j).string === string);
      if (b.disabled) b.title = 'Already in use by this chord';
      b.onclick = () => {
        if (string !== note.string) {
          history[mode].push({i,previous:changes[mode].get(i)});
          if (string === sources[mode][i].string) changes[mode].delete(i);
          else changes[mode].set(i,{...note,string,fret});
          arrange();
          render();
          $('#reading').textContent = 'Moved '+pitch(note.pitch)+' to '+describe(get(i));
        }
        closeEditor(true);
      };
      options.append(b);
    }
    editor.hidden = false;
    placeEditor();
    options.querySelector('[aria-pressed=true]').focus({preventScroll:true});
  }
  $('#dismiss').onclick = () => closeEditor(true);
  document.addEventListener('pointerdown',e => {
    if (!editor.contains(e.target)) closeEditor();
  });
  editor.onfocusout = e => {
    if (e.relatedTarget && !editor.contains(e.relatedTarget)) closeEditor();
  };
  $('#undo').onclick = () => {
    const entry = history[mode].pop();
    if (!entry) return;
    const {i,previous} = entry;
    if (previous) changes[mode].set(i,previous);
    else changes[mode].delete(i);
    video.pause();
    arrange();
    cue(i);
    $('#reading').textContent = 'Restored '+describe(get(i));
    if (!history[mode].length) buttons[i].focus({preventScroll:true});
  };

  const fullscreen = $('#fullscreen');
  function expand(on) {
    player.classList.toggle('expanded',on);
    icon(fullscreen,on ? 'Exit full screen' : 'Full screen',on ? 'collapse' : 'expand');
    refresh();
  }
  fullscreen.onclick = async () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (player.classList.contains('expanded')) return expand(false);
    expand(true);
    try { await player.requestFullscreen?.(); } catch { /* Retain the in-page view. */ }
  };
  document.addEventListener('fullscreenchange',() => expand(document.fullscreenElement === player));
  document.addEventListener('keydown',event => {
    if (event.key !== 'Escape') return;
    if (editing >= 0) closeEditor(true);
    else if (!document.fullscreenElement && player.classList.contains('expanded')) expand(false);
  });

  arrange();
  refresh();
  new ResizeObserver(refresh).observe(player);
  document.fonts.ready.then(refresh);
  reduce.addEventListener('change',() => { if (reduce.matches) video.pause(); });
  if (reduce.matches) seekTo(2.08);
  else start();
}

async function load(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(path);
  return response.json();
}
Promise.all([load('data/showcase-data.json'), load('vendor/soma/hand.json')])
  .then(([data,mesh]) => studio(data,mesh))
  .catch(() => {
    status('Tracking data unavailable. Reload to try again.');
    video.controls = true;
  });
