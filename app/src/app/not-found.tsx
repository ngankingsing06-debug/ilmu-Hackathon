import Link from "next/link";
import { Icon } from "../ui/icons";
import { Text } from "../ui/language";

/** A page that is not there (review 2026-12-04 r1, B10): in the app's own style, with a way back. */
export default function NotFound() {
  return (
    <main className="page not-found">
      <section className="card">
        <h1 className="title"><Text>Page not found</Text></h1>
        <p className="body-text" style={{ marginTop: 8 }}><Text>This page does not exist, or what it showed was closed or reset.</Text></p>
        <div className="quotes-btns" style={{ marginTop: 16 }}>
          <Link href="/owner" className="btn primary quotes-act"><Text>Owner workspace</Text> <Icon name="right" /></Link>
          <Link href="/" className="btn quiet link-btn"><Text>Back to Stockvia</Text></Link>
        </div>
      </section>
    </main>
  );
}
