(() => {
  const banner = document.querySelector('.banner');
  if (!banner || document.body.classList.contains('inner-page')) return;

  const layer = document.createElement('div');
  layer.className = 'banner-leaves';
  layer.setAttribute('aria-hidden', 'true');
  const random = (min, max) => min + Math.random() * (max - min);
  const count = 48;
  for (let i = 0; i < count; i++) {
    const flake = document.createElement('span');
    flake.className = 'banner-snowflake';
    // Near flakes are larger, brighter and faster.
    const depth = Math.random() ** 2;
    const duration = random(7, 10) - 4 * depth;
    const drift = random(-48, 18);
    flake.style.left = `${(i + Math.random()) / count * 100}%`;
    flake.style.width = `${1.5 + depth * 4}px`;
    flake.style.opacity = .45 + depth * .5;
    flake.style.setProperty('--snow-drift', `${drift}px`);
    flake.style.setProperty('--snow-sway', `${random(5, 15) * (i % 2 ? 1 : -1)}px`);
    flake.style.animationDuration = `${duration}s`;
    flake.style.animationDelay = `${-Math.random() * duration}s`;
    layer.append(flake);
  }
  // Paint the drifts only on resize. CSS grows them independently from the bottom.
  const banks = [0, 1].map(() => {
    const canvas = document.createElement('canvas');
    canvas.className = 'banner-snowbank';
    layer.append(canvas);
    return canvas;
  });
  let snowTile;
  function drawBank(canvas, front) {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const scale = Math.min(window.devicePixelRatio, 2);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(scale, scale);
    const slope = ctx.createLinearGradient(0, 0, 0, height);
    slope.addColorStop(0, '#fff');
    slope.addColorStop(.4, front ? '#f8fcff' : '#e2efff');
    slope.addColorStop(1, front ? '#e2effc' : '#b9d5f4');
    ctx.beginPath();
    ctx.moveTo(0, height);
    for (let x = 0; x <= width; x++) {
      const u = front ? x * 1.25 + 140 : x;
      const ridge = .22 + .11 * Math.sin(u / 51) + .065 * Math.sin(u / 19) + .025 * Math.sin(u / 8);
      ctx.lineTo(x, height * ridge);
    }
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fillStyle = slope;
    ctx.fill();
    ctx.clip();
    if (!snowTile) {
      snowTile = document.createElement('canvas');
      snowTile.width = snowTile.height = 32;
      const tile = snowTile.getContext('2d');
      if (tile) {
        tile.fillStyle = 'rgba(255,255,255,.65)';
        for (let i = 0; i < 32 * 32 * .24; i++) tile.fillRect(Math.random() * 32, Math.random() * 32, 1, 1);
      }
    }
    const snow = snowTile ? ctx.createPattern(snowTile, 'repeat') : null;
    if (snow) {
      ctx.fillStyle = snow;
      ctx.fillRect(0, 0, width, height);
    }
  }
  banner.prepend(layer);
  const resize = new ResizeObserver(() => {
    layer.style.setProperty('--snow-travel', `${banner.clientHeight + 56}px`);
    banks.forEach(drawBank);
  });
  resize.observe(layer);

  let visible = true;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const updatePlayback = () => layer.classList.toggle('is-paused', document.hidden || !visible || motion.matches);
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    updatePlayback();
  });
  observer.observe(banner);
  document.addEventListener('visibilitychange', updatePlayback);
  motion.addEventListener('change', updatePlayback);
  updatePlayback();
})();
