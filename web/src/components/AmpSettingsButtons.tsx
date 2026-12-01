import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import { Button, Stack } from "@mui/material";
import { copyText, openInDefaultBrowser } from "../ampSettings";
import { useNotify } from "../notify";

/** Open the amp's own settings page in the default browser, or copy its link. */
export function AmpSettingsButtons({ url, color }: { url: string; color?: "inherit" | "primary" }) {
  const notify = useNotify();
  return (
    <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
      <Button variant="outlined" color={color} startIcon={<OpenInNewIcon />} onClick={() => openInDefaultBrowser(url)}>
        Amp settings page
      </Button>
      <Button
        color={color}
        startIcon={<ContentCopyIcon />}
        onClick={async () => notify((await copyText(url)) ? `Copied ${url}` : `Copy failed; the address is ${url}`, "info")}
      >
        Copy link
      </Button>
    </Stack>
  );
}
