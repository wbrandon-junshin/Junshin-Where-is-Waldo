HIDDEN EXPLORER — SIX-SCENE GAME

Files:
- index.html: classroom display
- student.html: student interface
- teacher.html: teacher controls
- game.js: shared game logic and built-in target zones
- images/: the six supplied scene images

A team wins only if its pin is inside the target oval for the selected scene.
If all submitted pins are outside the oval, no point is awarded and no
tie-breaker starts. If multiple teams are inside, the existing RSP tie-breaker
starts.

IMPORTANT: The supplied image files include the green circles used to measure
the target locations, so those circles will be visible in the game. Before class,
replace each image in /images with an unmarked copy. Keep the same filename, or
change the matching filename in the SCENE IMAGE FILES section near the top of
game.js. Do not change the scene_01 through scene_06 IDs.

Keep firebase-config.js in the same folder as game.js, and retain your existing
Firebase configuration and any other repository assets.
