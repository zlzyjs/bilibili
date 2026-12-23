(() => {
  const banner = document.querySelector('.banner');
  if (!banner || document.body.classList.contains('inner-page')) return;

  const layer = document.createElement('div');
  layer.className = 'banner-leaves';
  layer.setAttribute('aria-hidden', 'true');
  const random = (min, max) => min + Math.random() * (max - min);
  const count = 96;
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
  banner.prepend(layer);
  const resize = new ResizeObserver(() => layer.style.setProperty('--snow-travel', `${banner.clientHeight + 56}px`));
  resize.observe(banner);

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
