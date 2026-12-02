# Smart Attendance for Android

A native student companion to the [Smart Attendance web app](https://github.com/PrateekSingh070/Smart-Attendance). It uses Kotlin, Jetpack Compose, and the deployed Smart Attendance API.

## Build and run

Open this directory in Android Studio. Use JDK 17 or newer and install Android SDK Platform 35. Select the **app** run configuration and a phone running Android 8.0 or newer.

To build a debug APK from a terminal, set up the Android SDK and run `gradlew.bat assembleDebug` on Windows or `sh gradlew assembleDebug` on macOS or Linux.

## Try a check-in

1. Sign in with an existing student account or choose **Create student account** in the app.
2. On a separate computer, use the Smart Attendance teacher portal to start a test session and play its ultrasonic broadcast.
3. Sign in on the phone, tap **Start listening**, and allow microphone access. Keep the phone near the speaker.
4. Confirm that the app reports success and the session appears under **Your attendance**. Listen again to verify the duplicate-check-in message.

Use a physical phone and separate speaker for the audio check. Some device microphones filter frequencies used by the broadcast. The app stops recording when a code is decoded, after 20 seconds without a code, when you tap **Stop listening**, or when the app leaves the foreground. Microphone audio is processed on the phone. A decoded code is sent to the existing backend for validation. Sign-in tokens are held in memory until sign-out or process exit.

## Record a 3–5 minute demo

Use dedicated test accounts and a test class. Keep passwords and real student records outside the recording.

| Time | Show |
| --- | --- |
| 0:00–0:40 | Open the Android student app and explain what the companion does. Start a test session from the teacher’s browser. |
| 0:40–1:30 | Sign in as the test student. Show the attendance history before check-in and start the classroom broadcast. |
| 1:30–2:45 | Tap **Start listening** on the phone. Show the confirmation, the updated student history, and the teacher’s record for that session. |
| 2:45–3:30 | Repeat the check-in to show the duplicate handling. Briefly explain how the phone decodes the broadcast and the server validates the session. |

To run the decoder regression tests, use `gradlew.bat :app:testDebugUnitTest` on Windows or `sh gradlew :app:testDebugUnitTest` on macOS or Linux.
