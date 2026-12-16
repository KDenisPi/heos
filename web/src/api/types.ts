// Shapes returned by the heos-home service (see src/heos_home/api/routes.py).

export type PlayState = "play" | "pause" | "stop";
export type Repeat = "off" | "on_all" | "on_one";
export type PowerState = "on" | "standby" | "unknown";

export interface NowPlaying {
  type?: "song" | "station" | string;
  song?: string;
  station?: string;
  album?: string;
  artist?: string;
  image_url?: string;
  mid?: string;
  qid?: number;
  sid?: number;
  input?: string | null;
}

export interface PlayerState {
  pid: number;
  name: string;
  model: string;
  version: string;
  ip: string | null;
  network: string | null;
  serial: string | null;
  gid: number | null;
  online: boolean;
  state: PlayState;
  volume: number;
  mute: boolean;
  repeat: Repeat;
  shuffle: boolean;
  now_playing: NowPlaying;
  progress: { cur_pos: number; duration: number };
  input: string | null;
  /** Format of the current stream, read from the amp over UPnP; null if unknown. */
  stream: StreamInfo | null;
  last_error: string | null;
}

export interface StreamInfo {
  codec: string | null;
  bitrate_kbps: number | null;
  sample_rate: number | null;
  bit_depth: number | null;
  channels: number | null;
}

export interface PowerInfo {
  driver: string;
  effective_driver: string | null;
  state: PowerState;
  error: string | null;
}

export interface Device {
  pid: number;
  name: string;
  model: string;
  ip: string | null;
  ip_override: string | null;
  firmware: string | null;
  network: string | null;
  serial: string | null;
  online: boolean;
  connection_host: boolean;
  default: boolean;
  power: PowerInfo;
}

export interface QueueItem {
  qid: number;
  song: string;
  album: string;
  artist: string;
  image_url: string;
  mid: string;
  album_id?: string;
}

export type SortKey = "title" | "artist" | "album" | "disc" | "random";

export interface QueueSortProgress {
  state: "running" | "done" | "failed";
  done?: number;
  total?: number;
  error?: string;
}

// ------------------------------------------------------------------ library
export interface LibraryItem {
  sid: number;
  name: string;
  type: string;
  container: boolean;
  playable: boolean;
  cid: string | null;
  mid: string | null;
  artist: string;
  album: string;
  /** For tracks: the container they belong to (used to queue them, e.g. from search results). */
  album_id?: string | null;
  image_url: string;
  /**
   * How it plays: "queue" (add to queue modes), "stream" (Amazon albums,
   * playlists, stations: replaces what is playing), "favorite" (HEOS Favorite).
   */
  play: "queue" | "stream" | "favorite";
  /** Stations, Amazon albums and playlists can be added to HEOS Favorites. */
  can_favorite: boolean;
}

// --------------------------------------------------------------- playlists
export interface PlaylistSummary {
  id: string;
  name: string;
  count: number;
  /** Tracks whose source could not be traced; skipped when loading. */
  unresolved: number;
  modified: number;
}

export interface PlaylistEntry {
  title: string;
  artist: string;
  album: string;
  sid: number | null;
  cid: string | null;
  mid: string | null;
  image_url: string;
  resolved: boolean;
}

export interface Playlist extends PlaylistSummary {
  items: PlaylistEntry[];
}

export interface LibrarySource {
  sid: number;
  name: string;
  kind: "favorites" | "service" | "dlna";
  image_url: string;
  account?: string | null;
  /** False: a service used before that cannot be used now (F6.6). */
  available: boolean;
  /** Why: the amp's HEOS account is signed out, or the service login in it expired. */
  reason?: "heos_signed_out" | "service_signed_out";
  message?: string;
}

export interface BrowsePage {
  sid: number;
  cid: string | null;
  start: number;
  count: number;
  total: number;
  /** The browsed container itself can be queued as a whole. */
  playable: boolean;
  items: LibraryItem[];
}

export interface PathStep {
  cid: string;
  name: string;
}

export interface Shortcut {
  id: number;
  name: string;
  sid: number;
  cid: string;
  path: PathStep[];
}

export type AddMode = "now" | "next" | "end" | "replace";

export interface QueueAddItem {
  sid: number;
  cid?: string | null;
  mid?: string | null;
}

export interface InputItem {
  input: string;
  name: string;
  image_url?: string | null;
}

export interface Account {
  signed_in: boolean;
  username: string | null;
  /** Credentials saved encrypted on the server for automatic re-sign-in (F7.3). */
  remembered?: boolean;
  remembered_username?: string | null;
  auto_sign_in?: boolean;
  /** Last automatic sign-in error, e.g. the saved password was rejected. */
  error?: string | null;
}

/** Service-wide settings (config.json). */
export interface Settings {
  /** Highest volume this app sets (the service caps every change). */
  volume_max: number;
  /** Step of the - / + volume buttons. */
  volume_step: number;
}

export interface Health {
  status: string;
  version: string;
  heos: { connected: boolean; host: string | null; last_error: string | null };
}

// ----------------------------------------------------------- WebSocket events
/** Network details read from the amp's own settings page. */
export interface AmpNetwork {
  settings_url: string;
  interface: "wifi" | "ethernet" | string | null;
  name?: string | null;
  dhcp?: boolean;
  ip?: string | null;
  netmask?: string | null;
  gateway?: string | null;
  dns?: string[];
  ssid?: string | null;
  security?: string | null;
  wireless_state?: string | null;
  /** False: "Enable CLI Port" is off on the amp's page, so heos-home cannot connect. */
  cli_port: boolean | null;
}

/** Why the HEOS connection is down, when the amp's settings page can tell. */
export interface Diagnosis {
  code: "cli_port_off" | "amp_unreachable";
  host: string;
  settings_url: string | null;
  message: string;
}

export interface Snapshot {
  connection: { connected: boolean; host: string | null };
  diagnosis?: Diagnosis | null;
  players: PlayerState[];
  devices: Device[];
  account: Account;
  settings?: Settings;
}

export type ServerEvent =
  | { type: "snapshot"; data: Snapshot }
  | { type: "connection"; data: { connected: boolean; host: string | null } }
  | { type: "player_full"; pid: number; data: PlayerState }
  | { type: "player_state"; pid: number; data: { state: PlayState } }
  | { type: "volume"; pid: number; data: { level: number; mute: boolean } }
  | { type: "now_playing"; pid: number; data: NowPlaying }
  | { type: "progress"; pid: number; data: { cur_pos: number; duration: number } }
  | { type: "stream"; pid: number; data: { stream: StreamInfo | null } }
  | { type: "diagnosis"; data: { diagnosis: Diagnosis | null } }
  | { type: "play_mode"; pid: number; data: { repeat: Repeat; shuffle: boolean } }
  | { type: "playback_error"; pid: number; data: { error: string } }
  | { type: "queue_changed"; pid: number }
  | { type: "queue_sort"; pid: number; data: QueueSortProgress }
  | { type: "power"; pid: number; data: { state: PowerState } }
  | { type: "device_online"; pid: number; data?: Partial<Device> }
  | { type: "device_offline"; pid: number }
  | { type: "account"; data: Account }
  | { type: "playlists_changed"; data?: { id: string; deleted?: boolean } }
  | { type: "favorites_changed" }
  | { type: "settings"; data: Settings }
  | { type: "playlist_load"; pid: number; data: { id: string; done: number; total: number } }
  | { type: "devices_changed" | "players_changed" | "sources_changed" | "pong" };
