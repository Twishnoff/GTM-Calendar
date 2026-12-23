import { APP_NAME, BRAND_LINE } from "@/lib/config";
import { hostedDomain } from "@/lib/google";

const ERRORS: Record<string, string> = {
  domain: `That Google account isn't part of the ${hostedDomain()} Workspace. Try again with your ${hostedDomain()} account.`,
  setup: "Google sign-in isn't set up on this site yet. Ask whoever runs the site to finish the setup (see README).",
  "1": "Sign-in didn't finish. Please try again.",
};

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="login">
      <div className="card">
        <p className="brand">{BRAND_LINE}</p>
        <h1>{APP_NAME}</h1>
        {error && <p className="err" role="alert">{ERRORS[error] ?? ERRORS["1"]}</p>}
        <a className="pri" href="/api/login">Sign in with Google</a>
        <p className="hint">Use your {hostedDomain()} account. Your name goes on the changes you make.</p>
      </div>
    </main>
  );
}
