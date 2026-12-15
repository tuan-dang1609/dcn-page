// Valorant không còn đi qua BigTournament — xem riotValorantClient.js (gọi thẳng Riot)
const BIGTOURNAMENT_BASE_URL = "https://bigtournament-1.onrender.com";

const readEnv = (...keys) => {
  for (const key of keys) {
    const value = String(process.env[key] ?? "").trim();
    if (value) return value;
  }
  return "";
};

const buildAuthVariants = () => {
  const variants = [];
  const seen = new Set();

  const addVariant = (label, headers) => {
    const signature = JSON.stringify({ label, headers });
    if (seen.has(signature)) return;
    seen.add(signature);
    variants.push({ label, headers });
  };

  const dcnKey = readEnv(
    "BIGTOURNAMENT_API_KEY",
    "BIGTOURNAMENT_KEY",
    "BIG_TOURNAMENT_API_KEY",
    "API_KEY_DCN",
  );
  const valorantKey = readEnv("API_KEY_VALORANT");

  if (dcnKey) {
    addVariant("x-api-key:dcn", { "x-api-key": dcnKey });
  }

  if (valorantKey) {
    addVariant("x-api-key:valorant", { "x-api-key": valorantKey });
    addVariant("authorization:valorant", {
      Authorization: `Bearer ${valorantKey}`,
    });
  }

  return variants;
};

const fetchUpstreamJson = async (path, extraHeaders = {}) => {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${BIGTOURNAMENT_BASE_URL}${normalizedPath}`;

  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      ...extraHeaders,
    },
  });

  const text = await response.text();
  const contentType = String(response.headers.get("content-type") ?? "").toLowerCase();

  if (!response.ok) {
    throw new Error(
      `BigTournament upstream returned ${response.status}: ${text.slice(0, 240)}`,
    );
  }

  if (contentType.includes("text/html") || text.trimStart().startsWith("<!")) {
    throw new Error("BigTournament upstream returned HTML instead of JSON.");
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error("BigTournament upstream returned invalid JSON.");
  }
};

/** Cụm định tuyến Riot theo tiền tố match ID (VN2_… → sea). */
const tftRegionalHosts = (matchId) => {
  const platform = String(matchId).split("_")[0].toUpperCase();
  if (["VN2", "TH2", "SG2", "PH2", "TW2", "OC1"].includes(platform)) return ["sea"];
  if (["KR", "JP1"].includes(platform)) return ["asia"];
  if (["NA1", "BR1", "LA1", "LA2"].includes(platform)) return ["americas"];
  if (["EUW1", "EUN1", "TR1", "RU", "ME1"].includes(platform)) return ["europe"];
  return ["sea", "asia", "americas", "europe"];
};

/** Gọi thẳng Riot TFT match-v1 bằng TFT_KEY. */
const fetchTftMatchFromRiot = async (matchId) => {
  const apiKey = readEnv("TFT_KEY", "TFT_RIOT_API_KEY", "RIOT_TFT_API_KEY");
  if (!apiKey) throw new Error("TFT_KEY chưa cấu hình");
  let lastError = "";
  for (const host of tftRegionalHosts(matchId)) {
    const response = await fetch(
      `https://${host}.api.riotgames.com/tft/match/v1/matches/${encodeURIComponent(matchId)}`,
      { headers: { "X-Riot-Token": apiKey } },
    );
    if (response.ok) return { ...(await response.json()), _source: "riot" };
    lastError = `Riot ${host} ${response.status}`;
    if (response.status !== 404) break;
  }
  throw new Error(lastError || "Riot không trả dữ liệu");
};

export const fetchTftMatchData = async (matchId) => {
  const normalizedMatchId = String(matchId ?? "").trim();
  if (!normalizedMatchId) {
    throw new Error("match_id is required");
  }

  const errors = [];
  try {
    return await fetchTftMatchFromRiot(normalizedMatchId);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }

  const authVariants = buildAuthVariants();
  if (!authVariants.length) {
    throw new Error(errors.join(" | ") || "BigTournament API key is not configured on the server.");
  }

  const path = `/api/tft/match/${encodeURIComponent(normalizedMatchId)}`;

  for (const variant of authVariants) {
    try {
      return await fetchUpstreamJson(path, variant.headers);
    } catch (error) {
      errors.push(
        `${variant.label}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  throw new Error(errors.join(" | ") || "Failed to fetch TFT match data.");
};

export const getBigTournamentApiKey = () => readEnv(
  "BIGTOURNAMENT_API_KEY",
  "BIGTOURNAMENT_KEY",
  "BIG_TOURNAMENT_API_KEY",
  "API_KEY_DCN",
  "API_KEY_VALORANT",
);
