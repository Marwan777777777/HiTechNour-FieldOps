import { useState } from "react";
import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/chrome";
import { type Locale, t } from "@/lib/i18n";
import { changeOwnPassword } from "@/lib/server/people";

export function PasswordChangeGate({
  locale,
  onDone,
}: {
  locale: Locale;
  onDone: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg px-4">
      <form
        className="grid w-full max-w-md gap-3 rounded-2xl border border-line bg-surface p-5"
        onSubmit={async (event) => {
          event.preventDefault();
          if (newPassword.length < 8) {
            setError(t(locale, "authShort"));
            return;
          }
          if (newPassword !== confirmPassword) {
            setError(t(locale, "passwordMismatchConfirm"));
            return;
          }
          setBusy(true);
          setError("");
          try {
            await changeOwnPassword({ data: { currentPassword, newPassword } });
            onDone();
          } catch (err) {
            setError(err instanceof Error ? err.message : t(locale, "authServer"));
          } finally {
            setBusy(false);
          }
        }}
      >
        <BrandMark className="h-10 w-auto" />
        <h1 className="font-display text-xl font-semibold">{t(locale, "choosePasswordTitle")}</h1>
        <p className="text-sm text-muted">{t(locale, "choosePasswordBody")}</p>
        <label className="grid gap-1 text-sm">
          {t(locale, "temporaryPassword")}
          <input
            className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
            minLength={8}
          />
        </label>
        <label className="grid gap-1 text-sm">
          {t(locale, "newPassword")}
          <input
            className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            minLength={8}
          />
        </label>
        <label className="grid gap-1 text-sm">
          {t(locale, "confirmPassword")}
          <input
            className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            minLength={8}
          />
        </label>
        {error ? (
          <p className="text-sm text-bad" role="alert">
            {error}
          </p>
        ) : null}
        <Button type="submit" className="min-h-11" disabled={busy}>
          {t(locale, busy ? "savingPassword" : "savePassword")}
        </Button>
      </form>
    </div>
  );
}
