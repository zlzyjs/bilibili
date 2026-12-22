function setupWatchPreferences(player, { read, save, onDanmakuChange }) {
  const dmDefaults = { scroll:true, fixed:true, color:true, scale:false, subtitleSafe:false, smart:true, area:100, opacity:80, size:100, speed:3, density:'normal', keywords:[], syncRate:false, font:'heiti', bold:false, outline:'heavy' };
  const dm = { ...dmDefaults, ...read('bili-danmaku-settings', {}) };
  const playback = { next:true, ratio:'auto', hideBars:false, lights:false, nativePip:true, ...read('bili-more-playback', {}) };
  function applyDm(change) {
    for (const key of ['scroll','fixed','color']) el('dm-filter-' + key).setAttribute('aria-pressed', String(dm[key]));
    for (const [key,id] of [['scale','dm-scale'],['subtitleSafe','dm-subtitle-safe'],['smart','dm-smart']]) el(id).checked = dm[key];
    for (const key of ['area','opacity','size','speed']) { el('dm-' + key).value = dm[key]; el('dm-' + key + '-value').textContent = key === 'speed' ? ['很慢','较慢','适中','较快','很快'][dm.speed - 1] : dm[key] + '%'; }
    for (const value of ['normal','more','overlap']) el('dm-density-' + value).setAttribute('aria-pressed', String(dm.density === value));
    el('danmaku-overlay').dataset.font = dm.font; el('danmaku-overlay').dataset.bold = String(dm.bold); el('danmaku-overlay').dataset.outline = dm.outline;
    const bottom = dm.subtitleSafe ? 15 : 2;
    // Limit lane depth from each edge without moving the bottom anchor.
    const overlay = el('danmaku-overlay');
    const depth = Math.min(dm.area * .85, dm.smart ? 81 : 91, 99 - bottom);
    overlay.dataset.trackRatio = String(depth / (99 - bottom));
    overlay.setAttribute('style', 'top:1%;bottom:' + bottom + '%;opacity:' + dm.opacity/100);
    if (change) onDanmakuChange(change);
    save('bili-danmaku-settings', dm);
  }
  for (const key of ['scroll','fixed','color']) el('dm-filter-' + key).onclick = () => { dm[key] = !dm[key]; applyDm(key); };
  for (const [key,id] of [['scale','dm-scale'],['subtitleSafe','dm-subtitle-safe'],['smart','dm-smart']]) el(id).onchange = e => { dm[key] = e.target.checked; applyDm(key); };
  for (const key of ['area','opacity','size','speed']) el('dm-' + key).oninput = e => { dm[key] = Number(e.target.value); applyDm(key); };
  for (const value of ['normal','more','overlap']) el('dm-density-' + value).onclick = () => { dm.density = value; applyDm('density'); };
  applyDm();
  function applyPlayback() {
    el('mode-next').setAttribute('aria-pressed', String(playback.next)); el('mode-pause').setAttribute('aria-pressed', String(!playback.next)); el('autoplay-next').checked = playback.next;
    for (const ratio of ['auto','4','16']) el('ratio-' + ratio).setAttribute('aria-pressed', String(playback.ratio === ratio));
    for (const [key,id] of [['hideBars','hide-bars'],['lights','lights-off'],['nativePip','native-pip']]) el(id).checked = playback[key];
    player.dataset.ratio = playback.ratio; player.dataset.hideBars = String(playback.hideBars);
    document.body.classList.toggle('watch-lights-off', playback.lights);
    save('bili-more-playback', playback);
  }
  for (const mode of ['next','pause']) el('mode-' + mode).onclick = () => { playback.next = mode === 'next'; applyPlayback(); };
  el('autoplay-next').onchange = e => { playback.next = e.target.checked; applyPlayback(); };
  for (const ratio of ['auto','4','16']) el('ratio-' + ratio).onclick = () => { playback.ratio = ratio; applyPlayback(); };
  for (const [key,id] of [['hideBars','hide-bars'],['lights','lights-off'],['nativePip','native-pip']]) el(id).onchange = e => { playback[key] = e.target.checked; applyPlayback(); };
  applyPlayback();
  return {
    allows: (mode, color) => (mode === 'scroll' ? dm.scroll : dm.fixed)
      && (dm.color || !color || color.toUpperCase() === '#FFFFFF'),
    decorate: (line, size) => {
      const fontSize = dm.size * (size === 'small' ? .8 : 1);
      line.style.fontSize = (dm.scale ? fontSize * .022 : fontSize * .22) + (dm.scale ? 'cqw' : 'px');
    },
    travelSeconds: () => (14 - dm.speed * 2) * 0.8 / (dm.syncRate ? player.playbackRate || 1 : 1),
    limit: () => dm.density === 'normal' ? 3 : dm.density === 'more' ? 6 : 12,
    nativePip: () => playback.nativePip,
  };
}
