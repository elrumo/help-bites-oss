# Push notifications

Send notifications to your iPhone, iPad and Mac app from the panel, and see what they did: how many devices Apple took
each push for, how many people opened it, and the same for the notifications your app posts itself (a reminder, a tip,
an update alert). Push is in every edition and every plan.

HelpBites sends through Apple's push service (APNs) with your own token key. Your app registers each install with the
project's public key; nothing personal is stored, only a random id the app makes for itself, the token Apple gave it and
the app's platform, version, build and locale.

## Set it up

1. In Apple Developer ▸ Certificates, IDs & Profiles ▸ **Keys**, create a key with **Apple Push Notifications service
   (APNs)** and download the `.p8` file. One key serves every app of your team, in development and release builds.
2. In the panel, open the project's **Push** section ▸ **Settings** and paste the `.p8` file's text, its **Key ID**, your
   **Team ID** and the app's **bundle ID**. The key is stored sealed (when the server has `HELPBITES_SECRET`) and is never
   shown again; to change the ids alone, leave the key empty.
3. Give your app the Push Notifications capability, ask the person for permission, call
   `registerForRemoteNotifications()`, and send the token to HelpBites (below) each time Apple gives it.

## Register an install

```bash
curl -X POST https://helpbites.app/v1/push/pk_…/installs \
  -H 'content-type: application/json' \
  -d '{ "install": "8f2c1d4e-6b1a-4c55-9d1e-3a7b9c0d2e4f", "token": "<hex APNs token>", "platform": "ios",
        "sandbox": false, "appVersion": "1.4.0", "build": "212", "locale": "en-GB" }'
```

| Field | Meaning |
|---|---|
| `install` | A random id your app makes once and keeps (8 to 64 letters, digits, `-` and `_`). Never a user id or the device's identifier. |
| `token` | The device token Apple gave, in hex. |
| `platform` | `ios` (iPhone and iPad) or `macos`. |
| `sandbox` | `true` for a development build: its token only works with Apple's sandbox. A test send goes to these alone. |
| `appVersion`, `build` | What a push can target. |
| `locale` | The person's language, such as `en-GB`. |

Sending it at every launch is fine: the install is updated, not added again. A token that moves to a new install id
leaves the old one. When the person turns your notifications off, forget the install:

```bash
curl -X DELETE https://helpbites.app/v1/push/pk_…/installs/8f2c1d4e-6b1a-4c55-9d1e-3a7b9c0d2e4f
```

When Apple answers a push with 410 (the app is gone from the device), HelpBites forgets the install by itself.

### Replies to the person

Register with the person's identity token as the Bearer (an email-only or guest `eu_…` session, or a token your backend
signs) and the install is tied to them: every reply the team (or the assistant) writes them is pushed to it, even to a
guest who gave no address and so gets no reply mail. The alert's title is who wrote and its body the start of the reply;
`hbConversation` in the payload is the conversation's id, to open it on a tap, and `thread-id` groups a conversation's
replies.

```bash
curl -X POST https://helpbites.app/v1/push/pk_…/installs \
  -H 'content-type: application/json' -H 'authorization: Bearer eu_…' \
  -d '{ "install": "8f2c1d4e-6b1a-4c55-9d1e-3a7b9c0d2e4f", "token": "<hex APNs token>", "platform": "ios" }'
```

Add `"broadcasts": false` when the person said no to your news but wants their replies: the install then never gets
the pushes you send from the Push section, and the audience counts leave it out. Register again without the header when
the person signs out, to untie it. A token that is no longer valid registers
the install untied, and erasing the person's data unties their installs.

## Send a push

From the panel's **Push** section, or the API with an admin key:

```bash
curl -X POST https://helpbites.app/v1/admin/push \
  -H 'authorization: Bearer ak_…' -H 'content-type: application/json' \
  -d '{ "project": "<project id>", "title": "Version 1.4 is here", "body": "Tap to see what changed.",
        "payload": { "whatsNew": "1.4" }, "audience": { "platform": "ios", "sandbox": true } }'
```

| Field | Meaning |
|---|---|
| `title`, `body` | Up to 120 and 500 characters; at least one. |
| `payload` | Extra keys for your app beside the alert, flat JSON up to 2 KB. `aps` and `hbPush` are taken. |
| `audience.platform` | `ios`, `macos`, or left out for both. |
| `audience.versions` | App versions (up to 20); left out for every version. |
| `audience.sandbox` | `true`: a test send, to development builds only. Left out: release builds only. |
| `sendAt` | An ISO time up to 60 days ahead. Left out, it goes now. |

Every push carries its own id in the payload as `hbPush`, so your app can report it opened. A scheduled push can be
deleted until it goes (`DELETE /v1/admin/push/<id>?project=…`); once it is being sent it cannot be stopped. A project
sends at most 30 pushes an hour.

## Count what happened

Your app reports its notifications, up to 50 events a call. Each is `{ action, push }` for a HelpBites push, or
`{ action, kind, detail? }` for one of your app's own local notifications:

```bash
curl -X POST https://helpbites.app/v1/push/pk_…/events \
  -H 'content-type: application/json' \
  -d '{ "install": "8f2c1d4e-6b1a-4c55-9d1e-3a7b9c0d2e4f", "events": [
        { "action": "opened", "push": "Xy12Ab34Cd" },
        { "action": "sent", "kind": "comeBack", "detail": "glow" },
        { "action": "tried", "kind": "comeBack", "detail": "glow", "at": "2026-12-12T09:30:00Z" } ] }'
```

| Field | Meaning |
|---|---|
| `action` | `sent` (it was shown), `opened` (tapped), `tried` (the person used what it offered), `closed` (dismissed unused). |
| `push` | A HelpBites push's id, from `hbPush` in its payload. |
| `kind` | Your own name for a local notification: up to 32 letters, digits, `-` and `_` (not `push`). |
| `detail` | What it was about, such as a feature or a version: up to 40 letters, digits and `._:-`. |
| `at` | When it happened (ISO time or Unix seconds, up to 30 days back), for events kept while offline. Default: now. |

The answer is always `200` with `{ counted, dropped }`: an event that does not fit is dropped, never refused, so an app
never retries what cannot be counted. A push id that is not the project's is dropped, and so is any kind and detail past
the first 200 different pairs a project reports in a day.

The **Push** section shows, for each push: installs **targeted**, **accepted** by Apple, **failed** (with Apple's
reason), **unregistered** (gone from the device and forgotten), **opened** and the **open rate** (opened installs over
accepted). For each local notification, by kind and detail: how many were sent, opened, tried and closed, and by how many
installs, day by day. An install is counted once a day for each action; the number of installs is an estimate within
about 1%. `GET /v1/admin/push/stats?project=…&days=30` returns the same rows.

## Limits

| What | Limit |
|---|---|
| Registrations and forgets | 300 an hour from one address, 5,000 an hour a project |
| Event reports | 600 a minute from one address, 6,000 a minute a project |
| Pushes | 30 an hour a project |

## Plug and play: Swift

Paste this file into your app. It needs no package: plain `URLSession` against the public API. It keeps its install id
in `UserDefaults`, registers the token Apple gives, forgets it when asked, and reports events in the background (a
failed report is not retried).

```swift
// HelpBitesPush.swift. MIT. Registers this install for HelpBites pushes and reports notifications. iOS 17, macOS 14.
import Foundation
import UserNotifications

enum HelpBitesPush {
  static var host = URL(string: "https://helpbites.app")!
  static var projectKey = "pk_…"

  /// This install's random id, made once. Not the device's identifier, and not linked to anyone.
  static var install: String {
    if let id = UserDefaults.standard.string(forKey: "helpbitesPushInstall") { return id }
    let id = UUID().uuidString.lowercased()
    UserDefaults.standard.set(id, forKey: "helpbitesPushInstall")
    return id
  }

  /// Call from `didRegisterForRemoteNotificationsWithDeviceToken`.
  static func register(token: Data) {
    #if os(iOS)
    let platform = "ios"
    #else
    let platform = "macos"
    #endif
    #if DEBUG
    let sandbox = true
    #else
    let sandbox = false
    #endif
    let info = Bundle.main.infoDictionary ?? [:]
    send("POST", "installs", [
      "install": install, "token": token.map { String(format: "%02x", $0) }.joined(), "platform": platform, "sandbox": sandbox,
      "appVersion": info["CFBundleShortVersionString"] as? String ?? "", "build": info["CFBundleVersion"] as? String ?? "",
      "locale": Locale.preferredLanguages.first ?? ""
    ])
  }

  /// The person turned notifications off.
  static func forget() { send("DELETE", "installs/\(install)", nil) }

  /// `opened` for a HelpBites push (its `hbPush`), or any action of one of your own notifications.
  static func report(_ action: String, push: String? = nil, kind: String? = nil, detail: String? = nil) {
    var event: [String: Any] = ["action": action]
    event["push"] = push
    event["kind"] = kind
    event["detail"] = detail
    send("POST", "events", ["install": install, "events": [event]])
  }

  /// From your `UNUserNotificationCenterDelegate`'s `didReceive`: counts a tapped HelpBites push.
  static func opened(_ response: UNNotificationResponse) {
    guard response.actionIdentifier == UNNotificationDefaultActionIdentifier,
          let id = response.notification.request.content.userInfo["hbPush"] as? String else { return }
    report("opened", push: id)
  }

  private static func send(_ method: String, _ path: String, _ body: [String: Any]?) {
    var request = URLRequest(url: host.appending(path: "v1/push/\(projectKey)/\(path)"), timeoutInterval: 15)
    request.httpMethod = method
    if let body {
      request.setValue("application/json", forHTTPHeaderField: "content-type")
      request.httpBody = try? JSONSerialization.data(withJSONObject: body)
    }
    URLSession.shared.dataTask(with: request).resume()
  }
}
```

Set `HelpBitesPush.host` and `HelpBitesPush.projectKey` at launch. The snippet shows nothing on screen, so there is
nothing to restyle; for your own client, the four routes above are the whole API.

There is no web snippet: HelpBites sends to Apple's push service only, not to browsers.

## Managing pushes over the API

| Route | What it does |
|---|---|
| `GET /v1/admin/push?project=…` | The pushes with their numbers, the installs by platform, version and build kind, and the settings (never the key). |
| `POST /v1/admin/push` | Sends or schedules a push (above). |
| `DELETE /v1/admin/push/<id>?project=…` | Cancels a scheduled push, or removes a sent one. |
| `GET /v1/admin/push/stats?project=…&days=30` | What the app reported, by day, kind, detail and action. |
| `PUT /v1/admin/push/settings` | Sets the APNs key. From the panel only: an API key cannot. |
| `DELETE /v1/admin/push/settings?project=…` | Forgets the key. From the panel only. |

The MCP server has `list_pushes`, `send_push`, `delete_push` and `get_push_stats`; the key stays in the panel.
