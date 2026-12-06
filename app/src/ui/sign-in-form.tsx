"use client";

import { useActionState, useState } from "react";
import { Text, useLanguage } from "./language";
import { translate } from "./locale";

export function SignInForm({ role, authenticate }: {
  role: "owner" | "staff";
  authenticate: (previous: string, form: FormData) => Promise<string>;
}) {
  const [feedback, submit, pending] = useActionState(authenticate, "");
  const [showPassword, setShowPassword] = useState(false);
  // React resets a form after its action: keep the phone number, so a wrong password costs only the password.
  const [phone, setPhone] = useState("");
  const locale = useLanguage();
  return (
    <form className="merchant-credentials" action={submit} noValidate aria-describedby="merchant-access-status">
      {role === "owner" ? (
        <>
          <label><Text>Phone number</Text>
            <input className="field" name="phone" type="tel" autoComplete="username" maxLength={32} required value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <div className="merchant-password">
            <label htmlFor="merchant-password"><Text>Password</Text></label>
            <input className="field" id="merchant-password" name="password" type={showPassword ? "text" : "password"}
              autoComplete="current-password" maxLength={1024} required />
            <button type="button" onClick={() => setShowPassword(!showPassword)}>
              <Text>{showPassword ? "Hide password" : "Show password"}</Text>
            </button>
          </div>
        </>
      ) : (
        <label><Text>Four-digit PIN</Text>
          <input className="field merchant-pin" type="password" name="pin" inputMode="numeric" pattern="[0-9]{4}"
            maxLength={4} autoComplete="off" required />
        </label>
      )}
      {feedback && <p className="merchant-form-error" role="alert">{translate(locale, feedback)}</p>}
      <button type="submit" className="btn primary" disabled={pending} aria-busy={pending}><Text>{pending ? "Signing in…" : "Sign In"}</Text></button>
    </form>
  );
}
