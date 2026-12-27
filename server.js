import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

const SPORTS = {
  football: {
    base: 'https://v3.football.api-sports.io',
    key: process.env.API_SPORTS_KEY_FOOTBALL || process.env.API_SPORTS_KEY,
    endpoint: 'fixtures',
    final: ['FT', 'AET', 'PEN']
  },
  basketball: {
    base: 'https://v1.basketball.api-sports.io',
    key: process.env.API_SPORTS_KEY_BASKETBALL || process.env.API_SPORTS_KEY,
    endpoint: 'games',
    final: ['FT', 'AOT']
  },
  hockey: {
    base: 'https://v1.hockey.api-sports.io',
    key: process.env.API_SPORTS_KEY_HOCKEY || process.env.API_SPORTS_KEY,
    endpoint: 'games',
    final: ['FT', 'AOT', 'AP']
  }
};

const cache = new Map();
const CACHE_TTL = 15 * 60 * 1000;

function send(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(data));
}

function normalize(sport, item) {
  if (sport === 'football') {
    const fixture = item.fixture || {};
    const teams = item.teams || {};
    const league = item.league || {};
    const goals = item.goals || {};

    return {
      id: fixture.id,
      sport,
      date: fixture.date,
      status: fixture.status?.short || 'NS',
      league: {
        id: league.id,
        name: league.name,
        country: league.country,
        logo: league.logo
      },
      home: teams.home,
      away: teams.away,
      score: {
        home: goals.home,
        away: goals.away
      },
      finished: SPORTS.football.final.includes(
        fixture.status?.short
      )
    };
  }

  const league = item.league || {};
  const teams = item.teams || {};
  const scores = item.scores || {};

  const status =
    item.status?.short ||
    item.status?.code ||
    'NS';

  return {
    id: item.id,
    sport,
    date: item.date,
    status,
    league: {
      id: league.id,
      name: league.name,
      country: league.country,
      logo: league.logo
    },
    home: teams.home,
    away: teams.away,
    score: scores,
    finished: SPORTS[sport].final.includes(status)
  };
}

async function getFixtures(sport, date) {
  const config = SPORTS[sport];

  if (!config) {
    throw new Error('Unsupported sport');
  }

  if (!config.key) {
    throw new Error(`API key for ${sport} is not configured`);
  }

  const cacheKey = `${sport}:${date}`;
  const cached = cache.get(cacheKey);

  if (cached && Date.now() - cached.time < CACHE_TTL) {
    return cached.data;
  }

  const url = new URL(
    `${config.base}/${config.endpoint}`
  );

  url.searchParams.set('date', date);

  const response = await fetch(url, {
    headers: {
      'x-apisports-key': config.key
    },
    signal: AbortSignal.timeout(15000)
  });

  if (!response.ok) {
    throw new Error(`Sports API error: ${response.status}`);
  }

  const result = await response.json();

  if (result.errors && Object.keys(result.errors).length) {
    throw new Error('Sports API returned an error');
  }

  const fixtures = (result.response || []).map(
    item => normalize(sport, item)
  );

  cache.set(cacheKey, {
    time: Date.now(),
    data: fixtures
  });

  return fixtures;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(
      req.url,
      `http://${req.headers.host || 'localhost'}`
    );

    if (req.method !== 'GET') {
      return send(res, 405, {
        error: 'Method not allowed'
      });
    }

    if (url.pathname === '/api/health') {
      return send(res, 200, {
        status: 'ok',
        app: 'TIBET',
        sports: Object.keys(SPORTS)
      });
    }

    if (url.pathname === '/api/fixtures') {
      const sport = url.searchParams.get('sport');
      const date = url.searchParams.get('date');

      if (!SPORTS[sport]) {
        return send(res, 400, {
          error: 'Invalid sport'
        });
      }

      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return send(res, 400, {
          error: 'A valid date is required (YYYY-MM-DD)'
        });
      }

      const fixtures = await getFixtures(sport, date);

      return send(res, 200, {
        sport,
        date,
        count: fixtures.length,
        fixtures
      });
    }

    if (url.pathname === '/' || url.pathname === '/index.html') {
      const html = await readFile(
        path.join(ROOT, 'index.html'),
        'utf8'
      );

      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8'
      });

      return res.end(html);
    }

    return send(res, 404, {
      error: 'Not found'
    });

  } catch (error) {
    console.error(error.message);

    return send(res, 500, {
      error: 'Server error',
      message: error.message
    });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`TIBET server running on port ${PORT}`);
});
