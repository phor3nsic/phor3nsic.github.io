(() => {
  const root = document.querySelector('[data-references]');
  if (!root) return;

  const cards = [...root.querySelectorAll('[data-reference-id]')];
  const search = root.querySelector('[data-reference-search]');
  const categoryButtons = [...root.querySelectorAll('button[data-category]')];
  const countryFilters = root.querySelector('[data-country-filters]');
  const clearButtons = [...root.querySelectorAll('[data-reference-clear]')];
  const categories = { cve: 'CVE record', recognition: 'Recognition', mention: 'Mention', research: 'Research' };
  let category = 'all';
  let country = 'all';
  let entries = [];
  let locations = [];
  let globe = null;
  const normalize = (value) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const matches = (card, includeCountry = true) => (
    (category === 'all' || card.dataset.category === category) &&
    (!includeCountry || country === 'all' || (card.dataset.country || 'unmapped') === country) &&
    normalize(card.textContent).includes(normalize(search.value.trim()))
  );
  const visibleEntries = () => entries.filter((entry) => cards.some((card) => card.dataset.referenceId === entry.id && !card.hidden));

  function updateSignal() {
    const location = locations.find((item) => item.country_code === country);
    const visible = visibleEntries();
    const first = visible[0];
    root.querySelector('[data-signal-code]').textContent = country === 'all' ? 'WORLD' : country === 'unmapped' ? 'UNMAPPED' : country;
    root.querySelector('[data-signal-title]').textContent = location ? location.country : country === 'unmapped' ? 'Beyond the map.' : 'Small discoveries. Long echoes.';
    root.querySelector('[data-signal-description]').textContent = location
      ? `${visible.length} public ${visible.length === 1 ? 'record' : 'records'} · ${location.label}. Select a source below to follow the trail.`
      : country === 'unmapped' ? 'Public references with no confirmed source location. Explore their original links in the archive.'
      : 'Follow the signals around the globe. Every point connects to a public record of the work.';
    root.querySelector('[data-signal-record]').hidden = !first;
    if (first) {
      root.querySelector('[data-signal-category]').textContent = `${categories[first.category]} / ${first.publisher}`;
      root.querySelector('[data-signal-record-title]').textContent = first.title;
      root.querySelector('[data-signal-link]').href = first.url;
    }
  }

  function filter() {
    let count = 0;
    cards.forEach((card) => { card.hidden = !matches(card); if (!card.hidden) count += 1; });
    root.querySelector('[data-reference-count]').textContent = `${count} of ${cards.length} ${cards.length === 1 ? 'record' : 'records'}${country !== 'all' ? ` / ${locations.find((item) => item.country_code === country)?.country || 'Unmapped'}` : ''}`;
    root.querySelector('[data-reference-empty]').hidden = count !== 0 || cards.length === 0;
    clearButtons.forEach((button) => { button.hidden = category === 'all' && country === 'all' && !search.value; });
    categoryButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.category === category)));
    countryFilters.querySelectorAll('button').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.country === country)));
    updateSignal();
    globe?.render();
  }

  function selectCountry(code) {
    country = code;
    filter();
    const location = locations.find((item) => item.country_code === code);
    if (location) globe?.focus(location);
  }

  categoryButtons.forEach((button) => button.addEventListener('click', () => { category = button.dataset.category; filter(); }));
  search.addEventListener('input', filter);
  clearButtons.forEach((button) => button.addEventListener('click', () => {
    country = 'all'; category = 'all'; search.value = ''; filter();
  }));
  root.querySelectorAll('.reference-controls, .reference-results-line').forEach((element) => { element.hidden = false; });
  filter();

  const getJSON = async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Atlas data returned ${response.status}`);
    return response.json();
  };

  function createGlobe(points) {
    const canvas = root.querySelector('[data-globe]');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas is unavailable');
    const viewport = root.querySelector('[data-globe-viewport]');
    const markerLayer = root.querySelector('[data-globe-markers]');
    const pause = root.querySelector('[data-globe-pause]');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const radians = Math.PI / 180;
    const sphere = ([lon, lat]) => [Math.cos(lat * radians) * Math.sin(lon * radians), Math.sin(lat * radians), Math.cos(lat * radians) * Math.cos(lon * radians)];
    const land = points.map(sphere);
    const grid = [];
    for (let lat = -60; lat <= 60; lat += 30) for (let lon = -180; lon < 180; lon += 3) grid.push(sphere([lon, lat]));
    for (let lon = -180; lon < 180; lon += 30) for (let lat = -87; lat <= 87; lat += 3) grid.push(sphere([lon, lat]));
    let longitude = -25;
    let latitude = 15;
    let zoom = 1;
    let width = 0;
    let height = 0;
    let paused = motion.matches;
    let inView = true;
    let frame = null;
    let previous = 0;
    let drag = null;
    const markers = locations.map((location) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'globe-marker';
      button.dataset.country = location.country_code;
      button.textContent = `${location.country_code} / ${location.count.toString().padStart(2, '0')}`;
      button.setAttribute('aria-label', `${location.country}: ${location.count} references. Filter archive.`);
      button.title = `${location.country} · ${location.label}`;
      button.addEventListener('pointerdown', (event) => event.stopPropagation());
      button.addEventListener('click', () => selectCountry(location.country_code));
      markerLayer.appendChild(button);
      return { location, button, point: sphere([location.lon, location.lat]) };
    });

    function render() {
      if (!width || !height) return;
      const radius = Math.min(width * 0.365, height * 0.405) * zoom;
      const centerX = width / 2;
      const centerY = height / 2;
      const sinLon = Math.sin(longitude * radians), cosLon = Math.cos(longitude * radians);
      const sinLat = Math.sin(latitude * radians), cosLat = Math.cos(latitude * radians);
      const project = ([x, y, z]) => {
        const rx = x * cosLon - z * sinLon;
        const rz = x * sinLon + z * cosLon;
        return [centerX + rx * radius, centerY - (y * cosLat - rz * sinLat) * radius, y * sinLat + rz * cosLat];
      };
      context.clearRect(0, 0, width, height);
      const halo = context.createRadialGradient(centerX, centerY, radius * 0.6, centerX, centerY, radius * 1.3);
      halo.addColorStop(0, 'rgba(91,75,156,0.12)');
      halo.addColorStop(1, 'rgba(91,75,156,0)');
      context.fillStyle = halo;
      context.fillRect(0, 0, width, height);
      context.strokeStyle = 'rgba(153,137,214,0.22)';
      context.lineWidth = 1;
      context.beginPath(); context.arc(centerX, centerY, radius + 11, 0, Math.PI * 2); context.stroke();
      context.setLineDash([2, 7]);
      context.strokeStyle = 'rgba(54,191,177,0.15)';
      context.beginPath(); context.ellipse(centerX, centerY, radius + 30, radius * 0.27, -0.25, 0, Math.PI * 2); context.stroke();
      context.setLineDash([]);
      context.fillStyle = 'rgba(153,137,214,0.19)';
      grid.forEach((point) => { const [x,y,z] = project(point); if (z > 0) context.fillRect(Math.round(x), Math.round(y), 1, 1); });
      const pixel = Math.max(1.6, radius / 105);
      land.forEach((point) => {
        const [x,y,z] = project(point);
        if (z <= 0) return;
        const light = 0.25 + z * 0.7;
        context.fillStyle = `rgba(153,137,214,${light.toFixed(2)})`;
        context.fillRect(Math.round(x / 2) * 2, Math.round(y / 2) * 2, pixel, pixel);
      });
      const placed = [];
      markers.forEach(({ location, button, point }) => {
        const [x,y,z] = project(point);
        const available = cards.some((card) => matches(card, false) && card.dataset.country === location.country_code);
        button.hidden = z <= 0.06;
        button.classList.toggle('is-muted', !available);
        button.setAttribute('aria-pressed', String(country === location.country_code));
        if (button.hidden) return;
        let labelX = Math.min(width - 72, Math.max(4, x + 12));
        let labelY = y - 15;
        while (placed.some((p) => Math.abs(labelX - p[0]) < 84 && Math.abs(labelY - p[1]) < 36)) labelY += 38;
        labelY = Math.min(height - 32, Math.max(4, labelY));
        placed.push([labelX, labelY]);
        const color = country === location.country_code ? '#ff5a4f' : '#36bfb1';
        context.strokeStyle = color;
        context.globalAlpha = available ? 0.65 : 0.25;
        context.beginPath(); context.moveTo(x, y); context.lineTo(labelX + 4, labelY + 15); context.stroke();
        context.fillStyle = color;
        context.fillRect(Math.round(x) - 3, Math.round(y) - 3, 6, 6);
        context.strokeRect(Math.round(x) - 6, Math.round(y) - 6, 12, 12);
        context.globalAlpha = 1;
        button.style.left = `${labelX}px`;
        button.style.top = `${labelY}px`;
      });
      const lon = ((longitude + 180) % 360 + 360) % 360 - 180;
      root.querySelector('[data-globe-coordinate]').textContent = `${Math.abs(latitude).toFixed(0).padStart(3, '0')}° ${latitude >= 0 ? 'N' : 'S'} / ${Math.abs(lon).toFixed(0).padStart(3, '0')}° ${lon >= 0 ? 'E' : 'W'}`;
    }

    function tick(time) {
      frame = null;
      if (paused || !inView || document.hidden) { previous = 0; return; }
      if (!previous || time - previous > 32) {
        longitude += previous ? Math.min(time - previous, 80) * 0.0025 : 0;
        previous = time;
        render();
      }
      frame = requestAnimationFrame(tick);
    }
    function animate() {
      pause.textContent = paused ? 'Rotate' : 'Pause';
      pause.setAttribute('aria-pressed', String(paused));
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null; previous = 0;
      if (!paused && inView && !document.hidden) frame = requestAnimationFrame(tick);
    }
    function stop() { paused = true; animate(); }
    function resize() {
      ({ width, height } = viewport.getBoundingClientRect());
      const density = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * density); canvas.height = Math.round(height * density);
      context.setTransform(density, 0, 0, density, 0, 0);
      render();
    }
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      stop(); drag = { x: event.clientX, y: event.clientY, id: event.pointerId };
      canvas.setPointerCapture(event.pointerId); canvas.classList.add('is-dragging');
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!drag || drag.id !== event.pointerId) return;
      longitude -= (event.clientX - drag.x) * 0.4;
      latitude = Math.max(-70, Math.min(70, latitude + (event.clientY - drag.y) * 0.3));
      drag.x = event.clientX; drag.y = event.clientY; render();
    });
    const release = () => { drag = null; canvas.classList.remove('is-dragging'); };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('lostpointercapture', release);
    canvas.addEventListener('keydown', (event) => {
      if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
      event.preventDefault(); stop();
      if (event.key === 'ArrowLeft') longitude -= 8;
      if (event.key === 'ArrowRight') longitude += 8;
      if (event.key === 'ArrowUp') latitude = Math.min(70, latitude + 8);
      if (event.key === 'ArrowDown') latitude = Math.max(-70, latitude - 8);
      render();
    });
    root.querySelectorAll('[data-globe-zoom]').forEach((button) => button.addEventListener('click', () => {
      zoom = Math.max(0.75, Math.min(1.3, zoom + Number(button.dataset.globeZoom) * 0.1)); render();
    }));
    pause.addEventListener('click', () => { paused = !paused; animate(); });
    root.querySelector('[data-globe-reset]').addEventListener('click', () => {
      longitude = -25; latitude = 15; zoom = 1; paused = motion.matches;
      selectCountry('all'); render(); animate();
    });
    motion.addEventListener('change', () => { paused = motion.matches; animate(); });
    document.addEventListener('visibilitychange', animate);
    if ('IntersectionObserver' in window) new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; animate(); }).observe(viewport);
    if ('ResizeObserver' in window) new ResizeObserver(resize).observe(viewport);
    else window.addEventListener('resize', resize);
    resize(); animate();
    return { render, focus(location) { stop(); longitude = location.lon; latitude = Math.max(-60, Math.min(60, location.lat - 10)); render(); } };
  }

  getJSON(root.dataset.recordsUrl).then(async (data) => {
    entries = data.entries;
    const grouped = new Map();
    entries.forEach((entry) => {
      if (!entry.location) return;
      const code = entry.location.country_code;
      if (!grouped.has(code)) grouped.set(code, { ...entry.location, count: 0 });
      grouped.get(code).count += 1;
    });
    locations = [...grouped.values()].sort((a,b) => a.country.localeCompare(b.country));
    [{ country_code: 'all', country: 'All locations', count: cards.length }, ...locations,
      ...(entries.some((entry) => !entry.location) ? [{ country_code: 'unmapped', country: 'Unmapped', count: entries.filter((entry) => !entry.location).length }] : [])
    ].forEach((location) => {
      const button = document.createElement('button'); button.type = 'button';
      button.dataset.country = location.country_code;
      button.textContent = `${location.country} / ${location.count.toString().padStart(2, '0')}`;
      button.addEventListener('click', () => selectCountry(location.country_code));
      countryFilters.appendChild(button);
    });
    countryFilters.hidden = false;
    filter();
    const land = await getJSON(root.querySelector('[data-globe]').dataset.landUrl);
    globe = createGlobe(land.points);
    root.querySelector('[data-globe-loading]').hidden = true;
    root.querySelector('.globe-toolbar').hidden = false;
  }).catch(() => {
    root.querySelector('[data-globe-loading]').textContent = 'The globe is temporarily unavailable. Explore the references below.';
    root.querySelector('[data-globe]').hidden = true;
  });
})();
