/**
 * Placeholder protected home route. 11C-A3 replaces this with the real
 * dashboard shell (responsive sidebar/header, Red Panda dark). It renders here
 * behind the `RequireAdmin` wrapper.
 */
export default function DashboardPage() {
  return (
    <main className="min-h-screen bg-background px-6 py-10 text-text">
      <h1 className="text-2xl font-bold">Dashboard</h1>
      <p className="mt-2 text-sm text-text-secondary">
        Admin dashboard shell arrives in 11C-A3. This scaffold (11C-A1)
        establishes the routing, theme, API client, and test harness.
      </p>
    </main>
  );
}
