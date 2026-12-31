import { LocalizedPageHeader } from "@/components/layout/localized-page-header";
import { NotificationsClient } from "@/features/notifications/notifications-client";

export const metadata = { title: "Notifications" };

export default function NotificationsPage() {
  return (
    <>
      <LocalizedPageHeader page="notifications" />
      <NotificationsClient />
    </>
  );
}
