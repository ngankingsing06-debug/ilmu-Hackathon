"use client";

import { useState } from "react";
import { Icon } from "./icons";

type Role = "staff" | "owner";

const CARDS: { role: Role; icon: "user" | "lock"; title: string; text: string }[] = [
  { role: "staff", icon: "user", title: "I'm the staff", text: "A delivery just arrived. Check it with the phone camera." },
  { role: "owner", icon: "lock", title: "I'm the owner", text: "See today, plan tomorrow's bake and orders." },
];

/**
 * The two role cards of the entry screen (pic/07 screen 1). Making a visitor's own sample bakery
 * takes a few seconds, so the tapped card says so at once and both cards wait (review r3 I-2):
 * a second tap neither does nothing visible nor starts a second bakery.
 */
export function RoleChoice({ choose }: { choose: (role: Role) => Promise<void> }) {
  const [chosen, setChosen] = useState<Role | null>(null);
  return (
    <>
      {CARDS.map((c) => (
        <form
          key={c.role}
          // Set outside the action: state set inside a form action only shows once the action ends.
          onSubmit={() => setChosen(c.role)}
          action={async () => {
            try {
              await choose(c.role); // redirects into the app when ready
            } catch (e) {
              setChosen(null);
              throw e;
            }
          }}
        >
          <button className="role-card" type="submit" disabled={chosen !== null} aria-busy={chosen === c.role}>
            <span className="icon">
              <Icon name={c.icon} />
            </span>
            <span style={{ flex: 1 }}>
              <span className="heading" style={{ display: "block" }}>
                {c.title}
              </span>
              <span className="caption" role={chosen === c.role ? "status" : undefined}>
                {chosen === c.role ? "Setting up your sample bakery… a few seconds" : c.text}
              </span>
            </span>
            <Icon name="right" />
          </button>
        </form>
      ))}
    </>
  );
}
