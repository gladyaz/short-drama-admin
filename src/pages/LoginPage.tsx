/**
 * Placeholder login route. 11C-A2 replaces this with the real admin login form
 * (POST /auth/login, access token in memory + refresh token in sessionStorage,
 * admin-role verification via GET /admin/whoami).
 */
export default function LoginPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-2 bg-background px-6 text-center">
      <h1 className="text-2xl font-bold text-text">Admin Login</h1>
      <p className="text-sm text-text-secondary">
        Login form arrives in 11C-A2.
      </p>
    </main>
  );
}
