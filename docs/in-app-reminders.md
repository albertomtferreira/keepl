# In-app date reminders

Home and Upcoming display a reminder section for active people's birthdays and important dates according to the device's account-scoped Settings schedule. Each date category has two configurable reminders, with offsets of 0, 1, 3 or 7 calendar days and independent local times. By default, the event-day reminder is enabled at 08:00; the second reminder starts disabled with a seven-day offset. Imported Google birthdays are included. The section is hidden when nothing is due, and all due items are shown even though Home's general Coming Up preview is limited to three items.

Dates use the device's local calendar day, including daylight-saving changes. The day updates at midnight and when returning to the app. Existing saved reminder records and their scheduling controls remain unchanged.

## Phone and browser alerts

The same schedule also drives alerts sent while Keepl is closed. Reminder times and the time zone are saved on the user's profile (`reminderSettings`, `timezone`); each device keeps a copy for offline use. Cloud Scheduler calls `POST /api/cron/reminders` every 15 minutes, which works out what became due since the last run in the owner's time zone, records one `notifications` document per occurrence and pushes it to the owner's devices. The document ID is the deduplication key. Saved reminder records are also delivered at their `remindAt` time. A missed run is caught up for up to 24 hours. Notifications are deleted after 60 days.

`pushSubscriptions`, `reminderRuns`, `googlePhotosConnections` and `maintenance` are server-only: no client rule exists for them. Signing out unsubscribes the device.

Reminder settings, notifications, device subscriptions and Google credentials are deliberately excluded from export: they are preferences, transient history or secrets. Setup is in [google-cloud-setup.md](google-cloud-setup.md).

In-app reminders are derived from existing owner-scoped records and disappear when their source is deleted or archived.

The UI is localized in English, Portuguese, French and Spanish. Email delivery and smart reminder suggestions remain deferred under R3/FT 6.
