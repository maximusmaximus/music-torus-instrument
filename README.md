# Music torus instrument

The ring starts empty. A plus above a sphere, a prism, or a cube drops that shape inside the glass. The note follows it across the triangles. Drag stays on the shell. Let go on a triangle and the shape stays there, with the note name above it. Drag past the ring removes a shape. Up to nine shapes.

Five voices: Glass, Mallet, Air, Bell, and String. Each voice has its own color, on the shape and on its button. Pick a voice, then a shape, or the other way around. Hold a shape or a voice, or scroll on it, and a slider sets that shape's volume. Mute quiets the screen that is playing. A paired phone stays silent and only the computer it joined makes sound.

The scroll wheel zooms. The ring can shrink until it is a quarter of the screen width. One finger turns the glass. Pull the near rim down and the ring rolls toward you. Pull the far inside down and it rolls away. A flick keeps spinning until it slows. Left and right arrows change that spin by one percent. The lock in the top corner holds the current rate. Two fingers up slide the ring up, two fingers down slide it down, a twist rolls it, and a pinch zooms. On a phone, the screen fills the window and the buttons stay put, upright or sideways. Tilt turns the glass and the paired screen follows.

A paired phone is a pad of buttons in the middle of the screen. It does not draw the ring. Moving the phone moves the ring on the computer. If the link drops, the sound fades and the code comes back. Each computer has its own code, so more than one pair can play at once.

The triangle slider runs from 4 to 36.

Physics is [Rapier](https://github.com/dimforge/rapier). The shell is a fixed cavity, and gravity follows the tilt of the ring.

The playable screen is `app.tsx`, `view.ts`, and `styles.css`. Icons are [Xero Emoji](https://github.com/maximusmaximus/xeroemoji) by Max Infeld, CC BY 4.0. The tests cover the modules the screen uses.

```bash
npm install
node --experimental-strip-types --test *.test.ts
```

Pattern source: [secret-pattern-music](https://github.com/maximusmaximus/secret-pattern-music).
Paper: [DOI 10.5281/zenodo.24096984](https://doi.org/10.5281/zenodo.24096984).
