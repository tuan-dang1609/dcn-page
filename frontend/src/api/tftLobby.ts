import axios from "axios";
import { API_BASE } from "@/lib/apiBase";

/** Vòng lobby TFT (giải cá nhân) — backend/controllers/tournaments/tftLobby.js. */

export interface TftSeat {
  id: number | string;
  team_id: number;
  seat: number;
  placement: number | null;
  points: number;
}

export interface TftLobby {
  id: number | string;
  lobby_no: number;
  status: string;
  external_match_id: string | null;
  seats: TftSeat[];
}

export interface TftRound {
  id: number | string;
  round_index: number;
  label: string | null;
  status: string;
  lobbies: TftLobby[];
}

export interface TftStanding {
  team_id: number;
  /** null khi Vòng điểm chưa đánh ván nào. */
  rank: number | null;
  total_points: number;
  games_played: number;
  wins: number;
  top4: number;
  placement_counts: number[];
  placements: Record<string, number>;
  is_eliminated: boolean;
  in_check: boolean;
  is_champion: boolean;
}

export interface TftStage {
  id: number | string;
  stage_type: "swiss" | "grand_final";
  name: string;
  games_per_reshuffle: number;
  checkmate_threshold: number;
  max_games: number;
  cut_schedule?: { after_game: number; keep: number }[];
  placement_points: number[];
  status: string;
  standings: TftStanding[];
  champion_team_id: number | null;
  games_played: number;
  final_decided: boolean;
  rounds: TftRound[];
}

export interface TftPlayer {
  team_id: number;
  user_id: number | null;
  name: string;
  riot_account: string | null;
  profile_picture: string | null;
}

export interface TftLobbyState {
  tournament_id: number;
  can_manage: boolean;
  registration_mode?: string;
  entrants_count: number;
  players: TftPlayer[];
  stages: TftStage[];
}

const base = `${API_BASE}/api/tournaments/tft`;
const auth = (token?: string | null) =>
  token ? { headers: { Authorization: `Bearer ${token}` } } : undefined;

export const tftLobbyQueryKey = (tournamentId?: number | string) => [
  "tft-lobby",
  String(tournamentId ?? ""),
];

export const fetchTftLobbyState = async (
  tournamentId: number | string,
  token?: string | null,
) => (await axios.get<TftLobbyState>(`${base}/${tournamentId}`, auth(token))).data;

export const tftLobbyApi = {
  createStage: (
    tournamentId: number | string,
    body: Record<string, unknown>,
    token?: string | null,
  ) => axios.post(`${base}/${tournamentId}/stages`, body, auth(token)),
  updateStage: (stageId: number | string, body: Record<string, unknown>, token?: string | null) =>
    axios.patch(`${base}/stages/${stageId}`, body, auth(token)),
  deleteStage: (stageId: number | string, token?: string | null) =>
    axios.delete(`${base}/stages/${stageId}`, auth(token)),
  nextGame: (stageId: number | string, token?: string | null) =>
    axios.post(`${base}/stages/${stageId}/next-game`, {}, auth(token)),
  cut: (stageId: number | string, keep: number, token?: string | null) =>
    axios.post(`${base}/stages/${stageId}/cut`, { keep }, auth(token)),
  complete: (stageId: number | string, reopen: boolean, token?: string | null) =>
    axios.post(`${base}/stages/${stageId}/complete`, { reopen }, auth(token)),
  deleteRound: (roundId: number | string, token?: string | null) =>
    axios.delete(`${base}/rounds/${roundId}`, auth(token)),
  saveResults: (
    lobbyId: number | string,
    placements: { team_id: number; placement: number | null }[],
    token?: string | null,
  ) => axios.put(`${base}/lobbies/${lobbyId}/results`, { placements }, auth(token)),
  importMatch: (lobbyId: number | string, matchId: string, token?: string | null) =>
    axios.post(`${base}/lobbies/${lobbyId}/import`, { match_id: matchId }, auth(token)),
};
