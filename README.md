# Music torus instrument

The ring starts empty. A plus above a sphere, a prism, or a cube drops that shape inside the glass. The note follows it across the triangles. Drag stays on the shell. Drag past the ring removes a shape. Up to nine shapes.

Five voices: Glass (singing bowl), Mallet, Air, Bell, and String. Hold a shape to change that one. Mute quiets the screen that is playing. A paired phone stays silent and only the screen it joined makes sound.

One finger turns the glass, and a flick keeps spinning until it slows. Lock holds that rate. Two fingers up slide the ring up, two fingers down slide it down, and a pinch zooms. On a phone, tilt turns the glass and the paired screen follows. Upright or sideways both work.

Physics is [Rapier](https://github.com/dimforge/rapier). The shell is a fixed cavity, and gravity follows the tilt of the ring.

```bash
npm install
node --experimental-strip-types --test *.test.ts
```

Pattern source: [secret-pattern-music](https://github.com/maximusmaximus/secret-pattern-music).
Paper: [DOI 10.5281/zenodo.24096984](https://doi.org/10.5281/zenodo.24096984).
