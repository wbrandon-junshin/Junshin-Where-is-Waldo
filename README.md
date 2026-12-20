# Find the Hidden Explorer — Multiplayer Classroom Game

This is a starter implementation adapted from the supplied Pin on the Map project and the supplied Where's Waldo project brief.

## Files

- `index.html` — public classroom/projector display
- `student.html` — student join and play interface
- `teacher.html` — teacher controls
- `game.js` — shared Firebase game logic
- `firebase-config.js` — reuses the Firebase project configuration found in the supplied HTML
- `images/` — three original, simple vector starter scenes
- `sounds/` — optional sound files go here

## Important status / security warning

This is a functional development starter, **not a production-secure deployment**. The supplied project uses Firebase's browser SDK and did not include Firebase Authentication, trusted server functions, or existing database security rules. Client-side HTML/JavaScript cannot securely enforce teacher-only administration or protect hidden answer coordinates against a technically capable student.

Before using with a class:
1. Configure Firebase Authentication and role-based access.
2. Add database rules so students can only submit for their own team, the public display can read only public state, and only an authenticated teacher/backend can read or write private answers and administrative data.
3. Move scoring, tie resolution, and answer reveal to trusted Cloud Functions (or another trusted backend). The current browser-side implementation is convenient for testing but is not tamper-proof.
4. Review your existing Realtime Database rules before deploying. Do not enable unrestricted public read/write access.

The game writes under `waldo_classroom/`, separate from the original `pin_map_game/` data, so the previous project data is left untouched.

## Deploy

1. Keep all files and folders in the same GitHub Pages repository.
2. Ensure GitHub Pages is enabled for the repository.
3. Open `index.html` on the classroom display.
4. Open `teacher.html` on the teacher's device.
5. Students open `student.html` or scan a QR code you create for that URL.
6. All devices need internet access and must use the same Firebase project.

For local testing, use a local web server rather than opening the HTML files directly (the pages use JavaScript modules). For example, in the project folder run `python -m http.server 8000`, then visit `http://localhost:8000/`.

## Firebase

`firebase-config.js` contains the configuration recovered from the supplied `index(2).html` and `student(2).html`. It is a Firebase web-app configuration, not a service-account key. Confirm that it is still the correct project before deployment.

The game uses the Realtime Database root `waldo_classroom/`:
- `state/` — current round and public phase
- `scores/` — team scores
- `players/` — joined players
- `submissions/` — team submissions
- `privateAnswers/` — answer coordinates (must be protected by database rules)
- `tiebreaker/` — readiness and RSP state
- `awarded/` — round award guard

The code intentionally does not change your Firebase project or database rules.

## Adding images and target coordinates

1. Add a landscape scene image under `images/`.
2. Add its key and path in the `images` object near the top of `game.js`.
3. Add a matching option to the image selector in `teacher.html`.
4. Open `teacher.html`, select the scene, and enter the target center as X and Y percentages (0–100).
5. Save the coordinates before starting the round.

The included three vector scenes are starter artwork, not the final highly detailed puzzle art described in the brief. Their hidden character is centered at approximately X=50%, Y=72.2%. The teacher page starts with X=50 and Y=50, so save the correct values for each included scene (50, 72.2) before playing.

## Sound files

Optional audio files:
- `sounds/win.mp3`
- `sounds/lose.mp3`

The teacher page includes test buttons. Browsers, especially iOS Safari, may require a user gesture before audio playback. No sound files were supplied, so add your own licensed sound effects.

## Tie-breaker

When two or more teams are equally close, the project enters a separate `GET READY FOR BATTLE!` preparation stage. Participating teams confirm readiness before Rock/Paper/Scissors begins. The RSP selection countdown is 10 seconds. Subsequent rounds keep the remaining tied teams in play.

## Current limitations to address before classroom production

- Add Firebase Authentication and trusted backend validation as described above.
- Make the teacher page require a real teacher sign-in.
- Add high-detail, classroom-sized original puzzle illustrations and verify each target coordinate.
- Add presence/connection handling and more complete reconnect recovery.
- Test simultaneous team submissions and tie-breaker edge cases with multiple devices.
- The preparation timeout is displayed as an administrative warning; the teacher can override or cancel it. Automatic timeout handling and advanced recovery are still to be completed.
- Audio files are optional and were not included in the supplied attachments.
