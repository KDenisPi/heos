import { Alert, Button, Stack } from "@mui/material";
import { store, useAppState } from "../state/store";
import { AmpSettingsButtons } from "./AmpSettingsButtons";

/** Shown when the service is unreachable, or when it has lost the HEOS device. */
export function StatusBanner() {
  const online = useAppState((s) => s.online);
  const heos = useAppState((s) => s.heos);
  const diagnosis = useAppState((s) => s.diagnosis);
  if (!online) {
    return (
      <Alert severity="warning" square action={<Button color="inherit" onClick={() => store.reconnectNow()}>Retry</Button>}>
        HEOS Home service is offline. Reconnecting…
      </Alert>
    );
  }
  if (!heos.connected) {
    if (diagnosis) {
      // The amp's settings page told us why (CLI port off), or the amp does not answer at all.
      return (
        <Alert severity={diagnosis.code === "cli_port_off" ? "error" : "warning"} square>
          <Stack spacing={1}>
            <span>{diagnosis.message}</span>
            {diagnosis.settings_url && <AmpSettingsButtons url={diagnosis.settings_url} color="inherit" />}
          </Stack>
        </Alert>
      );
    }
    return (
      <Alert severity="info" square>
        Not connected to a HEOS device{heos.host ? ` (${heos.host})` : ""}. Retrying…
      </Alert>
    );
  }
  return null;
}
