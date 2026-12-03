"use client";

import { useState } from "react";
import { Text } from "./language";
import { Icon } from "./icons";

type Role = "staff" | "owner";

const CARDS: { role: Role; icon: "user" | "chart"; title: string; text: string }[] = [
  { role: "owner", icon: "chart", title: "Owner workspace", text: "Review sales, plan replenishment and approve orders." },
  { role: "staff", icon: "user", title: "Staff workspace", text: "Count deliveries, inspect packaging and check expiry dates." },
];

/**
 * The two role cards of the entry screen (pic/07 screen 1). Making a visitor's own sample bakery
 * takes a few seconds, so the tapped card says so at once and both cards wait (review r3 I-2):
 * a second tap neither does nothing visible nor starts a second bakery.
 */
export function RoleChoice({ choose }: { choose: (role: Role) => Promise<void> }) {
  const [chosen, setChosen] = useState<Role | null>(null);
  return (
    <div className="role-options">
      {CARDS.map((c) => (
        <form
          key={c.role}
          data-role={c.role}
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
            <span className="role-copy">
              <span className="heading">
                <Text>{c.title}</Text>
              </span>
              <span className="caption" role={chosen === c.role ? "status" : undefined}>
                <Text>{chosen === c.role ? "Setting up your sample shop… a few seconds" : c.text}</Text>
              </span>
            </span>
            <Icon name="right" />
          </button>
        </form>
      ))}
    </div>
  );
}
