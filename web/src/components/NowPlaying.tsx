import MusicNoteIcon from "@mui/icons-material/MusicNote";
import InputIcon from "@mui/icons-material/Input";
import PauseIcon from "@mui/icons-material/Pause";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import RepeatIcon from "@mui/icons-material/Repeat";
import RepeatOneIcon from "@mui/icons-material/RepeatOne";
import ShuffleIcon from "@mui/icons-material/Shuffle";
import SkipNextIcon from "@mui/icons-material/SkipNext";
import SkipPreviousIcon from "@mui/icons-material/SkipPrevious";
import StarIcon from "@mui/icons-material/Star";
import StarBorderIcon from "@mui/icons-material/StarBorder";
import StopIcon from "@mui/icons-material/Stop";
import {
  Box,
  Button,
  ButtonBase,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  LinearProgress,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { api } from "../api/client";
import type { PlayerState, Repeat } from "../api/types";
import { useFavorites } from "../hooks/useFavorites";
import { useNow } from "../hooks/useNow";
import { useAction } from "../notify";
import { livePosition } from "../state/reducer";
import { store, useAppState } from "../state/store";
import { formatStream, formatTime } from "../theme";
import { VolumeControl } from "./VolumeControl";

/** Clamp text to a number of lines (long track names wrap instead of being cut after one line). */
function clampLines(lines: number) {
  return { display: "-webkit-box", WebkitLineClamp: lines, WebkitBoxOrient: "vertical", overflow: "hidden", wordBreak: "break-word" } as const;
}

const NEXT_REPEAT: Record<Repeat, Repeat> = { off: "on_all", on_all: "on_one", on_one: "off" };

function inputLabel(input: string): string {
  return input.replace(/^inputs\//, "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * compact: small row for the mini-player.
 * fill: the phone's Playing screen; the column takes the given height and the
 * cover shrinks to the space left, so the controls fit without scrolling.
 */
export function NowPlaying({ player, compact = false, fill = false }: { player: PlayerState; compact?: boolean; fill?: boolean }) {
  const act = useAction();
  const progressAt = useAppState((s) => s.progressAt[player.pid]);
  const now = useNow(player.state === "play");
  const np = player.now_playing;
  const { duration } = player.progress;
  const position = livePosition(player, progressAt, now);
  const isInput = Boolean(player.input);
  const title = np.song || np.station || (isInput ? inputLabel(player.input!) : "Nothing playing");
  const subtitle = isInput ? "External input" : [np.artist, np.album].filter(Boolean).join(" · ");
  const pid = player.pid;
  const favorites = useFavorites();
  // Stations (Amazon, favorites) can be starred; external inputs and queue songs cannot.
  const isStation = np.type === "station" && !isInput && Boolean(np.mid);
  const isFavorite = isStation && favorites.mids.has(np.mid!);
  const stationName = np.station || np.song || "station";
  // The amp keeps the last track's format after a stop, so show it only while playing or paused.
  const streamText = player.state === "stop" ? "" : formatStream(player.stream);
  // Full track details (names too long for the screen); not in the compact mini-player.
  const [details, setDetails] = useState(false);
  const canShowDetails = !compact && !isInput && Boolean(np.song || np.station);
  const detailRows: [string, string | undefined][] = [
    ["Title", np.song],
    ["Station", np.type === "station" && np.station !== np.song ? np.station : undefined],
    ["Artist", np.artist],
    ["Album", np.album],
    ["Format", streamText || undefined],
  ];

  const transport = (action: "play" | "pause" | "stop" | "next" | "prev") => {
    if (action === "play" || action === "pause" || action === "stop") store.patchPlayer(pid, { state: action });
    act(() => api.transport(pid, action));
  };
  const toggleShuffle = () => {
    store.patchPlayer(pid, { shuffle: !player.shuffle });
    act(() => api.setPlayMode(pid, { shuffle: !player.shuffle }));
  };
  const cycleRepeat = () => {
    const repeat = NEXT_REPEAT[player.repeat];
    store.patchPlayer(pid, { repeat });
    act(() => api.setPlayMode(pid, { repeat }));
  };

  const coverSize = compact ? 96 : "100%";
  const coverContent = np.image_url ? (
    <Box component="img" src={np.image_url} alt="" sx={{ width: "100%", height: "100%", objectFit: "cover" }} />
  ) : isInput ? (
    <InputIcon sx={{ fontSize: compact ? 40 : fill ? 72 : 96, color: "text.secondary" }} />
  ) : (
    <MusicNoteIcon sx={{ fontSize: compact ? 40 : fill ? 72 : 96, color: "text.secondary" }} />
  );
  const coverLook = { borderRadius: 3, overflow: "hidden", bgcolor: "action.hover", display: "grid", placeItems: "center" } as const;
  return (
    <Stack spacing={fill ? 1.5 : 2} sx={{ p: 2, ...(fill && { height: "100%", boxSizing: "border-box" }) }}>
      <Stack
        direction={compact ? "row" : "column"}
        spacing={fill ? 1.5 : 2}
        sx={{ alignItems: compact ? "center" : "stretch", ...(fill && { flex: 1, minHeight: 0 }) }}
      >
        {fill ? (
          // A size container: the square cover is as big as the free space allows.
          <Box sx={{ flex: 1, minHeight: 96, containerType: "size", display: "grid", placeItems: "center" }}>
            <Box sx={{ ...coverLook, width: "min(100cqw, 100cqh, 420px)", height: "min(100cqw, 100cqh, 420px)" }}>
              {coverContent}
            </Box>
          </Box>
        ) : (
          <Box sx={{ ...coverLook, width: coverSize, maxWidth: compact ? 96 : 420, aspectRatio: "1 / 1", alignSelf: "center", flexShrink: 0 }}>
            {coverContent}
          </Box>
        )}
        <Box sx={{ minWidth: 0, textAlign: compact ? "left" : "center" }}>
          <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", justifyContent: compact ? "flex-start" : "center" }}>
            {compact ? (
              <Typography variant="subtitle1" noWrap title={title}>
                {title}
              </Typography>
            ) : (
              <ButtonBase
                onClick={() => setDetails(true)}
                disabled={!canShowDetails}
                aria-label="Show full track details"
                sx={{ minWidth: 0, borderRadius: 1, px: 0.5 }}
              >
                <Typography variant="h6" title={title} sx={{ ...clampLines(2), lineHeight: 1.3, textAlign: "center" }}>
                  {title}
                </Typography>
              </ButtonBase>
            )}
            {isStation && (
              <Tooltip title={isFavorite ? "Remove from HEOS Favorites" : "Add to HEOS Favorites"}>
                <IconButton
                  size="small"
                  color={isFavorite ? "primary" : "default"}
                  aria-pressed={isFavorite}
                  aria-label={isFavorite ? "Remove from HEOS Favorites" : "Add to HEOS Favorites"}
                  onClick={() => (isFavorite ? favorites.remove(np.mid!, stationName) : favorites.addNowPlaying(pid, stationName))}
                  sx={{ minWidth: 40, minHeight: 40 }}
                >
                  {isFavorite ? <StarIcon /> : <StarBorderIcon />}
                </IconButton>
              </Tooltip>
            )}
          </Stack>
          {np.type === "station" && np.station && np.station !== title && (
            <Typography variant="body2" color="text.secondary" noWrap>{np.station}</Typography>
          )}
          <Typography
            variant="body2"
            color="text.secondary"
            noWrap
            title={subtitle}
            onClick={canShowDetails ? () => setDetails(true) : undefined}
            sx={{ cursor: canShowDetails ? "pointer" : undefined }}
          >
            {subtitle || " "}
          </Typography>
        </Box>
      </Stack>

      {/* HEOS has no seek command, so the bar only displays progress. */}
      {!isInput && (
        <Box>
          <LinearProgress
            variant="determinate"
            value={duration > 0 ? (position / duration) * 100 : 0}
            sx={{ height: 6, borderRadius: 3 }}
            aria-label="Playback progress"
          />
          <Stack direction="row" spacing={1} sx={{ mt: 0.5, justifyContent: "space-between", alignItems: "baseline" }}>
            <Typography variant="caption" color="text.secondary">{formatTime(position)}</Typography>
            {streamText && (
              <Typography variant="caption" color="text.secondary" noWrap title="Stream format" sx={{ minWidth: 0 }}>
                {streamText}
              </Typography>
            )}
            <Typography variant="caption" color="text.secondary">{formatTime(duration)}</Typography>
          </Stack>
        </Box>
      )}

      <Stack direction="row" spacing={0.5} sx={{ justifyContent: "center", alignItems: "center" }}>
        <Tooltip title="Shuffle">
          <IconButton onClick={toggleShuffle} color={player.shuffle ? "primary" : "default"} aria-pressed={player.shuffle}>
            <ShuffleIcon />
          </IconButton>
        </Tooltip>
        <IconButton onClick={() => transport("prev")} aria-label="Previous">
          <SkipPreviousIcon fontSize="large" />
        </IconButton>
        {player.state === "play" ? (
          <IconButton onClick={() => transport(isInput ? "stop" : "pause")} aria-label="Pause"
            sx={{ bgcolor: "primary.main", color: "primary.contrastText", width: 64, height: 64, "&:hover": { bgcolor: "primary.dark" } }}>
            {isInput ? <StopIcon fontSize="large" /> : <PauseIcon fontSize="large" />}
          </IconButton>
        ) : (
          <IconButton onClick={() => transport("play")} aria-label="Play"
            sx={{ bgcolor: "primary.main", color: "primary.contrastText", width: 64, height: 64, "&:hover": { bgcolor: "primary.dark" } }}>
            <PlayArrowIcon fontSize="large" />
          </IconButton>
        )}
        <IconButton onClick={() => transport("next")} aria-label="Next">
          <SkipNextIcon fontSize="large" />
        </IconButton>
        <Tooltip title={`Repeat: ${player.repeat.replace("_", " ")}`}>
          <IconButton onClick={cycleRepeat} color={player.repeat === "off" ? "default" : "primary"}>
            {player.repeat === "on_one" ? <RepeatOneIcon /> : <RepeatIcon />}
          </IconButton>
        </Tooltip>
      </Stack>

      <VolumeControl player={player} />

      {canShowDetails && (
        <Dialog open={details} onClose={() => setDetails(false)} fullWidth maxWidth="xs">
          <DialogTitle>Now playing</DialogTitle>
          <DialogContent>
            <Stack spacing={1.5}>
              {detailRows
                .filter(([, value]) => value)
                .map(([label, value]) => (
                  <Box key={label}>
                    <Typography variant="caption" color="text.secondary">{label}</Typography>
                    <Typography sx={{ wordBreak: "break-word", userSelect: "text" }}>{value}</Typography>
                  </Box>
                ))}
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setDetails(false)}>Close</Button>
          </DialogActions>
        </Dialog>
      )}
    </Stack>
  );
}
