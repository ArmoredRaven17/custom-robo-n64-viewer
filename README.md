# Custom Robo N64 Viewer

A browser model viewer for Custom Robo (Nintendo 64, Japan): pick a robo body and a gun, bomb, pod and legs, and see
them assembled. It is the N64 sibling of the GameCube `custom-robo-viewer` and shares its layout: a static page under
`docs/`, three.js vendored, no build step.

## Run
```
python -m http.server 5661 --directory docs
```
then open http://localhost:5661.

## Data
`docs/data` is game-derived and is not in the repository (`.gitignore`). To build it you need your own copy of the ROM
and the extraction tools in the `Custom Robo Extract` folder:

```
python -P tools\n64\convert.py          (in the extract folder: ROM -> conv_n64)
python -P scripts\build_viewer.py       (here: conv_n64 -> docs\data)
```
`CR_CONV_N64` overrides where `build_viewer.py` looks for `conv_n64`.

## What it shows
- 31 bodies, 23 guns, 23 bombs, 32 pods, 14 legs, with the body's face frames and each model's colour slots.
- The game's own description of each robo and part (it has no stat charts), in English or the original Japanese.
- Each robo's numbers from its record (endurance, damage taken, movement, air dashes or jumps, charge attack),
  recalculated for the equipped legs the way the game does it.
- Actions (Animation panel; keys Space, F, B, G, C): jump with the body's air dash or air jump, fire the gun, throw the
  bomb, send out the pods at a target, and the body's own charge attack (wind-up, rush, recovery from its record). Jump physics and the gun's burst, spread, flight stages and colours come from
  the game's records, and so do each bomb's path (arch, curve, where it lands, how many are thrown) and the jet
  flames each set of legs shows on jumps and air moves, and how each pod launches, cruises, tracks, hovers and
  goes off; the shapes of shots, bombs and blasts are stand-ins (docs/battle.js). The robo stays where it lands: the floor has no edges and follows it, walk and
  run loops scroll it, and the target steps back in front once the robo has settled.
- Battle numbers for guns, bombs and pods, read from the game's weapon records (attack, knock-down, stun, speed,
  homing, shots, reach, blast size and time).
- Robos grouped by the game's ten types (Shining Fighter, Metal Grappler, Little Raider, ...).
- Each robo at its own body type: the game models every piece at one size and scales it per bone from a body-type
  table; the viewer does the same.
- The game's 200 robo motions (idle, walks and runs, attacks, win poses), posed by a port of the game's own pose
  builder (`docs/pose.js`); the idle plays on load. The stored rest pose is still selectable. The list shows the
  motions the game assigns to the chosen robo (runs and jumps by build, its own win poses and charge attack) and
  keeps the action when you switch robos; "All 200" lists the rest.
- Each part's short action clip, named points (muzzle, boosters), wireframe, loadout links in the URL, save/open,
  screenshot.

## Known gaps
- Motions play in the neutral case: no aim, lean or ground tilt. Large body types can dip slightly under the floor.
- The pod's scale and the mirroring of the left limb pieces are inferred, not read from code.
- English names are transliterated or translated from the Japanese ROM.

The format notes are in the extract folder: `notes\n64-model.md` and `notes\n64-motion.md`.
