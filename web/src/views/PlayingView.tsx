import { Box, Typography } from "@mui/material";
import { NowPlaying } from "../components/NowPlaying";
import { useDeviceClass } from "../hooks/useDeviceClass";
import { useSelectedPlayer } from "../hooks/useSelectedPlayer";

/**
 * Playing: now playing and the controls only, in one centred column.
 * On a phone the column fills the screen and the cover shrinks to fit, so
 * the controls are visible without scrolling.
 */
export function PlayingView() {
  const player = useSelectedPlayer();
  const { phone } = useDeviceClass();
  if (!player) {
    return (
      <Typography color="text.secondary" sx={{ p: 3 }}>
        No player yet. Check the Devices screen.
      </Typography>
    );
  }
  if (phone) {
    return (
      <Box sx={{ height: "100%", maxWidth: 560, mx: "auto" }}>
        <NowPlaying player={player} fill />
      </Box>
    );
  }
  return (
    <Box sx={{ minHeight: "100%", display: "flex", alignItems: "center", justifyContent: "center", py: 2 }}>
      <Box sx={{ width: "100%", maxWidth: 560 }}>
        <NowPlaying player={player} />
      </Box>
    </Box>
  );
}
