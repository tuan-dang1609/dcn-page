export interface TournamentPayload {
  name: string;
  game_id: number;
  banner_url?: string;
  season?: string;
  date_start?: string;
  date_end?: string;
  register_start?: string;
  register_end?: string;
  check_in_start?: string;
  check_in_end?: string;
  max_player_per_team?: number;
  max_participate?: number;
  /** org = theo đội; individual = cá nhân (TFT solo) */
  registration_mode?: "org" | "individual";
}

export interface Tournament {
  id: number;
  name: string;
  slug: string;
  game_id: number;
  format?: string;
  date_start?: string;
  date_end?: string;
  max_participate?: number;
}

export interface TournamentBySlugResponse {
  status: "success" | "error";
  info?: Tournament & {
    register_start?: string;
    register_end?: string;
    check_in_start?: string;
    check_in_end?: string;
    users?: Array<{ id?: number | string; username?: string }>;
    players?: Array<{ id?: number | string; username?: string }>;
    participants?: Array<{ id?: number | string; username?: string }>;
    registered?: Array<{
      id?: number | string;
      team_id?: number | string;
      name?: string;
      short_name?: string;
      logo_url?: string;
      team_color_hex?: string;
      nickname?: string | null;
      profile_picture?: string | null;
      isCheckedIn?: boolean;
      player_ids?: Array<number | string>;
      primary_riot_account?: string | null;
      primary_profile_picture?: string | null;
    }>;
    registered_count?: number;
    registration_mode?: "org" | "individual" | string;
    /** Slug / tên series chứa giải; null = giải lẻ (không thuộc series). */
    series_slug?: string | null;
    series_name?: string | null;
    max_player_per_team?: number;
    short_name?: string;
    game_name?: string;
    prizes?: Array<{
      id?: number;
      place_label?: string;
      place_order?: number;
      prize?: string;
      description?: string | null;
    }>;
    requirement?: {
      rank_min?: string;
      rank_max?: string;
      device?: string[] | string;
      discord?: boolean;
      pner_only?: boolean;
    };
    milestones?: unknown[];
    rule?: unknown[];
    created_by?: {
      id?: number | string;
      username?: string;
      profile_picture?: string;
    };
  };
}

export interface Bracket {
  id: number;
  tournament_id: number;
  stage?: string;
  status?: string;
  name?: string;
  format_id?: number;
  format_name?: string;
  format_type?: string;
  has_losers_bracket?: boolean;
  /** Ngày bắt đầu bracket — dùng để auto-select UI */
  date_start?: string | null;
}

export interface Match {
  id: number;
  bracket_id: number;
  round_number?: number;
  match_no?: number;
  room_id?: string | null;
  tournament_slug?: string | null;
  tournament_game_short_name?: string | null;
  ban_pick_id?: number | null;
  ban_pick_countdown_seconds?: number | null;
  next_match_id?: number | null;
  next_slot?: "A" | "B" | string | null;
  date_scheduled?: string | null;
  team_a_id?: number | null;
  team_b_id?: number | null;
  seed_a?: number | null;
  seed_b?: number | null;
  score_a?: number | null;
  score_b?: number | null;
  winner_team_id?: number | null;
  /** ban_picks.status: waiting | running | done ("active" = phiên cũ). */
  ban_pick_status?: string | null;
  team_a?: {
    id?: number | null;
    name?: string | null;
    short_name?: string | null;
    logo_url?: string | null;
    team_color_hex?: string | null;
  } | null;
  team_b?: {
    id?: number | null;
    name?: string | null;
    short_name?: string | null;
    logo_url?: string | null;
    team_color_hex?: string | null;
  } | null;
  status?: string;
}

export interface DataEnvelope<T> {
  data: T;
}

export interface TournamentTeamPlayer {
  user_id?: number | string;
  username?: string;
  nickname?: string;
  profile_picture?: string;
  riot_account?: string | null;
  /** puuid theo key Valorant / LMHT / TFT (Riot mã hoá puuid theo từng ứng dụng). */
  riot_puuid_val?: string | null;
  riot_puuid_lol?: string | null;
  riot_puuid_tft?: string | null;
  role_in_team?: string;
}

export interface TournamentTeamPlayersResponse {
  name?: string;
  short_name?: string;
  logo_url?: string;
  team_color_hex?: string;
  players?: TournamentTeamPlayer[];
}

export interface MatchLinkedPlayer {
  user_id?: number | string;
  username?: string;
  nickname?: string;
  profile_picture?: string | null;
  riot_account?: string | null;
  riot_puuid_val?: string | null;
  riot_puuid_lol?: string | null;
  riot_puuid_tft?: string | null;
  tournament_team_id?: number | string;
}

export interface MatchLinkedPlayersResponse {
  tournament_id?: number | string;
  team1: {
    team_id?: number | string | null;
    players: MatchLinkedPlayer[];
  };
  team2: {
    team_id?: number | string | null;
    players: MatchLinkedPlayer[];
  };
  all_players?: MatchLinkedPlayer[];
}
