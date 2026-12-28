const SPORTS = {
  football: {
    base: "https://v3.football.api-sports.io",
    endpoint: "fixtures",
    key: "API_SPORTS_KEY_FOOTBALL",
    finished: ["FT", "AET", "PEN"]
  },
  basketball: {
    base: "https://v1.basketball.api-sports.io",
    endpoint: "games",
    key: "API_SPORTS_KEY_BASKETBALL",
    finished: ["FT", "AOT"]
  },
  hockey: {
    base: "https://v1.hockey.api-sports.io",
    endpoint: "games",
    key: "API_SPORTS_KEY_HOCKEY",
    finished: ["FT", "AOT", "AP", "AW"]
  }
};

const CACHE_TTL = 600;
const inFlight = new Map();

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function normalize(item, sport) {
  const teams = item.teams || {};
  const home = teams.home || {};
  const away = teams.away || {};
  const league = item.league || {};

  const status =
    item.fixture?.status?.short ||
    item.status?.short ||
    item.status ||
    "";

  return {
    sport,
    date: item.fixture?.date || item.date || null,
    home: {
      name: home.name || "Unknown",
      logo: home.logo || null
    },
    away: {
      name: away.name || "Unknown",
      logo: away.logo || null
    },
    league: {
      name: league.name || "Unknown",
      logo: league.logo || null,
      country: league.country || item.country?.name || ""
    },
    finished: SPORTS[sport].finished.includes(
      String(status).toUpperCase()
    )
  };
}

async function fetchSport(sport, from, days, env) {
  const config = SPORTS[sport];
  const key = env[config.key] || env.API_SPORTS_KEY;

  if (!key) {
    throw new Error(`API key is missing for ${sport}`);
  }

  const dates = Array.from({ length: days }, (_, i) => {
    const date = new Date(`${from}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + i);
    return date.toISOString().slice(0, 10);
  });

  const results = await Promise.all(
    dates.map(async date => {
      const url = new URL(`${config.base}/${config.endpoint}`);
      url.searchParams.set("date", date);

      const response = await fetch(url.toString(), {
        headers: { "x-apisports-key": key }
      });

      const data = await response.json();

      if (!response.ok || (data.errors && Object.keys(data.errors).length)) {
        throw new Error(
          `${sport} API: ${JSON.stringify(data.errors || data)}`
        );
      }

      return Array.isArray(data.response)
        ? data.response.map(item => normalize(item, sport))
        : [];
    })
  );

  return results.flat();
}

async function cachedSport(sport, from, days, env) {
  const cache = caches.default;

  const cacheUrl = new URL("https://tibet-cache.local/fixtures");
  cacheUrl.searchParams.set("sport", sport);
  cacheUrl.searchParams.set("from", from);
  cacheUrl.searchParams.set("days", String(days));

  const cacheRequest = new Request(cacheUrl.toString());

  const cached = await cache.match(cacheRequest);
  if (cached) {
    return cached.json();
  }

  const cacheKey = cacheUrl.toString();

  if (inFlight.has(cacheKey)) {
    return inFlight.get(cacheKey);
  }

  const promise = (async () => {
    const fixtures = await fetchSport(sport, from, days, env);

    const response = new Response(JSON.stringify(fixtures), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": `public, max-age=${CACHE_TTL}`
      }
    });

    await cache.put(cacheRequest, response);
    return fixtures;
  })();

  inFlight.set(cacheKey, promise);

  try {
    return await promise;
  } finally {
    inFlight.delete(cacheKey);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return json({
        success: true,
        service: "TIBET",
        status: "running"
      });
    }

    if (url.pathname === "/api/fixtures") {
      if (request.method !== "GET") {
        return json({ error: "Method not allowed" }, 405);
      }

      const from = url.searchParams.get("from");

      const days = Math.min(
        3,
        Math.max(1, Number(url.searchParams.get("days")) || 1)
      );

      const requested = (
        url.searchParams.get("sports") || "football"
      ).split(",").map(s => s.trim().toLowerCase());

      if (!from || !/^\d{4}-\d{2}-\d{2}$/.test(from)) {
        return json({ error: "Invalid from date" }, 400);
      }

      const sports = requested.filter(s => SPORTS[s]);

      if (!sports.length) {
        return json({ error: "Invalid sport" }, 400);
      }

      const fixtures = {};

      try {
        for (const sport of sports) {
          fixtures[sport] = await cachedSport(
            sport,
            from,
            days,
            env
          );
        }

        return json({
          success: true,
          from,
          days,
          fixtures
        });

      } catch (error) {
        return json({
          success: false,
          error: error.message
        }, 502);
      }
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  }
};
