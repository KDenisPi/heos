import {
  Alert,
  Button,
  Card,
  CardContent,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControlLabel,
  Link,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import { useState } from "react";
import { HEOS_LOGIN_URL, openInDefaultBrowser } from "../ampSettings";
import { ApiError, api } from "../api/client";
import { useAction, useNotify } from "../notify";
import { useAppState } from "../state/store";

/** Shown when the amp refuses a password (eid 6), and as a note under the forms. */
const HEOS_APP_HINT =
  "Newer HEOS accounts can only be signed in with the HEOS app: the amp refuses their password here, " +
  "even a correct one. Sign in in the HEOS app; the amp then stays signed in.";

function signInError(err: unknown): string {
  const text = err instanceof ApiError || err instanceof Error ? err.message : String(err);
  if (err instanceof ApiError && err.extra.eid === 6) return `${text}. ${HEOS_APP_HINT}`;
  return text;
}

/**
 * HEOS account (F7): sign in / out on the amp. The password goes only to the
 * service, which can keep it encrypted for automatic re-sign-in after a reboot.
 */
export function AccountCard() {
  const act = useAction();
  const account = useAppState((s) => s.account);
  const heosConnected = useAppState((s) => s.heos.connected);
  const [username, setUsername] = useState(account.remembered_username ?? account.username ?? "");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  // Signed in: the form that saves (or changes) the password on the server.
  const [editing, setEditing] = useState(false);
  // Password controls (sign in through the amp, save on server) are behind an "Advanced" link:
  // the amp refuses the password of newer HEOS accounts, which sign in with the HEOS app.
  const [advanced, setAdvanced] = useState(false);
  const advancedLink = (label: string) =>
    !advanced && (
      <Link component="button" type="button" variant="body2" onClick={() => setAdvanced(true)} sx={{ alignSelf: "flex-start" }}>
        {label}
      </Link>
    );
  // Show the typed password (it never leaves this field except to the server).
  const [showPassword, setShowPassword] = useState(false);
  const showToggle = (
    <FormControlLabel
      control={<Checkbox size="small" checked={showPassword} onChange={(e) => setShowPassword(e.target.checked)} />}
      label="Show password"
    />
  );
  const notify = useNotify();

  const signIn = async () => {
    if (!username.trim() || !password || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.signIn(username.trim(), password, remember);
      setPassword("");
    } catch (err) {
      setError(signInError(err));
    } finally {
      setBusy(false);
    }
  };

  /**
   * Save the password for the account the amp is signed in to. The service
   * signs in again with it, so the amp checks it before it is stored.
   */
  const savePassword = async () => {
    if (!account.username || !password || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.signIn(account.username, password, true);
      setPassword("");
      setEditing(false);
      notify("Password saved on the server", "success");
    } catch (err) {
      setError(signInError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card variant="outlined">
      <CardContent>
        <Stack spacing={2}>
          <Typography variant="subtitle1">HEOS account</Typography>
          {account.error && <Alert severity="warning">{account.error}. Sign the amp in with the HEOS app.</Alert>}

          {account.signed_in ? (
            <>
              <Typography>
                Signed in as <strong>{account.username}</strong>
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {account.auto_sign_in
                  ? "The password is saved encrypted on the server; the amp is signed in again automatically after a reboot."
                  : "The amp keeps this sign-in. If it is ever signed out, sign it in again with the HEOS app."}
              </Typography>
              {!account.remembered && advancedLink("Advanced: save the password on the server")}
              {((advanced && !account.remembered) || editing) && (
                <>
                  <TextField
                    label="Password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError(null);
                    }}
                    onKeyDown={(e) => e.key === "Enter" && savePassword()}
                    autoComplete="off"
                    size="small"
                    error={error !== null}
                    helperText={error ?? `Password of ${account.username}; the amp checks it before it is saved`}
                  />
                  {showToggle}
                  <Typography variant="body2" color="text.secondary">
                    Saving lets the server sign the amp in again after a reboot. {HEOS_APP_HINT}
                  </Typography>
                  <Stack direction="row" spacing={1}>
                    <Button variant="contained" onClick={savePassword} disabled={!heosConnected || busy || !password}>
                      {busy ? "Checking…" : "Save on server"}
                    </Button>
                    {editing && (
                      <Button
                        onClick={() => {
                          setEditing(false);
                          setPassword("");
                          setError(null);
                        }}
                      >
                        Cancel
                      </Button>
                    )}
                  </Stack>
                </>
              )}
              <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
                {account.remembered && !editing && (
                  <Button variant="outlined" onClick={() => setEditing(true)}>
                    Change saved password
                  </Button>
                )}
                {account.remembered && (
                  <Button variant="outlined" onClick={() => act(() => api.forgetCredentials(), "Saved password forgotten")}>
                    Forget saved password
                  </Button>
                )}
                <Button color="error" variant="outlined" disabled={!heosConnected} onClick={() => setConfirmSignOut(true)}>
                  Sign out
                </Button>
              </Stack>
            </>
          ) : (
            <>
              <Typography variant="body2" color="text.secondary">
                The amp is signed out. Streaming services such as Amazon Music work only while it is signed in to the HEOS
                account that holds their logins.
              </Typography>
              <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
                <Button variant="outlined" startIcon={<OpenInNewIcon />} onClick={() => openInDefaultBrowser(HEOS_LOGIN_URL)}>
                  Denon account page
                </Button>
              </Stack>
              <Typography variant="body2" color="text.secondary">
                To sign the amp in, use the HEOS app; this card updates as soon as the amp reports it. The Denon account page
                (opens in your browser) is for managing the account and its password; signing in or out there does not change
                the amp.
              </Typography>
              {advancedLink("Advanced: sign in through the amp")}
              {advanced && (
                <>
                  <TextField
                    label="HEOS account (e-mail)"
                    type="email"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="off"
                    size="small"
                  />
                  <TextField
                    label="Password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError(null);
                    }}
                    onKeyDown={(e) => e.key === "Enter" && signIn()}
                    autoComplete="off"
                    size="small"
                    error={error !== null}
                    helperText={error ?? " "}
                  />
                  {showToggle}
                  <FormControlLabel
                    control={<Checkbox checked={remember} onChange={(e) => setRemember(e.target.checked)} />}
                    label="Remember on the server (encrypted) and sign in again after an amp reboot"
                  />
                  <Typography variant="body2" color="text.secondary">{HEOS_APP_HINT}</Typography>
                  <Stack direction="row">
                    <Button variant="contained" onClick={signIn} disabled={!heosConnected || busy || !username.trim() || !password}>
                      {busy ? "Signing in…" : "Sign in through the amp"}
                    </Button>
                  </Stack>
                </>
              )}
            </>
          )}
        </Stack>
      </CardContent>

      <Dialog open={confirmSignOut} onClose={() => setConfirmSignOut(false)}>
        <DialogTitle>Sign out of HEOS?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Amazon Music and HEOS Favorites stop working until the amp is signed in again. The saved password is forgotten.
          </DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfirmSignOut(false)}>Cancel</Button>
          <Button
            color="error"
            variant="contained"
            onClick={() => {
              setConfirmSignOut(false);
              act(() => api.signOut(), "Signed out of HEOS");
            }}
          >
            Sign out
          </Button>
        </DialogActions>
      </Dialog>
    </Card>
  );
}
