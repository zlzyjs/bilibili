function startViewerPresence(videoId) {
  const label = document.getElementById('online-viewers');
  const player = document.getElementById('player');
  // randomUUID is unavailable over plain HTTP on a LAN.
  const sessionId = crypto.randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, key => {
    const bits = crypto.getRandomValues(new Uint8Array(1))[0];
    return (key === 'x' ? bits & 15 : (bits & 3) | 8).toString(16);
  });
  const url = '/api/videos/' + encodeURIComponent(videoId) + '/viewers';
  let timer, pending = false, stopped = false, disposed = false;
  const payload = active => JSON.stringify({ sessionId, active });
  const watchingNow = () => !document.hidden || (!player.paused && !player.ended);
  async function heartbeat() {
    if (pending || stopped || !watchingNow()) return;
    pending = true;
    try {
      const response = await fetch(url, { method:'POST', headers:{'Content-Type':'application/json'}, body:payload(true), cache:'no-store' });
      if (!response.ok) throw new Error('presence unavailable');
      const data = await response.json();
      if (!Number.isInteger(data.count) || data.count < 0) throw new Error('invalid viewer count');
      if (disposed || stopped || !watchingNow()) return;
      label.textContent = data.count + '人正在看'; label.removeAttribute('title');
    } catch { if (disposed || stopped) return; label.textContent = '—人正在看'; label.title = '在线观看人数暂时不可用'; }
    finally { pending = false; }
  }
  function leave() {
    const body = payload(false);
    if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], {type:'application/json'}))) return;
    fetch(url, {method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true}).catch(()=>{});
  }
  function start() { stopped = false; clearInterval(timer); heartbeat(); timer = setInterval(heartbeat, 5_000); }
  const visibility = () => {
    if (stopped) return;
    if (watchingNow()) heartbeat();
    else leave();
  };
  const playback = () => { if (document.hidden) visibility(); };
  const pagehide = () => { stopped = true; clearInterval(timer); leave(); };
  const pageshow = event => { if (event.persisted) start(); };
  document.addEventListener('visibilitychange', visibility);
  player.addEventListener('play', playback);
  player.addEventListener('pause', playback);
  window.addEventListener('pagehide', pagehide);
  window.addEventListener('pageshow', pageshow);
  label.textContent = '—人正在看';
  start();
  return () => {
    disposed = stopped = true;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', visibility);
    player.removeEventListener('play', playback);
    player.removeEventListener('pause', playback);
    window.removeEventListener('pagehide', pagehide);
    window.removeEventListener('pageshow', pageshow);
    leave();
  };
}
