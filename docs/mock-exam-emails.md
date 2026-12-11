# Boardly mock exam emails (delivery off by default)

Super Admin → Examiners → Boardly Arena tests → **Mock exam email draft**. Publish a public timed mock, open its registration window, choose a message type, preview the original Boardly copy, review the audience and submit a PKT send time. Saving never sends a test or starts delivery. Each mock has at most one campaign of each kind, independently cancellable. No imported address list; schedule status shows the count accepted by Resend, not inbox delivery.

Students opt in from Profile → notification settings, on separate unchecked-by-default controls:
- Announcements and last-call emails: only opted-in students who have not registered for that mock.
- Registered-student reminders: only opted-in students registered for that mock.

Messages are about the selected event, not generic practice or trial reminders. The recipient's live Firebase verified address must still match their consent. A personal one-click unsubscribe affects just the relevant audience. No guest sends, raw email addresses in D1, or tracking pixels. The registration link opens the existing Boardly mock registration page; it does not reserve a seat or change payments.

## Copy for review

**Registration open: [mock title]**
**Last call: [mock title] at [time PKT]**
Preheader: Registration closes [exact date/time PKT].
Body: [official Boardly mock title], Mock starts: [exact date/time PKT], Registration closes: [exact date/time PKT]. Register on Boardly: [mock page]. Stop these mock exam emails: [personal unsubscribe link].

**Reminder: [mock title] at [time PKT]**
Preheader: Your exam starts [exact date/time PKT].
Body: [official Boardly mock title], Mock starts: [exact date/time PKT]. View your mock: [mock page]. Stop these mock exam emails: [personal unsubscribe link].

## Operator checklist

Deploy Pages code and redeploy the separate private practice scheduler Worker. Leave `MOCK_EXAM_SCHEDULER_MODE` unset for signed dry runs; leave `MOCK_EXAM_EMAILS` unset or 0. Verify the `*/5 * * * *` tick separately from the existing daily practice and trial checks. Use a Resend-verified Boardly sender; setting `MOCK_EXAM_EMAIL_VERIFIED_FROM` asserts that its exact address was verified by the operator. Reuse the existing production scheduler signing secret and service bindings. No live recipient list or real provider call is needed for dry runs.

Do not turn on sending until the exact final draft and recipient criteria are approved. Both Worker `MOCK_EXAM_SCHEDULER_MODE=send` and Pages `MOCK_EXAM_EMAILS=1` plus `MOCK_EXAM_EMAIL_DAILY_CAP` (1–60 PKT-day provider attempts), an explicit Boardly From address and the provider key are required. Start with a small approved batch. This conservative pilot does not guarantee coverage of audiences larger than the capped/warm capacity. It attempts up to six candidates per tick and stops each campaign 45 minutes after its requested time or at registration close/exam start, whichever comes first. The approved schedule must be at least five minutes in the future and five minutes before the deadline; last-call and registered reminders must be within 24 hours of their deadline. If an event has moved or become unpublished, stop/cancel the old campaign instead of using its old copy. For the first release a canceled campaign cannot be silently replaced; only a new mock (with its own event ID) gets fresh campaign slots. Existing practice and trial schedules are unchanged.

No claim is made about real inbox delivery until a controlled recipient and configured provider sender have been verified.
