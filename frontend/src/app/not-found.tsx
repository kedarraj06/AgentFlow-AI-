import Link from "next/link";

export default function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center">
      <p className="font-mono text-sm text-primary">404</p>
      <h1 className="mt-2 text-2xl font-semibold text-foreground">Page not found</h1>
      <p className="mt-2 max-w-md text-sm text-secondary">
        The requested route does not exist or has been moved.
      </p>
      <Link
        href="/dashboard"
        className="mt-6 rounded-sm bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
      >
        Back to Dashboard
      </Link>
    </div>
  );
}
