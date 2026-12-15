import { Elysia } from "elysia";
import swagger from "@elysiajs/swagger";
import { testConnection } from "./utils/db.js";
import logger from "./utils/logger.js";
import middleware from "./utils/middleware.js";
import { ensureRankingTables } from "./utils/tournamentRanking.js";

import userRouter from "./controllers/users.js";
import loginRouter from "./controllers/login.js";
import milestoneRouter from "./controllers/tournaments/milestones.js";
import tftLobbyRouter from "./controllers/tournaments/tftLobby.js";
import teamRouter from "./controllers/teams.js";
import teamInvitesRouter from "./controllers/team_invites.js";
import groupRouter from "./controllers/groups.js";
import registrationRouter from "./controllers/tournaments/registrations.js";
import teamFinderRouter from "./controllers/tournaments/teamFinder.js";
import matchLineupRouter from "./controllers/tournaments/matchLineups.js";
import lolTournamentRouter from "./controllers/tournaments/lolTournament.js";
import tournamentRouter from "./controllers/tournaments/tournament.js";
import ruleRouter from "./controllers/tournaments/rules.js";
import prizeRouter from "./controllers/tournaments/prizes.js";
import requirementRouter from "./controllers/tournaments/requirements.js";
import roundRouter from "./controllers/tournaments/rounds.js";
import teamTourRoute from "./controllers/tournaments/tournament_team.js";
import playerTourRoute from "./controllers/tournaments/tournament_team_player.js";
import matchRouter from "./controllers/tournaments/matches.js";
import aovStatsRouter from "./controllers/tournaments/aovMatchStats.js";
import bracketRouter from "./controllers/tournaments/brackets.js";
import seriesRouter from "./controllers/series.js";
import pickemRouter from "./controllers/pickem.js";
import bigTournamentRouter from "./controllers/bigtournament.js";
import uploadRouter from "./controllers/uploads.js";

const serializeQuery = (query = {}) => {
  const params = new URLSearchParams();

  Object.entries(query).forEach(([key, value]) => {
    if (value === undefined || value === null) return;

    if (Array.isArray(value)) {
      value.forEach((item) => {
        if (item !== undefined && item !== null) {
          params.append(key, String(item));
        }
      });
      return;
    }

    params.append(key, String(value));
  });

  return params.toString();
};

const normalizeOrigin = (value) =>
  String(value ?? "")
    .trim()
    .replace(/\/+$/, "")
    .toLowerCase();

const parseOriginList = (value) =>
  String(value ?? "")
    .split(",")
    .map((item) => normalizeOrigin(item))
    .filter(Boolean);

const defaultAllowedOrigins = [
  "http://localhost:8080",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:3001",
  "http://127.0.0.1:3001",
  "https://dcn-page.vercel.app",
  "https://dcntournament.vercel.app",
  "https://dcn-page.onrender.com",
  "https://dcn-page-hmek.onrender.com",
  process.env.FRONTEND_URL,
  process.env.FRONTEND_ORIGIN,
];

const allowedOrigins = [
  ...defaultAllowedOrigins,
  ...parseOriginList(process.env.CORS_ALLOWED_ORIGINS),
]
  .map(normalizeOrigin)
  .filter(Boolean);

const allowedOriginSet = new Set(allowedOrigins);

const isAllowedOrigin = (origin) => {
  const normalized = normalizeOrigin(origin);

  if (!normalized) return false;
  if (allowedOriginSet.has(normalized)) return true;

  // Allow Vercel preview deployments.
  return (
    normalized.startsWith("https://") && normalized.endsWith(".vercel.app")
  );
};

const buildCorsHeaders = (origin) => ({
  "access-control-allow-origin": String(origin ?? "")
    .trim()
    .replace(/\/+$/, ""),
  "access-control-allow-credentials": "true",
  "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  "access-control-allow-headers":
    "Content-Type, Authorization, X-User-Id",
  vary: "Origin",
});

const app = new Elysia()
  .get("/sso/login-riot", ({ request }) => {
    const nextUrl = new URL("/api/users/riot/login", request.url);
    return Response.redirect(nextUrl.toString(), 302);
  })
  // Legacy Riot callback support for existing Riot Portal redirect registrations.
  .get("/oauth2-callback", ({ query, request }) => {
    const queryString = serializeQuery(query);
    const nextPath = queryString
      ? `/api/users/riot/callback?${queryString}`
      : "/api/users/riot/callback";

    return Response.redirect(new URL(nextPath, request.url).toString(), 302);
  })
  .get("/alive", () => new Response("alive"))
  .onRequest(({ request, set }) => {
    const origin = request.headers.get("origin");

    if (!origin || !isAllowedOrigin(origin)) return;

    set.headers = {
      ...(set.headers ?? {}),
      ...buildCorsHeaders(origin),
    };

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: buildCorsHeaders(origin),
      });
    }
  })
  .onAfterHandle(({ request, response, set }) => {
    const origin = request.headers.get("origin");
    const pathname = new URL(request.url).pathname;

    if (!origin || !isAllowedOrigin(origin)) return;
    if (!pathname.startsWith("/api")) return;

    const headers = new Headers(
      response instanceof Response
        ? response.headers
        : { "content-type": "application/json" },
    );

    Object.entries(buildCorsHeaders(origin)).forEach(([key, value]) => {
      headers.set(key, value);
    });

    if (response instanceof Response) {
      return new Response(response.body, {
        status: response.status,
        headers,
      });
    }

    return new Response(JSON.stringify(response), {
      status: Number(set.status) || 200,
      headers,
    });
  })
  .use(
    swagger({
      path: "/docs",
      provider: "swagger-ui",
      documentation: {
        security: [{ bearerAuth: [] }],
        components: {
          securitySchemes: {
            bearerAuth: {
              type: "http",
              scheme: "bearer",
              bearerFormat: "JWT",
            },
          },
        },
      },
    }),
  )
  .use(middleware.requestLogger)
  // Prefix đặt tập trung tại app.js
  .group("/api/users", (app) => app.use(userRouter))
  .group("/api/login", (app) => app.use(loginRouter))
  .group("/api/teams", (app) => app.use(teamRouter))
  .group("/api/team-invites", (app) => app.use(teamInvitesRouter))
  .group("/api/groups", (app) => app.use(groupRouter))
  .group("/api/registrations", (app) => app.use(registrationRouter))
  .group("/api/team-finder", (app) => app.use(teamFinderRouter))
  .group("/api/match-lineups", (app) => app.use(matchLineupRouter))
  .group("/api/lol-tournament", (app) => app.use(lolTournamentRouter))
  .group("/api/series", (app) => app.use(seriesRouter))
  .group("/api/pickem", (app) => app.use(pickemRouter))
  .group("/api/tournaments", (app) => app.use(tournamentRouter))
  .group("/api/tournaments/milestones", (app) => app.use(milestoneRouter))
  .group("/api/tournaments/tft", (app) => app.use(tftLobbyRouter))
  .group("/api/tournaments/rules", (app) => app.use(ruleRouter))
  .group("/api/tournaments/prizes", (app) => app.use(prizeRouter))
  .group("/api/tournaments/requirements", (app) => app.use(requirementRouter))
  .group("/api/tournaments/round", (app) => app.use(roundRouter))
  .group("/api/tournaments/teams", (app) => app.use(teamTourRoute))
  .group("/api/tournaments/team/players", (app) => app.use(playerTourRoute))
  .group("/api/tournaments/brackets", (app) => app.use(bracketRouter))
  .group("/api/tournaments/matches", (app) =>
    app.use(matchRouter).use(aovStatsRouter),
  )
  .group("/api/ext/bigtournament", (app) => app.use(bigTournamentRouter))
  .group("/api/uploads", (app) => app.use(uploadRouter))
  .use(middleware.unknownEndpoint)
  .use(middleware.errorHandler);

(async () => {
  try {
    await testConnection();
    logger.info("connected to Postgres");
    void ensureRankingTables().catch((err) => {
      logger.error("ranking tables init failed:", err.message);
    });
  } catch (err) {
    logger.error("error connecting to Postgres:", err.message);
  }
})();

export default app;
