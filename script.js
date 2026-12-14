const $ = id => document.getElementById(id);
const statusEl = $('status');
const resultsEl = $('results');

// Коды погоды WMO -> [описание, иконка]
const WMO = {
  0: ['Ясно', '☀️'], 1: ['Преимущественно ясно', '🌤️'], 2: ['Переменная облачность', '⛅'], 3: ['Пасмурно', '☁️'],
  45: ['Туман', '🌫️'], 48: ['Изморозь', '🌫️'],
  51: ['Слабая морось', '🌦️'], 53: ['Морось', '🌦️'], 55: ['Сильная морось', '🌧️'],
  56: ['Ледяная морось', '🌧️'], 57: ['Ледяная морось', '🌧️'],
  61: ['Слабый дождь', '🌦️'], 63: ['Дождь', '🌧️'], 65: ['Сильный дождь', '🌧️'],
  66: ['Ледяной дождь', '🌧️'], 67: ['Ледяной дождь', '🌧️'],
  71: ['Слабый снег', '🌨️'], 73: ['Снег', '🌨️'], 75: ['Сильный снег', '❄️'], 77: ['Снежные зерна', '❄️'],
  80: ['Слабый ливень', '🌦️'], 81: ['Ливень', '🌧️'], 82: ['Сильный ливень', '⛈️'],
  85: ['Снегопад', '🌨️'], 86: ['Сильный снегопад', '❄️'],
  95: ['Гроза', '⛈️'], 96: ['Гроза с градом', '⛈️'], 99: ['Гроза с сильным градом', '⛈️']
};

const describe = code => WMO[code] || ['Нет данных', '🌡️'];
const DEFAULT_NAME = 'Ваше местоположение';

function setStatus(msg) {
  statusEl.textContent = msg;
  statusEl.hidden = !msg;
}

async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('сервер ответил ' + r.status);
  return r.json();
}

// ----- Погода -----
async function loadWeather(lat, lon, name) {
  const la = Number(lat), lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) {
    setStatus('Не удалось загрузить погоду: некорректные координаты');
    return;
  }
  setStatus('Загружаем погоду…');
  $('weather').hidden = true;
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}` +
      `&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min` +
      `&timezone=auto&forecast_days=7`;
    const data = await getJSON(url);
    render(data, name);
    setStatus('');
  } catch (e) {
    setStatus('Не удалось загрузить погоду: ' + e.message);
  }
}

function render(d, name) {
  const c = d.current;
  const [text, icon] = describe(c.weather_code);

  $('city').textContent = name;
  $('desc').textContent = text;
  $('temp').textContent = Math.round(c.temperature_2m) + '°C';
  $('icon').textContent = icon;

  $('details').innerHTML = `
    <div><span>Ощущается</span><b>${Math.round(c.apparent_temperature)}°C</b></div>
    <div><span>Влажность</span><b>${Number(c.relative_humidity_2m)}%</b></div>
    <div><span>Ветер</span><b>${Math.round(c.wind_speed_10m)} км/ч</b></div>`;

  const fmt = new Intl.DateTimeFormat('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' });
  const list = $('days');
  list.innerHTML = '';
  d.daily.time.forEach((t, i) => {
    const [, ic] = describe(d.daily.weather_code[i]);

    const li = document.createElement('li');
    const dateEl = document.createElement('span');
    dateEl.textContent = i === 0 ? 'Сегодня' : fmt.format(new Date(t + 'T00:00'));
    const iconEl = document.createElement('span');
    iconEl.textContent = ic;
    const rangeEl = document.createElement('span');
    rangeEl.className = 'range';
    rangeEl.textContent =
      `${Math.round(d.daily.temperature_2m_max[i])}° / ${Math.round(d.daily.temperature_2m_min[i])}°`;

    li.append(dateEl, iconEl, rangeEl);
    list.append(li);
  });

  $('weather').hidden = false;
}

// ----- Геолокация -----
function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('геолокация недоступна'));
    navigator.geolocation.getCurrentPosition(
      p => resolve(p.coords),
      reject,
      { timeout: 8000, maximumAge: 600000 }
    );
  });
}

async function reverseName(lat, lon) {
  const la = Number(lat), lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return DEFAULT_NAME;
  try {
    const d = await getJSON(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${la}&longitude=${lo}&localityLanguage=ru`
    );
    return d.city || d.locality || d.principalSubdivision || DEFAULT_NAME;
  } catch {
    return DEFAULT_NAME;
  }
}

async function useCurrentLocation() {
  setStatus('Определяем ваше местоположение…');
  try {
    const coords = await getPosition();
    const name = await reverseName(coords.latitude, coords.longitude);
    await loadWeather(coords.latitude, coords.longitude, name);
  } catch {
    // Геолокация запрещена или недоступна — определяем по IP
    try {
      const d = await getJSON('https://ipapi.co/json/');
      await loadWeather(d.latitude, d.longitude, d.city || DEFAULT_NAME);
    } catch {
      setStatus('Не удалось определить местоположение. Введите город в поиске.');
    }
  }
}

// ----- Поиск города -----
function pick(p) {
  resultsEl.hidden = true;
  $('query').value = '';
  loadWeather(p.latitude, p.longitude, p.name);
}

let currentList = [];
let currentQuery = '';
let searchTimer = null;
let searchCtrl = null;
const SEARCH_DELAY = 400; // мс после последнего нажатия клавиши

function showResults(list, q) {
  currentList = list;
  currentQuery = q;
  resultsEl.innerHTML = '';
  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'Ничего не найдено';
    resultsEl.append(empty);
  }
  list.forEach(p => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = [p.name, p.admin1, p.country].filter(Boolean).join(', ');
    b.addEventListener('click', () => pick(p));
    resultsEl.append(b);
  });
  resultsEl.hidden = false;
}

// Возвращает список городов, или null, если запрос был отменён более новым
async function searchCities(q) {
  if (searchCtrl) searchCtrl.abort();
  searchCtrl = new AbortController();
  try {
    const r = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=5&language=ru&format=json`,
      { signal: searchCtrl.signal }
    );
    if (!r.ok) throw new Error('сервер ответил ' + r.status);
    const d = await r.json();
    return d.results || [];
  } catch (e) {
    if (e.name === 'AbortError') return null;
    throw e;
  }
}

// Подсказки во время ввода (с задержкой, чтобы не слать запрос на каждую букву)
function scheduleSearch() {
  clearTimeout(searchTimer);
  const q = $('query').value.trim();
  if (q.length < 2) {
    if (searchCtrl) searchCtrl.abort();
    currentList = [];
    resultsEl.hidden = true;
    return;
  }
  searchTimer = setTimeout(async () => {
    try {
      const list = await searchCities(q);
      if (list === null) return;
      showResults(list, q);
    } catch (err) {
      setStatus('Ошибка поиска: ' + err.message);
    }
  }, SEARCH_DELAY);
}

$('query').addEventListener('input', scheduleSearch);

$('searchForm').addEventListener('submit', async e => {
  e.preventDefault();
  clearTimeout(searchTimer);
  const q = $('query').value.trim();
  if (!q) return;

  // Подсказки уже показаны для этого запроса — берём первую
  if (currentList.length && currentQuery === q) {
    pick(currentList[0]);
    return;
  }

  setStatus('Ищем город…');
  try {
    const list = await searchCities(q);
    if (list === null) return;
    setStatus('');
    if (!list.length) {
      setStatus('Город не найден');
    } else if (list.length === 1) {
      pick(list[0]);
    } else {
      showResults(list, q);
    }
  } catch (err) {
    setStatus('Ошибка поиска: ' + err.message);
  }
});

$('locBtn').addEventListener('click', () => {
  resultsEl.hidden = true;
  $('query').value = '';
  useCurrentLocation();
});

document.addEventListener('click', e => {
  if (!$('searchForm').contains(e.target)) resultsEl.hidden = true;
});

// Старт: погода в текущем регионе
useCurrentLocation();
