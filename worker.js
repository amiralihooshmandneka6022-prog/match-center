const SPORTS = {
  football: {
    base: "https://v3.football.api-sports.io",
    endpoint: "fixtures",
    key: "API_SPORTS_KEY_FOOTBALL"
  },
  basketball: {
    base: "https://v1.basketball.api-sports.io",
    endpoint: "games",
    key: "API_SPORTS_KEY_BASKETBALL"
  },
  hockey: {
    base: "https://v1.hockey.api-sports.io",
    endpoint: "games",
    key: "API_SPORTS_KEY_HOCKEY"
  }
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return Response.json({
        status: "ok",
        service: "TIBET",
        platform: "Cloudflare Workers"
      });
    }

    if (url.pathname === "/api/fixtures") {
      const from = url.searchParams.get("from");
      const days = Math.min(
        15,
        Math.max(1, Number(url.searchParams.get("days") || 1))
      );

      const selected = (
        url.searchParams.get("sports") ||
        "football,basketball,hockey"
      ).split(",");

      if (!from || !/^\d{4}-\d{2}-\d{2}$/.test(from)) {
        return Response.json(
          { error: "Invalid or missing from date" },
          { status: 400 }
        );
      }

      const results = {};

      await Promise.all(selected.map(async sport => {
        const config = SPORTS[sport];

        if (!config) return;

        const key = env[config.key] || env.API_SPORTS_KEY;

        if (!key) {
          results[sport] = {
            error: "API key is not configured"
          };
          return;
        }

        try {
          const start = new Date(`${from}T00:00:00Z`);

          const requests = [];

          for (let i = 0; i < days; i++) {
            const date = new Date(start);
            date.setUTCDate(date.getUTCDate() + i);

            const dateString = date.toISOString().slice(0, 10);

            const apiUrl = new URL(
              `${config.base}/${config.endpoint}`
            );

            apiUrl.searchParams.set("date", dateString);

            requests.push(
              fetch(apiUrl, {
                headers: {
                  "x-apisports-key": key
                }
              }).then(async response => {
                if (!response.ok) {
                  throw new Error(`API error: ${response.status}`);
                }

                return response.json();
              })
            );
          }

          const responses = await Promise.all(requests);

          results[sport] = responses.flatMap(
            item => item.response || []
          );

        } catch (error) {
          results[sport] = {
            error: error.message
          };
        }
      }));

      return Response.json({
        success: true,
        from,
        days,
        results
      });
    }

    return new Response("TIBET API is running", {
      headers: {
        "content-type": "text/plain; charset=utf-8"
      }
    });
  }
};
