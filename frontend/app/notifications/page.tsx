import type { Metadata } from "next";
import { NOINDEX } from "@/lib/seo";
import { createClient } from "@/utils/supabase/server";
import { notFound, redirect } from "next/navigation";
import NotificationsList from "@/components/notifications-list";

export const metadata: Metadata = {
  title: "Notifications | StackHub",
  robots: NOINDEX,
};

export default async function NotificationsPage() {
  // redirect() works by throwing, so it must stay outside the try: inside it,
  // the catch below turned the redirect to /login into a 404.
  let hasSession = false;
  try {
    const supabase = await createClient();
    const { data: { session } } = await supabase.auth.getSession();
    hasSession = Boolean(session);
  } catch {
    notFound();
  }

  if (!hasSession) {
    redirect("/login");
  }

  return (
    <div className="container mx-auto px-4 py-8 max-w-4xl">
      <div className="mb-6">
        <h1 className="text-3xl font-bold mb-2">Notifications</h1>
        <p className="text-muted-foreground">
          Stay updated with the latest activity on your posts and follows
        </p>
      </div>

      <NotificationsList />
    </div>
  );
}
