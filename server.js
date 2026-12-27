import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

if (existsSync(path.join(ROOT, '.env'))) {
  const raw = await readFile(path.join(ROOT, '.env'), 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
}

const PORT = Number(process.env.PORT || 3000);
const TIMEZONE = process.env.TIMEZONE || 'Europe/Berlin';

const SPORTS = {
  football: {
    base: 'https://v3.football.api-sports.io',
    key: process.env.API_SPORTS_KEY_FOOTBALL || process.env.API_SPORTS_KEY,
    path: 'fixtures',
    final: ['FT', 'AET', 'PEN']
  },
  basketball: {
    base: 'https://v1.basketball.api-sports.io',
    key: process.env.API_SPORTS_KEY_BASKETBALL || process.env.API_SPORTS_KEY,
    path: 'games',
    final: ['FT', 'AOT']
  },
  hockey: {
    base: 'https://v1.hockey.api-sports.io',
    key: process.env.API_SPORTS_KEY_HOCKEY || process.env.API_SPORTS_KEY,
    path: 'games',
    final: ['FT', 'AOT', 'AP']
  }
};

const cache = new Map();
const TTL = 6 * 60 * 60 * 1000;

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, {
    'content-type': type,
    'cache-control': 'no-store'
  });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

function addDays(date, n) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function normalize(sport, item) {
  if (sport === 'football') {
    const f = item.fixture || {};
    const t = item.teams || {};
    const g = item.goals || {};
    const l = item.league || {};

    return {
      id: f.id,
      sport,
      date: f.date,
      status: f.status?.short || 'NS',
      league: {
        id: l.id,
        name: l.name,
        country: l.country,
        logo: l.logo
      },
      home: {
        id: t.home?.id,
        name: t.home?.name,
        logo: t.home?.logo
      },
      away: {
        id: t.away?.id,
        name: t.away?.name,
        logo: t.away?.logo
      },
      score: {
        home: g.home,
        away: g.away
      },
      finished: SPORTS.football.final.includes(f.status?.short)
    };
  }

  const league = item.league || {};
  const teams = item.teams || {};
  const scores = item.scores || {};
  const status = item.status?.short || item.status?.code || 'NS';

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
    home: {
      id: teams.home?.id,
      name: teams.home?.name,
      logo: teams.home?.logo
    },
    away
